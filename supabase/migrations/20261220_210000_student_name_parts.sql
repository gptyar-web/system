-- Persist the official first and family names imported from the school roster.
alter table public.profiles
  add column if not exists first_name text,
  add column if not exists last_name text;
