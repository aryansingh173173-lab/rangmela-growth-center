// Local development server: serves the static app and the two /api routes, like Vercel does.
// Usage: GEMINI_API_KEY=... SUPABASE_URL=... SUPABASE_ANON_KEY=... node server.js   → http://localhost:3000
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import chat from './api/chat.js';
import config from './api/config.js';

const ROOT = new URL('.', import.meta.url).pathname;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };

function wrap(res) {
  res.status = c => { res.statusCode = c; return res; };
  res.json = o => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); return res; };
  return res;
}

http.createServer(async (req, res) => {
  wrap(res);
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/chat' || url.pathname === '/api/config') {
    let body = '';
    for await (const c of req) body += c;
    req.body = body ? JSON.parse(body) : {};
    return (url.pathname === '/api/chat' ? chat : config)(req, res);
  }
  const p = normalize(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^(\.\.[/\\])+/, '');
  try {
    const data = await readFile(join(ROOT, p));
    res.setHeader('Content-Type', TYPES[extname(p)] || 'application/octet-stream');
    res.end(data);
  } catch { res.statusCode = 404; res.end('Not found'); }
}).listen(process.env.PORT || 3000, () => console.log('Rangmela Growth Center on http://localhost:' + (process.env.PORT || 3000)));
