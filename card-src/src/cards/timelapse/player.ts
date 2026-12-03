// Frame list and playback of the time-lapse card.
// Frames come as short-lived SIGNED urls over the websocket
// (sf/timelapse/sessions, then sf/timelapse/frames for the shown session).
import type { HomeAssistant } from "../../core/hass";
import { wsType } from "../../core/variant";
import type { FramesReply, SessionsReply, TlFrame } from "./types";

export interface PlayerHost {
  readonly hass?: HomeAssistant;
  requestUpdate(): void;
  /** The card's instance id (undefined for a legacy single-sensor card). */
  tlId(): string | undefined;
  /** Frames per second (config `fps`). */
  fps(): number;
}

export class FramePlayer {
  frames: TlFrame[] = [];
  idx = 0;
  playing = false;
  session: string | null = null;
  sizeBytes = 0;
  private loading = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private frameErrAt = 0;
  /** Bumped by reset(): replies of an older instance are dropped. */
  private gen = 0;

  constructor(private readonly host: PlayerHost) {}

  get current(): TlFrame | undefined {
    return this.frames[this.idx];
  }

  /**
 * Load the session list and the frames of the shown session. Skipped while
 * playing: every fetch re-signs the urls, which would bust the browser cache.
 */
  async fetch(): Promise<void> {
    const conn = this.host.hass?.connection;
    if (!conn || this.loading || this.playing) return;
    this.loading = true;
    const gen = this.gen;
    const tl_id = this.host.tlId();
    try {
      const sess = await conn.sendMessagePromise<SessionsReply>({ type: wsType("timelapse/sessions"), tl_id });
      if (gen !== this.gen) return;
      const sessions = (sess && sess.sessions) || [];
      const session = this.session
        || (sessions[0] && sessions[0].session)
        || (sess && sess.status && sess.status.session) || null;
      this.session = session;
      const smatch = sessions.find((s) => s.session === session);
      this.sizeBytes = smatch ? smatch.bytes || 0 : 0;
      if (!session) {
        this.frames = [];
        return;
      }
      const res = await conn.sendMessagePromise<FramesReply>({ type: wsType("timelapse/frames"), tl_id, session });
      if (gen !== this.gen) return;
      const frames = (res && res.frames) || [];
      const atEnd = this.idx >= this.frames.length - 1;
      this.frames = frames;
      if (atEnd || this.idx >= frames.length) this.idx = Math.max(0, frames.length - 1);
    } catch {
      /* transient — the next refresh tries again */
    } finally {
      if (gen === this.gen) {
        this.loading = false;
        this.host.requestUpdate();
      }
    }
  }

  play(): void {
    if (!this.frames.length) return;
    this.playing = true;
    this.preloadAround(this.idx);
    const fps = this.host.fps();
    this.timer = setInterval(() => {
      this.idx = this.frames.length ? (this.idx + 1) % this.frames.length : 0;
      this.preloadAround(this.idx);
      this.host.requestUpdate();
    }, Math.max(40, 1000 / fps));
    this.host.requestUpdate();
  }

  /** Stop playback and pull the frames captured meanwhile. */
  stop(): void {
    this.halt();
    void this.fetch();
  }

  toggle(): void {
    if (this.playing) this.stop();
    else this.play();
  }

 /** Scrubbing: jump to a frame. */
  seek(idx: number): void {
    if (this.playing) this.stop();
    this.idx = idx;
    this.host.requestUpdate();
  }

  /** A signed url expired: fetch fresh ones (debounced 3 s), playback continues. */
  onFrameError(): void {
    const now = Date.now();
    if (now - this.frameErrAt < 3000) return;
    this.frameErrAt = now;
    const wasPlaying = this.playing;
    this.playing = false;
    void this.fetch().then(() => { this.playing = wasPlaying; });
  }

  /** Forget everything (instance changed or images deleted). */
  reset(): void {
    this.halt();
    this.gen++;
    this.loading = false;
    this.frames = [];
    this.idx = 0;
    this.session = null;
    this.sizeBytes = 0;
    this.host.requestUpdate();
  }

  /** Stop the playback timer without fetching (card removed). */
  halt(): void {
    this.playing = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.host.requestUpdate();
  }

  /** Warm the browser cache for the next frames so playback does not stall. */
  private preloadAround(idx: number): void {
    const n = this.frames.length;
    if (!n) return;
    for (let k = 1; k <= 4; k++) {
      const f = this.frames[(idx + k) % n];
      if (f && f.url) {
        const im = new Image();
        im.decoding = "async";
        im.src = f.url;
      }
    }
  }
}
