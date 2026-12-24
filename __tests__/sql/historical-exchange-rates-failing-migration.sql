ALTER TABLE public.budget_transactions
DISABLE TRIGGER budget_protect_balance_entries;

UPDATE public.budget_transactions
SET base_amount = base_amount
WHERE id = '00000000-0000-0000-0000-000000000201';

SELECT 1 / 0;

ALTER TABLE public.budget_transactions
ENABLE TRIGGER budget_protect_balance_entries;
