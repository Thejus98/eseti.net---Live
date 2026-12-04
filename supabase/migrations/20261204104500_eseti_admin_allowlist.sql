-- Admin e-mail lista: az itt szereplő címmel létrehozott fiók automatikusan admin lesz.
-- Új admin: insert into public.admin_emails (email) values ('valaki@pelda.hu');  (kisbetűvel)
create table if not exists public.admin_emails (
  email text primary key check (email = lower(email)),
  added_at timestamptz not null default now()
);
alter table public.admin_emails enable row level security;
revoke all on public.admin_emails from anon, authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text := coalesce(new.raw_user_meta_data->>'role', 'buyer'); s text := new.raw_user_meta_data->>'sub';
begin
  if r not in ('buyer', 'agent', 'owner') then r := 'buyer'; end if;
  if s not in ('maganszemely', 'befekteto', 'ingatlanos') then s := null; end if;
  if exists (select 1 from public.admin_emails where email = lower(new.email)) then r := 'admin'; s := null; end if;
  insert into public.profiles (id, role, sub, name, first_name)
    values (new.id, r, s, coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)), new.raw_user_meta_data->>'first_name');
  insert into public.private_contacts (user_id, phone, email) values (new.id, new.raw_user_meta_data->>'phone', new.email);
  return new;
end $$;
revoke execute on function public.handle_new_user from anon, authenticated, public;

-- Ha egy már létező fiók címét adjuk a listához, az is azonnal admin lesz.
create or replace function public.promote_listed_admin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.profiles p set role = 'admin', sub = null
    from auth.users u where u.id = p.id and lower(u.email) = new.email;
  return new;
end $$;
revoke execute on function public.promote_listed_admin from anon, authenticated, public;
drop trigger if exists on_admin_email_added on public.admin_emails;
create trigger on_admin_email_added after insert on public.admin_emails
  for each row execute function public.promote_listed_admin();
