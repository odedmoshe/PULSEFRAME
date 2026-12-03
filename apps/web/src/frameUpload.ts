/**
 * The render page's frame transport (export): RGBA frames are gathered into batches and each batch is posted to the server,
 * which hands it to the encoder. `post` sends one batch (`first` = its position in the frame stream) and resolves once the
 * server took it; its body is a Blob, which holds its own copy of the bytes (measured in Chromium 153: a Blob body uploads
 * ~13x faster than a typed-array body, docs/BENCHMARKS.md).
 */
export type PostBatch = (first: number, body: Blob) => Promise<void>;
/** How many RGBA frames one batch holds: about 24 MB, at least one frame and at most 16. */
export const framesPerBatch = (frameBytes: number) => Math.max(1, Math.min(16, Math.floor((24 << 20) / frameBytes)));

export class FrameUploader {
  private batch: Uint8Array;
  private n = 0;
  private first = 0;
  /** Time spent waiting for the transfer, in ms (the page's `upload` stage). */
  waitedMs = 0;
  constructor(private readonly frameBytes: number, private readonly perBatch: number, private readonly post: PostBatch, private readonly now: () => number = () => performance.now()) {
    this.batch = new Uint8Array(frameBytes * perBatch);
  }
  /** One frame's RGBA bytes, in stream order. */
  async push(rgba: Uint8Array | Uint8ClampedArray): Promise<void> {
    if (rgba.length !== this.frameBytes) throw new Error(`frame of ${rgba.length} bytes, expected ${this.frameBytes}`);
    this.batch.set(rgba, this.n * this.frameBytes);
    if (++this.n === this.perBatch) await this.flush();
  }
  /** Sends what is left and resolves once the server took every frame. */
  async finish(): Promise<void> {
    await this.flush();
  }
  private async flush() {
    if (!this.n) return;
    const t = this.now();
    // Awaiting each POST gives end-to-end backpressure: the server answers only after the encoder accepted the bytes.
    await this.post(this.first, new Blob([this.batch.subarray(0, this.n * this.frameBytes)]));
    this.first += this.n;
    this.n = 0;
    this.waitedMs += this.now() - t;
  }
}
