import {fitsPreference} from './preferences.js';
import {compatibility} from './quiz.js';

// This state machine is shared by the local demo server and the hosted worker.
// All times are server epoch milliseconds so both phones see the same deadline.
const CHANCE_LENGTH = 45_000;
const CALL_LENGTH = 180_000;
const MAX_ATTEMPTS = 3;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

export function generateCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, byte => ALPHABET[byte % ALPHABET.length]).join('');
}

export function freshRoom(code) {
  return {
    code, seats: {a: null, b: null}, phase: 'waiting', attempt: 0,
    nextAt: null, expiresAt: null, callEndsAt: null,
    signals: [], lastSignal: 0, createdAt: Date.now(),
  };
}

export function discoveryScore(room, profile) {
  if (!room.discovery || room.phase !== 'waiting') return -1;
  if (!room.seats.a || room.seats.b) return -1;
  const waiting = room.seats.a.profile;
  if (!fitsPreference(waiting,profile) || !fitsPreference(profile,waiting)) return -1;
  return compatibility(waiting.type, profile?.type);
}

function getMembers(room) {
  return Object.values(room.seats).filter(Boolean);
}

function signedIn(room, token) {
  if (!token) fail(401, 'Reopen your room to reconnect.');
  const member = getMembers(room).find(person => person.token === token);
  if (!member) fail(403, 'This session is not part of the room.');
  return member;
}

function normalizeProfile(profile) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
    fail(400, 'A profile is required.');
  }
  const clean = {};
  for (const key of ['name', 'age', 'location', 'bio', 'type']) {
    if (profile[key] != null) clean[key] = String(profile[key]).trim().slice(0, 500);
  }
  if (profile.gender != null && profile.gender !== '') {
    if (!['man','woman','nonbinary'].includes(profile.gender)) fail(400, 'Choose a gender from the list.');
    clean.gender = profile.gender;
  }
  if (profile.showMe != null && profile.showMe !== '') {
    if (!['men','women','everyone'].includes(profile.showMe)) fail(400, 'Choose a discovery preference from the list.');
    clean.showMe = profile.showMe;
  }
  clean.prompt = String(profile.prompt || '').trim().slice(0, 100);
  clean.answer = String(profile.answer || '').trim().slice(0, 160);
  const interests = Array.isArray(profile.interests) ? profile.interests : [];
  clean.interests = [...new Set(interests.filter(value => typeof value === 'string')
    .map(value => value.trim().slice(0, 32)).filter(Boolean))].slice(0, 5);
  if (profile.photo) {
    const photo = String(profile.photo);
    if (photo.length > 230_000) fail(413, 'Please choose a smaller photo.');
    if (photo.startsWith('data:') && !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo)) {
      fail(400, 'Choose a JPEG profile photo.');
    }
    clean.photo = photo;
  }
  if (!clean.name) fail(400, 'Enter a name to join the room.');
  if (profile.age != null) {
    const age = Number(profile.age);
    if (!Number.isInteger(age) || age < 18 || age > 120) fail(400, 'Please enter an age between 18 and 120.');
    clean.age = age;
  }
  return clean;
}

export function enterRoom(room, token, profile, seat = null) {
  if (!token) fail(401, 'A session is required.');
  if (seat !== null && seat !== 'a' && seat !== 'b') fail(400, 'Unknown seat.');
  const existing = getMembers(room).find(person => person.token === token);
  const target = seat ?? (existing?.seat || (room.seats.a ? 'b' : 'a'));
  if (existing && existing.seat !== target) fail(409, 'This browser has already joined the other seat.');
  const occupant = room.seats[target];
  if (occupant && occupant.token !== token) fail(409, 'This seat has already been taken.');
  const clean = normalizeProfile(profile);
  if (occupant) {
    occupant.profile = clean;
  } else {
    room.seats[target] = {
      seat: target, id: crypto.randomUUID(), token, profile: clean, swipe: null, joined: false,
    };
  }
  if (room.phase === 'waiting' && getMembers(room).length === 2) room.phase = 'discover';
  return snapshot(room, signedIn(room, token));
}

function nextDelay() {
  return 20_000 + Math.floor(Math.random() * 25_000);
}

function finish(room, phase) {
  room.phase = phase;
  room.nextAt = null;
  room.expiresAt = null;
  room.callEndsAt = null;
  room.signals = [];
  for (const person of getMembers(room)) person.joined = false;
}

function ring(room, now) {
  room.phase = 'ringing';
  room.attempt += 1;
  room.nextAt = null;
  room.expiresAt = now + CHANCE_LENGTH;
  room.signals = [];
  for (const person of getMembers(room)) person.joined = false;
}

// A single read catches up on every elapsed window even if both phones slept.
function advance(room, now) {
  while (true) {
    if (room.phase === 'matched' && now >= room.nextAt) {
      ring(room, room.nextAt);
    } else if (room.phase === 'ringing' && now >= room.expiresAt) {
      const missedAt = room.expiresAt;
      finish(room, room.attempt >= MAX_ATTEMPTS ? 'closed' : 'matched');
      if (room.phase === 'matched') room.nextAt = missedAt + nextDelay();
    } else if (room.phase === 'calling' && now >= room.callEndsAt) {
      finish(room, 'ended');
    } else {
      return;
    }
  }
}

function publicProfile(member) {
  return member ? { ...member.profile, id: member.id } : null;
}

function snapshot(room, me) {
  const peer = room.seats[me.seat === 'a' ? 'b' : 'a'];
  const waitingForPeer = room.phase === 'ringing' && me.joined;
  return {
    room: room.code, me: publicProfile(me), peer: publicProfile(peer),
    mySwipe: me.swipe, phase: waitingForPeer ? 'connecting' : room.phase,
    attempt: room.attempt, nextAt: room.nextAt, expiresAt: room.expiresAt,
    callEndsAt: room.callEndsAt, joined: me.joined, peerJoined: Boolean(peer?.joined),
  };
}

export function readRoom(room, token, after = 0, now = Date.now()) {
  const me = signedIn(room, token);
  advance(room, now);
  const signals = me.joined
    ? room.signals.filter(signal => signal.seq > after && signal.from !== me.id)
        .map(({seq, payload}) => ({seq, payload}))
    : [];
  return { snapshot: snapshot(room, me), signals };
}

export function act(room, token, action, body = {}, now = Date.now()) {
  const me = signedIn(room, token);
  advance(room, now);
  switch (action) {
    case 'swipe':
      if (typeof body.liked !== 'boolean') fail(400, 'Choose like or pass.');
      if (me.swipe === body.liked) break;
      if (room.phase !== 'discover' || me.swipe !== null) fail(409, 'This decision has already closed.');
      me.swipe = body.liked;
      if (!body.liked) {
        finish(room, 'passed');
      } else if (getMembers(room).every(person => person.swipe === true)) {
        room.phase = 'matched';
        room.nextAt = now + nextDelay();
      }
      break;
    case 'trigger':
      if (room.phase === 'ringing') break;
      if (room.phase !== 'matched') fail(409, 'Match first to open a chance.');
      ring(room, now);
      break;
    case 'join-call':
      if (room.phase === 'calling' && me.joined) break;
      if (room.phase !== 'ringing') fail(409, 'This invitation has expired.');
      me.joined = true;
      if (getMembers(room).every(person => person.joined)) {
        room.phase = 'calling';
        room.expiresAt = null;
        room.callEndsAt = now + CALL_LENGTH;
      }
      break;
    case 'leave-call':
      if (room.phase === 'calling') finish(room, 'ended');
      else if (room.phase === 'ringing') me.joined = false;
      break;
    case 'signal': {
      if (!me.joined || !['ringing', 'calling'].includes(room.phase)) fail(409, 'The call is not active.');
      const payload = body.payload;
      if (!payload || typeof payload !== 'object' || JSON.stringify(payload).length > 40000) fail(400, 'Invalid signal.');
      if (room.signals.length >= 512 || JSON.stringify(room.signals).length + JSON.stringify(payload).length > 350_000) fail(429, 'Too many signals for this call.');
      room.signals.push({seq: ++room.lastSignal, from: me.id, payload});
      break;
    }
    default:
      fail(404, 'Unknown room action.');
  }
  return {snapshot: snapshot(room, me)};
}
