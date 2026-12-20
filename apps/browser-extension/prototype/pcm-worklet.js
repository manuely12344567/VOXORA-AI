class VoxoraPcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frameCount = 0;
    this.sequence = 0;
    this.chunkSize = 960; // 20 ms at 48 kHz; packet duration scales with native rate.
    this.pending = new Float32Array(this.chunkSize);
    this.pendingCount = 0;
    this.chunkStartFrame = 0;
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input?.length) return true;

    // Monitor path: copy original audio unchanged to AudioContext.destination.
    for (let channel = 0; channel < output.length; channel++) {
      const source = input[Math.min(channel, input.length - 1)];
      output[channel].set(source);
    }

    const frameCount = input[0].length;
    for (let i = 0; i < frameCount; i++) {
      if (this.pendingCount === 0) this.chunkStartFrame = currentFrame + i;
      let mono = 0;
      for (let channel = 0; channel < input.length; channel++) mono += input[channel][i];
      this.pending[this.pendingCount++] = mono / input.length;
      if (this.pendingCount === this.chunkSize) this.emitChunk();
    }
    this.frameCount += frameCount;
    return true;
  }

  emitChunk() {
    const pcm = new Int16Array(this.chunkSize);
    for (let i = 0; i < this.chunkSize; i++) {
      const sample = Math.max(-1, Math.min(1, this.pending[i]));
      pcm[i] = sample < 0 ? Math.round(sample * 32768) : Math.round(sample * 32767);
    }
    // Metadata travels with the transferred samples; only one copy is made in the worklet.
    this.port.postMessage({
      samples: pcm,
      sequence: this.sequence++,
      frameIndex: this.chunkStartFrame,
      sampleRate,
    }, [pcm.buffer]);
    this.pendingCount = 0;
  }
}

registerProcessor('voxora-pcm-capture', VoxoraPcmCapture);
