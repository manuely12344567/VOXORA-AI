import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { parseAudioPacket } from './protocol.js';
import { StreamingPcmResampler } from '../../../audio/processing/pcm-resampler.js';

const HOST = '127.0.0.1';
const PORT = Number(process.env.VOXORA_PORT || 8765);
const token = process.env.VOXORA_PAIRING_TOKEN || randomBytes(24).toString('base64url');
const allowedControlOrigins = new Set(['http://localhost:1420', 'tauri://localhost', 'http://tauri.localhost']);
let acceptedSocket;
let activeExtensionAuthenticated = false;
let latestSession = emptySession();
let mixerState = { originalVolume: 1, originalMuted: false };

function emptySession() {
  return { connected: false, frames: 0, missing: 0, resampledSamples: 0, sampleRate: null, startedAt: null, lastPacketAt: null };
}

function jsonResponse(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

const httpServer = createServer((request, response) => {
  if (request.method === 'GET' && request.url === '/api/health') {
    jsonResponse(response, 200, { ok: true, ...latestSession, mixer: mixerState });
    return;
  }
  if (request.method === 'POST' && request.url === '/api/mixer') {
    const origin = request.headers.origin;
    if (origin && !allowedControlOrigins.has(origin)) {
      jsonResponse(response, 403, { ok: false, error: 'Origin not allowed.' });
      return;
    }
    let body = '';
    let tooLarge = false;
    request.on('data', (chunk) => {
      if (tooLarge) return;
      if (body.length + chunk.length > 4096) { tooLarge = true; return; }
      body += chunk;
    });
    request.on('end', () => {
      if (tooLarge) { jsonResponse(response, 413, { ok: false, error: 'Mixer request too large.' }); return; }
      if (response.writableEnded) return;
      try {
        const value = JSON.parse(body);
        if (typeof value.originalVolume !== 'number' || !Number.isFinite(value.originalVolume) || value.originalVolume < 0 || value.originalVolume > 1 || typeof value.originalMuted !== 'boolean') {
          jsonResponse(response, 400, { ok: false, error: 'originalVolume must be 0..1 and originalMuted must be boolean.' });
          return;
        }
        mixerState = { originalVolume: value.originalVolume, originalMuted: value.originalMuted };
        const applied = Boolean(activeExtensionAuthenticated && acceptedSocket?.readyState === WebSocket.OPEN);
        if (applied) acceptedSocket.send(JSON.stringify({ type: 'MIXER_UPDATE', mixer: mixerState }));
        jsonResponse(response, 200, { ok: true, applied, mixer: mixerState });
      } catch {
        jsonResponse(response, 400, { ok: false, error: 'Invalid mixer JSON.' });
      }
    });
    return;
  }
  jsonResponse(response, 404, { error: 'Not found' });
});

const server = new WebSocketServer({
  server: httpServer,
  path: '/audio',
  maxPayload: 64 * 1024,
  perMessageDeflate: false,
  verifyClient: ({ origin }) => !origin || /^chrome-extension:\/\/[a-p]{32}$/.test(origin),
});

httpServer.listen(PORT, HOST, () => {
  console.log(`VOXORA receiver prêt sur http://${HOST}:${PORT}/api/health`);
  console.log(`WebSocket audio sur ws://${HOST}:${PORT}/audio`);
  console.log(`Secret de jumelage (à saisir dans l’extension) : ${token}`);
  console.log('Aucun audio n’est sauvegardé. Ctrl+C pour arrêter.');
});

server.on('connection', (socket) => {
  if (acceptedSocket && acceptedSocket.readyState === WebSocket.OPEN) {
    socket.close(1013, 'Une session est déjà active');
    return;
  }
  acceptedSocket = socket;
  const session = emptySession();
  let authenticated = false;
  let lastSequence;
  let lastFrame;
  let bytes = 0;
  let firstFrame;
  const resampler = new StreamingPcmResampler(16000);
  let reportTimer;

  const authTimer = setTimeout(() => socket.close(4001, 'Authentification requise'), 5000);
  socket.on('message', (data, isBinary) => {
    if (!authenticated) {
      if (isBinary) { socket.close(4002, 'HELLO requis'); return; }
      let hello;
      try { hello = JSON.parse(data.toString()); } catch { socket.close(4002, 'HELLO JSON invalide'); return; }
      if (hello.type !== 'HELLO' || hello.protocol !== 1 || typeof hello.token !== 'string') {
        socket.close(4002, 'HELLO non pris en charge'); return;
      }
      const provided = Buffer.from(hello.token);
      const expected = Buffer.from(token);
      if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
        socket.send(JSON.stringify({ type: 'ERROR', message: 'Secret de jumelage incorrect.' }));
        socket.close(4003, 'Jumelage refusé');
        return;
      }
      authenticated = true;
      activeExtensionAuthenticated = true;
      clearTimeout(authTimer);
      session.connected = true;
      session.startedAt = new Date().toISOString();
      latestSession = session;
      socket.send(JSON.stringify({ type: 'READY', protocol: 1, mixer: mixerState }));
      console.log('Extension jumelée; réception audio active.');
      reportTimer = setInterval(() => {
        const seconds = firstFrame === undefined ? 0 : Number(lastFrame - firstFrame) / session.sampleRate;
        console.log(`audio: ${session.frames} paquets · ${seconds.toFixed(1)} s source · ${(bytes / 1024).toFixed(0)} KiB · ${session.missing} séquences manquantes · ${session.resampledSamples} échantillons à 16 kHz`);
      }, 5000);
      return;
    }

    if (!isBinary) { socket.close(4004, 'Seules les trames audio sont acceptées après HELLO'); return; }
    try {
      const packet = parseAudioPacket(data);
      if (lastSequence !== undefined) {
        const delta = (packet.sequence - lastSequence) >>> 0;
        if (delta === 0 || delta > 0x7fffffff) throw new Error('Séquence dupliquée ou désordonnée.');
        session.missing += delta - 1;
        if (delta > 1) resampler.reset();
      }
      if (lastFrame !== undefined && packet.frameIndex <= lastFrame) throw new Error('Horodatage audio non croissant.');
      if (session.sampleRate !== null && session.sampleRate !== packet.sampleRate) throw new Error('Changement de fréquence pendant la session.');
      session.sampleRate = packet.sampleRate;
      const asrAudio = resampler.processPcm16le(packet.pcm, packet.sampleRate);
      session.resampledSamples += asrAudio.length;
      firstFrame ??= packet.frameIndex;
      lastFrame = packet.frameIndex + BigInt(packet.sampleCount);
      lastSequence = packet.sequence;
      session.frames++;
      session.lastPacketAt = new Date().toISOString();
      bytes += packet.pcm.length;
      latestSession = session;
    } catch (error) {
      console.warn(`Trame rejetée : ${error.message}`);
      socket.close(4005, 'Trame audio invalide');
    }
  });

  socket.on('close', () => {
    clearTimeout(authTimer);
    clearInterval(reportTimer);
    if (acceptedSocket === socket) {
      acceptedSocket = undefined;
      activeExtensionAuthenticated = false;
    }
    if (authenticated) {
      session.connected = false;
      latestSession = { ...session };
      console.log(`Session terminée : ${session.frames} paquets, ${session.missing} séquences manquantes, ${session.resampledSamples} échantillons préparés à 16 kHz.`);
    }
  });
  socket.on('error', (error) => console.warn(`WebSocket: ${error.message}`));
});

process.on('SIGINT', () => {
  console.log('\nArrêt du récepteur…');
  for (const client of server.clients) client.close(1001, 'Récepteur arrêté');
  server.close(() => httpServer.close(() => process.exit(0)));
  setTimeout(() => process.exit(0), 1000).unref();
});
