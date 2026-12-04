-- Hirdetések élesítése: hirdető adatai a hirdetésen, privát kapcsolattartó, admin jogok, fotó tároló, élő frissítés.
alter table public.listings add column if not exists owner_role text, add column if not exists owner_sub text, add column if not exists owner_name text;
alter table public.listing_private add column if not exists contact_name text, add column if not exists contact_phone text;

create or replace function public.listing_owner_fields() returns trigger
language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  select * into p from public.profiles where id = new.owner_id;
  new.owner_role := case when p.role = 'agent' then 'agent' else 'owner' end;
  new.owner_sub := case when p.role = 'agent' then p.sub when p.sub in ('maganszemely','befekteto') then p.sub else 'maganszemely' end;
  new.owner_name := p.name;
  if tg_op = 'UPDATE' then new.created_at := old.created_at; new.updated_at := now(); end if;
  return new;
end $$;
revoke execute on function public.listing_owner_fields from anon, authenticated, public;
drop trigger if exists listing_owner_fields on public.listings;
create trigger listing_owner_fields before insert or update of owner_id on public.listings
  for each row execute function public.listing_owner_fields();

drop policy if exists "admin hirdetes update" on public.listings;
create policy "admin hirdetes update" on public.listings for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin hirdetes delete" on public.listings;
create policy "admin hirdetes delete" on public.listings for delete to authenticated using (public.is_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('listing-photos', 'listing-photos', true, 10485760, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.owns_listing_folder(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.listings l where l.id::text = split_part(p_name, '/', 1) and (l.owner_id = auth.uid() or public.is_admin()));
$$;
revoke execute on function public.owns_listing_folder from anon, public;
grant execute on function public.owns_listing_folder to authenticated;

drop policy if exists "hirdetes fotok olvasas" on storage.objects;
create policy "hirdetes fotok olvasas" on storage.objects for select to authenticated using (bucket_id = 'listing-photos' and public.owns_listing_folder(name));
drop policy if exists "hirdetes fotok feltoltes" on storage.objects;
create policy "hirdetes fotok feltoltes" on storage.objects for insert to authenticated with check (bucket_id = 'listing-photos' and public.owns_listing_folder(name));
drop policy if exists "hirdetes fotok torles" on storage.objects;
create policy "hirdetes fotok torles" on storage.objects for delete to authenticated using (bucket_id = 'listing-photos' and public.owns_listing_folder(name));

drop policy if exists "fotok admin" on public.listing_photos;
create policy "fotok admin" on public.listing_photos for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$ begin
  alter publication supabase_realtime add table public.listings;
exception when duplicate_object then null; end $$;
