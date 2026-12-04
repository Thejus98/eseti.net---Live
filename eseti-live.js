/* eseti.net – élő mód: a site belépései és hirdetései a Supabase-ben.
   Betöltés: supabase-config.js → eseti-supabase.js → (eseti-store.js) → eseti-live.js
   - Belépés/regisztráció: valódi Supabase fiók. Az oldalak továbbra is az `eseti-auth` kulcsból olvassák a belépett
     felhasználót; ezt ez a fájl tartja szinkronban a Supabase munkamenettel (teszt-belépést nem enged).
   - Hirdetések: a window.EsetiStore ugyanazokat a függvényeket adja, de az adatok a Supabase-ből jönnek,
     a fotók a `listing-photos` tárolóba kerülnek. Új hirdetés mindenkinél azonnal megjelenik. */
(function () {
  if (window.EsetiLive || !window.EsetiDB) return;
  const cfg = window.ESETI_SUPABASE || {};
  const AKEY = 'eseti-auth', CACHE = 'eseti-live-listings', BUCKET = 'listing-photos', GATE = 'eseti_admin';
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const emit = (name) => window.dispatchEvent(new CustomEvent(name));
  const clean = (v) => (v && String(v)[0] !== '[' ? String(v).trim() : '');
  const num = (v) => { const n = parseInt(String(v == null ? '' : v).replace(/\D/g, ''), 10); return isNaN(n) ? null : n; };
  const str = (v) => (v === null || v === undefined ? '' : String(v));

  let db = null, uid = null, me = null, applying = false;
  let resolveReady; const ready = new Promise((r) => { resolveReady = r; });

  /* ---------- hibaüzenet ---------- */
  function toast(text) {
    let el = document.getElementById('eseti-live-toast');
    if (!el) {
      el = document.createElement('div'); el.id = 'eseti-live-toast'; el.setAttribute('role', 'alert');
      el.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:9999;max-width:min(520px,calc(100vw - 32px));padding:14px 18px;border-radius:14px;background:#8A2424;color:#FFFFFF;font:500 14px/1.45 Onest,system-ui,sans-serif;box-shadow:0 18px 40px -16px rgba(17,20,19,.5)';
      document.body.appendChild(el);
    }
    el.textContent = text; el.style.display = 'block';
    clearTimeout(toast.t); toast.t = setTimeout(() => { el.style.display = 'none'; }, 7000);
  }

  /* ---------- belépés ---------- */
  const readAuth = () => { try { return JSON.parse(localStorage.getItem(AKEY) || 'null'); } catch (e) { return null; } };
  const writeAuth = (a) => { try { if (a) localStorage.setItem(AKEY, JSON.stringify(a)); else localStorage.removeItem(AKEY); } catch (e) {} };

  async function profileAuth(user) {
    const [p, c] = await Promise.all([
      db.from('profiles').select('role,sub,name,first_name,subscription').eq('id', user.id).maybeSingle(),
      db.from('private_contacts').select('phone').eq('user_id', user.id).maybeSingle()
    ]);
    const pr = p.data || {}, admin = pr.role === 'admin';
    const role = admin ? 'owner' : (pr.role || 'buyer');
    const sub = role === 'owner' ? (['maganszemely', 'befekteto'].includes(pr.sub) ? pr.sub : 'maganszemely') : (pr.sub || undefined);
    return { uid: user.id, email: user.email, role, sub, admin, name: pr.name || user.email, firstName: pr.first_name || '', phone: (c.data && c.data.phone) || '', subscription: pr.subscription || 'inactive', live: true };
  }

  function setGateCookie(session) {
    if (!me || !me.admin || !session) return;
    const maxAge = Math.max(60, (session.expires_at || 0) - Math.floor(Date.now() / 1000) - 30);
    document.cookie = GATE + '=' + encodeURIComponent(session.access_token) + '; Path=/; Max-Age=' + maxAge + '; Secure; SameSite=Lax';
  }

  async function applySession(session) {
    applying = true;
    try {
      const was = uid;
      if (session && session.user) {
        uid = session.user.id;
        me = await profileAuth(session.user);
        setGateCookie(session);
      } else { uid = null; me = null; }
      const cur = readAuth();
      if (JSON.stringify(cur) !== JSON.stringify(me)) { writeAuth(me); emit('eseti-auth-change'); }
      if (was !== uid) fetchListings();
    } finally { applying = false; }
  }

  // Ha egy oldal kijelentkeztet (törli az eseti-auth-ot), a Supabase-ből is kijelentkezünk.
  // Ha valami teszt-fiókot írna be, visszaállítjuk a valódit.
  window.addEventListener('eseti-auth-change', () => {
    if (applying || !db) return;
    const a = readAuth();
    if (!a && uid) { db.auth.signOut(); return; }
    if (a && (!uid || a.uid !== uid)) { writeAuth(me); emit('eseti-auth-change'); }
  });

  async function login(email, password) {
    await ready;
    const r = await db.auth.signInWithPassword({ email: String(email || '').trim(), password: String(password || '') });
    if (r.error) {
      const e = new Error(r.error.message); e.code = /confirm/i.test(r.error.message) ? 'unconfirmed' : 'invalid'; throw e;
    }
    await applySession(r.data.session);
    return me;
  }

  async function register(auth, password) {
    await ready;
    const email = clean(auth.email).toLowerCase();
    const r = await db.auth.signUp({
      email, password: String(password || ''),
      options: {
        emailRedirectTo: location.origin + '/Email%20megerosites.dc.html',
        data: { role: auth.role || 'owner', sub: auth.sub || null, name: clean(auth.name), first_name: clean(auth.firstName) || clean(auth.name).split(/\s+/).pop() || '', phone: clean(auth.phone) }
      }
    });
    if (r.error) {
      const e = new Error(/registered|exists/i.test(r.error.message) ? 'Ezzel az e-mail címmel már van fiók.' : /password/i.test(r.error.message) ? 'A jelszó túl gyenge: legalább 8 karakter legyen.' : 'A regisztráció most nem sikerült. Próbálja újra.');
      e.code = /registered|exists/i.test(r.error.message) ? 'taken' : 'error'; throw e;
    }
    if (r.data.user && Array.isArray(r.data.user.identities) && r.data.user.identities.length === 0) { const e = new Error('Ezzel az e-mail címmel már van fiók.'); e.code = 'taken'; throw e; }
    if (r.data.session) { await applySession(r.data.session); return { signedIn: true, user: me }; }
    return { signedIn: false };
  }

  async function logout() { await ready; await db.auth.signOut(); }

  /* ---------- hirdetések ---------- */
  let S = null;
  let cache = [], localOnly = {};
  const pending = {}, pendingIds = new Set();
  try { const c = JSON.parse(localStorage.getItem(CACHE) || 'null'); if (Array.isArray(c)) cache = c; } catch (e) {}
  const persist = () => { try { localStorage.setItem(CACHE, JSON.stringify(cache)); } catch (e) {} };
  const changed = () => { persist(); if (S) emit(S.EVT); };

  // Fotók: Cloudflare R2 (ha a supabase-config.js-ben meg van adva az r2PublicUrl), különben Supabase Storage.
  // R2 útvonal az adatbázisban: "r2:listings/<id>/<stamp>-<i>.webp"; a kis kép ugyanez "-thumb" utótaggal.
  const R2 = String(cfg.r2PublicUrl || '').replace(/\/+$/, '');
  const enc = (p) => String(p).split('/').map(encodeURIComponent).join('/');
  const thumbOf = (p) => String(p).replace(/\.(webp|jpg)$/, '-thumb.$1');
  const isR2 = (p) => String(p).startsWith('r2:');
  const publicUrl = (path) => (isR2(path) ? R2 + '/' + enc(path.slice(3)) : cfg.url + '/storage/v1/object/public/' + BUCKET + '/' + enc(path));
  const thumbUrl = (path) => (isR2(path) ? R2 + '/' + enc(thumbOf(path.slice(3))) : publicUrl(path));

  function encodeImage(blob, max) {
    return new Promise((res) => {
      const img = new Image(), u = URL.createObjectURL(blob);
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
        c.toBlob((b) => {
          if (b && b.type === 'image/webp') return res(b);
          c.toBlob((j) => res(j || blob), 'image/jpeg', 0.82); // régebbi Safari: nincs WebP kódolás
        }, 'image/webp', 0.82);
      };
      img.onerror = () => { URL.revokeObjectURL(u); res(blob); };
      img.src = u;
    });
  }
  async function r2(body) {
    const r = await db.functions.invoke('r2-photos', { body });
    if (r.error) throw r.error;
    return r.data;
  }
  async function deleteFiles(id, paths) {
    const r2p = paths.filter(isR2).map((p) => p.slice(3)), st = paths.filter((p) => !isR2(p));
    if (r2p.length) await r2({ action: 'delete', listingId: id, paths: r2p });
    if (st.length) await db.storage.from(BUCKET).remove(st);
  }

  function fromRow(row) {
    const pr = (Array.isArray(row.listing_private) ? row.listing_private[0] : row.listing_private) || {};
    const photos = (row.listing_photos || []).slice().sort((a, b) => (a.position || 0) - (b.position || 0)).map((p) => p.path);
    const mine = !!uid && row.owner_id === uid;
    return {
      id: row.id, ownerId: row.owner_id, ownerEmail: mine && me ? me.email : '',
      ownerName: (mine && pr.contact_name) || row.owner_name || '', ownerPhone: mine ? (pr.contact_phone || (me && me.phone) || '') : '',
      ownerRole: row.owner_role || 'owner', ownerSub: row.owner_sub || 'maganszemely',
      deal: row.deal, type: row.type, megye: row.megye || '', kerulet: row.kerulet || '', city: row.city || '',
      street: pr.street || '', door: pr.door || '',
      price: str(row.price), area: str(row.area), plot: str(row.plot), rooms: row.rooms || 0, year: str(row.year),
      adv: row.adv || {}, extras: row.extras || [], desc: row.description || '', coopFee: str(row.coop_fee), turbo: !!row.turbo,
      status: row.status || 'aktiv', createdAt: Date.parse(row.created_at) || 0, updatedAt: Date.parse(row.updated_at) || 0,
      photos, photoCount: photos.length
    };
  }
  function toRow(r) {
    return {
      deal: r.deal || 'elado', type: r.type || 'lakas', megye: r.megye || null, kerulet: r.kerulet || null, city: r.city || null,
      price: num(r.price), area: num(r.area), plot: num(r.plot), rooms: num(r.rooms), year: num(r.year),
      adv: r.adv || {}, description: r.desc || null, extras: r.extras || [], coop_fee: num(r.coopFee), turbo: !!r.turbo,
      status: r.status === 'inaktiv' ? 'inaktiv' : 'aktiv'
    };
  }
  const privRow = (r) => ({ listing_id: r.id, street: r.street || null, door: r.door || null, contact_name: clean(r.ownerName) || null, contact_phone: clean(r.ownerPhone) || null });

  let fetching = null, again = false;
  function fetchListings() {
    if (!db) return;
    if (fetching) { again = true; return; }
    fetching = db.from('listings').select('*, listing_private(street,door,contact_name,contact_phone), listing_photos(path,position)').order('created_at', { ascending: false })
      .then(({ data, error }) => {
        if (error) { console.error('[eseti-live] hirdetések betöltése', error); return; }
        const rows = (data || []).map(fromRow), ids = new Set(rows.map((r) => r.id));
        cache = [...cache.filter((r) => pendingIds.has(r.id) && !ids.has(r.id)), ...rows];
        changed();
      })
      .finally(() => { fetching = null; if (again) { again = false; fetchListings(); } });
  }
  let refetchT = null;
  const refetchSoon = () => { clearTimeout(refetchT); refetchT = setTimeout(fetchListings, 400); };

  function chain(id, fn, failText) {
    pendingIds.add(id);
    const p = (pending[id] || Promise.resolve()).then(fn).catch((err) => {
      console.error('[eseti-live]', err);
      toast(failText || 'A mentés nem sikerült. Ellenőrizze a kapcsolatot, és próbálja újra.');
      fetchListings();
    });
    pending[id] = p;
    p.then(() => { if (pending[id] === p) { delete pending[id]; pendingIds.delete(id); } });
    return p;
  }
  const must = (r) => { if (r && r.error) throw r.error; return r; };
  const touch = (id) => db.from('listings').update({ updated_at: new Date().toISOString() }).eq('id', id);

  async function uploadPhotos(id, blobs) {
    const rec = cache.find((r) => r.id === id); if (!rec) return 0;
    const old = rec.photos || [], stamp = Date.now(), paths = [];
    if (R2) {
      const sets = await Promise.all(blobs.map(async (b) => ({ full: await encodeImage(b, 1600), thumb: await encodeImage(b, 480) })));
      const signed = blobs.length ? await r2({ action: 'sign', listingId: id, files: sets.map((x) => ({ ext: x.full.type === 'image/webp' ? 'webp' : 'jpg' })) }) : { uploads: [] };
      for (let i = 0; i < sets.length; i++) {
        const up = signed.uploads[i];
        for (const [blob, target] of [[sets[i].full, up.full], [sets[i].thumb, up.thumb]]) {
          let r;
          try { r = await fetch(target.url, { method: 'PUT', body: blob, headers: { 'Content-Type': blob.type } }); }
          catch (e) { r2({ action: 'selftest', listingId: id, client: { origin: location.origin, error: String(e), size: blob.size, type: blob.type } }).then((x) => console.error('[eseti-live] R2 önellenőrzés', x)).catch(() => {}); throw new Error('R2 feltöltés: a böngésző nem érte el (CORS vagy hálózat)'); }
          if (!r.ok) { const t = await r.text().catch(() => ''); r2({ action: 'selftest', listingId: id, client: { origin: location.origin, status: r.status, body: t.slice(0, 300), size: blob.size, type: blob.type } }).catch(() => {}); throw new Error('R2 feltöltés: ' + r.status + ' ' + t.slice(0, 200)); }
        }
        paths.push('r2:' + up.path);
      }
    } else {
      for (let i = 0; i < blobs.length; i++) {
        const path = id + '/' + stamp + '-' + i + '.jpg';
        must(await db.storage.from(BUCKET).upload(path, blobs[i], { contentType: blobs[i].type || 'image/jpeg', upsert: false }));
        paths.push(path);
      }
    }
    must(await db.from('listing_photos').delete().eq('listing_id', id));
    if (paths.length) must(await db.from('listing_photos').insert(paths.map((path, position) => ({ listing_id: id, path, position }))));
    if (old.length) await deleteFiles(id, old).catch((e) => console.warn('[eseti-live] régi fotók törlése', e));
    const cur = cache.find((r) => r.id === id);
    if (cur) { cur.photos = paths; cur.photoCount = paths.length; }
    await touch(id);
    changed();
    return paths.length;
  }

  function hook(store) {
    S = store;
    Object.assign(S, {
      live: true,
      all: () => cache.slice(),
      active: () => cache.filter((r) => (r.status || 'aktiv') === 'aktiv'),
      get: (id) => cache.find((r) => r.id === id) || localOnly[id] || null,
      byOwner: (email) => (uid && me && email && String(email).toLowerCase() === String(me.email).toLowerCase() ? cache.filter((r) => r.ownerId === uid) : []),
      add(rec) {
        // Nem-adatbázis azonosító (pl. a chat bemutató hirdetései): csak ebben a böngészőben él, a listákban nem jelenik meg.
        if (rec.id && !UUID.test(rec.id)) { localOnly[rec.id] = { status: 'aktiv', createdAt: Date.now(), ...rec }; return localOnly[rec.id]; }
        if (!uid || !me) { toast('A hirdetés feladásához be kell lépnie.'); return { ...rec, id: rec.id || 'nincs-belepve' }; }
        const id = rec.id || (crypto.randomUUID ? crypto.randomUUID() : null);
        const r = { status: 'aktiv', ...rec, id, ownerId: uid, ownerEmail: me.email, ownerRole: me.role === 'agent' ? 'agent' : 'owner', ownerSub: me.role === 'agent' ? (me.sub || 'ingatlanos') : (me.sub || 'maganszemely'), createdAt: Date.now(), photos: [], photoCount: rec.photoCount || 0 };
        cache = [r, ...cache]; changed();
        chain(id, async () => {
          must(await db.from('listings').insert({ id, owner_id: uid, ...toRow(r) }));
          must(await db.from('listing_private').insert(privRow(r)));
        }, 'A hirdetést nem sikerült elmenteni. Próbálja újra.');
        return r;
      },
      update(id, patch) {
        if (localOnly[id]) { localOnly[id] = { ...localOnly[id], ...patch }; return localOnly[id]; }
        let out = null;
        cache = cache.map((r) => (r.id === id ? (out = { ...r, ...patch, updatedAt: Date.now() }) : r));
        if (!out) return null;
        changed();
        const r = out;
        chain(id, async () => {
          must(await db.from('listings').update({ ...toRow(r), updated_at: new Date().toISOString() }).eq('id', id));
          if (r.ownerId === uid) must(await db.from('listing_private').upsert(privRow(r), { onConflict: 'listing_id' }));
        });
        return out;
      },
      remove(id) {
        if (localOnly[id]) { delete localOnly[id]; return; }
        const r = cache.find((x) => x.id === id); if (!r) return;
        cache = cache.filter((x) => x.id !== id); changed();
        chain(id, async () => {
          if (r.photos && r.photos.length) await deleteFiles(id, r.photos).catch((e) => console.warn('[eseti-live] fotók törlése', e));
          must(await db.from('listings').delete().eq('id', id));
        }, 'A hirdetést nem sikerült törölni.');
      },
      getUrls: (id) => { const r = cache.find((x) => x.id === id); return Promise.resolve(r && r.photos ? r.photos.map(publicUrl) : []); },
      getThumbUrls: (id) => { const r = cache.find((x) => x.id === id); return Promise.resolve(r && r.photos ? r.photos.map(thumbUrl) : []); },
      getPhotos: (id) => S.getUrls(id).then((urls) => Promise.all(urls.map((u) => fetch(u).then((x) => x.blob())))).catch(() => []),
      putPhotos: (id, blobs) => (localOnly[id] ? Promise.resolve() : chain(id, () => uploadPhotos(id, blobs || []), 'A fotókat nem sikerült feltölteni.')),
      deletePhotos: (id) => S.putPhotos(id, []),
      savePhotoFiles(id, items) {
        return Promise.all((items || []).map((it) => (it.blob ? Promise.resolve(it.blob) : S.compress(it.file)))).then((bl) => S.putPhotos(id, bl).then(() => bl.length));
      }
    });
    if (cache.length) setTimeout(() => emit(S.EVT), 0);
  }
  // Az eseti-store.js betöltődhet később is (pl. egy beágyazott komponensből): akkor is átvesszük.
  if (window.EsetiStore) hook(window.EsetiStore);
  else {
    let held;
    Object.defineProperty(window, 'EsetiStore', { configurable: true, enumerable: true, get: () => held, set: (v) => { held = v; if (v) hook(v); } });
  }

  /* ---------- indulás ---------- */
  window.EsetiLive = { ready, login, register, logout, refresh: () => fetchListings(), get uid() { return uid; }, get user() { return me; } };

  window.EsetiDB.client().then(async (client) => {
    db = client;
    const { data } = await db.auth.getSession();
    await applySession(data.session);
    if (!data.session || !uid) fetchListings(); // vendég: a nyilvános hirdetéseket betöltjük
    resolveReady();
    db.auth.onAuthStateChange((event, session) => {
      if (event === 'TOKEN_REFRESHED') { setGateCookie(session); return; }
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') setTimeout(() => applySession(session), 0);
    });
    db.channel('eseti-listings').on('postgres_changes', { event: '*', schema: 'public', table: 'listings' }, refetchSoon).subscribe();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refetchSoon(); });
  }).catch((e) => { console.error('[eseti-live] Supabase nem érhető el', e); resolveReady(); toast('Az adatbázis most nem érhető el. Frissítse az oldalt.'); });
})();
