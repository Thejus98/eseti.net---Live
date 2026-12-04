/* eseti.net – platformon belüli chat (prototípus, böngészőben, localStorage).
   A szerkezet a későbbi Supabase táblákat követi: conversations, messages, flags, events (napló).
   Élesítéskor csak ennek a fájlnak a belsejét kell Supabase-re cserélni, a képernyők maradnak. */
(function () {
  if (window.EsetiChat) return;
  const KEY = 'eseti-chat-v2', EVT = 'eseti-chat-change', AKEY = 'eseti-auth', OPEN = 'eseti-chat-open';
  const INHOUSE = 'esetiingatlanos@teszt.hu', PW = 'Teszt1234';
  const HOUR = 3600000, DAY = 86400000;
  const low = (s) => String(s || '').trim().toLowerCase();
  const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const firstOf = (name) => { const w = String(name || '').trim().split(/\s+/); return w[w.length - 1] || ''; };

  /* TESZTMÓD: a belépés fülenként külön él (sessionStorage), így két fülön két különböző felhasználó tesztelhet,
     miközben a chat adatai közösek (localStorage). Élesítéskor TAB_AUTH = false, vagy törölhető. */
  const TAB_AUTH = true;
  (function () {
    if (!TAB_AUTH) return;
    try {
      const P = Storage.prototype; if (P.__esetiTabAuth) return; P.__esetiTabAuth = true;
      const g = P.getItem, s = P.setItem, r = P.removeItem, ls = window.localStorage, ss = window.sessionStorage;
      P.getItem = function (k) { if (this === ls && k === AKEY) { const v = g.call(ss, k); if (v !== null) return v === '__none' ? null : v; } return g.call(this, k); };
      P.setItem = function (k, v) { if (this === ls && k === AKEY) s.call(ss, k, v); return s.call(this, k, v); };
      P.removeItem = function (k) { if (this === ls && k === AKEY) s.call(ss, k, '__none'); return r.call(this, k); };
    } catch (e) {}
  })();

  /* ---------- tesztfiókok (a LoginModal teszt-felhasználóival egyezően, plusz két vevő) ---------- */
  const PLAN3 = { id: 'h3', name: '3 hónapos', months: 3, price: '32 700 Ft / 3 hó + ÁFA', promo: true };
  const PLAN1 = { id: 'h1', name: 'Havi', months: 1, price: '12 000 Ft / hó + ÁFA', promo: true };
  const PH = { company: '[CÉGNÉV]', taxId: '[ADÓSZÁM]', regNo: '[CÉGJEGYZÉKSZÁM]', seat: '[SZÉKHELY]' };
  const USERS = [
    { role: 'buyer', name: 'Kiss Péter', firstName: 'Péter', email: 'vevo@teszt.hu', phone: '+36 30 555 2019', label: 'Vevő' },
    { role: 'buyer', name: 'Tóth Eszter', firstName: 'Eszter', email: 'vevo2@teszt.hu', phone: '+36 70 318 4456', label: 'Vevő 2' },
    { role: 'agent', sub: 'ingatlanos', subscription: 'active', plan: PLAN3, cardLast4: '4242', name: 'Szabó Judit', email: 'ingatlanos@teszt.hu', phone: '+36 70 222 3190', label: 'Ingatlanos', ...PH },
    { role: 'agent', sub: 'sajat', inHouse: true, subscription: 'active', plan: PLAN1, cardLast4: '4242', name: 'Varga Dániel', email: INHOUSE, phone: '+36 30 905 1172', label: 'Saját ingatlanos', ...PH, company: 'eseti.net' },
    { role: 'owner', sub: 'maganszemely', name: 'Kovács Anna', email: 'tulajdonos@teszt.hu', phone: '+36 30 123 4567', label: 'Tulajdonos', ...PH }
  ];
  const ROLE_LABEL = { buyer: 'Vevő', agent: 'Ingatlanos', owner: 'Tulajdonos' };

  function profile(email) {
    const e = low(email);
    const t = USERS.find((u) => u.email === e);
    if (t) return t;
    const U = window.EsetiUsers, f = U ? U.find(e) : null;
    if (f) { const { password, seed, ...pub } = f; return pub; }
    return null;
  }
  const roleOf = (u) => (u && u.role === 'buyer') ? 'buyer' : (u && u.role === 'agent') ? 'agent' : 'owner';
  const part = (u) => ({ email: low(u.email), role: roleOf(u), name: u.name || u.email, firstName: u.firstName || firstOf(u.name) });

  /* ---------- tesztadatok: vevő fiókok és három hirdetés ---------- */
  function ensureUsers() {
    const U = window.EsetiUsers; if (!U) return;
    USERS.filter((u) => u.role === 'buyer').forEach((u) => {
      if (!U.find(u.email)) { const { label, ...rest } = u; U.upsert({ ...rest, uid: u.email, password: PW, createdAt: Date.now() - 5 * DAY }); }
    });
  }
  const DEMO_LISTINGS = [
    { id: 'chat-demo-1', deal: 'elado', type: 'lakas', megye: 'Budapest', kerulet: 'XIII.', street: 'Váci út 112.', door: '3/7.', price: '64900000', area: '58', rooms: 2, year: '1978', adv: { emelet: '3.', allapot: 'felújított', futes: 'távfűtés', epitoanyag: 'panel' }, desc: 'Világos, felújított kétszobás lakás a Váci úton, metróhoz közel. Új konyha, csendes, udvari szobák.', extras: ['erkély', 'lift'], ownerRole: 'owner', ownerSub: 'maganszemely', ownerName: 'Kovács Anna', ownerEmail: 'tulajdonos@teszt.hu', ownerPhone: '+36 30 123 4567', photoCount: 0, turbo: false, chatDemo: true },
    { id: 'chat-demo-2', deal: 'elado', type: 'haz', megye: 'Pest', city: 'Szentendre', street: 'Szarvashegy utca 14.', price: '129000000', area: '142', plot: '720', rooms: 5, year: '2006', adv: { allapot: 'jó', futes: 'gázkazán', epitoanyag: 'tégla' }, desc: 'Panorámás családi ház Szentendrén, nagy kerttel és dupla garázzsal. A hirdető ingatlanos fix együttműködési díjat ad a vevőt hozó kollégának.', extras: ['kert', 'garázs', 'terasz'], ownerRole: 'agent', ownerSub: 'ingatlanos', coopFee: '1500000', ownerName: 'Szabó Judit', ownerEmail: 'ingatlanos@teszt.hu', ownerPhone: '+36 70 222 3190', photoCount: 0, turbo: true, chatDemo: true },
    { id: 'chat-demo-3', deal: 'kiado', type: 'lakas', megye: 'Budapest', kerulet: 'VI.', street: 'Szív utca 21.', door: '2/4.', price: '320000', area: '48', rooms: 2, year: '1910', adv: { emelet: '2.', allapot: 'felújított', futes: 'gáz cirkó', epitoanyag: 'tégla' }, desc: 'Bútorozott, magas belmagasságú polgári lakás a Terézvárosban. Hosszú távra kiadó.', extras: ['bútorozott'], ownerRole: 'owner', ownerSub: 'maganszemely', ownerName: 'Kovács Anna', ownerEmail: 'tulajdonos@teszt.hu', ownerPhone: '+36 30 123 4567', photoCount: 0, turbo: false, chatDemo: true }
  ];
  function ensureListings() {
    const S = window.EsetiStore; if (!S) return;
    DEMO_LISTINGS.forEach((l, i) => { if (!S.get(l.id)) S.add({ ...l, status: 'aktiv', createdAt: Date.now() - (6 - i) * DAY }); });
  }
  function rec(id) { const S = window.EsetiStore; return S && id ? S.get(id) : null; }
  function snap(r) {
    const S = window.EsetiStore; if (!r) return null;
    const c = S ? S.card(r) : {};
    return { id: r.id, title: S ? S.title(r) : '', typeTag: c.typeTag || '', price: c.price || '', location: c.location || '', byAgent: r.ownerRole === 'agent' };
  }
  const demoSnap = (id) => { const l = DEMO_LISTINGS.find((x) => x.id === id); return snap(rec(id) || l); };

  /* ---------- elérhetőség-szűrés ---------- */
  const NUMW = 'nulla|egy|kett[őöo]|k[ée]t|h[áa]rom|n[ée]gy|[öo]t|hat|h[ée]t|nyolc|kilenc|t[íi]z|tizen|h[úu]sz|huszon|harminc|negyven|[öo]tven|hatvan|hetven|nyolcvan|kilencven|sz[áa]z|ezer|plusz';
  const RX = {
    email: /[\p{L}\d._%+\-]+\s*(?:@|\(at\)|\[at\]|\s+kukac\s+)\s*[\p{L}\d\-]+(?:\s*(?:\.|\(dot\)|\[dot\]|\s+pont\s+)\s*[\p{L}\d\-]+)+/giu,
    url: /(?:https?:\/\/|www\.)[^\s]+|(?<![@\p{L}\d.])(?:[\p{L}\d\-]+\.)+(?:hu|com|net|org|eu|io|me|info|biz|co|ly|gl)(?:\/[^\s]*)?(?![\p{L}\d])/giu,
    app: /(?<![\p{L}])(?:(?:whats\s?app|viber|telegram|messenger|instagram|facebook|tiktok|skype)\p{L}*|insta(?![\p{L}]))/giu,
    phone: /\+?\d[\d\s\-./()]{5,}\d/g,
    spelled: new RegExp(`(?<![\\p{L}])(?:(?:(?:${NUMW})+|\\d+)(?![\\p{L}])[\\s,.\\-–/]*){4,}`, 'giu')
  };
  const TYPE_LABEL = { phone: 'telefonszám', email: 'e-mail cím', url: 'link', app: 'külső alkalmazás', spelled: 'betűvel írt szám' };
  const ALLOWED_URL = /^(?:https?:\/\/)?(?:www\.)?eseti\.(?:net|hu)(?:\/|$)/i;
  function isPhone(m, after) {
    const t = m.trim(), d = t.replace(/\D/g, '');
    if (d.length < 7 || d.length > 13) return false;
    if (/^(?:19|20)\d{2}[.\-/]\s?\d{1,2}[.\-/]\s?\d{1,2}/.test(t)) return false;
    if (/^(?:\+?36|06)/.test(t)) return true;
    if (/^\s*(?:ft\b|forint|huf|m\b|m²|m2|nm|millió|milliárd|ezer|e\b|%)/i.test(after)) return false;
    if (/000$/.test(d)) return false;
    return true;
  }
  function detect(text) {
    const s = String(text || ''), ranges = [];
    const run = (type, test) => { RX[type].lastIndex = 0; let m; while ((m = RX[type].exec(s))) { if (!m[0]) { RX[type].lastIndex++; continue; } if (!test || test(m)) ranges.push([m.index, m.index + m[0].length, type]); } };
    run('email');
    run('url', (m) => !ALLOWED_URL.test(m[0]));
    run('app');
    run('phone', (m) => isPhone(m[0], s.slice(m.index + m[0].length, m.index + m[0].length + 12)));
    run('spelled', (m) => { const words = m[0].trim().split(/[\s,.\-–/]+/).filter(Boolean); const isPrice = /^\s*(?:ft\b|forint|huf|millió|ezer)/i.test(s.slice(m.index + m[0].length, m.index + m[0].length + 10)); return words.length >= 4 && !isPrice && words.filter((w) => !/^\d+$/.test(w)).length >= 2; });
    ranges.sort((a, b) => a[0] - b[0]);
    const merged = [];
    ranges.forEach((r) => { const last = merged[merged.length - 1]; if (last && r[0] <= last[1]) { last[1] = Math.max(last[1], r[1]); if (!last[2].includes(r[2])) last[2].push(r[2]); } else merged.push([r[0], r[1], [r[2]]]); });
    const segs = []; let pos = 0; const types = [];
    merged.forEach(([a, b, ts]) => {
      let end = b; while (end > a && /[\s,.]/.test(s[end - 1])) end--;
      if (a > pos) segs.push({ t: s.slice(pos, a), m: false });
      segs.push({ t: '', m: true }); pos = end;
      ts.forEach((t) => { if (!types.includes(TYPE_LABEL[t])) types.push(TYPE_LABEL[t]); });
    });
    if (pos < s.length) segs.push({ t: s.slice(pos), m: false });
    const clean = segs.map((g) => g.m ? '[elérhetőség elrejtve]' : g.t).join('');
    return { hit: merged.length > 0, types, segs, clean };
  }

  /* ---------- tárolás ---------- */
  const blank = () => ({ v: 1, conversations: [], messages: [], flags: [], events: [] });
  function raw() { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && Array.isArray(v.conversations) ? v : null; } catch (e) { return null; } }
  function save(d, silent) { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) {} if (!silent) window.dispatchEvent(new CustomEvent(EVT)); }
  let booted = false;
  function boot() { if (booted) return; booted = true; ensureUsers(); ensureListings(); }
  function load() { boot(); let d = raw(); if (!d) { d = seed(); save(d, true); } return d; }
  function mutate(fn) { const d = load(); const out = fn(d); save(d); return out; }
  window.addEventListener('storage', (e) => { if (!e.key || e.key === KEY) window.dispatchEvent(new CustomEvent(EVT)); });

  function msg(d, cid, sender, type, body, meta, at, readers) {
    const m = { id: uid('m'), cid, sender: sender ? low(sender) : 'system', type, body: body || '', meta: meta || {}, at: at || Date.now(), readBy: (readers || (sender ? [low(sender)] : [])).map(low) };
    d.messages.push(m);
    const c = d.conversations.find((x) => x.id === cid); if (c) c.updatedAt = m.at;
    return m;
  }
  function logEvent(d, type, cid, by, detail, at) { d.events.push({ id: uid('e'), type, cid, by: by ? low(by) : 'system', detail: detail || '', at: at || Date.now() }); }
  const other = (c, email) => c.participants.find((p) => p.email !== low(email)) || c.participants[0];
  const mine = (c, email) => c.participants.find((p) => p.email === low(email));
  function displayName(p, viewerEmail) {
    if (!p) return '';
    if (p.email === low(viewerEmail)) return p.name;
    return p.role === 'buyer' ? p.firstName : p.name;
  }

  /* ---------- minta beszélgetések ---------- */
  function seed() {
    const d = blank(), now = Date.now();
    const P = (e) => part(USERS.find((u) => u.email === e));
    const day = (n, h) => { const t = new Date(now + n * DAY); t.setHours(h, 0, 0, 0); return t; };
    const iso = (t) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    const peter = P('vevo@teszt.hu'), eszter = P('vevo2@teszt.hu'), judit = P('ingatlanos@teszt.hu'), daniel = P(INHOUSE), anna = P('tulajdonos@teszt.hu');
    const conv = (o) => { const c = { id: uid('c'), status: 'open', flagged: false, buyerBrief: null, createdAt: o.at, updatedAt: o.at, ...o }; delete c.at; d.conversations.push(c); return c; };

    // 1) Péter (vevő) ↔ Varga Dániel (saját ingatlanos), Szabó Judit szentendrei hirdetésén – a vevő csak saját ingatlanossal beszél
    const c1 = conv({ kind: 'buyer-agent', listingId: 'chat-demo-2', listing: demoSnap('chat-demo-2'), participants: [peter, daniel], at: now - 3 * DAY });
    msg(d, c1.id, null, 'system', 'Péter érdeklődik a hirdetés iránt. Elérhetőségei rejtve maradnak, amíg ő nem osztja meg őket.', {}, now - 3 * DAY, [peter.email, daniel.email]);
    msg(d, c1.id, peter.email, 'text', 'Jó napot! Érdekelne a szentendrei ház. Mennyire rugalmas az ár?', {}, now - 3 * DAY + 5 * 60000, [peter.email, daniel.email]);
    msg(d, c1.id, daniel.email, 'text', 'Üdvözlöm, Péter! Egyeztetek a hirdető ingatlanossal, de előbb érdemes személyesen megnézni. Küldök egy időpontot.', {}, now - 2 * DAY, [daniel.email]);
    const v1 = day(3, 10);
    msg(d, c1.id, daniel.email, 'viewing', '', { date: iso(v1), time: '10:00', note: 'Találkozó a ház kapujánál.', status: 'proposed', by: daniel.email }, now - 2 * DAY + 2 * 60000, [daniel.email]);

    // 2) Eszter (vevő) ↔ Varga Dániel (saját ingatlanos), Kovács Anna tulajdonosi hirdetése
    const c2 = conv({ kind: 'buyer-agent', listingId: 'chat-demo-1', listing: demoSnap('chat-demo-1'), participants: [eszter, daniel], at: now - 30 * HOUR });
    msg(d, c2.id, null, 'system', 'Eszter érdeklődik a hirdetés iránt. Elérhetőségei rejtve maradnak, amíg ő nem osztja meg őket.', {}, now - 30 * HOUR, [eszter.email, daniel.email]);
    const tryText = 'Szia! Ezen a héten megnézném a lakást. Hívj nyugodtan: 06 70 318 4456';
    const det = detect(tryText);
    msg(d, c2.id, eszter.email, 'text', det.clean, { masked: det.types, segs: det.segs }, now - 29 * HOUR, [eszter.email, daniel.email]);
    logEvent(d, 'masked', c2.id, eszter.email, det.types.join(', '), now - 29 * HOUR);
    msg(d, c2.id, daniel.email, 'text', 'Köszönöm, Eszter! Telefonszámot a „Telefonszám megosztása” gombbal tud küldeni, így csak én látom.', {}, now - 28 * HOUR, [daniel.email, eszter.email]);
    msg(d, c2.id, eszter.email, 'share-phone', '', { phone: eszter.email === 'vevo2@teszt.hu' ? '+36 70 318 4456' : '' }, now - 27 * HOUR, [eszter.email, daniel.email]);
    logEvent(d, 'share-phone', c2.id, eszter.email, 'Eszter → Varga Dániel', now - 27 * HOUR);
    msg(d, c2.id, daniel.email, 'text', 'Megkaptam, holnap délelőtt hívom az időpont miatt.', {}, now - 26 * HOUR, [daniel.email]);

    // 3) Szabó Judit (ingatlanos) → Kovács Anna (tulajdonos): Van vevőm kérés, függőben
    const brief = { budget: '62–66 millió Ft', timing: '2 hónapon belül', financing: 'Lakáshitel, jóváhagyott hitelígérvénnyel', note: 'Fiatal pár, első lakás. Hétköznap délután tudnak jönni.', proofCid: '', proofLabel: '' };
    const c3 = conv({ kind: 'agent-owner', listingId: 'chat-demo-1', listing: demoSnap('chat-demo-1'), participants: [judit, anna], status: 'pending', buyerBrief: brief, at: now - 5 * HOUR });
    msg(d, c3.id, judit.email, 'request', '', { ...brief, status: 'pending' }, now - 5 * HOUR, [judit.email]);
    logEvent(d, 'request', c3.id, judit.email, 'Van vevőm kérés · Váci út', now - 5 * HOUR);

    // 4) Varga Dániel (saját ingatlanos) ↔ Kovács Anna: elfogadott kérés, cím megosztva
    const brief4 = { budget: '300–330 ezer Ft / hó', timing: 'Januári költözés', financing: 'Igazolt munkahely, 2 havi kaució', note: 'Egyedülálló bérlő, nem dohányzik.', proofCid: '', proofLabel: '' };
    const c4 = conv({ kind: 'agent-owner', listingId: 'chat-demo-3', listing: demoSnap('chat-demo-3'), participants: [daniel, anna], status: 'open', buyerBrief: brief4, at: now - 2 * DAY });
    msg(d, c4.id, daniel.email, 'request', '', { ...brief4, status: 'accepted' }, now - 2 * DAY, [daniel.email, anna.email]);
    msg(d, c4.id, null, 'system', 'Kovács Anna elfogadta a kérést. Mostantól üzenhetnek egymásnak.', {}, now - 2 * DAY + HOUR, [daniel.email, anna.email]);
    msg(d, c4.id, daniel.email, 'text', 'Köszönöm! A bérlőm szombaton délelőtt ráérne, megfelelne?', {}, now - 2 * DAY + 2 * HOUR, [daniel.email, anna.email]);
    msg(d, c4.id, anna.email, 'share-address', '', { address: 'Budapest VI. kerület, Szív utca 21. 2/4.' }, now - 47 * HOUR, [daniel.email, anna.email]);
    logEvent(d, 'share-address', c4.id, anna.email, 'Kovács Anna → Varga Dániel', now - 47 * HOUR);
    msg(d, c4.id, anna.email, 'text', 'Igen, 10 órára ott leszek.', {}, now - 46 * HOUR, [anna.email]);
    logEvent(d, 'request', c4.id, daniel.email, 'Van vevőm kérés · Szív utca', now - 2 * DAY);
    logEvent(d, 'accept', c4.id, anna.email, 'Kérés elfogadva', now - 2 * DAY + HOUR);
    return d;
  }

  /* ---------- műveletek ---------- */
  function me() { try { return JSON.parse(localStorage.getItem(AKEY) || 'null'); } catch (e) { return null; } }
  /* Vevő csak az eseti.net saját ingatlanosával beszélhet, minden hirdetésnél (ingatlanosi hirdetésnél is).
     Külső ingatlanos és tulajdonos vevővel közvetlenül soha nem érintkezik. */
  function agentFor(r) {
    return part(USERS.find((u) => u.email === INHOUSE));
  }
  function ownerOf(r) { return { email: low(r.ownerEmail), role: r.ownerRole === 'agent' ? 'agent' : 'owner', name: r.ownerName || r.ownerEmail, firstName: firstOf(r.ownerName) }; }

  const API = {
    EVT, KEY, OPEN, INHOUSE, ROLE_LABEL, TYPE_LABEL, USERS, detect, profile, displayName, firstOf,
    data: load,
    me,
    get: (cid) => load().conversations.find((c) => c.id === cid) || null,
    messages: (cid) => load().messages.filter((m) => m.cid === cid).sort((a, b) => a.at - b.at),
    other, mine,
    list(email) {
      const d = load(), e = low(email);
      return d.conversations.filter((c) => c.participants.some((p) => p.email === e)).map((c) => {
        const ms = d.messages.filter((m) => m.cid === c.id).sort((a, b) => a.at - b.at);
        return { ...c, last: ms[ms.length - 1] || null, unread: ms.filter((m) => m.sender !== e && !(m.readBy || []).includes(e)).length };
      }).sort((a, b) => b.updatedAt - a.updatedAt);
    },
    unread(email) { return API.list(email).reduce((n, c) => n + c.unread, 0); },
    find(listingId, email, kind) { const e = low(email); return load().conversations.find((c) => c.listingId === listingId && c.kind === kind && c.participants.some((p) => p.email === e)) || null; },
    agentFor, ownerOf,
    open(cid) { try { localStorage.setItem(OPEN, cid); } catch (e) {} },
    pendingOpen() { try { return localStorage.getItem(OPEN) || ''; } catch (e) { return ''; } },
    startBuyer(r, buyer, text) {
      if (!r || !buyer) return { error: 'Hiányzó adat.' };
      const ag = agentFor(r), b = part(buyer);
      if (ag.email === b.email) return { error: 'Saját hirdetésére nem írhat.' };
      return mutate((d) => {
        let c = d.conversations.find((x) => x.kind === 'buyer-agent' && x.listingId === r.id && x.participants.some((p) => p.email === b.email));
        if (!c) {
          c = { id: uid('c'), kind: 'buyer-agent', listingId: r.id, listing: snap(r), participants: [b, ag], status: 'open', flagged: false, buyerBrief: null, createdAt: Date.now(), updatedAt: Date.now() };
          d.conversations.push(c);
          msg(d, c.id, null, 'system', `${b.firstName} érdeklődik a hirdetés iránt. Elérhetőségei rejtve maradnak, amíg ő nem osztja meg őket.`, {}, Date.now(), [b.email]);
          logEvent(d, 'start', c.id, b.email, `Új érdeklődés · ${c.listing ? c.listing.location : ''}`);
        }
        if (text && String(text).trim()) sendInto(d, c, b.email, text);
        return { id: c.id };
      });
    },
    requestBuyer(r, agent, brief) {
      if (!r || !agent) return { error: 'Hiányzó adat.' };
      const a = part(agent), o = ownerOf(r);
      if (a.email === o.email) return { error: 'Saját hirdetésére nem küldhet kérést.' };
      return mutate((d) => {
        let c = d.conversations.find((x) => x.kind === 'agent-owner' && x.listingId === r.id && x.participants.some((p) => p.email === a.email));
        if (c) return { id: c.id, existing: true };
        const b = { budget: brief.budget || '', timing: brief.timing || '', financing: brief.financing || '', note: brief.note ? detect(brief.note).clean : '', proofCid: brief.proofCid || '', proofLabel: brief.proofLabel || '' };
        c = { id: uid('c'), kind: 'agent-owner', listingId: r.id, listing: snap(r), participants: [a, o], status: 'pending', flagged: false, buyerBrief: b, createdAt: Date.now(), updatedAt: Date.now() };
        d.conversations.push(c);
        msg(d, c.id, a.email, 'request', '', { ...b, status: 'pending' });
        logEvent(d, 'request', c.id, a.email, `Van vevőm kérés · ${c.listing ? c.listing.location : ''}`);
        return { id: c.id };
      });
    },
    respondRequest(cid, user, accept) {
      return mutate((d) => {
        const c = d.conversations.find((x) => x.id === cid); if (!c || c.status !== 'pending') return { error: 'A kérés már nem függőben van.' };
        const u = mine(c, user.email); if (!u) return { error: 'Nincs jogosultsága.' };
        c.status = accept ? 'open' : 'declined';
        d.messages.filter((m) => m.cid === cid && m.type === 'request').forEach((m) => { m.meta.status = accept ? 'accepted' : 'declined'; m.readBy = Array.from(new Set([...(m.readBy || []), u.email])); });
        msg(d, cid, null, 'system', accept ? `${u.name} elfogadta a kérést. Mostantól üzenhetnek egymásnak.` : `${u.name} elutasította a kérést. A beszélgetés lezárult.`, {}, Date.now(), [u.email]);
        logEvent(d, accept ? 'accept' : 'decline', cid, u.email, accept ? 'Kérés elfogadva' : 'Kérés elutasítva');
        return { ok: true };
      });
    },
    send(cid, user, text) {
      return mutate((d) => {
        const c = d.conversations.find((x) => x.id === cid); if (!c) return { error: 'A beszélgetés nem található.' };
        if (c.status !== 'open') return { error: 'Ebben a beszélgetésben most nem lehet üzenni.' };
        if (!mine(c, user.email)) return { error: 'Nincs jogosultsága.' };
        return sendInto(d, c, user.email, text);
      });
    },
    proposeViewing(cid, user, v, replaces) {
      return mutate((d) => {
        const c = d.conversations.find((x) => x.id === cid); if (!c || c.status !== 'open') return { error: 'Ebben a beszélgetésben most nem lehet időpontot javasolni.' };
        if (!v.date || !v.time) return { error: 'Adjon meg dátumot és időpontot.' };
        if (replaces) { const old = d.messages.find((m) => m.id === replaces); if (old && old.meta.status === 'proposed') old.meta.status = 'countered'; }
        const det = detect(v.note || '');
        if (det.hit) logEvent(d, 'masked', cid, user.email, det.types.join(', '));
        msg(d, cid, user.email, 'viewing', '', { date: v.date, time: v.time, note: det.clean, status: 'proposed', by: low(user.email), counter: !!replaces });
        logEvent(d, 'viewing', cid, user.email, `Időpont-javaslat: ${v.date} ${v.time}`);
        return { ok: true };
      });
    },
    respondViewing(mid, user, status) {
      return mutate((d) => {
        const m = d.messages.find((x) => x.id === mid); if (!m || m.meta.status !== 'proposed') return { error: 'Ez a javaslat már nem aktív.' };
        if (m.sender === low(user.email)) return { error: 'Saját javaslatára nem válaszolhat.' };
        m.meta.status = status;
        const c = d.conversations.find((x) => x.id === m.cid), u = c ? mine(c, user.email) : null;
        const when = API.fmtWhen(m.meta.date, m.meta.time);
        msg(d, m.cid, null, 'system', status === 'accepted' ? `${displayName(u, '')} elfogadta a megtekintést: ${when}.` : `${displayName(u, '')} elutasította az időpontot: ${when}.`, {}, Date.now(), [low(user.email)]);
        logEvent(d, status === 'accepted' ? 'viewing-accept' : 'viewing-decline', m.cid, user.email, when);
        return { ok: true };
      });
    },
    sharePhone(cid, user) {
      return mutate((d) => {
        const c = d.conversations.find((x) => x.id === cid); if (!c || c.status !== 'open') return { error: 'Most nem osztható meg telefonszám.' };
        const p = profile(user.email) || user, phone = (user.phone && user.phone[0] !== '[') ? user.phone : (p.phone || '');
        if (!phone) return { error: 'A fiókjában nincs telefonszám.' };
        msg(d, cid, user.email, 'share-phone', '', { phone });
        const u = mine(c, user.email), o = other(c, user.email);
        logEvent(d, 'share-phone', cid, user.email, `${displayName(u, '')} → ${o.name}`);
        return { ok: true };
      });
    },
    shareAddress(cid, user) {
      return mutate((d) => {
        const c = d.conversations.find((x) => x.id === cid); if (!c || c.status !== 'open') return { error: 'Most nem osztható meg a cím.' };
        const r = rec(c.listingId), S = window.EsetiStore;
        const address = r && S ? S.address(r) : '';
        if (!address) return { error: 'A hirdetésnél nincs megadva pontos cím.' };
        msg(d, cid, user.email, 'share-address', '', { address });
        const u = mine(c, user.email), o = other(c, user.email);
        logEvent(d, 'share-address', cid, user.email, `${u ? u.name : ''} → ${o.name}`);
        return { ok: true };
      });
    },
    flag(cid, user, reason, note) {
      return mutate((d) => {
        const c = d.conversations.find((x) => x.id === cid); if (!c) return { error: 'A beszélgetés nem található.' };
        const u = mine(c, user.email), o = other(c, user.email);
        d.flags.push({ id: uid('f'), cid, by: u.email, byName: u.name, against: o.email, againstName: o.name, reason, note: note ? detect(note).clean : '', status: 'nyitott', at: Date.now() });
        c.flagged = true;
        msg(d, cid, null, 'system', `${u.name} jelezte: „${reason}”. Az eseti.net csapata kivizsgálja.`, {}, Date.now(), [u.email]);
        logEvent(d, 'flag', cid, u.email, `${reason} · ${o.name}`);
        return { ok: true };
      });
    },
    setFlag(fid, status) { return mutate((d) => { const f = d.flags.find((x) => x.id === fid); if (f) f.status = status; return { ok: !!f }; }); },
    markRead(cid, email) {
      const d = load(), e = low(email); let changed = false;
      d.messages.forEach((m) => { if (m.cid === cid && m.sender !== e && !(m.readBy || []).includes(e)) { m.readBy = [...(m.readBy || []), e]; changed = true; } });
      if (changed) save(d);
    },
    log() { return load(); },
    reset() { try { localStorage.removeItem(KEY); localStorage.removeItem(OPEN); } catch (e) {} save(seed()); },
    registerBuyer(last, first, email) {
      const e = low(email), U = window.EsetiUsers;
      const name = `${String(last || '').trim()} ${String(first || '').trim()}`.trim();
      if (!e || !first) return { error: 'Adja meg a nevét és az e-mail címét.' };
      const ex = U ? U.find(e) : null;
      if (ex && ex.role !== 'buyer') return { error: 'Ezzel az e-mail címmel már van fiók. Lépjen be vele.' };
      const user = ex ? (({ password, seed, ...x }) => x)(ex) : { role: 'buyer', name, firstName: String(first).trim(), email: e, phone: '', uid: e, createdAt: Date.now() };
      if (!ex && U) U.upsert({ ...user, password: PW });
      try { localStorage.setItem(AKEY, JSON.stringify(user)); } catch (err) {}
      window.dispatchEvent(new CustomEvent('eseti-auth-change'));
      return { user };
    },
    loginAs(email) {
      const p = profile(email); if (!p) return null;
      const { label, ...rest } = p, auth = { ...rest, uid: rest.uid || rest.email };
      try { localStorage.setItem(AKEY, JSON.stringify(auth)); } catch (e) {}
      window.dispatchEvent(new CustomEvent('eseti-auth-change'));
      return auth;
    },
    logout() { try { localStorage.removeItem(AKEY); } catch (e) {} window.dispatchEvent(new CustomEvent('eseti-auth-change')); },
    fmtWhen(date, time) {
      if (!date) return '';
      const t = new Date(date + 'T' + (time || '00:00'));
      if (isNaN(t)) return `${date} ${time || ''}`.trim();
      return t.toLocaleDateString('hu-HU', { month: 'short', day: 'numeric', weekday: 'long' }) + (time ? ' ' + time : '');
    },
    fmtTime(at) {
      const t = new Date(at), n = new Date();
      if (t.toDateString() === n.toDateString()) return t.toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' });
      const y = new Date(n.getTime() - DAY);
      if (t.toDateString() === y.toDateString()) return 'tegnap';
      return t.toLocaleDateString('hu-HU', { month: 'short', day: 'numeric' });
    },
    fmtStamp(at) { return new Date(at).toLocaleString('hu-HU', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  };

  function sendInto(d, c, sender, text) {
    const body = String(text || '').trim(); if (!body) return { error: 'Üres üzenet.' };
    const det = detect(body);
    const m = msg(d, c.id, sender, 'text', det.clean, det.hit ? { masked: det.types, segs: det.segs } : {});
    if (det.hit) logEvent(d, 'masked', c.id, sender, det.types.join(', '));
    return { ok: true, id: c.id, masked: det.hit, types: det.types, mid: m.id };
  }

  window.EsetiChat = API;
  try { load(); } catch (e) {}
})();
