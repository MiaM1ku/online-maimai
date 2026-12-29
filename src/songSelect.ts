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
  6: { short: 'Re:M', name: 'Re:MASTER', color: '#d8b4fe' },
};

const FALLBACK_JACKET = './icon.svg';

/** One selectable item inside the current folder (in Level mode, locks to the exact matching difficulty slot!) */
interface SelectableEntry {
  song: LibrarySong;
  lockedSlot?: number;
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
 * Official maimai DX-faithful Song Select Screen:
 * - 6 Official Category Modes: Genre (7) / Level (23: Lv1~15) / Version (21: maimai~CiRCLE) / Rank / Favorite / All
 * - Official Arcade Sorts (Default, 50-on/A-Z sortName, Level Constant, Achievement, DX Score, BPM, Version)
 * - DX <-> Standard (`2+7` or card badge) instant chart switcher for dual-chart songs
 * - Official Utage Kanji Stamp, Comment, `?` level suffix, Note Count, Designer, and Folder Clear/SSS/FC/AP counters
 * - Touch-swipe 3D Carousel + Grid Overview + Debounced Chorus Audio Preview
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

  // Audio preview state (loads only the first ~256 KB / ~8-10 seconds via Range!)
  private previewEnabled = true;
  private previewAudio: HTMLAudioElement;
  private previewTimer: number | null = null;
  private previewAbort: AbortController | null = null;
  private previewObjectUrl: string | null = null;
  private lastPreviewSongId: string | null = null;
  private jacketUrlCache = new Map<string, string>();

  // Touch swipe & 2+7 chord detection
  private swipeStartX = 0;
  private swipeStartY = 0;
  private swipeActive = false;
  private keysHeld = new Set<string>();

  constructor(root: HTMLElement, cb: SongSelectCallbacks) {
    this.root = root;
    this.cb = cb;
    this.previewAudio = new Audio();
    this.previewAudio.crossOrigin = 'anonymous';
    this.previewAudio.volume = 0.45;
    this.previewAudio.loop = true;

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
    this.applyFilter(focusSongId);
  }

  public show(focusSongId?: string, focusSlot?: number): void {
    this.isVisible = true;
    this.favorites = loadFavorites();
    this.root.classList.remove('hidden');
    if (focusSlot) this.preferredSlot = focusSlot;
    this.applyFilter(focusSongId);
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

  private renderCategoryModeBar(): void {
    const tabs = this.root.querySelector<HTMLElement>('#dxCatModeTabs');
    if (!tabs) return;
    tabs.innerHTML = '';

    for (const m of CATEGORY_MODES) {
      const btn = document.createElement('button');
      btn.type = 'button';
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
        this.renderCategoryModeBar();
        this.renderSubFolderStrip();
        this.applyFilter();
      };
      tabs.appendChild(btn);
    }
  }

  private buildEntriesForFolder(mode: CategoryMode, subId: string): SelectableEntry[] {
    const res: SelectableEntry[] = [];

    if (mode === 'level') {
      // Official maimai DX Level folder: include every song that has a chart of exact level `subId`
      // and auto-focus that matching difficulty!
      for (const s of this.allSongs) {
        if (s.chartType === 'UTAGE') continue; // Utage lives in 宴会場, matching official cabinet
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
        this.cb.onUiTick?.();
        this.activeSubFolder = tab.id;
        this.gridLimit = 80;
        this.renderSubFolderStrip();
        this.applyFilter();
      };
      strip.appendChild(btn);
    }

    const activeMeta = subs.find((t) => t.id === this.activeSubFolder) ?? subs[0];
    if (activeMeta) {
      this.root.style.setProperty('--genre-accent', activeMeta.color);
    }

    // Smoothly keep the active folder tab in view
    const activeBtn = strip.querySelector<HTMLElement>('.dx-genre-tab.active');
    activeBtn?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }

  private applyFilter(keepSongId?: string): void {
    const q = this.searchQuery.trim().toLowerCase();
    // If user types a search query, search across ALL songs automatically so they never get stuck in a small folder!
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

    // Apply official arcade sorts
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
      // In Level folders, default official order sorts cleanly by decimal constant ascending!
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
    this.renderCurrentView();
    if (this.isVisible) this.schedulePreview();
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

  private switchCounterpart(): void {
    const cur = this.entries[this.selectedIndex];
    if (!cur?.song.counterpartId) return;
    const targetId = cur.song.counterpartId;
    const idxInFolder = this.entries.findIndex((e) => e.song.id === targetId);
    if (idxInFolder >= 0) {
      this.cb.onUiDiff?.(5);
      this.selectedIndex = idxInFolder;
      this.renderCurrentView();
      this.schedulePreview();
      return;
    }
    // If counterpart is in another version/folder, switch smoothly to ALL or same genre and focus it
    const counterpart = this.songById.get(targetId);
    if (!counterpart) return;
    this.categoryMode = 'genre';
    this.activeSubFolder = counterpart.genre || 'maimai';
    this.renderCategoryModeBar();
    this.renderSubFolderStrip();
    this.applyFilter(counterpart.id);
  }

  private moveSelection(delta: number): void {
    const n = this.entries.length;
    if (n === 0) return;
    this.cb.onUiTick?.();
    this.selectedIndex = ((this.selectedIndex + delta) % n + n) % n;
    this.renderCurrentView();
    this.schedulePreview();
  }

  private renderCurrentView(): void {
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
      this.renderCarousel();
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

  private renderCarousel(): void {
    const stage = this.root.querySelector<HTMLElement>('#dxCarouselStage');
    if (!stage) return;
    stage.innerHTML = '';

    const n = this.entries.length;
    const offsets =
      n >= 7 ? [-3, -2, -1, 0, 1, 2, 3] : Array.from({ length: n }, (_, i) => i - Math.floor(n / 2));

    for (const off of offsets) {
      const idx = ((this.selectedIndex + off) % n + n) % n;
      const entry = this.entries[idx];
      const song = entry.song;
      const lv = this.getResolvedLevel(entry);
      const pb = getPersonalBest(song.id, lv.slot);
      const isCenter = off === 0;
      const hasBga = Boolean(song.remoteVideoUrl || song.videoBlob);
      const chartTag = song.chartType || (song.source === 'builtin' ? 'LAB' : 'DX');
      const cardColor =
        song.chartType === 'UTAGE' ? '#ec4899' : DIFF_META[lv.slot]?.color ?? '#a855f7';

      const card = document.createElement('div');
      card.className = `dx-card dx-card-pos-${off < 0 ? 'm' + Math.abs(off) : off} ${isCenter ? 'is-center' : ''}`;
      card.style.setProperty('--card-diff', cardColor);

      const jacketUrl = this.getJacketSrc(song);
      const lvDisp = this.formatLevelDisplay(song, lv);
      const constStr = lv.constant ? lv.constant.toFixed(1) : lv.level;
      const isFav = this.favorites.has(song.id);
      const hasCounterpart = Boolean(song.counterpartId);
      const switchLabel = song.chartType === 'DX' ? '⇄ STD' : '⇄ DX';

      card.innerHTML = `
        <div class="dx-card-top-bar">
          <span class="dx-type-pill type-${chartTag.toLowerCase()}">${chartTag === 'STD' ? 'スタンダード' : chartTag === 'UTAGE' ? '宴' : chartTag}</span>
          ${song.version ? `<span class="dx-ver-pill">${song.version}</span>` : ''}
          ${hasBga ? `<span class="dx-bga-pill">BGA</span>` : ''}
          <span class="dx-lv-corner">Lv ${lvDisp}</span>
        </div>
        <div class="dx-jacket-frame">
          <img class="dx-jacket-img" src="${jacketUrl}" alt="" loading="lazy" />
          ${
            isCenter
              ? `<div class="dx-card-overlay-actions">
                  <button class="dx-fav-btn ${isFav ? 'active' : ''}" data-action="fav" type="button" title="加入/取消收藏">♥</button>
                  ${hasCounterpart ? `<button class="dx-switch-type-btn" data-action="switch-type" type="button" title="切换 DX / スタンダード 谱面 (官机 2+7 键)">${switchLabel}</button>` : ''}
                </div>`
              : ''
          }
          ${song.utageKanji ? `<div class="dx-utage-stamp">${this.escapeHtml(song.utageKanji)}</div>` : ''}
          ${pb ? `<div class="dx-jacket-rank-badge">${pb.rank}</div>` : ''}
        </div>
        <div class="dx-card-info">
          <div class="dx-card-title">${this.escapeHtml(song.title)}</div>
          <div class="dx-card-artist">${this.escapeHtml(song.artist)}</div>
          ${
            isCenter
              ? `${song.utageComment ? `<div class="dx-utage-comment">${this.escapeHtml(song.utageComment)}</div>` : ''}
                <div class="dx-card-meta-row">
                  <span>BPM ${Math.round(song.bpm)}</span>
                  <span>定数 ${constStr}</span>
                  ${lv.maxNotes ? `<span>NOTES ${lv.maxNotes}</span>` : ''}
                  ${lv.designer && lv.designer !== '-' ? `<span>譜面: ${this.escapeHtml(lv.designer)}</span>` : ''}
                </div>
                <div class="dx-pb-strip">
                  ${
                    pb
                      ? `<span class="dx-pb-ach">${pb.achievement.toFixed(4)}%</span>
                         <span class="dx-pb-lamp">${pb.clear_lamp}</span>
                         <span class="dx-pb-stars">${'✦'.repeat(pb.dx_stars || 0)}</span>`
                      : `<span class="dx-pb-new">NEW · 点击封面或 PLAY 开始演奏</span>`
                  }
                </div>`
              : ''
          }
        </div>
      `;

      card.onclick = (ev) => {
        const targetBtn = (ev.target as HTMLElement).closest<HTMLElement>('[data-action]');
        if (targetBtn) {
          ev.stopPropagation();
          const act = targetBtn.dataset.action;
          if (act === 'fav') {
            toggleFavorite(song.id);
            this.favorites = loadFavorites();
            if (this.categoryMode === 'favorite') {
              this.renderSubFolderStrip();
              this.applyFilter();
            } else {
              this.renderCarousel();
            }
          } else if (act === 'switch-type') {
            this.switchCounterpart();
          }
          return;
        }
        if (isCenter) {
          this.cb.onPlaySong(song, lv.slot, false);
        } else {
          this.moveSelection(off);
        }
      };

      stage.appendChild(card);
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
          this.cb.onPlaySong(song, lv.slot, false);
        } else {
          this.selectedIndex = i;
          this.renderCurrentView();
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
        // Switching difficulty in Level mode unlocks that entry's slot smoothly
        this.cb.onUiDiff?.(slot);
        entry.lockedSlot = slot;
        this.preferredSlot = slot;
        this.renderFolderStats();
        this.renderCurrentView();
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

    const MAX_BYTES = 262_144; // ~256 KB (~8-10s at 192-256 kbps MP3)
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
        // Fallback if server ignored Range: read only first MAX_BYTES then cancel stream!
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

  private bindEvents(): void {
    const q = <T extends HTMLElement>(sel: string) => this.root.querySelector<T>(sel);

    q<HTMLInputElement>('#dxSearchInput')?.addEventListener('input', (e) => {
      this.searchQuery = (e.target as HTMLInputElement).value;
      this.gridLimit = 80;
      this.applyFilter();
    });

    q<HTMLSelectElement>('#dxSortSelect')?.addEventListener('change', (e) => {
      this.sortMode = (e.target as HTMLSelectElement).value as SortMode;
      this.applyFilter();
    });

    q<HTMLInputElement>('#dxFilterBga')?.addEventListener('change', (e) => {
      this.bgaOnly = (e.target as HTMLInputElement).checked;
      this.gridLimit = 80;
      this.applyFilter();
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
      this.viewMode = this.viewMode === 'carousel' ? 'grid' : 'carousel';
      viewBtn.textContent = this.viewMode === 'carousel' ? '▦ 网格' : '🎡 滚轮';
      this.renderCurrentView();
    });

    q<HTMLButtonElement>('#dxBtnImport')?.addEventListener('click', () => this.cb.onOpenImport());
    q<HTMLButtonElement>('#dxBtnSettings')?.addEventListener('click', () => this.cb.onOpenSettings());

    q<HTMLButtonElement>('#dxPrevBtn')?.addEventListener('click', () => this.moveSelection(-1));
    q<HTMLButtonElement>('#dxNextBtn')?.addEventListener('click', () => this.moveSelection(1));

    q<HTMLInputElement>('#dxScrubber')?.addEventListener('input', (e) => {
      const idx = Number((e.target as HTMLInputElement).value);
      if (!Number.isNaN(idx) && idx >= 0 && idx < this.entries.length) {
        this.selectedIndex = idx;
        this.renderCurrentView();
        this.schedulePreview();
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

    // Touch swipe + wheel on carousel stage
    const stage = q<HTMLElement>('#dxCarouselWrap');
    stage?.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      this.swipeStartX = e.clientX;
      this.swipeStartY = e.clientY;
      this.swipeActive = true;
    });
    stage?.addEventListener('pointerup', (e) => {
      if (!this.swipeActive) return;
      this.swipeActive = false;
      const dx = e.clientX - this.swipeStartX;
      const dy = e.clientY - this.swipeStartY;
      if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        this.moveSelection(dx < 0 ? 1 : -1);
      }
    });
    stage?.addEventListener(
      'wheel',
      (e) => {
        if (this.viewMode !== 'carousel') return;
        if (Math.abs(e.deltaX) + Math.abs(e.deltaY) < 12) return;
        e.preventDefault();
        const dir = e.deltaX !== 0 ? e.deltaX : e.deltaY;
        this.moveSelection(dir > 0 ? 1 : -1);
      },
      { passive: false }
    );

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
        entry.lockedSlot = slots[nextIdx];
        this.preferredSlot = slots[nextIdx];
        this.renderFolderStats();
        this.renderCurrentView();
      } else if (e.key === 'Enter') {
        const entry = this.entries[this.selectedIndex];
        if (entry) this.cb.onPlaySong(entry.song, this.getResolvedLevel(entry).slot, false);
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keysHeld.delete(e.code);
    });
  }
}
