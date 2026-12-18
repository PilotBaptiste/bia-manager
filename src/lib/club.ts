import { unstable_rethrow } from "next/navigation";
import { cache } from "react";
import { createServiceClient } from "@/lib/supabase/server";
import { getOrgById, getRequestOrg } from "@/lib/org";

export type ClubInfo = {
  nom: string;
  sigle: string;
  email: string;
  telephone: string;
  lieuVol: string;
  whatsapp: string;
  telephoneSupport: string;
  emailSupport: string;
  messageSupport: string;
  // Identité légale, portée sur les reçus de paiement : le vendeur de la
  // prestation est le club, c'est donc la sienne qui doit y figurer.
  raisonSociale: string;
  adresse: string;
  siret: string;
  tvaMention: string;
};

export const DEFAULT_CLUB_NOM = "BIA Manager";

const KEYS = {
  nom: "nom_aeroclub",
  sigle: "sigle_aeroclub",
  email: "email_aeroclub",
  telephone: "telephone_aeroclub",
  lieuVol: "lieu_vol",
  whatsapp: "whatsapp_support",
  telephoneSupport: "telephone_support",
  emailSupport: "email_support",
  messageSupport: "message_support",
  raisonSociale: "club_raison_sociale",
  adresse: "club_adresse",
  siret: "club_siret",
  tvaMention: "club_tva_mention",
} as const satisfies Record<keyof ClubInfo, string>;

// `orgId` omitted = club of the current request (subdomain, then signed-in user).
export const getClubInfo = cache(async (orgId?: string | null): Promise<ClubInfo> => {
  const p: Record<string, string> = {};
  let orgNom = "";
  try {
    const org = orgId ? await getOrgById(orgId) : await getRequestOrg();
    if (org) {
      orgNom = org.nom;
      const { data } = await createServiceClient()
        .from("parametres")
        .select("cle, valeur")
        .eq("organisation_id", org.id)
        .in("cle", Object.values(KEYS));
      for (const row of data ?? []) p[row.cle] = (row.valeur ?? "").trim();
    }
  } catch (e) {
    unstable_rethrow(e);
    console.error("getClubInfo:", e);
  }
  return {
    nom: p[KEYS.nom] || orgNom || DEFAULT_CLUB_NOM,
    sigle: p[KEYS.sigle] || "",
    email: p[KEYS.email] || "",
    telephone: p[KEYS.telephone] || "",
    lieuVol: p[KEYS.lieuVol] || "",
    whatsapp: (p[KEYS.whatsapp] || "").replace(/\D/g, ""),
    telephoneSupport: p[KEYS.telephoneSupport] || "",
    emailSupport: p[KEYS.emailSupport] || "",
    messageSupport: p[KEYS.messageSupport] || "",
    raisonSociale: p[KEYS.raisonSociale] || "",
    adresse: p[KEYS.adresse] || "",
    siret: p[KEYS.siret] || "",
    tvaMention: p[KEYS.tvaMention] || "",
  };
});
