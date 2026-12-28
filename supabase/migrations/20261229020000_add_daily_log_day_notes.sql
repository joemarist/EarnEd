create table if not exists public.daily_log_day_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  note_date date not null,
  day_type text not null default 'custom'
    check (day_type in ('day_off', 'leave', 'holiday', 'personal', 'custom')),
  label text not null
    check (char_length(trim(label)) between 1 and 60),
  note text
    check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, note_date)
);

create index if not exists daily_log_day_notes_user_date_idx
  on public.daily_log_day_notes (user_id, note_date);

alter table public.daily_log_day_notes enable row level security;

drop policy if exists "Users can view their own day notes" on public.daily_log_day_notes;
create policy "Users can view their own day notes"
  on public.daily_log_day_notes for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert their own day notes" on public.daily_log_day_notes;
create policy "Users can insert their own day notes"
  on public.daily_log_day_notes for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own day notes" on public.daily_log_day_notes;
create policy "Users can update their own day notes"
  on public.daily_log_day_notes for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own day notes" on public.daily_log_day_notes;
create policy "Users can delete their own day notes"
  on public.daily_log_day_notes for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.daily_log_day_notes to authenticated;

create or replace function public.set_daily_log_day_note_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists set_daily_log_day_note_updated_at on public.daily_log_day_notes;
create trigger set_daily_log_day_note_updated_at
  before update on public.daily_log_day_notes
  for each row execute function public.set_daily_log_day_note_updated_at();
