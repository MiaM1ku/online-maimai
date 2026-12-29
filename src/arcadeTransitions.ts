import type { ChartInfo, ScoreSnapshot } from './types';

export interface TrackStartMeta {
  trackNumber: number;
  title: string;
  artist: string;
  bpm: number;
  designer?: string;
  version?: string;
  chartType: 'DX' | 'STD' | 'UTAGE' | 'LAB';
  difficultyName: string;
  difficultySlot: number;
  level: string;
  jacketUrl: string;
  autoPlay?: boolean;
}

export interface ResultRevealOptions {
  score: ScoreSnapshot;
  chartInfo: ChartInfo | null;
  jacketUrl?: string;
  chartType?: 'DX' | 'STD' | 'UTAGE' | 'LAB';
  difficultySlot?: number;
  autoPlay: boolean;
  isNewRecord: boolean;
  onUiTick?: () => void;
  onResultFanfare?: (isHighRank: boolean, isAllPerfect: boolean) => void;
}

const DIFF_COLORS: Record<number, string> = {
  2: '#3bb36b',
  3: '#f0a020',
  4: '#e2455a',
  5: '#9b51e0',
  6: '#c084fc',
};

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getDiffColor(slot: number, chartType?: string): string {
  if (chartType === 'UTAGE') return '#ec4899';
  return DIFF_COLORS[slot] ?? '#9b51e0';
}

function getAchievementTierClass(ach: number): string {
  if (ach >= 100.0) return 'tier-sss';
  if (ach >= 99.0) return 'tier-ss';
  if (ach >= 97.0) return 'tier-s';
  if (ach >= 80.0) return 'tier-a';
  return 'tier-base';
}

function getRankTierClass(rank: string): string {
  if (rank.startsWith('SSS')) return 'rank-sss';
  if (rank.startsWith('SS')) return 'rank-ss';
  if (rank.startsWith('S')) return 'rank-s';
  if (rank.startsWith('A')) return 'rank-a';
  return 'rank-low';
}

function getLampTierClass(lamp: string): string {
  if (lamp === 'AP+' || lamp === 'AP') return 'lamp-ap';
  if (lamp === 'FC+' || lamp === 'FC') return 'lamp-fc';
  if (lamp === 'CLEAR') return 'lamp-clear';
  return 'lamp-none';
}

/**
 * Official SDGB_160-inspired Arcade Transition Orchestrator:
 * - Opening Splash radial shockwave + iris reveal (480ms)
 * - FadeProcess dual-arc prism shutter + TrackStartMonitor 4-phase reveal
 * - GameProcess non-blocking READY / GO! intro (~950ms)
 * - End-of-track CLEAR / FULL COMBO / ALL PERFECT celebration banner (1.5s, tap-to-skip)
 * - ResultMonitor 5-stage Result reveal (~2.1s, tap-to-skip via ResultMonitor.Skip())
 *
 * Strictly GPU-composited (`transform` & `opacity` only), cancellable, and mobile-safe.
 */
export class ArcadeTransitions {
  private trackTimers: number[] = [];
  private trackStartShownAt = 0;
  private readyGoTimers: number[] = [];
  private trackEndTimer: number | null = null;
  private trackEndSkipHandler: (() => void) | null = null;

  private resultTimers: number[] = [];
  private resultRaf: number | null = null;
  private resultSkipCleanup: (() => void) | null = null;

  private clearTimerList(list: number[]): void {
    for (const id of list) window.clearTimeout(id);
    list.length = 0;
  }

  /**
   * Section 1: Opening Splash tap-to-start shockwave + iris reveal (480ms total)
   */
  public playSplashExit(splashEl: HTMLElement): Promise<void> {
    const reduced = prefersReducedMotion();
    const totalMs = reduced ? 140 : 480;
    splashEl.classList.remove('exiting');
    // Force single frame reflow only once on user tap so keyframe starts cleanly
    void splashEl.offsetWidth;
    splashEl.classList.add('exiting', 'is-burst');

    return new Promise((resolve) => {
      window.setTimeout(() => {
        splashEl.classList.add('hidden');
        splashEl.classList.remove('exiting', 'is-burst');
        resolve();
      }, totalMs);
    });
  }

  /**
   * Section 3: FadeProcess shutter close (280ms) + TrackStartMonitor staged reveal
   * Resolves right when shutters are closed so Play Screen can mount cleanly underneath.
   */
  public showTrackStart(meta: TrackStartMeta): Promise<void> {
    this.cancelTrackStart();

    const loader = document.getElementById('dxTrackLoader');
    if (!loader) return Promise.resolve();

    const reduced = prefersReducedMotion();
    const diffColor = getDiffColor(meta.difficultySlot, meta.chartType);
    loader.style.setProperty('--loader-diff', diffColor);

    const trackNumEl = document.getElementById('loaderTrackNum');
    if (trackNumEl) {
      trackNumEl.textContent = `TRACK ${String(meta.trackNumber).padStart(2, '0')}`;
    }

    const typeEl = document.getElementById('loaderChartType');
    if (typeEl) {
      typeEl.textContent =
        meta.chartType === 'STD' ? 'スタンダード' : meta.chartType === 'UTAGE' ? '宴' : meta.chartType;
      typeEl.className = `dx-type-pill type-${meta.chartType.toLowerCase()}`;
    }

    const diffEl = document.getElementById('loaderDiffPill');
    if (diffEl) {
      const lvDisp = meta.chartType === 'UTAGE' ? `${meta.level}?` : meta.level;
      diffEl.textContent = `${meta.difficultyName} ${lvDisp}`;
      diffEl.style.background = diffColor;
    }

    const autoEl = document.getElementById('loaderAutoBadge');
    if (autoEl) {
      autoEl.classList.toggle('hidden', !meta.autoPlay);
    }

    const jacketEl = document.getElementById('loaderJacket') as HTMLImageElement | null;
    if (jacketEl) {
      jacketEl.src = meta.jacketUrl || './icon.svg';
    }

    const titleEl = document.getElementById('loaderTitle');
    if (titleEl) titleEl.textContent = meta.title;

    const artistEl = document.getElementById('loaderArtist');
    if (artistEl) artistEl.textContent = meta.artist;

    const metaParts = [`BPM ${Math.round(meta.bpm)}`];
    if (meta.version) metaParts.push(meta.version);
    if (meta.designer && meta.designer !== '-') metaParts.push(`譜面制作: ${meta.designer}`);
    const metaEl = document.getElementById('loaderMeta');
    if (metaEl) metaEl.textContent = metaParts.join(' · ');

    this.updateTrackProgress(16, 'LOADING CHART DATA...');

    // Reset state & start closed-in shutter animation
    loader.classList.remove('hidden', 'opening', 'is-closed', 'is-phase-1', 'is-phase-2', 'is-phase-3');
    loader.classList.add('is-staged', 'is-entering');
    void loader.offsetWidth;

    loader.classList.remove('is-entering');
    loader.classList.add('is-closed', 'is-phase-1');
    this.trackStartShownAt = performance.now();

    if (reduced) {
      loader.classList.add('is-phase-2', 'is-phase-3');
      return new Promise((resolve) => {
        this.trackTimers.push(window.setTimeout(resolve, 90));
      });
    }

    // Phase 2: Jacket Emblem Flare (180ms)
    this.trackTimers.push(
      window.setTimeout(() => {
        loader.classList.add('is-phase-2');
      }, 180)
    );

    // Phase 3: Staggered Metadata Reveal (380ms)
    this.trackTimers.push(
      window.setTimeout(() => {
        loader.classList.add('is-phase-3');
      }, 380)
    );

    // Resolve at 280ms once dual prism shutters fully close
    return new Promise((resolve) => {
      this.trackTimers.push(window.setTimeout(resolve, 280));
    });
  }

  public updateTrackProgress(pct: number, statusText: string): void {
    const bar = document.getElementById('loaderProgressBar');
    const status = document.getElementById('loaderStatusText');
    const clamped = Math.max(0, Math.min(100, pct));
    if (bar) {
      bar.style.transform = `scaleX(${(clamped / 100).toFixed(3)})`;
    }
    if (status) {
      status.textContent = statusText;
    }
  }

  /**
   * Phase 4: Hold minimum official reveal showcase (~1.15s total), chime TRACK START!,
   * then part prism shutters smoothly (320ms) into playfield.
   */
  public finishTrackStart(onTrackStartSfx?: () => void): Promise<void> {
    const loader = document.getElementById('dxTrackLoader');
    if (!loader || loader.classList.contains('hidden')) return Promise.resolve();

    const reduced = prefersReducedMotion();
    this.updateTrackProgress(100, 'TRACK START!');
    loader.classList.add('is-phase-2', 'is-phase-3');
    onTrackStartSfx?.();

    const elapsed = performance.now() - this.trackStartShownAt;
    const minShowcase = reduced ? 160 : 1120;
    const holdMs = Math.max(reduced ? 60 : 240, minShowcase - elapsed);
    const openMs = reduced ? 120 : 320;

    return new Promise((resolve) => {
      this.trackTimers.push(
        window.setTimeout(() => {
          loader.classList.add('opening');
          this.trackTimers.push(
            window.setTimeout(() => {
              loader.classList.add('hidden');
              loader.classList.remove(
                'opening',
                'is-staged',
                'is-entering',
                'is-closed',
                'is-phase-1',
                'is-phase-2',
                'is-phase-3'
              );
              resolve();
            }, openMs)
          );
        }, holdMs)
      );
    });
  }

  public cancelTrackStart(): void {
    this.clearTimerList(this.trackTimers);
    const loader = document.getElementById('dxTrackLoader');
    if (loader) {
      loader.classList.add('hidden');
      loader.classList.remove(
        'opening',
        'is-staged',
        'is-entering',
        'is-closed',
        'is-phase-1',
        'is-phase-2',
        'is-phase-3'
      );
    }
  }

  /**
   * Section 4.1: Non-blocking GameProcess READY / GO! intro (~950ms, pointer-events: none)
   */
  public playReadyGo(): Promise<void> {
    this.cancelReadyGo();
    const el = document.getElementById('dxReadyGoOverlay');
    if (!el || prefersReducedMotion()) return Promise.resolve();

    el.classList.remove('hidden', 'phase-ready', 'phase-go');
    void el.offsetWidth;
    el.classList.add('phase-ready');

    return new Promise((resolve) => {
      this.readyGoTimers.push(
        window.setTimeout(() => {
          el.classList.remove('phase-ready');
          el.classList.add('phase-go');
        }, 560)
      );
      this.readyGoTimers.push(
        window.setTimeout(() => {
          el.classList.add('hidden');
          el.classList.remove('phase-ready', 'phase-go');
          resolve();
        }, 980)
      );
    });
  }

  public cancelReadyGo(): void {
    this.clearTimerList(this.readyGoTimers);
    const el = document.getElementById('dxReadyGoOverlay');
    if (el) {
      el.classList.add('hidden');
      el.classList.remove('phase-ready', 'phase-go');
    }
  }

  /**
   * Section 4.2: Skippable End-of-Track Celebration Banner (ALL PERFECT / FULL COMBO / TRACK CLEAR)
   * Resolves after ~1.5s or immediately on tap/click.
   */
  public playTrackEndBanner(score: ScoreSnapshot): Promise<void> {
    this.cancelTrackEndBanner();
    const el = document.getElementById('dxTrackEndOverlay');
    if (!el || prefersReducedMotion()) return Promise.resolve();

    const titleEl = document.getElementById('dxTrackEndTitle');
    const subEl = document.getElementById('dxTrackEndSub');

    let variant = 'variant-finish';
    let title = 'TRACK FINISH';
    let sub = `${score.achievement.toFixed(4)}%`;
    let durMs = 950;

    if (score.clear_lamp === 'AP+' || score.clear_lamp === 'AP') {
      variant = 'variant-ap';
      title = score.clear_lamp === 'AP+' ? 'ALL PERFECT+' : 'ALL PERFECT';
      sub = 'THEORETICAL MASTERY';
      durMs = 1550;
    } else if (score.clear_lamp === 'FC+' || score.clear_lamp === 'FC') {
      variant = 'variant-fc';
      title = score.clear_lamp === 'FC+' ? 'FULL COMBO+' : 'FULL COMBO';
      sub = `MAX COMBO ${score.max_combo}`;
      durMs = 1500;
    } else if (score.achievement >= 80.0) {
      variant = 'variant-clear';
      title = 'TRACK CLEAR';
      sub = `RANK ${score.rank} · ${score.achievement.toFixed(4)}%`;
      durMs = 1400;
    }

    if (titleEl) titleEl.textContent = title;
    if (subEl) subEl.textContent = sub;

    el.className = `dx-track-end-overlay ${variant}`;
    void el.offsetWidth;
    el.classList.add('is-active');

    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        this.cancelTrackEndBanner();
        resolve();
      };
      this.trackEndSkipHandler = done;
      el.addEventListener('click', done, { once: true });
      this.trackEndTimer = window.setTimeout(done, durMs);
    });
  }

  public cancelTrackEndBanner(): void {
    if (this.trackEndTimer !== null) {
      window.clearTimeout(this.trackEndTimer);
      this.trackEndTimer = null;
    }
    const el = document.getElementById('dxTrackEndOverlay');
    if (el) {
      if (this.trackEndSkipHandler) {
        el.removeEventListener('click', this.trackEndSkipHandler);
      }
      el.classList.add('hidden');
      el.classList.remove('is-active', 'variant-ap', 'variant-fc', 'variant-clear', 'variant-finish');
    }
    this.trackEndSkipHandler = null;
  }

  public cancelPlayOverlays(): void {
    this.cancelReadyGo();
    this.cancelTrackEndBanner();
  }

  /**
   * Section 5: Staged Official SDGB_160 Result Reveal (~2.1s, tap anywhere to skip!)
   * 1. Header & Jacket (0..250ms)
   * 2. Achievement Roll-Up (200..950ms) + New Record Pop (950ms)
   * 3. Rank Slam + Shockwave Burst (920..1320ms)
   * 4. Clear Lamp Stamp + Sequential DX Stars (83ms/star, 1220..1720ms)
   * 5. Staggered Stat Cards & Judge Breakdown Rows (55ms/row, 1500..2050ms)
   */
  public showStagedResult(
    modalEl: HTMLElement,
    contentEl: HTMLElement,
    opts: ResultRevealOptions
  ): void {
    this.cancelResultReveal();

    const { score: sc, chartInfo, autoPlay, isNewRecord } = opts;
    const diffColor = getDiffColor(opts.difficultySlot ?? 5, opts.chartType);
    const chartTag = opts.chartType || 'DX';
    const jacketUrl = opts.jacketUrl || './icon.svg';
    const rankTier = getRankTierClass(sc.rank);
    const lampTier = getLampTierClass(sc.clear_lamp);

    const rowHtml = (
      name: string,
      c: { critical: number; perfect: number; great: number; good: number; miss: number },
      idx: number
    ) => `
      <tr class="dx-res-row" data-row-idx="${idx}">
        <td style="text-align:left;font-weight:700">${name}</td>
        <td class="col-cp">${c.critical}</td>
        <td class="col-p">${c.perfect}</td>
        <td class="col-gr">${c.great}</td>
        <td class="col-gd">${c.good}</td>
        <td class="col-ms">${c.miss}</td>
      </tr>
    `;

    const starsHtml = Array.from({ length: 5 }, (_, i) => {
      const earned = i < (sc.dx_stars || 0);
      return `<span class="dx-res-star ${earned ? 'is-earned' : 'is-empty'}" data-star-idx="${i}">✦</span>`;
    }).join('');

    contentEl.innerHTML = `
      <div class="result-hero dx-res-stage-header" style="--res-diff:${diffColor}">
        <div class="result-hero-left">
          <div class="result-jacket-wrap">
            <img class="result-jacket-img" src="${escapeHtml(jacketUrl)}" alt="" />
          </div>
          <div class="result-hero-info">
            <div class="result-song-head">
              <span class="dx-type-pill type-${chartTag.toLowerCase()}">${chartTag === 'STD' ? 'スタンダード' : chartTag === 'UTAGE' ? '宴' : chartTag}</span>
              <span class="result-diff-tag" style="background:${diffColor}">${escapeHtml(chartInfo?.difficulty_name ?? '')} ${escapeHtml(chartInfo?.level ?? '')}</span>
            </div>
            <div class="result-song-title">${escapeHtml(chartInfo?.title ?? '')}</div>
            <div id="resultAchNum" class="result-ach tier-base">0.0000%</div>
            <div class="result-sub-breakdown">
              基础分 ${sc.base_pct.toFixed(4)}% + 绝赞奖励 ${sc.break_bonus_pct.toFixed(4)}%
            </div>
            <div class="result-badges">
              ${sc.clear_lamp !== 'NONE' ? `<span id="resultLampStamp" class="lamp-badge dx-res-lamp ${lampTier}">${escapeHtml(sc.clear_lamp)}</span>` : ''}
              ${autoPlay ? `<span class="lamp-badge">AUTOPLAY</span>` : ''}
              ${isNewRecord ? `<span id="resultNewRecord" class="new-record-badge dx-res-newrec">NEW RECORD!</span>` : ''}
            </div>
          </div>
        </div>
        <div class="result-rank-wrap ${rankTier}">
          <div id="resultRankBurst" class="result-rank-burst" aria-hidden="true"></div>
          <div id="resultRankBadge" class="result-rank ${rankTier}">${escapeHtml(sc.rank)}</div>
        </div>
      </div>

      <div class="result-stats-grid">
        <div class="stat-card dx-res-stat" data-stat-idx="0">
          <div class="stat-k">DX SCORE <span class="dx-res-stars-wrap">${starsHtml}</span></div>
          <div class="stat-v">${sc.dx_score} / ${sc.max_dx_score}</div>
        </div>
        <div class="stat-card dx-res-stat" data-stat-idx="1">
          <div class="stat-k">MAX COMBO</div>
          <div class="stat-v">${sc.max_combo} / ${sc.total_notes}</div>
        </div>
        <div class="stat-card dx-res-stat" data-stat-idx="2">
          <div class="stat-k">FAST / LATE</div>
          <div class="stat-v"><span style="color:#0284c7">${sc.fast_count}</span> / <span style="color:#e11d48">${sc.late_count}</span></div>
        </div>
        <div class="stat-card dx-res-stat" data-stat-idx="3">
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
          ${rowHtml('TAP', sc.tap, 0)}
          ${rowHtml('HOLD', sc.hold, 1)}
          ${rowHtml('SLIDE', sc.slide, 2)}
          ${rowHtml('TOUCH', sc.touch, 3)}
          ${rowHtml('BREAK', sc.brk, 4)}
          ${rowHtml('TOTAL', sc.total, 5)}
        </tbody>
      </table>
    `;

    const skipHint = document.getElementById('dxResultSkipHint');
    modalEl.classList.remove('hidden');

    opts.onResultFanfare?.(
      sc.achievement >= 97.0,
      sc.clear_lamp === 'AP' || sc.clear_lamp === 'AP+'
    );

    const achEl = contentEl.querySelector<HTMLElement>('#resultAchNum');
    const rankEl = contentEl.querySelector<HTMLElement>('#resultRankBadge');
    const burstEl = contentEl.querySelector<HTMLElement>('#resultRankBurst');
    const lampEl = contentEl.querySelector<HTMLElement>('#resultLampStamp');
    const newRecEl = contentEl.querySelector<HTMLElement>('#resultNewRecord');
    const starEls = Array.from(contentEl.querySelectorAll<HTMLElement>('.dx-res-star.is-earned'));
    const statEls = Array.from(contentEl.querySelectorAll<HTMLElement>('.dx-res-stat'));
    const rowEls = Array.from(contentEl.querySelectorAll<HTMLElement>('.dx-res-row'));
    const headerEl = contentEl.querySelector<HTMLElement>('.dx-res-stage-header');

    let finished = false;
    const finishInstant = () => {
      if (finished) return;
      finished = true;
      this.cancelResultReveal();
      skipHint?.classList.add('hidden');
      headerEl?.classList.add('is-shown');
      if (achEl) {
        achEl.textContent = `${sc.achievement.toFixed(4)}%`;
        achEl.className = `result-ach ${getAchievementTierClass(sc.achievement)}`;
      }
      newRecEl?.classList.add('is-shown');
      rankEl?.classList.add('is-slammed');
      burstEl?.classList.add('is-burst');
      lampEl?.classList.add('is-stamped');
      for (const st of starEls) st.classList.add('is-popped');
      for (const card of statEls) card.classList.add('is-shown');
      for (const r of rowEls) r.classList.add('is-shown');
    };

    if (prefersReducedMotion()) {
      finishInstant();
      return;
    }

    skipHint?.classList.remove('hidden');

    // Click anywhere inside result modal (except action/close buttons) to skip immediately
    const onSkipClick = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target?.closest('.result-actions, .btn-close')) return;
      finishInstant();
    };
    modalEl.addEventListener('click', onSkipClick);
    this.resultSkipCleanup = () => {
      modalEl.removeEventListener('click', onSkipClick);
    };

    // Stage 1 (0..250ms): Header & jacket rise
    requestAnimationFrame(() => {
      if (!finished) headerEl?.classList.add('is-shown');
    });

    // Stage 2 (200..950ms): Achievement roll-up (ease-out quartic)
    const targetAch = sc.achievement;
    this.resultTimers.push(
      window.setTimeout(() => {
        if (finished) return;
        const startMs = performance.now();
        const rollDur = 750;
        let lastTier = 'tier-base';
        const tickAch = (now: number) => {
          if (finished) return;
          const p = Math.min(1, (now - startMs) / rollDur);
          const eased = 1 - Math.pow(1 - p, 4);
          const val = targetAch * eased;
          if (achEl) {
            achEl.textContent = `${val.toFixed(4)}%`;
            const tier = getAchievementTierClass(val);
            if (tier !== lastTier) {
              lastTier = tier;
              achEl.className = `result-ach ${tier}`;
            }
          }
          if (p < 1) {
            this.resultRaf = requestAnimationFrame(tickAch);
          } else {
            this.resultRaf = null;
            if (achEl) {
              achEl.textContent = `${targetAch.toFixed(4)}%`;
              achEl.className = `result-ach ${getAchievementTierClass(targetAch)}`;
            }
            newRecEl?.classList.add('is-shown');
          }
        };
        this.resultRaf = requestAnimationFrame(tickAch);
      }, 200)
    );

    // Stage 3 (920ms): Rank slam + concentric shockwave burst
    this.resultTimers.push(
      window.setTimeout(() => {
        if (finished) return;
        rankEl?.classList.add('is-slammed');
        burstEl?.classList.add('is-burst');
      }, 920)
    );

    // Stage 4 (1220ms): Clear lamp stamp + sequential DX stars (83ms per star)
    this.resultTimers.push(
      window.setTimeout(() => {
        if (finished) return;
        lampEl?.classList.add('is-stamped');
        statEls.forEach((card, i) => {
          this.resultTimers.push(
            window.setTimeout(() => {
              if (!finished) card.classList.add('is-shown');
            }, i * 55)
          );
        });
        starEls.forEach((star, i) => {
          this.resultTimers.push(
            window.setTimeout(() => {
              if (finished) return;
              star.classList.add('is-popped');
              opts.onUiTick?.();
            }, i * 83)
          );
        });
      }, 1220)
    );

    // Stage 5 (1500ms): Judge breakdown rows staggered every 55ms
    this.resultTimers.push(
      window.setTimeout(() => {
        if (finished) return;
        rowEls.forEach((row, i) => {
          this.resultTimers.push(
            window.setTimeout(() => {
              if (!finished) row.classList.add('is-shown');
            }, i * 55)
          );
        });
      }, 1500)
    );

    // Clean up skip listener automatically once complete (~2100ms)
    this.resultTimers.push(
      window.setTimeout(() => {
        if (finished) return;
        finished = true;
        skipHint?.classList.add('hidden');
        if (this.resultSkipCleanup) {
          this.resultSkipCleanup();
          this.resultSkipCleanup = null;
        }
      }, 2120)
    );
  }

  public cancelResultReveal(): void {
    this.clearTimerList(this.resultTimers);
    if (this.resultRaf !== null) {
      cancelAnimationFrame(this.resultRaf);
      this.resultRaf = null;
    }
    if (this.resultSkipCleanup) {
      this.resultSkipCleanup();
      this.resultSkipCleanup = null;
    }
  }
}
