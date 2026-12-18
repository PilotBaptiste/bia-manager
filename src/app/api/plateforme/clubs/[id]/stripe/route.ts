import { NextResponse, type NextRequest } from "next/server";
import { requireRole } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { verifierCle } from "@/lib/stripe";

// Clé Stripe d'un club : saisie par le propriétaire de la plateforme uniquement.
// Elle n'est jamais renvoyée au navigateur — seulement l'information
// « renseignée ou non », et les quatre derniers caractères pour s'y retrouver.

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(["proprietaire"], { allowNoOrg: true });
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;

  const { data, error } = await createServiceClient()
    .from("organisation_secrets")
    .select("stripe_secret_key, updated_at")
    .eq("organisation_id", id)
    .maybeSingle();
  if (error) {
    return NextResponse.json(
      { error: "La colonne de la clé Stripe n'existe pas encore : lancez supabase-stripe-2026-12.sql dans Supabase." },
      { status: 500 },
    );
  }

  const cle = (data?.stripe_secret_key ?? "").trim();
  return NextResponse.json({
    stripe: {
      renseignee: !!cle,
      // De quoi reconnaître la clé sans jamais la révéler.
      apercu: cle ? `…${cle.slice(-4)}` : "",
      mode_test: cle.startsWith("sk_test_"),
      updated_at: data?.updated_at ?? null,
    },
  });
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(["proprietaire"], { allowNoOrg: true });
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  }

  const db = createServiceClient();

  // Effacer la configuration : le club repasse en paiement hors ligne
  if (body.effacer === true) {
    const { error } = await db
      .from("organisation_secrets")
      .update({ stripe_secret_key: null, updated_at: new Date().toISOString() })
      .eq("organisation_id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, efface: true });
  }

  const cle = String(body.secret_key ?? "").trim();
  if (!cle) {
    return NextResponse.json({ error: "La clé secrète est obligatoire." }, { status: 400 });
  }
  if (!/^sk_(test|live)_/.test(cle)) {
    return NextResponse.json(
      { error: "Ce n'est pas une clé secrète Stripe : elle commence par sk_test_ ou sk_live_. La clé publique (pk_) ne sert à rien ici." },
      { status: 400 },
    );
  }

  // On vérifie la clé avant de l'enregistrer : une clé fausse ne doit pas
  // rester en base à faire échouer les paiements des familles.
  let compte;
  try {
    compte = await verifierCle(cle);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? "Stripe refuse cette clé" }, { status: 400 });
  }

  const { error } = await db.from("organisation_secrets").upsert(
    { organisation_id: id, stripe_secret_key: cle, updated_at: new Date().toISOString() },
    { onConflict: "organisation_id" },
  );
  if (error) {
    return NextResponse.json({ error: `Enregistrement impossible : ${error.message}` }, { status: 500 });
  }

  return NextResponse.json({ ok: true, verifie: true, compte: compte.compte, mode_test: compte.testMode });
}
