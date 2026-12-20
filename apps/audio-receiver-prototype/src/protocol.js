export const HEADER_BYTES = 28;
export const MAX_SAMPLES = 8192;

export function parseAudioPacket(input) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (bytes.length < HEADER_BYTES) throw new Error('Frame audio trop court.');
  if (bytes.toString('ascii', 0, 4) !== 'VXAU') throw new Error('Signature VXAU invalide.');
  if (bytes[4] !== 1 || bytes[5] !== 1 || bytes[6] !== 1 || bytes[7] !== 0) {
    throw new Error('Version, canaux, format ou flags non pris en charge.');
  }

  const sequence = bytes.readUInt32LE(8);
  const frameIndex = bytes.readBigUInt64LE(12);
  const sampleRate = bytes.readUInt32LE(20);
  const sampleCount = bytes.readUInt32LE(24);
  if (sampleRate < 8000 || sampleRate > 192000) throw new Error('Fréquence d’échantillonnage hors limites.');
  if (sampleCount < 1 || sampleCount > MAX_SAMPLES) throw new Error('Nombre d’échantillons hors limites.');
  if (bytes.length !== HEADER_BYTES + sampleCount * 2) throw new Error('Taille PCM incohérente.');

  return { sequence, frameIndex, sampleRate, sampleCount, pcm: bytes.subarray(HEADER_BYTES) };
}
