/**
 * Prix d'inscription applicable à un élève.
 *
 * Le club fixe un prix, et un établissement peut y déroger — une convention
 * particulière, une subvention locale. Le réglage de l'établissement l'emporte
 * dès qu'il est renseigné, zéro compris : un établissement dont l'inscription
 * est offerte doit pouvoir l'écrire.
 */
export function prixInscription(
  prixEtablissement: number | string | null | undefined,
  prixClub: number | string | null | undefined,
): number {
  const etab = nombre(prixEtablissement);
  if (etab !== null) return etab;
  return nombre(prixClub) ?? 0;
}

/** Lit un montant saisi à la main comme en base, virgule décimale comprise. */
export function nombre(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/** « 60,00 € » — le format attendu sur un document français. */
export function euros(montant: number): string {
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(montant);
}
