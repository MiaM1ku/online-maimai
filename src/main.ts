import './styles.css';
import initWasm, { WasmMaiEngine } from './wasm/maimai_engine';
import { MaiAudioEngine } from './audio';
import { MaiRenderer } from './renderer';
import { MaiInputManager } from './input';
import { MaiSongSelectView } from './songSelect';
import { trackEvent } from './analytics';
import { resolveMediaRoute } from './geoRoute';
import { BUILTIN_SONGS } from './builtinCharts';
import {
  deleteLocalSong,
  fetchRemoteLibrary,
  getLocalSongs,
  getPersonalBest,
  importRawMaidata,
  importZipFile,
  loadSettings,
  savePersonalBest,
  saveSettings,
} from './storage';
import { REMOTE_MEDIA_BASE_URL, REMOTE_MEDIA_BASE_URL_INTL } from './types';
import type {
  CenterDisplayMode,
  ChartInfo,
  FrameSnapshot,
  LibrarySong,
  MediaRouteMode,
  PlayerSettings,
  SensorMeta,
  SimaiSong,
} from './types';

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing DOM element #${id}`);
  return el as T;
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

class MaiTouchApp {
  private engine!: WasmMaiEngine;
  private audio = new MaiAudioEngine();
  private renderer!: MaiRenderer;
  private input!: MaiInputManager;
  private songSelect!: MaiSongSelectView;
  private settings: PlayerSettings = loadSettings();

  private songs: LibrarySong[] = [];
  private remoteSongs: LibrarySong[] = [];
  private songSearchQuery = '';
  private filterBgaOnly = false;
  private songRenderLimit = 60;
  private currentSong!: LibrarySong;
  private currentDiffSlot = 4;
  private chartInfo: ChartInfo | null = null;
  private lastSnap: FrameSnapshot | null = null;

  private loopA: number | null = null;
  private loopB: number | null = null;
  private resultShownForRun = false;
  private bgObjectUrl: string | null = null;
  private videoObjectUrl: string | null = null;
  private bgaVideo: HTMLVideoElement | null = null;
  private bgaHasVideoSrc = false;
  private hudCollapsed = false;
  private pendingAudioFile: File | null = null;

  private lastRafTime = 0;
  private lastBgaSyncMs = 0;
  private isSeeking = false;
  private lastHudRank = '';
  private lastHudAch = '';
  private lastHudFl = '';
  private lastHudTimeStr = '';
  private trackCount = 0;
  private splashDismissed = false;
  private wakeLock: WakeLockSentinel | null = null;
  private deferredInstallPrompt: Event & { prompt?: () => Promise<void> } | null = null;

  public async boot(): Promise<void> {
    const splashEl = byId('dxSplashScreen');
    const splashStatus = byId('dxSplashStatus');
    const params = new URLSearchParams(window.location.search);
    const skipSplash = Boolean(params.get('song') || params.get('nosplash'));
    if (skipSplash) {
      this.splashDismissed = true;
      splashEl.classList.add('hidden');
    } else {
      splashStatus.textContent = 'INITIALIZING RUST WASM ENGINE...';
    }

    await initWasm();
    this.engine = new WasmMaiEngine();

    const canvas = byId<HTMLCanvasElement>('gameCanvas');
    this.bgaVideo = byId<HTMLVideoElement>('stageBgaVideo');
    const bgaCircle = byId('stageBgaCircle');
    this.renderer = new MaiRenderer(canvas, (cx, cy, screenR) => {
      const size = Math.ceil(screenR * 2);
      bgaCircle.style.left = `${Math.round(cx - screenR)}px`;
      bgaCircle.style.top = `${Math.round(cy - screenR)}px`;
      bgaCircle.style.width = `${size}px`;
      bgaCircle.style.height = `${size}px`;
    });
    this.input = new MaiInputManager(canvas, this.renderer);

    const sensors = JSON.parse(WasmMaiEngine.get_sensor_layout()) as SensorMeta[];
    this.renderer.setSensors(sensors);

    window.addEventListener('resize', () => this.renderer.resize());
    this.registerPwa();

    this.songSelect = new MaiSongSelectView(byId('songSelectScreen'), {
      onPlaySong: async (song, slot, autoPlay) => {
        this.settings.auto_play = autoPlay;
        this.syncSettingsToUi();
        this.applyEngineSettings();
        await this.launchSongWithArcadeLoader(song, slot);
      },
      onOpenImport: () => {
        this.songSelect.stopPreview();
        byId('modalLibrary').classList.remove('hidden');
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.tab-panel').forEach((p) => p.classList.add('hidden'));
        document.querySelector('[data-tab="tabImport"]')?.classList.add('active');
        byId('tabImport').classList.remove('hidden');
      },
      onOpenSettings: () => {
        this.audio.playUiTick();
        byId('modalSettings').classList.remove('hidden');
      },
      onUiTick: () => this.audio.playUiTick(),
      onUiDiff: (slot) => this.audio.playUiDiff(slot),
      onUiDecide: () => this.audio.playUiDecide(),
    });

    this.bindUi();
    this.renderBuildTimeFooter();
    this.syncSettingsToUi();
    this.applyEngineSettings();

    if (!skipSplash) {
      splashStatus.textContent = 'LOADING SONG LIBRARY...';
    }
    await this.loadFixedRemoteLibrary();
    await this.refreshLibrary();

    // Wire Opening Splash dismiss (unlocks AudioContext cleanly + plays Decide chime!)
    if (!skipSplash) {
      splashStatus.textContent = `TOUCH SCREEN TO START · 点击屏幕进入选歌 (${this.songs.length} 曲)`;
      const dismissSplash = () => {
        if (this.splashDismissed) return;
        this.splashDismissed = true;
        this.audio.ensureContext();
        this.audio.playUiDecide();
        splashEl.classList.add('exiting');
        window.setTimeout(() => {
          splashEl.classList.add('hidden');
          // Trigger chorus preview now that audio is unlocked!
          this.songSelect.show(this.currentSong?.id, this.currentDiffSlot);
        }, 420);
      };
      splashEl.addEventListener('click', dismissSplash);
      splashEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          dismissSplash();
        }
      });
    }

    // If URL specifies `?song=...`, jump straight into Play Stage; otherwise prepare Song Select behind Splash
    const reqSong = params.get('song');
    if (reqSong) {
      const target =
        this.songs.find(
          (s) => s.id === reqSong || s.id === `remote-${reqSong}` || s.title.includes(reqSong)
        ) || this.songs[0];
      const defaultSlot =
        target.levels.find((l) => l.slot === 4)?.slot ??
        target.levels.find((l) => l.slot === 5)?.slot ??
        target.levels[0]?.slot ??
        4;
      this.enterPlayScreen();
      await this.loadSong(target, defaultSlot);
    } else {
      const focusSong =
        this.remoteSongs.find((s) => s.remoteTrackUrl && s.remoteVideoUrl) || this.songs[0];
      this.currentSong = focusSong;
      this.enterSongSelect(focusSong.id);
      if (!skipSplash) {
        // Hold audio preview until user taps the opening splash
        this.songSelect.stopPreview();
      }
    }

    this.lastRafTime = performance.now();
    requestAnimationFrame((t) => this.frameLoop(t));
  }

  private async launchSongWithArcadeLoader(song: LibrarySong, slot: number): Promise<void> {
    this.trackCount += 1;
    const loader = byId('dxTrackLoader');
    const bar = byId('loaderProgressBar');
    const status = byId('loaderStatusText');
    const lvEntry = song.levels.find((l) => l.slot === slot) ?? song.levels[0];

    byId('loaderTrackNum').textContent = `TRACK ${String(this.trackCount).padStart(2, '0')}`;
    const cType = song.chartType || (song.source === 'builtin' ? 'LAB' : 'DX');
    const typeEl = byId('loaderChartType');
    typeEl.textContent = cType === 'STD' ? 'スタンダード' : cType === 'UTAGE' ? '宴' : cType;
    typeEl.className = `dx-type-pill type-${cType.toLowerCase()}`;

    const diffEl = byId('loaderDiffPill');
    diffEl.textContent = lvEntry ? `${lvEntry.name} ${lvEntry.level}` : 'MASTER';
    byId<HTMLImageElement>('loaderJacket').src = song.remoteBgUrl || './icon.svg';
    byId('loaderTitle').textContent = song.title;
    byId('loaderArtist').textContent = song.artist;
    byId('loaderMeta').textContent = `BPM ${Math.round(song.bpm)}${lvEntry?.designer && lvEntry.designer !== '-' ? ` · 譜面制作: ${lvEntry.designer}` : ''}`;

    bar.style.width = '18%';
    status.textContent = 'LOADING CHART DATA...';
    loader.classList.remove('hidden', 'opening');

    // Switch underlying view to Play Stage behind the closed prism shutters
    this.enterPlayScreen();
    await new Promise((r) => window.setTimeout(r, 120));

    try {
      bar.style.width = '58%';
      status.textContent = 'DECODING AUDIO & BGA...';
      await this.loadSong(song, slot);

      bar.style.width = '100%';
      status.textContent = 'TRACK START!';
      this.audio.playTrackStart();
      await new Promise((r) => window.setTimeout(r, 420));

      loader.classList.add('opening');
      trackEvent('song_start', {
        song_id: song.id,
        title: song.title,
        difficulty: lvEntry?.name || String(slot),
        level: lvEntry?.level || '?',
        auto_play: this.settings.auto_play,
        has_bga: Boolean(song.remoteVideoUrl || song.videoBlob),
      });
      this.startPlayback();
      window.setTimeout(() => {
        loader.classList.add('hidden');
        loader.classList.remove('opening');
      }, 420);
    } catch (err) {
      loader.classList.add('hidden');
      loader.classList.remove('opening');
      alert(err instanceof Error ? err.message : String(err));
      this.enterSongSelect();
    }
  }

  private enterSongSelect(focusSongId?: string): void {
    this.pausePlayback();
    byId('playScreen').classList.add('hidden');
    this.songSelect.show(focusSongId ?? this.currentSong?.id, this.currentDiffSlot);
  }

  private enterPlayScreen(): void {
    this.songSelect.hide();
    byId('playScreen').classList.remove('hidden');
    this.renderer.resize();
  }

  private activeMediaRouteLabel = '--';

  /**
   * Loads the remote media library using geo-routed build-time env vars:
   * - `VITE_MEDIA_BASE_URL` (or `VITE_MEDIA_BASE_URL_CN`): China Mainland CDN
   * - `VITE_MEDIA_BASE_URL_INTL`: International CDN
   * When `media_route === 'auto'`, probes `perfops.cloudflareperf.com/cdn-cgi/trace`;
   * if `loc=CN`, selects CN route, otherwise INTL route.
   */
  private async loadFixedRemoteLibrary(): Promise<void> {
    const resolved = await resolveMediaRoute(this.settings.media_route);
    const mediaBase = resolved.url;
    this.activeMediaRouteLabel =
      resolved.active === 'cn' ? '大陆' : resolved.active === 'intl' ? '海外' : '未配置';
    const routeValEl = document.getElementById('valMediaRoute');
    if (routeValEl) {
      routeValEl.textContent = this.activeMediaRouteLabel;
      routeValEl.title = resolved.reason;
    }

    if (!mediaBase) {
      return;
    }
    try {
      const list = await fetchRemoteLibrary('./catalog.json', mediaBase);
      if (list.length > 0) {
        this.remoteSongs = list;
        return;
      }
    } catch {
      // Fallback to remote index.json directly
    }
    try {
      const list = await fetchRemoteLibrary(`${mediaBase}/index.json`, mediaBase);
      if (list.length > 0) {
        this.remoteSongs = list;
      }
    } catch (err) {
      console.warn('Failed to load remote library:', err);
    }
  }

  /**
   * Renders optional build-time footer (ICP / 公安备案号 / custom copyright) configured via
   * Vite env vars: `VITE_FOOTER_HTML`, `VITE_FOOTER_TEXT`, `VITE_ICP_TEXT`, `VITE_ICP_URL`,
   * `VITE_MPS_TEXT`, `VITE_MPS_URL`.
   */
  private renderBuildTimeFooter(): void {
    const rawHtml = (import.meta.env.VITE_FOOTER_HTML as string | undefined)?.trim();
    const icpText = (import.meta.env.VITE_ICP_TEXT as string | undefined)?.trim();
    const icpUrl =
      (import.meta.env.VITE_ICP_URL as string | undefined)?.trim() || 'https://beian.miit.gov.cn/';
    const mpsText = (import.meta.env.VITE_MPS_TEXT as string | undefined)?.trim();
    const mpsUrl =
      (import.meta.env.VITE_MPS_URL as string | undefined)?.trim() || 'https://beian.mps.gov.cn/';
    const extraText = (import.meta.env.VITE_FOOTER_TEXT as string | undefined)?.trim();

    let html = '';
    if (rawHtml) {
      html = rawHtml;
    } else {
      const parts: string[] = [
        `<a class="dx-footer-link" href="https://MiaM1ku.cn" target="_blank" rel="noopener noreferrer">MiaM1ku.cn</a>`,
        `<a class="dx-footer-link" href="https://github.com/MiaM1ku/online-maimai" target="_blank" rel="noopener noreferrer">GitHub</a>`,
      ];
      if (extraText && extraText.toLowerCase() !== 'miam1ku' && extraText.toLowerCase() !== 'miam1ku.cn') {
        parts.push(`<span>${extraText}</span>`);
      }
      if (icpText) {
        parts.push(
          `<a href="${icpUrl}" target="_blank" rel="noopener noreferrer">${icpText}</a>`
        );
      }
      if (mpsText) {
        parts.push(
          `<a href="${mpsUrl}" target="_blank" rel="noopener noreferrer">${mpsText}</a>`
        );
      }
      html = parts.join('<span class="dx-footer-sep">·</span>');
    }

    for (const id of ['dxSplashFooter', 'dxSiteFooter']) {
      const el = document.getElementById(id);
      if (!el) continue;
      if (html) {
        el.innerHTML = html;
        el.classList.remove('hidden');
        if (id === 'dxSplashFooter') {
          el.addEventListener('click', (e) => e.stopPropagation());
        }
      } else {
        el.classList.add('hidden');
      }
    }
  }

  private registerPwa(): void {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredInstallPrompt = e as Event & { prompt?: () => Promise<void> };
      byId('btnInstallPwa').classList.remove('hidden');
    });
    byId('btnInstallPwa').addEventListener('click', async () => {
      if (this.deferredInstallPrompt?.prompt) {
        trackEvent('pwa_install');
        await this.deferredInstallPrompt.prompt();
        this.deferredInstallPrompt = null;
        byId('btnInstallPwa').classList.add('hidden');
      }
    });
  }

  private async requestWakeLock(): Promise<void> {
    try {
      if ('wakeLock' in navigator && !this.wakeLock) {
        this.wakeLock = await navigator.wakeLock.request('screen');
        this.wakeLock.addEventListener('release', () => {
          this.wakeLock = null;
        });
      }
    } catch {
      // ignore unsupported wakeLock
    }
  }

  private async refreshLibrary(): Promise<void> {
    const locals = await getLocalSongs();
    // Put remote official songs + local imported songs first, built-in practice songs right alongside
    this.songs = [...this.remoteSongs, ...locals, ...BUILTIN_SONGS];
    this.songSelect?.setSongs(this.songs, this.currentSong?.id);
    this.renderSongList();
  }

  private async loadSong(song: LibrarySong, preferredSlot?: number): Promise<void> {
    this.pausePlayback();
    this.clearLoop();
    this.resultShownForRun = false;

    // Fetch remote maidata on demand if not yet cached
    let maidata = song.maidata;
    if (!maidata && song.remoteMaidataUrl) {
      const resp = await fetch(song.remoteMaidataUrl);
      if (!resp.ok) throw new Error(`加载远程谱面失败 (HTTP ${resp.status})`);
      maidata = await resp.text();
      song.maidata = maidata;
    }

    const targetSlot = preferredSlot ?? song.levels[song.levels.length - 1]?.slot ?? 5;
    const parsedMeta = JSON.parse(this.engine.load_maidata(maidata, targetSlot)) as SimaiSong;
    const resolvedSlot =
      parsedMeta.difficulties.find((d) => d.slot === targetSlot)?.slot ??
      parsedMeta.difficulties[0]?.slot ??
      5;

    this.currentSong = song;
    this.currentDiffSlot = resolvedSlot;
    this.chartInfo = JSON.parse(this.engine.get_chart_info()) as ChartInfo;
    this.syncSlidePathsToRenderer();

    // Background image (DOM underlay inside #stageBgaCircle)
    if (this.bgObjectUrl) {
      URL.revokeObjectURL(this.bgObjectUrl);
      this.bgObjectUrl = null;
    }
    const bgImgEl = byId<HTMLImageElement>('stageBgImage');
    let bgSrc: string | null = null;
    if (song.bgBlob) {
      this.bgObjectUrl = URL.createObjectURL(song.bgBlob);
      bgSrc = this.bgObjectUrl;
    } else if (song.remoteBgUrl) {
      bgSrc = song.remoteBgUrl;
    }
    if (bgSrc) {
      bgImgEl.src = bgSrc;
      bgImgEl.classList.remove('hidden');
    } else {
      bgImgEl.removeAttribute('src');
      bgImgEl.classList.add('hidden');
    }

    // Hardware-composited DOM BGA Video (`pv.mp4` / `pv.webm`) synced to audio clock
    this.disposeBgaVideo();
    let videoSrc: string | null = null;
    if (song.videoBlob) {
      this.videoObjectUrl = URL.createObjectURL(song.videoBlob);
      videoSrc = this.videoObjectUrl;
    } else if (song.remoteVideoUrl) {
      videoSrc = song.remoteVideoUrl;
    }
    if (videoSrc && this.bgaVideo) {
      this.bgaHasVideoSrc = true;
      this.bgaVideo.src = videoSrc;
      this.bgaVideo.playbackRate = this.settings.playback_speed;
      this.bgaVideo.load();
      this.bgaVideo.classList.toggle('hidden', !this.settings.show_bga);
    }

    // Audio track (real audio file or built-in procedural synth)
    if (song.audioBlob) {
      await this.audio.loadTrackBlob(song.audioBlob);
    } else if (song.remoteTrackUrl) {
      try {
        await this.audio.loadTrackUrl(song.remoteTrackUrl);
      } catch {
        this.audio.enableSynthBgm(parsedMeta.whole_bpm, 0, parsedMeta.first_offset);
      }
    } else {
      this.audio.enableSynthBgm(
        parsedMeta.whole_bpm,
        song.synthPreset ?? 0,
        parsedMeta.first_offset
      );
    }

    this.audio.setPlaybackRate(this.settings.playback_speed);
    this.audio.seek(0);
    this.engine.seek(0);

    this.renderHeaderMeta(parsedMeta);
    this.renderSongList();
    this.updateOverlay(true, '点击开始练习');
    this.stepOnceAt(0);
  }

  private selectDifficulty(slot: number): void {
    this.pausePlayback();
    this.clearLoop();
    this.resultShownForRun = false;
    this.chartInfo = JSON.parse(this.engine.select_difficulty(slot)) as ChartInfo;
    this.currentDiffSlot = slot;
    this.syncSlidePathsToRenderer();
    this.audio.seek(0);
    this.engine.seek(0);

    // Refresh active pill + PB
    document.querySelectorAll<HTMLButtonElement>('#diffTabs .diff-pill').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.slot) === slot);
    });
    this.updatePbLabel();
    this.updateOverlay(true, '点击开始练习');
    this.stepOnceAt(0);
  }

  private renderHeaderMeta(songMeta: SimaiSong): void {
    byId('hudTitle').textContent = songMeta.title;
    byId('hudArtist').textContent = songMeta.artist;
    byId('hudBpm').textContent = `BPM ${Math.round(songMeta.whole_bpm)}`;

    const tabs = byId('diffTabs');
    tabs.innerHTML = '';
    for (const d of songMeta.difficulties) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `diff-pill diff-slot-${d.slot} ${d.slot === this.currentDiffSlot ? 'active' : ''}`;
      btn.dataset.slot = String(d.slot);
      btn.textContent = `${d.name} ${d.level}`;
      btn.onclick = () => this.selectDifficulty(d.slot);
      tabs.appendChild(btn);
    }
    this.updatePbLabel();

    const dur = Math.max(this.chartInfo?.duration ?? 10, this.audio.getTrackDuration());
    const seek = byId<HTMLInputElement>('seekSlider');
    seek.max = dur.toFixed(2);
    seek.value = '0';
    byId('timeCur').textContent = '0:00';
    byId('timeDur').textContent = formatTime(dur);
  }

  private updatePbLabel(): void {
    const pb = getPersonalBest(this.currentSong.id, this.currentDiffSlot);
    byId('hudPb').textContent = pb
      ? `PB ${pb.achievement.toFixed(2)}% (${pb.rank})`
      : 'PB --';
  }

  private disposeBgaVideo(): void {
    this.bgaHasVideoSrc = false;
    if (this.bgaVideo) {
      this.bgaVideo.pause();
      this.bgaVideo.removeAttribute('src');
      this.bgaVideo.load();
      this.bgaVideo.classList.add('hidden');
    }
    if (this.videoObjectUrl) {
      URL.revokeObjectURL(this.videoObjectUrl);
      this.videoObjectUrl = null;
    }
  }

  private setHudCollapsed(collapsed: boolean): void {
    this.hudCollapsed = collapsed;
    byId('playScreen').classList.toggle('hud-collapsed', collapsed);
    byId('immersiveDock').classList.toggle('hidden', !collapsed);
    requestAnimationFrame(() => this.renderer.resize());
  }

  private syncBgaVideo(songTime: number, playing: boolean, force = false): void {
    const vid = this.bgaVideo;
    if (!vid || !this.bgaHasVideoSrc || !this.settings.show_bga) {
      if (vid) {
        if (!vid.paused) vid.pause();
        vid.classList.add('hidden');
      }
      return;
    }
    vid.classList.remove('hidden');

    const nowMs = performance.now();
    if (!force && playing && nowMs - this.lastBgaSyncMs < 250) {
      return;
    }
    this.lastBgaSyncMs = nowMs;

    const baseRate = this.settings.playback_speed;
    if (playing) {
      if (vid.paused && vid.readyState >= 2) {
        void vid.play().catch(() => {});
      }
      if (vid.readyState >= 2) {
        const drift = vid.currentTime - songTime;
        if (force || Math.abs(drift) > 0.55) {
          // Hard seek only on explicit seeks / A-B loop / large drift (avoids decode stalls!)
          try {
            vid.currentTime = Math.max(0, songTime);
          } catch {
            // ignore seek before metadata
          }
          if (Math.abs(vid.playbackRate - baseRate) > 0.005) {
            vid.playbackRate = baseRate;
          }
        } else if (Math.abs(drift) > 0.08) {
          // Smoothly nudge video playbackRate to stay synced without dropping frames
          const targetRate = Math.max(0.25, Math.min(2.0, baseRate * (drift > 0 ? 0.96 : 1.04)));
          if (Math.abs(vid.playbackRate - targetRate) > 0.005) {
            vid.playbackRate = targetRate;
          }
        } else if (Math.abs(vid.playbackRate - baseRate) > 0.005) {
          vid.playbackRate = baseRate;
        }
      }
    } else {
      if (!vid.paused) vid.pause();
      if (Math.abs(vid.playbackRate - baseRate) > 0.005) {
        vid.playbackRate = baseRate;
      }
      if (vid.readyState >= 2 && (force || Math.abs(vid.currentTime - songTime) > 0.12)) {
        try {
          vid.currentTime = Math.max(0, songTime);
        } catch {
          // ignore
        }
      }
    }
  }

  private startPlayback(): void {
    this.audio.ensureContext();
    void this.requestWakeLock();
    const cur = this.audio.getCurrentTime();
    const dur = this.getEffectiveDuration();
    if (cur >= dur - 0.3) {
      this.restartPlayback();
      return;
    }
    this.audio.play(cur);
    this.syncBgaVideo(cur, true, true);
    this.updateOverlay(false);
    byId('btnPlayPause').textContent = '⏸ 暂停';
    byId('btnImmPause').textContent = '⏸';
  }

  private pausePlayback(): void {
    this.audio.pause();
    this.syncBgaVideo(this.audio.getCurrentTime(), false, true);
    byId('btnPlayPause').textContent = '▶ 播放';
    byId('btnImmPause').textContent = '▶';
    this.updateOverlay(true, '已暂停 · 点击继续');
  }

  private restartPlayback(): void {
    this.resultShownForRun = false;
    const startAt = this.loopA ?? 0;
    this.engine.seek(startAt);
    this.audio.play(startAt);
    this.syncBgaVideo(startAt, true, true);
    this.updateOverlay(false);
    byId('btnPlayPause').textContent = '⏸ 暂停';
    byId('btnImmPause').textContent = '⏸';
    void this.requestWakeLock();
  }

  private updateOverlay(show: boolean, label?: string): void {
    const ov = byId('startOverlay');
    ov.classList.toggle('hidden', !show);
    if (label) byId('bigPlayText').textContent = label;
  }

  private getEffectiveDuration(): number {
    return Math.max(this.chartInfo?.duration ?? 10, this.audio.getTrackDuration());
  }

  private clearLoop(): void {
    this.loopA = null;
    this.loopB = null;
    byId('btnLoopClear').classList.add('hidden');
    byId('loopHighlight').classList.add('hidden');
    byId('btnLoopA').classList.remove('btn-active');
    byId('btnLoopB').classList.remove('btn-active');
  }

  private updateLoopVisual(): void {
    const hl = byId('loopHighlight');
    const clearBtn = byId('btnLoopClear');
    const dur = this.getEffectiveDuration();
    if (this.loopA !== null && this.loopB !== null && this.loopB > this.loopA + 0.5) {
      const leftPct = (this.loopA / dur) * 100;
      const widthPct = ((this.loopB - this.loopA) / dur) * 100;
      hl.style.left = `${leftPct}%`;
      hl.style.width = `${widthPct}%`;
      hl.classList.remove('hidden');
      clearBtn.classList.remove('hidden');
    } else {
      hl.classList.add('hidden');
      clearBtn.classList.toggle('hidden', this.loopA === null && this.loopB === null);
    }
  }

  private syncSlidePathsToRenderer(): void {
    try {
      const paths = JSON.parse(this.engine.get_slide_paths());
      this.renderer.setSlidePaths(paths);
    } catch {
      this.renderer.setSlidePaths([]);
    }
  }

  private stepOnceAt(songTime: number): void {
    const snapJson = this.engine.step(songTime, 0, new Float32Array(0), 0);
    this.lastSnap = JSON.parse(snapJson) as FrameSnapshot;
    this.updateLiveHud(this.lastSnap);
  }

  private frameLoop(nowMs: number): void {
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastRafTime) / 1000));
    this.lastRafTime = nowMs;

    const playing = this.audio.getIsPlaying();
    let songTime = this.audio.getCurrentTime();
    const dur = this.getEffectiveDuration();

    if (playing) {
      // Handle A-B section loop!
      if (this.loopA !== null && this.loopB !== null && this.loopB > this.loopA + 0.5) {
        if (songTime >= this.loopB) {
          songTime = this.loopA;
          this.engine.seek(this.loopA);
          this.audio.play(this.loopA);
          this.syncBgaVideo(this.loopA, true, true);
        }
      }

      this.audio.tickSynthBgm(songTime);
      this.syncBgaVideo(songTime, true);

      const touchSegs = this.input.consumeTouchSegments();
      const keyMask = this.input.getKeyButtonMask();
      const snapJson = this.engine.step_rich(
        songTime,
        dt * this.settings.playback_speed,
        touchSegs,
        keyMask
      );
      const snap = JSON.parse(snapJson) as FrameSnapshot;
      this.lastSnap = snap;

      this.audio.playSounds(snap.sounds);
      this.updateLiveHud(snap);

      if (!this.isSeeking) {
        const timeStr = formatTime(songTime);
        if (timeStr !== this.lastHudTimeStr) {
          this.lastHudTimeStr = timeStr;
          const seek = byId<HTMLInputElement>('seekSlider');
          seek.value = Math.min(dur, songTime).toFixed(2);
          byId('timeCur').textContent = timeStr;
        }
      }

      // Auto-open Result modal at end of full song (when not A-B looping)
      if (
        (snap.finished || songTime >= dur) &&
        this.loopA === null &&
        !this.resultShownForRun
      ) {
        this.resultShownForRun = true;
        this.audio.pause();
        byId('btnPlayPause').textContent = '▶ 播放';
        this.showResultModal();
      }
    }

    this.renderer.render(
      this.lastSnap,
      this.settings,
      this.input.getVisualTouches(),
      !this.input.isTouchDevice
    );

    requestAnimationFrame((t) => this.frameLoop(t));
  }

  private updateLiveHud(snap: FrameSnapshot): void {
    const sc = snap.score;
    const ach = `${sc.achievement.toFixed(4)}%`;
    const fl = `F:${sc.fast_count} L:${sc.late_count}`;
    if (sc.rank !== this.lastHudRank) {
      this.lastHudRank = sc.rank;
      byId('hudRank').textContent = sc.rank;
    }
    if (ach !== this.lastHudAch) {
      this.lastHudAch = ach;
      byId('hudAch').textContent = ach;
    }
    if (fl !== this.lastHudFl) {
      this.lastHudFl = fl;
      byId('hudFl').textContent = fl;
    }
  }

  private showResultModal(): void {
    if (!this.lastSnap) return;
    const sc = this.lastSnap.score;

    // Save PB only on real manual runs (non-AutoPlay, 1.0x speed, full chart from 0)
    let isNewRecord = false;
    if (
      !this.settings.auto_play &&
      Math.abs(this.settings.playback_speed - 1.0) < 0.01 &&
      this.loopA === null &&
      sc.judged_notes > 0
    ) {
      isNewRecord = savePersonalBest(this.currentSong.id, this.currentDiffSlot, {
        achievement: sc.achievement,
        rank: sc.rank,
        clear_lamp: sc.clear_lamp,
        dx_score: sc.dx_score,
        max_dx_score: sc.max_dx_score,
        dx_stars: sc.dx_stars,
        updatedAt: Date.now(),
      });
      this.updatePbLabel();
    }

    trackEvent('song_finish', {
      song_id: this.currentSong?.id || '',
      title: this.chartInfo?.title || '',
      difficulty: this.chartInfo?.difficulty_name || '',
      level: this.chartInfo?.level || '',
      achievement: Number(sc.achievement.toFixed(4)),
      rank: sc.rank,
      clear_lamp: sc.clear_lamp,
      dx_score: sc.dx_score,
      auto_play: this.settings.auto_play,
    });

    const rowHtml = (name: string, c: { critical: number; perfect: number; great: number; good: number; miss: number }) => `
      <tr>
        <td style="text-align:left;font-weight:700">${name}</td>
        <td class="col-cp">${c.critical}</td>
        <td class="col-p">${c.perfect}</td>
        <td class="col-gr">${c.great}</td>
        <td class="col-gd">${c.good}</td>
        <td class="col-ms">${c.miss}</td>
      </tr>
    `;

    byId('resultContent').innerHTML = `
      <div class="result-hero">
        <div>
          <div style="font-size:13px;color:#94a3b8">${this.chartInfo?.title ?? ''} · ${this.chartInfo?.difficulty_name ?? ''} ${this.chartInfo?.level ?? ''}</div>
          <div id="resultAchNum" class="result-ach">0.0000%</div>
          <div style="font-size:12px;color:#94a3b8;margin-top:2px">
            基础分 ${sc.base_pct.toFixed(4)}% + 绝赞奖励 ${sc.break_bonus_pct.toFixed(4)}%
          </div>
          <div class="result-badges">
            ${sc.clear_lamp !== 'NONE' ? `<span class="lamp-badge">${sc.clear_lamp}</span>` : ''}
            ${this.settings.auto_play ? `<span class="lamp-badge">AUTOPLAY</span>` : ''}
            ${isNewRecord ? `<span class="new-record-badge">NEW RECORD!</span>` : ''}
          </div>
        </div>
        <div id="resultRankBadge" class="result-rank" style="opacity:0">${sc.rank}</div>
      </div>

      <div class="result-stats-grid">
        <div class="stat-card">
          <div class="stat-k">DX SCORE ${'✦'.repeat(sc.dx_stars)}</div>
          <div class="stat-v">${sc.dx_score} / ${sc.max_dx_score}</div>
        </div>
        <div class="stat-card">
          <div class="stat-k">MAX COMBO</div>
          <div class="stat-v">${sc.max_combo} / ${sc.total_notes}</div>
        </div>
        <div class="stat-card">
          <div class="stat-k">FAST / LATE</div>
          <div class="stat-v"><span style="color:#38bdf8">${sc.fast_count}</span> / <span style="color:#fb7185">${sc.late_count}</span></div>
        </div>
        <div class="stat-card">
          <div class="stat-k">CLASSIC 原始分</div>
          <div class="stat-v">${sc.classic_score.toLocaleString()}</div>
        </div>
      </div>

      <table class="judge-table">
        <thead>
          <tr>
            <th style="text-align:left">音符类型</th>
            <th class="col-cp">CRITICAL</th>
            <th class="col-p">PERFECT</th>
            <th class="col-gr">GREAT</th>
            <th class="col-gd">GOOD</th>
            <th class="col-ms">MISS</th>
          </tr>
        </thead>
        <tbody>
          ${rowHtml('TAP', sc.tap)}
          ${rowHtml('HOLD', sc.hold)}
          ${rowHtml('SLIDE', sc.slide)}
          ${rowHtml('TOUCH', sc.touch)}
          ${rowHtml('BREAK', sc.brk)}
          ${rowHtml('TOTAL', sc.total)}
        </tbody>
      </table>
    `;

    byId('modalResult').classList.remove('hidden');

    // Arcade Result Fanfare + Achievement count-up + Rank Slam animation!
    this.audio.playResultFanfare(
      sc.achievement >= 97.0,
      sc.clear_lamp === 'AP' || sc.clear_lamp === 'AP+'
    );
    const achEl = document.getElementById('resultAchNum');
    const rankEl = document.getElementById('resultRankBadge');
    const targetAch = sc.achievement;
    const startMs = performance.now();
    const animDur = 780;
    const tickAch = (now: number) => {
      const p = Math.min(1, (now - startMs) / animDur);
      const eased = 1 - Math.pow(1 - p, 3);
      if (achEl) achEl.textContent = `${(targetAch * eased).toFixed(4)}%`;
      if (p < 1) {
        requestAnimationFrame(tickAch);
      } else if (rankEl) {
        rankEl.classList.add('rank-slam');
      }
    };
    requestAnimationFrame(tickAch);
  }

  private renderSongList(): void {
    const container = byId('songList');
    container.innerHTML = '';

    const q = this.songSearchQuery.trim().toLowerCase();
    const filtered = this.songs.filter((song) => {
      if (this.filterBgaOnly && !song.remoteVideoUrl && !song.videoBlob) {
        return false;
      }
      if (!q) return true;
      return (
        song.title.toLowerCase().includes(q) ||
        song.artist.toLowerCase().includes(q) ||
        song.id.toLowerCase().includes(q)
      );
    });

    const countEl = document.getElementById('songCountLabel');
    if (countEl) {
      countEl.textContent = `共 ${filtered.length} 首`;
    }

    const visible = filtered.slice(0, this.songRenderLimit);
    const moreWrap = document.getElementById('songMoreWrap');
    if (moreWrap) {
      moreWrap.classList.toggle('hidden', filtered.length <= visible.length);
    }

    for (const song of visible) {
      const card = document.createElement('div');
      card.className = `song-card ${this.currentSong?.id === song.id ? 'active' : ''}`;

      const badgeLabel =
        song.source === 'builtin' ? '内置' : song.source === 'local' ? '本地' : '官谱';
      const hasBga = Boolean(song.remoteVideoUrl || song.videoBlob);

      const info = document.createElement('div');
      info.className = 'song-card-info';
      info.innerHTML = `
        <div class="song-card-title">
          <span>${song.title}</span>
          <span class="badge-src ${song.source}">${badgeLabel}</span>
          ${hasBga ? '<span class="badge-src bga">BGA</span>' : ''}
        </div>
        <div class="song-card-sub">${song.artist} · BPM ${Math.round(song.bpm)}</div>
      `;

      const actions = document.createElement('div');
      actions.className = 'song-card-actions';

      for (const lv of song.levels) {
        const pb = getPersonalBest(song.id, lv.slot);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `diff-pill active diff-slot-${lv.slot}`;
        btn.textContent = pb ? `${lv.name} ${lv.level} (${pb.rank})` : `${lv.name} ${lv.level}`;
        btn.onclick = async () => {
          byId('modalLibrary').classList.add('hidden');
          this.enterPlayScreen();
          try {
            await this.loadSong(song, lv.slot);
          } catch (err) {
            alert(err instanceof Error ? err.message : String(err));
          }
        };
        actions.appendChild(btn);
      }

      if (song.source === 'local') {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn-ctrl';
        delBtn.textContent = '删';
        delBtn.onclick = async () => {
          await deleteLocalSong(song.id);
          await this.refreshLibrary();
        };
        actions.appendChild(delBtn);
      }

      card.appendChild(info);
      card.appendChild(actions);
      container.appendChild(card);
    }
  }

  private applyEngineSettings(): void {
    this.engine.update_settings(
      JSON.stringify({
        note_speed: this.settings.note_speed,
        touch_speed: this.settings.touch_speed,
        offset_a_ms: this.settings.offset_a_ms,
        offset_b_ms: this.settings.offset_b_ms,
        slide_offset_ms: this.settings.slide_offset_ms,
        slide_hit_scale: this.settings.slide_hit_scale,
        show_outer_buttons: this.settings.show_outer_buttons,
        auto_play: this.settings.auto_play,
        h_mirror: this.settings.h_mirror,
        v_mirror: this.settings.v_mirror,
      })
    );
    this.renderer.setShowOuterButtons(this.settings.show_outer_buttons);
    this.syncSlidePathsToRenderer();
    this.audio.updateVolumes(this.settings);
    this.audio.setPlaybackRate(this.settings.playback_speed);
    byId('stageBgaDim').style.background = `rgba(6, 10, 18, ${this.settings.bg_dim})`;
    saveSettings(this.settings);

    const autoBtn = byId('btnAutoPlay');
    autoBtn.textContent = this.settings.auto_play ? 'AUTO' : '手打';
    autoBtn.classList.toggle('btn-active', this.settings.auto_play);
    byId('btnSpeedCycle').textContent = `${this.settings.playback_speed.toFixed(2)}x`;
  }

  private syncSettingsToUi(): void {
    const s = this.settings;
    byId<HTMLInputElement>('setNoteSpeed').value = String(s.note_speed);
    byId('valNoteSpeed').textContent = s.note_speed.toFixed(2);

    byId<HTMLInputElement>('setTouchSpeed').value = String(s.touch_speed);
    byId('valTouchSpeed').textContent = s.touch_speed.toFixed(2);

    byId<HTMLInputElement>('setPlaybackSpeed').value = String(s.playback_speed);
    byId('valPlaybackSpeed').textContent = `${s.playback_speed.toFixed(2)}x`;

    byId<HTMLInputElement>('setSlideOffset').value = String(s.slide_offset_ms);
    byId('valSlideOffset').textContent = `${s.slide_offset_ms >= 0 ? '+' : ''}${(s.slide_offset_ms / 300).toFixed(1)}`;

    byId<HTMLInputElement>('setSlideHitScale').value = String(s.slide_hit_scale);
    byId('valSlideHitScale').textContent = `${s.slide_hit_scale.toFixed(2)}x`;

    byId<HTMLInputElement>('setOffsetA').value = String(s.offset_a_ms);
    byId<HTMLInputElement>('setOffsetB').value = String(s.offset_b_ms);

    byId<HTMLInputElement>('setNoteScale').value = String(s.note_scale);
    byId('valNoteScale').textContent = `${s.note_scale.toFixed(2)}x`;

    byId<HTMLInputElement>('setBgDim').value = String(s.bg_dim);
    byId('valBgDim').textContent = `${Math.round(s.bg_dim * 100)}%`;

    byId<HTMLSelectElement>('setCenterDisplay').value = s.center_display;
    const routeSel = byId<HTMLSelectElement>('setMediaRoute');
    routeSel.value = s.media_route || 'auto';
    byId('valMediaRoute').textContent = this.activeMediaRouteLabel;
    // Hide route selector only if neither CN nor INTL env var is configured at build time
    byId('mediaRouteRow').classList.toggle(
      'hidden',
      !REMOTE_MEDIA_BASE_URL && !REMOTE_MEDIA_BASE_URL_INTL
    );
    byId<HTMLInputElement>('setAutoPlay').checked = s.auto_play;
    byId<HTMLInputElement>('setHMirror').checked = s.h_mirror;
    byId<HTMLInputElement>('setVMirror').checked = s.v_mirror;
    byId<HTMLInputElement>('setShowOuterButtons').checked = s.show_outer_buttons;
    byId<HTMLInputElement>('setShowSensors').checked = s.show_sensors;
    byId<HTMLInputElement>('setShowFastLate').checked = s.show_fast_late;
    byId<HTMLInputElement>('setShowTouchPts').checked = s.show_touch_points;
    byId<HTMLInputElement>('setShowBga').checked = s.show_bga;
    byId<HTMLInputElement>('setShowFps').checked = s.show_fps;

    byId<HTMLInputElement>('setVolBgm').value = String(s.vol_bgm);
    byId('valVolBgm').textContent = `${Math.round(s.vol_bgm * 100)}%`;

    byId<HTMLInputElement>('setVolAnswer').value = String(s.vol_answer);
    byId('valVolAnswer').textContent = `${Math.round(s.vol_answer * 100)}%`;

    byId<HTMLInputElement>('setVolJudge').value = String(s.vol_judge);
    byId('valVolJudge').textContent = `${Math.round(s.vol_judge * 100)}%`;

    byId<HTMLInputElement>('setVolSlide').value = String(s.vol_slide);
    byId('valVolSlide').textContent = `${Math.round(s.vol_slide * 100)}%`;

    byId<HTMLInputElement>('inputRemoteUrl').value = s.remote_library_url;
  }

  private bindUi(): void {
    // Back to Song Select screen
    byId('btnBackSelect').onclick = () => {
      if (this.hudCollapsed) this.setHudCollapsed(false);
      this.enterSongSelect();
    };

    // Collapsible Immersive Play Mode (inspired by web-mai-chart-x _play/)
    byId('btnCollapseHud').onclick = () => this.setHudCollapsed(true);
    byId('btnExpandHud').onclick = () => this.setHudCollapsed(false);
    byId('btnImmPause').onclick = () => {
      if (this.audio.getIsPlaying()) this.pausePlayback();
      else this.startPlayback();
    };

    // Play / Pause / Restart
    byId('btnBigPlay').onclick = () => this.startPlayback();
    byId('btnPlayPause').onclick = () => {
      if (this.audio.getIsPlaying()) this.pausePlayback();
      else this.startPlayback();
    };
    byId('btnRestart').onclick = () => this.restartPlayback();

    // Seek bar
    const seek = byId<HTMLInputElement>('seekSlider');
    seek.addEventListener('pointerdown', () => {
      this.isSeeking = true;
    });
    seek.addEventListener('input', () => {
      const t = Number(seek.value);
      byId('timeCur').textContent = formatTime(t);
    });
    seek.addEventListener('change', () => {
      this.isSeeking = false;
      const t = Number(seek.value);
      this.resultShownForRun = false;
      this.engine.seek(t);
      this.audio.seek(t);
      this.syncBgaVideo(t, this.audio.getIsPlaying(), true);
      this.stepOnceAt(t);
    });

    // A-B Loop controls
    byId('btnLoopA').onclick = () => {
      this.loopA = this.audio.getCurrentTime();
      byId('btnLoopA').classList.add('btn-active');
      if (this.loopB !== null && this.loopB <= this.loopA + 0.5) {
        this.loopB = null;
        byId('btnLoopB').classList.remove('btn-active');
      }
      this.updateLoopVisual();
    };
    byId('btnLoopB').onclick = () => {
      const cur = this.audio.getCurrentTime();
      if (this.loopA === null) this.loopA = 0;
      if (cur > this.loopA + 0.5) {
        this.loopB = cur;
        byId('btnLoopB').classList.add('btn-active');
        this.updateLoopVisual();
      }
    };
    byId('btnLoopClear').onclick = () => this.clearLoop();

    // Speed cycle & AutoPlay quick toggles
    const speedPresets = [0.5, 0.75, 1.0, 1.25];
    byId('btnSpeedCycle').onclick = () => {
      const idx = speedPresets.findIndex((p) => Math.abs(p - this.settings.playback_speed) < 0.03);
      this.settings.playback_speed = speedPresets[(idx + 1) % speedPresets.length];
      this.syncSettingsToUi();
      this.applyEngineSettings();
    };
    byId('btnAutoPlay').onclick = () => {
      this.settings.auto_play = !this.settings.auto_play;
      this.syncSettingsToUi();
      this.applyEngineSettings();
    };

    // Cycle center display by tapping score pill
    const centerModes: CenterDisplayMode[] = ['ach_add', 'ach_sub_101', 'combo', 'dx_score'];
    byId('liveScorePill').onclick = () => {
      const idx = centerModes.indexOf(this.settings.center_display);
      this.settings.center_display = centerModes[(idx + 1) % centerModes.length];
      this.syncSettingsToUi();
      saveSettings(this.settings);
    };

    // Modals open / close
    byId('btnLibrary').onclick = () => {
      this.pausePlayback();
      byId('modalLibrary').classList.remove('hidden');
    };
    byId('btnSettings').onclick = () => {
      byId('modalSettings').classList.remove('hidden');
    };
    byId('btnShowResult').onclick = () => {
      this.pausePlayback();
      this.showResultModal();
    };
    byId('btnFullscreen').onclick = () => {
      if (!document.fullscreenElement) {
        void document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        void document.exitFullscreen?.().catch(() => {});
      }
    };

    document.querySelectorAll<HTMLButtonElement>('.btn-close').forEach((btn) => {
      btn.onclick = () => {
        const target = btn.dataset.close;
        if (target) byId(target).classList.add('hidden');
      };
    });

    // Result modal buttons
    byId('btnResRetry').onclick = () => {
      byId('modalResult').classList.add('hidden');
      this.restartPlayback();
    };
    byId('btnResClose').onclick = () => {
      byId('modalResult').classList.add('hidden');
    };
    byId('btnResLibrary').onclick = () => {
      byId('modalResult').classList.add('hidden');
      this.enterSongSelect();
    };

    // Library search & filter
    byId<HTMLInputElement>('songSearchInput').addEventListener('input', (e) => {
      this.songSearchQuery = (e.target as HTMLInputElement).value;
      this.songRenderLimit = 60;
      this.renderSongList();
    });
    byId<HTMLInputElement>('filterBgaOnly').addEventListener('change', (e) => {
      this.filterBgaOnly = (e.target as HTMLInputElement).checked;
      this.songRenderLimit = 60;
      this.renderSongList();
    });
    byId('btnLoadMoreSongs').onclick = () => {
      this.songRenderLimit += 80;
      this.renderSongList();
    };

    // Library tabs
    document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
      btn.onclick = () => {
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.tab-panel').forEach((p) => p.classList.add('hidden'));
        btn.classList.add('active');
        const tabId = btn.dataset.tab;
        if (tabId) byId(tabId).classList.remove('hidden');
      };
    });

    // ZIP Importer (file picker + drag & drop)
    const handleZipFiles = async (files: FileList | null) => {
      if (!files || files.length === 0) return;
      const status = byId('importStatus');
      status.textContent = '正在解析压缩包...';
      try {
        let lastImported: LibrarySong | null = null;
        for (const f of Array.from(files)) {
          lastImported = await importZipFile(f);
        }
        await this.refreshLibrary();
        if (lastImported) {
          trackEvent('chart_import', { source: 'zip' });
          status.textContent = `已导入「${lastImported.title}」`;
          byId('modalLibrary').classList.add('hidden');
          this.enterPlayScreen();
          await this.loadSong(lastImported);
        }
      } catch (err) {
        status.textContent = err instanceof Error ? err.message : String(err);
      }
    };

    byId<HTMLInputElement>('inputZip').addEventListener('change', (e) => {
      void handleZipFiles((e.target as HTMLInputElement).files);
    });

    const dz = byId('dropZone');
    dz.addEventListener('dragover', (e) => {
      e.preventDefault();
      dz.classList.add('dragover');
    });
    dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('dragover');
      void handleZipFiles(e.dataTransfer?.files ?? null);
    });

    // Manual maidata.txt + audio import
    byId<HTMLInputElement>('inputMaidataFile').addEventListener('change', async (e) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (f) {
        byId<HTMLTextAreaElement>('pasteSimai').value = await f.text();
      }
    });
    byId<HTMLInputElement>('inputAudioFile').addEventListener('change', (e) => {
      const f = (e.target as HTMLInputElement).files?.[0] ?? null;
      this.pendingAudioFile = f;
      byId('selectedAudioName').textContent = f ? `已选音频: ${f.name}` : '未选择音频';
    });
    byId('btnImportRaw').onclick = async () => {
      const status = byId('importStatus');
      const text = byId<HTMLTextAreaElement>('pasteSimai').value;
      try {
        const song = await importRawMaidata(text, this.pendingAudioFile ?? undefined);
        trackEvent('chart_import', { source: 'raw' });
        this.pendingAudioFile = null;
        byId('selectedAudioName').textContent = '未选择音频（将使用内置节拍合成音）';
        await this.refreshLibrary();
        status.textContent = `已导入「${song.title}」`;
        byId('modalLibrary').classList.add('hidden');
        this.enterPlayScreen();
        await this.loadSong(song);
      } catch (err) {
        status.textContent = err instanceof Error ? err.message : String(err);
      }
    };

    // Remote static library fetcher
    byId('btnFetchRemote').onclick = async () => {
      const url = byId<HTMLInputElement>('inputRemoteUrl').value.trim();
      const status = byId('remoteStatus');
      if (!url) return;
      this.settings.remote_library_url = url;
      saveSettings(this.settings);
      status.textContent = '正在连接远程静态谱面库...';
      try {
        this.remoteSongs = await fetchRemoteLibrary(url);
        await this.refreshLibrary();
        status.textContent = `成功加载 ${this.remoteSongs.length} 首远程谱面，请切换到「曲库列表」游玩！`;
      } catch (err) {
        status.textContent = err instanceof Error ? err.message : String(err);
      }
    };

    // Settings bindings
    const bindRange = (
      id: string,
      valId: string,
      fmt: (v: number) => string,
      onChange: (v: number) => void
    ) => {
      byId<HTMLInputElement>(id).addEventListener('input', (e) => {
        const v = Number((e.target as HTMLInputElement).value);
        byId(valId).textContent = fmt(v);
        onChange(v);
        this.applyEngineSettings();
      });
    };

    bindRange('setNoteSpeed', 'valNoteSpeed', (v) => v.toFixed(2), (v) => (this.settings.note_speed = v));
    bindRange('setTouchSpeed', 'valTouchSpeed', (v) => v.toFixed(2), (v) => (this.settings.touch_speed = v));
    bindRange(
      'setPlaybackSpeed',
      'valPlaybackSpeed',
      (v) => `${v.toFixed(2)}x`,
      (v) => (this.settings.playback_speed = v)
    );
    bindRange(
      'setSlideOffset',
      'valSlideOffset',
      (v) => `${v >= 0 ? '+' : ''}${(v / 300).toFixed(1)}`,
      (v) => (this.settings.slide_offset_ms = v)
    );
    bindRange(
      'setSlideHitScale',
      'valSlideHitScale',
      (v) => `${v.toFixed(2)}x`,
      (v) => (this.settings.slide_hit_scale = v)
    );
    bindRange(
      'setNoteScale',
      'valNoteScale',
      (v) => `${v.toFixed(2)}x`,
      (v) => (this.settings.note_scale = v)
    );
    bindRange(
      'setBgDim',
      'valBgDim',
      (v) => `${Math.round(v * 100)}%`,
      (v) => (this.settings.bg_dim = v)
    );
    bindRange(
      'setVolBgm',
      'valVolBgm',
      (v) => `${Math.round(v * 100)}%`,
      (v) => (this.settings.vol_bgm = v)
    );
    bindRange(
      'setVolAnswer',
      'valVolAnswer',
      (v) => `${Math.round(v * 100)}%`,
      (v) => (this.settings.vol_answer = v)
    );
    bindRange(
      'setVolJudge',
      'valVolJudge',
      (v) => `${Math.round(v * 100)}%`,
      (v) => (this.settings.vol_judge = v)
    );
    bindRange(
      'setVolSlide',
      'valVolSlide',
      (v) => `${Math.round(v * 100)}%`,
      (v) => (this.settings.vol_slide = v)
    );

    byId<HTMLInputElement>('setOffsetA').addEventListener('change', (e) => {
      this.settings.offset_a_ms = Number((e.target as HTMLInputElement).value) || 0;
      this.applyEngineSettings();
    });
    byId<HTMLInputElement>('setOffsetB').addEventListener('change', (e) => {
      this.settings.offset_b_ms = Number((e.target as HTMLInputElement).value) || 0;
      this.applyEngineSettings();
    });
    byId<HTMLSelectElement>('setCenterDisplay').addEventListener('change', (e) => {
      this.settings.center_display = (e.target as HTMLSelectElement).value as CenterDisplayMode;
      saveSettings(this.settings);
    });
    byId<HTMLSelectElement>('setMediaRoute').addEventListener('change', async (e) => {
      this.settings.media_route = (e.target as HTMLSelectElement).value as MediaRouteMode;
      saveSettings(this.settings);
      byId('valMediaRoute').textContent = '切换中...';
      await this.loadFixedRemoteLibrary();
      await this.refreshLibrary();
      // Keep current song reference synced to the newly routed media URLs
      if (this.currentSong) {
        const updated = this.songs.find((s) => s.id === this.currentSong.id);
        if (updated) this.currentSong = updated;
      }
    });

    const bindCheck = (id: string, onChange: (c: boolean) => void) => {
      byId<HTMLInputElement>(id).addEventListener('change', (e) => {
        onChange((e.target as HTMLInputElement).checked);
        this.applyEngineSettings();
      });
    };
    bindCheck('setAutoPlay', (c) => (this.settings.auto_play = c));
    bindCheck('setHMirror', (c) => (this.settings.h_mirror = c));
    bindCheck('setVMirror', (c) => (this.settings.v_mirror = c));
    bindCheck('setShowOuterButtons', (c) => (this.settings.show_outer_buttons = c));
    bindCheck('setShowSensors', (c) => (this.settings.show_sensors = c));
    bindCheck('setShowFastLate', (c) => (this.settings.show_fast_late = c));
    bindCheck('setShowTouchPts', (c) => (this.settings.show_touch_points = c));
    bindCheck('setShowBga', (c) => {
      this.settings.show_bga = c;
      this.syncBgaVideo(this.audio.getCurrentTime(), this.audio.getIsPlaying(), true);
    });
    bindCheck('setShowFps', (c) => (this.settings.show_fps = c));
  }
}

const app = new MaiTouchApp();
app.boot().catch((err) => {
  console.error('Failed to boot MaiTouch DX:', err);
  const el = document.getElementById('hudTitle');
  if (el) el.textContent = `启动失败: ${err instanceof Error ? err.message : String(err)}`;
});
