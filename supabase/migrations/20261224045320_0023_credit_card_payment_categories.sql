ALTER TABLE public.budget_category_groups ADD COLUMN system_key text;--> statement-breakpoint
CREATE UNIQUE INDEX budget_category_groups_user_id_system_key_key
  ON public.budget_category_groups (user_id, system_key) WHERE system_key IS NOT NULL;--> statement-breakpoint
ALTER TABLE public.budget_categories ADD COLUMN credit_card_account_id uuid;--> statement-breakpoint
ALTER TABLE public.budget_categories ADD CONSTRAINT budget_category_credit_card_account_fk
  FOREIGN KEY (user_id, credit_card_account_id)
  REFERENCES public.budget_accounts (user_id, id) ON DELETE RESTRICT;--> statement-breakpoint
CREATE UNIQUE INDEX budget_categories_user_id_credit_card_account_id_key
  ON public.budget_categories (user_id, credit_card_account_id) WHERE credit_card_account_id IS NOT NULL;--> statement-breakpoint
ALTER TABLE public.budget_transactions ADD COLUMN credit_card_reserve_eligible boolean NOT NULL DEFAULT false;--> statement-breakpoint
ALTER TABLE public.budget_transactions DROP CONSTRAINT budget_transactions_kind_details_check;--> statement-breakpoint
ALTER TABLE public.budget_transactions ADD CONSTRAINT budget_transactions_kind_details_check CHECK (
  (kind = 'expense' and category_id is not null and destination_account_id is null)
  or (kind = 'income' and category_id is null and destination_account_id is null)
  or (kind = 'transfer' and destination_account_id is not null and account_id <> destination_account_id
      and ((budget_effect = 'loan_repayment' and category_id is not null)
        or (budget_effect in ('none', 'loan_disbursement', 'credit_card_payment') and category_id is null)))
  or (kind = 'adjustment' and category_id is null and destination_account_id is null)
);--> statement-breakpoint
ALTER TABLE public.budget_transactions DROP CONSTRAINT budget_transactions_budget_effect_check;--> statement-breakpoint
ALTER TABLE public.budget_transactions ADD CONSTRAINT budget_transactions_budget_effect_check CHECK (
  (kind = 'transfer' and budget_effect in ('none', 'loan_disbursement', 'loan_repayment', 'credit_card_payment'))
  or (kind <> 'transfer' and budget_effect = 'none')
);--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.ensure_credit_card_payment_category(p_user_id uuid, p_account_id uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  account_row public.budget_accounts%ROWTYPE;
  payment_group_id uuid;
  category_id uuid;
  payment_group_name text;
BEGIN
  SELECT * INTO account_row FROM public.budget_accounts
  WHERE user_id = p_user_id AND id = p_account_id AND type = 'credit_card';
  IF NOT FOUND THEN RAISE EXCEPTION 'Credit card account not found'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 23));
  SELECT id INTO payment_group_id FROM public.budget_category_groups
  WHERE user_id = p_user_id AND system_key = 'credit_card_payments';
  IF payment_group_id IS NULL THEN
    payment_group_name := 'Credit Card Payments';
    IF EXISTS (SELECT 1 FROM public.budget_category_groups
      WHERE user_id = p_user_id AND name = payment_group_name) THEN
      payment_group_name := 'Credit Card Payments ' || p_user_id::text;
    END IF;
    INSERT INTO public.budget_category_groups (user_id, name, system_key, sort_order)
    VALUES (p_user_id, payment_group_name, 'credit_card_payments',
      COALESCE((SELECT max(sort_order) + 1 FROM public.budget_category_groups WHERE user_id = p_user_id), 0))
    RETURNING id INTO payment_group_id;
  END IF;
  INSERT INTO public.budget_categories (user_id, name, group_id, credit_card_account_id, sort_order)
  VALUES (
    p_user_id,
    left(account_row.name, 50) || ' payment ' || account_row.id::text,
    payment_group_id,
    account_row.id,
    COALESCE((SELECT max(category.sort_order) + 1 FROM public.budget_categories AS category
      WHERE category.user_id = p_user_id AND category.group_id = payment_group_id), 0)
  )
  ON CONFLICT (user_id, credit_card_account_id) WHERE credit_card_account_id IS NOT NULL
  DO UPDATE SET name = EXCLUDED.name, group_id = EXCLUDED.group_id
  RETURNING id INTO category_id;
  RETURN category_id;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.ensure_credit_card_payment_category(uuid, uuid) FROM public, authenticated;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.maintain_credit_card_payment_category()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.type = 'credit_card' AND NEW.type <> 'credit_card' THEN
    RAISE EXCEPTION 'Credit card accounts with payment history cannot be changed to another account type';
  END IF;
  IF NEW.type = 'credit_card' THEN
    PERFORM public.ensure_credit_card_payment_category(NEW.user_id, NEW.id);
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.maintain_credit_card_payment_category() FROM public, authenticated;--> statement-breakpoint
CREATE TRIGGER budget_account_credit_card_payment_category
  AFTER INSERT OR UPDATE OF name, type ON public.budget_accounts
  FOR EACH ROW EXECUTE FUNCTION public.maintain_credit_card_payment_category();--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.protect_credit_card_payment_groups()
RETURNS trigger
LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.system_key IS NOT NULL THEN
    RAISE EXCEPTION 'System category groups cannot be deleted';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.system_key IS NOT NULL
    AND (NEW.name IS DISTINCT FROM OLD.name OR NEW.system_key IS DISTINCT FROM OLD.system_key) THEN
    RAISE EXCEPTION 'System category groups cannot be renamed';
  END IF;
  IF TG_OP = 'INSERT' AND NEW.system_key IS NOT NULL
    AND auth.uid() IS NOT NULL AND pg_trigger_depth() <= 1 THEN
    RAISE EXCEPTION 'System category groups are managed automatically';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.system_key IS NULL AND NEW.system_key IS NOT NULL
    AND auth.uid() IS NOT NULL AND pg_trigger_depth() <= 1 THEN
    RAISE EXCEPTION 'System category groups are managed automatically';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER budget_category_group_system_protection
  BEFORE INSERT OR UPDATE OR DELETE ON public.budget_category_groups
  FOR EACH ROW EXECUTE FUNCTION public.protect_credit_card_payment_groups();--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.protect_credit_card_payment_categories()
RETURNS trigger
LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  system_group boolean;
  card_account boolean;
BEGIN
  IF TG_OP = 'DELETE' AND OLD.credit_card_account_id IS NOT NULL THEN
    RAISE EXCEPTION 'Credit card payment categories cannot be deleted';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.credit_card_account_id IS NOT NULL THEN
    IF NEW.credit_card_account_id IS DISTINCT FROM OLD.credit_card_account_id
      OR NEW.group_id IS DISTINCT FROM OLD.group_id THEN
      RAISE EXCEPTION 'Credit card payment categories cannot be unlinked or moved';
    END IF;
    IF pg_trigger_depth() <= 1 AND (
      NEW.name IS DISTINCT FROM OLD.name OR NEW.icon IS DISTINCT FROM OLD.icon
      OR NEW.color IS DISTINCT FROM OLD.color OR NEW.description IS DISTINCT FROM OLD.description
      OR NEW.notes IS DISTINCT FROM OLD.notes OR NEW.target_amount IS DISTINCT FROM OLD.target_amount
      OR NEW.target_period IS DISTINCT FROM OLD.target_period
      OR NEW.warning_threshold IS DISTINCT FROM OLD.warning_threshold
    ) THEN
      RAISE EXCEPTION 'Credit card payment categories are managed automatically';
    END IF;
    IF pg_trigger_depth() > 1 AND (
      NEW.icon IS DISTINCT FROM OLD.icon OR NEW.color IS DISTINCT FROM OLD.color
      OR NEW.description IS DISTINCT FROM OLD.description OR NEW.notes IS DISTINCT FROM OLD.notes
      OR NEW.target_amount IS DISTINCT FROM OLD.target_amount OR NEW.target_period IS DISTINCT FROM OLD.target_period
      OR NEW.warning_threshold IS DISTINCT FROM OLD.warning_threshold OR NEW.sort_order IS DISTINCT FROM OLD.sort_order
    ) THEN
      RAISE EXCEPTION 'Credit card payment categories are managed automatically';
    END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    SELECT system_key = 'credit_card_payments' INTO system_group
    FROM public.budget_category_groups WHERE user_id = NEW.user_id AND id = NEW.group_id;
    IF COALESCE(system_group, false) <> (NEW.credit_card_account_id IS NOT NULL) THEN
      RAISE EXCEPTION 'The Credit Card Payments group is system-managed';
    END IF;
    IF NEW.credit_card_account_id IS NOT NULL THEN
      SELECT type = 'credit_card' INTO card_account FROM public.budget_accounts
      WHERE user_id = NEW.user_id AND id = NEW.credit_card_account_id;
      IF NOT COALESCE(card_account, false) THEN RAISE EXCEPTION 'Link a payment category to a credit card account'; END IF;
      IF TG_OP = 'INSERT' AND auth.uid() IS NOT NULL AND pg_trigger_depth() <= 1 THEN
        RAISE EXCEPTION 'Credit card payment categories are created with their accounts';
      END IF;
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER budget_category_credit_card_payment_protection
  BEFORE INSERT OR UPDATE OR DELETE ON public.budget_categories
  FOR EACH ROW EXECUTE FUNCTION public.protect_credit_card_payment_categories();--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.enforce_credit_card_transaction_semantics()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  source_type text;
  destination_type text;
  old_source_type text;
  linked_category boolean;
BEGIN
  SELECT type INTO source_type FROM public.budget_accounts
  WHERE user_id = NEW.user_id AND id = NEW.account_id;
  IF TG_OP = 'UPDATE' THEN
    SELECT type INTO old_source_type FROM public.budget_accounts
    WHERE user_id = OLD.user_id AND id = OLD.account_id;
  END IF;
  IF NEW.category_id IS NOT NULL THEN
    SELECT credit_card_account_id IS NOT NULL INTO linked_category
    FROM public.budget_categories WHERE user_id = NEW.user_id AND id = NEW.category_id;
    IF COALESCE(linked_category, false) THEN
      RAISE EXCEPTION 'Credit card payment categories are not spending categories';
    END IF;
  END IF;
  IF NEW.budget_effect = 'credit_card_payment' THEN
    SELECT type INTO destination_type FROM public.budget_accounts
    WHERE user_id = NEW.user_id AND id = NEW.destination_account_id;
    IF NEW.kind <> 'transfer' OR source_type NOT IN ('cash', 'checking', 'savings', 'e_wallet') OR destination_type <> 'credit_card' THEN
      RAISE EXCEPTION 'A card payment must transfer from a cash account to a credit card';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.credit_card_reserve_eligible := NEW.kind = 'expense' AND source_type = 'credit_card';
  ELSE
    NEW.credit_card_reserve_eligible := OLD.credit_card_reserve_eligible
      OR (NOT OLD.credit_card_reserve_eligible AND NEW.kind = 'expense'
        AND source_type = 'credit_card' AND old_source_type IS DISTINCT FROM 'credit_card');
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.enforce_credit_card_transaction_semantics() FROM public, authenticated;--> statement-breakpoint
CREATE TRIGGER budget_transaction_credit_card_semantics
  BEFORE INSERT OR UPDATE ON public.budget_transactions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_credit_card_transaction_semantics();--> statement-breakpoint
DO $$
DECLARE card record;
BEGIN
  FOR card IN SELECT user_id, id FROM public.budget_accounts WHERE type = 'credit_card' LOOP
    PERFORM public.ensure_credit_card_payment_category(card.user_id, card.id);
  END LOOP;
END;
$$;
