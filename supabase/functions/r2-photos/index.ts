// eseti.net – hirdetésfotók a Cloudflare R2-ben.
// A böngésző nem kap R2 kulcsot: ez a függvény ellenőrzi, hogy a hívó a hirdetés tulajdonosa (vagy admin),
// és csak akkor ad rövid lejáratú (10 perces) feltöltési linket, illetve töröl a hirdetés mappájából.
//
// Titkok (Supabase → Edge Functions → Secrets): R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET
//
// POST { action: 'sign', listingId, files: [{ ext: 'webp' | 'jpg' }] }
//   → { uploads: [{ path, full: {url}, thumb: {url} }] }   path = "listings/<id>/<stamp>-<i>.<ext>", a kicsi "-thumb" utótagot kap
// POST { action: 'delete', listingId, paths: [...] }  → { deleted: n }
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';
import { AwsClient } from 'npm:aws4fetch@1.0.20';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const thumbOf = (path: string) => path.replace(/\.(webp|jpg)$/, '-thumb.$1');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'POST kell' });

  const env = (k: string) => Deno.env.get(k) || '';
  const account = env('R2_ACCOUNT_ID'), bucket = env('R2_BUCKET');
  if (!account || !bucket || !env('R2_ACCESS_KEY_ID') || !env('R2_SECRET_ACCESS_KEY')) return json(500, { error: 'Az R2 nincs beállítva (hiányzó titkok).' });

  // A hívó saját tokenjével kérdezünk: így a sor-szintű szabályok (RLS) is érvényesek.
  const auth = req.headers.get('Authorization') || '';
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: auth } } });
  const { data: u } = await db.auth.getUser(auth.replace(/^Bearer\s+/i, ''));
  if (!u?.user) return json(401, { error: 'Nincs bejelentkezve.' });

  let body: { action?: string; listingId?: string; files?: { ext?: string }[]; paths?: string[]; client?: unknown };
  try { body = await req.json(); } catch { return json(400, { error: 'Hibás kérés.' }); }
  const id = String(body.listingId || '');
  if (!UUID.test(id)) return json(400, { error: 'Hibás hirdetés azonosító.' });

  const { data: listing } = await db.from('listings').select('id, owner_id').eq('id', id).maybeSingle();
  const { data: admin } = await db.rpc('is_admin');
  if (!listing || (listing.owner_id !== u.user.id && admin !== true)) return json(403, { error: 'Ehhez a hirdetéshez nincs jogosultsága.' });

  const r2 = new AwsClient({ accessKeyId: env('R2_ACCESS_KEY_ID'), secretAccessKey: env('R2_SECRET_ACCESS_KEY'), service: 's3', region: 'auto' });
  const base = `https://${account}.r2.cloudflarestorage.com/${bucket}/`;
  const objectUrl = (path: string) => base + path.split('/').map(encodeURIComponent).join('/');
  const presign = async (path: string) => {
    const url = new URL(objectUrl(path));
    url.searchParams.set('X-Amz-Expires', '600');
    const signed = await r2.sign(new Request(url, { method: 'PUT' }), { aws: { signQuery: true } });
    return signed.url;
  };

  if (body.action === 'sign') {
    const files = (body.files || []).slice(0, 30);
    const stamp = Date.now();
    const uploads = await Promise.all(files.map(async (f, i) => {
      const ext = f.ext === 'jpg' ? 'jpg' : 'webp';
      const path = `listings/${id}/${stamp}-${i}.${ext}`;
      return { path, full: { url: await presign(path) }, thumb: { url: await presign(thumbOf(path)) } };
    }));
    return json(200, { uploads });
  }

  if (body.action === 'delete') {
    const prefix = `listings/${id}/`;
    const paths = (body.paths || []).filter((p) => typeof p === 'string' && p.startsWith(prefix) && !p.includes('..')).slice(0, 60);
    let deleted = 0;
    for (const p of paths) {
      for (const key of [p, thumbOf(p)]) {
        const r = await r2.fetch(objectUrl(key), { method: 'DELETE' });
        if (r.ok || r.status === 404) deleted++;
      }
    }
    return json(200, { deleted });
  }

  // Hibakereséshez: a szerverről próbál írni az R2-be, és naplózza az eredményt (titkokat nem ír ki).
  if (body.action === 'selftest') {
    const key = `listings/${id}/_selftest.txt`, out: Record<string, unknown> = { account: account.slice(0, 4) + '…' + account.slice(-4), accountLen: account.length, bucket, keyIdLen: env('R2_ACCESS_KEY_ID').length, secretLen: env('R2_SECRET_ACCESS_KEY').length };
    const short = async (r: Response) => ({ status: r.status, body: (await r.text()).slice(0, 300), acao: r.headers.get('access-control-allow-origin') });
    try { out.headerSignedPut = await short(await r2.fetch(objectUrl(key), { method: 'PUT', body: 'ok', headers: { 'Content-Type': 'text/plain' } })); } catch (e) { out.headerSignedPut = String(e); }
    try { const u = await presign(key); out.presignedPut = await short(await fetch(u, { method: 'PUT', body: 'ok', headers: { 'Content-Type': 'text/plain' } })); } catch (e) { out.presignedPut = String(e); }
    try { const u = await presign(key); out.preflight = await short(await fetch(u, { method: 'OPTIONS', headers: { Origin: 'https://eseti-net-live.vercel.app', 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'content-type' } })); } catch (e) { out.preflight = String(e); }
    try { await r2.fetch(objectUrl(key), { method: 'DELETE' }); } catch (_) { /* */ }
    out.client = body.client || null;
    console.log('R2 SELFTEST ' + JSON.stringify(out));
    return json(200, out);
  }

  return json(400, { error: 'Ismeretlen művelet.' });
});
