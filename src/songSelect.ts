import { getPersonalBest, loadFavorites, toggleFavorite } from './storage';
import type { LibrarySong, SongLevelEntry } from './types';

export type CategoryMode = 'genre' | 'level' | 'version' | 'rank' | 'favorite' | 'all';

export type SortMode =
  | 'default'
  | 'title_asc'
  | 'level_asc'
  | 'level_desc'
  | 'ach_desc'
  | 'ach_asc'
  | 'dx_desc'
  | 'bpm_desc'
  | 'bpm_asc'
  | 'ver_desc'
  | 'ver_asc';

interface SubFolder {
  id: string;
  label: string;
  color: string;
}

const CATEGORY_MODES: { id: CategoryMode; label: string }[] = [
  { id: 'genre', label: 'ジャンル 曲风' },
  { id: 'level', label: 'レベル 等级' },
  { id: 'version', label: 'バージョン 版本' },
  { id: 'rank', label: 'ランク 评级' },
  { id: 'favorite', label: '♥ 收藏' },
  { id: 'all', label: 'ALL 全曲/导入' },
];

/** Official maimai DX genre order & colors (ID 101..107) */
const OFFICIAL_GENRES: SubFolder[] = [
  { id: 'POPSアニメ', label: 'POPS & アニメ', color: '#ff9500' },
  { id: 'niconicoボーカロイド', label: 'niconico & ボカロ', color: '#00b4d8' },
  { id: '東方Project', label: '東方Project', color: '#9333ea' },
  { id: 'ゲームバラエティ', label: 'ゲーム & バラエティ', color: '#22c55e' },
  { id: 'maimai', label: 'maimai', color: '#f43f5e' },
  { id: 'オンゲキCHUNITHM', label: 'オンゲキ & CHUNITHM', color: '#2563eb' },
  { id: '宴会場', label: '宴会場', color: '#ec4899' },
];

/** Official SEGA 23 musicLevelID folders (1..6, 7/7+..14/14+, 15) */
const OFFICIAL_LEVELS: SubFolder[] = [
  '1', '2', '3', '4', '5', '6',
  '7', '7+', '8', '8+', '9', '9+',
  '10', '10+', '11', '11+', '12', '12+',
  '13', '13+', '14', '14+', '15',
].map((lv) => {
  const num = parseInt(lv, 10);
  const color =
    num <= 5
      ? '#22c55e'
      : num <= 8
      ? '#f59e0b'
      : num <= 11
      ? '#f43f5e'
      : num <= 13
      ? '#a855f7'
      : '#ec4899';
  return { id: lv, label: `Lv ${lv}`, color };
});

/** Official chronological maimai versions (versionId 0..25) with signature theme colors */
const OFFICIAL_VERSIONS: { vid: number; label: string; color: string }[] = [
  { vid: 25, label: 'CiRCLE', color: '#38bdf8' },
  { vid: 24, label: 'PRiSM PLUS', color: '#c084fc' },
  { vid: 23, label: 'PRiSM', color: '#818cf8' },
  { vid: 21, label: 'BUDDiES', color: '#fbbf24' },
  { vid: 19, label: 'FESTiVAL', color: '#a855f7' },
  { vid: 17, label: 'UNiVERSE', color: '#2563eb' },
  { vid: 15, label: 'Splash', color: '#06b6d4' },
  { vid: 13, label: 'maimai でらっくす', color: '#3b82f6' },
  { vid: 12, label: 'FiNALE', color: '#f59e0b' },
  { vid: 11, label: 'MiLK PLUS', color: '#f9a8d4' },
  { vid: 10, label: 'MiLK', color: '#fbcfe8' },
  { vid: 9, label: 'MURASAKi PLUS', color: '#9333ea' },
  { vid: 8, label: 'MURASAKi', color: '#7e22ce' },
  { vid: 7, label: 'PiNK PLUS', color: '#ec4899' },
  { vid: 6, label: 'PiNK', color: '#f472b6' },
  { vid: 5, label: 'ORANGE PLUS', color: '#ea580c' },
  { vid: 4, label: 'ORANGE', color: '#fb923c' },
  { vid: 3, label: 'GreeN PLUS', color: '#16a34a' },
  { vid: 2, label: 'GreeN', color: '#4ade80' },
  { vid: 1, label: 'maimai PLUS', color: '#0284c7' },
  { vid: 0, label: 'maimai', color: '#38bdf8' },
];

const RANK_FOLDERS: SubFolder[] = [
  { id: 'UNPLAYED', label: '未游玩', color: '#64748b' },
  { id: 'BELOW_S', label: 'D ~ AAA', color: '#38bdf8' },
  { id: 'S', label: 'S / S+', color: '#f59e0b' },
  { id: 'SS', label: 'SS / SS+', color: '#fb923c' },
  { id: 'SSS', label: 'SSS / SSS+', color: '#fde047' },
  { id: 'FC', label: 'FC / FC+', color: '#4ade80' },
  { id: 'AP', label: 'AP / AP+', color: '#f472b6' },
];

const ALL_SUBFOLDERS: SubFolder[] = [
  { id: 'ALL_SONGS', label: '全曲 ALL', color: '#38bdf8' },
  { id: 'DX_ONLY', label: 'DX 谱面', color: '#f472b6' },
  { id: 'STD_ONLY', label: 'スタンダード STD', color: '#3b82f6' },
  { id: 'LOCAL_ONLY', label: '内置 / 本地导入', color: '#eab308' },
];

const DIFF_META: Record<number, { short: string; name: string; color: string }> = {
  2: { short: 'BAS', name: 'BASIC', color: '#3bb36b' },
  3: { short: 'ADV', name: 'ADVANCED', color: '#f0a020' },
  4: { short: 'EXP', name: 'EXPERT', color: '#e2455a' },
  5: { short: 'MAS', name: 'MASTER', color: '#9b51e0' },
  6: { short: 'Re:M', name: 'Re:MASTER', color: '#c084fc' },
};

const FALLBACK_JACKET = './icon.svg';

/** Official SDGB_160 DaisyChainList: 9 pooled card slots (Center = 4 -> -4..+4) */
const POOL_SIZE = 9;
const HALF_POOL = 4;

// Curved circular-monitor arc knots for |d| = 0, 1, 2, 3, 4
const ARC_TX_DESKTOP = [0, 218, 396, 544, 660];
const ARC_TX_MOBILE = [0, 156, 284, 390, 470];
const ARC_TY = [-6, 16, 46, 88, 135];
const ARC_SCALE = [1.0, 0.84, 0.71, 0.59, 0.48];
const ARC_ROT = [0, 4.5, 9.0, 13.5, 17.0];
const ARC_OPACITY_DESKTOP = [1.0, 0.92, 0.68, 0.34, 0.0];
const ARC_OPACITY_MOBILE = [1.0, 0.92, 0.68, 0.0, 0.0];

function lerpKnot(table: number[], absD: number): number {
  const clamped = Math.max(0, Math.min(4, absD));
  const i = Math.min(3, Math.floor(clamped));
  const t = clamped - i;
  return table[i] + (table[i + 1] - table[i]) * t;
}

/** One selectable item inside the current folder (in Level mode, locks to the exact matching difficulty slot!) */
interface SelectableEntry {
  song: LibrarySong;
  lockedSlot?: number;
}

/** Pre-allocated DOM node for 60/120fps pooled DaisyChainList card sliding */
interface PoolCard {
  el: HTMLDivElement;
  typePill: HTMLSpanElement;
  verPill: HTMLSpanElement;
  bgaPill: HTMLSpanElement;
  lvCorner: HTMLSpanElement;
  jacketImg: HTMLImageElement;
  overlayActions: HTMLDivElement;
  favBtn: HTMLButtonElement;
  switchTypeBtn: HTMLButtonElement;
  utageStamp: HTMLDivElement;
  rankBadge: HTMLDivElement;
  titleEl: HTMLDivElement;
  artistEl: HTMLDivElement;
  utageCommentEl: HTMLDivElement;
  metaRowEl: HTMLDivElement;
  pbStripEl: HTMLDivElement;
  slot: number; // -4..+4 (or 99 when hidden in tiny folders)
  active: boolean;
  entryIndex: number;
  lastJacketUrl: string;
}

export interface SongSelectCallbacks {
  onPlaySong: (song: LibrarySong, diffSlot: number, autoPlay: boolean) => void;
  onOpenImport: () => void;
  onOpenSettings: () => void;
  onUiTick?: () => void;
  onUiDiff?: (slot: number) => void;
  onUiDecide?: () => void;
}

/**
 * Official maimai DX-faithful Song Select Screen (SDGB_160 `DaisyChainList` / `MusicChainCardObejct`):
 * - 9 pooled curved-arc carousel cards (zero DOM teardown on scroll or difficulty switch!)
 * - Live pointer-drag follow with velocity fling + 100ms rapid / 167ms settle transitions
 * - 6 Official Category Modes with sliding ribbon indicator & folder-entry cascade
 * - Official Arcade Sorts + DX <-> STD 117ms card-flip switch + S/SS/SSS 2.167s rank shimmer
 * - Grid Overview + Debounced Bounded Range Chorus Audio Preview
 */
export class MaiSongSelectView {
  private root: HTMLElement;
  private cb: SongSelectCallbacks;

  private allSongs: LibrarySong[] = [];
  private songById = new Map<string, LibrarySong>();
  private entries: SelectableEntry[] = [];
  private favorites = loadFavorites();

  private categoryMode: CategoryMode = 'genre';
  private activeSubFolder = 'POPSアニメ';
  private searchQuery = '';
  private bgaOnly = false;
  private sortMode: SortMode = 'default';
  private viewMode: 'carousel' | 'grid' = 'carousel';
  private gridLimit = 80;

  private selectedIndex = 0;
  private preferredSlot = 5; // MASTER default
  private isVisible = true;

  // Pooled 9-card DaisyChainList state
  private pool: PoolCard[] = [];
  private poolInitialized = false;
  private lastMoveAt = 0;
  private isMobileViewport = false;
  private catIndicator: HTMLDivElement | null = null;
  private folderAnimTimer: number | null = null;
  private focusPopTimer: number | null = null;

  // Audio preview state (loads only the first ~256 KB / ~8-10 seconds via Range!)
  private previewEnabled = true;
  private previewAudio: HTMLAudioElement;
  private previewTimer: number | null = null;
  private previewAbort: AbortController | null = null;
  private previewObjectUrl: string | null = null;
  private lastPreviewSongId: string | null = null;
  private jacketUrlCache = new Map<string, string>();

  // Live pointer drag & velocity fling state + 2+7 chord detection
  private pointerActive = false;
  private pointerId = -1;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragLastX = 0;
  private dragLastTime = 0;
  private dragVx = 0;
  private dragFrac = 0;
  private dragAxis: 'none' | 'x' | 'y' = 'none';
  private suppressClickUntil = 0;
  private wheelAccum = 0;
  private wheelResetTimer: number | null = null;
  private keysHeld = new Set<string>();

  constructor(root: HTMLElement, cb: SongSelectCallbacks) {
    this.root = root;
    this.cb = cb;
    this.previewAudio = new Audio();
    this.previewAudio.crossOrigin = 'anonymous';
    this.previewAudio.volume = 0.45;
    this.previewAudio.loop = true;
    this.isMobileViewport = window.innerWidth <= 520;

    this.initCarouselPool();
    this.bindEvents();
  }

  public setSongs(songs: LibrarySong[], focusSongId?: string): void {
    this.allSongs = songs;
    this.songById.clear();
    for (const s of songs) this.songById.set(s.id, s);

    // If no remote songs loaded (only builtin), switch to ALL -> LOCAL_ONLY cleanly
    if (songs.every((s) => s.source !== 'remote')) {
      this.categoryMode = 'all';
      this.activeSubFolder = 'ALL_SONGS';
    }

    this.renderCategoryModeBar();
    this.renderSubFolderStrip();
    this.applyFilter(focusSongId, false);
  }

  public show(focusSongId?: string, focusSlot?: number): void {
    this.isVisible = true;
    this.favorites = loadFavorites();
    this.root.classList.remove('hidden');
    if (focusSlot) this.preferredSlot = focusSlot;
    this.isMobileViewport = window.innerWidth <= 520;
    this.applyFilter(focusSongId, false);
    this.updateCategoryIndicator(false);
    this.schedulePreview();
  }

  public hide(): void {
    this.isVisible = false;
    this.root.classList.add('hidden');
    this.stopPreview();
  }

  public stopPreview(): void {
    if (this.previewTimer !== null) {
      window.clearTimeout(this.previewTimer);
      this.previewTimer = null;
    }
    if (this.previewAbort) {
      this.previewAbort.abort();
      this.previewAbort = null;
    }
    this.previewAudio.pause();
    this.previewAudio.removeAttribute('src');
    if (this.previewObjectUrl) {
      URL.revokeObjectURL(this.previewObjectUrl);
      this.previewObjectUrl = null;
    }
    this.lastPreviewSongId = null;
  }

  private getJacketSrc(song: LibrarySong): string {
    if (song.remoteBgUrl) return song.remoteBgUrl;
    if (song.bgBlob) {
      let url = this.jacketUrlCache.get(song.id);
      if (!url) {
        url = URL.createObjectURL(song.bgBlob);
        this.jacketUrlCache.set(song.id, url);
      }
      return url;
    }
    return FALLBACK_JACKET;
  }

  private getResolvedLevel(entry: SelectableEntry): SongLevelEntry {
    const song = entry.song;
    const targetSlot = entry.lockedSlot ?? this.preferredSlot;
    const exact = song.levels.find((l) => l.slot === targetSlot);
    if (exact) return exact;
    const sorted = [...song.levels].sort((a, b) => a.slot - b.slot);
    const lower = [...sorted].reverse().find((l) => l.slot <= targetSlot);
    return lower ?? sorted[sorted.length - 1] ?? { slot: 5, name: 'MASTER', level: '?' };
  }

  private levelNumericValue(lv: SongLevelEntry): number {
    if (lv.constant !== undefined) return lv.constant;
    const base = parseFloat(lv.level) || 0;
    return base + (lv.level.includes('+') ? 0.6 : 0);
  }

  private getSubFoldersForMode(mode: CategoryMode): SubFolder[] {
    if (mode === 'genre') return OFFICIAL_GENRES;
    if (mode === 'level') return OFFICIAL_LEVELS;
    if (mode === 'version') {
      return OFFICIAL_VERSIONS.map((v) => ({
        id: String(v.vid),
        label: v.label,
        color: v.color,
      }));
    }
    if (mode === 'rank') return RANK_FOLDERS;
    if (mode === 'favorite') return [{ id: 'FAV_ALL', label: '♥ 我的收藏夹', color: '#f43f5e' }];
    return ALL_SUBFOLDERS;
  }

  private initCarouselPool(): void {
    if (this.poolInitialized) return;
    const stage = this.root.querySelector<HTMLElement>('#dxCarouselStage');
    if (!stage) return;
    stage.innerHTML = '';
    this.pool = [];

    for (let i = 0; i < POOL_SIZE; i++) {
      const el = document.createElement('div');
      el.className = 'dx-card';
      el.innerHTML = `
        <div class="dx-card-top-bar">
          <span class="dx-type-pill"></span>
          <span class="dx-ver-pill hidden"></span>
          <span class="dx-bga-pill hidden">BGA</span>
          <span class="dx-lv-corner"></span>
        </div>
        <div class="dx-jacket-frame">
          <img class="dx-jacket-img" src="${FALLBACK_JACKET}" alt="" loading="lazy" draggable="false" />
          <div class="dx-card-overlay-actions hidden">
            <button class="dx-fav-btn" data-action="fav" type="button" title="加入/取消收藏">♥</button>
            <button class="dx-switch-type-btn hidden" data-action="switch-type" type="button" title="切换 DX / スタンダード 谱面 (官机 2+7 键)"></button>
          </div>
          <div class="dx-utage-stamp hidden"></div>
          <div class="dx-jacket-rank-badge hidden"></div>
        </div>
        <div class="dx-card-info">
          <div class="dx-card-title"></div>
          <div class="dx-card-artist"></div>
          <div class="dx-utage-comment hidden"></div>
          <div class="dx-card-meta-row hidden"></div>
          <div class="dx-pb-strip hidden"></div>
        </div>
      `;

      const card: PoolCard = {
        el,
        typePill: el.querySelector<HTMLSpanElement>('.dx-type-pill')!,
        verPill: el.querySelector<HTMLSpanElement>('.dx-ver-pill')!,
        bgaPill: el.querySelector<HTMLSpanElement>('.dx-bga-pill')!,
        lvCorner: el.querySelector<HTMLSpanElement>('.dx-lv-corner')!,
        jacketImg: el.querySelector<HTMLImageElement>('.dx-jacket-img')!,
        overlayActions: el.querySelector<HTMLDivElement>('.dx-card-overlay-actions')!,
        favBtn: el.querySelector<HTMLButtonElement>('.dx-fav-btn')!,
        switchTypeBtn: el.querySelector<HTMLButtonElement>('.dx-switch-type-btn')!,
        utageStamp: el.querySelector<HTMLDivElement>('.dx-utage-stamp')!,
        rankBadge: el.querySelector<HTMLDivElement>('.dx-jacket-rank-badge')!,
        titleEl: el.querySelector<HTMLDivElement>('.dx-card-title')!,
        artistEl: el.querySelector<HTMLDivElement>('.dx-card-artist')!,
        utageCommentEl: el.querySelector<HTMLDivElement>('.dx-utage-comment')!,
        metaRowEl: el.querySelector<HTMLDivElement>('.dx-card-meta-row')!,
        pbStripEl: el.querySelector<HTMLDivElement>('.dx-pb-strip')!,
        slot: i - HALF_POOL,
        active: false,
        entryIndex: -1,
        lastJacketUrl: FALLBACK_JACKET,
      };

      el.addEventListener('click', (ev) => {
        if (performance.now() < this.suppressClickUntil) return;
        if (!card.active) return;
        const entry = this.entries[card.entryIndex];
        if (!entry) return;

        const targetBtn = (ev.target as HTMLElement).closest<HTMLElement>('[data-action]');
        if (targetBtn) {
          ev.stopPropagation();
          const act = targetBtn.dataset.action;
          if (act === 'fav') {
            this.cb.onUiTick?.();
            toggleFavorite(entry.song.id);
            this.favorites = loadFavorites();
            if (this.categoryMode === 'favorite') {
              this.renderSubFolderStrip();
              this.applyFilter(undefined, false);
            } else {
              this.syncAllPoolContents();
            }
          } else if (act === 'switch-type') {
            this.switchCounterpart();
          }
          return;
        }

        if (card.slot === 0) {
          this.cb.onUiDecide?.();
          this.cb.onPlaySong(entry.song, this.getResolvedLevel(entry).slot, false);
        } else {
          this.moveSelection(card.slot);
        }
      });

      stage.appendChild(el);
      this.pool.push(card);
    }

    this.poolInitialized = true;
  }

  private renderCategoryModeBar(): void {
    const tabs = this.root.querySelector<HTMLElement>('#dxCatModeTabs');
    if (!tabs) return;
    tabs.innerHTML = '';

    // Persistent sliding ribbon highlight (SDGB_160 CategoryTabController)
    const indicator = document.createElement('div');
    indicator.className = 'dx-cat-indicator';
    indicator.setAttribute('aria-hidden', 'true');
    tabs.appendChild(indicator);
    this.catIndicator = indicator;

    for (const m of CATEGORY_MODES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.mode = m.id;
      btn.className = `dx-catmode-btn ${this.categoryMode === m.id ? 'active' : ''}`;
      btn.textContent = m.label;
      btn.onclick = () => {
        if (this.categoryMode === m.id) return;
        this.cb.onUiTick?.();
        this.categoryMode = m.id;
        const subs = this.getSubFoldersForMode(m.id);
        // Smart defaults: Lv 13 in Level mode, CiRCLE in Version mode
        if (m.id === 'level') this.activeSubFolder = '13';
        else if (m.id === 'version') this.activeSubFolder = '25';
        else this.activeSubFolder = subs[0]?.id ?? 'ALL_SONGS';
        this.gridLimit = 80;
        tabs.querySelectorAll<HTMLButtonElement>('.dx-catmode-btn').forEach((b) => {
          b.classList.toggle('active', b.dataset.mode === this.categoryMode);
        });
        this.updateCategoryIndicator(true);
        this.renderSubFolderStrip();
        this.applyFilter(undefined, true);
      };
      tabs.appendChild(btn);
    }

    requestAnimationFrame(() => this.updateCategoryIndicator(false));
  }

  private updateCategoryIndicator(animate: boolean): void {
    const tabs = this.root.querySelector<HTMLElement>('#dxCatModeTabs');
    const indicator = this.catIndicator;
    if (!tabs || !indicator) return;
    const activeBtn = tabs.querySelector<HTMLElement>('.dx-catmode-btn.active');
    if (!activeBtn) {
      indicator.style.opacity = '0';
      return;
    }
    const left = activeBtn.offsetLeft;
    const width = activeBtn.offsetWidth;
    if (width <= 0) return;

    indicator.style.transition = animate ? '' : 'none';
    indicator.style.opacity = '1';
    indicator.style.width = `${width}px`;
    indicator.style.transform = `translate3d(${left}px, 0, 0)`;
    if (animate) {
      activeBtn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
    if (!animate) {
      requestAnimationFrame(() => {
        if (this.catIndicator) this.catIndicator.style.transition = '';
      });
    }
  }

  private buildEntriesForFolder(mode: CategoryMode, subId: string): SelectableEntry[] {
    const res: SelectableEntry[] = [];

    if (mode === 'level') {
      for (const s of this.allSongs) {
        if (s.chartType === 'UTAGE') continue;
        const matchingLevels = s.levels.filter((l) => l.level === subId);
        for (const ml of matchingLevels) {
          res.push({ song: s, lockedSlot: ml.slot });
        }
      }
      return res;
    }

    for (const s of this.allSongs) {
      let ok = false;
      if (mode === 'genre') {
        ok = (s.genre || '') === subId;
      } else if (mode === 'version') {
        ok = s.source === 'remote' && String(s.versionId ?? -1) === subId;
      } else if (mode === 'favorite') {
        ok = this.favorites.has(s.id);
      } else if (mode === 'all') {
        if (subId === 'ALL_SONGS') ok = true;
        else if (subId === 'DX_ONLY') ok = s.chartType === 'DX';
        else if (subId === 'STD_ONLY') ok = s.chartType === 'STD';
        else if (subId === 'LOCAL_ONLY') ok = s.source === 'builtin' || s.source === 'local';
      } else if (mode === 'rank') {
        const lv = this.getResolvedLevel({ song: s });
        const pb = getPersonalBest(s.id, lv.slot);
        if (subId === 'UNPLAYED') ok = !pb;
        else if (pb) {
          if (subId === 'BELOW_S') ok = pb.achievement < 97.0;
          else if (subId === 'S') ok = pb.achievement >= 97.0 && pb.achievement < 99.0;
          else if (subId === 'SS') ok = pb.achievement >= 99.0 && pb.achievement < 100.0;
          else if (subId === 'SSS') ok = pb.achievement >= 100.0;
          else if (subId === 'FC') ok = pb.clear_lamp === 'FC' || pb.clear_lamp === 'FC+' || pb.clear_lamp === 'AP' || pb.clear_lamp === 'AP+';
          else if (subId === 'AP') ok = pb.clear_lamp === 'AP' || pb.clear_lamp === 'AP+';
        }
      }
      if (ok) res.push({ song: s });
    }
    return res;
  }

  private renderSubFolderStrip(): void {
    const strip = this.root.querySelector<HTMLElement>('#dxGenreStrip');
    if (!strip) return;
    strip.innerHTML = '';

    const subs = this.getSubFoldersForMode(this.categoryMode);
    if (!subs.some((s) => s.id === this.activeSubFolder) && subs.length > 0) {
      this.activeSubFolder = subs[0].id;
    }

    for (const tab of subs) {
      const count = this.buildEntriesForFolder(this.categoryMode, tab.id).length;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dx-genre-tab ${this.activeSubFolder === tab.id ? 'active' : ''}`;
      btn.style.setProperty('--tab-color', tab.color);
      btn.innerHTML = `<span class="dx-genre-name">${tab.label}</span><span class="dx-genre-cnt">${count}</span>`;
      btn.onclick = () => {
        if (this.activeSubFolder === tab.id) return;
        this.cb.onUiTick?.();
        this.activeSubFolder = tab.id;
        this.gridLimit = 80;
        this.renderSubFolderStrip();
        this.applyFilter(undefined, true);
      };
      strip.appendChild(btn);
    }

    const activeMeta = subs.find((t) => t.id === this.activeSubFolder) ?? subs[0];
    if (activeMeta) {
      this.root.style.setProperty('--genre-accent', activeMeta.color);
    }

    const activeBtn = strip.querySelector<HTMLElement>('.dx-genre-tab.active');
    activeBtn?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }

  private applyFilter(keepSongId?: string, animateFolderEnter = false): void {
    const q = this.searchQuery.trim().toLowerCase();
    let list: SelectableEntry[] = q
      ? this.allSongs.map((song) => ({ song }))
      : this.buildEntriesForFolder(this.categoryMode, this.activeSubFolder);

    list = list.filter((entry) => {
      const s = entry.song;
      if (this.bgaOnly && !s.remoteVideoUrl && !s.videoBlob) return false;
      if (q) {
        const designerHit = s.levels.some((l) => (l.designer || '').toLowerCase().includes(q));
        if (
          !s.title.toLowerCase().includes(q) &&
          !(s.sortName || '').toLowerCase().includes(q) &&
          !s.artist.toLowerCase().includes(q) &&
          !s.id.toLowerCase().includes(q) &&
          !designerHit
        ) {
          return false;
        }
      }
      return true;
    });

    const getLvVal = (e: SelectableEntry) => this.levelNumericValue(this.getResolvedLevel(e));
    const getPb = (e: SelectableEntry) => getPersonalBest(e.song.id, this.getResolvedLevel(e).slot);

    if (this.sortMode === 'title_asc') {
      list.sort((a, b) => (a.song.sortName || a.song.title).localeCompare(b.song.sortName || b.song.title, 'ja'));
    } else if (this.sortMode === 'level_asc') {
      list.sort((a, b) => getLvVal(a) - getLvVal(b) || (a.song.musicId ?? 0) - (b.song.musicId ?? 0));
    } else if (this.sortMode === 'level_desc') {
      list.sort((a, b) => getLvVal(b) - getLvVal(a) || (a.song.musicId ?? 0) - (b.song.musicId ?? 0));
    } else if (this.sortMode === 'ach_desc') {
      list.sort((a, b) => (getPb(b)?.achievement ?? -1) - (getPb(a)?.achievement ?? -1));
    } else if (this.sortMode === 'ach_asc') {
      list.sort((a, b) => (getPb(a)?.achievement ?? 999) - (getPb(b)?.achievement ?? 999));
    } else if (this.sortMode === 'dx_desc') {
      list.sort((a, b) => (getPb(b)?.dx_score ?? -1) - (getPb(a)?.dx_score ?? -1));
    } else if (this.sortMode === 'bpm_desc') {
      list.sort((a, b) => b.song.bpm - a.song.bpm);
    } else if (this.sortMode === 'bpm_asc') {
      list.sort((a, b) => a.song.bpm - b.song.bpm);
    } else if (this.sortMode === 'ver_desc') {
      list.sort((a, b) => (b.song.versionId ?? -1) - (a.song.versionId ?? -1) || (b.song.musicId ?? 0) - (a.song.musicId ?? 0));
    } else if (this.sortMode === 'ver_asc') {
      list.sort((a, b) => (a.song.versionId ?? 999) - (b.song.versionId ?? 999) || (a.song.musicId ?? 0) - (b.song.musicId ?? 0));
    } else if (this.categoryMode === 'level') {
      list.sort((a, b) => getLvVal(a) - getLvVal(b) || (a.song.genreId ?? 999) - (b.song.genreId ?? 999));
    }

    const prevId = keepSongId ?? this.entries[this.selectedIndex]?.song.id;
    this.entries = list;

    if (prevId) {
      const idx = this.entries.findIndex((e) => e.song.id === prevId);
      this.selectedIndex = idx >= 0 ? idx : 0;
    } else {
      this.selectedIndex = 0;
    }

    this.renderFolderStats();
    this.renderCurrentView(true);
    if (animateFolderEnter) this.triggerFolderEnterCascade();
    if (this.isVisible) this.schedulePreview();
  }

  private triggerFolderEnterCascade(): void {
    const stage = this.root.querySelector<HTMLElement>('#dxCarouselStage');
    if (!stage) return;
    if (this.folderAnimTimer !== null) {
      window.clearTimeout(this.folderAnimTimer);
    }
    stage.classList.remove('is-folder-enter');
    void stage.offsetWidth;
    stage.classList.add('is-folder-enter');
    this.folderAnimTimer = window.setTimeout(() => {
      stage.classList.remove('is-folder-enter');
      this.folderAnimTimer = null;
    }, 180);
  }

  private renderFolderStats(): void {
    const el = this.root.querySelector<HTMLElement>('#dxFolderStats');
    if (!el) return;
    const total = this.entries.length;
    let cleared = 0;
    let sss = 0;
    let fc = 0;
    let ap = 0;
    for (const e of this.entries) {
      const pb = getPersonalBest(e.song.id, this.getResolvedLevel(e).slot);
      if (!pb) continue;
      if (pb.achievement >= 80.0) cleared++;
      if (pb.achievement >= 100.0) sss++;
      if (['FC', 'FC+', 'AP', 'AP+'].includes(pb.clear_lamp)) fc++;
      if (['AP', 'AP+'].includes(pb.clear_lamp)) ap++;
    }
    el.innerHTML = `
      <span class="dx-stat-pill">CLEAR ${cleared}/${total}</span>
      <span class="dx-stat-pill sss">SSS ${sss}</span>
      <span class="dx-stat-pill fc">FC ${fc}</span>
      <span class="dx-stat-pill ap">AP ${ap}</span>
    `;
  }

  private triggerCenterModeFlip(): void {
    const center = this.pool.find((c) => c.active && c.slot === 0);
    if (!center) return;
    center.el.classList.remove('is-mode-flip');
    void center.el.offsetWidth;
    center.el.classList.add('is-mode-flip');
    window.setTimeout(() => center.el.classList.remove('is-mode-flip'), 150);
  }

  private triggerCenterDiffPop(): void {
    const center = this.pool.find((c) => c.active && c.slot === 0);
    if (!center) return;
    center.lvCorner.classList.remove('is-diff-pop');
    void center.lvCorner.offsetWidth;
    center.lvCorner.classList.add('is-diff-pop');
    window.setTimeout(() => center.lvCorner.classList.remove('is-diff-pop'), 190);
  }

  private triggerCenterFocusPop(): void {
    const center = this.pool.find((c) => c.active && c.slot === 0);
    if (!center) return;
    if (this.focusPopTimer !== null) {
      window.clearTimeout(this.focusPopTimer);
    }
    center.el.classList.remove('is-focus-pop');
    void center.el.offsetWidth;
    center.el.classList.add('is-focus-pop');
    this.focusPopTimer = window.setTimeout(() => {
      center.el.classList.remove('is-focus-pop');
      this.focusPopTimer = null;
    }, 135);
  }

  private switchCounterpart(): void {
    const cur = this.entries[this.selectedIndex];
    if (!cur?.song.counterpartId) return;
    const targetId = cur.song.counterpartId;
    const idxInFolder = this.entries.findIndex((e) => e.song.id === targetId);
    if (idxInFolder >= 0) {
      this.cb.onUiDiff?.(5);
      this.selectedIndex = idxInFolder;
      this.renderCurrentView(true);
      this.triggerCenterModeFlip();
      this.schedulePreview();
      return;
    }
    const counterpart = this.songById.get(targetId);
    if (!counterpart) return;
    this.cb.onUiDiff?.(5);
    this.categoryMode = 'genre';
    this.activeSubFolder = counterpart.genre || 'maimai';
    this.renderCategoryModeBar();
    this.renderSubFolderStrip();
    this.applyFilter(counterpart.id, false);
    this.triggerCenterModeFlip();
  }

  private moveSelection(delta: number, forceRapid = false): void {
    const n = this.entries.length;
    if (n === 0 || delta === 0) return;

    const now = performance.now();
    const isRapid = forceRapid || now - this.lastMoveAt < 180;
    this.lastMoveAt = now;

    // SDGB_160: ScrollTime = 100ms rapid repeat, CenterActive/Deactive = 167ms single settle
    const stage = this.root.querySelector<HTMLElement>('#dxCarouselStage');
    stage?.style.setProperty('--carousel-dur', isRapid ? '100ms' : '167ms');

    this.cb.onUiTick?.();
    this.selectedIndex = ((this.selectedIndex + delta) % n + n) % n;

    if (this.viewMode === 'carousel') {
      this.stepCarouselPool(delta, isRapid);
      this.syncHeaderAndDockOnly();
    } else {
      this.renderCurrentView(true);
    }
    this.schedulePreview();
  }

  private syncHeaderAndDockOnly(): void {
    const total = this.entries.length;
    const countLabel = this.root.querySelector<HTMLElement>('#dxPosCounter');
    const scrubber = this.root.querySelector<HTMLInputElement>('#dxScrubber');
    if (countLabel) countLabel.textContent = `${this.selectedIndex + 1} / ${total}`;
    if (scrubber) {
      scrubber.max = String(Math.max(0, total - 1));
      scrubber.value = String(this.selectedIndex);
    }

    const currentEntry = this.entries[this.selectedIndex];
    if (!currentEntry) return;
    const resolvedLv = this.getResolvedLevel(currentEntry);
    const diffColor =
      currentEntry.song.chartType === 'UTAGE'
        ? '#ec4899'
        : DIFF_META[resolvedLv.slot]?.color ?? '#a855f7';
    this.root.style.setProperty('--diff-accent', diffColor);
    this.renderDifficultyDock(currentEntry, resolvedLv);
  }

  private renderCurrentView(resetPool = false): void {
    const carouselArea = this.root.querySelector<HTMLElement>('#dxCarouselWrap');
    const gridArea = this.root.querySelector<HTMLElement>('#dxGridWrap');
    const emptyEl = this.root.querySelector<HTMLElement>('#dxEmptyState');
    const countLabel = this.root.querySelector<HTMLElement>('#dxPosCounter');
    const scrubber = this.root.querySelector<HTMLInputElement>('#dxScrubber');

    const total = this.entries.length;
    if (total === 0) {
      carouselArea?.classList.add('hidden');
      gridArea?.classList.add('hidden');
      emptyEl?.classList.remove('hidden');
      if (countLabel) countLabel.textContent = '0 / 0';
      return;
    }

    emptyEl?.classList.add('hidden');
    if (this.selectedIndex >= total) this.selectedIndex = 0;

    if (countLabel) countLabel.textContent = `${this.selectedIndex + 1} / ${total}`;
    if (scrubber) {
      scrubber.max = String(Math.max(0, total - 1));
      scrubber.value = String(this.selectedIndex);
    }

    const currentEntry = this.entries[this.selectedIndex];
    const resolvedLv = this.getResolvedLevel(currentEntry);
    const diffColor =
      currentEntry.song.chartType === 'UTAGE'
        ? '#ec4899'
        : DIFF_META[resolvedLv.slot]?.color ?? '#a855f7';
    this.root.style.setProperty('--diff-accent', diffColor);

    if (this.viewMode === 'carousel') {
      carouselArea?.classList.remove('hidden');
      gridArea?.classList.add('hidden');
      if (resetPool) {
        this.bindPoolFromScratch();
      } else {
        this.syncAllPoolContents();
        this.applyCarouselPoses(0, true);
      }
    } else {
      carouselArea?.classList.add('hidden');
      gridArea?.classList.remove('hidden');
      this.renderGrid();
    }

    this.renderDifficultyDock(currentEntry, resolvedLv);
  }

  private formatLevelDisplay(song: LibrarySong, lv: SongLevelEntry): string {
    return song.chartType === 'UTAGE' ? `${lv.level}?` : lv.level;
  }

  /** Computes which relative slots should be active for the current entry count `n`. */
  private getActiveSlots(n: number): number[] {
    if (n >= POOL_SIZE) {
      return [-4, -3, -2, -1, 0, 1, 2, 3, 4];
    }
    const half = Math.floor(n / 2);
    const slots: number[] = [];
    for (let i = 0; i < n; i++) {
      slots.push(i - half);
    }
    return slots;
  }

  /** Full pool bind (on folder change, scrubber jump, or initial load) — zero DOM teardown. */
  private bindPoolFromScratch(): void {
    const n = this.entries.length;
    if (!this.poolInitialized || n === 0) return;

    const slots = this.getActiveSlots(n);
    const instant = new Set<PoolCard>();

    for (let i = 0; i < POOL_SIZE; i++) {
      const card = this.pool[i];
      if (i < slots.length) {
        const slot = slots[i];
        card.active = true;
        card.slot = slot;
        card.entryIndex = ((this.selectedIndex + slot) % n + n) % n;
        this.updatePoolCardContent(card);
        instant.add(card);
      } else {
        card.active = false;
        card.slot = 99;
        card.entryIndex = -1;
        card.el.style.visibility = 'hidden';
        card.el.style.pointerEvents = 'none';
        card.el.style.opacity = '0';
      }
    }

    this.applyCarouselPoses(0, false, instant);
  }

  /**
   * True GPU ring-buffer step: cards staying in window glide smoothly across the curved arc;
   * only wrapped buffer edge cards teleport invisibly (`transition: none`, `opacity: 0`).
   */
  private stepCarouselPool(delta: number, isRapid: boolean): void {
    const n = this.entries.length;
    if (!this.poolInitialized || n === 0) return;

    if (Math.abs(delta) >= HALF_POOL || n < 2) {
      this.bindPoolFromScratch();
      return;
    }

    const activeSlots = this.getActiveSlots(n);
    const minSlot = activeSlots[0];
    const maxSlot = activeSlots[activeSlots.length - 1];
    const span = activeSlots.length;
    const instant = new Set<PoolCard>();

    for (const card of this.pool) {
      if (!card.active) continue;
      let nextSlot = card.slot - delta;
      let wrapped = false;

      while (nextSlot < minSlot) {
        nextSlot += span;
        wrapped = true;
      }
      while (nextSlot > maxSlot) {
        nextSlot -= span;
        wrapped = true;
      }

      card.slot = nextSlot;
      card.entryIndex = ((this.selectedIndex + nextSlot) % n + n) % n;
      this.updatePoolCardContent(card);
      if (wrapped) {
        instant.add(card);
      }
    }

    this.applyCarouselPoses(0, true, instant);
    if (!isRapid) {
      this.triggerCenterFocusPop();
    }
  }

  /** Updates metadata/colors on all active pooled cards in place (e.g., difficulty change or favorite). */
  private syncAllPoolContents(): void {
    for (const card of this.pool) {
      if (card.active && card.entryIndex >= 0 && card.entryIndex < this.entries.length) {
        this.updatePoolCardContent(card);
      }
    }
  }

  private updatePoolCardContent(card: PoolCard): void {
    const entry = this.entries[card.entryIndex];
    if (!entry) return;
    const song = entry.song;
    const lv = this.getResolvedLevel(entry);
    const pb = getPersonalBest(song.id, lv.slot);
    const isCenter = card.slot === 0;
    const hasBga = Boolean(song.remoteVideoUrl || song.videoBlob);
    const chartTag = song.chartType || (song.source === 'builtin' ? 'LAB' : 'DX');
    const cardColor =
      song.chartType === 'UTAGE' ? '#ec4899' : DIFF_META[lv.slot]?.color ?? '#a855f7';

    card.el.style.setProperty('--card-diff', cardColor);
    card.el.classList.toggle('is-center', isCenter);

    // Official SDGB_160 Staging_S / SS / SSS 2.167s rank shimmer
    const ach = pb?.achievement ?? 0;
    card.el.classList.toggle('has-rank-sss', ach >= 100.0);
    card.el.classList.toggle('has-rank-ss', ach >= 99.0 && ach < 100.0);
    card.el.classList.toggle('has-rank-s', ach >= 97.0 && ach < 99.0);

    // Top badges
    card.typePill.className = `dx-type-pill type-${chartTag.toLowerCase()}`;
    card.typePill.textContent =
      chartTag === 'STD' ? 'スタンダード' : chartTag === 'UTAGE' ? '宴' : chartTag;

    if (song.version) {
      card.verPill.textContent = song.version;
      card.verPill.classList.remove('hidden');
    } else {
      card.verPill.classList.add('hidden');
    }

    card.bgaPill.classList.toggle('hidden', !hasBga);
    card.lvCorner.textContent = `Lv ${this.formatLevelDisplay(song, lv)}`;

    // Jacket (only swap src if URL changed -> zero flicker!)
    const jacketUrl = this.getJacketSrc(song);
    if (card.lastJacketUrl !== jacketUrl) {
      card.lastJacketUrl = jacketUrl;
      card.jacketImg.src = jacketUrl;
    }

    // Center overlay actions (Favorite + DX<->STD)
    card.overlayActions.classList.toggle('hidden', !isCenter);
    if (isCenter) {
      card.favBtn.classList.toggle('active', this.favorites.has(song.id));
      const hasCounterpart = Boolean(song.counterpartId);
      card.switchTypeBtn.classList.toggle('hidden', !hasCounterpart);
      if (hasCounterpart) {
        card.switchTypeBtn.textContent = song.chartType === 'DX' ? '⇄ STD' : '⇄ DX';
      }
    }

    // Utage Kanji Stamp
    if (song.utageKanji) {
      card.utageStamp.textContent = song.utageKanji;
      card.utageStamp.classList.remove('hidden');
    } else {
      card.utageStamp.classList.add('hidden');
    }

    // Rank badge
    if (pb) {
      card.rankBadge.textContent = pb.rank;
      card.rankBadge.classList.remove('hidden');
    } else {
      card.rankBadge.classList.add('hidden');
    }

    // Text info
    card.titleEl.textContent = song.title;
    card.artistEl.textContent = song.artist;

    if (isCenter && song.utageComment) {
      card.utageCommentEl.textContent = song.utageComment;
      card.utageCommentEl.classList.remove('hidden');
    } else {
      card.utageCommentEl.classList.add('hidden');
    }

    card.metaRowEl.classList.toggle('hidden', !isCenter);
    card.pbStripEl.classList.toggle('hidden', !isCenter);

    if (isCenter) {
      const constStr = lv.constant ? lv.constant.toFixed(1) : lv.level;
      card.metaRowEl.innerHTML = `
        <span>BPM ${Math.round(song.bpm)}</span>
        <span>定数 ${constStr}</span>
        ${lv.maxNotes ? `<span>NOTES ${lv.maxNotes}</span>` : ''}
        ${lv.designer && lv.designer !== '-' ? `<span>譜面: ${this.escapeHtml(lv.designer)}</span>` : ''}
      `;
      card.pbStripEl.innerHTML = pb
        ? `<span class="dx-pb-ach">${pb.achievement.toFixed(4)}%</span>
           <span class="dx-pb-lamp">${pb.clear_lamp}</span>
           <span class="dx-pb-stars">${'✦'.repeat(pb.dx_stars || 0)}</span>`
        : `<span class="dx-pb-new">NEW · 点击封面或 PLAY 开始演奏</span>`;
    }
  }

  /**
   * Pure GPU-composited (`transform` + `opacity`) curved arc layout for all 9 pooled cards.
   * Supports continuous fractional `dragFrac` during live pointer drag!
   */
  private applyCarouselPoses(
    dragFrac: number,
    animate: boolean,
    instantCards?: Set<PoolCard>
  ): void {
    const mobile = this.isMobileViewport;
    const txTable = mobile ? ARC_TX_MOBILE : ARC_TX_DESKTOP;
    const opTable = mobile ? ARC_OPACITY_MOBILE : ARC_OPACITY_DESKTOP;

    for (const card of this.pool) {
      if (!card.active) continue;

      const d = card.slot + dragFrac;
      const sign = d < 0 ? -1 : d > 0 ? 1 : 0;
      const absD = Math.abs(d);

      const tx = sign * lerpKnot(txTable, absD);
      const ty = lerpKnot(ARC_TY, absD);
      const scale = lerpKnot(ARC_SCALE, absD);
      const rot = sign * lerpKnot(ARC_ROT, absD);
      const opacity = lerpKnot(opTable, absD);
      const z = Math.max(2, Math.round(10 - absD * 2));

      const isInstant = !animate || Boolean(instantCards?.has(card));
      card.el.style.transition = isInstant ? 'none' : '';
      card.el.style.visibility = 'visible';
      card.el.style.pointerEvents = opacity > 0.08 ? 'auto' : 'none';
      card.el.style.zIndex = String(z);
      card.el.style.opacity = opacity.toFixed(3);
      card.el.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) rotateZ(${rot.toFixed(2)}deg) scale(${scale.toFixed(4)})`;
    }
  }

  private renderGrid(): void {
    const grid = this.root.querySelector<HTMLElement>('#dxGridList');
    const moreBtn = this.root.querySelector<HTMLButtonElement>('#dxGridMoreBtn');
    if (!grid) return;
    grid.innerHTML = '';

    const slice = this.entries.slice(0, this.gridLimit);
    for (let i = 0; i < slice.length; i++) {
      const entry = slice[i];
      const song = entry.song;
      const lv = this.getResolvedLevel(entry);
      const pb = getPersonalBest(song.id, lv.slot);
      const hasBga = Boolean(song.remoteVideoUrl || song.videoBlob);
      const cardColor =
        song.chartType === 'UTAGE' ? '#ec4899' : DIFF_META[lv.slot]?.color ?? '#a855f7';

      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = `dx-grid-tile ${i === this.selectedIndex ? 'active' : ''}`;
      tile.style.setProperty('--card-diff', cardColor);
      tile.innerHTML = `
        <div class="dx-grid-thumb">
          <img src="${this.getJacketSrc(song)}" alt="" loading="lazy" />
          <span class="dx-grid-lv">${this.formatLevelDisplay(song, lv)}</span>
          ${hasBga ? '<span class="dx-grid-bga">BGA</span>' : ''}
          ${pb ? `<span class="dx-grid-rank">${pb.rank}</span>` : ''}
        </div>
        <div class="dx-grid-title">${this.escapeHtml(song.title)}</div>
        <div class="dx-grid-sub">${this.escapeHtml(song.artist)}</div>
      `;
      tile.onclick = () => {
        if (this.selectedIndex === i) {
          this.cb.onUiDecide?.();
          this.cb.onPlaySong(song, lv.slot, false);
        } else {
          this.cb.onUiTick?.();
          this.selectedIndex = i;
          this.renderCurrentView(false);
          this.schedulePreview();
        }
      };
      grid.appendChild(tile);
    }

    if (moreBtn) {
      moreBtn.classList.toggle('hidden', this.entries.length <= slice.length);
      moreBtn.textContent = `加载更多（已显示 ${slice.length} / ${this.entries.length}）`;
    }
  }

  private renderDifficultyDock(entry: SelectableEntry, activeLv: SongLevelEntry): void {
    const bar = this.root.querySelector<HTMLElement>('#dxDiffBar');
    if (!bar) return;
    bar.innerHTML = '';

    const song = entry.song;
    const slotsToShow = song.levels.map((l) => l.slot).sort((a, b) => a - b);

    for (const slot of slotsToShow) {
      const lvEntry = song.levels.find((l) => l.slot === slot);
      if (!lvEntry) continue;
      const meta =
        song.chartType === 'UTAGE'
          ? { short: '宴', name: `宴 [${song.utageKanji || '宴'}]`, color: '#ec4899' }
          : DIFF_META[slot] ?? { short: lvEntry.name.slice(0, 3), name: lvEntry.name, color: '#64748b' };
      const pb = getPersonalBest(song.id, slot);
      const isSelected = slot === activeLv.slot;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dx-diff-btn dx-diff-slot-${slot} ${isSelected ? 'active' : ''}`;
      btn.style.setProperty('--d-color', meta.color);
      btn.innerHTML = `
        <span class="dx-diff-label">${meta.name}</span>
        <span class="dx-diff-lv">${this.formatLevelDisplay(song, lvEntry)}</span>
        <span class="dx-diff-sub">${pb ? `${pb.rank} ${pb.achievement.toFixed(1)}%` : lvEntry.constant ? `${lvEntry.constant.toFixed(1)}` : ''}</span>
      `;
      btn.onclick = () => {
        // SDGB_160 DifficultyButton: 50ms press feedback + in-place card update (zero DOM rebuild!)
        btn.classList.add('is-pressed');
        window.setTimeout(() => btn.classList.remove('is-pressed'), 55);
        this.cb.onUiDiff?.(slot);
        entry.lockedSlot = slot;
        this.preferredSlot = slot;
        this.renderFolderStats();
        this.renderCurrentView(false);
        this.triggerCenterDiffPop();
      };
      bar.appendChild(btn);
    }
  }

  private schedulePreview(): void {
    if (this.previewTimer !== null) {
      window.clearTimeout(this.previewTimer);
      this.previewTimer = null;
    }
    if (!this.previewEnabled || !this.isVisible) {
      this.stopPreview();
      return;
    }
    const song = this.entries[this.selectedIndex]?.song;
    if (!song || !song.remoteTrackUrl) {
      this.stopPreview();
      return;
    }
    if (this.lastPreviewSongId === song.id && !this.previewAudio.paused) {
      return;
    }

    this.previewTimer = window.setTimeout(() => {
      const target = this.entries[this.selectedIndex]?.song;
      if (!target || !target.remoteTrackUrl || !this.isVisible || !this.previewEnabled) return;
      void this.loadBoundedPreview(target.id, target.remoteTrackUrl);
    }, 240);
  }

  /**
   * Fetches ONLY the first ~256 KB (~8-10 seconds of MP3) using HTTP Range + ReadableStream cap
   * so song-select browsing never downloads full audio files.
   */
  private async loadBoundedPreview(songId: string, url: string): Promise<void> {
    if (this.previewAbort) {
      this.previewAbort.abort();
    }
    const ac = new AbortController();
    this.previewAbort = ac;
    this.lastPreviewSongId = songId;

    const MAX_BYTES = 262_144;
    try {
      const resp = await fetch(url, {
        headers: { Range: `bytes=0-${MAX_BYTES - 1}` },
        signal: ac.signal,
      });
      if (!resp.ok && resp.status !== 206) return;

      let chunkBytes: Uint8Array;
      if (resp.status === 206 || !resp.body) {
        chunkBytes = new Uint8Array(await resp.arrayBuffer()).slice(0, MAX_BYTES);
      } else {
        const reader = resp.body.getReader();
        const parts: Uint8Array[] = [];
        let received = 0;
        while (received < MAX_BYTES) {
          const { done, value } = await reader.read();
          if (done || !value) break;
          const take = Math.min(value.byteLength, MAX_BYTES - received);
          parts.push(value.subarray(0, take));
          received += take;
        }
        void reader.cancel().catch(() => {});
        chunkBytes = new Uint8Array(received);
        let off = 0;
        for (const p of parts) {
          chunkBytes.set(p, off);
          off += p.byteLength;
        }
      }

      if (ac.signal.aborted || !this.isVisible || !this.previewEnabled || this.lastPreviewSongId !== songId) {
        return;
      }

      if (this.previewObjectUrl) {
        URL.revokeObjectURL(this.previewObjectUrl);
      }
      const blob = new Blob([new Uint8Array(chunkBytes)], { type: 'audio/mpeg' });
      const objUrl = URL.createObjectURL(blob);
      this.previewObjectUrl = objUrl;

      this.previewAudio.pause();
      this.previewAudio.src = objUrl;
      this.previewAudio.currentTime = 0;
      void this.previewAudio.play().catch(() => {});
    } catch {
      // Ignore AbortError when scrolling quickly between songs
    }
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  private finishPointerDrag(commit: boolean): void {
    if (!this.pointerActive) return;
    const wasDraggingX = this.dragAxis === 'x';
    const frac = this.dragFrac;
    const vx = this.dragVx;

    this.pointerActive = false;
    this.pointerId = -1;
    this.dragAxis = 'none';
    this.dragFrac = 0;
    this.dragVx = 0;

    const stage = this.root.querySelector<HTMLElement>('#dxCarouselStage');
    stage?.classList.remove('is-dragging');

    if (!wasDraggingX) return;
    this.suppressClickUntil = performance.now() + 260;

    let steps = 0;
    if (commit) {
      steps = Math.round(-frac);
      if (steps === 0 && Math.abs(vx) > 0.45) {
        steps = vx < 0 ? 1 : -1;
      }
      steps = Math.max(-2, Math.min(2, steps));
    }

    if (steps !== 0) {
      this.moveSelection(steps, Math.abs(vx) > 0.85);
    } else {
      stage?.style.setProperty('--carousel-dur', '167ms');
      this.applyCarouselPoses(0, true);
    }
  }

  private bindEvents(): void {
    const q = <T extends HTMLElement>(sel: string) => this.root.querySelector<T>(sel);

    q<HTMLInputElement>('#dxSearchInput')?.addEventListener('input', (e) => {
      this.searchQuery = (e.target as HTMLInputElement).value;
      this.gridLimit = 80;
      this.applyFilter(undefined, false);
    });

    q<HTMLSelectElement>('#dxSortSelect')?.addEventListener('change', (e) => {
      this.sortMode = (e.target as HTMLSelectElement).value as SortMode;
      this.applyFilter(undefined, true);
    });

    q<HTMLInputElement>('#dxFilterBga')?.addEventListener('change', (e) => {
      this.bgaOnly = (e.target as HTMLInputElement).checked;
      this.gridLimit = 80;
      this.applyFilter(undefined, false);
    });

    const previewBtn = q<HTMLButtonElement>('#dxBtnPreviewToggle');
    previewBtn?.addEventListener('click', () => {
      this.previewEnabled = !this.previewEnabled;
      previewBtn.textContent = this.previewEnabled ? '🔊 试听' : '🔇 静音';
      previewBtn.classList.toggle('active', this.previewEnabled);
      if (this.previewEnabled) this.schedulePreview();
      else this.stopPreview();
    });

    const viewBtn = q<HTMLButtonElement>('#dxBtnViewToggle');
    viewBtn?.addEventListener('click', () => {
      this.cb.onUiTick?.();
      this.viewMode = this.viewMode === 'carousel' ? 'grid' : 'carousel';
      viewBtn.textContent = this.viewMode === 'carousel' ? '▦ 网格' : '🎡 滚轮';
      this.renderCurrentView(this.viewMode === 'carousel');
    });

    q<HTMLButtonElement>('#dxBtnImport')?.addEventListener('click', () => this.cb.onOpenImport());
    q<HTMLButtonElement>('#dxBtnSettings')?.addEventListener('click', () => this.cb.onOpenSettings());

    q<HTMLButtonElement>('#dxPrevBtn')?.addEventListener('click', () => this.moveSelection(-1));
    q<HTMLButtonElement>('#dxNextBtn')?.addEventListener('click', () => this.moveSelection(1));

    q<HTMLInputElement>('#dxScrubber')?.addEventListener('input', (e) => {
      const idx = Number((e.target as HTMLInputElement).value);
      if (!Number.isNaN(idx) && idx >= 0 && idx < this.entries.length) {
        const delta = idx - this.selectedIndex;
        if (Math.abs(delta) === 1 || Math.abs(delta) === 2) {
          this.moveSelection(delta, true);
        } else {
          this.selectedIndex = idx;
          this.renderCurrentView(true);
          this.schedulePreview();
        }
      }
    });

    q<HTMLButtonElement>('#dxGridMoreBtn')?.addEventListener('click', () => {
      this.gridLimit += 80;
      this.renderGrid();
    });

    q<HTMLButtonElement>('#dxBtnPlay')?.addEventListener('click', () => {
      const entry = this.entries[this.selectedIndex];
      if (!entry) return;
      this.cb.onUiDecide?.();
      this.cb.onPlaySong(entry.song, this.getResolvedLevel(entry).slot, false);
    });

    q<HTMLButtonElement>('#dxBtnAuto')?.addEventListener('click', () => {
      const entry = this.entries[this.selectedIndex];
      if (!entry) return;
      this.cb.onUiDecide?.();
      this.cb.onPlaySong(entry.song, this.getResolvedLevel(entry).slot, true);
    });

    // Live pointer-drag follow + velocity fling on carousel stage
    const carouselWrap = q<HTMLElement>('#dxCarouselWrap');
    carouselWrap?.addEventListener('pointerdown', (e) => {
      if (this.viewMode !== 'carousel' || this.entries.length < 2) return;
      if ((e.target as HTMLElement).closest('button, input')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      this.pointerActive = true;
      this.pointerId = e.pointerId;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.dragLastX = e.clientX;
      this.dragLastTime = performance.now();
      this.dragVx = 0;
      this.dragFrac = 0;
      this.dragAxis = 'none';
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.pointerActive || e.pointerId !== this.pointerId) return;
      const dx = e.clientX - this.dragStartX;
      const dy = e.clientY - this.dragStartY;

      if (this.dragAxis === 'none') {
        if (Math.hypot(dx, dy) < 8) return;
        if (Math.abs(dx) >= Math.abs(dy)) {
          this.dragAxis = 'x';
          this.root.querySelector<HTMLElement>('#dxCarouselStage')?.classList.add('is-dragging');
        } else {
          this.dragAxis = 'y';
          this.pointerActive = false;
          return;
        }
      }

      if (this.dragAxis === 'x') {
        const now = performance.now();
        const dt = Math.max(1, now - this.dragLastTime);
        const instVx = (e.clientX - this.dragLastX) / dt;
        this.dragVx = this.dragVx * 0.65 + instVx * 0.35;
        this.dragLastX = e.clientX;
        this.dragLastTime = now;

        const stepPx = this.isMobileViewport ? 156 : 218;
        this.dragFrac = Math.max(-1.6, Math.min(1.6, dx / stepPx));
        this.applyCarouselPoses(this.dragFrac, false);
      }
    });

    window.addEventListener('pointerup', (e) => {
      if (this.pointerActive && e.pointerId === this.pointerId) {
        this.finishPointerDrag(true);
      }
    });

    window.addEventListener('pointercancel', (e) => {
      if (this.pointerActive && e.pointerId === this.pointerId) {
        this.finishPointerDrag(false);
      }
    });

    // Smooth wheel / trackpad gesture stepping
    carouselWrap?.addEventListener(
      'wheel',
      (e) => {
        if (this.viewMode !== 'carousel') return;
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (Math.abs(delta) < 4) return;
        e.preventDefault();
        this.wheelAccum += delta;
        if (this.wheelResetTimer !== null) window.clearTimeout(this.wheelResetTimer);
        this.wheelResetTimer = window.setTimeout(() => {
          this.wheelAccum = 0;
          this.wheelResetTimer = null;
        }, 140);

        if (Math.abs(this.wheelAccum) >= 34) {
          const dir = this.wheelAccum > 0 ? 1 : -1;
          this.wheelAccum = 0;
          this.moveSelection(dir);
        }
      },
      { passive: false }
    );

    // Responsive arc recalculation & sliding category indicator sync on resize
    window.addEventListener('resize', () => {
      const nextMobile = window.innerWidth <= 520;
      if (nextMobile !== this.isMobileViewport) {
        this.isMobileViewport = nextMobile;
      }
      if (this.isVisible) {
        this.applyCarouselPoses(0, false);
        this.updateCategoryIndicator(false);
      }
    });

    // Keyboard navigation + official 2+7 chord (DX <-> STD) in Song Select
    window.addEventListener('keydown', (e) => {
      if (!this.isVisible) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      this.keysHeld.add(e.code);
      if (
        (this.keysHeld.has('Digit2') && this.keysHeld.has('Digit7')) ||
        (this.keysHeld.has('KeyD') && this.keysHeld.has('KeyQ')) ||
        e.key === 'Tab'
      ) {
        e.preventDefault();
        this.switchCounterpart();
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        this.moveSelection(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        this.moveSelection(1);
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const entry = this.entries[this.selectedIndex];
        if (!entry) return;
        const slots = entry.song.levels.map((l) => l.slot).sort((a, b) => a - b);
        const curSlot = this.getResolvedLevel(entry).slot;
        const idx = slots.indexOf(curSlot);
        const nextIdx = Math.max(0, Math.min(slots.length - 1, idx + (e.key === 'ArrowUp' ? 1 : -1)));
        if (slots[nextIdx] !== curSlot) {
          this.cb.onUiDiff?.(slots[nextIdx]);
          entry.lockedSlot = slots[nextIdx];
          this.preferredSlot = slots[nextIdx];
          this.renderFolderStats();
          this.renderCurrentView(false);
          this.triggerCenterDiffPop();
        }
      } else if (e.key === 'Enter') {
        const entry = this.entries[this.selectedIndex];
        if (entry) {
          this.cb.onUiDecide?.();
          this.cb.onPlaySong(entry.song, this.getResolvedLevel(entry).slot, false);
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keysHeld.delete(e.code);
    });
  }
}
