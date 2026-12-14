-- Run against a disposable migrated database with Supabase auth roles.
begin;
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000001'), ('00000000-0000-4000-8000-000000000002');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$
declare
  a uuid := gen_random_uuid(); w uuid := gen_random_uuid(); c uuid := gen_random_uuid();
  purchase uuid := gen_random_uuid(); snapshot jsonb;
begin
  perform budget_add_account(a,'Checking','Checking',800000,'2025-01-01');
  perform budget_add_account(w,'Wallet','Cash',200000,'2025-01-01');
  perform budget_add_category(c,'Groceries');
  perform budget_allocate(gen_random_uuid(),'2025-01-01',null,c,300000);
  perform budget_save_transaction(purchase,'expense',w,null,c,50000,'2025-01-10');
  snapshot := budget_snapshot('2025-01-01');
  assert (snapshot->>'ready')::bigint = 700000;
  assert (snapshot->'categories'->0->>'available')::bigint = 250000;
  assert (select balance from jsonb_to_recordset(snapshot->'accounts') as x(id uuid,balance bigint) where id=w) = 150000;
  perform budget_save_transaction(gen_random_uuid(),'transfer',a,w,null,50000,'2025-01-11');
  snapshot := budget_snapshot('2025-01-01');
  assert (select balance from jsonb_to_recordset(snapshot->'accounts') as x(id uuid,balance bigint) where id=w) = 200000;
  assert (select balance from jsonb_to_recordset(snapshot->'accounts') as x(id uuid,balance bigint) where id=a) = 750000;
  assert (snapshot->>'ready')::bigint = 700000;
  perform budget_save_transaction(purchase,'expense',w,null,c,240000,'2025-01-10');
  assert (budget_snapshot('2025-02-01')->'categories'->0->>'available')::bigint = 60000;
  perform budget_save_transaction(purchase,'expense',w,null,c,320000,'2025-01-10');
  assert (budget_snapshot('2025-01-01')->'categories'->0->>'available')::bigint = -20000;
  assert (budget_snapshot('2025-02-01')->>'ready')::bigint = 680000;
  assert (budget_snapshot('2025-03-01')->>'ready')::bigint = 680000;
  perform budget_save_transaction(gen_random_uuid(),'income',a,null,null,10000,'2025-03-02');
  assert (budget_snapshot('2025-03-01')->>'ready')::bigint = 690000;
  perform budget_allocate(gen_random_uuid(),'2025-03-01',null,c,690000);
  begin
    perform budget_allocate(gen_random_uuid(),'2025-03-01',null,c,1);
    raise exception 'Unexpected over-allocation';
  exception when raise_exception then
    if sqlerrm <> 'Amount exceeds available funds' then raise; end if;
  end;
  begin
    perform budget_allocate(gen_random_uuid(),'2025-02-01',null,c,10000);
    raise exception 'Backdated allocation reused March funds';
  exception when raise_exception then
    if sqlerrm <> 'Funds are already assigned in a later month' then raise; end if;
  end;
  perform budget_allocate(gen_random_uuid(),'2025-03-01',c,null,10000);
  assert (budget_snapshot('2025-03-01')->>'ready')::bigint = 10000;
  perform set_config('budget.test_purchase',purchase::text,true);
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $$ begin
  assert (budget_snapshot('2025-01-01')->'accounts') = '[]'::jsonb;
  assert not exists(select from budget_transactions);
  begin
    perform budget_save_transaction(current_setting('budget.test_purchase')::uuid,'income',gen_random_uuid(),null,null,100,'2025-01-01');
    raise exception 'Unexpected write success';
  exception when raise_exception then
    if sqlerrm <> 'Transaction unavailable' then raise; end if;
  end;
end $$;
rollback;
