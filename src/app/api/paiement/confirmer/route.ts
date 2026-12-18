import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { clesDuClub, lirePaiement } from "@/lib/stripe";
import { envoyerRecuPaiement } from "@/lib/recuEnvoi";

/**
 * POST /api/paiement/confirmer { reference }
 * Vérifie l'état réel du paiement auprès de Stripe et, s'il est encaissé,
 * enregistre le paiement de l'élève. Le retour du navigateur ne suffit jamais :
 * c'est la lecture chez Stripe qui fait foi.
 */
export async function POST(req: Request) {
  const auth = await requireRole();
  if (auth instanceof NextResponse) return auth;
  const orgId = auth.orgId!;

  const { reference } = await req.json().catch(() => ({ reference: null }));
  if (!reference || typeof reference !== "string") {
    return NextResponse.json({ error: "Référence manquante" }, { status: 400 });
  }
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json({ error: "Serveur non configuré" }, { status: 500 });
  }

  const supabase = createServiceClient();
  const { data: paiement } = await supabase
    .from("paiements")
    .select("id, eleve_id, montant, statut, checkout_id")
    .eq("reference", reference)
    .eq("organisation_id", orgId)
    .maybeSingle();
  if (!paiement) return NextResponse.json({ error: "Paiement introuvable" }, { status: 404 });

  if (paiement.statut === "paye") {
    return NextResponse.json({ statut: "paye", eleve_id: paiement.eleve_id });
  }
  if (!paiement.checkout_id) {
    return NextResponse.json({ statut: paiement.statut });
  }

  const cles = await clesDuClub(orgId);
  if (!cles) return NextResponse.json({ error: "Paiement en ligne non configuré" }, { status: 503 });

  let etat;
  try {
    etat = await lirePaiement(cles, paiement.checkout_id);
  } catch (e: any) {
    console.error("Stripe lecture:", e?.message);
    return NextResponse.json({ error: "Vérification impossible pour le moment. Réessayez dans quelques instants." }, { status: 502 });
  }

  if (!etat.paye) {
    return NextResponse.json({ statut: "en_attente" });
  }
  // La référence renvoyée par Stripe doit correspondre : sinon on ne valide rien.
  if (etat.reference && etat.reference !== reference) {
    return NextResponse.json({ error: "Paiement incohérent" }, { status: 409 });
  }
  // Et le montant encaissé doit être celui qu'on a demandé : un écart signale
  // une session fabriquée ou un prix modifié entre-temps.
  const attenduCentimes = Math.round(Number(paiement.montant) * 100);
  if (etat.montantCentimes != null && etat.montantCentimes !== attenduCentimes) {
    console.error("Stripe montant inattendu:", { reference, attenduCentimes, recu: etat.montantCentimes });
    return NextResponse.json({ error: "Paiement incohérent" }, { status: 409 });
  }

  await supabase
    .from("paiements")
    .update({ statut: "paye", paid_at: new Date().toISOString(), payeur_email: etat.payeurEmail ?? undefined })
    .eq("id", paiement.id);

  // Le dossier de l'élève passe en « payé » : le vol 1 devient réservable
  let emailEleve: string | null = null;
  if (paiement.eleve_id) {
    await supabase
      .from("eleves")
      .update({
        paiement_effectue: true,
        // La référence est le « client reference ID » envoyé à Stripe : c'est
        // elle qu'on colle dans la recherche du tableau de bord Stripe pour
        // retrouver la transaction depuis la fiche de l'élève.
        paiement_mode: `Stripe — ${reference}`,
        paiement_montant: paiement.montant,
        paiement_date: new Date().toISOString(),
      })
      .eq("id", paiement.eleve_id)
      .eq("organisation_id", orgId);

    const { data: e } = await supabase
      .from("eleves").select("parent_email").eq("id", paiement.eleve_id).maybeSingle();
    emailEleve = e?.parent_email ?? null;
  }

  // Le reçu part après l'encaissement, jamais avant, et son échec ne remet
  // rien en cause : l'argent est encaissé, le dossier est à jour.
  let recu: { numero: string | null; envoye: boolean } = { numero: null, envoye: false };
  try {
    recu = await envoyerRecuPaiement({
      orgId,
      paiementId: paiement.id,
      eleveId: paiement.eleve_id ?? null,
      montant: Number(paiement.montant),
      reference,
      destinataire: etat.payeurEmail || emailEleve || "",
    });
  } catch (e: any) {
    console.error("Reçu de paiement:", e?.message);
  }

  return NextResponse.json({
    statut: "paye",
    eleve_id: paiement.eleve_id,
    recu_numero: recu.numero,
    recu_envoye: recu.envoye,
  });
}
