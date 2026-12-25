-- Run only against a disposable PostgreSQL database. All fixtures are rolled back.
BEGIN;
DO $$ BEGIN
  CREATE ROLE authenticated;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE ROLE anon;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE ROLE service_role;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(auth.jwt()->>'sub', '')::uuid
$$;
GRANT USAGE ON SCHEMA auth TO authenticated;
\ir ../../drizzle/0000_budget_initial.sql
\ir ../../drizzle/0001_misty_rictor.sql
\ir ../../drizzle/0002_account_opening_balance.sql
\ir ../../drizzle/0003_strange_squadron_sinister.sql
\ir ../../drizzle/0004_solid_imperial_guard.sql
\ir ../../drizzle/0005_graceful_mathemanic.sql
\ir ../../drizzle/0006_loan_schedule_validation.sql
\ir ../../drizzle/0007_chunky_night_nurse.sql
\ir ../../drizzle/0008_rare_angel.sql
\ir ../../drizzle/0009_cloudy_queen_noir.sql
\ir ../../drizzle/0010_budget_currency_locale.sql
\ir ../../drizzle/0011_grey_skreet.sql
\ir ../../drizzle/0012_recurring_currency_guard.sql
\ir ../../drizzle/0013_eminent_next_avengers.sql
\ir ../../drizzle/0014_nice_ken_ellis.sql
\ir ../../drizzle/0015_ambiguous_mister_fear.sql
\ir ../../drizzle/0016_overconfident_avengers.sql
\ir ../../drizzle/0017_historical_exchange_rates.sql
\ir ../../drizzle/0018_sharp_galactus.sql
\ir ../../drizzle/0019_yielding_jack_power.sql
\ir ../../drizzle/0020_mcp_write_rpcs.sql
\ir ../../drizzle/0025_mcp_update_transactions.sql
\ir ../../drizzle/0027_mcp_write_grant_permissions.sql

INSERT INTO auth.users VALUES
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002'),
  ('00000000-0000-4000-8000-000000000003');
INSERT INTO budget_owners VALUES
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002');
INSERT INTO budget_accounts (id, user_id, name) VALUES
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'Owner account'),
  ('10000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'Unapproved account'),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000002', 'Other account');
INSERT INTO budget_mcp_write_grants (user_id, client_id, operation, resource_type, resource_id)
VALUES
  ('00000000-0000-4000-8000-000000000001', 'test-client', 'create_transaction', 'account', '10000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000001', 'test-client', 'update_transaction', 'account', '10000000-0000-4000-8000-000000000001');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","client_id":"test-client"}', true);
DO $$
DECLARE payload jsonb := '{"account_id":"10000000-0000-4000-8000-000000000001","date":"2026-12-24","amount":123,"kind":"income","description":"Test"}';
  preview jsonb; result jsonb; replay jsonb;
  update_payload jsonb; update_preview jsonb; update_result jsonb;
BEGIN
  IF (SELECT count(*) FROM budget_accounts) <> 2 THEN RAISE EXCEPTION 'owner isolation failed'; END IF;
  IF (SELECT count(*) FROM budget_mcp_write_grants) <> 0 THEN RAISE EXCEPTION 'OAuth client can inspect write grants'; END IF;
  BEGIN
    INSERT INTO budget_accounts (name) VALUES ('Forbidden direct OAuth write');
    RAISE EXCEPTION 'OAuth insert unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  UPDATE budget_accounts SET name = 'Forbidden' WHERE true;
  IF FOUND THEN RAISE EXCEPTION 'OAuth update unexpectedly succeeded'; END IF;
  DELETE FROM budget_accounts WHERE true;
  IF FOUND THEN RAISE EXCEPTION 'OAuth delete unexpectedly succeeded'; END IF;
  preview := public.preview_budget_mcp_create_transaction(payload);
  IF preview->>'ok' <> 'true' OR (SELECT count(*) FROM budget_transactions) <> 0 THEN
    RAISE EXCEPTION 'preview failed or wrote a transaction: %', preview;
  END IF;
  result := public.execute_budget_mcp_create_transaction((preview->>'confirmation_token')::uuid, 'test-key-001', payload);
  replay := public.execute_budget_mcp_create_transaction((preview->>'confirmation_token')::uuid, 'test-key-001', payload);
  IF result->>'ok' <> 'true' OR replay->>'idempotent_replay' <> 'true'
     OR (SELECT count(*) FROM budget_transactions) <> 1 THEN
    RAISE EXCEPTION 'write or idempotent replay failed: %, %', result, replay;
  END IF;
  IF public.execute_budget_mcp_create_transaction((preview->>'confirmation_token')::uuid, 'test-key-001', payload || '{"amount":124}')->'error'->>'code' <> 'conflict' THEN
    RAISE EXCEPTION 'idempotency conflict not enforced';
  END IF;
  IF public.preview_budget_mcp_create_transaction(payload || '{"account_id":"10000000-0000-4000-8000-000000000002"}')->'error'->>'code' <> 'conflict' THEN
    RAISE EXCEPTION 'cross-owner write not rejected';
  END IF;
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","client_id":"read-only-client"}', true);
  IF (SELECT count(*) FROM budget_accounts) <> 2 THEN
    RAISE EXCEPTION 'read-only client lost account access';
  END IF;
  preview := public.preview_budget_mcp_create_transaction(payload);
  IF preview->'error'->>'code' <> 'authentication'
     OR preview->'error'->>'message' <> 'This OAuth client is not authorized for the resource.'
     OR (SELECT count(*) FROM budget_transactions) <> 1 THEN
    RAISE EXCEPTION 'client without a transaction-write grant was not denied: %', preview;
  END IF;
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","client_id":"test-client"}', true);
  preview := public.preview_budget_mcp_create_transaction(payload || '{"account_id":"10000000-0000-4000-8000-000000000003"}');
  IF preview->'error'->>'code' <> 'authentication'
     OR preview->'error'->>'message' <> 'This OAuth client is not authorized for the resource.'
     OR (SELECT count(*) FROM budget_transactions) <> 1 THEN
    RAISE EXCEPTION 'client without a grant for the selected account was not denied: %', preview;
  END IF;
  update_payload := jsonb_build_object(
    'transaction_id', result->'result'->>'transaction_id',
    'account_id', '10000000-0000-4000-8000-000000000001',
    'currency', 'PHP',
    'date', '2026-12-25',
    'amount', 456,
    'kind', 'income',
    'description', 'Updated test',
    'payee', 'Example income source'
  );
  update_preview := public.preview_budget_mcp_update_transaction(update_payload);
  IF update_preview->>'ok' <> 'true' THEN
    RAISE EXCEPTION 'update preview failed: %', update_preview;
  END IF;
  update_result := public.execute_budget_mcp_update_transaction((update_preview->>'confirmation_token')::uuid, 'update-key-001', update_payload);
  replay := public.execute_budget_mcp_update_transaction((update_preview->>'confirmation_token')::uuid, 'update-key-001', update_payload);
  IF update_result->>'ok' <> 'true' OR replay->>'idempotent_replay' <> 'true' THEN
    RAISE EXCEPTION 'update or idempotent replay failed: %, %', update_result, replay;
  END IF;
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001"}', true);
  UPDATE budget_mcp_write_grants SET revoked_at = now()
  WHERE user_id = auth.uid() AND client_id = 'test-client' AND operation = 'create_transaction';
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","client_id":"test-client"}', true);
  preview := public.preview_budget_mcp_create_transaction(payload);
  IF preview->'error'->>'code' <> 'authentication' THEN
    RAISE EXCEPTION 'revoked transaction-write grant was not denied: %', preview;
  END IF;
END $$;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000003","client_id":"test-client"}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM budget_accounts) <> 0 OR public.is_budget_owner() THEN
    RAISE EXCEPTION 'non-owner has budget access';
  END IF;
END $$;
ROLLBACK;
