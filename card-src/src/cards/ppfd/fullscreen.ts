// Full screen for the PPFD view: the Fullscreen API where the browser allows it
// (also webkit-prefixed), otherwise an enlarged view inside the card (iPhone
// Safari, webviews without element full screen).

export type FsMode = "native" | "fallback" | null;

type FsElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
type FsDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
  webkitFullscreenEnabled?: boolean;
};

export class FullscreenToggle {
  private _mode: FsMode = null;

  constructor(private readonly changed: () => void) {}

  get mode(): FsMode {
    return this._mode;
  }
  get on(): boolean {
    return this._mode !== null;
  }

  async toggle(el: HTMLElement): Promise<void> {
    if (this._mode) { this.exit(); return; }
    await this.enter(el);
  }

  async enter(el: HTMLElement): Promise<void> {
    if (this._mode) return;
    const doc = document as FsDocument;
    const fe = el as FsElement;
    const req = fe.requestFullscreen ?? fe.webkitRequestFullscreen;
    const enabled = doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled ?? !!req;
    if (req && enabled) {
      try {
        document.addEventListener("fullscreenchange", this.onChange);
        document.addEventListener("webkitfullscreenchange", this.onChange);
        await req.call(fe);
        this.set("native");
        return;
      } catch {
        this.unlisten();
      }
    }
    this.set("fallback");
  }

  exit(): void {
    const m = this._mode;
    if (!m) return;
    this.unlisten();
    if (m === "native") {
      const doc = document as FsDocument;
      try {
        if (doc.fullscreenElement && doc.exitFullscreen) void doc.exitFullscreen().catch(() => undefined);
        else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) void doc.webkitExitFullscreen();
      } catch { /* already left */ }
    }
    this.set(null);
  }

  private set(m: FsMode): void {
    if (m === this._mode) return;
    this._mode = m;
    this.changed();
  }

  /** Left full screen by the browser (Esc, back gesture). */
  private readonly onChange = (): void => {
    const doc = document as FsDocument;
    if (this._mode === "native" && !doc.fullscreenElement && !doc.webkitFullscreenElement) {
      this.unlisten();
      this.set(null);
    }
  };

  private unlisten(): void {
    document.removeEventListener("fullscreenchange", this.onChange);
    document.removeEventListener("webkitfullscreenchange", this.onChange);
  }
}
