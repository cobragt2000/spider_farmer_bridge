// Is the card on screen? Pauses polling / animation while hidden (another tab,
// collapsed view, background browser tab). An older build polled the time-lapse
// websocket every 20 s and ran the 3D render loop even when off-screen.
import type { ReactiveController, ReactiveControllerHost } from "lit";

export class VisibilityController implements ReactiveController {
  private io?: IntersectionObserver;
  private inView = true;
  private docVisible = typeof document === "undefined" || document.visibilityState !== "hidden";
  private readonly onDoc = () => {
    const was = this.visible;
    this.docVisible = document.visibilityState !== "hidden";
    if (was !== this.visible) this.onChange(this.visible);
  };

  constructor(
    private readonly host: ReactiveControllerHost & HTMLElement,
    private readonly onChange: (visible: boolean) => void = () => {},
  ) {
    host.addController(this);
  }

  get visible(): boolean {
    return this.inView && this.docVisible && this.host.isConnected;
  }

  hostConnected(): void {
    document.addEventListener("visibilitychange", this.onDoc);
    if (typeof IntersectionObserver !== "undefined") {
      this.io = new IntersectionObserver((entries) => {
        const was = this.visible;
        this.inView = entries.some((e) => e.isIntersecting);
        if (was !== this.visible) this.onChange(this.visible);
      });
      this.io.observe(this.host);
    }
  }

  hostDisconnected(): void {
    document.removeEventListener("visibilitychange", this.onDoc);
    this.io?.disconnect();
    this.io = undefined;
    this.inView = true;
  }
}
