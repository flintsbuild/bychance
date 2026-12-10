let library;
const profileCapability = new Map();
const packedBioPrefix = "~by-chance-profile/1~";

// Older database installs store just bio, location and photo. Lengths preserve
// punctuation, emoji and line breaks without JSON escaping inflating the bio.
function packDetails(profile) {
  const interests = (profile.interests || []).slice(0, 5).map(String);
  if (!interests.length && !profile.prompt && !profile.answer) return profile;
  const parts = [profile.bio || "", profile.prompt || "", profile.answer || "", ...interests];
  const header = parts.map(part => part.length).join(",");
  const bio = packedBioPrefix + header + ":" + parts.join("");
  // The form limits guarantee <700 characters in the 1,000-character legacy column.
  if ([...bio].length > 1000) throw new Error("Shorten your profile to fit this version of By Chance.");
  return { ...profile, bio };
}

function unpackDetails(person) {
  if (!person?.bio?.startsWith(packedBioPrefix)) return person;
  const encoded = person.bio.slice(packedBioPrefix.length);
  const separator = encoded.indexOf(":");
  const header = encoded.slice(0, separator);
  if (separator < 0 || !/^\d+(?:,\d+){2,7}$/.test(header)) return person;
  const lengths = header.split(",").map(Number);
  const text = encoded.slice(separator + 1);
  if (lengths.reduce((sum, length) => sum + length, 0) !== text.length) return person;
  let cursor = 0;
  const [bio, prompt, answer, ...interests] = lengths.map(length => {
    const part = text.slice(cursor, cursor + length);
    cursor += length;
    return part;
  });
  return { ...person, bio, prompt, answer, interests };
}

const galleryPrefix = "~by-chance-gallery/1~";

function publicProfile(profile) {
  const photos = (profile.photos || []).filter(photo => typeof photo === "string").slice(0, 3);
  if (!photos.length && profile.photo) photos.push(profile.photo);
  const gender = ["woman","man","nonbinary"].includes(profile.gender) ? profile.gender : undefined;
  const showMe = ["men","women","everyone"].includes(profile.showMe) ? profile.showMe : undefined;
  const gallery = photos.length > 1 || profile.handle || gender || showMe;
  const photo = gallery ? galleryPrefix + JSON.stringify({photos,handle:profile.handle || "",gender,showMe}) : photos[0] || "";
  if (photo.length > 262144) throw new Error("Choose smaller photos for your profile.");
  return {
    name:profile.name, age:profile.age, type:profile.type, location:profile.location, bio:profile.bio,
    photo, gender, showMe, interests:profile.interests, prompt:profile.prompt, answer:profile.answer
  };
}

function readProfile(raw) {
  const person = unpackDetails(raw);
  if (!person) return person;
  if (person.photo?.startsWith(galleryPrefix)) {
    try {
      const gallery = JSON.parse(person.photo.slice(galleryPrefix.length));
      if (Array.isArray(gallery.photos) && gallery.photos.every(photo => typeof photo === "string")) {
        const fields = {};
        if (["woman","man","nonbinary"].includes(gallery.gender)) fields.gender = gallery.gender;
        if (["men","women","everyone"].includes(gallery.showMe)) fields.showMe = gallery.showMe;
        return { ...person, ...fields, photos:gallery.photos, photo:gallery.photos[0] || "", handle:gallery.handle || "" };
      }
    } catch { /* Early records may have an ordinary photo string. */ }
  }
  return { ...person, photos:person.photo ? [person.photo] : [] };
}

function unpackState(snapshot) {
  if (!snapshot?.me) return snapshot;
  return { ...snapshot, me: readProfile(snapshot.me), peer: readProfile(snapshot.peer) };
}

/** Load the vendored UMD client only when a Supabase deployment is configured. */
async function loadClient() {
  if (globalThis.supabase?.createClient) return globalThis.supabase.createClient;
  if (!library) {
    library = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = new URL("./vendor/supabase.js", import.meta.url).href;
      script.onload = () => {
        if (globalThis.supabase?.createClient) resolve(globalThis.supabase.createClient);
        else reject(new Error("The Supabase client did not load."));
      };
      script.onerror = () => reject(new Error("Could not load the Supabase client. Try refreshing."));
      document.head.append(script);
    }).catch(error => {
      library = undefined;
      throw error;
    });
  }
  return library;
}

export async function openSupabaseClient({ url, key, sessionKey = "guest", rememberSession = false, detectSessionInUrl = false }) {
  const createClient = await loadClient();
  const endpoint = new URL(url, location.origin).href.replace(/\/$/, "");
  return createClient(endpoint, key, {
    auth: {
      storage: rememberSession ? localStorage : sessionStorage,
      storageKey: `by-chance:${endpoint}:${sessionKey}`,
      persistSession: true,
      detectSessionInUrl
    }
  });

}

export async function createSupabaseAdapter(options) {
  const endpoint = new URL(options.url, location.origin).href.replace(/\/$/, "");
  const client = options.accountStore?.client || await openSupabaseClient(options);
  const session = await client.auth.getSession();
  if (session.error) throw new Error(session.error.message);
  if (!session.data.session) {
    if (options.accountStore) throw new Error("Sign in or enter the demo to continue.");
    const signIn = await client.auth.signInAnonymously();
    if (signIn.error) throw new Error(signIn.error.message);
  }

  async function rpc(name, fields) {
    const { data, error } = await client.rpc(name, fields);
    if (error) throw new Error(error.message || "The room could not be updated.");
    return data;
  }

  async function wireProfile(input) {
    const profile = publicProfile(input);
    if (!profile.interests?.length && !profile.prompt && !profile.answer) return profile;
    if (!profileCapability.has(endpoint)) {
      const query = client.rpc("bc_profile_version").then(({ data, error }) => {
        if (error?.code === "PGRST202") return false;
        if (error) throw new Error(error.message);
        return data >= 2;
      }).catch(error => {
        profileCapability.delete(endpoint);
        throw error;
      });
      profileCapability.set(endpoint, query);
    }
    return (await profileCapability.get(endpoint)) ? profile : packDetails(profile);
  }

  const request = async (action, fields = {}) => {
    if (fields.profile) fields = { ...fields, profile: await wireProfile(fields.profile) };
    return unpackState(await rpc("bc_room", { action, ...fields }));
  };

  function subscribe(code, onUpdate, onSignal = () => {}, onError = () => {}) {
    let active = true;
    let busy = false;
    let pending = false;
    let lastSignal = 0;
    let revision = 0;

    async function sync() {
      if (!active) return;
      if (busy) {
        pending = true;
        return;
      }
      busy = true;
      try {
        do {
          pending = false;
          const result = await request("sync", { room_code: code, after_id: lastSignal, known_revision: revision });
          if (!active) break;
          if (result.state) {
            onUpdate(unpackState(result.state));
            revision = result.revision;
          }
          for (const { id, payload } of result.signals) {
            if (!active) break;
            onSignal(payload);
            lastSignal = id;
          }
        } while (active && pending);
      } catch (error) {
        if (active) onError(error);
      } finally {
        busy = false;
      }
    }

    const channel = client.channel(`room:${code}:${crypto.randomUUID()}`)
      .on("postgres_changes", {
        event: "*", schema: "public", table: "bc_room_updates", filter: `code=eq.${code}`
      }, sync)
      .subscribe(status => { if (status === "SUBSCRIBED") sync(); });
    // Recover on reconnect and advance invitation/call deadlines even in a quiet room.
    const timer = setInterval(sync, 2200);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("online", sync);
    sync();
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("online", sync);
      void client.removeChannel(channel);
    };
  }

  return {
    findMatch: async profile => rpc("bc_find_match", { profile: await wireProfile(profile) }),
    savePushSubscription: (room_code, subscription) => rpc("bc_push_save", { room_code, subscription }),
    createRoom: profile => request("create", { profile }),
    joinRoom: (room_code, profile) => request("join", { room_code, profile }),
    enterPair: (pair_key, seat, profile) => request("pair", { pair_key, seat, profile }),
    state: room_code => request("state", { room_code }),
    swipe: (room_code, liked) => request("swipe", { room_code, liked }),
    triggerChance: room_code => request("trigger", { room_code }),
    joinCall: room_code => request("join_call", { room_code }),
    leaveCall: room_code => request("leave_call", { room_code }),
    sendSignal: (room_code, signal) => request("signal", { room_code, signal }),
    subscribe
  };
}
