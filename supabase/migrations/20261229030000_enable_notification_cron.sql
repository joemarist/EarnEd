create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

create schema if not exists extensions;
create extension if not exists pg_net with schema extensions;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'earned_project_url') then
    perform vault.create_secret('https://mgfyllkayhkqunumjtus.supabase.co', 'earned_project_url');
  end if;
end
$$;
