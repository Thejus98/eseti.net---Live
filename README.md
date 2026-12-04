# eseti.net – élő oldal

Az eseti.net weboldal kódja, a Supabase adatbázishoz kötve.

**Élő cím:** https://www.eseti.net (az eseti.net ide irányít; tartalék: https://eseti-net-live.vercel.app). Vercel, a `main` ág minden pusholáskor automatikusan frissül. Kapcsolat-ellenőrzés: https://www.eseti.net/supabase-teszt.html

**R2 CORS:** a fotófeltöltéshez az R2 bucket CORS szabályában szerepelnie kell minden címnek, ahonnan az oldal fut (www.eseti.net, eseti.net, eseti-net-live.vercel.app).

**Hamarosan nyitunk kapu:** az élő oldalt most csak admin felhasználók látják. Mindenki más a `hamarosan.html` oldalra kerül, ahol admin belépés is van. Az ellenőrzést a `middleware.js` végzi a Vercelen, minden oldalkérés előtt (a Supabase-ben `profiles.role = 'admin'`). Kijelentkezés: `/hamarosan.html?logout`. Nyitáskor: `middleware.js`-ben `GATE_ENABLED = false`, majd push.

## Mi van itt

- **Az oldal** (`*.dc.html`, `index.html`, `support.js`): ugyanaz, mint a teszt repóban (`eseti.hu-teszt-`), a chat prototípussal együtt.
- **`supabase-config.js`**: az adatbázis címe és a nyilvános (publishable) kulcs.
- **`eseti-supabase.js`**: a Supabase kliens. Betöltés: `supabase-config.js`, majd `eseti-supabase.js`; utána `await window.EsetiDB.client()`.
- **`supabase-teszt.html`**: kapcsolat-ellenőrző oldal. Ha „Kapcsolódva” látszik, az oldal eléri az adatbázist.
- **`supabase/migrations/`**: az adatbázis szerkezete (táblák, hozzáférési szabályok, chat függvények), pontosan úgy, ahogy élesítve van.

## Élő mód (Supabase)

- **`eseti-live.js`**: a site belépése és hirdetései a Supabase-ben. Belépés/regisztráció valódi fiókkal; a hirdetések, fotók (Storage: `listing-photos`) mindenkinél ugyanazok, új hirdetés azonnal megjelenik.
- A teszt gombok (teszt fiókok, Teszt panel) élő módban rejtve vannak.
- **Fotók – Cloudflare R2:** feltöltéskor a böngésző WebP-be tömörít két méretben (nagy: 1600 px, kicsi: 480 px a kártyákhoz). A `supabase/functions/r2-photos` függvény ellenőrzi, hogy a feltöltő a hirdetés tulajdonosa (vagy admin), és csak akkor ad 10 perces feltöltési linket. A fotók közvetlenül az R2-ből töltődnek (nincs letöltési díj).
  - Bekapcsolás: R2 titkok a Supabase-ben (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`) + az `r2PublicUrl` a `supabase-config.js`-ben. Amíg üres, a fotók a Supabase Storage-ba mennek.
- **Design szinkron:** a Live design fájljait bemásolás után futtasd: `node scripts/prepare-live.mjs` (logók + élő mód betöltése minden oldalba).
- A chat még a böngészőben fut (prototípus); a következő lépés az átkötése.

## Állapot (2026. december 4.)

- Az adatbázis él: felhasználók, hirdetések, chat, jelzések, napló, élő üzenetküldés (Realtime).
- A belépés és a hirdetések (fotókkal) a Supabase-ben vannak (`eseti-live.js`). A chat még a böngészőben fut (`eseti-chat.js`); ez a következő lépés.
- Az elérhetőség-szűrés (telefonszám, e-mail elrejtése) most a böngészőben fut, később Edge Function veszi át.
- Az adatbázis most Deján Supabase fiókjában van; később a céges fiókba költözik (új projekt + a `supabase/migrations` futtatása + a `supabase-config.js` cseréje).

## Biztonság

- A **publishable kulcs nyilvános**, a böngészőbe való. A védelmet az adatbázis szabályai adják: telefonszámot, e-mailt és pontos címet csak a tulajdonosa lát, más csak akkor, ha ő megosztja a chatben.
- A **service_role kulcs titkos**. Soha ne kerüljön ebbe a repóba, a kódba vagy chatbe.
- Ez a repó **nyilvános**. Ha nem akarjátok, hogy bárki lássa a kódot, állítsátok privátra a GitHub beállításokban.
