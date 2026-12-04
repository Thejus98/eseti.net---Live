-- Regisztrációkor nem lehet saját (eseti.net) ingatlanosnak jelölni magát; ezt csak az admin állíthatja be.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text := coalesce(new.raw_user_meta_data->>'role', 'buyer'); s text := new.raw_user_meta_data->>'sub';
begin
  if r not in ('buyer', 'agent', 'owner') then r := 'buyer'; end if;
  if s not in ('maganszemely', 'befekteto', 'ingatlanos') then s := null; end if;
  insert into public.profiles (id, role, sub, name, first_name)
    values (new.id, r, s, coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)), new.raw_user_meta_data->>'first_name');
  insert into public.private_contacts (user_id, phone, email) values (new.id, new.raw_user_meta_data->>'phone', new.email);
  return new;
end $$;
revoke execute on function public.handle_new_user from anon, authenticated, public;
