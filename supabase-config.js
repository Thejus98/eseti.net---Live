/* eseti.net – Supabase kapcsolat beállításai.
   A publishable kulcs nyilvános, a böngészőbe való: a hozzáférést az adatbázis szabályai (RLS) védik.
   A service_role (titkos) kulcs SOHA nem kerülhet ide, a repóba vagy chatbe. */
window.ESETI_SUPABASE = {
  url: 'https://cutbknkfhuuzkxtlurro.supabase.co',
  key: 'sb_publishable_WsJ0MntG2TtuJ_PJ3rLeGw_wGrD-iJj',
  project: 'eseti (teszt adatbázis, később céges fiókba költözik)',
  // Cloudflare R2 nyilvános címe a hirdetésfotókhoz (pl. https://pub-xxxx.r2.dev vagy https://kepek.eseti.net).
  // Üresen hagyva a fotók a Supabase Storage-ba kerülnek.
  r2PublicUrl: 'https://pub-168876b8bbf54f23a6dc3a2af7b9e7b7.r2.dev'
};
