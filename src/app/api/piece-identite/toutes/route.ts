import { NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb, type PDFPage } from "pdf-lib";
import { requireRole } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { sain } from "@/lib/pdfTexte";

/**
 * GET /api/piece-identite/toutes?annee_id=…&etablissement_id=…&titulaire=…
 *
 * Toutes les pièces d'identité de l'année en un seul PDF : un sommaire, puis
 * les documents les uns après les autres, chacun marqué du nom de son
 * titulaire en bas de page.
 *
 * Réservé à l'administration du club. Un gérant d'établissement ou un pilote
 * n'a pas à détenir les cartes d'identité des familles.
 */

const A4: [number, number] = [595.28, 841.89];
const MARGE = 56;
const NAVY = rgb(0.106, 0.227, 0.361);
const NOIR = rgb(0.1, 0.1, 0.1);
const GRIS = rgb(0.42, 0.45, 0.5);
const TRAIT = rgb(0.85, 0.87, 0.9);

/** Un document, et à qui il appartient. */
type Entree = {
  path: string;
  role: "eleve" | "parent";
  titulaire: string;
  eleves: string[];
  etablissement: string;
  page?: number;
};

export async function GET(req: Request) {
  const auth = await requireRole(["superadmin", "coordinateur"]);
  if (auth instanceof NextResponse) return auth;

  const p = new URL(req.url).searchParams;
  const anneeId = p.get("annee_id") || "";
  const etabId = p.get("etablissement_id") || "";
  const titulaire = p.get("titulaire") || "";

  const db = createServiceClient();
  let q = db
    .from("pieces_identite")
    .select(
      "titulaire, titulaire_nom, fichier_path, eleve:eleves!inner(nom, prenom, archive, annee_id, etablissement_id, etablissement:etablissements(nom))",
    )
    .eq("organisation_id", auth.orgId!)
    .eq("eleve.archive", false);
  if (anneeId) q = q.eq("eleve.annee_id", anneeId);
  if (etabId) q = q.eq("eleve.etablissement_id", etabId);
  if (titulaire === "eleve" || titulaire === "parent") q = q.eq("titulaire", titulaire);

  const { data: lignes, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  if (!lignes?.length) {
    return NextResponse.json({ error: "Aucune pièce d'identité déposée pour cette sélection" }, { status: 404 });
  }

  // Un responsable légal qui a plusieurs enfants n'a déposé qu'un fichier :
  // il ne doit figurer qu'une fois dans le PDF, en nommant ses enfants.
  const parPath = new Map<string, Entree>();
  for (const l of lignes as any[]) {
    const eleve = `${l.eleve?.prenom ?? ""} ${l.eleve?.nom ?? ""}`.trim();
    const deja = parPath.get(l.fichier_path);
    if (deja) {
      if (eleve && !deja.eleves.includes(eleve)) deja.eleves.push(eleve);
      continue;
    }
    parPath.set(l.fichier_path, {
      path: l.fichier_path,
      role: l.titulaire,
      titulaire: l.titulaire_nom || (l.titulaire === "eleve" ? eleve : "Responsable légal"),
      eleves: eleve ? [eleve] : [],
      etablissement: l.eleve?.etablissement?.nom || "",
    });
  }

  const entrees = [...parPath.values()].sort(
    (a, b) =>
      a.etablissement.localeCompare(b.etablissement, "fr") ||
      (a.eleves[0] || "").localeCompare(b.eleves[0] || "", "fr") ||
      // Pour un même élève : sa pièce d'abord, celle du responsable ensuite.
      a.role.localeCompare(b.role),
  );

  const sortie = await PDFDocument.create();
  const normal = await sortie.embedFont(StandardFonts.Helvetica);
  const gras = await sortie.embedFont(StandardFonts.HelveticaBold);
  const illisibles: string[] = [];

  // Le sommaire est écrit à la fin, quand les numéros de page sont connus :
  // on lui réserve sa place dès maintenant.
  const sommaire = sortie.addPage(A4);

  for (const e of entrees) {
    const { data: fichier } = await db.storage.from("pieces-identite").download(e.path);
    if (!fichier) {
      illisibles.push(`${e.titulaire} — fichier introuvable`);
      continue;
    }
    let pages: PDFPage[];
    try {
      const source = await PDFDocument.load(await fichier.arrayBuffer(), { ignoreEncryption: true });
      pages = await sortie.copyPages(source, source.getPageIndices());
    } catch {
      // Un PDF protégé ou abîmé ne doit pas faire échouer tout le lot.
      illisibles.push(`${e.titulaire} — PDF illisible, à redemander à la famille`);
      continue;
    }
    if (!pages.length) {
      illisibles.push(`${e.titulaire} — PDF vide`);
      continue;
    }
    e.page = sortie.getPageCount() + 1;
    const etiquette = sain(
      `${e.titulaire} — ${e.role === "eleve" ? "élève" : "responsable légal"}${
        e.eleves.length ? ` de ${e.eleves.join(", ")}` : ""
      }`,
    );
    for (const page of pages) {
      sortie.addPage(page);
      // Bandeau blanc sous l'étiquette : elle reste lisible même sur un scan
      // qui occupe toute la page.
      const { width } = page.getSize();
      page.drawRectangle({ x: 0, y: 0, width, height: 22, color: rgb(1, 1, 1) });
      page.drawText(etiquette.slice(0, 110), {
        x: 24,
        y: 8,
        size: 7.5,
        font: normal,
        color: GRIS,
      });
    }
  }

  // ─── Sommaire ───
  let y = A4[1] - MARGE;
  sommaire.drawText("PIECES D'IDENTITE", { x: MARGE, y, size: 18, font: gras, color: NAVY });
  y -= 18;
  const nomClub = sain(auth.profile?.organisation?.nom || "");
  sommaire.drawText(
    sain(`${nomClub}${nomClub ? " — " : ""}${entrees.length} document${entrees.length > 1 ? "s" : ""} · édité le ${new Date().toLocaleDateString("fr-FR")}`),
    { x: MARGE, y, size: 9, font: normal, color: GRIS },
  );
  y -= 26;
  sommaire.drawLine({ start: { x: MARGE, y }, end: { x: A4[0] - MARGE, y }, thickness: 1, color: TRAIT });
  y -= 16;
  sommaire.drawText("Page", { x: MARGE, y, size: 8, font: gras, color: GRIS });
  sommaire.drawText("Titulaire", { x: MARGE + 40, y, size: 8, font: gras, color: GRIS });
  sommaire.drawText("Dossier", { x: MARGE + 250, y, size: 8, font: gras, color: GRIS });
  y -= 14;

  for (const e of entrees) {
    if (y < 70) break; // Au-delà, le sommaire déborderait : les étiquettes de bas de page suffisent.
    if (!e.page) continue;
    sommaire.drawText(String(e.page), { x: MARGE, y, size: 8.5, font: normal, color: NOIR });
    sommaire.drawText(sain(`${e.titulaire} (${e.role === "eleve" ? "élève" : "resp. légal"})`).slice(0, 44), {
      x: MARGE + 40,
      y,
      size: 8.5,
      font: normal,
      color: NOIR,
    });
    sommaire.drawText(sain(e.eleves.join(", ") || e.etablissement).slice(0, 48), {
      x: MARGE + 250,
      y,
      size: 8.5,
      font: normal,
      color: GRIS,
    });
    y -= 13;
  }

  if (illisibles.length) {
    y -= 10;
    sommaire.drawText(sain(`Non repris (${illisibles.length}) :`), { x: MARGE, y, size: 8, font: gras, color: rgb(0.7, 0.2, 0.2) });
    y -= 12;
    for (const i of illisibles.slice(0, 8)) {
      if (y < 56) break;
      sommaire.drawText(sain(i).slice(0, 90), { x: MARGE, y, size: 7.5, font: normal, color: rgb(0.7, 0.2, 0.2) });
      y -= 11;
    }
  }

  sommaire.drawText(
    sain("Document confidentiel — contient des copies de pièces d'identité. À détruire après usage."),
    { x: MARGE, y: 34, size: 7, font: normal, color: GRIS },
  );

  const octets = await sortie.save();
  const nom = `pieces-identite_${new Date().toISOString().slice(0, 10)}.pdf`;

  return new NextResponse(new Uint8Array(octets), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${nom}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
