-- eseti.net – Supabase vázlat (chat + hirdetések), 2026-12-04
-- Elv: elérhetőség (telefon, e-mail, pontos cím) külön, zárt táblákban él.
-- Más felhasználó csak akkor látja, ha a tulajdonosa egy függvénnyel megosztja a chatben.
-- Beszélgetést, kérést és megosztást csak "security definer" függvények hoznak létre, így a szabályokat a szerver tartja be.

-- ============ Felhasználók ============
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('buyer', 'agent', 'owner', 'admin')),
  sub text,                                   -- maganszemely | befekteto | ingatlanos | sajat
  name text not null,
  first_name text,
  subscription text not null default 'inactive' check (subscription in ('active', 'inactive')),
  suspended boolean not null default false,
  created_at timestamptz not null default now()
);

-- Admin ellenőrzés a szabályokhoz.
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin');
$$;

-- Elérhetőség: csak a tulajdonosa és az admin látja.
create table public.private_contacts (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  phone text,
  email text
);

-- ============ Hirdetések ============
create table public.listings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  deal text not null check (deal in ('elado', 'kiado')),
  type text not null check (type in ('lakas', 'haz', 'telek', 'uzlet')),
  megye text, kerulet text, city text,        -- csak a környék, pontos cím nincs itt
  price bigint, area int, plot int, rooms int, year int,
  adv jsonb not null default '{}'::jsonb,
  description text,
  extras text[] not null default '{}',
  coop_fee bigint,                            -- ingatlanos hirdetésénél fix együttműködési díj (Ft)
  turbo boolean not null default false,
  status text not null default 'aktiv' check (status in ('aktiv', 'inaktiv')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Pontos cím: csak a hirdető és az admin látja.
create table public.listing_private (
  listing_id uuid primary key references public.listings(id) on delete cascade,
  street text,
  door text
);

create table public.listing_photos (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  path text not null,                         -- Cloudflare R2 útvonal
  position int not null default 0
);

-- ============ Chat ============
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  kind text not null check (kind in ('buyer-agent', 'agent-owner')),
  status text not null default 'open' check (status in ('open', 'pending', 'declined')),
  flagged boolean not null default false,
  buyer_brief jsonb,                          -- Van vevőm: költségkeret, időzítés, finanszírozás, megjegyzés, csatolt beszélgetés
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.conversation_participants (
  conversation_id uuid references public.conversations(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  role text not null check (role in ('buyer', 'agent', 'owner')),
  primary key (conversation_id, user_id)
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid references public.profiles(id),   -- null = rendszerüzenet
  type text not null check (type in ('text', 'system', 'request', 'viewing', 'share-phone', 'share-address')),
  body text not null default '',
  meta jsonb not null default '{}'::jsonb,         -- időpont, státusz, elrejtett típusok, megosztott érték
  created_at timestamptz not null default now()
);

create table public.message_reads (
  message_id uuid references public.messages(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create table public.flags (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  by_user uuid not null references public.profiles(id),
  against_user uuid not null references public.profiles(id),
  reason text not null,
  note text,
  status text not null default 'nyitott' check (status in ('nyitott', 'elfogadva', 'elutasitva')),
  created_at timestamptz not null default now()
);

-- Napló: csak az admin olvassa.
create table public.chat_events (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references public.conversations(id) on delete cascade,
  by_user uuid references public.profiles(id),
  type text not null,                         -- start, request, accept, decline, masked, share-phone, share-address, flag, viewing…
  detail text,
  created_at timestamptz not null default now()
);

create index on public.listings (status, megye);
create index on public.listings (owner_id);
create index on public.listing_photos (listing_id);
create index on public.conversations (listing_id);
create index on public.messages (conversation_id, created_at);
create index on public.messages (sender_id);
create index on public.message_reads (user_id);
create index on public.conversation_participants (user_id);
create index on public.flags (against_user, status);
create index on public.flags (conversation_id);
create index on public.flags (by_user);
create index on public.chat_events (conversation_id);
create index on public.chat_events (by_user, type, created_at);

-- ============ Hozzáférési szabályok (RLS) ============
create or replace function public.is_participant(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.conversation_participants where conversation_id = cid and user_id = (select auth.uid()));
$$;

alter table public.profiles enable row level security;
alter table public.private_contacts enable row level security;
alter table public.listings enable row level security;
alter table public.listing_private enable row level security;
alter table public.listing_photos enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_participants enable row level security;
alter table public.messages enable row level security;
alter table public.message_reads enable row level security;
alter table public.flags enable row level security;
alter table public.chat_events enable row level security;

-- Profil: a név és szerep látható bejelentkezve; mindenki a sajátját szerkeszti (szerepet nem).
create policy "profil olvasas" on public.profiles for select to authenticated using (true);
create policy "sajat profil" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
-- Szerepet, előfizetést, felfüggesztést csak az admin vagy a szerver állíthat: a felhasználó csak a nevét módosíthatja.
revoke update on public.profiles from authenticated, anon;
grant update (name, first_name) on public.profiles to authenticated;

-- Elérhetőség: csak saját + admin.
create policy "sajat elerhetoseg" on public.private_contacts for all to authenticated
  using (user_id = (select auth.uid()) or public.is_admin()) with check (user_id = (select auth.uid()));

-- Hirdetés: az aktív hirdetéseket bárki látja; a hirdető a sajátjait kezeli.
create policy "aktiv hirdetesek" on public.listings for select to anon, authenticated
  using (status = 'aktiv' or owner_id = (select auth.uid()) or public.is_admin());
create policy "sajat hirdetes insert" on public.listings for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "sajat hirdetes update" on public.listings for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "sajat hirdetes delete" on public.listings for delete to authenticated using (owner_id = (select auth.uid()));

create policy "pontos cim" on public.listing_private for all to authenticated
  using (exists (select 1 from public.listings l where l.id = listing_id and (l.owner_id = (select auth.uid()) or public.is_admin())))
  with check (exists (select 1 from public.listings l where l.id = listing_id and l.owner_id = (select auth.uid())));

create policy "fotok olvasas" on public.listing_photos for select to anon, authenticated using (true);
create policy "fotok insert" on public.listing_photos for insert to authenticated
  with check (exists (select 1 from public.listings l where l.id = listing_id and l.owner_id = (select auth.uid())));
create policy "fotok update" on public.listing_photos for update to authenticated
  using (exists (select 1 from public.listings l where l.id = listing_id and l.owner_id = (select auth.uid())));
create policy "fotok delete" on public.listing_photos for delete to authenticated
  using (exists (select 1 from public.listings l where l.id = listing_id and l.owner_id = (select auth.uid())));

-- Chat: csak a résztvevők (és az admin) látják. Írni közvetlenül nem lehet, csak a lenti függvényekkel.
create policy "beszelgetes olvasas" on public.conversations for select to authenticated
  using (public.is_participant(id) or public.is_admin());
create policy "resztvevok olvasas" on public.conversation_participants for select to authenticated
  using (public.is_participant(conversation_id) or public.is_admin());
create policy "uzenet olvasas" on public.messages for select to authenticated
  using (public.is_participant(conversation_id) or public.is_admin());
create policy "olvasott jelzes" on public.message_reads for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and exists (select 1 from public.messages m where m.id = message_id and public.is_participant(m.conversation_id)));
create policy "jelzes olvasas" on public.flags for select to authenticated using (by_user = (select auth.uid()) or public.is_admin());
create policy "jelzes admin" on public.flags for update to authenticated using (public.is_admin());
create policy "naplo admin" on public.chat_events for select to authenticated using (public.is_admin());
