import type { MaiRenderer, TouchVisualPoint } from './renderer';

/**
 * Keyboard layout mirroring the 8-button maimai octagon around `S`:
 *   Q (8)   E (1)
 * A (7)       D (2)
 * Z (6)       C (3)
 *   W (5)? Wait: let's map cleanly:
 *   W = 8, E = 1, D = 2, C = 3, X = 4, Z = 5, A = 6, Q = 7
 *   Wait: check octagon visually:
 *      [W:8] [E:1]
 *    [Q:7]     [D:2]
 *    [A:6]     [C:3]
 *      [Z:5] [X:4]
 *   AND digits `1`..`8` also map directly to buttons 1..8!
 */
const KEY_TO_BUTTON: Record<string, number> = {
  KeyE: 0,
  Digit1: 0,
  KeyD: 1,
  Digit2: 1,
  KeyC: 2,
  Digit3: 2,
  KeyX: 3,
  Digit4: 3,
  KeyZ: 4,
  Digit5: 4,
  KeyA: 5,
  Digit6: 5,
  KeyQ: 6,
  Digit7: 6,
  KeyW: 7,
  Digit8: 7,
};

/**
 * Low-latency Multi-Touch (Pointer Events) + Keyboard Input Manager.
 * Supports 10+ simultaneous fingers on iPadOS, Android tablets/phones, and touchscreens,
 * with zero scroll/zoom interference and smooth slide tracking.
 */
export class MaiInputManager {
  private canvas: HTMLCanvasElement;
  private renderer: MaiRenderer;
  private activePointers = new Map<number, { x: number; y: number }>();
  private keyMask = 0;
  public isTouchDevice = false;

  constructor(canvas: HTMLCanvasElement, renderer: MaiRenderer) {
    this.canvas = canvas;
    this.renderer = renderer;
    this.isTouchDevice =
      'ontouchstart' in window || (navigator.maxTouchPoints ?? 0) > 0;
    this.bind();
  }

  private bind(): void {
    const c = this.canvas;
    c.style.touchAction = 'none';

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      if (e.pointerType === 'touch') this.isTouchDevice = true;
      try {
        c.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic pointers
      }
      const pt = this.renderer.clientToNormalized(e.clientX, e.clientY);
      this.activePointers.set(e.pointerId, pt);
    };

    const onMove = (e: PointerEvent) => {
      if (!this.activePointers.has(e.pointerId)) return;
      e.preventDefault();
      // Use coalesced events if available for ultra-smooth fast slides!
      const list = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
      const latest = list.length > 0 ? list[list.length - 1] : e;
      const pt = this.renderer.clientToNormalized(latest.clientX, latest.clientY);
      this.activePointers.set(e.pointerId, pt);
    };

    const onUp = (e: PointerEvent) => {
      this.activePointers.delete(e.pointerId);
    };

    c.addEventListener('pointerdown', onDown, { passive: false });
    c.addEventListener('pointermove', onMove, { passive: false });
    c.addEventListener('pointerup', onUp);
    c.addEventListener('pointercancel', onUp);
    c.addEventListener('lostpointercapture', onUp);

    // Prevent iOS double-tap / pinch / context menu on playfield
    c.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('keydown', (e) => {
      // Ignore keyboard when typing inside an input/textarea
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const btn = KEY_TO_BUTTON[e.code];
      if (btn !== undefined) {
        this.keyMask |= 1 << btn;
      }
    });

    window.addEventListener('keyup', (e) => {
      const btn = KEY_TO_BUTTON[e.code];
      if (btn !== undefined) {
        this.keyMask &= ~(1 << btn);
      }
    });

    window.addEventListener('blur', () => {
      this.activePointers.clear();
      this.keyMask = 0;
    });
  }

  public getFlatTouchXY(): Float32Array {
    const out = new Float32Array(this.activePointers.size * 2);
    let idx = 0;
    for (const pt of this.activePointers.values()) {
      out[idx++] = pt.x;
      out[idx++] = pt.y;
    }
    return out;
  }

  public getVisualTouches(): TouchVisualPoint[] {
    const out: TouchVisualPoint[] = [];
    for (const [id, pt] of this.activePointers.entries()) {
      out.push({ id, x: pt.x, y: pt.y });
    }
    return out;
  }

  public getKeyButtonMask(): number {
    return this.keyMask & 0xff;
  }
}
