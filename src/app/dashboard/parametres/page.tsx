"use client";
import { useState, useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { Settings2, Save, Loader2, FileSignature, Download, Eye, Info, CalendarDays, Plus, CheckCircle2, AlertTriangle, Edit, X, LockKeyhole, LockKeyholeOpen, MessageCircle, ReceiptText } from "lucide-react";
import { toast } from "sonner";
import { useYear } from "@/contexts/YearContext";

const NUMERIC_KEYS = ["prix_inscription", "subvention_federation", "duree_cible_vols"];

const DEFAULT_TEMPLATE = `Je soussigné(e) {PARENT_NOM}, parent/responsable légal de {ELEVE_PRENOM} {ELEVE_NOM}, né(e) le {ELEVE_DATE_NAISSANCE} à {ELEVE_LIEU_NAISSANCE}, autorise mon enfant à effectuer un vol découverte au sein de {NOM_AEROCLUB} dans le cadre du Brevet d'Initiation Aéronautique (BIA).

Je déclare avoir pris connaissance des conditions de vol et des mesures de sécurité en vigueur.

Fait à {LIEU_SIGNATURE}, le {DATE_SIGNATURE}`;

export default function ParametresPage() {
  const { refreshAnnees, activeExamDate, selectedAnneeId, annees: anneesContexte } = useYear();
  const anneeLabel = anneesContexte.find((a: any) => a.id === selectedAnneeId)?.label ?? "";
  const supabase = createClient();
  const [params, setParams] = useState<any[]>([]);
  const [templateText, setTemplateText] = useState(DEFAULT_TEMPLATE);
  const [attestations, setAttestations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [tab, setTab] = useState<"general" | "template" | "attestations" | "annees">("general");
  const [annees, setAnnees] = useState<any[]>([]);
  const [newAnnee, setNewAnnee] = useState({ label: "", date_debut: "", date_fin: "", date_examen_bia: "" });
  const [creatingAnnee, setCreatingAnnee] = useState(false);
  const [showNewAnneeForm, setShowNewAnneeForm] = useState(false);
  const [confirmActivate, setConfirmActivate] = useState<any | null>(null);
  const [confirmClose, setConfirmClose] = useState<any | null>(null);
  const [editingAnnee, setEditingAnnee] = useState<any | null>(null);
  const [editForm, setEditForm] = useState({ label: "", date_debut: "", date_fin: "", date_examen_bia: "" });
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    async function load() {
      const [pR, eR, anR] = await Promise.all([
        supabase.from("parametres").select("*").order("cle"),
        (() => {
          // Les attestations se lisent année par année, comme le reste du tableau de bord.
          const q = supabase.from("eleves").select("nom, prenom, attestation_signee, attestation_date, attestation_parent_signataire, attestation_url, etablissement:etablissements(nom)").eq("attestation_signee", true);
          return (selectedAnneeId ? q.eq("annee_id", selectedAnneeId) : q).order("attestation_date", { ascending: false });
        })(),
        supabase.from("annees").select("*").order("date_debut", { ascending: false }),
      ]);
      setParams(pR.data || []);
      const tpl = (pR.data || []).find((p: any) => p.cle === "template_attestation");
      if (tpl) setTemplateText(tpl.valeur);
      setAttestations(eR.data || []);
      setAnnees(anR.data || []);
      setLoading(false);
    }
    load();
  }, [selectedAnneeId]);

  async function handleCreateAnnee() {
    if (!newAnnee.label.trim() || !newAnnee.date_debut || !newAnnee.date_fin) {
      toast.error("Remplissez tous les champs"); return;
    }
    setCreatingAnnee(true);
    const { error } = await supabase.from("annees").insert({
      label: newAnnee.label.trim(),
      date_debut: newAnnee.date_debut,
      date_fin: newAnnee.date_fin,
      date_examen_bia: newAnnee.date_examen_bia || null,
      active: false,
    });
    if (error) { toast.error(error.message); setCreatingAnnee(false); return; }
    toast.success(`Année ${newAnnee.label} créée`);
    setNewAnnee({ label: "", date_debut: "", date_fin: "", date_examen_bia: "" });
    refreshAnnees();
    setShowNewAnneeForm(false);
    setCreatingAnnee(false);
    const { data } = await supabase.from("annees").select("*").order("date_debut", { ascending: false });
    setAnnees(data || []);
  }

  async function handleActivateAnnee(annee: any) {
    const { error: offErr } = await supabase.from("annees").update({ active: false }).neq("id", annee.id);
    const { error: onErr } = offErr ? { error: offErr } : await supabase.from("annees").update({ active: true }).eq("id", annee.id);
    if (onErr) { toast.error(onErr.message); return; }
    refreshAnnees();
    toast.success(`Année ${annee.label} activée — c'est désormais l'année en cours du club`);
    setConfirmActivate(null);
    const { data } = await supabase.from("annees").select("*").order("date_debut", { ascending: false });
    setAnnees(data || []);
  }

  async function handleCloseAnnee(annee: any) {
    const { error: closeErr } = await supabase.from("annees").update({ active: false }).eq("id", annee.id);
    if (closeErr) { toast.error(closeErr.message); return; }
    refreshAnnees();
    toast.success(`Année ${annee.label} clôturée — aucune année n'est active`);
    setConfirmClose(null);
    const { data } = await supabase.from("annees").select("*").order("date_debut", { ascending: false });
    setAnnees(data || []);
  }

  async function handleSaveEditAnnee() {
    if (!editingAnnee) return;
    if (!editForm.label.trim() || !editForm.date_debut || !editForm.date_fin) {
      toast.error("Tous les champs sont obligatoires"); return;
    }
    setSavingEdit(true);
    const { error } = await supabase.from("annees").update({
      label: editForm.label.trim(),
      date_debut: editForm.date_debut,
      date_fin: editForm.date_fin,
      date_examen_bia: editForm.date_examen_bia || null,
    }).eq("id", editingAnnee.id);
    setSavingEdit(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Année mise à jour");
    setEditingAnnee(null);
    refreshAnnees();
    const { data } = await supabase.from("annees").select("*").order("date_debut", { ascending: false });
    setAnnees(data || []);
  }

  function updateParam(cle: string, valeur: string) {
    setParams(prev => prev.map(p => p.cle === cle ? { ...p, valeur } : p));
    setSaved(false);
  }

  async function handleSave() {
    const invalid = params.find(p => NUMERIC_KEYS.includes(p.cle) && !Number.isFinite(parseFloat(p.valeur)));
    if (invalid) { toast.error(`« ${labels[invalid.cle] || invalid.cle} » doit être un nombre`); return; }
    setSaving(true);
    for (const p of params) {
      const { error } = await supabase.from("parametres").update({ valeur: p.valeur }).eq("cle", p.cle);
      if (error) { setSaving(false); toast.error(`${labels[p.cle] || p.cle} : ${error.message}`); return; }
    }
    setSaving(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  }

  async function handleSaveTemplate() {
    setSaving(true);
    // Check if template param exists
    const existing = params.find(p => p.cle === "template_attestation");
    if (existing) {
      await supabase.from("parametres").update({ valeur: templateText }).eq("cle", "template_attestation");
    } else {
      await supabase.from("parametres").insert({ cle: "template_attestation", valeur: templateText, description: "Template de l attestation parentale" });
    }
    setSaving(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  }

  async function downloadAttestation(attestation: any) {
    if (!attestation.attestation_url) return;
    const { data, error } = await supabase.storage.from("attestations").download(attestation.attestation_url.replace(/^.*\/attestations\//, ""));
    if (data) {
      const url = URL.createObjectURL(data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `attestation_${attestation.nom}_${attestation.prenom}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    }
  }

  const labels: Record<string, string> = {
    prix_inscription: "Prix inscription (€)",
    subvention_federation: "Subvention fédération / BIA réussi (€)",
    duree_cible_vols: "Durée cible totale 2 vols (min)",
    nom_aeroclub: "Nom de l'aéroclub",
    email_aeroclub: "Email de contact",
    telephone_aeroclub: "Téléphone",
    sigle_aeroclub: "Sigle (menu, objet des emails)",
    lieu_vol: "Lieu des vols (une information par ligne)",
    whatsapp_support: "WhatsApp du support (format international, ex. 33612345678)",
    telephone_support: "Téléphone du support affiché",
    email_support: "Email du support affiché aux familles",
    message_support: "Message affiché aux familles (horaires, consignes…)",
    vol2_sans_bia: "Autoriser le vol 2 même sans le BIA",
    club_raison_sociale: "Dénomination exacte de l'association",
    club_adresse: "Adresse du siège social",
    club_siret: "SIRET, ou numéro RNA (W…)",
    club_tva_mention: "Mention de TVA portée sur les reçus",
  };
  const CLUB_KEYS = ["nom_aeroclub", "sigle_aeroclub", "email_aeroclub", "telephone_aeroclub", "lieu_vol"];
  const SUPPORT_KEYS = ["email_support", "telephone_support", "whatsapp_support", "message_support"];
  const REGLES_KEYS = ["vol2_sans_bia"];
  const LEGAL_KEYS = ["club_raison_sociale", "club_adresse", "club_siret", "club_tva_mention"];

  const variables = [
    { var: "{PARENT_NOM}", desc: "Prénom + Nom du parent" },
    { var: "{NOM_AEROCLUB}", desc: "Nom de l'aéroclub (réglage Informations aéroclub)" },
    { var: "{PARENT_PRENOM}", desc: "Prénom du parent" },
    { var: "{PARENT_NOM_FAMILLE}", desc: "Nom de famille du parent" },
    { var: "{ELEVE_PRENOM}", desc: "Prénom de l'élève" },
    { var: "{ELEVE_NOM}", desc: "Nom de l'élève" },
    { var: "{ELEVE_DATE_NAISSANCE}", desc: "Date de naissance" },
    { var: "{ELEVE_LIEU_NAISSANCE}", desc: "Lieu de naissance" },
    { var: "{ETABLISSEMENT}", desc: "Nom de l'établissement" },
    { var: "{DATE_SIGNATURE}", desc: "Date de signature" },
    { var: "{ANNEE}", desc: "Année en cours" },
  ];

  if (loading) return <div className="flex items-center justify-center h-64"><Loader2 className="w-6 h-6 animate-spin text-brand-400" /></div>;

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Paramètres</h1>
          <p className="text-sm text-gray-500 mt-0.5">Configuration générale — Admin du club</p>
        </div>
      </div>

      {saved && (
        <div className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-700">
          ✅ Enregistré avec succès
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 mb-5 bg-gray-100 rounded-lg p-0.5 w-fit">
        {[
          { key: "general", label: "Général", icon: Settings2 },
          { key: "annees", label: "Années scolaires", icon: CalendarDays },
          { key: "template", label: "Template attestation", icon: FileSignature },
          { key: "attestations", label: "Attestations signées", icon: Eye },
        ].map(({ key, label, icon: Icon }) => (
          <button key={key} onClick={() => setTab(key as any)}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-semibold transition-all ${tab === key ? "bg-white text-brand-500 shadow-sm" : "text-gray-500 hover:text-gray-700"}`}>
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
      </div>

      {tab === "general" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="card">
            <h2 className="text-sm font-semibold text-gray-900 mb-4 flex items-center gap-2">
              <Settings2 className="w-4 h-4 text-brand-400" /> Tarification
            </h2>
            {params.filter(p => ["prix_inscription", "subvention_federation", "duree_cible_vols"].includes(p.cle)).map(p => (
              <div key={p.cle} className="mb-3">
                <label className="label">{labels[p.cle] || p.cle}</label>
                <input type="number" value={p.valeur} onChange={e => updateParam(p.cle, e.target.value)} className="input" />
                {p.description && <p className="text-[11px] text-gray-400 mt-1">{p.description}</p>}
              </div>
            ))}
          </div>
          <div className="card">
            <h2 className="text-sm font-semibold text-gray-900 mb-4 flex items-center gap-2">
              <Settings2 className="w-4 h-4 text-brand-400" /> Informations aéroclub
            </h2>
            {CLUB_KEYS.map(cle => params.find(p => p.cle === cle)).filter(Boolean).map((p: any) => (
              <div key={p.cle} className="mb-3">
                <label className="label">{labels[p.cle] || p.cle}</label>
                {p.cle === "lieu_vol" ? (
                  <textarea value={p.valeur} onChange={e => updateParam(p.cle, e.target.value)} className="input min-h-[64px]" rows={2} />
                ) : (
                  <input value={p.valeur} onChange={e => updateParam(p.cle, e.target.value)} className="input" />
                )}
              </div>
            ))}
            <p className="text-[11px] text-gray-400">Ces informations apparaissent dans les emails, les attestations et les écrans de connexion.</p>
          </div>
          <div className="card">
            <h2 className="text-sm font-semibold text-gray-900 mb-4 flex items-center gap-2">
              <ReceiptText className="w-4 h-4 text-brand-400" /> Identité sur les reçus
            </h2>
            {LEGAL_KEYS.map(cle => params.find(p => p.cle === cle)).filter(Boolean).map((p: any) => (
              <div key={p.cle} className="mb-3">
                <label className="label">{labels[p.cle] || p.cle}</label>
                <input value={p.valeur} onChange={e => updateParam(p.cle, e.target.value)} className="input" />
              </div>
            ))}
            <p className="text-[11px] text-gray-400">
              Ces informations figurent sur le reçu envoyé à la famille après un paiement en ligne. Pour une
              prestation à partir de 25 €, la remise d&apos;une note nommant le prestataire est obligatoire :
              renseignez au moins la dénomination et l&apos;adresse. La mention de TVA est à faire confirmer par
              votre comptable.
            </p>
          </div>
          <div className="card">
            <h2 className="text-sm font-semibold text-gray-900 mb-4 flex items-center gap-2">
              <MessageCircle className="w-4 h-4 text-brand-400" /> Support aux familles
            </h2>
            {SUPPORT_KEYS.map(cle => params.find(p => p.cle === cle)).filter(Boolean).map((p: any) => (
              <div key={p.cle} className="mb-3">
                <label className="label">{labels[p.cle] || p.cle}</label>
                {p.cle === "message_support" ? (
                  <textarea value={p.valeur} onChange={e => updateParam(p.cle, e.target.value)} className="input min-h-[64px]" rows={3}
                    placeholder="Ex. : Pour toute question sur les vols, contactez-nous du lundi au vendredi." />
                ) : (
                  <input value={p.valeur} onChange={e => updateParam(p.cle, e.target.value)} className="input" />
                )}
              </div>
            ))}
            <p className="text-[11px] text-gray-400">
              Ce que les familles voient dans l&apos;onglet Support de leur espace. Laissez vide pour masquer une ligne.
            </p>
          </div>
          <div className="card">
            <h2 className="text-sm font-semibold text-gray-900 mb-4 flex items-center gap-2">
              <Settings2 className="w-4 h-4 text-brand-400" /> Règles des vols
            </h2>
            {REGLES_KEYS.map(cle => params.find(p => p.cle === cle)).filter(Boolean).map((p: any) => (
              <div key={p.cle} className="mb-3">
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={p.valeur === "true"}
                    onChange={e => updateParam(p.cle, e.target.checked ? "true" : "false")}
                  />
                  <span className="text-sm font-medium text-gray-700">{labels[p.cle] || p.cle}</span>
                </label>
                <p className="text-[11px] text-gray-400 mt-1 ml-6">
                  Par défaut, un élève non admis au BIA perd l&apos;autorisation du vol 2. Avec ce réglage,
                  l&apos;aéroclub peut la maintenir au cas par cas depuis la fiche de l&apos;élève.
                </p>
              </div>
            ))}
          </div>
          <div className="card">
            <h2 className="text-sm font-semibold text-gray-900 mb-4 flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-brand-400" /> Dates importantes
            </h2>
            <div className="mb-3">
              <p className="label">Date de l&apos;examen BIA — année active</p>
              <p className="text-sm font-semibold text-gray-900">
                {activeExamDate ? new Date(`${activeExamDate}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "Non renseignée"}
              </p>
              <p className="text-[11px] text-gray-400 mt-1">
                Chaque année scolaire a sa propre date : renseignez-la en créant ou modifiant l&apos;année dans l&apos;onglet Années. Après cette date, les élèves sans Vol 1 ne peuvent plus réserver et disparaissent des listes des pilotes.
              </p>
              <button type="button" onClick={() => setTab("annees")} className="btn-secondary btn-sm mt-2">Gérer les années</button>
            </div>
          </div>
          <div className="md:col-span-2 flex justify-end">
            <button onClick={handleSave} disabled={saving} className="btn-primary">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Enregistrer
            </button>
          </div>
        </div>
      )}

      {tab === "annees" && (
        <div className="space-y-4">

          {/* Modal confirmation activation */}
          {confirmActivate && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setConfirmActivate(null)}>
              <div className="absolute inset-0 bg-black/40" />
              <div onClick={e => e.stopPropagation()} className="relative bg-white rounded-2xl p-6 w-full max-w-md shadow-xl">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5 text-amber-600" />
                  </div>
                  <div>
                    <p className="font-bold text-gray-900">Activer l'année {confirmActivate.label} ?</p>
                    <p className="text-sm text-gray-500">L'année actuellement active sera désactivée.</p>
                  </div>
                </div>
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 mb-4 text-sm text-amber-800">
                  <p className="font-semibold mb-1">Ce que ça change :</p>
                  <ul className="space-y-1 text-xs">
                    <li>• Les inscriptions venues du <strong>formulaire public</strong> iront sur l'année <strong>{confirmActivate.label}</strong></li>
                    <li>• Le <strong>tableau de bord</strong> résumera cette année, et c'est elle qui portera l'étoile ★ dans le menu</li>
                    <li>• Les inscriptions et les créneaux saisis depuis le tableau de bord continuent de suivre l'année choisie dans le <strong>sélecteur du menu</strong> : vous pouvez travailler sur une autre année sans l'activer</li>
                    <li>• Aucune donnée n'est déplacée : les années précédentes restent consultables dans <strong>Archives</strong></li>
                  </ul>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => setConfirmActivate(null)} className="btn-secondary btn-sm flex-1">Annuler</button>
                  <button onClick={() => handleActivateAnnee(confirmActivate)} className="btn-primary btn-sm flex-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Activer {confirmActivate.label}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Modal confirmation clôture */}
          {confirmClose && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setConfirmClose(null)}>
              <div className="absolute inset-0 bg-black/40" />
              <div onClick={e => e.stopPropagation()} className="relative bg-white rounded-2xl p-6 w-full max-w-md shadow-xl">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center shrink-0">
                    <LockKeyhole className="w-5 h-5 text-red-600" />
                  </div>
                  <div>
                    <p className="font-bold text-gray-900">Clôturer l'année {confirmClose.label} ?</p>
                    <p className="text-sm text-gray-500">Elle ne sera plus l'année active.</p>
                  </div>
                </div>
                <div className="bg-red-50 border border-red-200 rounded-lg p-3 mb-4 text-sm text-red-800">
                  <ul className="space-y-1 text-xs">
                    <li>• Plus aucune année ne sera active — les nouvelles créations seront bloquées</li>
                    <li>• Vous pourrez la réouvrir ou activer une autre année à tout moment</li>
                    <li>• Toutes les données sont conservées et consultables dans Archives</li>
                  </ul>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => setConfirmClose(null)} className="btn-secondary btn-sm flex-1">Annuler</button>
                  <button onClick={() => handleCloseAnnee(confirmClose)} className="btn-danger btn-sm flex-1">
                    <LockKeyhole className="w-3.5 h-3.5" /> Clôturer {confirmClose.label}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="card">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-brand-400" /> Années scolaires
              </h2>
              <button onClick={() => { setShowNewAnneeForm(true); setEditingAnnee(null); }} className="btn-primary btn-sm">
                <Plus className="w-3.5 h-3.5" /> Nouvelle année
              </button>
            </div>

            {showNewAnneeForm && (
              <div className="mb-4 p-4 bg-brand-50 border border-brand-200 rounded-xl space-y-3">
                <p className="text-sm font-semibold text-brand-700">Créer une nouvelle année scolaire</p>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div>
                    <label className="label">Libellé *</label>
                    <input className="input" placeholder="2027" value={newAnnee.label} onChange={e => setNewAnnee({ ...newAnnee, label: e.target.value })} />
                  </div>
                  <div>
                    <label className="label">Début *</label>
                    <input type="date" className="input" value={newAnnee.date_debut} onChange={e => setNewAnnee({ ...newAnnee, date_debut: e.target.value })} />
                  </div>
                  <div>
                    <label className="label">Fin *</label>
                    <input type="date" className="input" value={newAnnee.date_fin} onChange={e => setNewAnnee({ ...newAnnee, date_fin: e.target.value })} />
                  </div>
                  <div>
                    <label className="label">Examen BIA</label>
                    <input type="date" className="input" value={newAnnee.date_examen_bia} onChange={e => setNewAnnee({ ...newAnnee, date_examen_bia: e.target.value })} />
                  </div>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => setShowNewAnneeForm(false)} className="btn-secondary btn-sm">Annuler</button>
                  <button onClick={handleCreateAnnee} disabled={creatingAnnee} className="btn-primary btn-sm">
                    {creatingAnnee ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                    Créer l'année
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-2">
              {annees.map((a) => (
                <div key={a.id}>
                  <div className={`flex items-center justify-between p-3 rounded-xl border ${a.active ? "bg-emerald-50 border-emerald-200" : "bg-gray-50 border-gray-200"} ${editingAnnee?.id === a.id ? "rounded-b-none border-b-0" : ""}`}>
                    <div className="flex items-center gap-3">
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${a.active ? "bg-emerald-100" : "bg-gray-200"}`}>
                        <CalendarDays className={`w-4 h-4 ${a.active ? "text-emerald-600" : "text-gray-500"}`} />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-bold text-gray-900">{a.label}</p>
                          {a.active && <span className="badge bg-emerald-100 text-emerald-700 text-[10px]">Active</span>}
                        </div>
                        <p className="text-xs text-gray-500">
                          {new Date(a.date_debut).toLocaleDateString("fr-FR")} → {new Date(a.date_fin).toLocaleDateString("fr-FR")}
                          {" · "}Examen BIA : {a.date_examen_bia ? new Date(`${a.date_examen_bia}T12:00:00`).toLocaleDateString("fr-FR") : <span className="text-amber-600 font-medium">à renseigner</span>}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {/* Modifier les dates */}
                      <button
                        onClick={() => {
                          if (editingAnnee?.id === a.id) { setEditingAnnee(null); return; }
                          setEditingAnnee(a);
                          setEditForm({ label: a.label, date_debut: a.date_debut, date_fin: a.date_fin, date_examen_bia: a.date_examen_bia || "" });
                          setShowNewAnneeForm(false);
                        }}
                        className="btn-secondary btn-sm"
                        title="Modifier"
                      >
                        {editingAnnee?.id === a.id ? <X className="w-3.5 h-3.5" /> : <Edit className="w-3.5 h-3.5" />}
                        {editingAnnee?.id === a.id ? "Annuler" : "Modifier"}
                      </button>
                      {/* Clôturer / Réouvrir */}
                      {a.active ? (
                        <button onClick={() => setConfirmClose(a)} className="btn-secondary btn-sm text-red-600 border-red-200 hover:bg-red-50">
                          <LockKeyhole className="w-3.5 h-3.5" /> Clôturer
                        </button>
                      ) : (
                        <button onClick={() => setConfirmActivate(a)} className="btn-secondary btn-sm text-emerald-700 border-emerald-300 hover:bg-emerald-50">
                          <LockKeyholeOpen className="w-3.5 h-3.5" /> Réouvrir
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Formulaire d'édition inline */}
                  {editingAnnee?.id === a.id && (
                    <div className="p-4 bg-brand-50 border border-brand-200 border-t-0 rounded-b-xl space-y-3">
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <div>
                          <label className="label">Libellé</label>
                          <input className="input" value={editForm.label} onChange={e => setEditForm({ ...editForm, label: e.target.value })} />
                        </div>
                        <div>
                          <label className="label">Date de début</label>
                          <input type="date" className="input" value={editForm.date_debut} onChange={e => setEditForm({ ...editForm, date_debut: e.target.value })} />
                        </div>
                        <div>
                          <label className="label">Date de fin</label>
                          <input type="date" className="input" value={editForm.date_fin} onChange={e => setEditForm({ ...editForm, date_fin: e.target.value })} />
                        </div>
                        <div>
                          <label className="label">Examen BIA</label>
                          <input type="date" className="input" value={editForm.date_examen_bia} onChange={e => setEditForm({ ...editForm, date_examen_bia: e.target.value })} />
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <button onClick={handleSaveEditAnnee} disabled={savingEdit} className="btn-primary btn-sm">
                          {savingEdit ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                          Enregistrer
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
              {annees.length === 0 && <p className="text-sm text-gray-400 text-center py-4">Aucune année créée.</p>}
            </div>

            <div className="mt-4 p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-700">
              <p className="font-semibold mb-1">💡 Fonctionnement multi-année</p>
              <p>Avant chaque rentrée, créez la nouvelle année avec sa date d'examen BIA. Vous pouvez l'utiliser sans l'activer : choisissez-la dans le sélecteur <strong>Année scolaire</strong> du menu, et les inscriptions, imports et créneaux s'y rattacheront, pendant que l'année en cours continue de tourner.</p>
              <p>Activer une année désigne l'<strong>année en cours</strong> du club (★) : celle du tableau de bord et des inscriptions venues du formulaire public. Les années passées restent consultables via <strong>Archives</strong>.</p>
            </div>
          </div>
        </div>
      )}

      {tab === "template" && (
        <div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 card">
              <h2 className="text-sm font-semibold text-gray-900 mb-3">Texte de l&apos;attestation</h2>
              <p className="text-xs text-gray-500 mb-3">Modifiez le texte ci-dessous. Utilisez les variables entre accolades pour insérer automatiquement les données de chaque élève.</p>
              <textarea
                value={templateText}
                onChange={e => setTemplateText(e.target.value)}
                className="input min-h-[300px] resize-y font-mono text-xs"
              />
              <div className="flex justify-between items-center mt-4">
                <button onClick={() => setTemplateText(DEFAULT_TEMPLATE)} className="text-xs text-gray-400 hover:text-gray-600">
                  Réinitialiser le template par défaut
                </button>
                <button onClick={handleSaveTemplate} disabled={saving} className="btn-primary">
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Enregistrer le template
                </button>
              </div>
            </div>
            <div className="card">
              <h2 className="text-sm font-semibold text-gray-900 mb-3 flex items-center gap-2">
                <Info className="w-4 h-4 text-brand-400" /> Variables disponibles
              </h2>
              <div className="space-y-2">
                {variables.map(v => (
                  <div key={v.var} className="flex items-start gap-2">
                    <code className="text-[10px] bg-brand-50 text-brand-500 px-1.5 py-0.5 rounded font-mono whitespace-nowrap">{v.var}</code>
                    <span className="text-xs text-gray-500">{v.desc}</span>
                  </div>
                ))}
              </div>
              <div className="mt-4 p-3 bg-gray-50 rounded-lg">
                <p className="text-[10px] text-gray-400">
                  Le PDF sera généré automatiquement avec le nom du parent signataire, la date et l&apos;heure de signature.
                  Le document sera stocké de manière sécurisée et accessible uniquement par vous (SuperAdmin).
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === "attestations" && (
        <div className="card">
          <h2 className="text-sm font-semibold text-gray-900 mb-3">
            Attestations signées ({attestations.length}){anneeLabel ? <span className="font-normal text-gray-400"> · {anneeLabel}</span> : null}
          </h2>
          {attestations.length === 0 ? (
            <p className="text-sm text-gray-400 py-6 text-center">Aucune attestation signée pour le moment.</p>
          ) : (
            <div className="space-y-2">
              {attestations.map((a: any, i: number) => (
                <div key={i} className="flex items-center justify-between p-3 rounded-lg bg-gray-50">
                  <div>
                    <p className="text-sm font-medium text-gray-900">{a.prenom} {a.nom}</p>
                    <p className="text-xs text-gray-500">
                      {a.etablissement?.nom} · Signé le {new Date(a.attestation_date).toLocaleDateString("fr-FR")} par {a.attestation_parent_signataire}
                    </p>
                  </div>
                  <button onClick={() => downloadAttestation(a)} className="btn-secondary btn-sm">
                    <Download className="w-3.5 h-3.5" /> PDF
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
