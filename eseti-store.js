/* eseti.net – közös hirdetés-tár (böngészőben): adatok localStorage-ben, fotók IndexedDB-ben. */
(function () {
  if (window.EsetiStore) return;
  const LKEY = 'eseti-listings', EVT = 'eseti-listings-change';
  const TYPE_NAMES = { lakas: 'lakás', haz: 'ház', telek: 'telek', uzlet: 'üzlethelyiség' };
  const fmt = (v) => v === 0 || v ? String(v).replace(/\D/g, '').replace(/\B(?=(\d{3})+(?!\d))/g, ' ') : '';
  const num = (v) => { const n = parseInt(String(v || '').replace(/\D/g, ''), 10); return isNaN(n) ? 0 : n; };
  const cap = (s) => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;

  function read() {
    let v = null; try { v = JSON.parse(localStorage.getItem(LKEY) || 'null'); } catch (e) {}
    if (!Array.isArray(v)) return [];
    const clean = v.filter((x) => x && x.ownerEmail && x.type);
    if (clean.length !== v.length) write(clean, true);
    return clean;
  }
  function write(list, silent) {
    try { localStorage.setItem(LKEY, JSON.stringify(list)); } catch (e) {}
    if (!silent) window.dispatchEvent(new CustomEvent(EVT));
  }
  const newId = () => 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  function location(r) {
    if (r.megye === 'Budapest') return 'Budapest' + (r.kerulet ? ', ' + r.kerulet + ' kerület' : '');
    return [r.city || '', r.megye ? r.megye + ' megye' : ''].filter(Boolean).join(', ') || 'Település még nincs megadva';
  }
  function address(r) {
    const street = [r.street, r.door].filter(Boolean).join(' ');
    if (r.megye === 'Budapest') return ['Budapest' + (r.kerulet ? ' ' + r.kerulet + ' kerület' : ''), street].filter(Boolean).join(', ');
    return [r.city, street].filter(Boolean).join(', ');
  }
  function priceText(r) { return r.price ? fmt(r.price) + (r.deal === 'kiado' ? ' Ft/hó' : ' Ft') : 'Ár még nincs megadva'; }
  function floorText(e) { return e ? e + (/\d\.$/.test(e) ? ' emelet' : '') : ''; }
  function facts(r) {
    if (r.type === 'telek') return `${fmt(r.plot || r.area) || '–'} m² telekterület`;
    return [`${fmt(r.area) || '–'} m²`, r.rooms ? `${r.rooms}${r.rooms >= 6 ? '+' : ''} szoba` : '', r.type === 'haz' && r.plot ? `${fmt(r.plot)} m² telek` : '', floorText(r.adv && r.adv.emelet)].filter(Boolean).join(' · ');
  }
  function commission(r) {
    if (r.ownerRole === 'agent') return (fmt(r.coopFee) ? fmt(r.coopFee) + ' Ft' : 'még nincs megadva');
    if (r.deal === 'kiado') return '1 havi bérleti díj';
    return r.ownerSub === 'befekteto' ? '2% + ÁFA' : '3% + ÁFA';
  }
  function card(r) {
    if (!r) return null;
    return {
      id: r.id, deal: r.deal, type: r.type, megye: r.megye,
      typeTag: `${r.deal === 'kiado' ? 'Kiadó' : 'Eladó'} ${TYPE_NAMES[r.type] || ''}`,
      price: priceText(r), priceNum: num(r.price), area: num(r.type === 'telek' ? (r.plot || r.area) : r.area), rooms: r.rooms || 0,
      location: location(r), facts: facts(r), photos: Math.max(1, r.photoCount || 0), photoCount: r.photoCount || 0,
      commission: commission(r), byAgent: r.ownerRole === 'agent', coopFee: num(r.coopFee), address: address(r), owner: r.ownerName || '', phone: r.ownerPhone || '', email: r.ownerEmail || '',
      status: r.status || 'aktiv', turbo: !!r.turbo, createdAt: r.createdAt || 0
    };
  }
  function title(r) {
    const t = TYPE_NAMES[r.type] || 'ingatlan';
    if (r.type === 'telek') return `${cap(r.adv && r.adv.telektipus ? r.adv.telektipus + ' telek' : 'telek')}${r.plot || r.area ? ', ' + fmt(r.plot || r.area) + ' m²' : ''}`;
    return `${r.rooms ? r.rooms + (r.rooms >= 6 ? '+' : '') + ' szobás ' : ''}${r.rooms ? t : cap(t)}${r.area ? ', ' + fmt(r.area) + ' m²' : ''}`;
  }

  /* ---------- fotók: IndexedDB ---------- */
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      try {
        const rq = indexedDB.open('eseti-photos', 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore('photos');
        rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
      } catch (e) { rej(e); }
    });
    return dbp;
  }
  function tx(mode, fn) {
    return db().then((d) => new Promise((res, rej) => {
      const t = d.transaction('photos', mode), st = t.objectStore('photos'); let out;
      const r = fn(st); if (r) r.onsuccess = () => { out = r.result; };
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error);
    })).catch(() => undefined);
  }
  const urlCache = {};
  function putPhotos(id, blobs) { delete urlCache[id]; return tx('readwrite', (st) => st.put(blobs || [], id)); }
  function getPhotos(id) { return tx('readonly', (st) => st.get(id)).then((v) => v || []); }
  function deletePhotos(id) { delete urlCache[id]; return tx('readwrite', (st) => st.delete(id)); }
  function getUrls(id) {
    if (urlCache[id]) return Promise.resolve(urlCache[id]);
    return getPhotos(id).then((bl) => { const u = bl.map((b) => URL.createObjectURL(b)); urlCache[id] = u; return u; });
  }
  function compress(file, max) {
    max = max || 1600;
    return new Promise((res) => {
      const img = new Image(), u = URL.createObjectURL(file);
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
        c.toBlob((b) => res(b || file), 'image/jpeg', 0.82);
      };
      img.onerror = () => { URL.revokeObjectURL(u); res(file); };
      img.src = u;
    });
  }

  /* ---------- felhasználók (teszt) ---------- */
  const UKEY = 'eseti-users', DKEY = 'eseti-users-deleted';
  let SEEDS = [];
  const uread = () => { try { const v = JSON.parse(localStorage.getItem(UKEY) || 'null'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  const uwrite = (l) => { try { localStorage.setItem(UKEY, JSON.stringify(l)); } catch (e) {} window.dispatchEvent(new CustomEvent('eseti-users-change')); };
  const deleted = () => { try { return JSON.parse(localStorage.getItem(DKEY) || '[]'); } catch (e) { return []; } };
  const low = (s) => String(s || '').trim().toLowerCase();
  const Users = {
    seed(list, pw) { SEEDS = list.map((u) => ({ ...u, uid: u.uid || u.email, password: u.password || pw, seed: true })); },
    all() { const d = deleted(), own = uread(); const ids = new Set(own.map((u) => u.uid)); return [...SEEDS.filter((u) => !d.includes(u.uid) && !ids.has(u.uid)), ...own]; },
    find(email) { return Users.all().find((u) => low(u.email) === low(email)) || null; },
    login(email, pw) { const u = Users.find(email); return u && u.password === pw ? u : null; },
    exists(email) { return !!Users.find(email); },
    upsert(u) { const own = uread().filter((x) => x.uid !== u.uid); own.push(u); uwrite(own); return u; },
    register(auth, pw) { const u = { ...auth, uid: 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), password: pw, createdAt: Date.now() }; Users.upsert(u); const { password, ...pub } = u; return pub; },
    remove(uid, email) {
      const u = Users.all().find((x) => x.uid === uid) || { uid, email, seed: true };
      uwrite(uread().filter((x) => x.uid !== uid));
      if (u.seed) { const d = deleted(); d.push(uid); try { localStorage.setItem(DKEY, JSON.stringify(d)); } catch (e) {} }
      read().filter((r) => low(r.ownerEmail) === low(u.email)).forEach((r) => window.EsetiStore.remove(r.id));
      let a = null; try { a = JSON.parse(localStorage.getItem('eseti-auth') || 'null'); } catch (e) {}
      if (a && (a.uid === uid || low(a.email) === low(u.email))) { try { localStorage.removeItem('eseti-auth'); } catch (e) {} window.dispatchEvent(new CustomEvent('eseti-auth-change')); }
    },
    restoreSeeds() { try { localStorage.removeItem(DKEY); } catch (e) {} window.dispatchEvent(new CustomEvent('eseti-users-change')); },
    genEmail(role) { return `teszt-${role === 'agent' ? 'ingatlanos' : 'tulajdonos'}-${Math.random().toString(36).slice(2, 7)}@teszt.hu`; }
  };
  window.addEventListener('eseti-auth-change', () => {
    let a = null; try { a = JSON.parse(localStorage.getItem('eseti-auth') || 'null'); } catch (e) {}
    if (!a || !a.uid) return;
    const cur = Users.all().find((x) => x.uid === a.uid); if (!cur) return;
    Users.upsert({ ...cur, ...a, password: cur.password, seed: cur.seed });
  });
  window.EsetiUsers = Users;

  /* ---------- mentett keresések (böngészőben, felhasználónként) ---------- */
  const QKEY = 'eseti-saved-searches', QEVT = 'eseti-searches-change';
  const qread = () => { try { const v = JSON.parse(localStorage.getItem(QKEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  const qwrite = (l) => { try { localStorage.setItem(QKEY, JSON.stringify(l)); } catch (e) {} window.dispatchEvent(new CustomEvent(QEVT)); };
  const qnum = (v) => v ? parseInt(String(v).replace(/\D/g, ''), 10) : null;
  function qmatch(l, f) {
    if (!f) return true;
    if (f.deal && l.deal !== f.deal) return false;
    if (f.type && l.type !== f.type) return false;
    if (f.megye && l.megye !== f.megye) return false;
    if (f.city && !l.location.toLowerCase().includes(f.city.trim().toLowerCase())) return false;
    const pMin = qnum(f.priceMin), pMax = qnum(f.priceMax), aMin = qnum(f.areaMin), aMax = qnum(f.areaMax);
    if (pMin != null && l.priceNum < pMin) return false;
    if (pMax != null && l.priceNum > pMax) return false;
    if (aMin != null && l.area < aMin) return false;
    if (aMax != null && l.area > aMax) return false;
    if (f.rooms && l.type !== 'telek' && l.rooms < f.rooms) return false;
    if (f.comm) {
      if (l.turbo && !f.comm.turbo) return false;
      if (l.deal !== 'kiado' && !l.byAgent) { const inv = l.commission === '2% + ÁFA'; if (inv ? !f.comm.c2 : !f.comm.c3) return false; }
    }
    return true;
  }
  function describe(f) {
    if (!f) return 'Minden hirdetés';
    const parts = [];
    const kind = [f.deal === 'kiado' ? 'Kiadó' : f.deal === 'elado' ? 'Eladó' : '', f.type ? TYPE_NAMES[f.type] : 'ingatlan'].filter(Boolean).join(' ');
    parts.push(cap(kind));
    if (f.city) parts.push(f.city.trim()); else if (f.megye) parts.push(f.megye === 'Budapest' ? 'Budapest' : f.megye + ' megye');
    const pMin = qnum(f.priceMin), pMax = qnum(f.priceMax);
    if (pMin && pMax) parts.push(`${fmt(pMin)}–${fmt(pMax)} Ft`); else if (pMax) parts.push(`max. ${fmt(pMax)} Ft`); else if (pMin) parts.push(`min. ${fmt(pMin)} Ft`);
    const aMin = qnum(f.areaMin); if (aMin) parts.push(`min. ${aMin} m²`);
    if (f.rooms) parts.push(`${f.rooms}+ szoba`);
    return parts.join(' · ');
  }
  window.EsetiSearches = {
    EVT: QEVT, match: qmatch, describe,
    mine: (email) => qread().filter((q) => email && q.owner === email),
    get: (id) => qread().find((q) => q.id === id) || null,
    findSame: (email, f) => qread().find((q) => q.owner === email && JSON.stringify(q.filters) === JSON.stringify(f)) || null,
    add(email, f) { const q = { id: 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), owner: email, filters: f, label: describe(f), createdAt: Date.now(), seenAt: Date.now() }; qwrite([...qread(), q]); return q; },
    remove(id) { qwrite(qread().filter((q) => q.id !== id)); },
    markSeen(id) { qwrite(qread().map((q) => q.id === id ? { ...q, seenAt: Date.now() } : q)); },
    counts(q) {
      const all = (window.EsetiStore ? window.EsetiStore.active() : []).map((r) => ({ ...window.EsetiStore.card(r), createdAt: r.createdAt || 0 })).filter((l) => qmatch(l, q.filters));
      return { total: all.length, fresh: all.filter((l) => l.createdAt > (q.seenAt || 0)).length };
    }
  };

  window.EsetiStore = {
    EVT, TYPE_NAMES, fmt, num,
    all: read,
    active: () => read().filter((r) => (r.status || 'aktiv') === 'aktiv'),
    get: (id) => read().find((r) => r.id === id) || null,
    byOwner: (email) => read().filter((r) => email && r.ownerEmail === email),
    add(rec) { const r = { status: 'aktiv', createdAt: Date.now(), ...rec, id: rec.id || newId() }; write([...read(), r]); return r; },
    update(id, patch) { let out = null; write(read().map((r) => r.id === id ? (out = { ...r, ...patch, updatedAt: Date.now() }) : r)); return out; },
    remove(id) { write(read().filter((r) => r.id !== id)); deletePhotos(id); },
    newId, card, title, location, address, priceText, facts, commission, floorText,
    putPhotos, getPhotos, getUrls, deletePhotos, compress,
    savePhotoFiles(id, items) { // items: [{blob}|{file}] in order
      return Promise.all(items.map((it) => it.blob ? Promise.resolve(it.blob) : compress(it.file))).then((bl) => putPhotos(id, bl).then(() => bl.length));
    }
  };
})();
