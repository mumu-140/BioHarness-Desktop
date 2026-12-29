// One logical user gesture gets one ID. Set the guard synchronously (before any
// await/React repaint), so double-clicking cannot create a second submission.
export class SubmissionGate {
  private active = false;

  begin(clickCount = 1): string | null {
    // MouseEvent.detail > 1 is the second click of a multi-click gesture,
    // even if a synthetic/very fast first run already returned. Keyboard is 0.
    if (this.active || clickCount > 1) return null;
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const view = new DataView(bytes.buffer);
    view.setUint8(6, (view.getUint8(6) & 0x0f) | 0x40);
    view.setUint8(8, (view.getUint8(8) & 0x3f) | 0x80);
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    this.active = true;
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16),
      hex.slice(16, 20), hex.slice(20)].join("-");
  }

  end(): void {
    this.active = false;
  }
}
