import test from 'node:test';
import assert from 'node:assert/strict';
import { HEADER_BYTES, parseAudioPacket } from '../src/protocol.js';

function packet({ sequence = 7, frameIndex = 960n, sampleRate = 48000, samples = 960 } = {}) {
  const buffer = Buffer.alloc(HEADER_BYTES + samples * 2);
  buffer.write('VXAU', 0, 'ascii');
  buffer[4] = 1; buffer[5] = 1; buffer[6] = 1; buffer[7] = 0;
  buffer.writeUInt32LE(sequence, 8);
  buffer.writeBigUInt64LE(frameIndex, 12);
  buffer.writeUInt32LE(sampleRate, 20);
  buffer.writeUInt32LE(samples, 24);
  return buffer;
}

test('parses version 1 mono PCM S16LE and preserves metadata', () => {
  const result = parseAudioPacket(packet());
  assert.equal(result.sequence, 7);
  assert.equal(result.frameIndex, 960n);
  assert.equal(result.sampleRate, 48000);
  assert.equal(result.sampleCount, 960);
  assert.equal(result.pcm.length, 1920);
});

test('rejects a bad signature, unsupported format and malformed payload size', () => {
  const badSignature = packet(); badSignature[0] = 0;
  assert.throws(() => parseAudioPacket(badSignature), /Signature/);
  const badFormat = packet(); badFormat[6] = 2;
  assert.throws(() => parseAudioPacket(badFormat), /format/);
  const truncated = packet().subarray(0, HEADER_BYTES + 5);
  assert.throws(() => parseAudioPacket(truncated), /Taille/);
});

test('rejects unrealistic sample rates and unbounded frames', () => {
  assert.throws(() => parseAudioPacket(packet({ sampleRate: 1000 })), /Fréquence/);
  assert.throws(() => parseAudioPacket(packet({ samples: 9000 })), /hors limites/);
});
