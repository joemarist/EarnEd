alter table public.workplaces
  add column if not exists penalty_max_per_period numeric(12,2);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'workplaces_penalty_max_per_period_positive'
      and conrelid = 'public.workplaces'::regclass
  ) then
    alter table public.workplaces
      add constraint workplaces_penalty_max_per_period_positive
      check (penalty_max_per_period is null or penalty_max_per_period > 0);
  end if;
end $$;

alter table public.workplace_penalties
  add column if not exists requested_amount numeric(12,2);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'workplace_penalties_requested_amount_valid'
      and conrelid = 'public.workplace_penalties'::regclass
  ) then
    alter table public.workplace_penalties
      add constraint workplace_penalties_requested_amount_valid
      check (requested_amount is null or requested_amount >= amount);
  end if;
end $$;

create or replace function public.validate_workplace_penalty()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
declare
  workplace_currency text;
  workplace_cap numeric(12,2);
  current_period_deductions numeric(12,2);
begin
  if auth.uid() is not null and auth.uid() <> new.user_id then
    raise exception 'You can only record penalties for your own account.';
  end if;

  perform pg_advisory_xact_lock(
    hashtext(new.user_id::text),
    hashtext(new.workplace_id::text)
  );

  select w.currency, w.penalty_max_per_period
    into workplace_currency, workplace_cap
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

  if new.daily_log_id is not null and not exists (
    select 1 from public.daily_logs dl
    where dl.id = new.daily_log_id
      and dl.user_id = new.user_id
      and dl.workplace_id = new.workplace_id
      and dl.log_date = new.penalty_date
  ) then
    raise exception 'The linked Daily Log must belong to this account, workplace, and penalty date.';
  end if;

  if new.requested_amount is not null and new.requested_amount < new.amount then
    raise exception 'The recorded penalty cannot exceed its requested amount.';
  end if;

  if workplace_cap is not null and new.status = 'confirmed' then
    select coalesce(sum(p.amount), 0)
      into current_period_deductions
    from public.workplace_penalties p
    where p.user_id = new.user_id
      and p.workplace_id = new.workplace_id
      and p.period_start = new.period_start
      and p.period_end = new.period_end
      and p.status = 'confirmed'
      and p.id is distinct from new.id;

    if current_period_deductions + new.amount > workplace_cap then
      raise exception 'This penalty exceeds the workplace maximum deduction for the pay period. The remaining allowed deduction is %.', greatest(workplace_cap - current_period_deductions, 0);
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$function$;
