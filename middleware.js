/* eseti.net – „Hamarosan nyitunk” kapu.
   Minden oldal kérése előtt lefut a Vercelen. Csak az admin felhasználók jutnak tovább:
   a böngésző az `eseti_admin` sütiben küldi a Supabase belépési tokent, ezt itt a Supabase-zel
   ellenőrizzük (is_admin). Mindenki más a hamarosan.html oldalra kerül.
   A kapu kikapcsolása: GATE_ENABLED = false, majd push. */

const GATE_ENABLED = true;
const SUPABASE_URL = 'https://cutbknkfhuuzkxtlurro.supabase.co';
const SUPABASE_KEY = 'sb_publishable_WsJ0MntG2TtuJ_PJ3rLeGw_wGrD-iJj';
const COOKIE = 'eseti_admin';

// A belépő oldal és ami kell neki (logó, Supabase kliens) mindig elérhető.
export const config = {
  matcher: ['/((?!hamarosan\\.html|assets/|supabase-config\\.js|eseti-supabase\\.js|favicon\\.ico|robots\\.txt).*)']
};

const pass = () => new Response(null, { headers: { 'x-middleware-next': '1' } });

function readCookie(request, name) {
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > -1 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}

async function isAdmin(token) {
  if (!token) return false;
  try {
    const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/is_admin', {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: '{}'
    });
    if (!r.ok) return false;
    return (await r.json()) === true;
  } catch (e) {
    return false;
  }
}

export default async function middleware(request) {
  if (!GATE_ENABLED) return pass();
  if (await isAdmin(readCookie(request, COOKIE))) return pass();
  const url = new URL(request.url);
  const back = url.pathname + url.search;
  const to = '/hamarosan.html' + (back && back !== '/' ? '?next=' + encodeURIComponent(back) : '');
  return new Response(null, {
    status: 302,
    headers: {
      Location: to,
      'Cache-Control': 'no-store',
      // Lejárt vagy nem admin token: töröljük, hogy a belépő oldal újat kérjen.
      ...(readCookie(request, COOKIE) ? { 'Set-Cookie': COOKIE + '=; Path=/; Max-Age=0; Secure; SameSite=Lax' } : {})
    }
  });
}
