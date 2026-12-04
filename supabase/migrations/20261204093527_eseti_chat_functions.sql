-- eseti.net – chat műveletek. Beszélgetést, kérést, megosztást csak ezek a függvények írhatnak; a szabályokat itt tartjuk be.

create or replace function public.start_buyer_chat(p_listing uuid, p_text text)
returns uuid language plpgsql security definer set search_path = public as $$
declare me public.profiles; l public.listings; agent uuid; cid uuid;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or me.role <> 'buyer' then raise exception 'Csak vevő indíthat érdeklődést.'; end if;
  select * into l from public.listings where id = p_listing and status = 'aktiv';
  if l.id is null then raise exception 'A hirdetés nem elérhető.'; end if;
  if (select role from public.profiles where id = l.owner_id) = 'agent' then agent := l.owner_id;
  else
    select id into agent from public.profiles where role = 'agent' and sub = 'sajat' and not suspended order by created_at limit 1;
  end if;
  if agent is null then raise exception 'Jelenleg nincs elérhető ingatlanos ehhez a hirdetéshez.'; end if;
  select c.id into cid from public.conversations c join public.conversation_participants p on p.conversation_id = c.id
    where c.listing_id = p_listing and c.kind = 'buyer-agent' and p.user_id = me.id limit 1;
  if cid is null then
    insert into public.conversations (listing_id, kind, status) values (p_listing, 'buyer-agent', 'open') returning id into cid;
    insert into public.conversation_participants values (cid, me.id, 'buyer'), (cid, agent, 'agent');
    insert into public.messages (conversation_id, type, body) values (cid, 'system', coalesce(me.first_name, me.name) || ' érdeklődik a hirdetés iránt. Elérhetőségei rejtve maradnak.');
    insert into public.chat_events (conversation_id, by_user, type) values (cid, me.id, 'start');
  end if;
  if coalesce(trim(p_text), '') <> '' then
    insert into public.messages (conversation_id, sender_id, type, body) values (cid, me.id, 'text', p_text);
    update public.conversations set updated_at = now() where id = cid;
  end if;
  return cid;
end $$;

create or replace function public.request_buyer(p_listing uuid, p_brief jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare me public.profiles; l public.listings; cid uuid; recent int;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or me.role <> 'agent' or me.subscription <> 'active' or me.suspended then raise exception 'Csak aktív előfizetésű ingatlanos küldhet kérést.'; end if;
  select * into l from public.listings where id = p_listing and status = 'aktiv';
  if l.id is null or l.owner_id = me.id then raise exception 'Erre a hirdetésre nem küldhet kérést.'; end if;
  select count(*) into recent from public.chat_events where by_user = me.id and type = 'request' and created_at > now() - interval '1 day';
  if recent >= 20 then raise exception 'Napi kéréskorlát elérve.'; end if;
  select c.id into cid from public.conversations c join public.conversation_participants p on p.conversation_id = c.id
    where c.listing_id = p_listing and c.kind = 'agent-owner' and p.user_id = me.id limit 1;
  if cid is not null then return cid; end if;
  insert into public.conversations (listing_id, kind, status, buyer_brief) values (p_listing, 'agent-owner', 'pending', p_brief) returning id into cid;
  insert into public.conversation_participants values (cid, me.id, 'agent'),
    (cid, l.owner_id, case when (select role from public.profiles where id = l.owner_id) = 'agent' then 'agent' else 'owner' end);
  insert into public.messages (conversation_id, sender_id, type, meta) values (cid, me.id, 'request', coalesce(p_brief, '{}'::jsonb) || '{"status":"pending"}'::jsonb);
  insert into public.chat_events (conversation_id, by_user, type) values (cid, me.id, 'request');
  return cid;
end $$;

create or replace function public.respond_request(p_conversation uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public as $$
declare c public.conversations; l public.listings;
begin
  select * into c from public.conversations where id = p_conversation;
  select * into l from public.listings where id = c.listing_id;
  if c.id is null or c.status <> 'pending' or l.owner_id <> auth.uid() then raise exception 'Nincs függő kérés, vagy nem a hirdetője.'; end if;
  update public.conversations set status = case when p_accept then 'open' else 'declined' end, updated_at = now() where id = c.id;
  update public.messages set meta = meta || jsonb_build_object('status', case when p_accept then 'accepted' else 'declined' end)
    where conversation_id = c.id and type = 'request';
  insert into public.messages (conversation_id, type, body) values (c.id, 'system', case when p_accept then 'A hirdető elfogadta a kérést.' else 'A hirdető elutasította a kérést.' end);
  insert into public.chat_events (conversation_id, by_user, type) values (c.id, auth.uid(), case when p_accept then 'accept' else 'decline' end);
end $$;

-- Szöveges üzenet. Az elérhetőség-szűrést (maszkolást) később egy Edge Function végzi küldés előtt.
create or replace function public.send_message(p_conversation uuid, p_text text, p_masked text[] default '{}')
returns uuid language plpgsql security definer set search_path = public as $$
declare mid uuid;
begin
  if not public.is_participant(p_conversation) then raise exception 'Nincs jogosultsága.'; end if;
  if (select status from public.conversations where id = p_conversation) <> 'open' then raise exception 'Ebben a beszélgetésben most nem lehet üzenni.'; end if;
  if coalesce(trim(p_text), '') = '' then raise exception 'Üres üzenet.'; end if;
  insert into public.messages (conversation_id, sender_id, type, body, meta)
    values (p_conversation, auth.uid(), 'text', p_text, jsonb_build_object('masked', coalesce(p_masked, '{}'))) returning id into mid;
  if coalesce(array_length(p_masked, 1), 0) > 0 then
    insert into public.chat_events (conversation_id, by_user, type, detail) values (p_conversation, auth.uid(), 'masked', array_to_string(p_masked, ', '));
  end if;
  update public.conversations set updated_at = now() where id = p_conversation;
  return mid;
end $$;

create or replace function public.share_phone(p_conversation uuid)
returns void language plpgsql security definer set search_path = public as $$
declare ph text;
begin
  if not public.is_participant(p_conversation) or (select status from public.conversations where id = p_conversation) <> 'open' then raise exception 'Most nem osztható meg telefonszám.'; end if;
  select phone into ph from public.private_contacts where user_id = auth.uid();
  if ph is null or ph = '' then raise exception 'A fiókjában nincs telefonszám.'; end if;
  insert into public.messages (conversation_id, sender_id, type, meta) values (p_conversation, auth.uid(), 'share-phone', jsonb_build_object('phone', ph));
  insert into public.chat_events (conversation_id, by_user, type) values (p_conversation, auth.uid(), 'share-phone');
  update public.conversations set updated_at = now() where id = p_conversation;
end $$;

create or replace function public.share_address(p_conversation uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c public.conversations; addr text;
begin
  select * into c from public.conversations where id = p_conversation;
  if c.id is null or c.status <> 'open' or (select owner_id from public.listings where id = c.listing_id) <> auth.uid() then raise exception 'A címet csak a hirdető oszthatja meg.'; end if;
  select concat_ws(' ', street, door) into addr from public.listing_private where listing_id = c.listing_id;
  if coalesce(addr, '') = '' then raise exception 'A hirdetésnél nincs megadva pontos cím.'; end if;
  insert into public.messages (conversation_id, sender_id, type, meta) values (c.id, auth.uid(), 'share-address', jsonb_build_object('address', addr));
  insert into public.chat_events (conversation_id, by_user, type) values (c.id, auth.uid(), 'share-address');
  update public.conversations set updated_at = now() where id = c.id;
end $$;

create or replace function public.propose_viewing(p_conversation uuid, p_at timestamptz, p_note text, p_replaces uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_participant(p_conversation) or (select status from public.conversations where id = p_conversation) <> 'open' then raise exception 'Most nem javasolható időpont.'; end if;
  if p_replaces is not null then
    update public.messages set meta = meta || '{"status":"countered"}'::jsonb where id = p_replaces and conversation_id = p_conversation and meta->>'status' = 'proposed';
  end if;
  insert into public.messages (conversation_id, sender_id, type, meta)
    values (p_conversation, auth.uid(), 'viewing', jsonb_build_object('at', p_at, 'note', p_note, 'status', 'proposed', 'counter', p_replaces is not null));
  insert into public.chat_events (conversation_id, by_user, type) values (p_conversation, auth.uid(), 'viewing');
  update public.conversations set updated_at = now() where id = p_conversation;
end $$;

create or replace function public.respond_viewing(p_message uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public as $$
declare m public.messages;
begin
  select * into m from public.messages where id = p_message;
  if m.id is null or m.type <> 'viewing' or m.meta->>'status' <> 'proposed' or m.sender_id = auth.uid() or not public.is_participant(m.conversation_id) then raise exception 'Ez a javaslat nem válaszolható meg.'; end if;
  update public.messages set meta = meta || jsonb_build_object('status', case when p_accept then 'accepted' else 'declined' end) where id = m.id;
  insert into public.messages (conversation_id, type, body) values (m.conversation_id, 'system', case when p_accept then 'Az időpontot elfogadták.' else 'Az időpontot elutasították.' end);
  insert into public.chat_events (conversation_id, by_user, type) values (m.conversation_id, auth.uid(), case when p_accept then 'viewing-accept' else 'viewing-decline' end);
end $$;

create or replace function public.flag_agent(p_conversation uuid, p_reason text, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare c public.conversations; other uuid;
begin
  select * into c from public.conversations where id = p_conversation;
  if c.id is null or c.kind <> 'agent-owner' or (select owner_id from public.listings where id = c.listing_id) <> auth.uid() then raise exception 'Csak a hirdető jelezhet.'; end if;
  select user_id into other from public.conversation_participants where conversation_id = c.id and user_id <> auth.uid() limit 1;
  insert into public.flags (conversation_id, by_user, against_user, reason, note) values (c.id, auth.uid(), other, p_reason, p_note);
  update public.conversations set flagged = true where id = c.id;
  insert into public.messages (conversation_id, type, body) values (c.id, 'system', 'A hirdető jelezte: „' || p_reason || '”. Az eseti.net csapata kivizsgálja.');
  insert into public.chat_events (conversation_id, by_user, type, detail) values (c.id, auth.uid(), 'flag', p_reason);
end $$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text := coalesce(new.raw_user_meta_data->>'role', 'buyer');
begin
  if r not in ('buyer', 'agent', 'owner') then r := 'buyer'; end if;
  insert into public.profiles (id, role, sub, name, first_name)
    values (new.id, r, new.raw_user_meta_data->>'sub', coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)), new.raw_user_meta_data->>'first_name');
  insert into public.private_contacts (user_id, phone, email) values (new.id, new.raw_user_meta_data->>'phone', new.email);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

revoke execute on all functions in schema public from anon, public;
revoke execute on function public.handle_new_user from authenticated;
grant execute on function public.is_admin, public.is_participant, public.start_buyer_chat, public.request_buyer, public.respond_request, public.send_message,
  public.share_phone, public.share_address, public.propose_viewing, public.respond_viewing, public.flag_agent to authenticated;
grant execute on function public.is_admin to anon;

alter publication supabase_realtime add table public.messages, public.conversations;
