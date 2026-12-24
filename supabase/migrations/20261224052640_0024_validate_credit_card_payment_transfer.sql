CREATE OR REPLACE FUNCTION public.validate_budget_transfer_effect()
RETURNS trigger
LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE source_type text; destination_type text;
BEGIN
  IF NEW.budget_effect = 'none' THEN RETURN NEW; END IF;
  SELECT type INTO source_type FROM public.budget_accounts WHERE user_id = NEW.user_id AND id = NEW.account_id;
  SELECT type INTO destination_type FROM public.budget_accounts WHERE user_id = NEW.user_id AND id = NEW.destination_account_id;
  IF NEW.budget_effect = 'loan_disbursement' AND source_type = 'loan'
     AND destination_type IN ('cash', 'checking', 'savings', 'e_wallet', 'other') THEN RETURN NEW; END IF;
  IF NEW.budget_effect = 'loan_repayment' AND destination_type = 'loan'
     AND source_type IN ('cash', 'checking', 'savings', 'e_wallet', 'other') THEN RETURN NEW; END IF;
  IF NEW.budget_effect = 'credit_card_payment'
     AND source_type IN ('cash', 'checking', 'savings', 'e_wallet')
     AND destination_type = 'credit_card' THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Choose a loan and a spending account for this transfer';
END;
$$;--> statement-breakpoint
