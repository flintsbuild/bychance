const DEFAULT_ICE = [{ urls: 'stun:stun.l.google.com:19302' }];
const CALL_LENGTH = 180_000;

function timeLabel(milliseconds) {
  const seconds = Math.ceil(Math.max(0, milliseconds) / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function permissionMessage(error) {
  if (error.name === 'NotAllowedError') return 'Allow camera and microphone access in your browser, then try again.';
  if (error.name === 'NotFoundError') return 'No camera or microphone was found. If you have a microphone, try audio only.';
  if (error.name === 'NotReadableError') return 'Your camera or microphone may be in use. Close the other call and try again.';
  return 'Your camera or microphone could not start. Check your device and try again.';
}

// The room subscription forwards the other person's signals to the returned handle.
export function mountCall(container, {
  adapter, code, callId, selfId, peerId, peerName = 'your match', endsAt,
  onEnd, iceServers = DEFAULT_ICE
}) {
  const screen = document.createElement('section');
  screen.className = 'bc-call';
  screen.setAttribute('aria-label', 'Video call');
  screen.innerHTML = `
    <video class="bc-call-remote" autoplay playsinline></video>
    <div class="bc-call-top">
      <div><span class="bc-call-kicker">By Chance</span><h2 class="bc-call-name"></h2></div>
      <time class="bc-call-timer" aria-label="Time remaining"></time>
    </div>
    <div class="bc-call-local" hidden><video autoplay playsinline muted></video><span>You</span></div>
    <div class="bc-call-center">
      <span class="bc-call-initial" aria-hidden="true"></span>
      <p role="status" class="bc-call-status">Opening your camera…</p>
      <div class="bc-call-retry" hidden>
        <button type="button" data-action="retry">Try again</button>
        <button type="button" data-action="audio">Use audio only</button>
      </div>
      <button type="button" class="bc-call-reconnect" data-action="reconnect" hidden>Reconnect</button>
    </div>
    <button type="button" class="bc-call-play" data-action="play" hidden>Tap to hear the call</button>
    <div class="bc-call-controls">
      <button type="button" data-action="mic" aria-label="Mute microphone" aria-pressed="false" disabled><i class="bc-call-mic-icon"></i><span>Mute</span></button>
      <button type="button" data-action="camera" aria-label="Turn camera off" aria-pressed="false" disabled><i class="bc-call-camera-icon"></i><span>Camera</span></button>
      <button type="button" data-action="end"><i class="bc-call-phone-icon"></i><span>End call</span></button>
    </div>`;
  container.replaceChildren(screen);
  const find = (selector) => screen.querySelector(selector);
  const action = (name) => find('[data-action="' + name + '"]');
  const remote = find('.bc-call-remote');
  const local = find('.bc-call-local video');
  const localBox = find('.bc-call-local');
  const center = find('.bc-call-center');
  const status = find('.bc-call-status');
  const retry = find('.bc-call-retry');
  find('.bc-call-name').textContent = peerName;
  find('.bc-call-initial').textContent = Array.from(peerName.trim())[0]?.toUpperCase() || '♡';

  const deadline = typeof endsAt === 'number' ? endsAt : Date.parse(endsAt);
  const endTime = Math.min(Number.isFinite(deadline) ? deadline : Infinity, Date.now() + CALL_LENGTH);
  const caller = String(selfId) < String(peerId);
  const freshSession = () => globalThis.crypto?.randomUUID?.() || String(Math.random());
  let session = freshSession();
  let peerSession = null;
  let stream = null;
  let pc = null;
  let pendingIce = [];
  let incoming = Promise.resolve();
  let busy = false;
  let stopped = false;
  let tick = 0;
  let heartbeat = 0;

  function show(message) {
    status.textContent = message;
    center.hidden = false;
  }
  function connectionError() {
    if (stopped) return;
    show('Your devices could not connect. Check your network and try again.');
    action('reconnect').hidden = false;
  }
  function send(type, fields = {}) {
    return Promise.resolve(adapter.sendSignal(code, {
      type, callId, from: session, to: peerSession, ...fields
    }));
  }
  function sendQuietly(type, fields) {
    send(type, fields).catch(() => {
      if (!stopped && pc?.connectionState !== 'connected') show('Reconnecting to your match…');
    });
  }
  function resetPeer() {
    if (pc) {
      pc.onicecandidate = null;
      pc.onconnectionstatechange = null;
      pc.ontrack = null;
      pc.close();
      pc = null;
    }
    pendingIce = [];
    remote.srcObject = null;
    remote.classList.remove('bc-call-visible');
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    clearInterval(tick);
    clearInterval(heartbeat);
    document.removeEventListener('visibilitychange', updateClock);
    window.removeEventListener('pagehide', stop);
    resetPeer();
    stream?.getTracks().forEach(track => track.stop());
    local.srcObject = null;
    screen.remove();
  }
  function finish(reason) {
    if (stopped) return;
    if (reason === 'hangup') sendQuietly('bye');
    stop();
    onEnd?.(reason);
  }
  function updateClock() {
    const remaining = endTime - Date.now();
    find('.bc-call-timer').textContent = timeLabel(remaining);
    if (remaining <= 0) finish('timeout');
  }
  function updateConnection() {
    if (!pc || stopped) return;
    if (pc.connectionState === 'connected') {
      action('reconnect').hidden = true;
      if (remote.srcObject?.getVideoTracks().length) {
        remote.classList.add('bc-call-visible');
        center.hidden = true;
      } else {
        show('Audio call connected');
      }
    }
    if (pc.connectionState === 'disconnected') show('Reconnecting to your match…');
    if (pc.connectionState === 'failed') connectionError();
  }
  function peerConnection() {
    if (pc) return pc;
    const connection = new RTCPeerConnection({ iceServers });
    pc = connection;
    stream.getTracks().forEach(track => connection.addTrack(track, stream));
    connection.onicecandidate = event => {
      if (event.candidate && pc === connection) sendQuietly('ice', { candidate: event.candidate.toJSON() });
    };
    connection.ontrack = event => {
      if (remote.srcObject !== event.streams[0]) remote.srcObject = event.streams[0];
      remote.play().catch(error => {
        if (error.name === 'NotAllowedError' && !stopped && pc === connection) action('play').hidden = false;
      });
      updateConnection();
    };
    connection.onconnectionstatechange = updateConnection;
    return connection;
  }
  async function offer() {
    if (!caller || !stream || !peerSession || stopped || pc) return;
    const connection = peerConnection();
    await connection.setLocalDescription(await connection.createOffer());
    if (pc === connection) await send('offer', { description: connection.localDescription.toJSON() });
  }
  async function receive(message) {
    if (stopped || !message || message.callId !== callId || !message.from || message.from === session) return;
    if (message.type === 'ready') {
      const changed = peerSession !== message.from;
      if (changed) {
        resetPeer();
        peerSession = message.from;
        if (stream) sendQuietly('ready', { to: null });
      }
      await offer();
      return;
    }
    if (message.to !== session) return;
    if (!peerSession && (message.type === 'offer' || message.type === 'ice')) peerSession = message.from;
    if (message.type === 'bye') {
      if (message.from === peerSession) finish('peer-ended');
      return;
    }
    if (!stream || message.from !== peerSession) return;
    if (message.type === 'ice') {
      if (pc?.remoteDescription) await pc.addIceCandidate(message.candidate);
      else pendingIce.push(message.candidate);
      return;
    }
    if (message.type !== 'offer' && message.type !== 'answer') return;
    if ((message.type === 'offer') === caller) return;
    const connection = peerConnection();
    if (connection.remoteDescription?.sdp === message.description.sdp) return;
    await connection.setRemoteDescription(message.description);
    for (const candidate of pendingIce.splice(0)) await connection.addIceCandidate(candidate);
    if (!caller) {
      await connection.setLocalDescription(await connection.createAnswer());
      if (pc === connection) await send('answer', { description: connection.localDescription.toJSON() });
    }
  }
  function signal(payload) {
    incoming = incoming.then(() => receive(payload)).catch(connectionError);
    return incoming;
  }
  async function getMedia(audioOnly = false) {
    if (stopped || busy || stream) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
      show('Open this room in a browser over HTTPS to use your camera and microphone.');
      return;
    }
    busy = true;
    retry.hidden = true;
    show('Opening your ' + (audioOnly ? 'microphone…' : 'camera…'));
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: audioOnly ? false : { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 640 } },
        audio: { echoCancellation: true }
      });
      if (stopped) {
        media.getTracks().forEach(track => track.stop());
        return;
      }
      stream = media;
      local.srcObject = media;
      localBox.hidden = !media.getVideoTracks().length;
      action('mic').disabled = !media.getAudioTracks().length;
      action('camera').disabled = !media.getVideoTracks().length;
      show('Connecting with ' + peerName + '…');
      sendQuietly('ready', { to: null });
      incoming = incoming.then(offer).catch(connectionError);
    } catch (error) {
      if (!stopped) {
        show(permissionMessage(error));
        retry.hidden = false;
      }
    } finally {
      busy = false;
    }
  }
  function toggleTrack(kind, button) {
    const tracks = kind === 'audio' ? stream?.getAudioTracks() : stream?.getVideoTracks();
    if (!tracks?.length) return;
    const enabled = !tracks[0].enabled;
    tracks.forEach(track => { track.enabled = enabled; });
    button.setAttribute('aria-pressed', String(!enabled));
    if (kind === 'audio') {
      button.setAttribute('aria-label', enabled ? 'Mute microphone' : 'Unmute microphone');
      button.querySelector('span').textContent = enabled ? 'Mute' : 'Unmute';
    } else {
      button.setAttribute('aria-label', enabled ? 'Turn camera off' : 'Turn camera on');
      button.querySelector('span').textContent = enabled ? 'Camera' : 'Camera off';
    }
  }
  action('mic').onclick = () => toggleTrack('audio', action('mic'));
  action('camera').onclick = () => toggleTrack('video', action('camera'));
  action('end').onclick = () => finish('hangup');
  action('retry').onclick = () => getMedia();
  action('audio').onclick = () => getMedia(true);
  action('reconnect').onclick = () => {
    resetPeer();
    peerSession = null;
    session = freshSession();
    action('reconnect').hidden = true;
    show('Connecting with ' + peerName + '…');
    sendQuietly('ready', { to: null });
  };
  action('play').onclick = async () => {
    try { await remote.play(); action('play').hidden = true; } catch { /* The control stays available. */ }
  };
  document.addEventListener('visibilitychange', updateClock);
  window.addEventListener('pagehide', stop, { once: true });
  tick = setInterval(updateClock, 250);
  heartbeat = setInterval(() => {
    if (stream && !pc?.remoteDescription) sendQuietly('ready', { to: null });
  }, 2500);
  updateClock();
  if (!stopped) getMedia();
  return { signal, stop };
}
