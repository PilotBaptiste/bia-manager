"use client";
import { useState, useEffect, useRef } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { toast } from "sonner";
import { useYear } from "@/contexts/YearContext";
import { useModule } from "@/contexts/ModulesContext";
import { emailStatus } from "@/lib/emailStatus";
import type { Eleve, Etablissement } from "@/types";
import {
  Users,
  Search,
  Plus,
  Download,
  Filter,
  X,
  Eye,
  Edit,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Save,
  AlertCircle,
  Mail,
  Check,
  Phone,
  KeyRound,
  IdCard,
} from "lucide-react";
import ConfirmModal from "@/components/ConfirmModal";
import InvitationParentsModal, { regrouperParents, type ParentInvitable } from "@/components/InvitationParentsModal";
import { anneeSession, dateNaissanceMin, eligiblePrimeFfa, libellePrimeFfa, MONTANT_PRIME_FFA } from "@/lib/primeFfa";
import { attestationOk, estMajeur, FILTRE_ATTESTATION_MANQUANTE } from "@/lib/majorite";
import { nombre } from "@/lib/prix";
import { fromDb } from "@/components/DesiderataGrid";

function Dot({ ok }: { ok: boolean }) {
  return <span className={ok ? "dot-success" : "dot-danger"} />;
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-5">
      <div className="text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-2 pb-1.5 border-b border-gray-100">
        {title}
      </div>
      {children}
    </div>
  );
}

function InfoRow({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: string;
}) {
  return (
    <div className="flex justify-between py-1.5 text-sm">
      <span className="text-gray-500">{label}</span>
      <span className={`font-medium text-right ${accent || "text-gray-900"}`}>
        {value}
      </span>
    </div>
  );
}

/**
 * Où en est l'accès d'une famille à son espace. Un compte peut exister sans
 * avoir jamais servi — l'import FFA en crée — et c'est la distinction qui
 * manquait à l'écran : « pas de compte » et « jamais connecté » demandent tous
 * deux un envoi, « connecté » n'en demande aucun.
 */
function LigneAcces({ statut }: { statut?: { aCompte: boolean; dejaConnecte: boolean } | null }) {
  const [libelle, couleur] =
    statut === undefined || statut === null
      ? ["Inconnu", "text-gray-400 bg-gray-50"]
      : !statut.aCompte
        ? ["Pas de compte", "text-gray-600 bg-gray-100"]
        : !statut.dejaConnecte
          ? ["Jamais connecté", "text-amber-700 bg-amber-50"]
          : ["Connecté", "text-emerald-700 bg-emerald-50"];
  return (
    <div className="flex justify-between py-1.5 text-sm items-center">
      <span className="text-gray-500">Espace famille</span>
      <span className={`text-[11px] font-semibold rounded px-1.5 py-0.5 ${couleur}`}>{libelle}</span>
    </div>
  );
}

/** Finds the first active (non-cancelled) reservation for a given vol type. */
function getActiveResa(reservations: any[] | null | undefined, typeVol: number) {
  if (!reservations) return null;
  return (
    reservations.find(
      (r: any) =>
        r.type_vol === typeVol &&
        r.statut !== "annule" &&
        r.creneau?.statut !== "annule" &&
        r.creneau?.statut !== "termine",
    ) || null
  );
}

function fmtDay(dateStr: string) {
  return new Date(dateStr + "T00:00:00").toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
  });
}

const PAGE_SIZE = 50;

const ELEVES_LIST_SELECT =
  "*, etablissement:etablissements!inner(*), vol1_aeronef:aeronefs!vol1_aeronef_id(type_aeronef,immatriculation,prix_heure), vol2_aeronef:aeronefs!vol2_aeronef_id(type_aeronef,immatriculation,prix_heure), vol3_aeronef:aeronefs!vol3_aeronef_id(type_aeronef,immatriculation,prix_heure), reservations(id,statut,type_vol,creneau:creneaux(id,date_vol,heure_debut,heure_fin,statut,pilote:profiles!pilote_id(nom,prenom),aeronef:aeronefs(type_aeronef,immatriculation)))";

const ELEVES_EXPORT_SELECT = "*, etablissement:etablissements!inner(nom,actif)";

const SEARCH_FIELDS = ["nom", "prenom", "parent_nom", "parent_prenom", "parent_email", "parent2_nom", "parent2_email", "vol1_numero_aerogest", "vol2_numero_aerogest", "vol3_numero_aerogest"];

const emptyForm = {
  nom: "",
  prenom: "",
  date_naissance: "",
  lieu_naissance: "",
  adresse_rue: "",
  adresse_ville: "",
  adresse_cp: "",
  etablissement_id: "",
  classe: "",
  parent_nom: "",
  parent_prenom: "",
  parent_email: "",
  parent_telephone: "",
  parent2_nom: "",
  parent2_prenom: "",
  parent2_email: "",
  parent2_telephone: "",
  paiement_effectue: false,
  paiement_mode: "",
  paiement_montant: "80",
  attestation_signee: false,
  attestation_parent_signataire: "",
  vol1_effectue: false,
  vol1_temps_minutes: "",
  vol1_aeronef_id: "",
  vol1_prix: "",
  vol1_pilote_nom: "",
  vol1_numero_aerogest: "",
  vol_fi_mode: false,
  vol2_autorise: false,
  vol2_effectue: false,
  vol2_refuse: false,
  vol2_temps_minutes: "",
  vol2_aeronef_id: "",
  vol2_prix: "",
  vol2_pilote_nom: "",
  vol2_numero_aerogest: "",
  vol3_autorise: false,
  vol3_effectue: false,
  vol3_refuse: false,
  vol3_temps_minutes: "",
  vol3_aeronef_id: "",
  vol3_prix: "",
  vol3_pilote_nom: "",
  vol3_numero_aerogest: "",
  bia_passe: false,
  bia_resultat: "",
  bia_mention: "",
  bia_date: "",
  commentaires: "",
  attestation_url_manual: "",
};

export default function ElevesPage() {
  const supabase = createClient();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { selectedAnneeId, anneeDeTravail, annees } = useYear();
  const hasExportFFA = useModule("export_ffa");
  const hasVol3 = useModule("vol3_ulm");
  const hasSecondParent = useModule("second_parent");
  const hasPieceIdentite = useModule("piece_identite");
  const [showParent2, setShowParent2] = useState(false);
  // Réglage du club : autoriser le vol 2 même sans le BIA
  const [vol2SansBia, setVol2SansBia] = useState(false);
  // Montant versé par la FFPLUM pour un vol ULM, réglable par club.
  const [primeFfplum, setPrimeFfplum] = useState("40");
  // Un nouvel élève est rattaché à l'année choisie dans le sélecteur, pas à l'année en cours :
  // le club doit pouvoir inscrire pour l'année suivante pendant que l'année en cours tourne.
  const anneeId = anneeDeTravail;
  const anneeLabel = annees.find((a: any) => a.id === anneeId)?.label ?? "";
  // La prime FFA se juge sur l'année consultée (celle de la liste), pas sur celle
  // d'inscription : un élève de 21 ans en 2026 en a 22 à la session suivante.
  const anneeExamen = anneeSession(annees.find((a: any) => a.id === selectedAnneeId));
  const [eleves, setEleves] = useState<any[]>([]);
  const [etablissements, setEtablissements] = useState<Etablissement[]>([]);
  const [aeronefs, setAeronefs] = useState<any[]>([]);
  // Un vol BIA se fait sur un avion, le vol ULM sur un ULM : les deux listes
  // d'aéronefs ne se mélangent pas. Sans le module, aucun appareil n'est ULM.
  const aeronefsAvion = aeronefs.filter((a) => !a.est_ulm);
  const aeronefsUlm = aeronefs.filter((a) => a.est_ulm);
  const [profileId, setProfileId] = useState("");
  const [profile, setProfile] = useState<any>(null);
  const [defaultMontant, setDefaultMontant] = useState("80");

  /**
   * Montant à proposer pour un élève : le prix de son établissement s'il en a
   * un — zéro compris, une inscription peut être offerte — sinon celui du club.
   */
  function montantPourEtab(etabId?: string | null): number {
    const propre = nombre((etablissements.find((x: any) => x.id === etabId) as any)?.prix_inscription);
    if (propre !== null) return propre;
    return parseFloat(defaultMontant) || 80;
  }
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<any | null>(null);
  const [emailLogs, setEmailLogs] = useState<any[]>([]);
  const [emailLogsLoading, setEmailLogsLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [searchQ, setSearchQ] = useState("");
  const [fEtab, setFEtab] = useState(() => searchParams.get("etablissement") || "all");
  const [fPaiement, setFPaiement] = useState(() => searchParams.get("paiement") || "all");
  const [fAttest, setFAttest] = useState(() => searchParams.get("attestation") || "all");
  const [fVol1, setFVol1] = useState("all");
  const [fBia, setFBia] = useState("all");
  const [fPrime, setFPrime] = useState("all");
  const [showFilters, setShowFilters] = useState(() => !!(searchParams.get("paiement") || searchParams.get("attestation") || searchParams.get("etablissement")));
  const [parentProfiles, setParentProfiles] = useState<Record<string, any>>({});
  const [pilotes, setPilotes] = useState<any[]>([]);
  const [confirmAction, setConfirmAction] = useState<{ title: string; message: string; variant?: "danger" | "primary"; onConfirm: () => void } | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [debouncedQ, setDebouncedQ] = useState("");
  const [totalCount, setTotalCount] = useState(0);
  const [fetching, setFetching] = useState(false);
  // undefined = not loaded yet, null = no établissement restriction
  const [scopeEtabIds, setScopeEtabIds] = useState<string[] | null | undefined>(undefined);
  const [inviteOuvert, setInviteOuvert] = useState(false);
  // Pièces d'identité de l'élève consulté : lues à l'ouverture de la fiche,
  // jamais avec la liste — on ne promène pas ces lignes sur 50 élèves.
  const [pieces, setPieces] = useState<any[] | null>(null);
  const [cniEnCours, setCniEnCours] = useState(false);
  const [accesParents, setAccesParents] = useState<Record<string, { aCompte: boolean; dejaConnecte: boolean }> | null>(null);
  const requestIdRef = useRef(0);

  const filterKey = JSON.stringify([selectedAnneeId, debouncedQ, fEtab, fPaiement, fAttest, fVol1, fBia, fPrime, anneeExamen]);
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 });
  const page = pageState.key === filterKey ? pageState.page : 1;
  const setPage = (p: number) => setPageState({ key: filterKey, page: p });
  const pageCount = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  function applyFilters(q: any) {
    q = q.eq("archive", false).eq("etablissement.actif", true);
    if (selectedAnneeId) q = q.eq("annee_id", selectedAnneeId);
    if (scopeEtabIds) q = q.in("etablissement_id", scopeEtabIds.length > 0 ? scopeEtabIds : ["00000000-0000-0000-0000-000000000000"]);
    const words = debouncedQ.replace(/[,()%*\\"]/g, " ").split(/\s+/).filter(Boolean);
    for (const w of words) q = q.or(SEARCH_FIELDS.map((f) => `${f}.ilike.%${w}%`).join(","));
    if (fEtab !== "all") q = q.eq("etablissement_id", fEtab);
    if (fPaiement !== "all") q = q.eq("paiement_effectue", fPaiement === "oui");
    // « Non signée » sert à relancer les familles : un élève majeur, qui n'a
    // aucune attestation à fournir, n'a rien à faire dans cette liste.
    if (fAttest === "oui") q = q.eq("attestation_signee", true);
    if (fAttest === "non") q = q.eq("attestation_signee", false).or(FILTRE_ATTESTATION_MANQUANTE());
    if (fVol1 !== "all") q = q.eq("vol1_effectue", fVol1 === "oui");
    if (fBia === "admis") q = q.not("bia_resultat", "is", null).neq("bia_resultat", "Non admis");
    if (fBia === "non") q = q.or("bia_resultat.is.null,bia_resultat.eq.Non admis");
    // Prime FFA : la FFA la borne par une année de naissance plancher, donc une
    // simple comparaison de dates suffit côté base.
    if (fPrime !== "all" && anneeExamen) {
      const plancher = dateNaissanceMin(anneeExamen);
      q = fPrime === "oui" ? q.gte("date_naissance", plancher) : q.lt("date_naissance", plancher);
    }
    return q.order("nom").order("prenom").order("id");
  }

  async function load() {
    if (scopeEtabIds === undefined || !selectedAnneeId) return;
    const requestId = ++requestIdRef.current;
    setFetching(true);
    const from = (page - 1) * PAGE_SIZE;
    const { data, count, error } = await applyFilters(
      supabase.from("eleves").select(ELEVES_LIST_SELECT, { count: "exact" }),
    ).range(from, from + PAGE_SIZE - 1);
    if (requestId !== requestIdRef.current) return;
    setFetching(false);
    setLoading(false);
    if (error) {
      // Out-of-range page (e.g. after deleting the last rows of the last page)
      if (page > 1 && error.code === "PGRST103") { setPage(1); return; }
      toast.error(`Erreur de chargement : ${error.message}`);
      return;
    }
    setEleves(data || []);
    setTotalCount(count ?? 0);
  }

  async function loadContext() {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    setProfileId(user.id);

    // Fetch profile first to determine role-based filtering
    const { data: prof } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .single();
    setProfile(prof);

    const isSARole = prof?.roles?.includes("superadmin");
    const isCoordRole = prof?.roles?.includes("coordinateur") && !isSARole;
    const isGerant =
      prof?.roles?.includes("gerant") && !isSARole && !isCoordRole;
    const etabIdsFromProfile = (ids: any, id: any): string[] =>
      ids?.length > 0 ? ids : id ? [id] : [];
    const coordEtabIds = etabIdsFromProfile(prof?.etablissement_ids, prof?.etablissement_id);
    const gerantEtabIds = etabIdsFromProfile(prof?.etablissement_ids, prof?.etablissement_id);
    const isPiloteRole = prof?.roles?.includes("pilote") && !isSARole && !isCoordRole && !isGerant;

    let scope: string[] | null = null;
    if (isCoordRole) {
      scope = coordEtabIds;
    } else if (isGerant) {
      scope = gerantEtabIds;
    } else if (isPiloteRole) {
      const { data: peData } = await supabase
        .from("pilote_etablissements")
        .select("etablissement_id")
        .eq("pilote_id", user.id);
      scope = (peData || []).map((x: any) => x.etablissement_id);
    }

    const [etR, aR, pR, profR, pilotesR] = await Promise.all([
      isCoordRole && coordEtabIds.length > 0
        ? supabase.from("etablissements").select("*").in("id", coordEtabIds).order("nom")
        : supabase.from("etablissements").select("*").eq("actif", true).order("nom"),
      supabase.from("aeronefs").select("*").eq("actif", true).order("type_aeronef"),
      supabase.from("parametres").select("cle,valeur").in("cle", ["prix_inscription", "vol2_sans_bia", "prime_ffplum"]),
      fetchAll((from, to) => supabase.from("profiles").select("email, nom, prenom, telephone").contains("roles", ["parent"]).order("id").range(from, to)),
      supabase.from("profiles").select("id, nom, prenom").contains("roles", ["pilote"]).eq("actif", true).order("nom"),
    ]);
    setEtablissements((etR.data || []).filter((e: any) => e.actif !== false));
    setAeronefs(aR.data || []);
    setPilotes(pilotesR.data || []);
    const params: Record<string, string> = {};
    for (const row of pR.data || []) params[row.cle] = row.valeur;
    if (params.prix_inscription) setDefaultMontant(params.prix_inscription);
    setVol2SansBia(params.vol2_sans_bia === "true");
    setPrimeFfplum(params.prime_ffplum ?? "40");
    // Build email → profile map for parent name sync
    const pmap: Record<string, any> = {};
    for (const p of profR.data || []) {
      if (p.email) pmap[p.email.toLowerCase()] = p;
    }
    setParentProfiles(pmap);
    setScopeEtabIds(scope);
  }

  useEffect(() => {
    loadContext();
  }, []);

  useEffect(() => {
    setSelected(null);
  }, [selectedAnneeId]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(searchQ.trim()), 300);
    return () => clearTimeout(t);
  }, [searchQ]);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [filterKey, page]);

  useEffect(() => {
    load();
  }, [scopeEtabIds, filterKey, page]);

  async function loadEmailLogs(eleve: any) {
    if (!eleve?.parent_email) return;
    setEmailLogs([]);
    setEmailLogsLoading(true);
    try {
      const res = await fetch(`/api/email/logs?email=${encodeURIComponent(eleve.parent_email)}`);
      const data = await res.json();
      setEmailLogs(data.logs ?? []);
    } catch {
      setEmailLogs([]);
    } finally {
      setEmailLogsLoading(false);
    }
  }

  useEffect(() => {
    if (selected) loadEmailLogs(selected);
    else setEmailLogs([]);
  }, [selected?.id]);

  // « Le compte est-il activé ? » n'avait pas de réponse à l'écran : un compte
  // créé par l'import existe sans que personne ne s'y soit jamais connecté.
  // Seule une connexion réellement advenue le dit, et elle vit dans auth.users,
  // que le navigateur ne lit pas : la fonction statut_acces_parents la rapporte.
  async function chargerAccesParents(eleve: any) {
    const emails = [eleve?.parent_email, eleve?.parent2_email]
      .map((e: any) => String(e ?? "").trim().toLowerCase())
      .filter(Boolean);
    if (!emails.length) {
      setAccesParents({});
      return;
    }
    const { data, error } = await supabase.rpc("statut_acces_parents", { p_emails: emails });
    if (error) {
      setAccesParents(null);
      return;
    }
    const map: Record<string, { aCompte: boolean; dejaConnecte: boolean }> = {};
    for (const row of (data as any[]) || []) {
      map[String(row.email).toLowerCase()] = { aCompte: !!row.a_compte, dejaConnecte: !!row.deja_connecte };
    }
    setAccesParents(map);
  }

  const peutVoirAcces = ["superadmin", "coordinateur", "gerant"].some((r) => profile?.roles?.includes(r));

  useEffect(() => {
    if (peutVoirAcces && selected?.id) chargerAccesParents(selected);
    else setAccesParents(null);
  }, [selected?.id, peutVoirAcces]);

  async function chargerPieces(eleveId: string) {
    setPieces(null);
    const { data } = await supabase
      .from("pieces_identite")
      .select("id, titulaire, titulaire_nom, fichier_nom, deposee_le")
      .eq("eleve_id", eleveId);
    setPieces(data || []);
  }

  useEffect(() => {
    if (!hasPieceIdentite) return;
    if (selected?.id) chargerPieces(selected.id);
    else setPieces(null);
  }, [selected?.id, hasPieceIdentite]);

  // Current page rows, already filtered server-side
  const filtered = eleves;

  const activeFilters = [fEtab, fPaiement, fAttest, fVol1, fBia].filter(
    (f) => f !== "all",
  ).length;

  // Pilots: read-only access to their établissements, can only edit statuts + vols
  const isPiloteOnly = !!profile && profile.roles?.includes("pilote") && !profile.roles?.includes("superadmin") && !profile.roles?.includes("coordinateur") && !profile.roles?.includes("gerant");
  const isSuperadmin = !!profile?.roles?.includes("superadmin");
  const canBulk = isSuperadmin || !!profile?.roles?.includes("gerant");
  // La copie d'une carte d'identité ne descend pas plus bas que l'administration
  // du club : ni pilote, ni gérant d'établissement, ni formateur.
  const peutVoirCni = hasPieceIdentite && (isSuperadmin || !!profile?.roles?.includes("coordinateur"));
  // Qui peut envoyer un email d'accès : les mêmes rôles que /api/invite accepte.
  const canInviter = isSuperadmin || !!profile?.roles?.includes("coordinateur") || !!profile?.roles?.includes("gerant");
  // Bulk actions only ever touch rows the user can currently see.
  const visibleSelected = filtered.filter((e) => selectedIds.has(e.id));

  /** Retire un document et toutes les lignes qui le désignent. */
  async function supprimerPiece(piece: any) {
    const { data: jumelles } = await supabase
      .from("pieces_identite")
      .select("id")
      .eq("fichier_path", piece.fichier_path);
    const { error } = await supabase
      .from("pieces_identite")
      .delete()
      .eq("fichier_path", piece.fichier_path);
    if (error) {
      toast.error(`Suppression impossible (${error.message})`);
      return;
    }
    await supabase.storage.from("pieces-identite").remove([piece.fichier_path]);
    toast.success(
      (jumelles?.length ?? 1) > 1
        ? "Piece d'identite supprimee (elle etait rattachee a plusieurs eleves)"
        : "Piece d'identite supprimee",
    );
    if (selected?.id) chargerPieces(selected.id);
  }

  /** Toutes les pièces d'identité de la sélection courante, en un seul PDF. */
  async function telechargerToutesLesCni() {
    setCniEnCours(true);
    try {
      const params = new URLSearchParams();
      if (selectedAnneeId) params.set("annee_id", selectedAnneeId);
      if (fEtab !== "all") params.set("etablissement_id", fEtab);
      const res = await fetch(`/api/piece-identite/toutes?${params}`);
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        toast.error(json.error || "Téléchargement impossible");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `pieces-identite_${new Date().toISOString().slice(0, 10)}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Téléchargement impossible");
    } finally {
      setCniEnCours(false);
    }
  }

  function calcPrix(aeronefId: string, minutes: string): string {
    if (!aeronefId || !minutes) return "";
    const a = aeronefs.find((x) => x.id === aeronefId);
    if (!a) return "";
    return ((parseInt(minutes) / 60) * a.prix_heure).toFixed(2);
  }

  function updateVol1Aeronef(aeronefId: string) {
    setForm((f) => ({
      ...f,
      vol1_aeronef_id: aeronefId,
      vol1_prix: calcPrix(aeronefId, f.vol1_temps_minutes),
    }));
  }
  function updateVol1Temps(mins: string) {
    setForm((f) => ({
      ...f,
      vol1_temps_minutes: mins,
      vol1_prix: calcPrix(f.vol1_aeronef_id, mins),
    }));
  }
  function updateVol2Aeronef(aeronefId: string) {
    setForm((f) => ({
      ...f,
      vol2_aeronef_id: aeronefId,
      vol2_prix: calcPrix(aeronefId, f.vol2_temps_minutes),
    }));
  }
  function updateVol2Temps(mins: string) {
    setForm((f) => ({
      ...f,
      vol2_temps_minutes: mins,
      vol2_prix: calcPrix(f.vol2_aeronef_id, mins),
    }));
  }
  function updateVol3Aeronef(aeronefId: string) {
    setForm((f) => ({
      ...f,
      vol3_aeronef_id: aeronefId,
      vol3_prix: calcPrix(aeronefId, f.vol3_temps_minutes),
    }));
  }
  function updateVol3Temps(mins: string) {
    setForm((f) => ({
      ...f,
      vol3_temps_minutes: mins,
      vol3_prix: calcPrix(f.vol3_aeronef_id, mins),
    }));
  }

  function openCreate() {
    setEditingId(null);
    setShowParent2(false);
    const premier = etablissements[0]?.id || "";
    setForm({ ...emptyForm, paiement_montant: String(montantPourEtab(premier)), etablissement_id: premier });
    setFormError(null);
    setShowForm(true);
  }

  function parseAdresse(adresse: string | null | undefined) {
    if (!adresse) return { rue: "", cp: "", ville: "" };
    // Format saved: "rue, CP ville"  e.g. "5 Rue Jean Pierre, 33260 La Teste"
    const commaIdx = adresse.indexOf(", ");
    if (commaIdx === -1) {
      // Maybe just "CP ville" or just "rue"
      const m = adresse.match(/^(\d{5})\s+(.+)$/);
      return m ? { rue: "", cp: m[1], ville: m[2] } : { rue: adresse, cp: "", ville: "" };
    }
    const rue = adresse.slice(0, commaIdx);
    const rest = adresse.slice(commaIdx + 2);
    const m = rest.match(/^(\d{5})\s+(.+)$/);
    return m ? { rue, cp: m[1], ville: m[2] } : { rue, cp: "", ville: rest };
  }

  function openEdit(s: any) {
    setEditingId(s.id);
    setShowParent2(!!s.parent2_email);
    const addr = parseAdresse(s.adresse);
    setForm({
      nom: s.nom,
      prenom: s.prenom,
      date_naissance: s.date_naissance,
      lieu_naissance: s.lieu_naissance || "",
      adresse_rue: addr.rue,
      adresse_cp: addr.cp,
      adresse_ville: addr.ville,
      etablissement_id: s.etablissement_id || "",
      classe: s.classe || "",
      parent_nom: s.parent_nom,
      parent_prenom: s.parent_prenom,
      parent_email: s.parent_email,
      parent_telephone: s.parent_telephone,
      parent2_nom: s.parent2_nom || "",
      parent2_prenom: s.parent2_prenom || "",
      parent2_email: s.parent2_email || "",
      parent2_telephone: s.parent2_telephone || "",
      paiement_effectue: s.paiement_effectue,
      paiement_mode: s.paiement_mode || "",
      paiement_montant: String(s.paiement_montant || 80),
      attestation_signee: s.attestation_signee,
      attestation_parent_signataire: s.attestation_parent_signataire || "",
      vol_fi_mode: s.vol_fi_mode || false,
      vol1_effectue: s.vol1_effectue,
      vol1_temps_minutes: String(s.vol1_temps_minutes || ""),
      vol1_aeronef_id: s.vol1_aeronef_id || "",
      vol1_prix: String(s.vol1_prix || ""),
      vol1_pilote_nom: s.vol1_pilote_nom || "",
      vol1_numero_aerogest: s.vol1_numero_aerogest || "",
      vol2_autorise: s.vol2_autorise,
      vol2_effectue: s.vol2_effectue,
      vol2_refuse: s.vol2_refuse || false,
      vol2_temps_minutes: String(s.vol2_temps_minutes || ""),
      vol2_aeronef_id: s.vol2_aeronef_id || "",
      vol2_prix: String(s.vol2_prix || ""),
      vol2_pilote_nom: s.vol2_pilote_nom || "",
      vol2_numero_aerogest: s.vol2_numero_aerogest || "",
      vol3_autorise: s.vol3_autorise || false,
      vol3_effectue: s.vol3_effectue || false,
      vol3_refuse: s.vol3_refuse || false,
      vol3_temps_minutes: String(s.vol3_temps_minutes || ""),
      vol3_aeronef_id: s.vol3_aeronef_id || "",
      vol3_prix: String(s.vol3_prix || ""),
      vol3_pilote_nom: s.vol3_pilote_nom || "",
      vol3_numero_aerogest: s.vol3_numero_aerogest || "",
      bia_passe: s.bia_passe,
      bia_resultat: s.bia_resultat || "",
      bia_mention: (s as any).bia_mention || "",
      bia_date: s.bia_date || "",
      commentaires: s.commentaires || "",
      attestation_url_manual: s.attestation_url || "",
    });
    setFormError(null);
    setShowForm(true);
  }

  async function logActivity(action: string, recordId: string, details: any) {
    try {
      await supabase.from("activity_logs").insert({
        user_id: profileId,
        action,
        table_name: "eleves",
        record_id: recordId,
        details,
      });
    } catch {}
  }

  async function handleSave() {
    setFormError(null);
    // Pilots can only edit, not create
    if (isPiloteOnly && !editingId) return;
    if (!isPiloteOnly) {
      if (!form.nom.trim() || !form.prenom.trim() || !form.date_naissance) {
        setFormError("Nom, prenom et date de naissance obligatoires.");
        return;
      }
      if (!form.parent_email.trim()) {
        setFormError("Email parent obligatoire.");
        return;
      }
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(form.parent_email.trim())) {
        setFormError("Format d'email parent invalide.");
        return;
      }
      if (form.date_naissance && new Date(form.date_naissance) > new Date()) {
        setFormError("La date de naissance ne peut pas être dans le futur.");
        return;
      }
      const email2 = form.parent2_email.trim();
      if (email2) {
        if (!emailRegex.test(email2)) {
          setFormError("Format d'email du second parent invalide.");
          return;
        }
        if (email2.toLowerCase() === form.parent_email.trim().toLowerCase()) {
          setFormError("Les deux parents doivent avoir des adresses email différentes.");
          return;
        }
      }
    }
    if (!anneeId && !isPiloteOnly) {
      setFormError("Aucune année scolaire sélectionnée.");
      return;
    }
    setSaving(true);

    const original = editingId
      ? eleves.find((e: any) => e.id === editingId) ?? (selected?.id === editingId ? selected : null)
      : null;
    const montantParse = parseFloat(String(form.paiement_montant).replace(",", "."));
    const montantSaisi = Number.isFinite(montantParse) ? montantParse : montantPourEtab(form.etablissement_id);
    const attestationDate = form.attestation_signee
      ? (original?.attestation_signee && original?.attestation_date ? original.attestation_date : new Date().toISOString())
      : null;

    // Pilot-only payload: only statuts + vols
    if (isPiloteOnly && editingId) {
      const pilotePayload: any = {
        paiement_effectue: form.paiement_effectue,
        paiement_mode: form.paiement_mode || null,
        paiement_montant: form.paiement_effectue ? montantSaisi : null,
        attestation_signee: form.attestation_signee,
        attestation_parent_signataire: form.attestation_signee ? (form.attestation_parent_signataire || `${form.parent_prenom} ${form.parent_nom}`) : null,
        attestation_date: attestationDate,
        vol_fi_mode: form.vol_fi_mode,
        vol1_effectue: form.vol1_effectue,
        vol1_temps_minutes: form.vol1_effectue && form.vol1_temps_minutes ? parseInt(form.vol1_temps_minutes) : null,
        vol1_aeronef_id: form.vol1_aeronef_id || null,
        vol1_prix: form.vol1_prix ? parseFloat(form.vol1_prix) : null,
        vol1_pilote_nom: form.vol1_pilote_nom || null,
        vol1_numero_aerogest: form.vol1_numero_aerogest || null,
        // En mode FI : vol2 est automatiquement complété avec les mêmes données
        vol2_autorise: form.vol_fi_mode ? form.vol1_effectue : form.vol2_autorise,
        vol2_effectue: form.vol_fi_mode ? form.vol1_effectue : form.vol2_effectue,
        vol2_refuse: form.vol_fi_mode ? false : form.vol2_refuse,
        vol2_temps_minutes: form.vol_fi_mode ? null : (form.vol2_effectue && form.vol2_temps_minutes ? parseInt(form.vol2_temps_minutes) : null),
        vol2_aeronef_id: form.vol_fi_mode ? null : (form.vol2_aeronef_id || null),
        vol2_prix: form.vol_fi_mode ? null : (form.vol2_prix ? parseFloat(form.vol2_prix) : null),
        vol2_pilote_nom: form.vol_fi_mode ? null : (form.vol2_pilote_nom || null),
        vol2_numero_aerogest: form.vol_fi_mode ? null : (form.vol2_numero_aerogest || null),
        vol3_autorise: form.vol3_autorise,
        vol3_effectue: form.vol3_effectue,
        vol3_refuse: form.vol3_refuse,
        vol3_temps_minutes: form.vol3_effectue && form.vol3_temps_minutes ? parseInt(form.vol3_temps_minutes) : null,
        vol3_aeronef_id: form.vol3_aeronef_id || null,
        vol3_prix: form.vol3_prix ? parseFloat(form.vol3_prix) : null,
        vol3_pilote_nom: form.vol3_pilote_nom || null,
        vol3_numero_aerogest: form.vol3_numero_aerogest || null,
        bia_passe: form.bia_passe,
        bia_resultat: form.bia_resultat || null,
        bia_mention: form.bia_resultat === "Mention" ? (form.bia_mention || null) : null,
        bia_date: form.bia_date || null,
      };
      const { error: piloteErr } = await supabase.from("eleves").update(pilotePayload).eq("id", editingId);
      setSaving(false);
      if (piloteErr) { setFormError(`Erreur: ${piloteErr.message}`); return; }
      setShowForm(false);
      if (selected && editingId) {
        const etab = etablissements.find((e: any) => e.id === selected.etablissement_id) ?? selected.etablissement;
        setSelected({ ...selected, ...pilotePayload, etablissement: etab ?? selected.etablissement });
      }
      load();
      return;
    }

    const payload: any = {
      nom: form.nom,
      prenom: form.prenom,
      date_naissance: form.date_naissance,
      lieu_naissance: form.lieu_naissance || "—",
      adresse: [form.adresse_rue, [form.adresse_cp, form.adresse_ville].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null,
      etablissement_id: form.etablissement_id || null,
      classe: form.classe || "—",
      parent_nom: form.parent_nom,
      parent_prenom: form.parent_prenom,
      parent_email: form.parent_email,
      parent_telephone: form.parent_telephone,
      parent2_nom: form.parent2_nom.trim() || null,
      parent2_prenom: form.parent2_prenom.trim() || null,
      parent2_email: form.parent2_email.trim().toLowerCase() || null,
      parent2_telephone: form.parent2_telephone.trim() || null,
      paiement_effectue: form.paiement_effectue,
      paiement_mode: form.paiement_mode || null,
      paiement_montant: form.paiement_effectue ? montantSaisi : null,
      attestation_signee: form.attestation_signee,
      attestation_parent_signataire: form.attestation_signee
        ? form.attestation_parent_signataire ||
          `${form.parent_prenom} ${form.parent_nom}`
        : null,
      attestation_date: attestationDate,
      vol_fi_mode: form.vol_fi_mode,
      vol1_effectue: form.vol1_effectue,
      vol1_temps_minutes: form.vol1_effectue && form.vol1_temps_minutes ? parseInt(form.vol1_temps_minutes) : null,
      vol1_aeronef_id: form.vol1_aeronef_id || null,
      vol1_prix: form.vol1_prix ? parseFloat(form.vol1_prix) : null,
      vol1_pilote_nom: form.vol1_pilote_nom || null,
      vol1_numero_aerogest: form.vol1_numero_aerogest || null,
      // Mode FI : vol2 auto-complété avec le vol FI, sinon champs normaux
      vol2_autorise: form.vol_fi_mode ? form.vol1_effectue : form.vol2_autorise,
      vol2_effectue: form.vol_fi_mode ? form.vol1_effectue : form.vol2_effectue,
      vol2_refuse: form.vol_fi_mode ? false : form.vol2_refuse,
      vol2_temps_minutes: form.vol_fi_mode ? null : (form.vol2_effectue && form.vol2_temps_minutes ? parseInt(form.vol2_temps_minutes) : null),
      vol2_aeronef_id: form.vol_fi_mode ? null : (form.vol2_aeronef_id || null),
      vol2_prix: form.vol_fi_mode ? null : (form.vol2_prix ? parseFloat(form.vol2_prix) : null),
      vol2_pilote_nom: form.vol_fi_mode ? null : (form.vol2_pilote_nom || null),
      vol2_numero_aerogest: form.vol_fi_mode ? null : (form.vol2_numero_aerogest || null),
      vol3_autorise: form.vol3_autorise,
      vol3_effectue: form.vol3_effectue,
      vol3_refuse: form.vol3_refuse,
      vol3_temps_minutes: form.vol3_effectue && form.vol3_temps_minutes ? parseInt(form.vol3_temps_minutes) : null,
      vol3_aeronef_id: form.vol3_aeronef_id || null,
      vol3_prix: form.vol3_prix ? parseFloat(form.vol3_prix) : null,
      vol3_pilote_nom: form.vol3_pilote_nom || null,
      vol3_numero_aerogest: form.vol3_numero_aerogest || null,
      bia_passe: form.bia_passe,
      bia_resultat: form.bia_resultat || null,
      bia_mention: form.bia_resultat === "Mention" ? (form.bia_mention || null) : null,
      bia_date: form.bia_date || null,
      commentaires: form.commentaires || null,
    };
    // Only update attestation_url if a new file was uploaded
    if (form.attestation_url_manual)
      payload.attestation_url = form.attestation_url_manual;
    // An existing student keeps its school year; only new students go into the active year.
    if (!editingId) payload.annee_id = anneeId;
    const parentEmail = (form.parent_email || "").trim().toLowerCase();
    payload.parent_email = parentEmail;
    const { data: parentProfile } = parentEmail
      ? await supabase.from("profiles").select("id").ilike("email", parentEmail).maybeSingle()
      : { data: null };
    if (parentProfile) {
      payload.parent_id = parentProfile.id;
    } else if (original && (original.parent_email || "").toLowerCase() !== parentEmail) {
      payload.parent_id = null;
    }
    // Second parent : rattaché au compte existant qui porte la même adresse, sinon délié
    const parent2Email = payload.parent2_email || "";
    const { data: parent2Profile } = parent2Email
      ? await supabase.from("profiles").select("id").ilike("email", parent2Email).maybeSingle()
      : { data: null };
    payload.parent2_id = parent2Profile?.id ?? null;

    let result;
    if (editingId) {
      result = await supabase
        .from("eleves")
        .update(payload)
        .eq("id", editingId);
      if (!result.error)
        await logActivity("update", editingId, { changes: payload });
    } else {
      result = await supabase
        .from("eleves")
        .insert(payload)
        .select("id")
        .single();
      if (!result.error && result.data)
        await logActivity("create", result.data.id, payload);
    }
    setSaving(false);
    if (result.error) {
      setFormError(`Erreur: ${result.error.message}`);
      return;
    }
    setShowForm(false);
    if (selected && editingId) {
      // Update fiche immediately with saved payload, then re-fetch in background for joins
      const etab = etablissements.find((e: any) => e.id === payload.etablissement_id) ?? selected.etablissement;
      setSelected({ ...selected, ...payload, etablissement: etab ?? selected.etablissement });
      supabase
        .from("eleves")
        .select("*, etablissement:etablissements(*), vol1_aeronef:aeronefs!vol1_aeronef_id(type_aeronef,immatriculation,prix_heure), vol2_aeronef:aeronefs!vol2_aeronef_id(type_aeronef,immatriculation,prix_heure), vol3_aeronef:aeronefs!vol3_aeronef_id(type_aeronef,immatriculation,prix_heure)")
        .eq("id", editingId)
        .single()
        .then(({ data }) => { if (data) setSelected(data); });
    } else {
      setSelected(null);
    }
    load();
  }

  async function handleExport() {
    const tid = toast.loading("Préparation de l'export…");
    const { data: allRows, error } = await fetchAll((from, to) =>
      applyFilters(supabase.from("eleves").select(ELEVES_EXPORT_SELECT)).range(from, to),
    );
    toast.dismiss(tid);
    if (error) { toast.error(`Erreur lors de l'export : ${error.message}`); return; }
    const headers = ["Nom","Prenom","Date naissance","Lieu naissance","Adresse","Etablissement","Classe","Parent nom","Parent prenom","Email parent","Tel parent","Parent 2 nom","Parent 2 prenom","Email parent 2","Tel parent 2","Paiement","Montant","Mode paiement","Attestation","Prime FFA","Vol 1","Temps vol 1 (min)","Prix vol 1","BIA resultat","Vol 2 autorise","Vol 2","Vol 2 refuse","Temps vol 2 (min)","Prix vol 2","Vol ULM autorise","Vol ULM","Temps vol ULM (min)","Prix vol ULM","Commentaires"];
    const rows = allRows.map((s: any) => [
      s.nom, s.prenom,
      s.date_naissance ? new Date(s.date_naissance).toLocaleDateString("fr-FR") : "",
      s.lieu_naissance || "",
      s.adresse || "",
      s.etablissement?.nom || "",
      s.classe || "",
      s.parent_nom || "", s.parent_prenom || "", s.parent_email || "", s.parent_telephone || "",
      s.parent2_nom || "", s.parent2_prenom || "", s.parent2_email || "", s.parent2_telephone || "",
      s.paiement_effectue ? "Oui" : "Non",
      s.paiement_montant || "",
      s.paiement_mode || "",
      s.attestation_signee ? "Oui" : "Non",
      (() => { const e = eligiblePrimeFfa(s.date_naissance, anneeExamen); return e === null ? "" : e ? "Eligible" : "Trop age"; })(),
      s.vol1_effectue ? "Oui" : "Non",
      s.vol1_temps_minutes || "",
      s.vol1_prix || "",
      s.bia_resultat || "",
      s.vol2_autorise ? "Oui" : "Non",
      s.vol2_effectue ? "Oui" : "Non",
      s.vol2_refuse ? "Oui" : "Non",
      s.vol2_temps_minutes || "",
      s.vol2_prix || "",
      s.vol3_autorise ? "Oui" : "Non",
      s.vol3_effectue ? "Oui" : "Non",
      s.vol3_temps_minutes || "",
      s.vol3_prix || "",
      s.commentaires || "",
    ].map(v => `"${String(v).replace(/"/g, '""')}"`));
    const csv = [headers.join(";"), ...rows.map(r => r.join(";"))].join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `eleves_bia_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function exportFFA() {
    // Open the window synchronously so the popup blocker doesn't reject it after the fetch
    const w = window.open("", "_blank");
    if (!w) { toast.error("Fenêtre bloquée — autorise les popups"); return; }
    const { data: biaStudents, error } = await fetchAll((from, to) =>
      applyFilters(supabase.from("eleves").select(ELEVES_EXPORT_SELECT)).eq("bia_passe", true).range(from, to),
    );
    if (error) { w.close(); toast.error(`Erreur lors de l'export : ${error.message}`); return; }
    if (biaStudents.length === 0) { w.close(); toast.info("Aucun élève avec BIA dans la sélection actuelle"); return; }
    const date = new Date().toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" });
    const esc = (v: any) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    // La prime n'est due que pour les reçus assez jeunes : le club voit d'un coup
    // d'œil ce qu'il peut réellement demander.
    let nbPrimes = 0;
    const rows = biaStudents.map((s: any) => {
      const recu = s.bia_resultat && s.bia_resultat !== "Non admis";
      const mention = s.bia_resultat === "Mention";
      const eligible = eligiblePrimeFfa(s.date_naissance, anneeExamen);
      const prime = recu && eligible === true;
      if (prime) nbPrimes++;
      return `<tr>
        <td>${esc(s.nom)}</td>
        <td>${esc(s.prenom)}</td>
        <td>${esc(s.etablissement?.nom || "—")}</td>
        <td>${s.date_naissance ? new Date(s.date_naissance).toLocaleDateString("fr-FR") : "—"}</td>
        <td class="${recu ? "ok" : "ko"}">${recu ? "Reçu" : "Non reçu"}</td>
        <td class="${mention ? "ok" : ""}">${mention ? "Oui" : "Non"}</td>
        <td>${mention && (s as any).bia_mention ? esc((s as any).bia_mention) : "—"}</td>
        <td class="${prime ? "ok" : "ko"}">${prime ? "Oui" : eligible === false ? "Non — trop âgé" : eligible === null ? "?" : "Non — non reçu"}</td>
      </tr>`;
    }).join("");
    const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8"/>
<title>Résultats BIA — Export FFA</title>
<style>
  body { font-family: Arial, sans-serif; font-size: 11px; color: #111; margin: 20px; }
  h1 { font-size: 16px; margin-bottom: 4px; }
  p.sub { color: #555; margin-bottom: 16px; font-size: 10px; }
  table { border-collapse: collapse; width: 100%; }
  th { background: #1b3a5c; color: #fff; padding: 6px 10px; text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: .5px; }
  td { padding: 5px 10px; border-bottom: 1px solid #e5e7eb; }
  tr:nth-child(even) td { background: #f9fafb; }
  .ok { color: #15803d; font-weight: 700; }
  .ko { color: #b91c1c; font-weight: 700; }
  @media print { @page { size: A4 landscape; margin: 15mm; } }
</style>
</head>
<body>
<h1>Résultats BIA — Liste pour la FFA</h1>
<p class="sub">Exporté le ${date} · ${biaStudents.length} élève(s)${anneeExamen ? ` · session ${anneeExamen}` : ""} · ${nbPrimes} prime(s) de ${MONTANT_PRIME_FFA} € = ${nbPrimes * MONTANT_PRIME_FFA} €</p>
<table>
  <thead><tr>
    <th>Nom</th><th>Prénom</th><th>Établissement</th><th>Date de naissance</th>
    <th>Résultat</th><th>Mention</th><th>Type de mention</th><th>Prime ${MONTANT_PRIME_FFA} €</th>
  </tr></thead>
  <tbody>${rows}</tbody>
</table>
</body>
</html>`;
    w.document.write(html);
    w.document.close();
    w.focus();
    w.print();
  }

  async function doDelete(id: string) {
    const { error } = await supabase.from("eleves").delete().eq("id", id);
    if (error) { toast.error("Erreur lors de la suppression"); return; }
    await logActivity("delete", id, { nom: selected?.nom, prenom: selected?.prenom });
    toast.success("Élève supprimé");
    setSelected(null);
    load();
  }

  function handleDelete(id: string) {
    const s = selected;
    setConfirmAction({
      title: "Supprimer l'élève",
      message: `Supprimer définitivement ${s?.prenom ?? ""} ${s?.nom ?? ""} ?\nCette action est irréversible.`,
      variant: "danger",
      onConfirm: () => doDelete(id),
    });
  }

  async function handleSkipVol1(id: string, currentValue: boolean) {
    const newValue = !currentValue;
    const { error } = await supabase.from("eleves").update({ vol1_skippe: newValue }).eq("id", id);
    if (error) { toast.error("Erreur lors de la mise à jour"); return; }
    toast.success(newValue ? "Vol 1 marqué comme décliné — Vol 2 autorisé" : "Dispense Vol 1 annulée");
    setSelected((prev: any) => prev ? { ...prev, vol1_skippe: newValue } : prev);
    load();
  }

  async function doAbandon(id: string, currentValue: boolean) {
    const newValue = !currentValue;
    const { error } = await supabase.from("eleves").update({ abandonne: newValue }).eq("id", id);
    if (error) { toast.error("Erreur lors de la mise à jour"); return; }
    await logActivity("update", id, { abandonne: newValue, nom: selected?.nom, prenom: selected?.prenom });
    toast.success(newValue ? "Élève marqué comme abandonné" : "Abandon annulé");
    // Refresh selected
    setSelected((prev: any) => prev ? { ...prev, abandonne: newValue } : prev);
    load();
  }

  function handleAbandon(id: string, currentValue: boolean) {
    const s = selected;
    if (currentValue) {
      // Undoing abandon — no confirmation needed
      doAbandon(id, currentValue);
      return;
    }
    setConfirmAction({
      title: "Marquer comme abandonné",
      message: `${s?.prenom ?? ""} ${s?.nom ?? ""} ne participera pas au vol.\n\nL'élève reste visible dans le système pour le suivi des subventions BIA.`,
      variant: "danger",
      onConfirm: () => doAbandon(id, currentValue),
    });
  }

  // ══════════════════════════════════════════════════
  // FORM MODAL — defined here so it can be used in both fiche and table views
  // ══════════════════════════════════════════════════
  const formModal = showForm ? (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="absolute inset-0 bg-black/40" onClick={() => setShowForm(false)} />
      <div
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className="relative bg-white rounded-2xl p-6 w-full max-w-3xl shadow-xl max-h-[90vh] overflow-auto"
      >
        <div className="flex items-center justify-between mb-5">
          <div>
            <h3 className="text-lg font-bold text-gray-900">
              {editingId ? "Editer l'eleve" : "Inscrire un eleve"}
            </h3>
            {!editingId && anneeLabel && (
              <p className="text-xs text-gray-500 mt-0.5">
                Inscription sur l&apos;année <strong className="text-brand-600">{anneeLabel}</strong> — celle choisie dans le sélecteur du menu.
              </p>
            )}
          </div>
          <button
            onClick={() => setShowForm(false)}
            className="p-1.5 rounded-lg hover:bg-gray-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {formError && (
          <div className="mb-4 p-3 rounded-lg bg-red-50 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
            <p className="text-sm text-red-700">{formError}</p>
          </div>
        )}

        {/* Identite — hidden for pilots */}
        {!isPiloteOnly && <div className="mb-5">
          <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-3">
            Identite
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="label">Nom *</label>
              <input
                value={form.nom}
                onChange={(e) => setForm({ ...form, nom: e.target.value })}
                className="input"
              />
            </div>
            <div>
              <label className="label">Prenom *</label>
              <input
                value={form.prenom}
                onChange={(e) => setForm({ ...form, prenom: e.target.value })}
                className="input"
              />
            </div>
            <div>
              <label className="label">Date naissance *</label>
              <input
                type="date"
                value={form.date_naissance}
                onChange={(e) =>
                  setForm({ ...form, date_naissance: e.target.value })
                }
                className="input"
              />
            </div>
            <div>
              <label className="label">Lieu naissance</label>
              <input
                value={form.lieu_naissance}
                onChange={(e) =>
                  setForm({ ...form, lieu_naissance: e.target.value })
                }
                className="input"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="label">Adresse postale</label>
              <input
                value={form.adresse_rue}
                onChange={(e) => setForm({ ...form, adresse_rue: e.target.value })}
                className="input"
                placeholder="5 rue Jean Pierre"
              />
            </div>
            <div>
              <label className="label">Code postal</label>
              <input
                value={form.adresse_cp}
                onChange={(e) => setForm({ ...form, adresse_cp: e.target.value })}
                className="input"
                placeholder="33260"
              />
            </div>
            <div>
              <label className="label">Ville</label>
              <input
                value={form.adresse_ville}
                onChange={(e) => setForm({ ...form, adresse_ville: e.target.value })}
                className="input"
                placeholder="La Teste-de-Buch"
              />
            </div>
            <div>
              <label className="label">Etablissement</label>
              <select
                value={form.etablissement_id}
                onChange={(e) => {
                  const intact = String(form.paiement_montant) === String(montantPourEtab(form.etablissement_id));
                  setForm({
                    ...form,
                    etablissement_id: e.target.value,
                    ...(intact ? { paiement_montant: String(montantPourEtab(e.target.value)) } : {}),
                  });
                }}
                className="select"
              >
                <option value="">—</option>
                {etablissements.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.nom}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Classe</label>
              <input
                value={form.classe}
                onChange={(e) => setForm({ ...form, classe: e.target.value })}
                className="input"
              />
            </div>
          </div>
        </div>}

        {/* Parent — hidden for pilots */}
        {!isPiloteOnly && <div className="mb-5">
          <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-3">
            Responsable legal
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label">Nom parent</label>
              <input
                value={form.parent_nom}
                onChange={(e) =>
                  setForm({ ...form, parent_nom: e.target.value })
                }
                className="input"
              />
            </div>
            <div>
              <label className="label">Prenom parent</label>
              <input
                value={form.parent_prenom}
                onChange={(e) =>
                  setForm({ ...form, parent_prenom: e.target.value })
                }
                className="input"
              />
            </div>
            <div>
              <label className="label">Email parent *</label>
              <input
                type="email"
                value={form.parent_email}
                onChange={(e) =>
                  setForm({ ...form, parent_email: e.target.value })
                }
                className="input"
              />
            </div>
            <div>
              <label className="label">Telephone parent</label>
              <input
                value={form.parent_telephone}
                onChange={(e) =>
                  setForm({ ...form, parent_telephone: e.target.value })
                }
                className="input"
              />
            </div>
          </div>
        </div>}

        {/* Second responsable légal — familles séparées */}
        {!isPiloteOnly && hasSecondParent && <div className="mb-5">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400">
              Second responsable legal
            </h4>
            {!showParent2 && (
              <button type="button" onClick={() => setShowParent2(true)} className="text-xs font-semibold text-brand-500 hover:underline">
                + Ajouter un second parent
              </button>
            )}
          </div>
          {showParent2 ? (
            <>
              <p className="text-xs text-gray-500 mb-3">
                Les deux parents reçoivent les emails et peuvent réserver ou annuler un vol. Laissez vide s'il n'y en a qu'un.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label">Nom</label>
                  <input
                    value={form.parent2_nom}
                    onChange={(e) => setForm({ ...form, parent2_nom: e.target.value })}
                    className="input"
                  />
                </div>
                <div>
                  <label className="label">Prenom</label>
                  <input
                    value={form.parent2_prenom}
                    onChange={(e) => setForm({ ...form, parent2_prenom: e.target.value })}
                    className="input"
                  />
                </div>
                <div>
                  <label className="label">Email</label>
                  <input
                    type="email"
                    value={form.parent2_email}
                    onChange={(e) => setForm({ ...form, parent2_email: e.target.value })}
                    className="input"
                  />
                </div>
                <div>
                  <label className="label">Telephone</label>
                  <input
                    value={form.parent2_telephone}
                    onChange={(e) => setForm({ ...form, parent2_telephone: e.target.value })}
                    className="input"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowParent2(false);
                  setForm({ ...form, parent2_nom: "", parent2_prenom: "", parent2_email: "", parent2_telephone: "" });
                }}
                className="mt-2 text-xs text-gray-400 hover:text-red-500"
              >
                Retirer le second parent
              </button>
            </>
          ) : (
            <p className="text-xs text-gray-400">Aucun second parent enregistré.</p>
          )}
        </div>}

        {/* Statuts */}
        <div className="mb-5">
          <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-3">
            Statuts administratifs
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-gray-200">
              <label className="flex items-center gap-2 cursor-pointer mb-2">
                <input
                  type="checkbox"
                  checked={form.paiement_effectue}
                  onChange={(e) =>
                    setForm({ ...form, paiement_effectue: e.target.checked })
                  }
                />
                <span className="text-sm font-semibold text-gray-700">
                  Paiement
                </span>
              </label>
              {form.paiement_effectue && (
                <>
                  <div className="mb-2">
                    <label className="label">Montant (E)</label>
                    <input
                      type="number"
                      value={form.paiement_montant}
                      onChange={(e) =>
                        setForm({ ...form, paiement_montant: e.target.value })
                      }
                      className="input"
                    />
                  </div>
                  <div>
                    <label className="label">Mode</label>
                    <input
                      value={form.paiement_mode}
                      onChange={(e) =>
                        setForm({ ...form, paiement_mode: e.target.value })
                      }
                      className="input"
                      placeholder="CB, cheque..."
                    />
                  </div>
                </>
              )}
            </div>
            <div className="p-3 rounded-lg border border-gray-200">
              <label className="flex items-center gap-2 cursor-pointer mb-2">
                <input
                  type="checkbox"
                  checked={form.attestation_signee}
                  onChange={(e) =>
                    setForm({ ...form, attestation_signee: e.target.checked })
                  }
                />
                <span className="text-sm font-semibold text-gray-700">
                  Attestation
                </span>
              </label>
              {estMajeur(form.date_naissance) && !form.attestation_signee && (
                <p className="mb-2 text-[11px] text-gray-400">
                  Eleve majeur : aucune autorisation parentale n&apos;est requise, et son
                  absence ne bloque ni la reservation ni le vol.
                </p>
              )}
              {form.attestation_signee && (
                <>
                  <div className="mb-2">
                    <label className="label">Signataire</label>
                    <input
                      value={form.attestation_parent_signataire}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          attestation_parent_signataire: e.target.value,
                        })
                      }
                      className="input"
                    />
                  </div>
                  <div>
                    <label className="label">Joindre un document</label>
                    <label className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg border-2 border-dashed border-brand-300 bg-brand-50/50 text-brand-500 font-semibold text-sm cursor-pointer hover:bg-brand-50 hover:border-brand-400 transition-all">
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" />
                        <polyline points="17 8 12 3 7 8" />
                        <line x1="12" y1="3" x2="12" y2="15" />
                      </svg>
                      {form.attestation_url_manual
                        ? "Document uploade ✓ — Cliquer pour changer"
                        : "Cliquer pour uploader (PDF, JPG, PNG)"}
                      <input
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const ext = file.name.split(".").pop();
                          const fileName = `${editingId || "nouveau"}/attestation_manuelle_${Date.now()}.${ext}`;
                          const { error } = await supabase.storage
                            .from("attestations")
                            .upload(fileName, file);
                          if (error) {
                            toast.error(`Erreur upload: ${error.message}`);
                            return;
                          }
                          setForm((f) => ({
                            ...f,
                            attestation_url_manual: fileName,
                          }));
                        }}
                      />
                    </label>
                    {form.attestation_url_manual && (
                      <div className="flex items-center justify-between mt-2 p-2 rounded-lg bg-emerald-50 border border-emerald-200">
                        <p className="text-xs text-emerald-700 font-medium truncate flex-1">
                          Fichier :{" "}
                          {form.attestation_url_manual.split("/").pop()}
                        </p>
                        <button
                          type="button"
                          onClick={async () => {
                            {
                              await supabase.storage
                                .from("attestations")
                                .remove([form.attestation_url_manual]);
                              if (editingId) {
                                await supabase
                                  .from("eleves")
                                  .update({ attestation_url: null })
                                  .eq("id", editingId);
                              }
                              toast.success("Document supprimé");
                              setForm((f) => ({
                                ...f,
                                attestation_url_manual: "",
                              }));
                              if (selected) {
                                setSelected({
                                  ...selected,
                                  attestation_url: null,
                                });
                              }
                            }
                          }}
                          className="ml-2 text-red-500 hover:text-red-700 text-xs font-semibold flex items-center gap-1"
                        >
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            width="12"
                            height="12"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M3 6h18" />
                            <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" />
                          </svg>
                          Supprimer
                        </button>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
            <div className="p-3 rounded-lg border border-gray-200">
              <label className="flex items-center gap-2 cursor-pointer mb-2">
                <input
                  type="checkbox"
                  checked={form.bia_passe}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      bia_passe: e.target.checked,
                      // Si on décoche BIA, on efface aussi le résultat et on révoque l'autorisation vol 2
                      ...(!e.target.checked ? { bia_resultat: "", vol2_autorise: false } : {}),
                    })
                  }
                />
                <span className="text-sm font-semibold text-gray-700">BIA</span>
              </label>
              {form.bia_passe && (
                <>
                  <div className="mb-2">
                    <label className="label">Resultat</label>
                    <select
                      value={form.bia_resultat}
                      onChange={(e) => {
                        const r = e.target.value;
                        setForm({
                          ...form,
                          bia_resultat: r,
                          // Sync vol2_autorise automatically: true if BIA passed, false otherwise.
                          // Admin can still manually toggle the checkbox below.
                          // Si le club autorise le vol 2 sans le BIA, un échec ne révoque plus l'autorisation.
                          vol2_autorise:
                            r === "Admis" || r === "Mention"
                              ? true
                              : vol2SansBia
                                ? form.vol2_autorise
                                : false,
                        });
                      }}
                      className="select"
                    >
                      <option value="">—</option>
                      <option value="Admis">Admis</option>
                      <option value="Non admis">Non admis</option>
                      <option value="Mention">Mention</option>
                    </select>
                  </div>
                  {form.bia_resultat === "Mention" && (
                    <div className="mb-2">
                      <label className="label">Type de mention</label>
                      <select
                        value={form.bia_mention}
                        onChange={(e) => setForm({ ...form, bia_mention: e.target.value })}
                        className="select"
                      >
                        <option value="">— Choisir</option>
                        <option value="Assez Bien">Assez Bien</option>
                        <option value="Bien">Bien</option>
                        <option value="Très Bien">Très Bien</option>
                      </select>
                    </div>
                  )}
                  <div>
                    <label className="label">Date</label>
                    <input
                      type="date"
                      value={form.bia_date}
                      onChange={(e) =>
                        setForm({ ...form, bia_date: e.target.value })
                      }
                      className="input"
                    />
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Vols */}
        <div className="mb-5">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400">
              Vols decouverte
            </h4>
            {/* Toggle mode Vol FI */}
            <button
              type="button"
              onClick={() => setForm({
                ...form,
                vol_fi_mode: !form.vol_fi_mode,
                // Reset vol2 si on bascule en mode FI
                ...(!form.vol_fi_mode ? {
                  vol2_effectue: false, vol2_autorise: false,
                  vol2_temps_minutes: "", vol2_aeronef_id: "",
                  vol2_prix: "", vol2_pilote_nom: "", vol2_numero_aerogest: "",
                } : {}),
                // Suggérer 55 min par défaut en mode FI
                ...(!form.vol_fi_mode && !form.vol1_temps_minutes ? { vol1_temps_minutes: "55" } : {}),
              })}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold border-2 transition-all ${
                form.vol_fi_mode
                  ? "border-violet-400 bg-violet-50 text-violet-700"
                  : "border-gray-200 text-gray-400 hover:border-violet-300 hover:text-violet-500"
              }`}
              title="Qualification Flight Instructor : un seul vol de 55 min remplace Vol 1 + Vol 2"
            >
              🎓 Mode Vol FI {form.vol_fi_mode ? "✓" : ""}
            </button>
          </div>

          {/* Bandeau info mode FI */}
          {form.vol_fi_mode && (
            <div className="mb-3 p-3 bg-violet-50 border border-violet-200 rounded-lg text-xs text-violet-800">
              <strong>Mode Flight Instructor activé</strong> — Un seul vol de 55 min remplace les deux vols découverte. Vol 2 sera automatiquement marqué comme effectué.
            </div>
          )}

          <div className={`grid grid-cols-1 ${form.vol_fi_mode ? "" : "sm:grid-cols-2"} gap-3`}>
            {/* Vol FI ou Vol 1 */}
            <div className={`p-3 rounded-lg border ${form.vol_fi_mode ? "border-violet-200 bg-violet-50/30" : "border-gray-200"}`}>
              <label className="flex items-center gap-2 cursor-pointer mb-3">
                <input
                  type="checkbox"
                  checked={form.vol1_effectue}
                  onChange={(e) =>
                    setForm({ ...form, vol1_effectue: e.target.checked })
                  }
                />
                <span className="text-sm font-semibold text-gray-700">
                  {form.vol_fi_mode ? "🎓 Vol FI effectué (55 min)" : "Vol 1 effectue"}
                </span>
              </label>
              {form.vol1_effectue && (
                <>
                  <div className="mb-2">
                    <label className="label">Aeronef</label>
                    <select
                      value={form.vol1_aeronef_id}
                      onChange={(e) => updateVol1Aeronef(e.target.value)}
                      className="select"
                    >
                      <option value="">— Choisir l&apos;aeronef —</option>
                      {aeronefsAvion.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.type_aeronef} ({a.immatriculation}) —{" "}
                          {a.prix_heure}E/h
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="mb-2">
                    <label className="label">Temps de vol (min)</label>
                    <input
                      type="number"
                      value={form.vol1_temps_minutes}
                      onChange={(e) => updateVol1Temps(e.target.value)}
                      className="input"
                      placeholder="45"
                    />
                  </div>
                  <div className="mb-2">
                    <label className="label">Pilote</label>
                    <select
                      value={form.vol1_pilote_nom}
                      onChange={(e) => setForm({ ...form, vol1_pilote_nom: e.target.value })}
                      className="select"
                    >
                      <option value="">— Choisir le pilote —</option>
                      {form.vol1_pilote_nom && !pilotes.some((p) => `${p.prenom} ${p.nom}` === form.vol1_pilote_nom) && (
                        <option value={form.vol1_pilote_nom}>{form.vol1_pilote_nom} (ancien pilote)</option>
                      )}
                      {pilotes.map((p) => (
                        <option key={p.id} value={`${p.prenom} ${p.nom}`}>{p.prenom} {p.nom}</option>
                      ))}
                    </select>
                  </div>
                  <div className="mb-2">
                    <label className="label">N° de vol</label>
                    <input
                      value={form.vol1_numero_aerogest}
                      onChange={(e) =>
                        setForm({ ...form, vol1_numero_aerogest: e.target.value })
                      }
                      className="input"
                      placeholder="Ex: 24-0123"
                    />
                  </div>
                  <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200">
                    <p className="text-xs text-emerald-600 font-medium">
                      Prix calcule
                    </p>
                    <p className="text-lg font-bold text-emerald-700">
                      {form.vol1_prix
                        ? `${form.vol1_prix} E`
                        : "Selectionnez un aeronef et un temps"}
                    </p>
                    {form.vol1_aeronef_id &&
                      form.vol1_temps_minutes &&
                      (() => {
                        const a = aeronefs.find(
                          (x) => x.id === form.vol1_aeronef_id,
                        );
                        return a ? (
                          <p className="text-[10px] text-emerald-500 mt-0.5">
                            {form.vol1_temps_minutes}min / 60 x {a.prix_heure}
                            E/h = {form.vol1_prix}E
                          </p>
                        ) : null;
                      })()}
                  </div>
                </>
              )}
            </div>
            {/* Vol 2 — masqué en mode FI (géré automatiquement) */}
            {form.vol_fi_mode ? (
              <div className="p-3 rounded-lg border border-violet-200 bg-violet-50/40 flex items-center gap-2 text-sm text-violet-700">
                <span className="text-lg">🎓</span>
                <span><strong>Vol 2 automatique</strong> — Le vol FI remplace les deux vols. Vol 2 sera marqué effectué à la sauvegarde.</span>
              </div>
            ) : (
            <div className="p-3 rounded-lg border border-gray-200">
              <label className="flex items-center gap-2 cursor-pointer mb-2">
                <input
                  type="checkbox"
                  checked={form.vol2_autorise}
                  disabled={form.vol2_refuse}
                  onChange={(e) =>
                    setForm({ ...form, vol2_autorise: e.target.checked })
                  }
                />
                <span className="text-sm font-semibold text-gray-700">
                  Vol 2 autorise
                </span>
              </label>
              {vol2SansBia && form.bia_resultat === "Non admis" && form.vol2_autorise && (
                <p className="text-[11px] text-amber-600 mb-2 -mt-1">
                  Vol 2 maintenu malgré un BIA non admis (réglage du club).
                </p>
              )}
              <label className="flex items-center gap-2 cursor-pointer mb-3">
                <input
                  type="checkbox"
                  checked={form.vol2_effectue}
                  disabled={form.vol2_refuse}
                  onChange={(e) =>
                    setForm({ ...form, vol2_effectue: e.target.checked })
                  }
                />
                <span className="text-sm font-semibold text-gray-700">
                  Vol 2 effectue
                </span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer mb-3">
                <input
                  type="checkbox"
                  checked={form.vol2_refuse}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      vol2_refuse: e.target.checked,
                      // Un élève qui renonce sort des listes « vol 2 à programmer »
                      ...(e.target.checked ? { vol2_autorise: false, vol2_effectue: false } : {}),
                    })
                  }
                />
                <span className="text-sm font-semibold text-gray-700">
                  Ne souhaite pas faire le vol 2
                </span>
              </label>
              {form.vol2_effectue && (
                <>
                  <div className="mb-2">
                    <label className="label">Aeronef</label>
                    <select
                      value={form.vol2_aeronef_id}
                      onChange={(e) => updateVol2Aeronef(e.target.value)}
                      className="select"
                    >
                      <option value="">— Choisir l&apos;aeronef —</option>
                      {aeronefsAvion.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.type_aeronef} ({a.immatriculation}) —{" "}
                          {a.prix_heure}E/h
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="mb-2">
                    <label className="label">Temps de vol (min)</label>
                    <input
                      type="number"
                      value={form.vol2_temps_minutes}
                      onChange={(e) => updateVol2Temps(e.target.value)}
                      className="input"
                      placeholder="45"
                    />
                  </div>
                  <div className="mb-2">
                    <label className="label">Pilote</label>
                    <select
                      value={form.vol2_pilote_nom}
                      onChange={(e) => setForm({ ...form, vol2_pilote_nom: e.target.value })}
                      className="select"
                    >
                      <option value="">— Choisir le pilote —</option>
                      {form.vol2_pilote_nom && !pilotes.some((p) => `${p.prenom} ${p.nom}` === form.vol2_pilote_nom) && (
                        <option value={form.vol2_pilote_nom}>{form.vol2_pilote_nom} (ancien pilote)</option>
                      )}
                      {pilotes.map((p) => (
                        <option key={p.id} value={`${p.prenom} ${p.nom}`}>{p.prenom} {p.nom}</option>
                      ))}
                    </select>
                  </div>
                  <div className="mb-2">
                    <label className="label">N° de vol</label>
                    <input
                      value={form.vol2_numero_aerogest}
                      onChange={(e) =>
                        setForm({ ...form, vol2_numero_aerogest: e.target.value })
                      }
                      className="input"
                      placeholder="Ex: 24-0124"
                    />
                  </div>
                  <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200">
                    <p className="text-xs text-emerald-600 font-medium">
                      Prix calcule
                    </p>
                    <p className="text-lg font-bold text-emerald-700">
                      {form.vol2_prix
                        ? `${form.vol2_prix} E`
                        : "Selectionnez un aeronef et un temps"}
                    </p>
                    {form.vol2_aeronef_id &&
                      form.vol2_temps_minutes &&
                      (() => {
                        const a = aeronefs.find(
                          (x) => x.id === form.vol2_aeronef_id,
                        );
                        return a ? (
                          <p className="text-[10px] text-emerald-500 mt-0.5">
                            {form.vol2_temps_minutes}min / 60 x {a.prix_heure}
                            E/h = {form.vol2_prix}E
                          </p>
                        ) : null;
                      })()}
                  </div>
                </>
              )}
            </div>
            )}
            {/* Vol 3 — ULM, hors parcours BIA : ni le mode FI ni le BIA ne le conditionnent */}
            {hasVol3 && (
            <div className="p-3 rounded-lg border border-brand-200 bg-brand-50/30">
              <p className="text-[11px] font-bold uppercase tracking-wider text-brand-500 mb-2">
                Vol 3 — ULM
              </p>
              <label className="flex items-center gap-2 cursor-pointer mb-2">
                <input
                  type="checkbox"
                  checked={form.vol3_autorise}
                  disabled={form.vol3_refuse}
                  onChange={(e) => setForm({ ...form, vol3_autorise: e.target.checked })}
                />
                <span className="text-sm font-semibold text-gray-700">Vol ULM autorise</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer mb-3">
                <input
                  type="checkbox"
                  checked={form.vol3_effectue}
                  disabled={form.vol3_refuse}
                  onChange={(e) => setForm({ ...form, vol3_effectue: e.target.checked })}
                />
                <span className="text-sm font-semibold text-gray-700">Vol ULM effectue</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer mb-3">
                <input
                  type="checkbox"
                  checked={form.vol3_refuse}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      vol3_refuse: e.target.checked,
                      ...(e.target.checked ? { vol3_autorise: false, vol3_effectue: false } : {}),
                    })
                  }
                />
                <span className="text-sm font-semibold text-gray-700">
                  Ne souhaite pas faire le vol ULM
                </span>
              </label>
              {form.vol3_effectue && (
                <>
                  <div className="mb-2">
                    <label className="label">ULM</label>
                    <select
                      value={form.vol3_aeronef_id}
                      onChange={(e) => updateVol3Aeronef(e.target.value)}
                      className="select"
                    >
                      <option value="">— Choisir l&apos;ULM —</option>
                      {aeronefsUlm.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.type_aeronef} ({a.immatriculation}) — {a.prix_heure}E/h
                        </option>
                      ))}
                    </select>
                    {aeronefsUlm.length === 0 && (
                      <p className="text-[11px] text-amber-600 mt-1">
                        Aucun ULM dans la flotte : cochez « ULM » sur un aéronef dans l&apos;onglet Aéronefs.
                      </p>
                    )}
                  </div>
                  <div className="mb-2">
                    <label className="label">Temps de vol (min)</label>
                    <input
                      type="number"
                      value={form.vol3_temps_minutes}
                      onChange={(e) => updateVol3Temps(e.target.value)}
                      className="input"
                      placeholder="30"
                    />
                  </div>
                  <div className="mb-2">
                    <label className="label">Pilote</label>
                    <select
                      value={form.vol3_pilote_nom}
                      onChange={(e) => setForm({ ...form, vol3_pilote_nom: e.target.value })}
                      className="select"
                    >
                      <option value="">— Choisir le pilote —</option>
                      {form.vol3_pilote_nom && !pilotes.some((p) => `${p.prenom} ${p.nom}` === form.vol3_pilote_nom) && (
                        <option value={form.vol3_pilote_nom}>{form.vol3_pilote_nom} (ancien pilote)</option>
                      )}
                      {pilotes.map((p) => (
                        <option key={p.id} value={`${p.prenom} ${p.nom}`}>{p.prenom} {p.nom}</option>
                      ))}
                    </select>
                  </div>
                  <div className="mb-2">
                    <label className="label">N° de vol</label>
                    <input
                      value={form.vol3_numero_aerogest}
                      onChange={(e) => setForm({ ...form, vol3_numero_aerogest: e.target.value })}
                      className="input"
                      placeholder="Ex: 24-0124"
                    />
                  </div>
                  <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200">
                    <p className="text-xs text-emerald-600 font-medium">Prix calcule</p>
                    <p className="text-lg font-bold text-emerald-700">
                      {form.vol3_prix ? `${form.vol3_prix} E` : "Selectionnez un ULM et un temps"}
                    </p>
                  </div>
                </>
              )}
            </div>
            )}
          </div>
        </div>

        {/* Commentaires — hidden for pilots */}
        {!isPiloteOnly && <div className="mb-5">
          <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-3">
            Remarques
          </h4>
          <textarea
            value={form.commentaires}
            onChange={(e) => setForm({ ...form, commentaires: e.target.value })}
            className="input min-h-[80px] resize-y"
            placeholder="Adresse, responsable BIA, infos pilote..."
          />
        </div>}

        <div className="flex justify-end gap-2 pt-4 border-t border-gray-100">
          <button onClick={() => setShowForm(false)} className="btn-secondary">
            Annuler
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="btn-primary"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}{" "}
            {editingId ? "Enregistrer" : "Inscrire"}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  // ══════════════════════════════════════════════════
  // FICHE ELEVE — detail view
  // ══════════════════════════════════════════════════
  if (selected) {
    const s = selected;
    const totalVol = (s.vol1_temps_minutes || 0) + (s.vol2_temps_minutes || 0);
    const totalPrix =
      (parseFloat(s.vol1_prix) || 0) + (parseFloat(s.vol2_prix) || 0);
    return (
      <>
      <div>
        {formModal}
        <div className="flex items-center gap-3 mb-5 flex-wrap">
          <button
            onClick={() => setSelected(null)}
            className="p-2 rounded-lg bg-brand-50 text-brand-500 hover:bg-brand-100"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold text-gray-900 truncate">
                {s.prenom} {s.nom}
              </h2>
              {s.abandonne && (
                <span className="text-xs font-semibold bg-red-100 text-red-600 px-2 py-0.5 rounded-full shrink-0">Abandonné</span>
              )}
            </div>
            <p className="text-sm text-gray-500">
              {s.etablissement?.nom || "—"} · {s.classe}
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => openEdit(s)}
              className="btn-secondary btn-sm"
            >
              <Edit className="w-3.5 h-3.5" /> {isPiloteOnly ? "Modifier statuts" : "Editer"}
            </button>
            {/* Abandon + Delete — hidden for pilots */}
            {!isPiloteOnly && (
              <>
                <button
                  onClick={() => handleAbandon(s.id, !!s.abandonne)}
                  className={`btn-sm ${s.abandonne ? "btn-secondary text-emerald-600 border-emerald-200 hover:bg-emerald-50" : "btn-secondary text-orange-500 border-orange-200 hover:bg-orange-50"}`}
                  title={s.abandonne ? "Annuler l'abandon" : "Marquer comme abandonné"}
                >
                  {s.abandonne ? "↩ Réactiver" : "⚠ Abandon"}
                </button>
                <button
                  onClick={() => handleDelete(s.id)}
                  className="btn-danger btn-sm"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="card">
            <Section title="Identite">
              <InfoRow label="Nom" value={s.nom} />
              <InfoRow label="Prenom" value={s.prenom} />
              <InfoRow
                label="Naissance"
                value={new Date(s.date_naissance).toLocaleDateString("fr-FR")}
              />
              {(() => {
                // La prime FFA est nominative : un élève trop âgé est formé et vole
                // normalement, mais le club ne touchera rien pour lui.
                const { eligible, texte } = libellePrimeFfa(s.date_naissance, anneeExamen);
                return (
                  <InfoRow
                    label={`Prime FFA ${MONTANT_PRIME_FFA} €`}
                    value={texte}
                    accent={eligible === null ? "text-gray-400" : eligible ? "text-emerald-600" : "text-amber-600"}
                  />
                );
              })()}
              <InfoRow label="Lieu" value={s.lieu_naissance} />
              {s.adresse && <InfoRow label="Adresse" value={s.adresse} />}
              <InfoRow label="Classe" value={s.classe} />
              <InfoRow
                label="Etablissement"
                value={s.etablissement?.nom || "—"}
              />
            </Section>
            <Section title="Responsable legal">
              {(() => {
                const profile = parentProfiles[s.parent_email?.toLowerCase()];
                const profileNom = profile ? `${profile.prenom ?? ""} ${profile.nom ?? ""}`.trim() : "";
                const elevNom = `${s.parent_prenom ?? ""} ${s.parent_nom ?? ""}`.trim();
                const nom = profileNom || elevNom;
                const tel = profile?.telephone || s.parent_telephone;
                return (<>
                  <InfoRow label="Nom" value={nom} />
                  {profile && profileNom && profileNom !== elevNom && (
                    <p className="text-[11px] text-gray-400 -mt-1 mb-1 px-1">Mis à jour via le profil parent</p>
                  )}
                  <InfoRow label="Email" value={s.parent_email} />
                  {peutVoirAcces && (
                    <LigneAcces statut={accesParents?.[(s.parent_email || "").toLowerCase()] ?? (accesParents ? { aCompte: false, dejaConnecte: false } : null)} />
                  )}
                  <div className="flex items-center justify-between py-1.5 border-b border-gray-50 last:border-0">
                    <span className="text-xs text-gray-500">Téléphone</span>
                    <div className="flex items-center gap-2">
                      {tel && <span className="text-xs font-medium text-gray-800">{tel}</span>}
                      {tel ? (
                        <a
                          href={`tel:${tel.replace(/\s/g, "")}`}
                          className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors text-xs font-semibold"
                          title={`Appeler ${nom}`}
                        >
                          <Phone className="w-3 h-3" /> Appeler
                        </a>
                      ) : (
                        <span className="text-xs text-gray-400">—</span>
                      )}
                    </div>
                  </div>
                </>);
              })()}
              <div className="mt-2">
                <button
                  onClick={() => {
                    setConfirmAction({
                      title: "Activer le compte",
                      // Dire ce que fait vraiment l'envoi : pour une famille
                      // déjà connectée, ce n'est pas une activation mais une
                      // réinitialisation de mot de passe.
                      message: accesParents?.[(s.parent_email || "").toLowerCase()]?.dejaConnecte
                        ? `${s.parent_email} s'est déjà connecté à son espace. Le lien envoyé réinitialisera son mot de passe. Continuer ?`
                        : `Envoyer à ${s.parent_email} le lien qui lui fait définir son mot de passe ?`,
                      variant: "primary",
                      onConfirm: async () => {
                        const tid = toast.loading("Envoi de l'email d'activation…");
                        const res = await fetch("/api/invite", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ email: s.parent_email, nom: s.parent_nom, prenom: s.parent_prenom }),
                        });
                        const json = await res.json();
                        toast.dismiss(tid);
                        if (res.ok) toast.success(`Email d'activation envoyé à ${s.parent_email}`);
                        else toast.error(`Erreur: ${json.error}`);
                      },
                    });
                  }}
                  className="btn-secondary btn-sm"
                >
                  <KeyRound className="w-3.5 h-3.5" /> Activer le compte
                </button>
              </div>
            </Section>
            {hasSecondParent && s.parent2_email && (
              <Section title="Second responsable legal">
                <InfoRow label="Nom" value={`${s.parent2_prenom ?? ""} ${s.parent2_nom ?? ""}`.trim() || "—"} />
                <InfoRow label="Email" value={s.parent2_email} />
                {peutVoirAcces && (
                  <LigneAcces statut={accesParents?.[(s.parent2_email || "").toLowerCase()] ?? (accesParents ? { aCompte: false, dejaConnecte: false } : null)} />
                )}
                <div className="flex items-center justify-between py-1.5 border-b border-gray-50 last:border-0">
                  <span className="text-xs text-gray-500">Téléphone</span>
                  <div className="flex items-center gap-2">
                    {s.parent2_telephone ? (
                      <>
                        <span className="text-xs font-medium text-gray-800">{s.parent2_telephone}</span>
                        <a
                          href={`tel:${s.parent2_telephone.replace(/\s/g, "")}`}
                          className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors text-xs font-semibold"
                        >
                          <Phone className="w-3 h-3" /> Appeler
                        </a>
                      </>
                    ) : (
                      <span className="text-xs text-gray-400">—</span>
                    )}
                  </div>
                </div>
                <div className="mt-2">
                  <button
                    onClick={() => {
                      setConfirmAction({
                        title: "Activer le compte",
                        message: `Envoyer à ${s.parent2_email} le lien qui lui fait définir son mot de passe ?`,
                        variant: "primary",
                        onConfirm: async () => {
                          const tid = toast.loading("Envoi de l'email d'activation…");
                          const res = await fetch("/api/invite", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ email: s.parent2_email, nom: s.parent2_nom, prenom: s.parent2_prenom }),
                          });
                          const json = await res.json();
                          toast.dismiss(tid);
                          if (res.ok) toast.success(`Email d'activation envoyé à ${s.parent2_email}`);
                          else toast.error(`Erreur: ${json.error}`);
                        },
                      });
                    }}
                    className="btn-secondary btn-sm"
                  >
                    <KeyRound className="w-3.5 h-3.5" /> Activer le compte
                  </button>
                </div>
              </Section>
            )}
            {s.commentaires && (
              <Section title="Commentaires">
                <div className="text-sm bg-amber-50 p-3 rounded-lg border-l-[3px] border-amber-400 text-gray-700">
                  {s.commentaires}
                </div>
              </Section>
            )}
            {(() => {
              const des = fromDb((s as any).desiderata);
              const JOURS = ["lundi","mardi","mercredi","jeudi","vendredi","samedi","dimanche"] as const;
              const LABELS: Record<string, string> = { lundi:"Lun", mardi:"Mar", mercredi:"Mer", jeudi:"Jeu", vendredi:"Ven", samedi:"Sam", dimanche:"Dim" };
              const hasAny = JOURS.some(j => des[`${j}_matin` as keyof typeof des] || des[`${j}_apm` as keyof typeof des]);
              if (!hasAny && !des.semaine) return null;
              return (
                <Section title="Disponibilités souhaitées">
                  <table className="text-xs w-full">
                    <thead>
                      <tr>
                        <th className="text-left text-gray-400 font-normal pb-1.5 pr-3 w-10" />
                        <th className="text-center text-gray-500 font-semibold pb-1.5 px-2">Matin</th>
                        <th className="text-center text-gray-500 font-semibold pb-1.5 px-2">Après-midi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {JOURS.map((j) => (
                        <tr key={j}>
                          <td className="text-gray-600 font-medium pr-3 py-0.5">{LABELS[j]}</td>
                          <td className="text-center py-0.5 px-2">
                            {des[`${j}_matin` as keyof typeof des]
                              ? <span className="inline-block w-4 h-4 rounded bg-emerald-100 text-emerald-600 text-[10px] font-bold leading-4 text-center">✓</span>
                              : <span className="inline-block w-4 h-4 rounded bg-gray-100 text-gray-300 text-[10px] leading-4 text-center">–</span>}
                          </td>
                          <td className="text-center py-0.5 px-2">
                            {des[`${j}_apm` as keyof typeof des]
                              ? <span className="inline-block w-4 h-4 rounded bg-emerald-100 text-emerald-600 text-[10px] font-bold leading-4 text-center">✓</span>
                              : <span className="inline-block w-4 h-4 rounded bg-gray-100 text-gray-300 text-[10px] leading-4 text-center">–</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {des.semaine && (
                    <p className="text-xs text-gray-500 mt-2 pt-2 border-t border-gray-100">
                      Semaines <span className="font-semibold">{des.semaine}</span> uniquement
                    </p>
                  )}
                </Section>
              );
            })()}
          </div>
          <div className="card">
            <Section title="Paiement">
              {s.paiement_effectue ? (
                <>
                  <InfoRow
                    label="Statut"
                    value="Paye"
                    accent="text-emerald-600"
                  />
                  <InfoRow
                    label="Montant"
                    value={`${s.paiement_montant || 80}E`}
                  />
                  {s.paiement_mode && (
                    <InfoRow label="Mode" value={s.paiement_mode} />
                  )}
                </>
              ) : (
                <InfoRow
                  label="Statut"
                  value="En attente"
                  accent="text-red-600"
                />
              )}
            </Section>
            <Section title="Attestation parentale">
              {s.attestation_signee ? (
                <>
                  <InfoRow
                    label="Statut"
                    value="Signee"
                    accent="text-emerald-600"
                  />
                  {s.attestation_parent_signataire && (
                    <InfoRow
                      label="Signataire"
                      value={s.attestation_parent_signataire}
                    />
                  )}
                  {s.attestation_url && (
                    <div className="mt-2">
                      <button
                        onClick={() => {
                          const params = new URLSearchParams({
                            path: s.attestation_url!,
                            name: `attestation_${s.nom}_${s.prenom}.pdf`,
                          });
                          const a = document.createElement("a");
                          a.href = `/api/attestation/download?${params}`;
                          a.download = `attestation_${s.nom}_${s.prenom}.pdf`;
                          a.click();
                        }}
                        className="btn-secondary btn-sm"
                      >
                        <Download className="w-3.5 h-3.5" /> PDF
                      </button>
                    </div>
                  )}
                </>
              ) : estMajeur(s.date_naissance) ? (
                <InfoRow
                  label="Statut"
                  value="Non requise - eleve majeur"
                  accent="text-gray-500"
                />
              ) : (
                <InfoRow
                  label="Statut"
                  value="Non signee"
                  accent="text-red-600"
                />
              )}
            </Section>
            {peutVoirCni && (
              <Section title="Piece d'identite">
                {pieces === null ? (
                  <p className="py-1.5 text-sm text-gray-400">Chargement...</p>
                ) : (
                  ([["eleve", "Eleve"], ["parent", "Responsable legal"]] as const)
                    .filter(([t]) => t === "eleve" || !estMajeur(s.date_naissance))
                    .map(([t, libelle]) => {
                      const pi = pieces.find((x: any) => x.titulaire === t);
                      return (
                        <div key={t} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                          <span className="text-gray-500">{libelle}</span>
                          {pi ? (
                            <span className="flex items-center gap-1.5">
                              <a
                                href={`/api/piece-identite/download?id=${pi.id}`}
                                target="_blank"
                                rel="noreferrer"
                                className="btn-secondary btn-sm"
                                title={`Deposee le ${new Date(pi.deposee_le).toLocaleDateString("fr-FR")}`}
                              >
                                <Download className="w-3.5 h-3.5" /> PDF
                              </a>
                              <button
                                onClick={() =>
                                  setConfirmAction({
                                    title: "Supprimer la piece d'identite",
                                    message: `Supprimer definitivement la piece d'identite de ${pi.titulaire_nom || libelle.toLowerCase()} ? La famille pourra en deposer une nouvelle depuis son espace.`,
                                    variant: "danger",
                                    onConfirm: () => { supprimerPiece(pi); },
                                  })
                                }
                                className="btn-secondary btn-sm text-red-500 hover:text-red-700"
                                title="Supprimer ce document"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </span>
                          ) : (
                            <span className="font-medium text-red-600">Non deposee</span>
                          )}
                        </div>
                      );
                    })
                )}
              </Section>
            )}
            {s.paiement_effectue && attestationOk(s) && s.parent_email && (
              <Section title="">
                <button
                  onClick={() => {
                    setConfirmAction({
                      title: "Notifier le parent",
                      message: `Envoyer l'email "vol disponible" à ${s.parent_email} ?\n${s.prenom} ${s.nom} pourra réserver son vol.`,
                      variant: "primary",
                      onConfirm: async () => {
                        const etab = etablissements.find((e: any) => e.id === s.etablissement_id);
                        const tid = toast.loading("Envoi de l'email…");
                        const res = await fetch("/api/email", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            type: "attestation_ready",
                            parent_email: s.parent_email,
                            parent_prenom: s.parent_prenom || "",
                            eleve_prenom: s.prenom,
                            eleve_nom: s.nom,
                            etablissement: etab?.nom || "",
                            eleve_id: s.id,
                          }),
                        });
                        toast.dismiss(tid);
                        if (res.ok) toast.success(`Email envoyé à ${s.parent_email}`);
                        else toast.error("Erreur lors de l'envoi");
                      },
                    });
                  }}
                  className="btn-primary btn-sm w-full justify-center"
                >
                  <Mail className="w-3.5 h-3.5" /> Notifier le parent (vol disponible)
                </button>
              </Section>
            )}
            <Section title="Vol 1">
              {s.vol1_effectue ? (
                <>
                  <InfoRow
                    label="Statut"
                    value="Effectue"
                    accent="text-emerald-600"
                  />
                  {s.vol1_temps_minutes && (
                    <InfoRow
                      label="Temps"
                      value={`${s.vol1_temps_minutes} min`}
                    />
                  )}
                  {s.vol1_aeronef && (
                    <InfoRow
                      label="Aeronef"
                      value={`${s.vol1_aeronef.type_aeronef} (${s.vol1_aeronef.immatriculation})`}
                    />
                  )}
                  {s.vol1_pilote_nom && (
                    <InfoRow label="Pilote" value={s.vol1_pilote_nom} />
                  )}
                  {s.vol1_numero_aerogest && (
                    <InfoRow label="N° Aerogest" value={s.vol1_numero_aerogest} />
                  )}
                  {s.vol1_prix && (
                    <InfoRow
                      label="Prix vol"
                      value={`${s.vol1_prix}E`}
                      accent="text-red-600"
                    />
                  )}
                </>
              ) : (
                (() => {
                  const r = getActiveResa((s as any).reservations, 1);
                  if (r?.creneau) {
                    const c = r.creneau;
                    return (
                      <>
                        <InfoRow label="Statut" value="Programmé" accent="text-emerald-600" />
                        <InfoRow
                          label="Date"
                          value={new Date(c.date_vol + "T00:00:00").toLocaleDateString("fr-FR")}
                        />
                        {c.heure_debut && (
                          <InfoRow
                            label="Horaire"
                            value={`${c.heure_debut.slice(0, 5)}${c.heure_fin ? " – " + c.heure_fin.slice(0, 5) : ""}`}
                          />
                        )}
                        {c.aeronef && (
                          <InfoRow
                            label="Aéronef"
                            value={`${c.aeronef.type_aeronef} (${c.aeronef.immatriculation})`}
                          />
                        )}
                        {c.pilote && (
                          <InfoRow
                            label="Pilote"
                            value={`${c.pilote.prenom} ${c.pilote.nom}`}
                          />
                        )}
                      </>
                    );
                  }
                  return (
                    <>
                      <InfoRow
                        label="Statut"
                        value={
                          (s as any).vol1_skippe
                            ? "Décliné par l'élève"
                            : s.paiement_effectue && attestationOk(s)
                              ? "Peut réserver"
                              : "Conditions non remplies"
                        }
                        accent={(s as any).vol1_skippe ? "text-amber-600" : undefined}
                      />
                    </>
                  );
                })()
              )}
              {!s.vol1_effectue && !isPiloteOnly && (
                <button
                  onClick={() => handleSkipVol1(s.id, !!(s as any).vol1_skippe)}
                  className={`mt-2 text-xs px-2.5 py-1 rounded-lg border transition-colors ${(s as any).vol1_skippe ? "border-amber-300 text-amber-700 bg-amber-50 hover:bg-amber-100" : "border-gray-200 text-gray-500 hover:bg-gray-50"}`}
                >
                  {(s as any).vol1_skippe ? "↩ Annuler la dispense Vol 1" : "✕ L'élève ne souhaite pas faire le Vol 1"}
                </button>
              )}
            </Section>
            <Section title="BIA">
              {s.bia_resultat ? (
                <>
                  <InfoRow
                    label="Resultat"
                    value={s.bia_resultat}
                    accent={s.bia_resultat === "Non admis" ? "text-red-500" : "text-emerald-600"}
                  />
                  {s.bia_resultat === "Mention" && (s as any).bia_mention && (
                    <InfoRow
                      label="Mention"
                      value={(s as any).bia_mention}
                      accent="text-emerald-600"
                    />
                  )}
                  {s.bia_date && (
                    <InfoRow
                      label="Date"
                      value={new Date(s.bia_date).toLocaleDateString("fr-FR")}
                    />
                  )}
                </>
              ) : (
                <InfoRow label="Statut" value="En attente" />
              )}
            </Section>
            <Section title="Vol 2">
              {s.vol2_effectue ? (
                <>
                  <InfoRow
                    label="Statut"
                    value="Effectue"
                    accent="text-emerald-600"
                  />
                  {s.vol2_temps_minutes && (
                    <InfoRow
                      label="Temps"
                      value={`${s.vol2_temps_minutes} min`}
                    />
                  )}
                  {s.vol2_aeronef && (
                    <InfoRow
                      label="Aeronef"
                      value={`${s.vol2_aeronef.type_aeronef} (${s.vol2_aeronef.immatriculation})`}
                    />
                  )}
                  {s.vol2_pilote_nom && (
                    <InfoRow label="Pilote" value={s.vol2_pilote_nom} />
                  )}
                  {s.vol2_numero_aerogest && (
                    <InfoRow label="N° Aerogest" value={s.vol2_numero_aerogest} />
                  )}
                  {s.vol2_prix && (
                    <InfoRow
                      label="Prix vol"
                      value={`${s.vol2_prix}E`}
                      accent="text-red-600"
                    />
                  )}
                  <InfoRow
                    label="Total temps"
                    value={`${totalVol} min`}
                    accent={
                      totalVol >= 40 ? "text-emerald-600" : "text-amber-600"
                    }
                  />
                  <InfoRow
                    label="Total prix vols"
                    value={`${totalPrix.toFixed(2)}E`}
                    accent="text-red-600"
                  />
                </>
              ) : s.vol2_refuse ? (
                <InfoRow label="Statut" value="Ne souhaite pas faire le vol 2" accent="text-gray-400" />
              ) : s.vol2_autorise ? (
                (() => {
                  const r = getActiveResa((s as any).reservations, 2);
                  if (r?.creneau) {
                    const c = r.creneau;
                    return (
                      <>
                        <InfoRow label="Statut" value="Programmé" accent="text-emerald-600" />
                        <InfoRow
                          label="Date"
                          value={new Date(c.date_vol + "T00:00:00").toLocaleDateString("fr-FR")}
                        />
                        {c.heure_debut && (
                          <InfoRow
                            label="Horaire"
                            value={`${c.heure_debut.slice(0, 5)}${c.heure_fin ? " – " + c.heure_fin.slice(0, 5) : ""}`}
                          />
                        )}
                        {c.aeronef && (
                          <InfoRow
                            label="Aéronef"
                            value={`${c.aeronef.type_aeronef} (${c.aeronef.immatriculation})`}
                          />
                        )}
                        {c.pilote && (
                          <InfoRow
                            label="Pilote"
                            value={`${c.pilote.prenom} ${c.pilote.nom}`}
                          />
                        )}
                      </>
                    );
                  }
                  return <InfoRow label="Statut" value="Autorisé — non programmé" accent="text-amber-600" />;
                })()
              ) : (
                <InfoRow label="Statut" value="—" />
              )}
            </Section>
            {hasVol3 && (
              <Section title="Vol 3 — ULM">
                {s.vol3_effectue ? (
                  <>
                    <InfoRow label="Statut" value="Effectue" accent="text-emerald-600" />
                    {s.vol3_temps_minutes && <InfoRow label="Temps" value={`${s.vol3_temps_minutes} min`} />}
                    {s.vol3_aeronef && (
                      <InfoRow
                        label="ULM"
                        value={`${s.vol3_aeronef.type_aeronef} (${s.vol3_aeronef.immatriculation})`}
                      />
                    )}
                    {s.vol3_pilote_nom && <InfoRow label="Pilote" value={s.vol3_pilote_nom} />}
                    {s.vol3_numero_aerogest && <InfoRow label="N° Aerogest" value={s.vol3_numero_aerogest} />}
                    {s.vol3_prix && <InfoRow label="Prix vol" value={`${s.vol3_prix}E`} accent="text-red-600" />}
                    <InfoRow label="Prime FFPLUM" value={`${primeFfplum}E`} accent="text-emerald-600" />
                  </>
                ) : s.vol3_refuse ? (
                  <InfoRow label="Statut" value="Ne souhaite pas faire le vol ULM" accent="text-gray-400" />
                ) : s.vol3_autorise ? (
                  (() => {
                    const r = getActiveResa((s as any).reservations, 3);
                    if (r?.creneau) {
                      const c = r.creneau;
                      return (
                        <>
                          <InfoRow label="Statut" value="Programmé" accent="text-emerald-600" />
                          <InfoRow
                            label="Date"
                            value={new Date(c.date_vol + "T00:00:00").toLocaleDateString("fr-FR")}
                          />
                          {c.heure_debut && (
                            <InfoRow
                              label="Horaire"
                              value={`${c.heure_debut.slice(0, 5)}${c.heure_fin ? " – " + c.heure_fin.slice(0, 5) : ""}`}
                            />
                          )}
                          {c.aeronef && (
                            <InfoRow
                              label="ULM"
                              value={`${c.aeronef.type_aeronef} (${c.aeronef.immatriculation})`}
                            />
                          )}
                          {c.pilote && <InfoRow label="Pilote" value={`${c.pilote.prenom} ${c.pilote.nom}`} />}
                        </>
                      );
                    }
                    return <InfoRow label="Statut" value="Autorisé — non programmé" accent="text-amber-600" />;
                  })()
                ) : (
                  <InfoRow label="Statut" value="—" />
                )}
              </Section>
            )}
          </div>
        </div>

        {/* Prev / Next navigation */}
        {/* EMAIL LOGS */}
        {s.parent_email && (
          <Section title="Emails envoyés">
            {emailLogsLoading ? (
              <div className="flex justify-center py-4">
                <Loader2 className="w-4 h-4 animate-spin text-gray-300" />
              </div>
            ) : emailLogs.length === 0 ? (
              <p className="text-sm text-gray-400">Aucun email enregistré</p>
            ) : (
              <div className="rounded-lg border border-gray-100 overflow-hidden">
                <div className="max-h-44 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-gray-50 z-10">
                      <tr>
                        <th className="px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-wider text-gray-400">Type</th>
                        <th className="px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-wider text-gray-400">Date</th>
                        <th className="px-3 py-2 text-right text-[10px] font-semibold uppercase tracking-wider text-gray-400">Statut</th>
                      </tr>
                    </thead>
                    <tbody>
                      {emailLogs.map((log) => {
                        const st = emailStatus(log.statut);
                        const typeMap: Record<string, string> = {
                          attestation_ready: "Vol disponible",
                          booking_confirm: "Réservation confirmée",
                          booking_cancel: "Annulation réservation",
                          slot_modified: "Créneau modifié",
                          slot_cancelled: "Créneau annulé",
                          invite: "Invitation compte",
                        };
                        return (
                          <tr key={log.id} className="border-t border-gray-50 hover:bg-gray-50/60">
                            <td className="px-3 py-2 font-medium text-gray-800">{typeMap[log.type] ?? log.type}</td>
                            <td className="px-3 py-2 text-gray-400">{new Date(log.created_at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" })}</td>
                            <td className="px-3 py-2 text-right">
                              <span className="inline-flex items-center gap-1.5 justify-end">
                                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${st.dot}`} />
                                <span className="text-gray-600 font-medium">{st.label}</span>
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </Section>
        )}

        {(() => {
          const idx = filtered.findIndex(e => e.id === s.id);
          const prev = idx > 0 ? filtered[idx - 1] : null;
          const next = idx < filtered.length - 1 ? filtered[idx + 1] : null;
          if (!prev && !next) return null;
          return (
            <div className="flex items-center justify-between mt-6 pt-4 border-t border-gray-100">
              {prev ? (
                <button onClick={() => setSelected(prev)} className="flex items-center gap-2 text-sm font-semibold text-brand-500 hover:text-brand-700">
                  <ChevronLeft className="w-4 h-4" />
                  <span className="hidden sm:inline">{prev.prenom} {prev.nom}</span>
                  <span className="sm:hidden">Précédent</span>
                </button>
              ) : <div />}
              <span className="text-xs text-gray-400">{idx + 1} / {filtered.length}</span>
              {next ? (
                <button onClick={() => setSelected(next)} className="flex items-center gap-2 text-sm font-semibold text-brand-500 hover:text-brand-700">
                  <span className="hidden sm:inline">{next.prenom} {next.nom}</span>
                  <span className="sm:hidden">Suivant</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              ) : <div />}
            </div>
          );
        })()}
      </div>
      <ConfirmModal
        open={!!confirmAction}
        title={confirmAction?.title ?? ""}
        message={confirmAction?.message ?? ""}
        variant={confirmAction?.variant}
        loading={confirmLoading}
        onCancel={() => setConfirmAction(null)}
        onConfirm={async () => {
          if (!confirmAction) return;
          setConfirmLoading(true);
          try {
            await confirmAction.onConfirm();
          } finally {
            setConfirmLoading(false);
            setConfirmAction(null);
          }
        }}
      />
      </>
    );
  }

  // ══════════════════════════════════════════════════
  // INVITATIONS PARENTS
  // ══════════════════════════════════════════════════
  function parentsDesEleves(rows: any[]): ParentInvitable[] {
    const lignes: ParentInvitable[] = [];
    for (const e of rows) {
      const enfant = `${e.prenom ?? ""} ${e.nom ?? ""}`.trim();
      if (e.parent_email) {
        lignes.push({
          email: String(e.parent_email).trim().toLowerCase(),
          nom: e.parent_nom || "",
          prenom: e.parent_prenom || "",
          enfants: enfant ? [enfant] : [],
        });
      }
      if (e.parent2_email) {
        lignes.push({
          email: String(e.parent2_email).trim().toLowerCase(),
          nom: e.parent2_nom || "",
          prenom: e.parent2_prenom || "",
          enfants: enfant ? [enfant] : [],
        });
      }
    }
    return regrouperParents(lignes);
  }

  const inviteSelection = parentsDesEleves(visibleSelected);

  async function handleBulkPaid() {
    const targets = visibleSelected.filter((e) => !e.paiement_effectue);
    if (targets.length === 0) { toast.info("Tous les élèves sélectionnés ont déjà payé"); return; }
    setBulkBusy(true);
    // Les élèves sélectionnés peuvent venir d'établissements aux tarifs
    // différents : un seul montant pour tous fausserait la comptabilité.
    const parMontant = new Map<number, string[]>();
    for (const e of targets) {
      const m = montantPourEtab(e.etablissement_id);
      parMontant.set(m, [...(parMontant.get(m) ?? []), e.id]);
    }
    let n = 0;
    let echec: string | null = null;
    for (const [montant, ids] of parMontant) {
      const { data, error } = await supabase
        .from("eleves")
        .update({ paiement_effectue: true, paiement_montant: montant })
        .in("id", ids)
        .select("id");
      if (error) { echec = error.message; break; }
      n += data?.length ?? 0;
    }
    setBulkBusy(false);
    if (echec) { toast.error(`Erreur : ${echec}`); return; }
    if (n < targets.length) toast.warning(`${n} paiement${n > 1 ? "s" : ""} validé${n > 1 ? "s" : ""} sur ${targets.length} (droits insuffisants pour les autres)`);
    else {
      const montants = [...parMontant.keys()];
      const detail = montants.length === 1 ? `${montants[0]} €` : "tarifs propres à chaque établissement";
      toast.success(`${n} paiement${n > 1 ? "s" : ""} validé${n > 1 ? "s" : ""} (${detail})`);
    }
    setSelectedIds(new Set());
    load();
  }

  async function handleBulkDelete() {
    const targets = visibleSelected;
    if (targets.length === 0) return;
    const withFlights = targets.filter((e) => e.vol1_effectue || e.vol2_effectue || (e.reservations || []).some((r: any) => r.statut !== "annule"));
    if (withFlights.length > 0) {
      toast.error(`Suppression impossible : ${withFlights.map((e) => `${e.prenom} ${e.nom}`).join(", ")} ${withFlights.length > 1 ? "ont" : "a"} une réservation ou un vol. Annulez les réservations d'abord, ou marquez l'élève « abandonné » pour garder l'historique financier.`);
      return;
    }
    const ids = targets.map((e) => e.id);
    const names = targets.map(e => `${e.prenom} ${e.nom}`).join(", ");
    setConfirmAction({
      title: `Supprimer ${ids.length} élève${ids.length > 1 ? "s" : ""}`,
      message: `Supprimer définitivement : ${names} ?\n\nCette action est irréversible.`,
      variant: "danger",
      onConfirm: async () => {
        setBulkBusy(true);
        const { data, error } = await supabase.from("eleves").delete().in("id", ids).select("id");
        setBulkBusy(false);
        if (error) { toast.error(`Erreur : ${error.message}`); return; }
        const n = data?.length ?? 0;
        if (n < ids.length) toast.warning(`${n} élève${n > 1 ? "s" : ""} supprimé${n > 1 ? "s" : ""} sur ${ids.length}`);
        else toast.success(`${n} élève${n > 1 ? "s" : ""} supprimé${n > 1 ? "s" : ""}`);
        setSelectedIds(new Set());
        load();
      },
    });
  }

  // ══════════════════════════════════════════════════
  // TABLE — list view
  // ══════════════════════════════════════════════════
  return (
    <div>
      {formModal}

      <InvitationParentsModal
        ouvert={inviteOuvert}
        onClose={() => setInviteOuvert(false)}
        anneeLabel={anneeLabel}
        parents={inviteSelection}
        source={`${visibleSelected.length} élève${visibleSelected.length > 1 ? "s" : ""} sélectionné${visibleSelected.length > 1 ? "s" : ""}`}
      />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Eleves BIA</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {totalCount} eleve{totalCount > 1 ? "s" : ""}
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={handleExport} className="btn-secondary btn-sm">
            <Download className="w-3.5 h-3.5" /> Export
          </button>
          {!isPiloteOnly && hasExportFFA && (
            <button onClick={exportFFA} className="btn-secondary btn-sm" title="Export PDF liste BIA pour la FFA">
              <Download className="w-3.5 h-3.5" /> FFA
            </button>
          )}
          {peutVoirCni && (
            <button
              onClick={telechargerToutesLesCni}
              disabled={cniEnCours}
              className="btn-secondary btn-sm"
              title="Un seul PDF avec toutes les pieces d'identite deposees"
            >
              {cniEnCours ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <IdCard className="w-3.5 h-3.5" />}
              Toutes les CNI
            </button>
          )}
          {!isPiloteOnly && (
            <button onClick={openCreate} className="btn-primary btn-sm">
              <Plus className="w-3.5 h-3.5" /> Inscrire
            </button>
          )}
        </div>
      </div>

      <div className="flex gap-2 mb-3 flex-wrap items-center">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder="Rechercher..."
            className="input"
            style={{ paddingLeft: "2.25rem" }}
          />
        </div>
        <button
          onClick={() => setShowFilters(!showFilters)}
          className={`btn-secondary btn-sm relative ${showFilters ? "ring-2 ring-brand-400/30" : ""}`}
        >
          <Filter className="w-3.5 h-3.5" /> Filtres
          {activeFilters > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] rounded-full bg-brand-500 text-white text-[10px] font-bold flex items-center justify-center px-1">
              {activeFilters}
            </span>
          )}
        </button>
        {activeFilters > 0 && (
          <button
            onClick={() => {
              setFEtab("all");
              setFPaiement("all");
              setFAttest("all");
              setFVol1("all");
              setFBia("all");
            }}
            className="text-xs text-red-500 font-semibold"
          >
            Reset
          </button>
        )}
      </div>

      {showFilters && (
        <div className="card mb-3 p-4">
          <div className="flex gap-3 flex-wrap">
            <div className="min-w-[140px]">
              <label className="label">Etablissement</label>
              <select
                value={fEtab}
                onChange={(e) => setFEtab(e.target.value)}
                className="select"
              >
                <option value="all">Tous</option>
                {etablissements.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.nom}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-[120px]">
              <label className="label">Paiement</label>
              <select
                value={fPaiement}
                onChange={(e) => setFPaiement(e.target.value)}
                className="select"
              >
                <option value="all">Tous</option>
                <option value="oui">Paye</option>
                <option value="non">Non</option>
              </select>
            </div>
            <div className="min-w-[120px]">
              <label className="label">Attestation</label>
              <select
                value={fAttest}
                onChange={(e) => setFAttest(e.target.value)}
                className="select"
              >
                <option value="all">Toutes</option>
                <option value="oui">Signee</option>
                <option value="non">Non</option>
              </select>
            </div>
            <div className="min-w-[120px]">
              <label className="label">Vol 1</label>
              <select
                value={fVol1}
                onChange={(e) => setFVol1(e.target.value)}
                className="select"
              >
                <option value="all">Tous</option>
                <option value="oui">Oui</option>
                <option value="non">Non</option>
              </select>
            </div>
            <div className="min-w-[150px]">
              <label className="label" title={anneeExamen ? `Élèves de 21 ans au plus en ${anneeExamen}` : undefined}>
                Prime FFA {MONTANT_PRIME_FFA} €
              </label>
              <select
                value={fPrime}
                onChange={(e) => setFPrime(e.target.value)}
                disabled={!anneeExamen}
                className="select disabled:opacity-50"
              >
                <option value="all">Tous</option>
                <option value="oui">Éligibles</option>
                <option value="non">Trop âgés</option>
              </select>
            </div>
            <div className="min-w-[120px]">
              <label className="label">BIA</label>
              <select
                value={fBia}
                onChange={(e) => setFBia(e.target.value)}
                className="select"
              >
                <option value="all">Tous</option>
                <option value="admis">Admis</option>
                <option value="non">Non</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {canBulk && visibleSelected.length > 0 && (
        <div className="mb-3 flex items-center gap-3 p-3 rounded-lg bg-brand-50 border border-brand-200 flex-wrap">
          <span className="text-sm font-semibold text-brand-700">{visibleSelected.length} sélectionné{visibleSelected.length > 1 ? "s" : ""}</span>
          <button onClick={handleBulkPaid} disabled={bulkBusy} className="btn-primary btn-sm">
            {bulkBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Marquer payé
          </button>
          {canInviter && (
            <button
              onClick={() => setInviteOuvert(true)}
              disabled={bulkBusy}
              className="btn-secondary btn-sm"
              title="Envoyer aux parents le lien qui leur fait définir leur mot de passe"
            >
              <KeyRound className="w-3.5 h-3.5" /> Activer leur compte
            </button>
          )}
          <button
            onClick={() => {
              const ids = visibleSelected.map((e) => e.id).join(",");
              router.push(`/dashboard/messagerie?eleves=${ids}`);
            }}
            disabled={bulkBusy}
            className="btn-secondary btn-sm"
            title="Écrire un message libre aux familles"
          >
            <Mail className="w-3.5 h-3.5" /> Envoyer un mail
          </button>
          {isSuperadmin && (
            <button onClick={handleBulkDelete} disabled={bulkBusy} className="btn-sm border border-red-200 text-red-600 bg-red-50 hover:bg-red-100 rounded-lg px-2 py-1 text-xs font-semibold flex items-center gap-1 ml-auto">
              <Trash2 className="w-3.5 h-3.5" /> Supprimer
            </button>
          )}
          <button onClick={() => setSelectedIds(new Set())} className="text-xs text-gray-500 hover:text-gray-700">Désélectionner tout</button>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center h-48">
          <Loader2 className="w-6 h-6 animate-spin text-brand-400" />
        </div>
      ) : (
        <>
        <div className={`card p-0 overflow-auto transition-opacity ${fetching ? "opacity-60" : ""}`}>
          <table className="w-full text-sm min-w-[780px]">
            <thead>
              <tr className="bg-gray-50">
                <th className="px-3 py-2.5 w-8">
                  <input type="checkbox" className="rounded"
                    checked={filtered.length > 0 && filtered.every((s) => selectedIds.has(s.id))}
                    onChange={(e) => setSelectedIds(e.target.checked ? new Set(filtered.map((s) => s.id)) : new Set())}
                  />
                </th>
                {[
                  "Nom",
                  "Prenom",
                  "Etablissement",
                  "Classe",
                  "Paie.",
                  "Att.",
                  "Vol 1",
                  "BIA",
                  "Vol 2",
                  ...(hasVol3 ? ["ULM"] : []),
                  "",
                ].map((h) => (
                  <th
                    key={h}
                    className="px-3 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-gray-400"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={hasVol3 ? 12 : 11}
                    className="px-3 py-12 text-center text-gray-400"
                  >
                    {activeFilters === 0 && !debouncedQ ? (
                      <div className="flex flex-col items-center gap-2">
                        <Users className="w-8 h-8 text-gray-300" />
                        <p>Aucun eleve</p>
                        {!isPiloteOnly && (
                          <button
                            onClick={openCreate}
                            className="btn-primary btn-sm mt-2"
                          >
                            <Plus className="w-3.5 h-3.5" /> Inscrire
                          </button>
                        )}
                      </div>
                    ) : (
                      "Aucun élève ne correspond à ces filtres."
                    )}
                  </td>
                </tr>
              ) : (
                filtered.map((s) => (
                  <tr
                    key={s.id}
                    onClick={() => setSelected(s)}
                    className={`border-t border-gray-100 hover:bg-gray-50 cursor-pointer ${selectedIds.has(s.id) ? "bg-brand-50/40" : ""}`}
                  >
                    <td className="px-3 py-2.5 w-8" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" className="rounded"
                        checked={selectedIds.has(s.id)}
                        onChange={(e) => {
                          const next = new Set(selectedIds);
                          e.target.checked ? next.add(s.id) : next.delete(s.id);
                          setSelectedIds(next);
                        }}
                      />
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-gray-900">
                      <span className={s.abandonne ? "line-through text-gray-400" : ""}>{s.nom}</span>
                      {s.abandonne && <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-orange-100 text-orange-600 uppercase tracking-wide">Abandon</span>}
                    </td>
                    <td className="px-3 py-2.5 text-gray-700">
                      <span className={s.abandonne ? "line-through text-gray-400" : ""}>{s.prenom}</span>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="badge bg-brand-50 text-brand-500 truncate max-w-[150px]">
                        {s.etablissement?.nom || "—"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-gray-500 text-xs">
                      {s.classe}
                    </td>
                    <td className="px-3 py-2.5">
                      <Dot ok={s.paiement_effectue} />
                    </td>
                    <td className="px-3 py-2.5">
                      <Dot ok={attestationOk(s)} />
                    </td>
                    <td className="px-3 py-2.5">
                      {(() => {
                        if (s.vol1_effectue) return <Dot ok />;
                        if ((s as any).vol1_skippe) return <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-700">Décliné</span>;
                        const r = getActiveResa((s as any).reservations, 1);
                        if (r?.creneau?.date_vol)
                          return (
                            <span className="flex items-center gap-1 text-xs font-medium text-emerald-700 whitespace-nowrap">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                              {fmtDay(r.creneau.date_vol)}
                            </span>
                          );
                        return <Dot ok={false} />;
                      })()}
                    </td>
                    <td className="px-3 py-2.5">
                      {s.bia_resultat ? (
                        <span className={`badge ${s.bia_resultat === "Non admis" ? "bg-red-50 text-red-500" : "bg-emerald-50 text-emerald-600"}`}>
                          {s.bia_resultat}
                          {s.bia_resultat === "Mention" && (s as any).bia_mention && ` · ${(s as any).bia_mention}`}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      {s.vol2_effectue ? (
                        <Dot ok />
                      ) : s.vol2_refuse ? (
                        <span className="text-xs font-medium text-gray-400 whitespace-nowrap" title="L'élève ne souhaite pas faire le vol 2">
                          Renonce
                        </span>
                      ) : s.vol2_autorise ? (
                        (() => {
                          const r = getActiveResa((s as any).reservations, 2);
                          if (r?.creneau?.date_vol)
                            return (
                              <span className="flex items-center gap-1 text-xs font-medium text-emerald-700 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                                {fmtDay(r.creneau.date_vol)}
                              </span>
                            );
                          return <Dot ok={false} />;
                        })()
                      ) : (
                        "—"
                      )}
                    </td>
                    {hasVol3 && (
                      <td className="px-3 py-2.5">
                        {s.vol3_effectue ? (
                          <Dot ok />
                        ) : s.vol3_refuse ? (
                          <span className="text-xs font-medium text-gray-400 whitespace-nowrap" title="L'élève ne souhaite pas faire le vol ULM">
                            Renonce
                          </span>
                        ) : s.vol3_autorise ? (
                          (() => {
                            const r = getActiveResa((s as any).reservations, 3);
                            if (r?.creneau?.date_vol)
                              return (
                                <span className="flex items-center gap-1 text-xs font-medium text-emerald-700 whitespace-nowrap">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                                  {fmtDay(r.creneau.date_vol)}
                                </span>
                              );
                            return <Dot ok={false} />;
                          })()
                        ) : (
                          "—"
                        )}
                      </td>
                    )}
                    <td className="px-3 py-2.5">
                      <Eye className="w-4 h-4 text-brand-400" />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between gap-3 mt-3 flex-wrap">
          <span className="text-sm text-gray-500">
            {totalCount} élève{totalCount > 1 ? "s" : ""}
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage(page - 1)}
              disabled={page <= 1 || fetching}
              className="btn-secondary btn-sm"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Précédent
            </button>
            <span className="text-sm text-gray-500">
              page {page} / {pageCount}
            </span>
            <button
              onClick={() => setPage(page + 1)}
              disabled={page >= pageCount || fetching}
              className="btn-secondary btn-sm"
            >
              Suivant <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        </>
      )}

      <ConfirmModal
        open={!!confirmAction}
        title={confirmAction?.title ?? ""}
        message={confirmAction?.message ?? ""}
        variant={confirmAction?.variant}
        loading={confirmLoading}
        onCancel={() => setConfirmAction(null)}
        onConfirm={async () => {
          if (!confirmAction) return;
          setConfirmLoading(true);
          try {
            await confirmAction.onConfirm();
          } finally {
            setConfirmLoading(false);
            setConfirmAction(null);
          }
        }}
      />
    </div>
  );
}
