"use client";
import { useState, useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { inActiveEtab } from "@/lib/etablissements";
import { useYear } from "@/contexts/YearContext";
import { toast } from "sonner";
import {
  CalendarPlus,
  Plane,
  Loader2,
  Check,
  X,
  Mail,
  Phone,
  User,
  AlertCircle,
} from "lucide-react";
import ConfirmModal from "@/components/ConfirmModal";
import { matchDesiderata } from "@/components/DesiderataGrid";
import { useModule } from "@/contexts/ModulesContext";
import { attestationOk } from "@/lib/majorite";

export default function ReservationPage() {
  const hasVol3 = useModule("vol3_ulm");
  const supabase = createClient();
  const [enfants, setEnfants] = useState<any[]>([]);
  const [creneaux, setCreneaux] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [booking, setBooking] = useState<{
    eleveId: string;
    creneauId: string;
    typeVol: number;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [confirmCancelLoading, setConfirmCancelLoading] = useState(false);
  const { activeExamDate, annees } = useYear();
  const biaExamDate = activeExamDate || "";

  /**
   * Date d'examen qui s'applique à un élève : celle de son année de BIA.
   * Un élève inscrit en 2027 ne doit pas être bloqué parce que l'examen de
   * l'année encore marquée active, 2026, est derrière nous.
   */
  const examenDeLEleve = (e: any) => {
    const sienne = annees.find((a: any) => a.id === e?.annee_id);
    // Année connue sans date d'examen = aucune échéance, donc aucun blocage.
    // Se rabattre sur l'année active rejouerait l'examen d'une autre promotion.
    if (sienne) return sienne.date_examen_bia || "";
    return biaExamDate;
  };

  function parisToday() {
    return new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Paris" });
  }

  function vol1Blocage(e: any): string | null {
    if (e.vol1_skippe) return "Le vol 1 a été passé pour cet élève.";
    if (e.bia_resultat === "Non admis") return "Vol 1 impossible : BIA non admis.";
    const examen = examenDeLEleve(e);
    if (examen && examen < parisToday()) return "Vol 1 impossible : la date de l'examen BIA est passée.";
    return null;
  }

  async function load() {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    const today = parisToday();
    // Auto-link any unlinked children (handles multi-child families and late additions)
    fetch("/api/link-parent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: user.id, email: user.email }),
    }).catch(() => {});
    const [eR, cR, etR] = await Promise.all([
      supabase
        .from("eleves")
        .select(
          "*, etablissement:etablissements!inner(nom, actif), reservations(*, creneau:creneaux(date_vol, heure_debut, heure_fin, statut, pilote:profiles!pilote_id(nom, prenom, email, telephone), aeronef:aeronefs(type_aeronef, immatriculation)))",
        )
        // Les deux responsables légaux voient l'élève
        .or(`parent_id.eq.${user.id},parent2_id.eq.${user.id}`)
        .eq("archive", false)
        .eq("etablissement.actif", true),
      supabase
        .from("creneaux")
        .select(
          "*, etablissement_ids, pilote:profiles!pilote_id(nom, prenom, email, telephone), aeronef:aeronefs(type_aeronef, immatriculation, nb_places_eleves, est_ulm), etablissement:etablissements(nom), reservations(id, statut, type_vol)",
        )
        .in("statut", ["ouvert", "confirme"])
        .gte("date_vol", today)
        .order("date_vol"),
      supabase.from("etablissements").select("id").eq("actif", true),
    ]);
    const activeIds = new Set<string>((etR.data || []).map((e: any) => e.id));
    setEnfants(eR.data || []);
    setCreneaux((cR.data || []).filter((c: any) => inActiveEtab(c, activeIds)));
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  function canCancel(r: any): { allowed: boolean; reason?: string; pilote?: { nom: string; email?: string; telephone?: string } } {
    if (!r.creneau) return { allowed: false, reason: "Données manquantes" };
    if (r.statut === "effectue")
      return { allowed: false, reason: "Vol effectué" };
    const volDate = new Date(`${r.creneau.date_vol}T${r.creneau.heure_debut}`);
    const diffH = (volDate.getTime() - Date.now()) / 36e5;
    if (diffH < 48)
      return {
        allowed: false,
        reason: "Annulation impossible moins de 48h avant le vol.",
        pilote: r.creneau.pilote ? {
          nom: `${r.creneau.pilote.prenom || ""} ${r.creneau.pilote.nom || ""}`.trim(),
          email: r.creneau.pilote.email,
          telephone: r.creneau.pilote.telephone,
        } : undefined,
      };
    return { allowed: true };
  }

  function handleCancel(id: string) {
    setConfirmCancelId(id);
  }

  async function doCancel(id: string) {
    setSaving(true);
    // Find the reservation details before cancelling (for the email)
    let cancelledRes: any = null;
    for (const e of enfants) {
      const r = (e.reservations || []).find((r: any) => r.id === id);
      if (r) { cancelledRes = { ...r, eleve: e }; break; }
    }
    const { error: cancelError } = await supabase.rpc("annuler_reservation", {
      p_reservation_id: id,
      p_motif: "Annulation par le parent",
    });
    setSaving(false);
    if (cancelError) {
      toast.error(`Annulation impossible : ${cancelError.message}`);
      load();
      return;
    }
    toast.success("Réservation annulée");
    // Send cancellation emails (fire-and-forget)
    if (cancelledRes) {
      const { data: { user } } = await supabase.auth.getUser();
      fetch("/api/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "booking_cancel",
          eleve_id: cancelledRes.eleve?.id ?? null,
          parent_email: user?.email,
          parent_prenom: cancelledRes.eleve?.parent_prenom || "",
          eleve_prenom: cancelledRes.eleve?.prenom,
          eleve_nom: cancelledRes.eleve?.nom,
          type_vol: cancelledRes.type_vol,
          date_vol: cancelledRes.creneau?.date_vol,
          heure_debut: cancelledRes.creneau?.heure_debut,
          pilote_email: cancelledRes.creneau?.pilote?.email,
          pilote_nom: cancelledRes.creneau?.pilote ? `${cancelledRes.creneau.pilote.prenom} ${cancelledRes.creneau.pilote.nom}` : "",
          motif: "Annulation par le parent",
        }),
      }).catch(() => {});
    }
    load();
  }

  async function handleBook() {
    if (!booking) return;
    setError(null);
    const enfant = enfants.find((e) => e.id === booking.eleveId);
    if (enfant) {
      const active = (enfant.reservations || []).filter(
        (r: any) => r.type_vol === booking.typeVol && r.statut !== "annule",
      );
      if (active.length > 0) {
        setError(
          `Reservation active existante pour le vol ${booking.typeVol}. Annulez-la d'abord.`,
        );
        return;
      }
      if (booking.typeVol === 1) {
        const blocage = vol1Blocage(enfant);
        if (blocage) {
          setError(blocage);
          toast.error(blocage);
          return;
        }
      }
      if (booking.typeVol === 2 && !(enfant.vol1_effectue || enfant.vol1_skippe)) {
        setError("Le vol 1 doit être effectué avant de réserver le vol 2.");
        return;
      }
      if (booking.typeVol === 3 && !(enfant.vol1_effectue || enfant.vol1_skippe)) {
        setError("Le vol 1 doit être effectué avant de réserver le vol ULM.");
        return;
      }
    }
    const slot = creneaux.find((c) => c.id === booking.creneauId);
    if (!slot || slot.date_vol < parisToday()) {
      setError("Ce créneau n'est plus disponible.");
      toast.error("Ce créneau n'est plus disponible.");
      load();
      return;
    }
    setSaving(true);
    // The database checks capacity, eligibility and the BIA date inside one locked transaction.
    const { error: bookErr } = await supabase.rpc("reserver_vol", {
      p_creneau_id: booking.creneauId,
      p_eleve_id: booking.eleveId,
      p_type_vol: booking.typeVol,
    });
    setSaving(false);
    if (bookErr) {
      setError(bookErr.message);
      toast.error(bookErr.message);
      if (bookErr.message.includes("complet")) setBooking(null);
      load();
      return;
    }
    setSuccess("Reservation confirmee !");
    setBooking(null);
    setTimeout(() => setSuccess(null), 3000);
    // Send booking confirmation emails (fire-and-forget)
    const { data: { user } } = await supabase.auth.getUser();
    const creneau = creneaux.find((c) => c.id === booking.creneauId);
    const bookedEnfant = enfants.find((e) => e.id === booking.eleveId);
    if (creneau && bookedEnfant) {
      fetch("/api/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "booking_confirm",
          eleve_id: bookedEnfant.id ?? null,
          parent_email: user?.email,
          parent_prenom: bookedEnfant.parent_prenom || "",
          eleve_prenom: bookedEnfant.prenom,
          eleve_nom: bookedEnfant.nom,
          type_vol: booking.typeVol,
          date_vol: creneau.date_vol,
          heure_debut: creneau.heure_debut,
          heure_fin: creneau.heure_fin,
          aeronef: creneau.aeronef ? `${creneau.aeronef.type_aeronef} (${creneau.aeronef.immatriculation})` : "",
          pilote_nom: creneau.pilote ? `${creneau.pilote.prenom} ${creneau.pilote.nom}` : "",
          pilote_email: creneau.pilote?.email || "",
          pilote_telephone: creneau.pilote?.telephone || "",
          etablissement: creneau.etablissement?.nom || "",
        }),
      }).catch(() => {});

    }
    load();
  }

  // Filter creneaux by student's etablissement and eleves_autorises
  function getCreneauxForEleve(enfant: any, typeVol: number) {
    const today = parisToday();
    return creneaux.filter((c) => {
      if (c.date_vol < today) return false;
      // Le vol ULM se fait sur un ULM, les vols BIA sur un avion.
      if (!!c.aeronef?.est_ulm !== (typeVol === 3)) return false;
      // Un enfant inscrit sur 2026 ne réserve pas un créneau ouvert pour 2027, et
      // inversement : l'année de l'élève et celle du créneau doivent concorder.
      if (c.annee_id && enfant.annee_id && c.annee_id !== enfant.annee_id) return false;
      // Use live aeronef capacity, not the stale stored places_disponibles
      const capacity = c.aeronef?.nb_places_eleves ?? c.places_disponibles ?? 1;
      const activeBookings = (c.reservations || []).filter(
        (r: any) => r.statut !== "annule",
      ).length;
      if (activeBookings >= capacity) return false;
      // Show creneaux for this student's établissement OR creneaux open to all
      // Multi-étab: creneau has etablissement_ids[] and etablissement_id=null
      const hasMultiEtabs = c.etablissement_ids && c.etablissement_ids.length > 0;
      if (hasMultiEtabs) {
        // Multi-étab: only show if student's établissement is in the list
        if (enfant.etablissement_id && !c.etablissement_ids.includes(enfant.etablissement_id)) return false;
      } else if (c.etablissement_id && enfant.etablissement_id && c.etablissement_id !== enfant.etablissement_id) {
        // Single-étab: must match exactly
        return false;
      }
      // If the slot restricts to specific students, check inclusion
      if (c.eleves_autorises && c.eleves_autorises.length > 0) {
        if (!c.eleves_autorises.includes(enfant.id)) return false;
      }
      return true;
    });
  }

  if (loading)
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-6 h-6 animate-spin text-brand-400" />
      </div>
    );

  /** Les vols que cet enfant peut réserver maintenant, dans l'ordre du parcours. */
  function volsReservables(e: any): number[] {
    // Abandoned students can never book
    if (e.abandonne) return [];
    const activeRes = (e.reservations || []).filter(
      (r: any) => r.statut !== "annule" && r.creneau?.statut !== "annule",
    );
    const enCours = (type: number) =>
      activeRes.some((r: any) => r.type_vol === type && r.statut !== "effectue");
    const vols: number[] = [];
    if (
      e.paiement_effectue &&
      // L'attestation parentale n'est exigée que d'un mineur.
      attestationOk(e) &&
      !e.vol1_effectue &&
      !enCours(1) &&
      !vol1Blocage(e)
    )
      vols.push(1);
    if (e.vol2_autorise && (e.vol1_effectue || e.vol1_skippe) && !e.vol2_effectue && !enCours(2)) vols.push(2);
    // Le vol ULM ne dépend ni du BIA ni du vol 2 : il suit le vol de découverte.
    if (
      hasVol3 &&
      e.vol3_autorise &&
      !e.vol3_refuse &&
      (e.vol1_effectue || e.vol1_skippe) &&
      !e.vol3_effectue &&
      !enCours(3)
    )
      vols.push(3);
    return vols;
  }

  // Une ligne par vol réservable : un enfant peut avoir son vol 2 et son vol ULM
  // ouverts en même temps, sur deux appareils différents.
  const aReserver = enfants.flatMap((e) =>
    volsReservables(e).map((typeVol) => ({ enfant: e, typeVol })),
  );

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-bold text-gray-900">Reserver un vol</h1>
        <p className="text-sm text-gray-500 mt-1">
          Creneaux disponibles pour votre etablissement
        </p>
      </div>

      {success && (
        <div className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-700 flex items-center gap-2">
          <Check className="w-4 h-4" /> {success}
        </div>
      )}

      {/* Active reservations */}
      {enfants.some(
        (e) =>
          e.reservations?.filter((r: any) => r.statut !== "annule" && r.creneau?.statut !== "annule").length > 0,
      ) && (
        <div className="card mb-4">
          <h2 className="text-sm font-semibold text-gray-900 mb-3">
            Mes reservations actives
          </h2>
          {enfants.map((e) =>
            e.reservations
              ?.filter((r: any) => r.statut !== "annule" && r.creneau?.statut !== "annule")
              .map((r: any) => {
                const ci = canCancel(r);
                return (
                  <div
                    key={r.id}
                    className="p-4 rounded-lg bg-gray-50 mb-3 border border-gray-100"
                  >
                    <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                      <div>
                        <p className="text-sm font-semibold text-gray-900">
                          {e.prenom} {e.nom} — {r.type_vol === 3 ? "Vol 3 — ULM" : `Vol ${r.type_vol}`}
                        </p>
                        <span
                          className={`badge ${r.statut === "effectue" ? "bg-emerald-50 text-emerald-600" : "bg-brand-50 text-brand-500"}`}
                        >
                          {r.statut === "effectue" ? "Effectue" : "Reserve"}
                        </span>
                      </div>
                      {r.statut !== "effectue" &&
                        (ci.allowed ? (
                          <button
                            onClick={() => handleCancel(r.id)}
                            disabled={saving}
                            className="btn-danger btn-sm"
                          >
                            <X className="w-3 h-3" /> Annuler
                          </button>
                        ) : (
                          <div className="text-right">
                            <p className="text-[10px] text-amber-600 font-medium">{ci.reason}</p>
                            {ci.pilote && (
                              <p className="text-[10px] text-gray-500 mt-0.5">
                                Contactez {ci.pilote.nom}
                                {ci.pilote.telephone && <> · <a href={`tel:${ci.pilote.telephone}`} className="text-brand-500 underline">{ci.pilote.telephone}</a></>}
                                {ci.pilote.email && <> · <a href={`mailto:${ci.pilote.email}`} className="text-brand-500 underline">{ci.pilote.email}</a></>}
                              </p>
                            )}
                          </div>
                        ))}
                    </div>
                    {r.creneau && (
                      <div className="p-3 bg-white rounded-lg border border-gray-200 mb-3">
                        <p className="text-[10px] font-semibold text-gray-400 uppercase mb-2">
                          Details du vol
                        </p>
                        <div className="grid grid-cols-2 gap-2 text-sm">
                          <div>
                            <span className="text-gray-500">Date</span>{" "}
                            <span className="font-medium">
                              {new Date(r.creneau.date_vol).toLocaleDateString(
                                "fr-FR",
                              )}
                            </span>
                          </div>
                          <div>
                            <span className="text-gray-500">Horaire</span>{" "}
                            <span className="font-medium">
                              {r.creneau.heure_debut?.slice(0, 5)} -{" "}
                              {r.creneau.heure_fin?.slice(0, 5)}
                            </span>
                          </div>
                          <div>
                            <span className="text-gray-500">Aeronef</span>{" "}
                            <span className="font-medium">
                              {r.creneau.aeronef?.type_aeronef} (
                              {r.creneau.aeronef?.immatriculation})
                            </span>
                          </div>
                          <div>
                            <span className="text-gray-500">Statut vol</span>{" "}
                            <span className="font-medium">
                              {r.creneau.statut === "termine"
                                ? "Termine"
                                : "En cours"}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                    {r.creneau?.pilote && (
                      <div className="p-3 bg-brand-50/50 rounded-lg border border-brand-100">
                        <p className="text-[10px] font-semibold text-brand-500 uppercase mb-2">
                          Votre pilote
                        </p>
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2 text-sm">
                            <User className="w-3.5 h-3.5 text-brand-400" />
                            <span className="font-medium">
                              {r.creneau.pilote.prenom} {r.creneau.pilote.nom}
                            </span>
                          </div>
                          {r.creneau.pilote.email && (
                            <div className="flex items-center gap-2 text-sm">
                              <Mail className="w-3.5 h-3.5 text-brand-400" />
                              <a
                                href={`mailto:${r.creneau.pilote.email}`}
                                className="text-brand-500 hover:underline"
                              >
                                {r.creneau.pilote.email}
                              </a>
                            </div>
                          )}
                          {r.creneau.pilote.telephone && (
                            <div className="flex items-center gap-2 text-sm">
                              <Phone className="w-3.5 h-3.5 text-brand-400" />
                              <a
                                href={`tel:${r.creneau.pilote.telephone}`}
                                className="text-brand-500 hover:underline"
                              >
                                {r.creneau.pilote.telephone}
                              </a>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              }),
          )}
        </div>
      )}

      {/* Booking */}
      {aReserver.length === 0 ? (
        <div className="card text-center py-12">
          <CalendarPlus className="w-10 h-10 text-gray-300 mx-auto mb-3" />
          <p className="text-gray-500 mb-1">Aucun enfant eligible.</p>
          <p className="text-xs text-gray-400">
            {enfants.some((e) =>
              e.reservations?.some(
                (r: any) => r.statut !== "annule" && r.statut !== "effectue",
              ),
            )
              ? "Reservation active en cours."
              : "Paiement requis, et attestation parentale pour un eleve mineur."}
          </p>
        </div>
      ) : (
        <div className="card">
          <h2 className="text-sm font-semibold text-gray-900 mb-3">
            Creneaux disponibles
          </h2>
          {aReserver.map(({ enfant, typeVol }) => {
            const available = getCreneauxForEleve(enfant, typeVol);
            const libelleVol = typeVol === 3 ? "Vol 3 — ULM" : `Vol ${typeVol}`;
            return (
              <div key={`${enfant.id}-${typeVol}`} className="mb-6">
                <div className="flex items-center gap-2 mb-3">
                  <h3 className="text-sm font-semibold text-gray-900">
                    {enfant.prenom} {enfant.nom}
                  </h3>
                  <span
                    className={`badge ${typeVol === 3 ? "bg-violet-50 text-violet-600" : typeVol === 2 ? "bg-emerald-50 text-emerald-600" : "bg-brand-50 text-brand-500"}`}
                  >
                    {libelleVol}
                  </span>
                  <span className="text-xs text-gray-400">
                    {enfant.etablissement?.nom}
                  </span>
                </div>
                {available.length === 0 ? (
                  <p className="text-sm text-gray-400 p-3">
                    {typeVol === 3
                      ? "Aucun creneau ULM disponible pour le moment."
                      : "Aucun creneau disponible pour votre etablissement."}
                  </p>
                ) : (() => {
                  const hasDesiderata = enfant.desiderata && Object.values(enfant.desiderata).some(Boolean);
                  const matchingSlots = hasDesiderata
                    ? available.filter((c) => matchDesiderata(enfant.desiderata, c.date_vol, c.heure_debut) === "match")
                    : [];
                  const otherSlots = hasDesiderata
                    ? available.filter((c) => matchDesiderata(enfant.desiderata, c.date_vol, c.heure_debut) !== "match")
                    : available;

                  const renderSlot = (c: any) => {
                    const capacity = c.aeronef?.nb_places_eleves ?? c.places_disponibles ?? 1;
                    const activeBookings = (c.reservations || []).filter((r: any) => r.statut !== "annule").length;
                    const remaining = capacity - activeBookings;
                    return (
                      <div
                        key={c.id}
                        className="p-4 rounded-lg border border-gray-100 mb-2 hover:border-brand-200 transition-colors"
                      >
                        <div className="flex items-center justify-between flex-wrap gap-3">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-lg bg-amber-50 flex items-center justify-center">
                              <Plane className="w-5 h-5 text-amber-600" />
                            </div>
                            <div>
                              <p className="text-sm font-semibold text-gray-900">
                                {new Date(c.date_vol).toLocaleDateString("fr-FR")}{" "}
                                · {c.heure_debut?.slice(0, 5)} -{" "}
                                {c.heure_fin?.slice(0, 5)}
                              </p>
                              <p className="text-xs text-gray-500">
                                {c.aeronef?.type_aeronef} (
                                {c.aeronef?.immatriculation})
                              </p>
                              <p className={`text-xs font-medium mt-0.5 ${remaining === 1 ? "text-amber-600" : "text-emerald-600"}`}>
                                {remaining === 1 ? "⚠ Dernière place" : `${remaining} place${remaining > 1 ? "s" : ""} disponible${remaining > 1 ? "s" : ""}`}
                              </p>
                            </div>
                          </div>
                          {booking?.creneauId === c.id &&
                          booking?.eleveId === enfant.id ? (
                            <div className="flex flex-col items-end gap-1">
                              {error && (
                                <p className="text-xs text-red-600">{error}</p>
                              )}
                              <div className="flex gap-2">
                                <button
                                  onClick={handleBook}
                                  disabled={saving}
                                  className="btn-primary btn-sm"
                                >
                                  {saving ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Check className="w-3.5 h-3.5" />
                                  )}{" "}
                                  Confirmer
                                </button>
                                <button
                                  onClick={() => {
                                    setBooking(null);
                                    setError(null);
                                  }}
                                  className="btn-secondary btn-sm"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              onClick={() => {
                                setError(null);
                                setBooking({
                                  eleveId: enfant.id,
                                  creneauId: c.id,
                                  typeVol,
                                });
                              }}
                              className="btn-primary btn-sm"
                            >
                              Reserver
                            </button>
                          )}
                        </div>
                        <div className="mt-3 pt-3 border-t border-gray-100 flex gap-4 text-xs text-gray-500 flex-wrap">
                          <span className="flex items-center gap-1">
                            <User className="w-3 h-3" /> {c.pilote?.prenom}{" "}
                            {c.pilote?.nom}
                          </span>
                          {c.pilote?.email && (
                            <span className="flex items-center gap-1">
                              <Mail className="w-3 h-3" /> {c.pilote.email}
                            </span>
                          )}
                          {c.pilote?.telephone && (
                            <span className="flex items-center gap-1">
                              <Phone className="w-3 h-3" /> {c.pilote.telephone}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  };

                  return (
                    <>
                      {hasDesiderata && (
                        <>
                          {matchingSlots.length > 0 ? (
                            <div className="mb-3">
                              <p className="text-xs font-semibold text-emerald-700 mb-2 flex items-center gap-1">
                                <Check className="w-3.5 h-3.5" /> Selon vos disponibilités ({matchingSlots.length})
                              </p>
                              {matchingSlots.map(renderSlot)}
                            </div>
                          ) : (
                            <p className="text-xs text-gray-400 mb-3">Aucun créneau ne correspond à vos disponibilités pour le moment.</p>
                          )}
                          {otherSlots.length > 0 && (
                            <details className="mb-2">
                              <summary className="text-xs font-semibold text-gray-500 cursor-pointer select-none list-none flex items-center gap-1 mb-2">
                                <span className="text-gray-400">▶</span> Autres créneaux ({otherSlots.length})
                              </summary>
                              {otherSlots.map(renderSlot)}
                            </details>
                          )}
                        </>
                      )}
                      {!hasDesiderata && otherSlots.map(renderSlot)}
                    </>
                  );
                })()}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmModal
        open={!!confirmCancelId}
        title="Annuler la réservation"
        message={"Confirmer l'annulation de cette réservation ?\nUn email de confirmation sera envoyé."}
        confirmLabel="Annuler la réservation"
        variant="danger"
        loading={confirmCancelLoading}
        onCancel={() => setConfirmCancelId(null)}
        onConfirm={async () => {
          if (!confirmCancelId) return;
          setConfirmCancelLoading(true);
          await doCancel(confirmCancelId);
          setConfirmCancelLoading(false);
          setConfirmCancelId(null);
        }}
      />
    </div>
  );
}
