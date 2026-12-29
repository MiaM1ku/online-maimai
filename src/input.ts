import type { MaiRenderer, TouchVisualPoint } from './renderer';

/**
 * Keyboard layout mirroring the 8-button maimai octagon:
 *      [W:8] [E:1]
 *    [Q:7]     [D:2]
 *    [A:6]     [C:3]
 *      [Z:5] [X:4]
 *   AND digits `1`..`8` map directly to buttons 1..8!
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

interface ActivePointer {
  x: number;
  y: number;
  emittedThisFrame: boolean;
}

/**
 * Low-latency Multi-Touch (Coalesced Pointer Events) + Keyboard Input Manager.
 * - Preserves EVERY intermediate `getCoalescedEvents()` sweep segment `[x0, y0, x1, y1, justPressed]`
 *   so fast slides never tunnel past checkpoints!
 * - Preserves sub-frame quick taps (pointerdown + pointerup within one frame) so fast trills never drop!
 * - Cleanly distinguishes fresh taps (`justPressed = 1`) from continuous drags (`justPressed = 0`)
 *   so sliding across the inner screen never accidentally eats outer button Taps.
 */
export class MaiInputManager {
  private canvas: HTMLCanvasElement;
  private renderer: MaiRenderer;
  private activePointers = new Map<number, ActivePointer>();
  private pendingSegments: number[] = [];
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
      this.activePointers.set(e.pointerId, { x: pt.x, y: pt.y, emittedThisFrame: true });
      // Queue fresh press immediately so even a sub-frame tap is never lost!
      this.pendingSegments.push(pt.x, pt.y, pt.x, pt.y, 1);
    };

    const onMove = (e: PointerEvent) => {
      const cur = this.activePointers.get(e.pointerId);
      if (!cur) return;
      e.preventDefault();
      const list =
        typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
      const events = list.length > 0 ? list : [e];
      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        const next = this.renderer.clientToNormalized(ev.clientX, ev.clientY);
        this.pendingSegments.push(cur.x, cur.y, next.x, next.y, 0);
        cur.x = next.x;
        cur.y = next.y;
        cur.emittedThisFrame = true;
      }
    };

    const onUp = (e: PointerEvent) => {
      const cur = this.activePointers.get(e.pointerId);
      if (cur) {
        const endPt = this.renderer.clientToNormalized(e.clientX, e.clientY);
        if (Math.hypot(endPt.x - cur.x, endPt.y - cur.y) > 0.01) {
          this.pendingSegments.push(cur.x, cur.y, endPt.x, endPt.y, 0);
        }
        this.activePointers.delete(e.pointerId);
      }
    };

    c.addEventListener('pointerdown', onDown, { passive: false });
    c.addEventListener('pointermove', onMove, { passive: false });
    c.addEventListener('pointerup', onUp);
    c.addEventListener('pointercancel', onUp);
    c.addEventListener('lostpointercapture', onUp);

    // Prevent iOS double-tap / pinch / context menu on playfield
    c.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('keydown', (e) => {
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
      this.pendingSegments.length = 0;
      this.keyMask = 0;
    });
  }

  /**
   * Consumes all coalesced touch segments since the previous frame PLUS stationary entries
   * for any currently held fingers, returning flat `[x0, y0, x1, y1, justPressed, ...]`.
   */
  public consumeTouchSegments(): Float32Array {
    for (const ptr of this.activePointers.values()) {
      if (!ptr.emittedThisFrame) {
        this.pendingSegments.push(ptr.x, ptr.y, ptr.x, ptr.y, 0);
      }
      ptr.emittedThisFrame = false;
    }
    const out = new Float32Array(this.pendingSegments);
    this.pendingSegments.length = 0;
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
