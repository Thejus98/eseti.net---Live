// A Live design fájljait élesre készíti. Futtatás a repó gyökerében:  node scripts/prepare-live.mjs
// Többször is futtatható (nem duplikál):
//  1) a design logó-hivatkozásait (/_blob/…) a repó saját logó fájljaira cseréli,
//  2) minden oldalba betölti a Supabase élő módot (supabase-config.js, eseti-supabase.js, eseti-live.js),
//  3) minden oldalhoz hozzáadja a böngészőfül ikont (favicon).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const LOGOS = {
  '/_blob/7600d69d9ccdb1a00985e0170cd61878': 'assets/eseti-logo-dark.svg',
  '/_blob/19b77d579edb4431e8fd99457f1d6799': 'assets/eseti-logo-light.svg'
};
const LIVE = '<script src="./supabase-config.js"></script>\n<script src="./eseti-supabase.js"></script>\n<script src="./eseti-live.js"></script>';
const ICON = '<link rel="icon" href="/favicon.ico" sizes="32x32">\n<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">\n<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">';
const files = readdirSync('.').filter((f) => f.endsWith('.dc.html') || f === 'Admin megyeterkep.html' || f.endsWith('.js'));
let changed = 0, missing = [];

for (const f of files) {
  let s = readFileSync(f, 'utf8'); const before = s;
  for (const [blob, path] of Object.entries(LOGOS)) s = s.split(blob).join(path);
  if (f.endsWith('.dc.html') && !s.includes('./eseti-live.js')) {
    const store = '<script src="./eseti-store.js"></script>', support = '<script src="./support.js"></script>';
    if (s.includes(store)) s = s.replace(store, store + '\n' + LIVE);
    else if (s.includes(support)) s = s.replace(support, support + '\n' + LIVE);
    else missing.push(f);
  }
  if (f.endsWith('.dc.html') && !s.includes('favicon.svg')) s = s.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n' + ICON);
  if (s.includes('/_blob/')) missing.push(f + ' (ismeretlen /_blob/ kép)');
  if (s !== before) { writeFileSync(f, s); changed++; }
}
console.log(`Kész: ${changed} fájl frissítve.`);
if (missing.length) { console.error('Figyelem, kézzel kell megnézni:\n  ' + missing.join('\n  ')); process.exitCode = 1; }
