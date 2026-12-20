import test from 'node:test';
import assert from 'node:assert/strict';
import { StreamingPcmResampler } from './pcm-resampler.js';

function pcm16(samples) {
  const buffer = Buffer.alloc(samples.length * 2);
  samples.forEach((sample, index) => buffer.writeInt16LE(sample, index * 2));
  return buffer;
}

test('resamples 48 kHz packets to 16 kHz and keeps phase across packet boundaries', () => {
  const resampler = new StreamingPcmResampler(16000);
  const all = [];
  for (let packet = 0; packet < 10; packet++) {
    const ramp = Array.from({ length: 480 }, (_, index) => (packet * 480 + index) * 5);
    all.push(...resampler.processPcm16le(pcm16(ramp), 48000));
  }
  assert.equal(all.length, 1600);
  // Each decimated output is at input positions 0, 3, 6... across packet edges.
  assert.ok(Math.abs(all[0] - 0) < 1e-6);
  assert.ok(Math.abs(all[1] - 15 / 32768) < 1e-6);
  assert.ok(Math.abs(all[320] - (4800 / 32768)) < 1e-6);
});

test('supports non-integer ratios and matches output count across chunking', () => {
  const input = pcm16(Array.from({ length: 4410 }, (_, index) => Math.round(Math.sin(index / 12) * 20000)));
  const single = new StreamingPcmResampler(16000).processPcm16le(input, 44100);
  const chunkedResampler = new StreamingPcmResampler(16000);
  const chunked = [];
  for (let offset = 0; offset < input.length; offset += 882) {
    chunked.push(...chunkedResampler.processPcm16le(input.subarray(offset, offset + 882), 44100));
  }
  assert.equal(single.length, 1600);
  assert.equal(chunked.length, single.length);
  for (let i = 0; i < single.length; i++) assert.ok(Math.abs(single[i] - chunked[i]) < 1e-6);
});

test('resets interpolation state on a sample-rate change and rejects malformed PCM', () => {
  const resampler = new StreamingPcmResampler();
  assert.equal(resampler.processPcm16le(pcm16([1000, 2000, 3000]), 48000).length, 1);
  assert.equal(resampler.processPcm16le(pcm16([1000, 2000, 3000]), 44100).length, 1);
  assert.throws(() => resampler.processPcm16le(Buffer.from([1]), 48000), /complete samples/);
  assert.throws(() => new StreamingPcmResampler(1000), /Output sample rate/);
});
