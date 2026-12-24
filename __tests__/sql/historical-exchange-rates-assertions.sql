DO $$
DECLARE
  protected_update_rejected boolean := false;
BEGIN
  IF (SELECT count(*) FROM public.budget_transactions) <> 6 THEN
    RAISE EXCEPTION 'The migration changed the number of transactions';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM (VALUES
      ('00000000-0000-0000-0000-000000000201'::uuid, 10000::bigint, 'opening_balance'::text),
      ('00000000-0000-0000-0000-000000000202'::uuid, 2500::bigint, 'reconciliation'::text),
      ('00000000-0000-0000-0000-000000000203'::uuid, 2500::bigint, NULL::text),
      ('00000000-0000-0000-0000-000000000204'::uuid, 10000::bigint, NULL::text),
      ('00000000-0000-0000-0000-000000000205'::uuid, 10000::bigint, NULL::text),
      ('00000000-0000-0000-0000-000000000206'::uuid, 1000::bigint, NULL::text)
    ) AS expected(id, amount, protected_reason)
    JOIN public.budget_transactions AS tx USING (id)
    WHERE tx.amount <> expected.amount OR tx.protected_reason IS DISTINCT FROM expected.protected_reason
  ) THEN
    RAISE EXCEPTION 'Original amounts or protection flags changed';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM (VALUES
      ('00000000-0000-0000-0000-000000000201'::uuid, '00000000-0000-0000-0000-000000000102'::uuid, 562500::bigint, 56.25::numeric),
      ('00000000-0000-0000-0000-000000000202'::uuid, '00000000-0000-0000-0000-000000000101'::uuid, 2500::bigint, 1::numeric),
      ('00000000-0000-0000-0000-000000000203'::uuid, '00000000-0000-0000-0000-000000000102'::uuid, 140625::bigint, 56.25::numeric),
      ('00000000-0000-0000-0000-000000000204'::uuid, '00000000-0000-0000-0000-000000000101'::uuid, 10000::bigint, 1::numeric),
      ('00000000-0000-0000-0000-000000000205'::uuid, '00000000-0000-0000-0000-000000000102'::uuid, 562500::bigint, 56.25::numeric),
      ('00000000-0000-0000-0000-000000000206'::uuid, '00000000-0000-0000-0000-000000000103'::uuid, 38000::bigint, 0.38::numeric)
    ) AS expected(id, account_id, base_amount, rate)
    JOIN public.budget_transactions AS tx USING (id)
    JOIN public.budget_accounts AS account
      ON account.user_id = tx.user_id AND account.id = expected.account_id
    WHERE tx.base_amount <> expected.base_amount
      OR tx.exchange_rate_snapshot <> expected.rate
      OR tx.exchange_rate_date <> account.exchange_rate_updated_at
      OR tx.conversion_source <> 'legacy_estimate'
  ) THEN
    RAISE EXCEPTION 'Historical base amount or exchange-rate snapshots are incorrect';
  END IF;

  IF (SELECT destination_amount FROM public.budget_transactions
      WHERE id = '00000000-0000-0000-0000-000000000205') <> 562500
    OR (SELECT destination_amount FROM public.budget_transactions
      WHERE id = '00000000-0000-0000-0000-000000000206') <> 676
    OR EXISTS (SELECT 1 FROM public.budget_transactions WHERE kind <> 'transfer' AND destination_amount IS NOT NULL)
  THEN
    RAISE EXCEPTION 'Historical transfer destination amounts are incorrect';
  END IF;

  IF (SELECT count(*) FROM public.budget_transaction_update_audit) <> 8 THEN
    RAISE EXCEPTION 'An unrelated update trigger did not run for both backfills';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.budget_transactions'::regclass
      AND tgname = 'budget_protect_balance_entries' AND tgenabled = 'O'
  ) THEN
    RAISE EXCEPTION 'The balance protection trigger was not restored';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.budget_transactions'::regclass
      AND tgname = 'budget_test_audit' AND tgenabled = 'O'
  ) THEN
    RAISE EXCEPTION 'The unrelated audit trigger was disabled';
  END IF;

  BEGIN
    INSERT INTO public.budget_transactions
      (id, user_id, account_id, kind, amount, protected_reason)
    VALUES
      ('00000000-0000-0000-0000-000000000299', '00000000-0000-0000-0000-000000000001',
       '00000000-0000-0000-0000-000000000101', 'income', 0, NULL);
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  IF EXISTS (
    SELECT 1 FROM public.budget_transactions
    WHERE id = '00000000-0000-0000-0000-000000000299'
  ) THEN
    RAISE EXCEPTION 'The pre-existing transaction amount constraint was disabled';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'budget_transactions'
      AND column_name IN ('base_amount', 'exchange_rate_snapshot', 'exchange_rate_date', 'conversion_source')
      AND is_nullable <> 'NO'
  ) THEN
    RAISE EXCEPTION 'A required conversion column is still nullable';
  END IF;

  BEGIN
    UPDATE public.budget_transactions
    SET amount = amount + 1
    WHERE id = '00000000-0000-0000-0000-000000000201';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'This balance entry is protected. Add a new transaction or reconcile the account instead.' THEN
      RAISE;
    END IF;
    protected_update_rejected := true;
  END;

  IF NOT protected_update_rejected THEN
    RAISE EXCEPTION 'The restored trigger did not reject a protected transaction update';
  END IF;
END;
$$;
