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
\ir ../../drizzle/0021_many_the_hunter.sql
\ir ../../drizzle/0022_move_budget_category.sql
\ir ../../drizzle/0023_credit_card_payment_categories.sql
\ir ../../drizzle/0024_validate_credit_card_payment_transfer.sql
\ir ../../drizzle/0025_mcp_update_transactions.sql
\ir ../../drizzle/0026_reset_budget_assignments.sql
\ir ../../drizzle/0027_mcp_write_grant_permissions.sql
\ir ../../drizzle/0028_budget_backup_restore.sql
\ir ../../drizzle/0029_budget_backup_restore_fixes.sql
\ir ../../drizzle/0030_validate_budget_backup_format.sql
\ir ../../drizzle/0031_remap_budget_backup_ids.sql

INSERT INTO auth.users VALUES
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002'),
  ('00000000-0000-4000-8000-000000000003'),
  ('00000000-0000-4000-8000-000000000004'),
  ('00000000-0000-4000-8000-000000000005');
INSERT INTO budget_owners VALUES
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002'),
  ('00000000-0000-4000-8000-000000000004'),
  ('00000000-0000-4000-8000-000000000005');
INSERT INTO public.budget_accounts (id, user_id, name, type)
VALUES ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000005', 'Source account', 'checking');
INSERT INTO public.budget_category_groups (id, user_id, name)
VALUES ('20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000005', 'Source group');
INSERT INTO public.budget_categories (id, user_id, name, group_id)
VALUES ('30000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000005', 'Source category', '20000000-0000-4000-8000-000000000001');
INSERT INTO public.budget_transactions (
  id, user_id, account_id, date, description, amount, kind, base_amount,
  exchange_rate_snapshot, exchange_rate_date, conversion_source
) VALUES (
  '40000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000005',
  '10000000-0000-4000-8000-000000000001', '2026-12-01', 'Source transaction', 1, 'income', 1,
  1, '2026-12-01T00:00:00Z', 'recorded'
);
INSERT INTO public.budget_category_groups (id, user_id, name, sort_order)
VALUES ('60000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000004', 'General', 0);
INSERT INTO public.budget_categories (id, user_id, name, group_id, sort_order)
VALUES
  ('60000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000004', 'Housing', '60000000-0000-4000-8000-000000000001', 0),
  ('60000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000004', 'Utilities', '60000000-0000-4000-8000-000000000001', 1),
  ('60000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000004', 'Groceries', '60000000-0000-4000-8000-000000000001', 2),
  ('60000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000004', 'Transportation', '60000000-0000-4000-8000-000000000001', 3),
  ('60000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000004', 'Health', '60000000-0000-4000-8000-000000000001', 4),
  ('60000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000004', 'Debt payments', '60000000-0000-4000-8000-000000000001', 5),
  ('60000000-0000-4000-8000-000000000008', '00000000-0000-4000-8000-000000000004', 'Savings', '60000000-0000-4000-8000-000000000001', 6),
  ('60000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000004', 'Entertainment', '60000000-0000-4000-8000-000000000001', 7),
  ('60000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000004', 'Other', '60000000-0000-4000-8000-000000000001', 8);
SET LOCAL ROLE authenticated;

SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001"}', true);
DO $$
DECLARE
  backup jsonb := $backup$
  {
    "format": "budget-tracker-backup",
    "schema_version": 1,
    "exported_at": "2026-12-29T00:00:00Z",
    "data": {
      "accounts": [
        {"id":"10000000-0000-4000-8000-000000000001","user_id":"00000000-0000-4000-8000-000000000003","name":"Checking","type":"checking","currency_code":"PHP","exchange_rate":"1","exchange_rate_updated_at":"2026-12-01T00:00:00Z","statement_balance":null,"statement_minimum_due":null,"statement_date":null,"statement_due_date":null,"credit_limit":null,"icon":"wallet","color":"emerald"},
        {"id":"10000000-0000-4000-8000-000000000002","name":"Card","type":"credit_card","currency_code":"PHP","exchange_rate":"1","exchange_rate_updated_at":"2026-12-01T00:00:00Z","statement_balance":null,"statement_minimum_due":null,"statement_date":null,"statement_due_date":null,"credit_limit":null,"icon":"wallet","color":"emerald"},
        {"id":"10000000-0000-4000-8000-000000000003","name":"Euro account","type":"savings","currency_code":"EUR","exchange_rate":"65","exchange_rate_updated_at":"2026-12-01T00:00:00Z","statement_balance":null,"statement_minimum_due":null,"statement_date":null,"statement_due_date":null,"credit_limit":null,"icon":"wallet","color":"emerald"}
      ],
      "category_groups": [
        {"id":"20000000-0000-4000-8000-000000000001","name":"General","sort_order":0,"system_key":null},
        {"id":"20000000-0000-4000-8000-000000000002","name":"Credit Card Payments","sort_order":1,"system_key":"credit_card_payments"}
      ],
      "categories": [
        {"id":"30000000-0000-4000-8000-000000000001","name":"Groceries","icon":"cart","color":"blue","group_id":"20000000-0000-4000-8000-000000000001","description":"","notes":"","target_amount":null,"target_period":null,"warning_threshold":75,"sort_order":0,"credit_card_account_id":null},
        {"id":"30000000-0000-4000-8000-000000000002","name":"Card payment","icon":"tag","color":"blue","group_id":"20000000-0000-4000-8000-000000000002","description":"","notes":"","target_amount":null,"target_period":null,"warning_threshold":75,"sort_order":0,"credit_card_account_id":"10000000-0000-4000-8000-000000000002"}
      ],
      "transactions": [
        {"id":"40000000-0000-4000-8000-000000000001","account_id":"10000000-0000-4000-8000-000000000001","destination_account_id":null,"category_id":null,"date":"2026-12-01","description":"Opening balance","payee":null,"amount":500000,"kind":"adjustment","adjustment_direction":"increase","budget_effect":"none","base_amount":500000,"exchange_rate_snapshot":"1","exchange_rate_date":"2026-12-01T00:00:00Z","conversion_source":"recorded","destination_amount":null,"destination_base_amount":null,"destination_exchange_rate_snapshot":null,"destination_exchange_rate_date":null,"recurring_series_id":null,"recurring_scheduled_date":null,"protected_reason":"opening_balance","credit_card_reserve_eligible":false},
        {"id":"40000000-0000-4000-8000-000000000002","account_id":"10000000-0000-4000-8000-000000000002","destination_account_id":null,"category_id":"30000000-0000-4000-8000-000000000001","date":"2026-12-10","description":"Groceries","payee":"Market","amount":80000,"kind":"expense","adjustment_direction":null,"budget_effect":"none","base_amount":80000,"exchange_rate_snapshot":"1","exchange_rate_date":"2026-12-10T00:00:00Z","conversion_source":"recorded","destination_amount":null,"destination_base_amount":null,"destination_exchange_rate_snapshot":null,"destination_exchange_rate_date":null,"recurring_series_id":null,"recurring_scheduled_date":null,"protected_reason":null,"credit_card_reserve_eligible":true},
        {"id":"40000000-0000-4000-8000-000000000003","account_id":"10000000-0000-4000-8000-000000000001","destination_account_id":"10000000-0000-4000-8000-000000000002","category_id":null,"date":"2026-12-20","description":"Card payment","payee":null,"amount":50000,"kind":"transfer","adjustment_direction":null,"budget_effect":"credit_card_payment","base_amount":50000,"exchange_rate_snapshot":"1","exchange_rate_date":"2026-12-20T00:00:00Z","conversion_source":"recorded","destination_amount":50000,"destination_base_amount":50000,"destination_exchange_rate_snapshot":"1","destination_exchange_rate_date":"2026-12-20T00:00:00Z","recurring_series_id":null,"recurring_scheduled_date":null,"protected_reason":null,"credit_card_reserve_eligible":false},
        {"id":"40000000-0000-4000-8000-000000000004","account_id":"10000000-0000-4000-8000-000000000001","destination_account_id":"10000000-0000-4000-8000-000000000003","category_id":null,"date":"2026-12-21","description":"Foreign transfer","payee":null,"amount":65000,"kind":"transfer","adjustment_direction":null,"budget_effect":"none","base_amount":65000,"exchange_rate_snapshot":"1","exchange_rate_date":"2026-12-21T00:00:00Z","conversion_source":"recorded","destination_amount":1000,"destination_base_amount":65000,"destination_exchange_rate_snapshot":"65","destination_exchange_rate_date":"2026-12-21T00:00:00Z","recurring_series_id":null,"recurring_scheduled_date":null,"protected_reason":null,"credit_card_reserve_eligible":false}
      ],
      "assignments": [
        {"category_id":"30000000-0000-4000-8000-000000000001","month":"2026-12-01","amount":120000},
        {"category_id":"30000000-0000-4000-8000-000000000002","month":"2026-12-01","amount":30000}
      ],
      "preferences": [{"default_currency":"PHP","locale":"en-PH","first_day_of_week":1}],
      "recurring_series": [],
      "recurring_occurrences": [],
      "loan_schedules": [],
      "savings_goals": []
    }
  }
  $backup$::jsonb;
  result jsonb;
  checking_id uuid;
  card_id uuid;
  euro_id uuid;
  replay_rejected boolean := false;
BEGIN
  result := public.restore_budget_backup(backup);
  IF result->>'accounts' <> '3' OR result->>'transactions' <> '4' THEN
    RAISE EXCEPTION 'unexpected restore summary: %', result;
  END IF;
  SELECT id INTO checking_id FROM public.budget_accounts WHERE name = 'Checking' AND user_id = auth.uid();
  SELECT id INTO card_id FROM public.budget_accounts WHERE name = 'Card' AND user_id = auth.uid();
  SELECT id INTO euro_id FROM public.budget_accounts WHERE name = 'Euro account' AND user_id = auth.uid();
  IF checking_id IS NULL OR card_id IS NULL OR euro_id IS NULL
    OR checking_id = '10000000-0000-4000-8000-000000000001'
    OR (SELECT user_id FROM public.budget_accounts WHERE id = checking_id) <> auth.uid() THEN
    RAISE EXCEPTION 'backup IDs were not remapped to the current owner';
  END IF;
  IF (SELECT sum(CASE WHEN kind = 'adjustment' THEN amount
    WHEN kind = 'income' THEN amount WHEN kind = 'transfer' THEN -amount ELSE -amount END)
    FROM public.budget_transactions WHERE account_id = checking_id) <> 385000 THEN
    RAISE EXCEPTION 'checking balance was not restored';
  END IF;
  IF (SELECT sum(CASE WHEN account_id = card_id THEN
      CASE WHEN kind = 'income' THEN amount ELSE -amount END
      WHEN destination_account_id = card_id THEN destination_amount ELSE 0 END)
      FROM public.budget_transactions) <> -30000 THEN RAISE EXCEPTION 'card balance was not restored'; END IF;
  IF (SELECT destination_amount FROM public.budget_transactions WHERE description = 'Foreign transfer' AND user_id = auth.uid()) <> 1000
    OR (SELECT destination_exchange_rate_snapshot FROM public.budget_transactions WHERE description = 'Foreign transfer' AND user_id = auth.uid()) <> 65
    OR (SELECT destination_account_id FROM public.budget_transactions WHERE description = 'Foreign transfer' AND user_id = auth.uid()) <> euro_id THEN
    RAISE EXCEPTION 'historical foreign transfer snapshot was not preserved';
  END IF;
  IF (SELECT count(*) FROM public.budget_categories WHERE user_id = auth.uid() AND credit_card_account_id = card_id) <> 1
    OR (SELECT sum(amount) FROM public.budget_assignments WHERE user_id = auth.uid() AND category_id =
      (SELECT id FROM public.budget_categories WHERE user_id = auth.uid() AND credit_card_account_id = card_id)) <> 30000
    OR (SELECT credit_card_reserve_eligible FROM public.budget_transactions WHERE description = 'Groceries' AND user_id = auth.uid()) IS NOT TRUE THEN
    RAISE EXCEPTION 'card payment category or reserve was not restored';
  END IF;
  BEGIN
    PERFORM public.restore_budget_backup(backup);
  EXCEPTION WHEN OTHERS THEN
    replay_rejected := SQLERRM LIKE 'Restore is only supported for an empty budget%';
  END;
  IF NOT replay_rejected OR (SELECT count(*) FROM public.budget_transactions) <> 4 THEN
    RAISE EXCEPTION 'repeat restore was not safely rejected';
  END IF;
END $$;

SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000002"}', true);
DO $$
DECLARE
  backup jsonb := $backup$
  {"format":"budget-tracker-backup","schema_version":1,"exported_at":"2026-12-29T00:00:00Z","data":{
    "accounts":[{"id":"50000000-0000-4000-8000-000000000001","name":"Atomic account","type":"checking","currency_code":"PHP","exchange_rate":"1","exchange_rate_updated_at":"2026-12-01T00:00:00Z","statement_balance":null,"statement_minimum_due":null,"statement_date":null,"statement_due_date":null,"credit_limit":null,"icon":"wallet","color":"emerald"}],
    "category_groups":[],"categories":[],"transactions":[{"id":"50000000-0000-4000-8000-000000000002","account_id":"50000000-0000-4000-8000-000000000001","destination_account_id":null,"category_id":null,"date":"2026-12-01","description":"Invalid","payee":null,"amount":-1,"kind":"income","adjustment_direction":null,"budget_effect":"none","base_amount":1,"exchange_rate_snapshot":"1","exchange_rate_date":"2026-12-01T00:00:00Z","conversion_source":"recorded","destination_amount":null,"destination_base_amount":null,"destination_exchange_rate_snapshot":null,"destination_exchange_rate_date":null,"recurring_series_id":null,"recurring_scheduled_date":null,"protected_reason":null,"credit_card_reserve_eligible":false}],
    "assignments":[],"preferences":[],"recurring_series":[],"recurring_occurrences":[],"loan_schedules":[],"savings_goals":[]}}
  $backup$::jsonb;
  failed boolean := false;
BEGIN
  BEGIN
    PERFORM public.restore_budget_backup(backup);
  EXCEPTION WHEN check_violation THEN
    failed := true;
  END;
  IF NOT failed OR EXISTS (SELECT 1 FROM public.budget_accounts WHERE user_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.budget_preferences WHERE user_id = auth.uid()) THEN
    RAISE EXCEPTION 'failed import left partial budget data';
  END IF;
END $$;

SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000004"}', true);
DO $$
BEGIN
  PERFORM public.restore_budget_backup($backup$
  {"format":"budget-tracker-backup","schema_version":1,"exported_at":"2026-12-29T00:00:00Z","data":{
    "accounts":[],"category_groups":[],"categories":[],"transactions":[],"assignments":[],
    "preferences":[],"recurring_series":[],"recurring_occurrences":[],"loan_schedules":[],"savings_goals":[]}}
  $backup$::jsonb);
  IF EXISTS (SELECT 1 FROM public.budget_categories WHERE user_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.budget_category_groups WHERE user_id = auth.uid()) THEN
    RAISE EXCEPTION 'untouched starter categories were not replaced';
  END IF;
END $$;

SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000003"}', true);
DO $$
BEGIN
  BEGIN
    PERFORM public.restore_budget_backup('{"format":"budget-tracker-backup","schema_version":1,"data":{}}'::jsonb);
    RAISE EXCEPTION 'unauthorized restore unexpectedly succeeded';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'unauthorized restore unexpectedly succeeded' THEN RAISE; END IF;
    IF SQLERRM <> 'Not authorized' THEN RAISE; END IF;
  END;
END $$;
ROLLBACK;
