-- ============================================================================
--  PRIX PAR ÉTABLISSEMENT ET REÇU DE PAIEMENT
--  À exécuter dans Supabase › SQL Editor, APRÈS supabase-stripe-2026-12.sql.
--  Idempotent : réexécutable sans dommage.
-- ============================================================================

-- ── 1. Le prix d'inscription peut dépendre de l'établissement ───────────────
--  Vide = le prix du club s'applique. C'est le cas général, et le réglage
--  n'existe que pour les établissements qui font exception.
ALTER TABLE public.etablissements
  ADD COLUMN IF NOT EXISTS prix_inscription numeric;

COMMENT ON COLUMN public.etablissements.prix_inscription IS
  'Prix d''inscription propre à cet établissement. Vide = le prix du club (paramètre prix_inscription).';

-- ── 2. Identité légale du club ──────────────────────────────────────────────
--  Le vendeur de cette prestation est le club, pas l'éditeur : c'est son
--  identité qui doit figurer sur le reçu remis à la famille.
INSERT INTO public.parametres (organisation_id, cle, valeur, description)
SELECT o.id, v.cle, v.valeur, v.description
FROM public.organisations o
CROSS JOIN (VALUES
  ('club_raison_sociale', '', 'Dénomination exacte de l''association, telle qu''elle figure dans ses statuts'),
  ('club_adresse', '', 'Adresse du siège social, sur une seule ligne'),
  ('club_siret', '', 'SIRET, ou numéro RNA (W…) si l''association n''est pas immatriculée'),
  ('club_tva_mention', 'TVA non applicable, article 293 B du CGI', 'Mention de TVA portée sur les reçus. À faire confirmer par votre comptable.')
) AS v(cle, valeur, description)
WHERE NOT EXISTS (
  SELECT 1 FROM public.parametres p
   WHERE p.organisation_id = o.id AND p.cle = v.cle
);

-- ── 3. Numérotation des reçus, par club et par année civile ─────────────────
CREATE TABLE IF NOT EXISTS public.compteurs_recus (
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  annee int NOT NULL,
  dernier int NOT NULL DEFAULT 0,
  PRIMARY KEY (organisation_id, annee)
);
ALTER TABLE public.compteurs_recus ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.compteurs_recus FROM anon, authenticated;

ALTER TABLE public.paiements
  ADD COLUMN IF NOT EXISTS numero_recu text;

COMMENT ON COLUMN public.paiements.numero_recu IS
  'Numéro du reçu remis à la famille, attribué une seule fois à l''encaissement.';

-- Attribution atomique : deux paiements simultanés ne peuvent pas recevoir le
-- même numéro, l'incrément et la lecture se faisant dans la même instruction.
CREATE OR REPLACE FUNCTION public.prochain_numero_recu(p_org uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_annee int := EXTRACT(YEAR FROM now())::int;
  v_n int;
BEGIN
  INSERT INTO compteurs_recus (organisation_id, annee, dernier)
  VALUES (p_org, v_annee, 1)
  ON CONFLICT (organisation_id, annee)
  DO UPDATE SET dernier = compteurs_recus.dernier + 1
  RETURNING dernier INTO v_n;
  RETURN v_annee || '-' || lpad(v_n::text, 4, '0');
END;
$$;

-- ── 4. Prise en charge : à défaut de montant, le tarif de l'établissement ──
--  Reprise à l'identique de supabase-prise-en-charge-2026-12.sql, au repli
--  près : sans montant de prise en charge, le prix propre à l'établissement
--  s'applique. Sans cela, un établissement qui règle pour ses élèves sans
--  préciser de montant les enregistrait à zéro.
CREATE OR REPLACE FUNCTION public.appliquer_prise_en_charge()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  e RECORD;
BEGIN
  -- Un paiement déjà renseigné (import d'un historique, règlement individuel)
  -- fait foi : on ne le réécrit pas.
  IF COALESCE(NEW.paiement_effectue, false) OR NEW.etablissement_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT prise_en_charge, prise_en_charge_financeur, prise_en_charge_montant, prix_inscription
    INTO e
    FROM etablissements
   WHERE id = NEW.etablissement_id;

  IF NOT FOUND OR NOT COALESCE(e.prise_en_charge, false) THEN
    RETURN NEW;
  END IF;

  NEW.paiement_effectue := true;
  NEW.paiement_montant  := COALESCE(NEW.paiement_montant, e.prise_en_charge_montant, e.prix_inscription);
  NEW.paiement_date     := COALESCE(NEW.paiement_date, now());
  NEW.paiement_mode     := COALESCE(
    NEW.paiement_mode,
    CASE
      WHEN COALESCE(trim(e.prise_en_charge_financeur), '') <> ''
        THEN 'Prise en charge — ' || trim(e.prise_en_charge_financeur)
      ELSE 'Prise en charge'
    END);
  RETURN NEW;
END;
$$;

NOTIFY pgrst, 'reload schema';
