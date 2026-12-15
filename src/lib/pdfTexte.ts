/**
 * Les polices standard de PDF n'encodent que le jeu WinAnsi. Les accents
 * français y sont, mais pas tout : on remplace ce qui n'y passerait pas plutôt
 * que de laisser la génération échouer sur un caractère.
 */
export function sain(texte: string): string {
  return (texte ?? "")
    .replace(/’/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/—/g, "-")
    .replace(/–/g, "-")
    .replace(/…/g, "...")
    .replace(/ /g, " ")
    .replace(/[•●]/g, "-")
    .replace(/✓/g, "x")
    // Tout ce qui sort du Latin-1 imprimable devient un point d'interrogation
    // visible plutôt qu'une erreur silencieuse.
    .replace(/[^ -~ -ÿŒœ€]/g, "?");
}
