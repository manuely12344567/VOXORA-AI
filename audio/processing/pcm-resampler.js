/**
 * Streaming, stateful PCM16LE-to-float resampler for the prototype receive path.
 * Uses linear interpolation and preserves phase across arbitrary packet boundaries.
 * It is intended to prepare mono speech for ASR; use a band-limited resampler for
 * production fidelity when benchmarks justify the additional CPU cost.
 */
export class StreamingPcmResampler {
  constructor(outputRate = 16000) {
    if (!Number.isInteger(outputRate) || outputRate < 8000 || outputRate > 96000) {
      throw new RangeError('Output sample rate must be an integer between 8000 and 96000 Hz.');
    }
    this.outputRate = outputRate;
    this.inputRate = undefined;
    this.previousSample = undefined;
    this.nextPosition = 0;
  }

  reset() {
    this.inputRate = undefined;
    this.previousSample = undefined;
    this.nextPosition = 0;
  }

  processPcm16le(pcm, inputRate) {
    if (!Buffer.isBuffer(pcm) && !(pcm instanceof Uint8Array)) {
      throw new TypeError('PCM input must be a Buffer or Uint8Array.');
    }
    if (pcm.byteLength % 2 !== 0) throw new RangeError('PCM16LE input must contain complete samples.');
    if (!Number.isInteger(inputRate) || inputRate < 8000 || inputRate > 192000) {
      throw new RangeError('Input sample rate must be an integer between 8000 and 192000 Hz.');
    }
    if (this.inputRate !== undefined && this.inputRate !== inputRate) this.reset();
    this.inputRate = inputRate;

    const samples = new Float32Array(pcm.byteLength / 2);
    for (let i = 0; i < samples.length; i++) {
      const offset = i * 2;
      const signed = pcm instanceof Buffer ? pcm.readInt16LE(offset) : new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength).getInt16(offset, true);
      samples[i] = signed / 32768;
    }
    return this.processFloat(samples);
  }

  processFloat(samples) {
    if (!(samples instanceof Float32Array)) throw new TypeError('Float input must be Float32Array.');
    if (samples.length === 0) return new Float32Array();

    const step = this.inputRate / this.outputRate;
    const hasPrevious = this.previousSample !== undefined;
    const data = new Float32Array(samples.length + (hasPrevious ? 1 : 0));
    if (hasPrevious) {
      data[0] = this.previousSample;
      data.set(samples, 1);
    } else {
      data.set(samples);
    }

    const output = [];
    let position;
    if (!hasPrevious) {
      // Emit the first input sample exactly once, at timestamp zero.
      output.push(data[0]);
      position = step;
    } else {
      position = this.nextPosition;
    }

    const lastIndex = data.length - 1;
    while (position <= lastIndex) {
      const left = Math.floor(position);
      const fraction = position - left;
      const right = Math.min(left + 1, lastIndex);
      output.push(data[left] + (data[right] - data[left]) * fraction);
      position += step;
    }

    this.previousSample = data[lastIndex];
    this.nextPosition = position - lastIndex;
    return Float32Array.from(output);
  }
}
