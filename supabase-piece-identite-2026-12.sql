-- ════════════════════════════════════════════════════════════════
-- BIA Manager — pièces d'identité et élèves majeurs (décembre 2026)
-- À exécuter dans Supabase > SQL Editor APRÈS tous les scripts précédents.
-- Idempotent : peut être relancé sans risque.
--
-- Deux changements liés :
--
--   • L'autorisation parentale ne concerne que les mineurs. Un élève majeur
--     signe pour lui-même : plus rien ne l'attend, et plus rien ne le bloque
--     avant son vol de découverte.
--
--   • Chaque dossier reçoit les pièces d'identité : celle de l'élève, et
--     celle du responsable légal signataire quand l'élève est mineur. Les
--     familles les déposent depuis leur espace, en PDF recto-verso.
--
-- Ces documents sont des données sensibles : le module « Pièce d'identité »
-- est désactivé par défaut, les fichiers ne sont lisibles que par la famille
-- concernée et par l'administration du club, et tout passe par des routes
-- serveur qui vérifient à qui appartient le dossier.
--
-- Contenu :
--   1. Table pieces_identite
--   2. Qui voit quoi (RLS)
--   3. Dépôt des fichiers (storage)
--   4. reserver_vol : l'attestation n'est plus exigée d'un majeur
--   5. Isolation entre clubs
-- ════════════════════════════════════════════════════════════════

-- ─── 1. Les pièces d'identité ───────────────────────────────────
-- Une ligne par (élève, titulaire) : la pièce de l'élève d'un côté, celle de
-- son responsable légal de l'autre. Le responsable qui a plusieurs enfants
-- dépose la sienne une seule fois : les lignes de ses enfants pointent alors
-- tous sur le même fichier.
CREATE TABLE IF NOT EXISTS public.pieces_identite (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) DEFAULT public.current_org_id(),
  eleve_id uuid NOT NULL REFERENCES public.eleves(id) ON DELETE CASCADE,
  -- 'eleve' = la pièce du candidat au BIA, 'parent' = celle du signataire.
  titulaire text NOT NULL CHECK (titulaire IN ('eleve', 'parent')),
  -- Nom du titulaire, figé au dépôt : il sert d'étiquette sur le PDF groupé
  -- et survit à un changement de nom dans la fiche.
  titulaire_nom text,
  fichier_path text NOT NULL,
  fichier_nom text,
  fichier_taille integer,
  deposee_par uuid REFERENCES public.profiles(id),
  deposee_le timestamptz NOT NULL DEFAULT now(),
  UNIQUE (eleve_id, titulaire)
);
CREATE INDEX IF NOT EXISTS idx_pieces_identite_org ON public.pieces_identite(organisation_id);
CREATE INDEX IF NOT EXISTS idx_pieces_identite_eleve ON public.pieces_identite(eleve_id);

ALTER TABLE public.pieces_identite ENABLE ROW LEVEL SECURITY;

-- ─── 2. Qui voit quoi ───────────────────────────────────────────
-- La copie d'une carte d'identité ne descend pas plus bas que nécessaire :
-- l'administration du club et la famille concernée, personne d'autre. Ni les
-- pilotes, ni les gérants d'établissement, ni les formateurs.
CREATE OR REPLACE FUNCTION public.peut_voir_pieces_identite()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.is_superadmin() OR public.has_role('coordinateur');
$$;
GRANT EXECUTE ON FUNCTION public.peut_voir_pieces_identite() TO authenticated;

DROP POLICY IF EXISTS "pieces_identite_lecture" ON public.pieces_identite;
CREATE POLICY "pieces_identite_lecture" ON public.pieces_identite FOR SELECT TO authenticated
  USING (public.peut_voir_pieces_identite() OR public.est_parent_de(eleve_id));

DROP POLICY IF EXISTS "pieces_identite_depot" ON public.pieces_identite;
CREATE POLICY "pieces_identite_depot" ON public.pieces_identite FOR INSERT TO authenticated
  WITH CHECK (public.peut_voir_pieces_identite() OR public.est_parent_de(eleve_id));

DROP POLICY IF EXISTS "pieces_identite_remplacement" ON public.pieces_identite;
CREATE POLICY "pieces_identite_remplacement" ON public.pieces_identite FOR UPDATE TO authenticated
  USING (public.peut_voir_pieces_identite() OR public.est_parent_de(eleve_id))
  WITH CHECK (public.peut_voir_pieces_identite() OR public.est_parent_de(eleve_id));

DROP POLICY IF EXISTS "pieces_identite_suppression" ON public.pieces_identite;
CREATE POLICY "pieces_identite_suppression" ON public.pieces_identite FOR DELETE TO authenticated
  USING (public.peut_voir_pieces_identite() OR public.est_parent_de(eleve_id));

-- ─── 3. Dépôt des fichiers ──────────────────────────────────────
-- 8 Mo suffisent très largement pour un recto-verso scanné, et la limite
-- évite qu'un téléphone envoie une photo de 40 Mo.
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('pieces-identite', 'pieces-identite', false, 8388608)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 8388608;

-- Deux formes de chemin, deux gardiens :
--   eleves/<id de l'élève>/...   → la famille de cet élève
--   parents/<id du compte>/...   → ce compte, et lui seul
-- Ces fonctions lisent l'identifiant sans jamais lever d'erreur : un chemin
-- mal formé ne doit pas faire échouer la règle, seulement ne correspondre à
-- personne.
CREATE OR REPLACE FUNCTION public.cni_eleve_du_chemin(p_nom text)
RETURNS uuid
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN split_part(COALESCE(p_nom, ''), '/', 1) = 'eleves'
     AND split_part(COALESCE(p_nom, ''), '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN split_part(p_nom, '/', 2)::uuid
  END;
$$;
GRANT EXECUTE ON FUNCTION public.cni_eleve_du_chemin(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.cni_compte_du_chemin(p_nom text)
RETURNS uuid
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN split_part(COALESCE(p_nom, ''), '/', 1) = 'parents'
     AND split_part(COALESCE(p_nom, ''), '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN split_part(p_nom, '/', 2)::uuid
  END;
$$;
GRANT EXECUTE ON FUNCTION public.cni_compte_du_chemin(text) TO authenticated;

DROP POLICY IF EXISTS "cni_depot" ON storage.objects;
CREATE POLICY "cni_depot" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'pieces-identite'
    AND (
      public.peut_voir_pieces_identite()
      OR public.est_parent_de(public.cni_eleve_du_chemin(name))
      OR public.cni_compte_du_chemin(name) = auth.uid()
    )
  );

DROP POLICY IF EXISTS "cni_lecture" ON storage.objects;
CREATE POLICY "cni_lecture" ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'pieces-identite'
    AND (
      public.peut_voir_pieces_identite()
      OR public.est_parent_de(public.cni_eleve_du_chemin(name))
      OR public.cni_compte_du_chemin(name) = auth.uid()
    )
  );

DROP POLICY IF EXISTS "cni_suppression" ON storage.objects;
CREATE POLICY "cni_suppression" ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'pieces-identite'
    AND (
      public.peut_voir_pieces_identite()
      OR public.est_parent_de(public.cni_eleve_du_chemin(name))
      OR public.cni_compte_du_chemin(name) = auth.uid()
    )
  );

-- ─── 4. Réservation du vol 1 par un élève majeur ────────────────
-- Reprend reserver_vol à l'identique, avec une seule différence : le paiement
-- et l'attestation ne sont plus exigés d'un seul bloc. Le paiement reste dû
-- par tous ; l'attestation n'est demandée qu'aux mineurs.
CREATE OR REPLACE FUNCTION public.reserver_vol(p_creneau_id uuid, p_eleve_id uuid, p_type_vol int)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_roles text[];
  v_staff boolean;
  v_today date := (now() AT TIME ZONE 'Europe/Paris')::date;
  c record;
  e record;
  v_exam date;
  v_occupees int;
  v_res_id uuid;
  v_res_statut text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Connexion requise' USING ERRCODE = '42501';
  END IF;
  SELECT roles INTO v_roles FROM profiles WHERE id = v_uid AND COALESCE(actif, true);
  IF v_roles IS NULL THEN
    RAISE EXCEPTION 'Compte désactivé' USING ERRCODE = '42501';
  END IF;
  v_staff := v_roles && ARRAY['superadmin', 'pilote', 'coordinateur', 'gerant'];
  IF p_type_vol NOT IN (1, 2, 3) THEN
    RAISE EXCEPTION 'Type de vol invalide';
  END IF;

  -- Verrou sur le créneau : deux réservations simultanées passent l'une après l'autre
  SELECT cr.*, COALESCE(a.nb_places_eleves, 1) AS capacite, COALESCE(a.est_ulm, false) AS est_ulm INTO c
  FROM creneaux cr
  LEFT JOIN aeronefs a ON a.id = cr.aeronef_id
  WHERE cr.id = p_creneau_id
  FOR UPDATE OF cr;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Créneau introuvable';
  END IF;
  IF c.statut NOT IN ('ouvert', 'confirme') THEN
    RAISE EXCEPTION 'Ce créneau n''est plus ouvert aux réservations';
  END IF;
  IF c.date_vol < v_today THEN
    RAISE EXCEPTION 'Ce créneau est déjà passé';
  END IF;

  SELECT * INTO e FROM eleves WHERE id = p_eleve_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Élève introuvable';
  END IF;
  -- Les deux parents de l'élève peuvent réserver
  IF NOT v_staff AND NOT est_parent_de(p_eleve_id) THEN
    RAISE EXCEPTION 'Cet élève n''est pas rattaché à votre compte' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(e.abandonne, false) THEN
    RAISE EXCEPTION 'Cet élève est marqué comme abandonné';
  END IF;

  IF COALESCE(array_length(c.etablissement_ids, 1), 0) > 0 THEN
    IF NOT (e.etablissement_id::text = ANY (c.etablissement_ids)) THEN
      RAISE EXCEPTION 'Ce créneau n''est pas ouvert à l''établissement de l''élève';
    END IF;
  ELSIF c.etablissement_id IS NOT NULL AND c.etablissement_id <> e.etablissement_id THEN
    RAISE EXCEPTION 'Ce créneau n''est pas ouvert à l''établissement de l''élève';
  END IF;
  IF COALESCE(array_length(c.eleves_autorises, 1), 0) > 0 AND NOT (p_eleve_id = ANY (c.eleves_autorises)) THEN
    RAISE EXCEPTION 'Ce créneau est réservé à d''autres élèves';
  END IF;
  -- Multi-année : un élève inscrit sur 2026 ne réserve pas un créneau de 2027.
  IF c.annee_id IS NOT NULL AND e.annee_id IS NOT NULL AND c.annee_id <> e.annee_id THEN
    RAISE EXCEPTION 'Ce créneau appartient à une autre année scolaire que celle de l''élève';
  END IF;
  -- Un vol ULM se fait sur un ULM, et un vol BIA sur un avion.
  IF p_type_vol = 3 AND NOT c.est_ulm THEN
    RAISE EXCEPTION 'Le vol ULM demande un créneau sur un aéronef déclaré ULM';
  END IF;
  IF p_type_vol <> 3 AND c.est_ulm THEN
    RAISE EXCEPTION 'Ce créneau est en ULM : il ne peut accueillir qu''un vol ULM';
  END IF;

  IF p_type_vol = 1 THEN
    IF NOT COALESCE(e.paiement_effectue, false) THEN
      RAISE EXCEPTION 'Le paiement est requis avant le vol 1';
    END IF;
    -- L'autorisation parentale ne concerne que les mineurs : un élève majeur
    -- signe pour lui-même. Date de naissance inconnue = supposé mineur.
    IF NOT COALESCE(e.attestation_signee, false)
       AND (e.date_naissance IS NULL
            OR e.date_naissance > (v_today - interval '18 years')::date) THEN
      RAISE EXCEPTION 'L''attestation parentale est requise avant le vol 1';
    END IF;
    IF COALESCE(e.vol1_effectue, false) OR COALESCE(e.vol1_skippe, false) THEN
      RAISE EXCEPTION 'Le vol 1 est déjà effectué';
    END IF;
    IF e.bia_resultat = 'Non admis' THEN
      RAISE EXCEPTION 'Vol 1 impossible : BIA non admis';
    END IF;
    SELECT date_examen_bia INTO v_exam FROM annees WHERE id = c.annee_id;
    IF v_exam IS NOT NULL AND v_exam < v_today THEN
      RAISE EXCEPTION 'Vol 1 impossible : la date de l''examen BIA est passée';
    END IF;
  ELSIF p_type_vol = 2 THEN
    IF COALESCE(e.vol2_refuse, false) THEN
      RAISE EXCEPTION 'Cet élève a indiqué ne pas souhaiter faire le vol 2';
    END IF;
    IF NOT COALESCE(e.vol2_autorise, false) THEN
      RAISE EXCEPTION 'Le vol 2 n''est pas encore autorisé pour cet élève';
    END IF;
    IF NOT (COALESCE(e.vol1_effectue, false) OR COALESCE(e.vol1_skippe, false)) THEN
      RAISE EXCEPTION 'Le vol 1 doit être effectué avant le vol 2';
    END IF;
    IF COALESCE(e.vol2_effectue, false) THEN
      RAISE EXCEPTION 'Le vol 2 est déjà effectué';
    END IF;
  ELSE
    IF COALESCE(e.vol3_refuse, false) THEN
      RAISE EXCEPTION 'Cet élève a indiqué ne pas souhaiter faire le vol ULM';
    END IF;
    IF NOT COALESCE(e.vol3_autorise, false) THEN
      RAISE EXCEPTION 'Le vol ULM n''est pas encore autorisé pour cet élève';
    END IF;
    IF NOT (COALESCE(e.vol1_effectue, false) OR COALESCE(e.vol1_skippe, false)) THEN
      RAISE EXCEPTION 'Le vol 1 doit être effectué avant le vol ULM';
    END IF;
    IF COALESCE(e.vol3_effectue, false) THEN
      RAISE EXCEPTION 'Le vol ULM est déjà effectué';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM reservations r
    JOIN creneaux cc ON cc.id = r.creneau_id
    WHERE r.eleve_id = p_eleve_id AND r.type_vol = p_type_vol
      AND r.statut IN ('reserve', 'confirme') AND cc.statut <> 'annule'
      AND r.creneau_id <> p_creneau_id
  ) THEN
    RAISE EXCEPTION 'Une réservation est déjà active pour le vol %. Annulez-la d''abord.', p_type_vol;
  END IF;

  SELECT count(*) INTO v_occupees
  FROM reservations
  WHERE creneau_id = p_creneau_id AND statut <> 'annule' AND eleve_id <> p_eleve_id;
  IF v_occupees >= c.capacite THEN
    RAISE EXCEPTION 'Créneau complet';
  END IF;

  SELECT id, statut INTO v_res_id, v_res_statut
  FROM reservations WHERE creneau_id = p_creneau_id AND eleve_id = p_eleve_id;
  IF v_res_id IS NOT NULL THEN
    IF v_res_statut <> 'annule' THEN
      RAISE EXCEPTION 'Cet élève est déjà inscrit sur ce créneau';
    END IF;
    UPDATE reservations
    SET statut = 'reserve', type_vol = p_type_vol, motif_annulation = NULL, annule_par = NULL, annule_le = NULL
    WHERE id = v_res_id;
  ELSE
    INSERT INTO reservations (creneau_id, eleve_id, type_vol, statut)
    VALUES (p_creneau_id, p_eleve_id, p_type_vol, 'reserve')
    RETURNING id INTO v_res_id;
  END IF;
  RETURN v_res_id;
END;
$$;

-- ─── 5. Isolation entre clubs ───────────────────────────────────
DROP POLICY IF EXISTS "isolation_club" ON public.pieces_identite;
CREATE POLICY "isolation_club" ON public.pieces_identite AS RESTRICTIVE FOR ALL TO authenticated
  USING (organisation_id = public.current_org_id())
  WITH CHECK (organisation_id = public.current_org_id());

DROP TRIGGER IF EXISTS tenant_guard ON public.pieces_identite;
CREATE TRIGGER tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON public.pieces_identite
  FOR EACH ROW EXECUTE FUNCTION public.tenant_guard();

NOTIFY pgrst, 'reload schema';

-- ════════════════════════════════════════════════════════════════
-- Fin du script.
-- ════════════════════════════════════════════════════════════════
