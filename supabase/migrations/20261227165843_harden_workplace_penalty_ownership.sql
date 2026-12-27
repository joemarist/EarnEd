create or replace function public.validate_workplace_penalty_rule()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if auth.uid() is not null and auth.uid() <> new.user_id then
    raise exception 'You can only configure penalty rules for your own account.';
  end if;

  if not exists (
    select 1 from public.workplaces w
    where w.id = new.workplace_id and w.user_id = new.user_id
  ) then
    raise exception 'The selected workplace does not belong to this account.';
  end if;

  new.updated_at := now();
  return new;
end;
$function$;

drop trigger if exists validate_workplace_penalty_rule on public.workplace_penalty_rules;
create trigger validate_workplace_penalty_rule
before insert or update on public.workplace_penalty_rules
for each row execute function public.validate_workplace_penalty_rule();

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

  perform pg_advisory_xact_lock(
    hashtext(new.user_id::text),
    hashtext(new.workplace_id::text)
  );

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

  if new.daily_log_id is not null and not exists (
    select 1 from public.daily_logs dl
    where dl.id = new.daily_log_id
      and dl.user_id = new.user_id
      and dl.workplace_id = new.workplace_id
      and dl.log_date = new.penalty_date
  ) then
    raise exception 'The linked Daily Log must belong to this account, workplace, and penalty date.';
  end if;

  new.updated_at := now();
  return new;
end;
$function$;
