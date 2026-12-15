// Majorité de l'élève.
//
// Toute la différence est là : l'autorisation parentale n'existe que pour un
// mineur. Un élève majeur — et certains aéroclubs en ont, jusqu'à la
// trentaine — n'a personne pour l'autoriser à voler, et on ne doit pas le
// bloquer en attendant une signature qui ne viendra jamais.

export const AGE_MAJORITE = 18;

const deuxChiffres = (n: number) => String(n).padStart(2, "0");

/** Âge en années révolues à une date donnée. `null` si la date de naissance manque. */
export function ageRevolu(
  dateNaissance: string | null | undefined,
  ref: Date = new Date(),
): number | null {
  if (!dateNaissance) return null;
  const n = new Date(dateNaissance);
  if (Number.isNaN(n.getTime())) return null;
  let ans = ref.getFullYear() - n.getFullYear();
  const mois = ref.getMonth() - n.getMonth();
  if (mois < 0 || (mois === 0 && ref.getDate() < n.getDate())) ans -= 1;
  return ans;
}

/**
 * L'élève est-il majeur ?
 *
 * Une date de naissance absente répond « non » : mieux vaut demander une
 * attestation inutile que laisser voler un mineur sans autorisation.
 */
export function estMajeur(
  dateNaissance: string | null | undefined,
  ref: Date = new Date(),
): boolean {
  const ans = ageRevolu(dateNaissance, ref);
  return ans !== null && ans >= AGE_MAJORITE;
}

/** L'attestation parentale est-elle attendue pour cet élève ? */
export const attestationRequise = (e: { date_naissance?: string | null } | null | undefined) =>
  !estMajeur(e?.date_naissance);

/**
 * L'élève est-il en règle du côté de l'autorisation de vol ? Vrai s'il est
 * majeur, ou si son attestation est signée.
 */
export const attestationOk = (
  e: { date_naissance?: string | null; attestation_signee?: boolean | null } | null | undefined,
) => estMajeur(e?.date_naissance) || !!e?.attestation_signee;

/**
 * Date de naissance limite : né ce jour-là ou avant, l'élève est majeur.
 * Sert aux filtres PostgREST, qui ne savent pas calculer un âge.
 */
export function seuilMajorite(ref: Date = new Date()): string {
  const d = new Date(ref);
  d.setFullYear(d.getFullYear() - AGE_MAJORITE);
  return `${d.getFullYear()}-${deuxChiffres(d.getMonth() + 1)}-${deuxChiffres(d.getDate())}`;
}

/**
 * Filtre PostgREST « attestation en règle » : signée, ou élève majeur.
 * À passer à `.or(...)`.
 */
export const FILTRE_ATTESTATION_OK = (ref?: Date) =>
  `attestation_signee.eq.true,date_naissance.lte.${seuilMajorite(ref)}`;

/**
 * Filtre PostgREST inverse : mineur dont l'attestation manque. Un élève sans
 * date de naissance connue y figure, puisqu'on le suppose mineur.
 */
export const FILTRE_ATTESTATION_MANQUANTE = (ref?: Date) =>
  `date_naissance.gt.${seuilMajorite(ref)},date_naissance.is.null`;
