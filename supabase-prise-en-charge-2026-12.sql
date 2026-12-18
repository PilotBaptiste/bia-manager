-- ============================================================================
--  PRISE EN CHARGE DES INSCRIPTIONS PAR UN TIERS
--  À exécuter dans Supabase › SQL Editor, APRÈS supabase-piece-identite-2026-12.sql.
--  Idempotent : réexécutable sans dommage.
--
--  Certains établissements ont une association (amicale, association de
--  parents, fondation) qui règle l'inscription de tous leurs élèves. Le club
--  ne veut pas cocher « payé » un par un, ni y repenser à chaque nouvel
--  inscrit : la prise en charge se déclare une fois sur l'établissement et
--  s'applique ensuite d'elle-même.
-- ============================================================================

-- ── 1. Le réglage, porté par l'établissement ────────────────────────────────
ALTER TABLE public.etablissements
  ADD COLUMN IF NOT EXISTS prise_en_charge boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS prise_en_charge_financeur text,
  ADD COLUMN IF NOT EXISTS prise_en_charge_montant numeric;

COMMENT ON COLUMN public.etablissements.prise_en_charge IS
  'Un tiers règle l''inscription de tous les élèves de cet établissement : ils sont marqués payés d''office, y compris les nouveaux inscrits.';
COMMENT ON COLUMN public.etablissements.prise_en_charge_financeur IS
  'Qui paye — association, amicale, mairie. Apparaît dans le mode de paiement et dans les finances.';
COMMENT ON COLUMN public.etablissements.prise_en_charge_montant IS
  'Montant porté sur chaque élève. Vide = le prix d''inscription du club.';

-- ── 2. Un nouvel élève arrive payé, quelle que soit la porte d'entrée ───────
--  Inscription par code, saisie à la main, import FFA : tout passe par un
--  INSERT sur eleves. Un déclencheur est le seul endroit qui les couvre tous,
--  y compris ceux qu'on ajoutera plus tard.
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

  SELECT prise_en_charge, prise_en_charge_financeur, prise_en_charge_montant
    INTO e
    FROM etablissements
   WHERE id = NEW.etablissement_id;

  IF NOT FOUND OR NOT COALESCE(e.prise_en_charge, false) THEN
    RETURN NEW;
  END IF;

  NEW.paiement_effectue := true;
  NEW.paiement_montant  := COALESCE(NEW.paiement_montant, e.prise_en_charge_montant);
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

DROP TRIGGER IF EXISTS eleves_prise_en_charge ON public.eleves;
CREATE TRIGGER eleves_prise_en_charge
  BEFORE INSERT ON public.eleves
  FOR EACH ROW EXECUTE FUNCTION public.appliquer_prise_en_charge();

NOTIFY pgrst, 'reload schema';
