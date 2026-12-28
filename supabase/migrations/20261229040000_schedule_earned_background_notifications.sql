-- Requires the dedicated earned_notifications_api_key and earned_project_url
-- secrets to exist in Supabase Vault before this migration is applied.

create or replace function public.verify_earned_notification_cron_secret(candidate text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select coalesce(
    candidate is not null
    and candidate = (
      select ds.decrypted_secret
      from vault.decrypted_secrets ds
      where ds.name = 'earned_notifications_api_key'
      limit 1
    ),
    false
  );
$$;

revoke all on function public.verify_earned_notification_cron_secret(text) from public, anon, authenticated;
grant execute on function public.verify_earned_notification_cron_secret(text) to service_role;

do $$
declare
  existing_job bigint;
begin
  select jobid into existing_job
  from cron.job
  where jobname = 'earned-notifications-every-6-hours'
  limit 1;

  if existing_job is not null then
    perform cron.unschedule(existing_job);
  end if;

  perform cron.schedule(
    'earned-notifications-every-6-hours',
    '15 */6 * * *',
    $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'earned_project_url')
          || '/functions/v1/generate-notifications',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-earned-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'earned_notifications_api_key')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 120000
      );
    $job$
  );
end
$$;
