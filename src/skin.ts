/**
 * Official-style maimai DX Skin Texture Loader (`./skin/*.png`).
 * Loads sprites asynchronously into HTMLImageElement (ready for fast GPU-accelerated Canvas2D drawImage)
 * and notifies the renderer when `outline.png` is ready so the offscreen static cabinet layer rebuilds.
 */

export type SkinKey =
  | 'outline'
  | 'tap'
  | 'tap_each'
  | 'tap_break'
  | 'tap_ex'
  | 'hold'
  | 'hold_on'
  | 'hold_off'
  | 'hold_each'
  | 'hold_each_on'
  | 'hold_break'
  | 'hold_break_on'
  | 'hold_ex'
  | 'star'
  | 'star_double'
  | 'star_each'
  | 'star_each_double'
  | 'star_break'
  | 'star_break_double'
  | 'star_ex'
  | 'slide'
  | 'slide_each'
  | 'slide_break'
  | 'touch'
  | 'touch_each'
  | 'touch_point'
  | 'touch_point_each'
  | 'touch_border'
  | 'touch_border_each'
  | 'touch_just'
  | 'touchhold_0'
  | 'touchhold_1'
  | 'touchhold_2'
  | 'touchhold_3'
  | 'touchhold_border'
  | 'touchhold_off'
  | 'judge_cp'
  | 'judge_cp_break'
  | 'judge_p'
  | 'judge_p_break'
  | 'judge_great'
  | 'judge_good'
  | 'judge_miss'
  | 'fast'
  | 'late'
  | 'break_2600'
  | 'break_2550'
  | 'break_2500'
  | 'break_2000'
  | 'break_1500'
  | 'break_1250'
  | 'break_1000';

const ALL_SKIN_KEYS: SkinKey[] = [
  'outline',
  'tap',
  'tap_each',
  'tap_break',
  'tap_ex',
  'hold',
  'hold_on',
  'hold_off',
  'hold_each',
  'hold_each_on',
  'hold_break',
  'hold_break_on',
  'hold_ex',
  'star',
  'star_double',
  'star_each',
  'star_each_double',
  'star_break',
  'star_break_double',
  'star_ex',
  'slide',
  'slide_each',
  'slide_break',
  'touch',
  'touch_each',
  'touch_point',
  'touch_point_each',
  'touch_border',
  'touch_border_each',
  'touch_just',
  'touchhold_0',
  'touchhold_1',
  'touchhold_2',
  'touchhold_3',
  'touchhold_border',
  'touchhold_off',
  'judge_cp',
  'judge_cp_break',
  'judge_p',
  'judge_p_break',
  'judge_great',
  'judge_good',
  'judge_miss',
  'fast',
  'late',
  'break_2600',
  'break_2550',
  'break_2500',
  'break_2000',
  'break_1500',
  'break_1250',
  'break_1000',
];

export class MaiSkinLoader {
  private images = new Map<string, HTMLImageElement>();
  private onOutlineReady?: () => void;

  constructor(onOutlineReady?: () => void) {
    this.onOutlineReady = onOutlineReady;
    this.loadAll();
  }

  private loadOne(key: string): void {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      this.images.set(key, img);
      if (key === 'outline' && this.onOutlineReady) {
        this.onOutlineReady();
      }
    };
    img.src = `./skin/${key}.png`;
  }

  private loadAll(): void {
    for (const key of ALL_SKIN_KEYS) {
      this.loadOne(key);
    }
    // Load all 33 official WiFi fan slices (`wifi_0..10`, `wifi_each_0..10`, `wifi_break_0..10`)
    for (let i = 0; i <= 10; i++) {
      this.loadOne(`wifi_${i}`);
      this.loadOne(`wifi_each_${i}`);
      this.loadOne(`wifi_break_${i}`);
    }
  }

  public get(key: SkinKey): HTMLImageElement | null {
    const img = this.images.get(key);
    return img && img.complete && img.naturalWidth > 0 ? img : null;
  }

  public getWifi(variant: 'normal' | 'each' | 'break', index: number): HTMLImageElement | null {
    const idx = Math.max(0, Math.min(10, index));
    const key =
      variant === 'break'
        ? `wifi_break_${idx}`
        : variant === 'each'
        ? `wifi_each_${idx}`
        : `wifi_${idx}`;
    const img = this.images.get(key);
    return img && img.complete && img.naturalWidth > 0 ? img : null;
  }

  public getBreakScore(score: number): HTMLImageElement | null {
    switch (score) {
      case 2600:
        return this.get('break_2600');
      case 2550:
        return this.get('break_2550');
      case 2500:
        return this.get('break_2500');
      case 2000:
        return this.get('break_2000');
      case 1500:
        return this.get('break_1500');
      case 1250:
        return this.get('break_1250');
      case 1000:
        return this.get('break_1000');
      default:
        return null;
    }
  }
}
