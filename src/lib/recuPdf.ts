import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { sain } from "@/lib/pdfTexte";
import { euros } from "@/lib/prix";

// Reçu de paiement remis à la famille. Pour une prestation de services à un
// particulier à partir de 25 €, la remise d'une note est obligatoire : elle
// doit nommer le prestataire et le client, dater et désigner la prestation, et
// en donner le prix. C'est ce que pose ce document.
//
// L'émetteur est le club, qui encaisse sur son propre compte — jamais
// l'éditeur de l'application.

const A4: [number, number] = [595.28, 841.89];
const MARGE = 56;
const LARGEUR = A4[0] - MARGE * 2;

const NAVY = rgb(0.106, 0.227, 0.361);
const NOIR = rgb(0.1, 0.1, 0.1);
const GRIS = rgb(0.42, 0.45, 0.5);
const TRAIT = rgb(0.85, 0.87, 0.9);

export type DonneesRecu = {
  numero: string;
  datePaiement: Date;
  /** Le club, émetteur du reçu. */
  emetteur: { nom: string; raisonSociale: string; adresse: string; siret: string; email: string; tvaMention: string };
  /** Qui a payé. */
  payeur: { nom: string; email: string };
  /** Ce qui a été payé. */
  prestation: { designation: string; eleve: string; etablissement: string; annee: string };
  montant: number;
  moyenPaiement: string;
  reference: string;
};

/** Découpe un texte en lignes qui tiennent dans la largeur donnée. */
function couper(texte: string, font: PDFFont, taille: number, largeur: number): string[] {
  const mots = sain(texte).split(/\s+/).filter(Boolean);
  const lignes: string[] = [];
  let courante = "";
  for (const mot of mots) {
    const essai = courante ? `${courante} ${mot}` : mot;
    if (font.widthOfTextAtSize(essai, taille) <= largeur) courante = essai;
    else {
      if (courante) lignes.push(courante);
      courante = mot;
    }
  }
  if (courante) lignes.push(courante);
  return lignes;
}

const jour = (d: Date) =>
  d.toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric", timeZone: "Europe/Paris" });

export async function construireRecuPdf(d: DonneesRecu): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const gras = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage(A4);

  const txt = (s: string, x: number, y: number, taille: number, font: PDFFont, couleur = NOIR) =>
    page.drawText(sain(s), { x, y, size: taille, font, color: couleur });

  let y = A4[1] - MARGE;

  // ── En-tête : qui émet ce reçu ───────────────────────────────────────
  txt(d.emetteur.raisonSociale || d.emetteur.nom, MARGE, y, 13, gras, NAVY);
  y -= 15;
  for (const ligne of [d.emetteur.adresse, d.emetteur.siret ? `SIRET / RNA : ${d.emetteur.siret}` : "", d.emetteur.email]) {
    if (!ligne) continue;
    txt(ligne, MARGE, y, 8.5, normal, GRIS);
    y -= 11;
  }

  // ── Titre ────────────────────────────────────────────────────────────
  y -= 24;
  txt("REÇU DE PAIEMENT", MARGE, y, 18, gras, NOIR);
  y -= 16;
  txt(`N° ${d.numero} — émis le ${jour(d.datePaiement)}`, MARGE, y, 9.5, normal, GRIS);

  y -= 26;
  page.drawLine({ start: { x: MARGE, y }, end: { x: MARGE + LARGEUR, y }, thickness: 1, color: TRAIT });

  // ── Destinataire ─────────────────────────────────────────────────────
  y -= 26;
  txt("REÇU DE", MARGE, y, 7.5, gras, GRIS);
  y -= 14;
  txt(d.payeur.nom, MARGE, y, 11, gras, NOIR);
  if (d.payeur.email) {
    y -= 13;
    txt(d.payeur.email, MARGE, y, 9, normal, GRIS);
  }

  // ── Désignation de la prestation ─────────────────────────────────────
  y -= 32;
  txt("DÉSIGNATION", MARGE, y, 7.5, gras, GRIS);
  y -= 16;
  for (const ligne of couper(d.prestation.designation, normal, 10.5, LARGEUR)) {
    txt(ligne, MARGE, y, 10.5, normal, NOIR);
    y -= 14;
  }
  for (const [label, valeur] of [
    ["Élève", d.prestation.eleve],
    ["Établissement", d.prestation.etablissement],
    ["Année", d.prestation.annee],
  ] as const) {
    if (!valeur) continue;
    txt(`${label} : ${valeur}`, MARGE, y, 9, normal, GRIS);
    y -= 12;
  }

  // ── Montant ──────────────────────────────────────────────────────────
  y -= 18;
  const hauteurCadre = 52;
  page.drawRectangle({
    x: MARGE, y: y - hauteurCadre, width: LARGEUR, height: hauteurCadre,
    color: rgb(0.953, 0.969, 0.984), borderColor: TRAIT, borderWidth: 1,
  });
  txt("MONTANT PAYÉ", MARGE + 14, y - 20, 8, gras, GRIS);
  txt(euros(d.montant), MARGE + 14, y - 40, 17, gras, NAVY);
  if (d.emetteur.tvaMention) {
    const mention = couper(d.emetteur.tvaMention, normal, 8, LARGEUR / 2 - 20);
    mention.forEach((l, i) =>
      txt(l, MARGE + LARGEUR / 2 + 10, y - 20 - i * 10, 8, normal, GRIS),
    );
  }
  y -= hauteurCadre + 26;

  // ── Règlement ────────────────────────────────────────────────────────
  txt("RÈGLEMENT", MARGE, y, 7.5, gras, GRIS);
  y -= 14;
  txt(`${d.moyenPaiement} — encaissé le ${jour(d.datePaiement)}`, MARGE, y, 9.5, normal, NOIR);
  y -= 12;
  txt(`Référence de la transaction : ${d.reference}`, MARGE, y, 8, normal, GRIS);

  // ── Pied ─────────────────────────────────────────────────────────────
  page.drawLine({ start: { x: MARGE, y: 72 }, end: { x: MARGE + LARGEUR, y: 72 }, thickness: 1, color: TRAIT });
  const pied = couper(
    "Ce reçu atteste du paiement ci-dessus. Conservez-le : il peut vous être demandé pour obtenir une aide ou un remboursement.",
    normal, 7.5, LARGEUR,
  );
  pied.forEach((l, i) => txt(l, MARGE, 58 - i * 10, 7.5, normal, GRIS));

  return await doc.save();
}
