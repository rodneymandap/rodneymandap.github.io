DO $$
BEGIN
  CREATE ROLE authenticated NOLOGIN;
EXCEPTION WHEN duplicate_object THEN
  NULL;
END;
$$;
DO $$
BEGIN
  CREATE ROLE service_role NOLOGIN;
EXCEPTION WHEN duplicate_object THEN
  NULL;
END;
$$;

CREATE TABLE public.budget_accounts (
  id uuid NOT NULL,
  user_id uuid NOT NULL,
  currency_code text NOT NULL,
  exchange_rate numeric(20, 10) NOT NULL,
  PRIMARY KEY (user_id, id)
);

CREATE TABLE public.budget_preferences (
  user_id uuid PRIMARY KEY,
  default_currency text NOT NULL
);

CREATE TABLE public.budget_transactions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  account_id uuid NOT NULL,
  destination_account_id uuid,
  kind text NOT NULL,
  amount bigint NOT NULL CHECK (amount > 0),
  protected_reason text CHECK (protected_reason IS NULL OR protected_reason IN ('opening_balance', 'reconciliation'))
);

CREATE FUNCTION public.prevent_budget_protected_transaction_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.protected_reason IS NOT NULL THEN
    RAISE EXCEPTION 'This balance entry is protected. Add a new transaction or reconcile the account instead.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER budget_protect_balance_entries
BEFORE UPDATE ON public.budget_transactions
FOR EACH ROW
EXECUTE FUNCTION public.prevent_budget_protected_transaction_update();

CREATE TABLE public.budget_transaction_update_audit (transaction_id uuid NOT NULL);

CREATE FUNCTION public.record_budget_transaction_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.budget_transaction_update_audit VALUES (NEW.id);
  RETURN NEW;
END;
$$;

CREATE TRIGGER budget_test_audit
AFTER UPDATE ON public.budget_transactions
FOR EACH ROW
EXECUTE FUNCTION public.record_budget_transaction_update();

INSERT INTO public.budget_accounts (id, user_id, currency_code, exchange_rate) VALUES
  ('00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000001', 'PHP', 1),
  ('00000000-0000-0000-0000-000000000102', '00000000-0000-0000-0000-000000000001', 'USD', 56.25),
  ('00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-000000000001', 'JPY', 0.38);

INSERT INTO public.budget_preferences (user_id, default_currency)
VALUES ('00000000-0000-0000-0000-000000000001', 'PHP');

INSERT INTO public.budget_transactions (id, user_id, account_id, destination_account_id, kind, amount, protected_reason) VALUES
  ('00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000102', NULL, 'adjustment', 10000, 'opening_balance'),
  ('00000000-0000-0000-0000-000000000202', '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000101', NULL, 'adjustment', 2500, 'reconciliation'),
  ('00000000-0000-0000-0000-000000000203', '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000102', NULL, 'expense', 2500, NULL),
  ('00000000-0000-0000-0000-000000000204', '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000101', NULL, 'income', 10000, NULL),
  ('00000000-0000-0000-0000-000000000205', '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000102', '00000000-0000-0000-0000-000000000101', 'transfer', 10000, NULL),
  ('00000000-0000-0000-0000-000000000206', '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-000000000102', 'transfer', 1000, NULL);
