-- The notification Edge Function uses the service role for server-side processing.
-- Explicit table grants are required in addition to the service role's RLS bypass.

grant select on public.notification_preferences, public.workplaces, public.daily_logs, public.payments, public.goals, public.notifications to service_role;
grant insert, update on public.notifications to service_role;
