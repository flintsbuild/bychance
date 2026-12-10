import { act, enterRoom, freshRoom, generateCode, readRoom } from "../room-engine.js";
import { compatibility } from "../quiz.js";

const MAX_BODY_BYTES = 512 * 1024;
const PAIR_PATTERN = /^\/api\/pairs\/([A-Za-z0-9_-]{12,128})\/(a|b)$/;
const ROOM_PATTERN = /^\/api\/rooms\/([A-Za-z0-9]{8})(?:\/(join|swipe|join-call|leave-call|trigger|signal|replay))?$/;

function problem(status, message) {
  return Object.assign(new Error(message), { status });
}

function response(value, status = 200) {
  return Response.json(value, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
  });
}

async function readBody(request) {
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) {
    throw problem(413, "This profile or signal is too large.");
  }
  const reader = request.body?.getReader();
  if (!reader) return {};
  const decoder = new TextDecoder();
  let text = "", length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BODY_BYTES) {
        await reader.cancel();
        throw problem(413, "This profile or signal is too large.");
      }
      text += decoder.decode(value, { stream: true });
    }
    const parsed = JSON.parse(text + decoder.decode() || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw problem(400, "Use a JSON object.");
    }
    return parsed;
  } catch (error) {
    if (error instanceof SyntaxError) throw problem(400, "Invalid JSON.");
    throw error;
  } finally {
    reader.releaseLock();
  }
}

async function digest(value) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
}

function newToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, "0")).join("");
}

function bearer(request) {
  const auth = request.headers.get("authorization");
  if (!auth) return null;
  const match = /^Bearer ([A-Za-z0-9_-]{30,180})$/.exec(auth);
  if (!match) throw problem(401, "Invalid room session.");
  return match[1];
}

async function changeRoom(db, lookup, key, operation) {
  const selector = lookup === "code"
    ? "SELECT code, version, data FROM chance_rooms WHERE code = ?"
    : "SELECT code, version, data FROM chance_rooms WHERE pair_hash = ?";
  for (let round = 0; round < 10; round++) {
    const row = await db.prepare(selector).bind(key).first();
    if (!row) return null;
    const room = JSON.parse(row.data);
    const result = operation(room, row.code);
    const data = JSON.stringify(room);
    if (data === row.data) return result;
    const write = await db.prepare("UPDATE chance_rooms SET data = ?, version = version + 1 WHERE code = ? AND version = ?")
      .bind(data, row.code, row.version).run();
    if (write.meta.changes === 1) return result;
  }
  throw problem(503, "The room is busy. Try again.");
}

async function claim(db, profile, pair, seat, suppliedToken) {
  const pairHash = pair ? await digest(pair) : null;
  const token = suppliedToken || newToken();
  const memberKey = await digest(token);
  const enter = (room, code) => {
    enterRoom(room, memberKey, profile, seat);
    return { code, token, snapshot: readRoom(room, memberKey).snapshot };
  };
  for (let attempt = 0; attempt < 6; attempt++) {
    if (pairHash) {
      const existing = await changeRoom(db, "pair", pairHash, enter);
      if (existing) return existing;
    }
    const code = generateCode();
    const room = freshRoom(code);
    const result = enter(room, code);
    const inserted = await db.prepare("INSERT OR IGNORE INTO chance_rooms (code, pair_hash, version, data) VALUES (?, ?, 1, ?)")
      .bind(code, pairHash, JSON.stringify(room)).run();
    if (inserted.meta.changes === 1) return result;
  }
  throw problem(503, "Please try entering the room again.");
}

const TYPES = ["INFJ","INFP","INTJ","INTP","ISFJ","ISFP","ISTJ","ISTP","ENFJ","ENFP","ENTJ","ENTP","ESFJ","ESFP","ESTJ","ESTP"];
const TERMINAL = new Set(["passed", "closed", "ended"]);

async function matchmake(db, profile, token) {
  if (!token) throw problem(401, "Start a profile to find someone.");
  const ticket = await digest(token);
  const lookup = () => db.prepare("SELECT code FROM chance_seekers WHERE ticket = ?").bind(ticket).first();
  const resume = code => changeRoom(db, "code", code, room => {
    enterRoom(room, ticket, profile);
    return { code, token, snapshot: readRoom(room, ticket).snapshot };
  });
  const previous = await lookup();
  if (previous) {
    const existing = await resume(previous.code);
    if (existing && !TERMINAL.has(existing.snapshot.phase)) return existing;
    await db.prepare("DELETE FROM chance_seekers WHERE ticket = ? AND code = ?").bind(ticket, previous.code).run();
  }
  const code = generateCode();
  const room = freshRoom(code);
  room.discovery = true;
  const snapshot = enterRoom(room, ticket, profile, "a");
  if (!TYPES.includes(snapshot.me.type)) throw problem(400, "Complete the personality quiz first.");

  const ranking = TYPES.flatMap(other => [other, compatibility(snapshot.me.type, other)]);
  const score = "CASE w.type " + TYPES.map(() => "WHEN ? THEN ?").join(" ") + " ELSE 0 END";
  // SQLite serializes this batch: an incoming seeker either reserves an
  // eligible waiter's code or creates an open room before the next seeker.
  // The contact history survives later searches so passes stay respected.
  const allocate = db.prepare(`
    INSERT OR IGNORE INTO chance_seekers (ticket, type, own_code, code, queued_at)
    VALUES (?, ?, ?, COALESCE((
      SELECT w.code FROM chance_seekers w
      WHERE w.waiting = 1 AND w.ticket <> ? AND NOT EXISTS (
        SELECT 1 FROM chance_introductions h WHERE h.ticket = ? AND h.seen = w.ticket
      )
      ORDER BY ${score} DESC, w.queued_at, w.ticket LIMIT 1
    ), ?), ?)
  `).bind(ticket, snapshot.me.type, code, ticket, ticket, ...ranking, code, Date.now());
  const seed = db.prepare(`
    INSERT INTO chance_rooms (code, version, data)
    SELECT ?, 1, ? WHERE EXISTS (SELECT 1 FROM chance_seekers WHERE ticket = ? AND code = ?)
  `).bind(code, JSON.stringify(room), ticket, code);
  const remember = db.prepare(`
    INSERT OR IGNORE INTO chance_introductions (ticket, seen)
    SELECT a.ticket, b.ticket FROM chance_seekers a JOIN chance_seekers b ON a.code = b.code
    WHERE a.ticket <> b.ticket AND a.code = (SELECT code FROM chance_seekers WHERE ticket = ?)
  `).bind(ticket);
  const occupy = db.prepare(`
    UPDATE chance_seekers SET waiting = 0
    WHERE code = (SELECT code FROM chance_seekers WHERE ticket = ?) AND
      (SELECT count(*) FROM chance_seekers s WHERE s.code = chance_seekers.code) > 1
  `).bind(ticket);
  await db.batch([allocate, seed, remember, occupy]);
  const assigned = await lookup();
  if (!assigned) throw problem(503, "Please try finding a match again.");
  return resume(assigned.code);
}

async function handleRoomRequest(request, url, db, body, token) {
  if (url.pathname === "/api/matchmaker" && request.method === "POST") {
    return matchmake(db, body.profile, token);
  }
  const pair = PAIR_PATTERN.exec(url.pathname);
  if (request.method === "POST" && pair) {
    return claim(db, body.profile, pair[1], pair[2], token);
  }
  if (request.method === "POST" && url.pathname === "/api/rooms") {
    return claim(db, body.profile, null, null, null);
  }
  const route = ROOM_PATTERN.exec(url.pathname);
  if (!route) throw problem(404, "Room endpoint not found.");
  const code = route[1].toUpperCase();
  const action = route[2];
  if (request.method !== (action ? "POST" : "GET")) throw problem(405, "Method not allowed.");
  if (action !== "join" && !token) throw problem(401, "Open your invitation to enter the room.");
  const sessionToken = token || newToken();
  const memberKey = await digest(sessionToken);
  const result = await changeRoom(db, "code", code, room => {
    if (action === "join") {
      if (room.discovery) throw problem(403, "Enter through the personality quiz.");
      enterRoom(room, memberKey, body.profile, null);
      return { code, token: sessionToken, snapshot: readRoom(room, memberKey).snapshot };
    }
    if (action) return act(room, memberKey, action, body);
    const after = Number(url.searchParams.get("after") || 0);
    return readRoom(room, memberKey, Number.isSafeInteger(after) && after >= 0 ? after : 0);
  });
  if (!result) throw problem(404, "Room not found. Check your invitation.");
  return result;
}

const DEFAULT_SUPABASE_URL = "https://azjrvtxuttsmyutqjldv.supabase.co";
const DEFAULT_PUBLISHABLE_KEY = "sb_publishable_Vy7ZHI40-jxhWRCXooSAJA_uPt6EdbN";
let cachedProbe;

async function probeSupabase(url, key) {
  if (cachedProbe?.url === url && cachedProbe.key === key && cachedProbe.until > Date.now()) {
    return cachedProbe.backend;
  }
  let backend = "demo";
  try {
    const headers = { apikey: key, "Content-Type": "application/json" };
    const signal = AbortSignal.timeout(4000);
    const [auth, rpc] = await Promise.all([
      fetch(url + "/auth/v1/settings", { headers, signal }),
      fetch(url + "/rest/v1/rpc/bc_room", {
        method: "POST", headers, signal, body: JSON.stringify({ action: "state", room_code: "AAAAAAAA" })
      })
    ]);
    const [settings, result] = await Promise.all([auth.json(), rpc.json()]);
    // Anonymous visitors have no EXECUTE grant. An explicit denial for this
    // function establishes that PostgREST can see the installed migration.
    const exists = result.code === "42501" && /function (public\.)?bc_room/i.test(result.message || "");
    if (auth.ok && settings.external?.anonymous_users === true && settings.disable_signup !== true && exists) {
      backend = "supabase";
    }
  } catch {
    // Unbound demo pairs stay usable during hosted project setup or outages.
  }
  cachedProbe = { url, key, backend, until: Date.now() + 10_000 };
  return backend;
}

async function config(requestUrl, env) {
  if (env.BACKEND === "demo") return { backend: "demo", url: "", key: "", vapidPublicKey: "" };
  const url = (env.SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/$/, "");
  const key = env.SUPABASE_ANON_KEY || DEFAULT_PUBLISHABLE_KEY;
  const pair = requestUrl.searchParams.get("pair");
  let backend;
  if (pair !== null) {
    if (!/^[A-Za-z0-9_-]{12,128}$/.test(pair)) throw problem(400, "Invalid room invitation.");
    if (!env.DB) throw problem(503, "The room database is unavailable.");
    const hash = await digest(pair);
    const readBackend = () => env.DB.prepare("SELECT backend FROM chance_pair_backends WHERE pair_hash = ?")
      .bind(hash).first();
    backend = (await readBackend())?.backend;
    if (!backend) {
      const ready = await probeSupabase(url, key);
      await env.DB.prepare("INSERT OR IGNORE INTO chance_pair_backends (pair_hash, backend) VALUES (?, ?)")
        .bind(hash, ready).run();
      backend = (await readBackend())?.backend;
      if (!backend) throw problem(503, "The room could not be opened. Try again.");
    }
  } else {
    backend = await probeSupabase(url, key);
  }
  return { backend, url, key, supabaseUrl: url, supabaseAnonKey: key, vapidPublicKey: env.VAPID_PUBLIC_KEY || "" };
}

export async function handleApi(request, env) {
  try {
    const url = new URL(request.url);
    if (url.pathname === "/api/config" && request.method === "GET") {
      return response(await config(url, env));
    }
    if (!["GET", "POST"].includes(request.method)) throw problem(405, "Method not allowed.");
    if (request.method === "POST") {
      const origin = request.headers.get("origin");
      if (origin && origin !== url.origin) throw problem(403, "Open the demo to use this room.");
    }
    const token = bearer(request);
    const body = request.method === "POST" ? await readBody(request) : {};
    if (!env.DB) throw problem(503, "The room database is unavailable.");
    return response(await handleRoomRequest(request, url, env.DB, body, token));
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 500;
    if (status === 500) console.error("Room request failed", error.name, error.message);
    return response({ error: status === 500 ? "The room could not be loaded." : error.message }, status);
  }
}
