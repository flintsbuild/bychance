let library;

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

export async function createSupabaseAdapter({ url, key, sessionKey = "guest", rememberSession = false }) {
  const createClient = await loadClient();
  const endpoint = new URL(url, location.origin).href.replace(/\/$/, "");
  const client = createClient(endpoint, key, {
    auth: {
      storage: rememberSession ? localStorage : sessionStorage,
      storageKey: `by-chance:${endpoint}:${sessionKey}`,
      persistSession: true,
      detectSessionInUrl: false
    }
  });

  const session = await client.auth.getSession();
  if (session.error) throw new Error(session.error.message);
  if (!session.data.session) {
    const signIn = await client.auth.signInAnonymously();
    if (signIn.error) throw new Error(signIn.error.message);
  }

  async function rpc(name, fields) {
    const { data, error } = await client.rpc(name, fields);
    if (error) throw new Error(error.message || "The room could not be updated.");
    return data;
  }

  const request = (action, fields = {}) => rpc("bc_room", { action, ...fields });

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
            onUpdate(result.state);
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
    findMatch: profile => rpc("bc_find_match", { profile }),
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
