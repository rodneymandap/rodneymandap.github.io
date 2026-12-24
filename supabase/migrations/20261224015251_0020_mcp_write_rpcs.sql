-- Custom SQL migration file, put your code below! --
CREATE POLICY "oauth_read_only_insert" ON "budget_mcp_write_grants" AS RESTRICTIVE FOR INSERT TO "authenticated" WITH CHECK ((auth.jwt() ->> 'client_id') is null);--> statement-breakpoint
CREATE POLICY "oauth_read_only_update" ON "budget_mcp_write_grants" AS RESTRICTIVE FOR UPDATE TO "authenticated" USING ((auth.jwt() ->> 'client_id') is null) WITH CHECK ((auth.jwt() ->> 'client_id') is null);--> statement-breakpoint
CREATE POLICY "oauth_read_only_delete" ON "budget_mcp_write_grants" AS RESTRICTIVE FOR DELETE TO "authenticated" USING ((auth.jwt() ->> 'client_id') is null);--> statement-breakpoint
CREATE POLICY "oauth_read_only_insert" ON "budget_mcp_confirmation_tokens" AS RESTRICTIVE FOR INSERT TO "authenticated" WITH CHECK ((auth.jwt() ->> 'client_id') is null);--> statement-breakpoint
CREATE POLICY "oauth_read_only_update" ON "budget_mcp_confirmation_tokens" AS RESTRICTIVE FOR UPDATE TO "authenticated" USING ((auth.jwt() ->> 'client_id') is null) WITH CHECK ((auth.jwt() ->> 'client_id') is null);--> statement-breakpoint
CREATE POLICY "oauth_read_only_delete" ON "budget_mcp_confirmation_tokens" AS RESTRICTIVE FOR DELETE TO "authenticated" USING ((auth.jwt() ->> 'client_id') is null);--> statement-breakpoint
CREATE POLICY "oauth_read_only_insert" ON "budget_mcp_idempotency" AS RESTRICTIVE FOR INSERT TO "authenticated" WITH CHECK ((auth.jwt() ->> 'client_id') is null);--> statement-breakpoint
CREATE POLICY "oauth_read_only_update" ON "budget_mcp_idempotency" AS RESTRICTIVE FOR UPDATE TO "authenticated" USING ((auth.jwt() ->> 'client_id') is null) WITH CHECK ((auth.jwt() ->> 'client_id') is null);--> statement-breakpoint
CREATE POLICY "oauth_read_only_delete" ON "budget_mcp_idempotency" AS RESTRICTIVE FOR DELETE TO "authenticated" USING ((auth.jwt() ->> 'client_id') is null);--> statement-breakpoint
CREATE POLICY "oauth_read_only_insert" ON "budget_mcp_audit_log" AS RESTRICTIVE FOR INSERT TO "authenticated" WITH CHECK ((auth.jwt() ->> 'client_id') is null);--> statement-breakpoint
CREATE POLICY "oauth_read_only_update" ON "budget_mcp_audit_log" AS RESTRICTIVE FOR UPDATE TO "authenticated" USING ((auth.jwt() ->> 'client_id') is null) WITH CHECK ((auth.jwt() ->> 'client_id') is null);--> statement-breakpoint
CREATE POLICY "oauth_read_only_delete" ON "budget_mcp_audit_log" AS RESTRICTIVE FOR DELETE TO "authenticated" USING ((auth.jwt() ->> 'client_id') is null);--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.preview_budget_mcp_create_transaction(p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := auth.uid(); v_client text := auth.jwt() ->> 'client_id'; v_account uuid;
 v_category uuid; v_destination uuid; v_kind text; v_amount numeric; v_date text;
 v_description text; v_payee text; v_granted boolean; v_token uuid;
BEGIN
 IF v_user is null OR v_client is null OR btrim(v_client) = '' THEN
  RETURN jsonb_build_object('ok',false,'error',jsonb_build_object('code','authentication','message','Authentication is required.'));
 END IF;
 IF p_payload is null OR jsonb_typeof(p_payload) <> 'object' THEN
  RETURN jsonb_build_object('ok',false,'error',jsonb_build_object('code','validation','message','The transaction payload is invalid.'));
 END IF;
 BEGIN
  v_account := nullif(p_payload ->> 'account_id','')::uuid;
  v_category := nullif(p_payload ->> 'category_id','')::uuid;
  v_destination := nullif(p_payload ->> 'destination_account_id','')::uuid;
  v_amount := nullif(p_payload ->> 'amount','')::numeric;
 EXCEPTION WHEN others THEN
  RETURN jsonb_build_object('ok',false,'error',jsonb_build_object('code','validation','message','The transaction payload is invalid.'));
 END;
 v_kind := p_payload ->> 'kind'; v_date := p_payload ->> 'date';
 v_description := coalesce(p_payload ->> 'description',''); v_payee := nullif(p_payload ->> 'payee','');
 IF v_account is null OR v_kind not in ('income','expense','transfer','adjustment')
  OR v_amount is null OR v_amount not between 1 and 9007199254740991
  OR v_date is null OR v_date !~ '^\d{4}-\d{2}-\d{2}$'
  OR char_length(v_description) > 200
  OR (v_payee is not null and (char_length(v_payee) < 1 or char_length(v_payee) > 200))
 THEN RETURN jsonb_build_object('ok',false,'error',jsonb_build_object('code','validation','message','The transaction payload is invalid.'));
 END IF;
 IF v_kind = 'expense' AND v_category is null THEN
  RETURN jsonb_build_object('ok',false,'error',jsonb_build_object('code','validation','message','An expense requires a category.'));
 END IF;
 IF v_kind = 'transfer' AND (v_destination is null OR v_destination = v_account) THEN
  RETURN jsonb_build_object('ok',false,'error',jsonb_build_object('code','validation','message','A transfer requires a different destination account.'));
 END IF;
 IF v_kind in ('income','adjustment') AND (v_category is not null OR v_destination is not null) THEN
  RETURN jsonb_build_object('ok',false,'error',jsonb_build_object('code','validation','message','The transaction fields do not match the operation.'));
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public.budget_accounts WHERE user_id=v_user AND id=v_account) THEN
  RETURN jsonb_build_object('ok',false,'error',jsonb_build_object('code','conflict','message','The source account is unavailable.'));
 END IF;
 IF v_category is not null AND NOT EXISTS (SELECT 1 FROM public.budget_categories WHERE user_id=v_user AND id=v_category) THEN
  RETURN jsonb_build_object('ok',false,'error',jsonb_build_object('code','conflict','message','The category is unavailable.'));
 END IF;
 IF v_destination is not null AND NOT EXISTS (SELECT 1 FROM public.budget_accounts WHERE user_id=v_user AND id=v_destination) THEN
  RETURN jsonb_build_object('ok',false,'error',jsonb_build_object('code','conflict','message','The destination account is unavailable.'));
 END IF;
 SELECT exists(SELECT 1 FROM public.budget_mcp_write_grants g
  WHERE g.user_id=v_user AND g.client_id=v_client AND g.operation='create_transaction'
   AND (g.resource_type='budget' OR (g.resource_type='account' AND g.resource_id=v_account))
   AND g.revoked_at is null AND (g.expires_at is null OR g.expires_at > now())) INTO v_granted;
 IF not coalesce(v_granted,false) THEN
  INSERT INTO public.budget_mcp_audit_log(user_id,client_id,operation,resource_type,resource_id,result,error_code)
  VALUES(v_user,v_client,'create_transaction','account',v_account::text,'denied','authorization');
  RETURN jsonb_build_object('ok',false,'error',jsonb_build_object('code','authentication','message','This OAuth client is not authorized for the resource.'));
 END IF;
 INSERT INTO public.budget_mcp_confirmation_tokens(user_id,client_id,operation,resource_id,payload,expires_at)
 VALUES(v_user,v_client,'create_transaction',v_account,p_payload,now()+interval '5 minutes') RETURNING id INTO v_token;
 RETURN jsonb_build_object('ok',true,'confirmation_required',true,'confirmation_token',v_token,'expires_in_seconds',300,'preview',p_payload);
END $$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.execute_budget_mcp_create_transaction(p_confirmation_token uuid,p_idempotency_key text,p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := auth.uid(); v_client text := auth.jwt() ->> 'client_id';
 v_existing public.budget_mcp_idempotency%rowtype; v_token public.budget_mcp_confirmation_tokens%rowtype;
 v_account uuid; v_category uuid; v_destination uuid; v_kind text; v_effect text; v_direction text;
 v_tx public.budget_transactions%rowtype; v_result jsonb; v_granted boolean;
BEGIN
 IF v_user is null OR v_client is null OR btrim(v_client) = '' THEN
  RETURN jsonb_build_object('ok',false,'error',jsonb_build_object('code','authentication','message','Authentication is required.'));
 END IF;
 IF p_confirmation_token is null OR p_idempotency_key is null OR char_length(p_idempotency_key) < 8 OR char_length(p_idempotency_key) > 200 THEN
  RETURN jsonb_build_object('ok',false,'error',jsonb_build_object('code','validation','message','Confirmation and idempotency keys are required.'));
 END IF;
 SELECT * INTO v_existing FROM public.budget_mcp_idempotency
 WHERE user_id=v_user AND client_id=v_client AND operation='create_transaction' AND idempotency_key=p_idempotency_key;
 IF found THEN
  IF v_existing.request_payload <> p_payload THEN
   INSERT INTO public.budget_mcp_audit_log(user_id,client_id,operation,resource_type,result,error_code)
   VALUES(v_user,v_client,'create_transaction','account','conflict','idempotency');
   RETURN jsonb_build_object('ok',false,'error',jsonb_build_object('code','conflict','message','The idempotency key was used with a different payload.'));
  END IF;
  IF v_existing.status='completed' THEN
   RETURN v_existing.result || jsonb_build_object('idempotent_replay',true);
  END IF;
  RETURN jsonb_build_object('ok',false,'error',jsonb_build_object('code','retryable','message','The previous write is not confirmed; retry later.'));
 END IF;
 SELECT * INTO v_token FROM public.budget_mcp_confirmation_tokens
 WHERE id=p_confirmation_token AND user_id=v_user AND client_id=v_client AND operation='create_transaction'
  AND consumed_at is null AND expires_at > now();
 IF not found THEN
  INSERT INTO public.budget_mcp_audit_log(user_id,client_id,operation,resource_type,result,error_code)
  VALUES(v_user,v_client,'create_transaction','account','denied','confirmation');
  RETURN jsonb_build_object('ok',false,'error',jsonb_build_object('code','authentication','message','The confirmation is missing, expired, or revoked.'));
 END IF;
 IF v_token.payload <> p_payload THEN
  INSERT INTO public.budget_mcp_audit_log(user_id,client_id,operation,resource_type,result,error_code)
  VALUES(v_user,v_client,'create_transaction','account','conflict','confirmation');
  RETURN jsonb_build_object('ok',false,'error',jsonb_build_object('code','conflict','message','The confirmed payload does not match the execution payload.'));
 END IF;
 v_account := (p_payload ->> 'account_id')::uuid;
 v_category := nullif(p_payload ->> 'category_id','')::uuid;
 v_destination := nullif(p_payload ->> 'destination_account_id','')::uuid;
 v_kind := p_payload ->> 'kind'; v_effect := coalesce(p_payload ->> 'budget_effect','none');
 v_direction := nullif(p_payload ->> 'adjustment_direction','');
 SELECT exists(SELECT 1 FROM public.budget_mcp_write_grants g
  WHERE g.user_id=v_user AND g.client_id=v_client AND g.operation='create_transaction'
   AND (g.resource_type='budget' OR (g.resource_type='account' AND g.resource_id=v_account))
   AND g.revoked_at is null AND (g.expires_at is null OR g.expires_at > now())) INTO v_granted;
 IF not coalesce(v_granted,false) THEN
  INSERT INTO public.budget_mcp_audit_log(user_id,client_id,operation,resource_type,resource_id,result,error_code)
  VALUES(v_user,v_client,'create_transaction','account',v_account::text,'denied','revoked');
  RETURN jsonb_build_object('ok',false,'error',jsonb_build_object('code','authentication','message','The write grant is missing or revoked.'));
 END IF;
 INSERT INTO public.budget_mcp_idempotency(user_id,client_id,operation,idempotency_key,request_payload,status,result)
 VALUES(v_user,v_client,'create_transaction',p_idempotency_key,p_payload,'processing','{}')
 ON CONFLICT (user_id,client_id,operation,idempotency_key) DO NOTHING;
 IF not found THEN
  SELECT * INTO v_existing FROM public.budget_mcp_idempotency
  WHERE user_id=v_user AND client_id=v_client AND operation='create_transaction' AND idempotency_key=p_idempotency_key;
  IF v_existing.request_payload <> p_payload THEN
   RETURN jsonb_build_object('ok',false,'error',jsonb_build_object('code','conflict','message','The idempotency key was used with a different payload.'));
  END IF;
  IF v_existing.status='completed' THEN
   RETURN v_existing.result || jsonb_build_object('idempotent_replay',true);
  END IF;
  RETURN jsonb_build_object('ok',false,'error',jsonb_build_object('code','retryable','message','The previous write is not confirmed; retry later.'));
 END IF;
 BEGIN
  INSERT INTO public.budget_transactions(user_id,account_id,destination_account_id,category_id,date,description,payee,amount,kind,adjustment_direction,budget_effect,base_amount,exchange_rate_snapshot,exchange_rate_date)
  VALUES(v_user,v_account,v_destination,v_category,(p_payload ->> 'date')::date,coalesce(p_payload ->> 'description',''),nullif(p_payload ->> 'payee',''),(p_payload ->> 'amount')::bigint,v_kind,v_direction,v_effect,0,1,now())
  RETURNING * INTO v_tx;
 EXCEPTION WHEN others THEN
  UPDATE public.budget_mcp_idempotency SET status='failed',result=jsonb_build_object('ok',false,'error',jsonb_build_object('code','server','message','The write could not be completed.')),completed_at=now()
  WHERE user_id=v_user AND client_id=v_client AND operation='create_transaction' AND idempotency_key=p_idempotency_key;
  INSERT INTO public.budget_mcp_audit_log(user_id,client_id,operation,resource_type,resource_id,result,error_code)
  VALUES(v_user,v_client,'create_transaction','account',v_account::text,'failed','mutation');
  RETURN jsonb_build_object('ok',false,'error',jsonb_build_object('code','server','message','The write could not be completed.'));
 END;
 UPDATE public.budget_mcp_confirmation_tokens SET consumed_at=now() WHERE id=p_confirmation_token;
 v_result := jsonb_build_object('ok',true,'result',jsonb_build_object('transaction_id',v_tx.id,'account_id',v_tx.account_id,'kind',v_tx.kind,'amount',v_tx.amount,'date',v_tx.date,'destination_amount',v_tx.destination_amount),'idempotent_replay',false);
 UPDATE public.budget_mcp_idempotency SET status='completed',result=v_result,completed_at=now()
 WHERE user_id=v_user AND client_id=v_client AND operation='create_transaction' AND idempotency_key=p_idempotency_key;
 INSERT INTO public.budget_mcp_audit_log(user_id,client_id,operation,resource_type,resource_id,result,after)
 VALUES(v_user,v_client,'create_transaction','account',v_account::text,'success',jsonb_build_object('transaction_id',v_tx.id,'account_id',v_tx.account_id,'kind',v_tx.kind,'amount',v_tx.amount,'date',v_tx.date));
 RETURN v_result;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.preview_budget_mcp_create_transaction(jsonb) FROM PUBLIC, anon;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.preview_budget_mcp_create_transaction(jsonb) TO authenticated;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.execute_budget_mcp_create_transaction(uuid,text,jsonb) FROM PUBLIC, anon;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.execute_budget_mcp_create_transaction(uuid,text,jsonb) TO authenticated;