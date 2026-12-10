// The same HTTP adapter works with the Node demo server and the hosted D1 worker.
export async function createDemoAdapter() {
  const seat = new URLSearchParams(location.search).get('seat') || 'main';
  const scope = 'bychance.room.' + seat + '.';
  const memory = new Map();
  const read = key => {
    try { return localStorage.getItem(scope + key) ?? sessionStorage.getItem(scope + key) ?? memory.get(key); }
    catch { return memory.get(key); }
  };
  const save = (key, value) => {
    memory.set(key, value);
    try { localStorage.setItem(scope + key, value); } catch {}
  };
  async function request(path, body, token) {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch('/api/' + path, {
      method: body === undefined ? 'GET' : 'POST', headers, cache: 'no-store',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let result;
    try { result = await response.json(); }
    catch { throw new Error('The room server is unavailable. Try again shortly.'); }
    if (!response.ok) throw new Error(result.error || 'Could not update this room.');
    return result;
  }
  function storeRoom(result) {
    save(result.code, result.token);
    return result;
  }
  const roomPath = code => 'rooms/' + encodeURIComponent(code);
  const get = (code, after = 0) => request(roomPath(code) + '?after=' + after, undefined, read(code));
  async function action(code, name, data = {}) {
    const result = await request(roomPath(code) + '/' + name, data, read(code));
    return result.snapshot;
  }

  return {
    async findMatch(profile) {
      let identity = read('discovery-token');
      if (!identity) {
        const bytes = crypto.getRandomValues(new Uint8Array(32));
        identity = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
        save('discovery-token', identity);
      }
      const result = storeRoom(await request('matchmaker', {profile}, identity));
      return result.code;
    },
    async createRoom(profile) {
      return storeRoom(await request('rooms', {profile})).code;
    },
    async joinRoom(code, profile) {
      const normalized = code.trim().toUpperCase();
      return storeRoom(await request(roomPath(normalized) + '/join', {profile}, read(normalized))).snapshot;
    },
    async enterPair(pair, targetSeat, profile) {
      const key = 'pair.' + pair + '.' + targetSeat;
      const result = storeRoom(await request(
        'pairs/' + encodeURIComponent(pair) + '/' + encodeURIComponent(targetSeat),
        {profile}, read(key)
      ));
      save(key, result.token);
      return result.code;
    },
    async state(code) { return (await get(code)).snapshot; },
    swipe: (code, liked) => action(code, 'swipe', {liked}),
    joinCall: code => action(code, 'join-call'),
    leaveCall: code => action(code, 'leave-call'),
    triggerChance: code => action(code, 'trigger'),
    sendSignal: (code, payload) => action(code, 'signal', {payload}),
    subscribe(code, onUpdate, onSignal) {
      let after = 0;
      let lastState = '';
      let active = true;
      let timer;
      async function poll() {
        try {
          const result = await get(code, after);
          if (!active) return;
          const serialized = JSON.stringify(result.snapshot);
          if (serialized !== lastState) {
            await onUpdate(result.snapshot);
            lastState = serialized;
          }
          for (const signal of result.signals) {
            if (!active) return;
            await onSignal?.(signal.payload);
            after = signal.seq;
          }
        } catch (error) {
          if (active) console.warn('Room update interrupted.', error.message);
        } finally {
          if (active) timer = setTimeout(poll, 800);
        }
      }
      poll();
      return () => { active = false; clearTimeout(timer); };
    },
  };
}
