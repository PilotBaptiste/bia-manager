-- ============================================================================
--  PAIEMENT EN LIGNE PAR STRIPE
--  À exécuter dans Supabase › SQL Editor, APRÈS supabase-prise-en-charge-2026-12.sql.
--  Idempotent : réexécutable sans dommage.
--
--  Stripe remplace HelloAsso. Chaque aéroclub encaisse sur son propre compte :
--  sa clé secrète vit ici, dans une table que le navigateur ne lit jamais.
--  Les anciennes colonnes HelloAsso sont conservées : elles ne servent plus,
--  mais les effacer ferait disparaître la trace d'une configuration passée.
-- ============================================================================

ALTER TABLE public.organisation_secrets
  ADD COLUMN IF NOT EXISTS stripe_secret_key text;

COMMENT ON COLUMN public.organisation_secrets.stripe_secret_key IS
  'Clé secrète Stripe du club (sk_live_… ou sk_test_…). Lue uniquement par le serveur, jamais renvoyée au navigateur.';

NOTIFY pgrst, 'reload schema';
