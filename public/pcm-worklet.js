class PcmDown extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 8000;
    this.carry = 0;
    this.chunk = new Int16Array(160);
    this.used = 0;
  }

  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    if (!input) return true;
    for (let i = 0; i < input.length; i += 1) {
      this.carry += 1;
      if (this.carry < this.ratio) continue;
      this.carry -= this.ratio;
      const sample = Math.max(-1, Math.min(1, input[i]));
      this.chunk[this.used] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
      this.used += 1;
      if (this.used === this.chunk.length) {
        this.port.postMessage(this.chunk.buffer, [this.chunk.buffer]);
        this.chunk = new Int16Array(160);
        this.used = 0;
      }
    }
    return true;
  }
}

registerProcessor("pcm-down", PcmDown);
