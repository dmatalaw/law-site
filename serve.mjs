// serve.mjs — שרת תצוגה מקומי לבדיקה (לא לפרודקשן).  הרצה: node serve.mjs [port]
// מגיש את dist/, מחיל את כותרות האבטחה מ-dist/_headers, ומדמה שליחת טופס (POST → /thank-you/).
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = join(dirname(fileURLToPath(import.meta.url)), 'dist');
const PORT = Number(process.argv[2] || process.env.PORT || 4321);
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json' };

// global headers from _headers ("/*" block), minus HSTS/upgrade on plain http localhost
const globalHeaders = {};
const hdr = readFileSync(join(DIST, '_headers'), 'utf8').split(/\r?\n/);
let inGlobal = false;
for (const line of hdr) {
  if (/^\S/.test(line)) inGlobal = line.trim() === '/*';
  else if (inGlobal && line.includes(':')) {
    const i = line.indexOf(':');
    globalHeaders[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
}
delete globalHeaders['Strict-Transport-Security'];
globalHeaders['Content-Security-Policy'] = globalHeaders['Content-Security-Policy'].replace('; upgrade-insecure-requests', '');

createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'POST') { req.resume(); res.writeHead(303, { Location: '/thank-you/' }); return res.end(); }
  let p = join(DIST, decodeURIComponent(url.pathname));
  if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html');
  let status = 200;
  if (!existsSync(p)) { p = join(DIST, '404.html'); status = 404; }
  res.writeHead(status, { 'Content-Type': TYPES[extname(p)] || 'application/octet-stream', ...globalHeaders });
  res.end(readFileSync(p));
}).listen(PORT, () => console.log(`Preview: http://localhost:${PORT}`));
