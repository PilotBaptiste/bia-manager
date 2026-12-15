"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { toast } from "sonner";
import { estMajeur } from "@/lib/majorite";
import {
  IdCard,
  Loader2,
  Check,
  Download,
  Trash2,
  Upload,
  ShieldCheck,
  AlertCircle,
} from "lucide-react";

/** 8 Mo : très largement de quoi scanner un recto-verso. */
const TAILLE_MAX = 8 * 1024 * 1024;

type Piece = {
  id: string;
  eleve_id: string;
  titulaire: "eleve" | "parent";
  fichier_path: string;
  fichier_nom: string | null;
  fichier_taille: number | null;
  deposee_le: string;
};

/**
 * Dépôt des pièces d'identité par la famille.
 *
 * Un seul document par titulaire, en PDF, recto et verso dans le même
 * fichier : c'est ce que demandent l'aéroclub et la fédération, et c'est
 * aussi ce qui permet de tout regrouper proprement côté administration.
 *
 * La pièce du responsable légal est déposée une seule fois, même avec
 * plusieurs enfants, et n'est demandée que tant qu'un enfant est mineur.
 */
export default function PieceIdentitePage() {
  const supabase = createClient();
  const [userId, setUserId] = useState<string | null>(null);
  const [nomCompte, setNomCompte] = useState("");
  const [enfants, setEnfants] = useState<any[]>([]);
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [loading, setLoading] = useState(true);
  const [occupe, setOccupe] = useState<string | null>(null);

  const charger = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    setUserId(user.id);
    const [{ data: profil }, { data: eR }] = await Promise.all([
      supabase.from("profiles").select("prenom, nom").eq("id", user.id).maybeSingle(),
      supabase
        .from("eleves")
        .select("id, nom, prenom, date_naissance, etablissement:etablissements(nom)")
        .or(`parent_id.eq.${user.id},parent2_id.eq.${user.id}`)
        .eq("archive", false)
        .order("prenom"),
    ]);
    setNomCompte(`${profil?.prenom ?? ""} ${profil?.nom ?? ""}`.trim());
    const liste = eR || [];
    setEnfants(liste);
    if (liste.length) {
      const { data: pR } = await supabase
        .from("pieces_identite")
        .select("id, eleve_id, titulaire, fichier_path, fichier_nom, fichier_taille, deposee_le")
        .in("eleve_id", liste.map((e: any) => e.id));
      setPieces((pR || []) as Piece[]);
    }
    setLoading(false);
  }, [supabase]);

  useEffect(() => { charger(); }, [charger]);

  const pieceDe = (eleveId: string, titulaire: "eleve" | "parent") =>
    pieces.find((p) => p.eleve_id === eleveId && p.titulaire === titulaire) || null;

  const mineurs = enfants.filter((e) => !estMajeur(e.date_naissance));
  const pieceParent = mineurs.map((e) => pieceDe(e.id, "parent")).find(Boolean) || null;

  /** Contrôles communs à tout dépôt : le PDF seul, et pas trop lourd. */
  function fichierValide(file: File): boolean {
    const estPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (!estPdf) {
      toast.error("La pièce d'identité doit être un fichier PDF, recto et verso dans le même document.");
      return false;
    }
    if (file.size > TAILLE_MAX) {
      toast.error(`Fichier trop lourd (${(file.size / 1024 / 1024).toFixed(1)} Mo). Maximum 8 Mo.`);
      return false;
    }
    return true;
  }

  /** Dépose un fichier, puis rattache une ligne à chacun des élèves visés. */
  async function deposer(
    file: File,
    chemin: string,
    cibles: { eleveId: string; titulaireNom: string }[],
    titulaire: "eleve" | "parent",
    ancienChemin: string | null,
  ) {
    const { error: upErr } = await supabase.storage
      .from("pieces-identite")
      .upload(chemin, file, { contentType: "application/pdf" });
    if (upErr) throw new Error(`Le fichier n'a pas pu être envoyé (${upErr.message}).`);

    const lignes = cibles.map((c) => ({
      eleve_id: c.eleveId,
      titulaire,
      titulaire_nom: c.titulaireNom,
      fichier_path: chemin,
      fichier_nom: file.name,
      fichier_taille: file.size,
      deposee_par: userId,
      deposee_le: new Date().toISOString(),
    }));
    const { error: dbErr } = await supabase
      .from("pieces_identite")
      .upsert(lignes, { onConflict: "eleve_id,titulaire" });
    if (dbErr) {
      // Le fichier orphelin ne sert plus à rien : on le retire.
      await supabase.storage.from("pieces-identite").remove([chemin]);
      throw new Error(`L'enregistrement a échoué (${dbErr.message}).`);
    }
    // L'ancien document ne doit pas traîner dans le stockage.
    if (ancienChemin && ancienChemin !== chemin) {
      await supabase.storage.from("pieces-identite").remove([ancienChemin]);
    }
  }

  async function deposerEleve(eleve: any, file: File) {
    if (!fichierValide(file)) return;
    setOccupe(`eleve:${eleve.id}`);
    try {
      await deposer(
        file,
        `eleves/${eleve.id}/cni_${Date.now()}.pdf`,
        [{ eleveId: eleve.id, titulaireNom: `${eleve.prenom} ${eleve.nom}` }],
        "eleve",
        pieceDe(eleve.id, "eleve")?.fichier_path ?? null,
      );
      toast.success("Pièce d'identité enregistrée");
      await charger();
    } catch (e: any) {
      toast.error(e?.message || "Dépôt impossible");
    }
    setOccupe(null);
  }

  async function deposerParent(file: File) {
    if (!fichierValide(file) || !userId) return;
    setOccupe("parent");
    try {
      await deposer(
        file,
        `parents/${userId}/cni_${Date.now()}.pdf`,
        mineurs.map((e) => ({ eleveId: e.id, titulaireNom: nomCompte || "Responsable légal" })),
        "parent",
        pieceParent?.fichier_path ?? null,
      );
      toast.success("Votre pièce d'identité est enregistrée");
      await charger();
    } catch (e: any) {
      toast.error(e?.message || "Dépôt impossible");
    }
    setOccupe(null);
  }

  /** Retire le document et toutes les lignes qui le désignent. */
  async function supprimer(chemin: string, cle: string) {
    setOccupe(cle);
    const { error } = await supabase.from("pieces_identite").delete().eq("fichier_path", chemin);
    if (error) {
      toast.error(`Suppression impossible (${error.message})`);
      setOccupe(null);
      return;
    }
    await supabase.storage.from("pieces-identite").remove([chemin]);
    toast.success("Pièce d'identité supprimée");
    await charger();
    setOccupe(null);
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-6 h-6 animate-spin text-brand-400" />
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-bold text-gray-900">Pièce d&apos;identité</h1>
        <p className="text-sm text-gray-500 mt-1">
          Un PDF par personne, recto et verso dans le même fichier
        </p>
      </div>

      <div className="p-3 rounded-lg bg-brand-50/60 border border-brand-100 flex items-start gap-2 mb-5">
        <ShieldCheck className="w-4 h-4 text-brand-500 shrink-0 mt-0.5" />
        <p className="text-xs text-brand-800">
          Ces documents ne sont lisibles que par vous et par l&apos;administration de
          l&apos;aéroclub. Vous pouvez les remplacer ou les supprimer à tout moment.
        </p>
      </div>

      {enfants.length === 0 ? (
        <div className="card text-center py-12">
          <IdCard className="w-10 h-10 text-gray-300 mx-auto mb-3" />
          <p className="text-gray-500">Aucun élève inscrit.</p>
        </div>
      ) : (
        <>
          {mineurs.length > 0 && (
            <Emplacement
              titre="Votre pièce d'identité"
              sousTitre={
                nomCompte
                  ? `${nomCompte} — responsable légal${mineurs.length > 1 ? ` de ${mineurs.length} élèves` : ""}`
                  : "Responsable légal"
              }
              piece={pieceParent}
              occupe={occupe === "parent"}
              onDepot={deposerParent}
              onSuppression={() => pieceParent && supprimer(pieceParent.fichier_path, "parent")}
              note="Elle accompagne l'autorisation parentale que vous signez. Un seul dépôt, même avec plusieurs enfants."
            />
          )}

          {enfants.map((e) => {
            const majeur = estMajeur(e.date_naissance);
            return (
              <Emplacement
                key={e.id}
                titre={`Pièce d'identité de ${e.prenom} ${e.nom}`}
                sousTitre={[e.etablissement?.nom, majeur ? "Élève majeur" : null]
                  .filter(Boolean)
                  .join(" · ")}
                piece={pieceDe(e.id, "eleve")}
                occupe={occupe === `eleve:${e.id}`}
                onDepot={(f) => deposerEleve(e, f)}
                onSuppression={() => {
                  const p = pieceDe(e.id, "eleve");
                  if (p) supprimer(p.fichier_path, `eleve:${e.id}`);
                }}
                note={
                  majeur
                    ? "Vous êtes majeur : aucune autorisation parentale ne vous est demandée, seulement votre pièce d'identité."
                    : undefined
                }
              />
            );
          })}
        </>
      )}
    </div>
  );
}

/** Un emplacement de dépôt : vide avec son bouton, ou rempli avec son document. */
function Emplacement({
  titre,
  sousTitre,
  note,
  piece,
  occupe,
  onDepot,
  onSuppression,
}: {
  titre: string;
  sousTitre?: string;
  note?: string;
  piece: Piece | null;
  occupe: boolean;
  onDepot: (f: File) => void;
  onSuppression: () => void;
}) {
  const input = useRef<HTMLInputElement | null>(null);

  return (
    <div className="card mb-4">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <p className="text-sm font-bold text-gray-900">{titre}</p>
          {sousTitre && <p className="text-xs text-gray-500 mt-0.5">{sousTitre}</p>}
        </div>
        <span
          className={`badge ${piece ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600"}`}
        >
          {piece ? "Déposée" : "À déposer"}
        </span>
      </div>

      {note && <p className="text-xs text-gray-500 mb-3">{note}</p>}

      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(ev) => {
          const f = ev.target.files?.[0];
          ev.target.value = "";
          if (f) onDepot(f);
        }}
      />

      {piece ? (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 flex-1 min-w-[200px]">
            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-emerald-800 truncate">
                {piece.fichier_nom || "Pièce d'identité.pdf"}
              </p>
              <p className="text-[11px] text-emerald-600">
                Déposée le {new Date(piece.deposee_le).toLocaleDateString("fr-FR")}
              </p>
            </div>
          </div>
          <a
            href={`/api/piece-identite/download?id=${piece.id}`}
            className="btn-secondary btn-sm"
          >
            <Download className="w-3.5 h-3.5" /> Ouvrir
          </a>
          <button
            onClick={() => input.current?.click()}
            disabled={occupe}
            className="btn-secondary btn-sm"
          >
            {occupe ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            Remplacer
          </button>
          <button
            onClick={onSuppression}
            disabled={occupe}
            className="btn-secondary btn-sm text-red-500 hover:text-red-700"
          >
            <Trash2 className="w-3.5 h-3.5" /> Supprimer
          </button>
        </div>
      ) : (
        <>
          <button
            onClick={() => input.current?.click()}
            disabled={occupe}
            className="flex items-center justify-center gap-2 w-full px-4 py-3 rounded-lg border-2 border-dashed border-brand-300 bg-brand-50/50 text-brand-500 font-semibold text-sm cursor-pointer hover:bg-brand-50 hover:border-brand-400 transition-all disabled:opacity-60"
          >
            {occupe ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            Déposer le PDF (recto-verso)
          </button>
          <div className="flex items-start gap-1.5 mt-2">
            <AlertCircle className="w-3 h-3 text-gray-400 shrink-0 mt-0.5" />
            <p className="text-[11px] text-gray-400">
              Format PDF uniquement, 8 Mo maximum. Les deux faces doivent figurer dans
              le même fichier.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
