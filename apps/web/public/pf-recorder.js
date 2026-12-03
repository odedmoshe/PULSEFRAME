// The story recorder's AudioWorklet (W2; contract apps/web/src/editor/story/recorder.contract.ts, engine recorder.ts). Served as a
// static file so the page's content security policy can forbid blob: and inline scripts.
// Mono: the first channel of the first input (the stream is opened with channelCount 1 and the node is explicit mono). Each sample
// is turned into 16-bit PCM (x < 0 ? x·32768 : x·32767, rounded, clamped); a sample at or beyond full scale counts as clipped.
// Posts { samples: Int16Array, peak, clipped, frame } every `blockSamples` samples (at least 2048), the buffer transferred. `frame`
// (wave 8 capture, verify C10c) is the context frame of the block's FIRST sample: the scope's currentFrame at the process() call that
// wrote index 0, plus that sample's index within the render quantum (not the frame at post time); the story engine ignores it. It holds no
// microphone itself: the engine stops the tracks and closes the context, which ends this processor. Nothing is played back
// (numberOfOutputs 0) and nothing is sent anywhere but to the engine on this page.
registerProcessor('pf-recorder', class extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const asked = options && options.processorOptions && options.processorOptions.blockSamples;
    this.size = Math.max(2048, Math.floor(Number(asked) || 2048));
    this.buf = new Int16Array(this.size);
    this.n = 0; this.peak = 0; this.clipped = 0; this.first = null;
    // { flush: true } (wave 8 capture, the end of a take): the partial block is posted at once, marked flushed (empty when nothing is
    // held, then with no frame), so the last fraction of a block is not lost at stop. The story recorder never sends it.
    this.port.onmessage = (e) => {
      if (!e || !e.data || e.data.flush !== true) return;
      const samples = this.buf.slice(0, this.n);
      const msg = { samples, peak: this.peak, clipped: this.clipped, flushed: true };
      if (this.n > 0 && this.first !== null) msg.frame = this.first;
      this.port.postMessage(msg, [samples.buffer]);
      this.n = 0; this.peak = 0; this.clipped = 0;
    };
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    const at = typeof currentFrame === 'number' ? currentFrame : null; // eslint-disable-line no-undef
    for (let i = 0; i < ch.length; i++) {
      if (this.n === 0) this.first = at === null ? null : at + i;
      const x = ch[i];
      let v = x < 0 ? Math.round(x * 32768) : Math.round(x * 32767);
      if (x >= 1 || x <= -1) this.clipped++;
      if (v > 32767) v = 32767; else if (v < -32768) v = -32768;
      const a = v < 0 ? -v : v;
      if (a > this.peak) this.peak = a;
      this.buf[this.n++] = v;
      if (this.n === this.size) {
        const samples = this.buf;
        const msg = { samples, peak: this.peak, clipped: this.clipped };
        if (this.first !== null) msg.frame = this.first;
        this.port.postMessage(msg, [samples.buffer]);
        this.buf = new Int16Array(this.size); this.n = 0; this.peak = 0; this.clipped = 0;
      }
    }
    return true;
  }
});
