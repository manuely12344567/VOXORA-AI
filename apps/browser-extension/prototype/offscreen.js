let context;
let stream;
let socket;
let source;
let worklet;
let originalGain;
let currentMixer = { originalVolume: 1, originalMuted: false };
let interrupted = false;

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'OFFSCREEN_START') {
    start(message).then(
      () => sendResponse({ ok: true }),
      (error) => sendResponse({ ok: false, error: error.message }),
    );
    return true;
  }
  if (message.type === 'OFFSCREEN_STOP') {
    stop();
    sendResponse({ ok: true });
  }
});

chrome.runtime.sendMessage({ type: 'OFFSCREEN_READY' });

async function start({ streamId, token }) {
  await stop();
  interrupted = false;
  try {
    socket = new WebSocket('ws://127.0.0.1:8765/audio');
    socket.binaryType = 'arraybuffer';
    let authenticated = false;
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Délai dépassé à la connexion du récepteur local.')), 5000);
      const fail = (message) => { clearTimeout(timeout); reject(new Error(message)); };
      socket.onopen = () => socket.send(JSON.stringify({ type: 'HELLO', protocol: 1, token }));
      socket.onerror = () => {
        if (!authenticated) fail('Récepteur local inaccessible sur 127.0.0.1:8765.');
        else notifyInterrupted();
      };
      socket.onclose = () => {
        if (!authenticated) fail('Connexion locale interrompue avant le jumelage.');
        else notifyInterrupted();
      };
      socket.onmessage = (event) => {
        if (typeof event.data !== 'string') return;
        let response;
        try { response = JSON.parse(event.data); } catch { return; }
        if (response.type === 'READY') {
          authenticated = true;
          currentMixer = normalizeMixer(response.mixer);
          clearTimeout(timeout);
          resolve();
        }
        if (response.type === 'MIXER_UPDATE') {
          currentMixer = normalizeMixer(response.mixer);
          applyOriginalGain();
        }
        if (response.type === 'ERROR') fail(response.message || 'Jumelage refusé.');
      };
    });

    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        mandatory: {
          chromeMediaSource: 'tab',
          chromeMediaSourceId: streamId,
        },
      },
      video: false,
    });
    stream.getTracks().forEach((track) => track.addEventListener('ended', notifyInterrupted, { once: true }));
    context = new AudioContext();
    await context.audioWorklet.addModule('pcm-worklet.js');
    source = context.createMediaStreamSource(stream);
    worklet = new AudioWorkletNode(context, 'voxora-pcm-capture', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });

    // Le niveau ne touche que le retour audible de l’onglet, pas les trames envoyées à l’ASR.
    worklet.port.onmessage = ({ data }) => {
      if (!socket || socket.readyState !== WebSocket.OPEN) return;
      // Backpressure bornée : on jette une trame de transcription plutôt que de retarder le son.
      // Les trous de séquence sont ensuite mesurés par le récepteur.
      if (socket.bufferedAmount > 512 * 1024) return;
      socket.send(makePacket(data));
    };
    originalGain = context.createGain();
    originalGain.gain.value = currentMixer.originalMuted ? 0 : currentMixer.originalVolume;
    source.connect(worklet);
    worklet.connect(originalGain);
    originalGain.connect(context.destination);
    await context.resume();
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      throw new Error('La connexion locale a été interrompue pendant le démarrage.');
    }
  } catch (error) {
    await stop();
    throw error;
  }
}

function normalizeMixer(value) {
  const volume = Number(value?.originalVolume);
  return {
    originalVolume: Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 1,
    originalMuted: value?.originalMuted === true,
  };
}

function applyOriginalGain() {
  if (!context || !originalGain) return;
  const target = currentMixer.originalMuted ? 0 : currentMixer.originalVolume;
  originalGain.gain.setTargetAtTime(target, context.currentTime, 0.035);
}

function notifyInterrupted() {
  if (interrupted) return;
  interrupted = true;
  void stop(true);
  void chrome.runtime.sendMessage({ type: 'CAPTURE_INTERRUPTED' }).catch(() => {});
}

function makePacket({ samples, sequence, frameIndex, sampleRate }) {
  // VXAU/1 : en-tête de 28 octets, PCM signé 16 bits little-endian mono.
  const headerBytes = 28;
  const buffer = new ArrayBuffer(headerBytes + samples.byteLength);
  const view = new DataView(buffer);
  view.setUint8(0, 0x56); view.setUint8(1, 0x58); view.setUint8(2, 0x41); view.setUint8(3, 0x55); // VXAU
  view.setUint8(4, 1); // version
  view.setUint8(5, 1); // mono
  view.setUint8(6, 1); // PCM_S16LE
  view.setUint8(7, 0); // réservé
  view.setUint32(8, sequence, true);
  view.setBigUint64(12, BigInt(frameIndex), true);
  view.setUint32(20, sampleRate, true);
  view.setUint32(24, samples.length, true);
  new Int16Array(buffer, headerBytes).set(samples);
  return buffer;
}

async function stop(closeSocket = true) {
  try { worklet?.disconnect(); source?.disconnect(); originalGain?.disconnect(); } catch { /* déjà déconnecté */ }
  stream?.getTracks().forEach((track) => track.stop());
  if (context && context.state !== 'closed') await context.close();
  if (closeSocket && socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, 'capture stopped');
  context = stream = source = worklet = originalGain = socket = undefined;
}
