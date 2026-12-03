/**
 * The render page's frame transport (export): RGBA frames are gathered into batches and each batch is posted to the server,
 * which hands it to the encoder. `post` sends one batch (`first` = its position in the frame stream) and resolves once the
 * server took it; its body is a Blob, which holds its own copy of the bytes (measured in Chromium 153: a Blob body uploads
 * ~13x faster than a typed-array body, docs/BENCHMARKS.md).
 */
export type PostBatch = (first: number, body: Blob) => Promise<void>;
/** How many RGBA frames one batch holds: about 24 MB, at least one frame and at most 16. */
export const framesPerBatch = (frameBytes: number) => Math.max(1, Math.min(16, Math.floor((24 << 20) / frameBytes)));

/**
 * Batches frames and keeps at most ONE batch in flight while the page draws on (audit 2026-12-03, E1: in sweep 1 the page spent
 * most of a 1080p export waiting for each POST before drawing the next frame). Order is kept because a POST starts only after the
 * previous one was answered, and the server still answers only once the encoder took the bytes, so back-pressure stays end to
 * end: memory holds the batch being filled plus the one in flight (its Blob copy), about 2 × 24 MB.
 */
export class FrameUploader {
  private readonly batch: Uint8Array<ArrayBuffer>;
  private n = 0;
  private first = 0;
  private inFlight: Promise<void> | null = null;
  private failed: { error: unknown } | null = null;
  /** Time the page waited for the transfer, in ms (the page's `upload` stage; transfer that overlaps drawing is not counted). */
  waitedMs = 0;
  constructor(private readonly frameBytes: number, private readonly perBatch: number, private readonly post: PostBatch, private readonly now: () => number = () => performance.now()) {
    this.batch = new Uint8Array(frameBytes * perBatch);
  }
  /** One frame's RGBA bytes, in stream order; the bytes are copied, so the caller may reuse its memory at once. */
  async push(rgba: Uint8Array | Uint8ClampedArray): Promise<void> {
    if (rgba.length !== this.frameBytes) throw new Error(`frame of ${rgba.length} bytes, expected ${this.frameBytes}`);
    this.throwIfFailed();
    this.batch.set(rgba, this.n * this.frameBytes);
    if (++this.n === this.perBatch) await this.send();
  }
  /** Sends what is left and resolves once the server took every frame. */
  async finish(): Promise<void> {
    if (this.n) await this.send();
    await this.settle();
  }
  private throwIfFailed() {
    if (this.failed) throw this.failed.error;
  }
  /** Waits for the batch in flight to be answered (counted as upload time). */
  private async settle() {
    if (this.inFlight) {
      const t = this.now();
      await this.inFlight;
      this.waitedMs += this.now() - t;
      this.inFlight = null;
    }
    this.throwIfFailed();
  }
  private async send() {
    await this.settle(); // at most one in flight: the next POST starts once the previous was answered
    // The Blob holds its own copy of the bytes, so the batch buffer is free to fill again while this one travels.
    const body = new Blob([this.batch.subarray(0, this.n * this.frameBytes)]);
    const first = this.first;
    this.first += this.n;
    this.n = 0;
    this.inFlight = this.post(first, body).catch((error) => { this.failed ??= { error }; });
  }
}
