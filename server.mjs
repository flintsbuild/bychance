import http from 'node:http';
import {createHash, randomBytes} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile, realpath, stat} from 'node:fs/promises';
import {dirname, extname, join, relative, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {act, discoveryScore, enterRoom, fail, freshRoom, generateCode, readRoom} from './room-engine.js';

const root = dirname(fileURLToPath(import.meta.url));
const rooms = new Map();
const pairs = new Map();
const lifetime = 24 * 60 * 60 * 1000;
const codePattern = /^[A-Z2-9]{8}$/;
const pairPattern = /^[A-Za-z0-9_-]{12,128}$/;
const pitchPages = new Map([['/pitch','pitch/index.html'],['/pitch/maya','pitch/maya.html'],['/pitch/leo','pitch/leo.html']]);
const types = {
  '.pdf':'application/pdf', '.pptx':'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.gif':'image/gif',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.avif': 'image/avif',
  '.webmanifest': 'application/manifest+json',
};

function sendJson(res, status, object) {
  res.writeHead(status, {'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end(JSON.stringify(object));
}

async function readBody(req) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 260_000) fail(413, 'Request too large.');
    chunks.push(chunk);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch { fail(400, 'Expected a JSON object.'); }
}

const tokenHash = token => createHash('sha256').update(token).digest('hex');
function newRoom() {
  if (rooms.size >= 3000) fail(503, 'Demo rooms are full. Please try again later.');
  let code;
  do { code = generateCode(); } while (rooms.has(code));
  return freshRoom(code);
}

function findDiscoveryRoom(token, profile) {
  const previousPeers = new Set();
  for (const room of rooms.values()) {
    if (!room.discovery) continue;
    const me = Object.values(room.seats).find(member => member?.token === token);
    if (!me) continue;
    const {snapshot} = readRoom(room, token);
    if (!['passed', 'closed', 'ended'].includes(snapshot.phase)) return room;
    const peer = room.seats[me.seat === 'a' ? 'b' : 'a'];
    if (peer) previousPeers.add(peer.token);
  }
  // Map insertion order keeps the longest waiting person first on equal scores.
  let best = null;
  let bestScore = -1;
  for (const room of rooms.values()) {
    if (previousPeers.has(room.seats.a?.token)) continue;
    const score = discoveryScore(room, profile);
    if (score > bestScore) {
      best = room;
      bestScore = score;
    }
  }
  if (best) return best;
  const room = newRoom();
  room.discovery = true;
  return room;
}

async function publicConfig() {
  if (process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY) {
    return {backend:'supabase', url: process.env.SUPABASE_URL, key: process.env.SUPABASE_ANON_KEY, vapidPublicKey:process.env.VAPID_PUBLIC_KEY || ''};
  }
  try {
    const config = JSON.parse(await readFile('/tmp/by-chance-supabase-public.json', 'utf8'));
    return {backend:config.url && config.key ? 'supabase' : 'demo', url: config.url || '', key: config.key || '', vapidPublicKey:process.env.VAPID_PUBLIC_KEY || config.vapidPublicKey || ''};
  } catch { return {backend:'demo', url: '', key: ''}; }
}

async function api(req, res, url) {
  if (url.pathname === '/api/config' && req.method === 'GET') {
    return sendJson(res, 200, await publicConfig());
  }
  const [, , group, id, action] = url.pathname.split('/');
  if (url.pathname.split('/').length > 5) fail(404, 'Unknown request.');
  const isPost = req.method === 'POST';
  const bearer = (req.headers.authorization || '').match(/^Bearer ([A-Za-z0-9_-]{30,180})$/)?.[1];
  const token = bearer || randomBytes(32).toString('base64url');
  const hash = tokenHash(token);
  const body = isPost ? await readBody(req) : {};
  if (url.pathname === '/api/matchmaker' && isPost) {
    if (!bearer) fail(401, 'A matching session is required.');
    const room = findDiscoveryRoom(hash, body.profile);
    const snapshot = enterRoom(room, hash, body.profile);
    rooms.set(room.code, room);
    return sendJson(res, 200, {code:room.code, token, snapshot});
  }
  if (group === 'pairs' && isPost && pairPattern.test(id) && ['a','b'].includes(action)) {
    let room = rooms.get(pairs.get(id));
    if (!room) room = newRoom();
    const snapshot = enterRoom(room, hash, body.profile, action);
    rooms.set(room.code, room);
    pairs.set(id, room.code);
    return sendJson(res, 200, {code: room.code, token, snapshot});
  }
  if (group !== 'rooms') fail(404, 'Unknown request.');
  if (isPost && !id) {
    const room = newRoom();
    const snapshot = enterRoom(room, hash, body.profile);
    rooms.set(room.code, room);
    return sendJson(res, 201, {code: room.code, token, snapshot});
  }
  const room = codePattern.test(id || '') && rooms.get(id);
  if (!room) fail(404, 'Room not found. Check your invite.');
  if (isPost && action === 'join') {
    if (room.discovery) fail(403, 'Use discovery to meet someone.');
    const snapshot = enterRoom(room, hash, body.profile);
    return sendJson(res, 200, {code: room.code, token, snapshot});
  }
  if (!bearer) fail(401, 'Reopen your room to reconnect.');
  if (req.method === 'GET' && !action) {
    const after = Math.max(0, Number(url.searchParams.get('after')) || 0);
    return sendJson(res, 200, readRoom(room, hash, after));
  }
  if (isPost && action) return sendJson(res, 200, act(room, hash, action, body));
  fail(405, 'Method not allowed.');
}

function proxyOptions(req, url) {
  if (!/^\/supabase\/(auth|rest|realtime)\/v1(?:\/|$)/.test(url.pathname)) fail(404, 'Unknown Supabase endpoint.');
  const headers = {...req.headers, host:'127.0.0.1:54321'};
  return {
    host: '127.0.0.1', port: 54321, method: req.method, headers,
    path: url.pathname.slice('/supabase'.length) + url.search,
  };
}

async function serveFile(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') fail(405, 'Method not allowed.');
  const file = url.pathname === '/' ? 'index.html' : pitchPages.get(url.pathname.replace(/\/$/,'')) || decodeURIComponent(url.pathname).slice(1);
  const parts = file.split('/');
  const ext = extname(file).toLowerCase();
  const allowed = parts.length === 1 ? (file === 'index.html' || ['favicon.svg','favicon.ico'].includes(file) || ['.js','.css','.webmanifest'].includes(ext))
    : ['assets','vendor','fonts','images','public','pitch'].includes(parts[0]);
  if (!allowed || !types[ext] || parts.some(p => !p || p.startsWith('.') || p.includes('\\'))) fail(404, 'File not found.');
  const source = await realpath(join(root, file)).catch(() => fail(404, 'File not found.'));
  if (relative(root,source).split(sep)[0] === '..') fail(404, 'File not found.');
  const info = await stat(source);
  if (!info.isFile()) fail(404, 'File not found.');
  res.writeHead(200, {'Content-Type':types[ext], 'Content-Length': info.size, 'Cache-Control':'no-cache', 'X-Content-Type-Options':'nosniff'});
  if (req.method === 'HEAD') res.end();
  else createReadStream(source).on('error', () => res.destroy()).pipe(res);
}

const server = http.createServer(async (req,res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/supabase/')) {
      const upstream = http.request(proxyOptions(req,url), reply => {
        res.writeHead(reply.statusCode,reply.headers);
        reply.pipe(res);
      });
      upstream.on('error', () => {
        if (!res.headersSent) sendJson(res, 502, {error:'Supabase is reconnecting.'});
        else res.destroy();
      });
      req.pipe(upstream);
    } else if (url.pathname.startsWith('/api/')) {
      await api(req, res, url);
    } else {
      await serveFile(req, res, url);
    }
  } catch (error) {
    sendJson(res, error.status || 500, {error: error.status ? error.message : 'The server could not complete this request.'});
  }
});
server.on('upgrade', (req, socket, head) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const upstream = http.request(proxyOptions(req,url));
    upstream.on('upgrade', (reply, target, upstreamHead) => {
      const lines = ['HTTP/1.1 101 Switching Protocols'];
      for (let i = 0; i < reply.rawHeaders.length; i += 2) lines.push(reply.rawHeaders[i] + ': ' + reply.rawHeaders[i+1]);
      socket.write(lines.join('\r\n') + '\r\n\r\n');
      if (upstreamHead.length) socket.write(upstreamHead);
      if (head.length) target.write(head);
      socket.on('error', () => target.destroy());
      target.on('error', () => socket.destroy());
      socket.on('close', () => target.destroy());
      target.on('close', () => socket.destroy());
      socket.pipe(target).pipe(socket);
    });
    upstream.on('response', reply => { reply.resume(); socket.destroy(); });
    upstream.on('error', () => socket.destroy());
    upstream.end();
  } catch { socket.destroy(); }
});

setInterval(() => {
  const cutoff = Date.now() - lifetime;
  for (const [code, room] of rooms) if (room.createdAt < cutoff) rooms.delete(code);
  for (const [pair, code] of pairs) if (!rooms.has(code)) pairs.delete(pair);
}, 60_000).unref();

const port = Number(process.env.PORT || 3000);
server.listen(port, '0.0.0.0', () => console.log('By Chance is listening on port ' + port));
