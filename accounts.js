import { openSupabaseClient } from "./supabase-adapter.js";

const MAX_HISTORY = 128;
const freshRecord = () => ({ profile: null, history: [] });

function nextHistory(history, code, details) {
  if (typeof code !== "string" || !code || code.length > 128) throw new Error("Invalid room.");
  const previous = history.find(row => row.code === code) || {};
  const entry = { ...previous, code, updatedAt: Date.now() };
  for (const [name, value] of Object.entries(details || {})) {
    if (["code","updatedAt","__proto__","constructor","prototype"].includes(name) || name.length > 32) continue;
    if (typeof value === "string" && value.length <= 180 && !value.startsWith("data:")) entry[name] = value;
    if (typeof value === "number" && Number.isFinite(value)) entry[name] = value;
    if (typeof value === "boolean") entry[name] = value;
  }
  return [entry, ...history.filter(row => row.code !== code)].slice(0,MAX_HISTORY);
}

function accountFrom(user, record) {
  return { id:user.id, email:user.email || null, isGuest:Boolean(user.is_anonymous), ...record };
}

function deviceStore(sessionKey) {
  const key = "bc.device-account.v1." + sessionKey;
  const listeners = new Set();
  const current = async () => JSON.parse(localStorage.getItem(key) || "null");
  async function write(account) {
    if (account) localStorage.setItem(key, JSON.stringify(account));
    else localStorage.removeItem(key);
    for (const fn of listeners) fn(account);
    return account;
  }
  async function requireAccount() {
    const account = await current();
    if (!account) throw new Error("Enter the demo to continue.");
    return account;
  }
  const unavailable = async () => { throw new Error("Email accounts require a connected Supabase project. Continue with a demo profile on this device."); };
  return {
    sessionKey, supportsEmail:false, current, signIn:unavailable, signUp:unavailable,
    async enterDemo() {
      return await current() || write({ id:crypto.randomUUID(), email:null, isGuest:true, ...freshRecord() });
    },
    async saveProfile(profile) { return write({ ...await requireAccount(), profile }); },
    async rememberRoom(code, details) {
      const a = await requireAccount();
      return write({ ...a, history:nextHistory(a.history,code,details) });
    },
    signOut:() => write(null), accessToken:async () => null, getAccessToken:async () => null,
    onChange(listener) { listeners.add(listener); return () => listeners.delete(listener); }
  };
}

function valid(result) {
  if (result.error) throw new Error(result.error.message || "Could not update your account.");
  return result.data;
}

// A private room per record reuses the installed Postgres schema and its membership
// checks. Auth metadata contains only opaque pointers, keeping photos out of JWTs.
export async function createAccountStore({url,key,sessionKey="discovery",backend}) {
  if (!url || !key || backend === "demo") return deviceStore(sessionKey);
  const params = new URLSearchParams(location.search);
  const pair = params.get("pair");
  const seat = params.get("seat");
  const invited = /^[a-zA-Z0-9_-]{12,96}$/.test(pair || "") &&
    (seat === "a" || seat === "b") && sessionKey === pair + "-" + seat;
  const confirmationUrl = new URL("/", location.origin);
  if (invited) {
    confirmationUrl.searchParams.set("pair", pair);
    confirmationUrl.searchParams.set("seat", seat);
  }
  const client = await openSupabaseClient({
    url, key, sessionKey, rememberSession:true, detectSessionInUrl:sessionKey === "discovery" || invited
  });
  const listeners = new Set();
  let pending = Promise.resolve();
  let cached = null;

  const rpc = async fields => valid(await client.rpc("bc_room", fields));
  const session = async () => valid(await client.auth.getSession()).session;
  const accessToken = async () => (await session())?.access_token || null;
  async function user() { return valid(await client.auth.getUser()).user; }

  function encodedProfile(profile) {
    if (!profile) return null;
    const {photo,...fields} = profile;
    return { ...fields, photos:profile.photos?.length ? profile.photos : photo ? [photo] : [] };
  }
  async function put(key, value) {
    const photo = JSON.stringify(value);
    if (photo.length > 260000) throw new Error("Your profile is too large. Choose smaller photos.");
    return rpc({ action:"pair", pair_key:key, seat:"a", profile:{
      name:"Private account record", age:18, type:"ISFJ", bio:"", location:"", photo
    }});
  }
  async function readRecord(code) {
    const state = await rpc({action:"state",room_code:code});
    return JSON.parse(state.me.photo);
  }
  async function pointers(person) {
    const existing = person.user_metadata?.bc_account_v1;
    if (existing) return existing;
    const secret = crypto.randomUUID();
    const [profile,history] = await Promise.all([put(secret+"-profile",null),put(secret+"-history",[])]);
    const refs = {secret,profile,history};
    valid(await client.auth.updateUser({data:{bc_account_v1:refs}}));
    return refs;
  }
  function assemble(person, profile, history) {
    return accountFrom(person, {
      profile:profile ? {...profile, photo:profile.photos?.[0] || profile.photo || ""} : null,
      history:Array.isArray(history) ? history : []
    });
  }
  async function current(force = false) {
    const s = await session();
    if (!s) { cached = null; return null; }
    if (!force && cached?.id === s.user.id) return cached;
    const person = await user();
    const refs = person.user_metadata?.bc_account_v1;
    const [profile,history] = refs ? await Promise.all([readRecord(refs.profile),readRecord(refs.history)]) : [null,[]];
    cached = assemble(person, profile, history);
    return cached;
  }
  function notify(account) {
    cached = account;
    for (const fn of listeners) fn(account);
    return account;
  }
  // Serialize writes made by rapid UI actions and other tabs on the same device.
  function update(fn) {
    const task = async () => {
      const s = await session();
      if (!s) throw new Error("Sign in to save your profile.");
      const perform = async () => {
        const person = await user();
        const refs = await pointers(person);
        await fn(refs);
        return notify(await current(true));
      };
      return globalThis.navigator?.locks ? navigator.locks.request("bc-account:"+s.user.id,perform) : perform();
    };
    const result = pending.then(task, task);
    pending = result.catch(() => {});
    return result;
  }

  return {
    sessionKey, client, supportsEmail:true, current, accessToken, getAccessToken:accessToken,
    async signUp(email,password) {
      const result = valid(await client.auth.signUp({email:email.trim(),password,options:{emailRedirectTo:confirmationUrl.href}}));
      if (!result.session) return {account:null,needsConfirmation:true};
      return {account:notify(await current(true)),needsConfirmation:false};
    },
    async signIn(email,password) {
      valid(await client.auth.signInWithPassword({email:email.trim(),password}));
      return notify(await current(true));
    },
    async enterDemo() {
      if (!(await session())) valid(await client.auth.signInAnonymously());
      return notify(await current(true));
    },
    saveProfile(profile) {
      return update(refs => put(refs.secret+"-profile", encodedProfile(profile)));
    },
    rememberRoom(code,details = {}) {
      return update(async refs => {
        const history = await readRecord(refs.history);
        await put(refs.secret+"-history",nextHistory(history || [],code,details));
      });
    },
    async signOut() {
      await pending;
      valid(await client.auth.signOut({scope:"local"}));
      return notify(null);
    },
    onChange(listener) { listeners.add(listener); return () => listeners.delete(listener); }
  };
}

async function uploadedDemoPhoto(source) {
  if (typeof source !== "string") throw new Error("The demo photo is missing.");
  const jpeg = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(source);
  if (jpeg && source.length <= 72000) return source;
  if (!jpeg && !/^\/images\/(?:[\w-]+\/)*[\w.-]+\.jpe?g$/i.test(source)) {
    throw new Error("The demo photo could not be loaded.");
  }
  if (!jpeg) {
    const response = await fetch(source);
    if (!response.ok) throw new Error("The demo photo could not be downloaded.");
    const blob = await response.blob();
    if (blob.size > 0 && blob.size <= 53000) {
      const signature = new Uint8Array(await blob.slice(0,2).arrayBuffer());
      if (signature[0] !== 255 || signature[1] !== 216) throw new Error("The demo portrait is not a JPEG.");
      return new Promise((resolve,reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("The demo photo could not be read."));
        reader.readAsDataURL(new Blob([blob],{type:"image/jpeg"}));
      });
    }
  }
  const image = new Image();
  image.src = source;
  await image.decode();
  const canvas = document.createElement("canvas");
  let width = Math.min(480,image.naturalWidth);
  for (let attempt = 0; attempt < 4; attempt++) {
    canvas.width = width;
    canvas.height = Math.max(1, Math.round(width * image.naturalHeight / image.naturalWidth));
    canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);
    const encoded = canvas.toDataURL("image/jpeg",0.74);
    if (encoded.length <= 72000) return encoded;
    width = Math.max(1, Math.floor(width * 0.72));
  }
  throw new Error("The demo photo is too large.");
}

// A private presentation seat has its own guest identity. A refresh restores the
// editable Postgres profile instead of replacing the user's changes with the cast.
export async function initializeDemoSeat(store, makeProfile) {
  const params = new URLSearchParams(location.search);
  const pair = params.get("pair");
  const seat = params.get("seat");
  if (!/^[a-zA-Z0-9_-]{12,96}$/.test(pair || "") || !["a","b"].includes(seat) ||
    store.sessionKey !== "seeded:"+pair+"-"+seat) {
    throw new Error("Open a private demo seat link to continue.");
  }
  async function initialize() {
    const account = await store.current(true) || await store.enterDemo();
    if (!account.isGuest) throw new Error("Start a fresh two-phone demo to use a demo profile.");
    if (account.profile?.type) return account;
    const profile = typeof makeProfile === "function" ? await makeProfile() : makeProfile;
    const sources = profile?.photos?.length ? profile.photos : [profile?.photo];
    const photos = await Promise.all(sources.slice(0,3).map(uploadedDemoPhoto));
    return store.saveProfile({ ...profile, photos, photo:photos[0] });
  }
  return globalThis.navigator?.locks ? navigator.locks.request("bc-seed:"+store.sessionKey,initialize) : initialize();
}
