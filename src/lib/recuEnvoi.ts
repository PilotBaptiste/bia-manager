import { Resend } from "resend";
import { createServiceClient } from "@/lib/supabase/server";
import { getClubInfo, DEFAULT_CLUB_NOM } from "@/lib/club";
import { isDemoAddress } from "@/lib/demo";
import { construireRecuPdf } from "@/lib/recuPdf";
import { euros } from "@/lib/prix";

const esc = (s: string) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Envoie à la famille son reçu de paiement, en pièce jointe PDF.
 *
 * Un reçu est transactionnel : il part même vers une adresse désabonnée des
 * emails du club. Se désabonner d'une information n'est pas renoncer à la
 * preuve d'un paiement que l'on vient de faire.
 *
 * L'envoi est au mieux : il ne doit jamais faire échouer l'encaissement, qui
 * lui est déjà acquis. Ce qui s'est passé est consigné dans email_logs.
 */
export async function envoyerRecuPaiement(opts: {
  orgId: string;
  paiementId: string;
  eleveId: string | null;
  montant: number;
  reference: string;
  destinataire: string;
  moyenPaiement?: string;
}): Promise<{ numero: string | null; envoye: boolean }> {
  const db = createServiceClient();
  const destinataire = (opts.destinataire ?? "").trim().toLowerCase();

  // ── Le numéro, attribué une seule fois ──────────────────────────────
  const { data: dejaFait } = await db
    .from("paiements").select("numero_recu").eq("id", opts.paiementId).maybeSingle();
  let numero: string | null = (dejaFait?.numero_recu ?? "").trim() || null;
  if (!numero) {
    const { data, error } = await db.rpc("prochain_numero_recu", { p_org: opts.orgId });
    if (error || !data) {
      console.error("Numéro de reçu indisponible:", error?.message);
      return { numero: null, envoye: false };
    }
    numero = String(data);
    await db.from("paiements").update({ numero_recu: numero }).eq("id", opts.paiementId);
  }

  if (!destinataire || isDemoAddress(destinataire) || !process.env.RESEND_API_KEY) {
    return { numero, envoye: false };
  }

  // ── De quoi remplir le reçu ─────────────────────────────────────────
  const [club, eleveRes] = await Promise.all([
    getClubInfo(opts.orgId),
    opts.eleveId
      ? db
          .from("eleves")
          .select("nom, prenom, parent_nom, parent_prenom, etablissement:etablissements(nom), annee:annees(label)")
          .eq("id", opts.eleveId)
          .maybeSingle()
      : Promise.resolve({ data: null } as any),
  ]);
  const e: any = eleveRes?.data ?? null;
  const nomClub = club.raisonSociale || club.nom || DEFAULT_CLUB_NOM;
  const eleve = e ? `${e.prenom ?? ""} ${e.nom ?? ""}`.trim() : "";
  const annee = e?.annee?.label ?? "";
  const payeur = e ? `${e.parent_prenom ?? ""} ${e.parent_nom ?? ""}`.trim() : "";
  const moyen = opts.moyenPaiement ?? "Carte bancaire";
  const quand = new Date();

  let pdf: Uint8Array;
  try {
    pdf = await construireRecuPdf({
      numero,
      datePaiement: quand,
      emetteur: {
        nom: club.nom || DEFAULT_CLUB_NOM,
        raisonSociale: club.raisonSociale,
        adresse: club.adresse,
        siret: club.siret,
        email: club.email,
        tvaMention: club.tvaMention,
      },
      payeur: { nom: payeur || destinataire, email: destinataire },
      prestation: {
        designation: `Inscription au Brevet d'Initiation Aéronautique${annee ? ` — session ${annee}` : ""}`,
        eleve,
        etablissement: e?.etablissement?.nom ?? "",
        annee,
      },
      montant: opts.montant,
      moyenPaiement: moyen,
      reference: opts.reference,
    });
  } catch (err: any) {
    console.error("Reçu PDF:", err?.message);
    return { numero, envoye: false };
  }

  const sujet = `Reçu de paiement n° ${numero} — ${nomClub}`;
  const corps = `
    <div style="font-family:system-ui,sans-serif;max-width:520px;margin:0 auto;padding:32px 24px;background:#fff">
      <div style="margin-bottom:24px">
        <span style="background:#1b3a5c;color:#fff;padding:6px 14px;border-radius:8px;font-weight:700;font-size:14px">BIA Manager</span>
        <span style="color:#64748b;font-size:13px;margin-left:8px">${esc(nomClub)}</span>
      </div>
      <h2 style="margin:0 0 8px;font-size:21px;color:#111">Paiement bien reçu</h2>
      <p style="color:#555;margin:0 0 18px">
        Bonjour,<br />
        nous avons bien reçu votre règlement${eleve ? ` pour l'inscription de <strong>${esc(eleve)}</strong>` : ""}.
        ${eleve ? "Son dossier est à jour, et la réservation du vol de découverte lui est maintenant ouverte." : ""}
      </p>
      <div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:10px;padding:16px;margin-bottom:20px">
        <table style="width:100%;font-size:14px;color:#1e40af;border-collapse:collapse">
          <tr><td style="padding:3px 0">Montant</td><td style="text-align:right;font-weight:700">${esc(euros(opts.montant))}</td></tr>
          <tr><td style="padding:3px 0">Moyen de paiement</td><td style="text-align:right">${esc(moyen)}</td></tr>
          <tr><td style="padding:3px 0">Reçu n°</td><td style="text-align:right">${esc(numero)}</td></tr>
        </table>
      </div>
      <p style="color:#555;margin:0 0 16px">
        Votre reçu est joint à ce message au format PDF. Conservez-le : il peut vous être demandé
        pour obtenir une aide ou un remboursement.
      </p>
      <p style="color:#aaa;font-size:12px;margin-top:24px">
        Ce message confirme une opération que vous venez d'effectuer ; il vous est adressé même si vous
        avez refusé les autres emails de l'aéroclub.
      </p>
    </div>`;

  let resendId: string | null = null;
  let statut = "erreur";
  try {
    const { data, error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
      from: process.env.RESEND_FROM ?? "BIA Manager <noreply@bia-manager-acba.vercel.app>",
      to: destinataire,
      subject: sujet,
      html: corps,
      attachments: [{ filename: `recu-${numero}.pdf`, content: Buffer.from(pdf).toString("base64") }],
    });
    if (error) console.error("Reçu email:", error.message);
    else {
      resendId = data?.id ?? null;
      statut = "envoye";
    }
  } catch (err: any) {
    console.error("Reçu email:", err?.message);
  }

  // Tracé dans l'historique, comme les autres envois : sans cette ligne, le
  // webhook Resend ne saurait pas quoi mettre à jour en cas de rebond.
  await db.from("email_logs").insert({
    organisation_id: opts.orgId,
    type: "recu_paiement",
    to_email: destinataire,
    subject: sujet,
    eleve_id: opts.eleveId,
    resend_id: resendId,
    statut,
  }).then(undefined, () => {});

  return { numero, envoye: statut === "envoye" };
}
