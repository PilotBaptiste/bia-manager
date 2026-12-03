import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { createServerSupabaseClient, createServiceClient } from "@/lib/supabase/server";

/**
 * GET /api/piece-identite/download?id=<ligne>
 *
 * Renvoie une pièce d'identité. Le droit de la lire n'est pas recalculé ici :
 * la ligne est lue avec le compte de l'appelant, donc sous RLS. Si la
 * politique ne la lui montre pas, il n'y a rien à télécharger.
 */
export async function GET(req: Request) {
  const auth = await requireRole();
  if (auth instanceof NextResponse) return auth;

  const id = new URL(req.url).searchParams.get("id") || "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return new NextResponse("Identifiant manquant", { status: 400 });
  }

  const sb = await createServerSupabaseClient();
  const { data: piece } = await sb
    .from("pieces_identite")
    .select("fichier_path, fichier_nom, titulaire, titulaire_nom")
    .eq("id", id)
    .maybeSingle();
  if (!piece) return new NextResponse("Pièce introuvable", { status: 404 });

  const { data, error } = await createServiceClient()
    .storage.from("pieces-identite")
    .download(piece.fichier_path);
  if (error || !data) return new NextResponse("Fichier introuvable", { status: 404 });

  const buffer = await data.arrayBuffer();
  const base = (piece.titulaire_nom || piece.fichier_nom || "piece-identite")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9 _-]/g, "")
    .trim()
    .replace(/\s+/g, "_") || "piece-identite";
  const nom = `CNI_${base}.pdf`;

  return new NextResponse(buffer, {
    headers: {
      "Content-Type": "application/pdf",
      // Affichée dans le navigateur : on consulte une pièce d'identité, on ne
      // la collectionne pas sur son disque.
      "Content-Disposition": `inline; filename="piece-identite.pdf"; filename*=UTF-8''${encodeURIComponent(nom)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
