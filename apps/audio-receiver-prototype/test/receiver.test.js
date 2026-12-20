import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { WebSocket } from 'ws';

function makeAudioPacket() {
  const samples = 960;
  const packet = Buffer.alloc(28 + samples * 2);
  packet.write('VXAU', 0, 'ascii');
  packet[4] = 1; packet[5] = 1; packet[6] = 1; packet[7] = 0;
  packet.writeUInt32LE(0, 8);
  packet.writeBigUInt64LE(0n, 12);
  packet.writeUInt32LE(48000, 20);
  packet.writeUInt32LE(samples, 24);
  return packet;
}

async function allocatePort() {
  const probe = createServer();
  await new Promise((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', resolve);
  });
  const { port } = probe.address();
  await new Promise((resolve, reject) => probe.close((error) => error ? reject(error) : resolve()));
  return port;
}

test('accepts an authenticated local WebSocket and one valid PCM frame', async (t) => {
  const pairingToken = 'integration-test-pairing-secret';
  const port = await allocatePort();
  const httpUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/audio`;
  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, VOXORA_PAIRING_TOKEN: pairingToken, VOXORA_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => { if (!child.killed) child.kill('SIGINT'); });

  let output = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => { output += chunk; });
  const deadline = Date.now() + 5000;
  while (!output.includes('receiver prêt')) {
    if (Date.now() > deadline) throw new Error(`Récepteur non démarré: ${output}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }

  const client = new WebSocket(wsUrl);
  t.after(() => { if (client.readyState < WebSocket.CLOSING) client.terminate(); });
  await once(client, 'open');
  client.send(JSON.stringify({ type: 'HELLO', protocol: 1, token: pairingToken }));
  const [readyPayload] = await once(client, 'message');
  assert.deepEqual(JSON.parse(readyPayload.toString()), { type: 'READY', protocol: 1, mixer: { originalVolume: 1, originalMuted: false } });
  const liveStatus = await fetch(`${httpUrl}/api/health`).then((response) => response.json());
  assert.equal(liveStatus.connected, true);
  const pendingMixerUpdate = once(client, 'message');
  const blockedMix = await fetch(`${httpUrl}/api/mixer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://untrusted.example' },
    body: JSON.stringify({ originalVolume: 0.1, originalMuted: false }),
  });
  assert.equal(blockedMix.status, 403);
  const mixResponse = await fetch(`${httpUrl}/api/mixer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ originalVolume: 0.28, originalMuted: false }),
  }).then((response) => response.json());
  assert.equal(mixResponse.applied, true);
  const [mixerPayload] = await pendingMixerUpdate;
  assert.deepEqual(JSON.parse(mixerPayload.toString()), { type: 'MIXER_UPDATE', mixer: { originalVolume: 0.28, originalMuted: false } });
  const invalidMix = await fetch(`${httpUrl}/api/mixer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ originalVolume: 2, originalMuted: false }),
  });
  assert.equal(invalidMix.status, 400);
  client.send(makeAudioPacket());
  await new Promise((resolve) => setTimeout(resolve, 80));
  client.close(1000, 'test complete');
  await once(client, 'close');

  const closeDeadline = Date.now() + 2000;
  while (!output.includes('Session terminée : 1 paquets')) {
    if (Date.now() > closeDeadline) throw new Error(`Trame non comptabilisée: ${output}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.match(output, /0 séquences manquantes/);
  assert.match(output, /320 échantillons préparés à 16 kHz/);
  const finalStatus = await fetch(`${httpUrl}/api/health`).then((response) => response.json());
  assert.equal(finalStatus.connected, false);
  assert.equal(finalStatus.frames, 1);
  assert.equal(finalStatus.resampledSamples, 320);
  assert.deepEqual(finalStatus.mixer, { originalVolume: 0.28, originalMuted: false });
});
