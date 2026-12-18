import Stripe from "stripe";
import { createServiceClient } from "@/lib/supabase/server";

// Paiement en ligne par carte, avec la clé propre à chaque aéroclub : chaque
// club encaisse sur son propre compte Stripe, et la clé ne passe jamais par le
// navigateur — elle vit dans organisation_secrets, table inaccessible au client.
//
// La page de paiement est hébergée par Stripe (Checkout) : aucun numéro de
// carte ne transite par l'application, ce qui nous tient à l'écart des
// obligations PCI les plus lourdes.

export type ClesStripe = { secretKey: string };

/** Clé Stripe d'un club, ou null si le club n'est pas configuré. */
export async function clesDuClub(orgId: string): Promise<ClesStripe | null> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  const { data } = await createServiceClient()
    .from("organisation_secrets")
    .select("stripe_secret_key")
    .eq("organisation_id", orgId)
    .maybeSingle();
  const secretKey = (data?.stripe_secret_key ?? "").trim();
  if (!secretKey) return null;
  return { secretKey };
}

const client = (cles: ClesStripe) => new Stripe(cles.secretKey);

/** Message lisible pour les pannes que le club peut corriger lui-même. */
function traduire(e: any): Error {
  const type = e?.type ?? "";
  if (type === "StripeAuthenticationError") {
    return new Error("La clé Stripe de l'aéroclub est refusée. Vérifiez-la dans la console.");
  }
  if (type === "StripePermissionError") {
    return new Error("La clé Stripe de l'aéroclub n'a pas les droits nécessaires.");
  }
  if (type === "StripeConnectionError") {
    return new Error("Stripe est injoignable pour le moment. Réessayez dans quelques instants.");
  }
  if (e?.code === "account_invalid" || e?.code === "account_capabilities_disabled") {
    return new Error("Le compte Stripe de l'aéroclub n'est pas encore activé pour encaisser.");
  }
  return new Error(e?.message ? `Stripe : ${String(e.message).slice(0, 200)}` : "Stripe a refusé la demande");
}

export type DemandePaiement = {
  montantCentimes: number;
  libelle: string;
  reference: string;
  urlRetour: string;
  urlErreur: string;
  urlAnnulation: string;
  payeur?: { prenom?: string; nom?: string; email?: string };
};

export type IntentionPaiement = { id: string; url: string };

/**
 * Ouvre une session de paiement et renvoie l'adresse de la page Stripe.
 * `reference` nous revient dans les métadonnées : c'est ce qui relie le
 * paiement à l'élève au retour.
 */
export async function creerPaiement(cles: ClesStripe, d: DemandePaiement): Promise<IntentionPaiement> {
  let session: Stripe.Checkout.Session;
  try {
    session = await client(cles).checkout.sessions.create({
      mode: "payment",
      locale: "fr",
      // Les moyens de paiement acceptés sont ceux que le club a activés dans
      // son tableau de bord Stripe. Laisser la carte seule : le prélèvement
      // SEPA met plusieurs jours à se dénouer, or c'est l'encaissement qui
      // ouvre la réservation du vol 1.
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "eur",
            unit_amount: d.montantCentimes,
            product_data: { name: d.libelle.slice(0, 250) },
          },
        },
      ],
      success_url: d.urlRetour,
      cancel_url: d.urlAnnulation,
      client_reference_id: d.reference,
      metadata: { reference: d.reference },
      ...(d.payeur?.email ? { customer_email: d.payeur.email } : {}),
    });
  } catch (e: any) {
    throw traduire(e);
  }
  if (!session.id || !session.url) {
    throw new Error("Stripe n'a pas renvoyé de page de paiement");
  }
  return { id: session.id, url: session.url };
}

export type EtatPaiement = {
  paye: boolean;
  montantCentimes: number | null;
  reference: string | null;
  payeurEmail: string | null;
};

/**
 * État réel d'un paiement, lu directement chez Stripe.
 * C'est cette lecture qui fait foi : on ne se fie jamais au simple retour du
 * navigateur, qu'un curieux saurait fabriquer.
 */
export async function lirePaiement(cles: ClesStripe, checkoutId: string): Promise<EtatPaiement> {
  let session: Stripe.Checkout.Session;
  try {
    session = await client(cles).checkout.sessions.retrieve(checkoutId);
  } catch (e: any) {
    throw traduire(e);
  }
  return {
    paye: session.payment_status === "paid",
    montantCentimes: typeof session.amount_total === "number" ? session.amount_total : null,
    reference: (session.metadata?.reference ?? session.client_reference_id) || null,
    payeurEmail: session.customer_details?.email ?? session.customer_email ?? null,
  };
}

/**
 * Vérifie qu'une clé répond vraiment, pour que la console confirme la
 * configuration au lieu de la supposer. On interroge la liste des sessions de
 * paiement : lecture seule, sans effet, et c'est exactement le droit dont
 * l'application a besoin — une clé restreinte qui ne l'aurait pas serait
 * acceptée à tort par un simple test d'authentification.
 */
export async function verifierCle(secretKey: string): Promise<{ testMode: boolean }> {
  const cle = secretKey.trim();
  try {
    await new Stripe(cle).checkout.sessions.list({ limit: 1 });
  } catch (e: any) {
    throw traduire(e);
  }
  return { testMode: cle.startsWith("sk_test_") };
}
