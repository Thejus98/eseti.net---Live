/* eseti.net – Supabase kliens. A supabase-config.js után töltsd be.
   Használat: const db = await window.EsetiDB.client();  majd  db.rpc('send_message', {...})
   A beszélgetések, kérések és megosztások csak a szerveroldali függvényeken (rpc) keresztül írhatók. */
(function () {
  if (window.EsetiDB) return;
  const cfg = window.ESETI_SUPABASE || {};
  const SDK = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';
  let ready = null;

  function client() {
    if (ready) return ready;
    ready = new Promise((resolve, reject) => {
      if (window.supabase && window.supabase.createClient) return resolve();
      const s = document.createElement('script');
      s.src = SDK;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('A Supabase kliens nem töltődött be.'));
      document.head.appendChild(s);
    }).then(() => {
      if (!cfg.url || !cfg.key) throw new Error('Hiányzik a supabase-config.js.');
      return window.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true } });
    });
    return ready;
  }

  async function check() {
    try {
      const db = await client();
      const { count, error } = await db.from('listings').select('id', { count: 'exact', head: true });
      if (error) return { ok: false, error: error.message };
      return { ok: true, listings: count || 0 };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  window.EsetiDB = { client, check, config: { url: cfg.url, project: cfg.project } };
})();
