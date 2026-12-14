create table public.budget_accounts (
  id uuid primary key, owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (length(trim(name)) between 1 and 100),
  kind text not null check (kind in ('Checking','Savings','Cash','E-wallet')),
  opening bigint not null check (opening between 0 and 999999999999),
  opened date not null, unique(owner_id,id)
);
create table public.budget_categories (
  id uuid primary key, owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (length(trim(name)) between 1 and 100), unique(owner_id,id)
);
create table public.budget_transactions (
  id uuid primary key, owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null, account uuid not null, destination uuid, category uuid,
  amount bigint not null check (amount between 1 and 999999999999), day date not null,
  foreign key(owner_id,account) references public.budget_accounts(owner_id,id),
  foreign key(owner_id,destination) references public.budget_accounts(owner_id,id),
  foreign key(owner_id,category) references public.budget_categories(owner_id,id),
  check ((kind='income' and destination is null and category is null)
      or (kind='expense' and destination is null and category is not null)
      or (kind='transfer' and destination is not null and destination <> account and category is null))
);
create table public.budget_allocations (
  id uuid primary key, owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  month date not null check (extract(day from month)=1), source uuid, target uuid,
  amount bigint not null check (amount between 1 and 999999999999),
  check (source is distinct from target),
  foreign key(owner_id,source) references public.budget_categories(owner_id,id),
  foreign key(owner_id,target) references public.budget_categories(owner_id,id)
);
create index on public.budget_transactions(owner_id,day);
create index on public.budget_allocations(owner_id,month);

do $$
declare t text;
begin
  foreach t in array array['budget_accounts','budget_categories','budget_transactions','budget_allocations'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy own_budget on public.%I for select to authenticated using (owner_id=(select auth.uid()))', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

-- All reads also scope by uid so the allocation writer can use this same calculation.
create function public.budget_snapshot(p_month date) returns jsonb
language sql stable set search_path = public, pg_temp as $$
with bounds as (
  select date_trunc('month',p_month)::date as start_day,
         (date_trunc('month',p_month)+interval '1 month')::date as end_day
), transactions as (
  select t.* from budget_transactions t, bounds where owner_id=auth.uid() and day < end_day
), allocations as (
  select a.* from budget_allocations a, bounds where owner_id=auth.uid() and month < end_day
), changes as (
  select target as category, month, amount as assigned, 0::bigint as spent from allocations where target is not null
  union all select source, month, -amount, 0 from allocations where source is not null
  union all select category, date_trunc('month',day)::date, 0, amount from transactions where kind='expense'
  union all select id, start_day, 0, 0 from budget_categories, bounds where owner_id=auth.uid()
), monthly as (
  select category,month,sum(assigned) as assigned,sum(spent) as spent
  from changes group by category,month
), cumulative as (
  select *,sum(assigned-spent) over(partition by category order by month) as net from monthly
), balances as (
  -- A prior month ending below zero starts the next month at zero.
  select *, net - least(0,min(net) over(partition by category order by month rows between unbounded preceding and 1 preceding)) as available
  from cumulative
), categories as (
  select c.id,c.name,b.assigned,b.spent,b.available from budget_categories c
  join balances b on b.category=c.id join bounds on b.month=start_day where c.owner_id=auth.uid()
), postings as (
  select account as id, case when kind='income' then amount else -amount end as delta from transactions
  union all select destination, amount from transactions where kind='transfer'
), accounts as (
  select a.id,a.name,a.kind,a.opened,a.opening,a.opening+coalesce(sum(p.delta),0) as balance
  from budget_accounts a cross join bounds left join postings p on p.id=a.id
  where a.owner_id=auth.uid() and a.opened < end_day group by a.id
)
select jsonb_build_object(
  'ready', coalesce((select sum(balance) from accounts),0)-coalesce((select sum(available) from categories),0),
  'accounts', coalesce((select jsonb_agg(a order by name,id) from accounts a),'[]'),
  'categories',coalesce((select jsonb_agg(c order by name,id) from categories c),'[]'),
  'transactions',coalesce((select jsonb_agg(t order by day desc,id) from transactions t,bounds where day>=start_day),'[]')
)
$$;

create function public.budget_add_account(p_id uuid,p_name text,p_kind text,p_opening bigint,p_day date) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_day > (now() at time zone 'Asia/Manila')::date then raise exception 'Choose today or an earlier date'; end if;
  insert into budget_accounts(id,name,kind,opening,opened) values(p_id,trim(p_name),p_kind,p_opening,p_day);
end $$;

create function public.budget_add_category(p_id uuid,p_name text) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into budget_categories(id,name) values(p_id,trim(p_name))
$$;

create function public.budget_save_transaction(p_id uuid,p_kind text,p_account uuid,p_destination uuid,p_category uuid,p_amount bigint,p_day date) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
  if p_day > (now() at time zone 'Asia/Manila')::date or exists (
    select from budget_accounts where owner_id=auth.uid() and id in (p_account,p_destination) and opened>p_day
  ) then raise exception 'Choose a date between account opening and today'; end if;
  insert into budget_transactions(id,kind,account,destination,category,amount,day)
  values(p_id,p_kind,p_account,p_destination,p_category,p_amount,p_day)
  on conflict(id) do update set kind=excluded.kind,account=excluded.account,destination=excluded.destination,
    category=excluded.category,amount=excluded.amount,day=excluded.day
    where budget_transactions.owner_id=auth.uid();
  if not found then raise exception 'Transaction unavailable'; end if;
end $$;

create function public.budget_allocate(p_id uuid,p_month date,p_source uuid,p_target uuid,p_amount bigint) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  snapshot jsonb;
  funds numeric;
  later_month date;
  prior_limits jsonb := '{}';
  available numeric;
begin
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
  if exists(select from budget_allocations where id=p_id and owner_id=auth.uid() and
    (month,source,target,amount) is not distinct from (p_month,p_source,p_target,p_amount)) then return; end if;
  if p_month > (now() at time zone 'Asia/Manila')::date then raise exception 'Choose this month or an earlier month'; end if;
  snapshot := budget_snapshot(p_month);
  if p_source is null then funds := (snapshot->>'ready')::numeric;
  else select c.available into funds from jsonb_to_recordset(snapshot->'categories') as c(id uuid,available numeric) where id=p_source;
  end if;
  if funds is null or p_amount > funds then raise exception 'Amount exceeds available funds'; end if;
  -- Preserve later assignments when moving money in a historical month.
  for later_month in select distinct month from budget_allocations where owner_id=auth.uid() and month>p_month loop
    snapshot := budget_snapshot(later_month);
    select c.available into available from jsonb_to_recordset(snapshot->'categories') as c(id uuid,available numeric) where id=p_source;
    prior_limits := prior_limits || jsonb_build_object(later_month::text,
      jsonb_build_array(least(0,(snapshot->>'ready')::numeric),least(0,available)));
  end loop;
  insert into budget_allocations(id,month,source,target,amount) values(p_id,p_month,p_source,p_target,p_amount);
  for later_month in select key::date from jsonb_object_keys(prior_limits) as dates(key) loop
    snapshot := budget_snapshot(later_month);
    select c.available into available from jsonb_to_recordset(snapshot->'categories') as c(id uuid,available numeric) where id=p_source;
    if (snapshot->>'ready')::numeric < (prior_limits->later_month::text->>0)::numeric or
       available < (prior_limits->later_month::text->>1)::numeric then
      raise exception 'Funds are already assigned in a later month';
    end if;
  end loop;
end $$;

do $$
declare fn regprocedure;
begin
  foreach fn in array array[
    'public.budget_snapshot(date)'::regprocedure,'public.budget_add_category(uuid,text)'::regprocedure,
    'public.budget_add_account(uuid,text,text,bigint,date)'::regprocedure,
    'public.budget_save_transaction(uuid,text,uuid,uuid,uuid,bigint,date)'::regprocedure,
    'public.budget_allocate(uuid,date,uuid,uuid,bigint)'::regprocedure
  ] loop
    execute format('revoke all on function %s from public,anon',fn);
    execute format('grant execute on function %s to authenticated',fn);
  end loop;
end $$;
