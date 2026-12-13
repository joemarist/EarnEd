create table if not exists public.ai_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  consented_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint ai_preferences_consent_required check (enabled = false or consented_at is not null)
);

alter table public.ai_preferences enable row level security;

create policy "Users can view their own AI preferences"
on public.ai_preferences for select to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can create their own AI preferences"
on public.ai_preferences for insert to authenticated
with check ((select auth.uid()) = user_id);

create policy "Users can update their own AI preferences"
on public.ai_preferences for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

grant select, insert, update on public.ai_preferences to authenticated;
