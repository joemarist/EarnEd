create table if not exists public.workplace_penalty_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workplace_id uuid not null references public.workplaces(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 100),
  calculation_type text not null check (calculation_type in ('fixed', 'per_class', 'percentage')),
  amount numeric(12,2) not null check (amount > 0 and (calculation_type <> 'percentage' or amount <= 100)),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists workplace_penalty_rules_owner_workplace_idx
  on public.workplace_penalty_rules(user_id, workplace_id, is_active);

create table if not exists public.workplace_penalties (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workplace_id uuid not null references public.workplaces(id) on delete cascade,
  rule_id uuid references public.workplace_penalty_rules(id) on delete set null,
  daily_log_id uuid references public.daily_logs(id) on delete set null,
  rule_name text not null check (char_length(trim(rule_name)) between 1 and 100),
  calculation_type text not null check (calculation_type in ('fixed', 'per_class', 'percentage', 'custom')),
  rule_amount numeric(12,2) not null default 0 check (rule_amount >= 0),
  classes_affected integer not null default 0 check (classes_affected >= 0),
  penalty_date date not null,
  period_start date not null,
  period_end date not null,
  amount numeric(12,2) not null check (amount > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  reason text not null check (char_length(trim(reason)) between 1 and 200),
  status text not null default 'confirmed' check (status in ('confirmed', 'disputed', 'reversed')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workplace_penalties_valid_period check (period_end >= period_start),
  constraint workplace_penalties_date_in_period check (penalty_date between period_start and period_end)
);
create index if not exists workplace_penalties_owner_period_idx
  on public.workplace_penalties(user_id, workplace_id, period_start, period_end, status);
create index if not exists workplace_penalties_owner_date_idx
  on public.workplace_penalties(user_id, penalty_date desc);

alter table public.workplace_penalty_rules enable row level security;
alter table public.workplace_penalties enable row level security;

drop policy if exists "Users manage their own workplace penalty rules" on public.workplace_penalty_rules;
create policy "Users manage their own workplace penalty rules"
on public.workplace_penalty_rules for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage their own workplace penalties" on public.workplace_penalties;
create policy "Users manage their own workplace penalties"
on public.workplace_penalties for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.workplace_penalty_rules to authenticated;
grant select, insert, update, delete on public.workplace_penalties to authenticated;

create or replace function public.validate_workplace_penalty()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
declare
  workplace_currency text;
begin
  if auth.uid() is not null and auth.uid() <> new.user_id then
    raise exception 'You can only record penalties for your own account.';
  end if;

  select w.currency into workplace_currency
  from public.workplaces w
  where w.id = new.workplace_id and w.user_id = new.user_id;

  if not found then
    raise exception 'The selected workplace does not belong to this account.';
  end if;

  if new.currency <> workplace_currency then
    raise exception 'Penalty currency must match the selected workplace currency.';
  end if;

  if new.penalty_date < new.period_start or new.penalty_date > new.period_end then
    raise exception 'The penalty date must fall within its assigned pay period.';
  end if;

  if new.rule_id is not null and not exists (
    select 1 from public.workplace_penalty_rules r
    where r.id = new.rule_id
      and r.user_id = new.user_id
      and r.workplace_id = new.workplace_id
  ) then
    raise exception 'The selected penalty rule does not belong to this workplace.';
  end if;

  new.updated_at := now();
  return new;
end;
$function$;

drop trigger if exists validate_workplace_penalty on public.workplace_penalties;
create trigger validate_workplace_penalty
before insert or update on public.workplace_penalties
for each row execute function public.validate_workplace_penalty();

create or replace function public.validate_payment_amount()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
declare
  expected_amount numeric(12, 2);
  already_received numeric(12, 2);
begin
  if auth.uid() is not null and auth.uid() <> new.user_id then
    raise exception 'You can only record payments for your own account.';
  end if;

  if new.amount is null or new.amount <= 0 then
    raise exception 'Payment amount must be greater than zero.';
  end if;

  if new.period_start is null or new.period_end is null or new.period_end < new.period_start then
    raise exception 'Please provide a valid pay-period date range.';
  end if;

  if new.workplace_id is null then
    raise exception 'A payment must be linked to a workplace.';
  end if;

  if not exists (
    select 1 from public.workplaces w
    where w.id = new.workplace_id and w.user_id = new.user_id
  ) then
    raise exception 'The selected workplace does not belong to this account.';
  end if;

  perform pg_advisory_xact_lock(
    hashtext(new.user_id::text),
    hashtext(new.workplace_id::text)
  );

  if exists (
    select 1 from public.payments p
    where p.user_id = new.user_id
      and (
        p.workplace_id = new.workplace_id
        or (p.workplace_id is null and p.workplace_name = new.workplace_name)
      )
      and p.period_start <= new.period_end
      and p.period_end >= new.period_start
      and (p.period_start <> new.period_start or p.period_end <> new.period_end)
      and p.id is distinct from new.id
  ) then
    raise exception 'This date range overlaps an existing payment period. Please use the same start and end dates as the existing period.';
  end if;

  select greatest(
    coalesce(sum(dl.income), 0) - coalesce((
      select sum(wp.amount)
      from public.workplace_penalties wp
      where wp.user_id = new.user_id
        and wp.workplace_id = new.workplace_id
        and wp.period_start = new.period_start
        and wp.period_end = new.period_end
        and wp.status = 'confirmed'
    ), 0),
    0
  )
  into expected_amount
  from public.daily_logs dl
  where dl.user_id = new.user_id
    and (
      dl.workplace_id = new.workplace_id
      or (dl.workplace_id is null and dl.workplace = new.workplace_name)
    )
    and dl.log_date between new.period_start and new.period_end
    and coalesce(dl.classes, 0) > 0;

  if expected_amount <= 0 then
    raise exception 'No net Daily Logs income remains for this workplace and pay period after confirmed penalties.';
  end if;

  select coalesce(sum(p.amount), 0)
    into already_received
  from public.payments p
  where p.user_id = new.user_id
    and (
      p.workplace_id = new.workplace_id
      or (p.workplace_id is null and p.workplace_name = new.workplace_name)
    )
    and p.period_start = new.period_start
    and p.period_end = new.period_end
    and p.id is distinct from new.id;

  if already_received >= expected_amount then
    raise exception 'This pay period is already fully paid after confirmed penalties. No additional payment can be recorded.';
  end if;

  if new.amount > expected_amount - already_received then
    raise exception 'Payment exceeds the remaining net balance for this pay period.';
  end if;

  return new;
end;
$function$;
