import { unzipSync, strFromU8 } from 'fflate';
import type { LibrarySong, PersonalBest, PlayerSettings } from './types';
import { DEFAULT_SETTINGS } from './types';

const DB_NAME = 'maitouch_dx_db';
const DB_VERSION = 1;
const STORE_SONGS = 'songs';

const SETTINGS_KEY = 'maitouch_dx_settings_v1';
const PB_KEY = 'maitouch_dx_pb_v1';
const FAV_KEY = 'maitouch_dx_fav_v1';

export function loadFavorites(): Set<string> {
  try {
    const raw = localStorage.getItem(FAV_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

export function toggleFavorite(songId: string): boolean {
  const favs = loadFavorites();
  const next = !favs.has(songId);
  if (next) favs.add(songId);
  else favs.delete(songId);
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify([...favs]));
  } catch {
    // ignore
  }
  return next;
}

export function loadSettings(): PlayerSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: PlayerSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    // ignore storage quota errors
  }
}

export function loadAllPersonalBests(): Record<string, PersonalBest> {
  try {
    const raw = localStorage.getItem(PB_KEY);
    if (!raw) return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export function savePersonalBest(
  songId: string,
  diffSlot: number,
  candidate: PersonalBest
): boolean {
  const key = `${songId}::${diffSlot}`;
  const all = loadAllPersonalBests();
  const prev = all[key];
  const isNewRecord = !prev || candidate.achievement > prev.achievement;
  if (isNewRecord) {
    all[key] = candidate;
  } else if (prev && candidate.dx_score > prev.dx_score) {
    all[key] = {
      ...prev,
      dx_score: candidate.dx_score,
      dx_stars: Math.max(prev.dx_stars, candidate.dx_stars),
      updatedAt: candidate.updatedAt,
    };
  }
  try {
    localStorage.setItem(PB_KEY, JSON.stringify(all));
  } catch {
    // ignore
  }
  return isNewRecord;
}

export function getPersonalBest(songId: string, diffSlot: number): PersonalBest | null {
  const all = loadAllPersonalBests();
  return all[`${songId}::${diffSlot}`] ?? null;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SONGS)) {
        db.createObjectStore(STORE_SONGS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getLocalSongs(): Promise<LibrarySong[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SONGS, 'readonly');
      const store = tx.objectStore(STORE_SONGS);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as LibrarySong[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveLocalSong(song: LibrarySong): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SONGS, 'readwrite');
    tx.objectStore(STORE_SONGS).put(song);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteLocalSong(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SONGS, 'readwrite');
    tx.objectStore(STORE_SONGS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Lightweight JS header extractor so imported songs show metadata immediately in library list. */
export function extractMaidataMeta(text: string): {
  title: string;
  artist: string;
  bpm: number;
  levels: { slot: number; name: string; level: string }[];
} {
  const map: Record<string, string> = {};
  let curKey: string | null = null;
  let curVal = '';
  for (const rawLine of text.split(/\r?\n/)) {
    if (rawLine.startsWith('&') && rawLine.includes('=')) {
      if (curKey) map[curKey] = curVal.trim();
      const idx = rawLine.indexOf('=');
      curKey = rawLine.slice(1, idx).trim().toLowerCase();
      curVal = rawLine.slice(idx + 1);
    } else if (curKey) {
      curVal += '\n' + rawLine;
    }
  }
  if (curKey) map[curKey] = curVal.trim();

  const slotNames: [number, string][] = [
    [1, 'EASY'],
    [2, 'BASIC'],
    [3, 'ADVANCED'],
    [4, 'EXPERT'],
    [5, 'MASTER'],
    [6, 'Re:MASTER'],
    [7, 'ORIGINAL'],
  ];

  const levels: { slot: number; name: string; level: string }[] = [];
  for (const [slot, name] of slotNames) {
    if (map[`inote_${slot}`] && map[`inote_${slot}`].trim().length > 0) {
      levels.push({
        slot,
        name,
        level: map[`lv_${slot}`] || '?',
      });
    }
  }
  if (levels.length === 0) {
    levels.push({ slot: 5, name: 'MASTER', level: '?' });
  }

  return {
    title: map['title'] || 'Imported Chart',
    artist: map['artist'] || 'Unknown Artist',
    bpm: Number(map['wholebpm'] || map['bpm'] || 120) || 120,
    levels,
  };
}

/**
 * Imports a standard Majdata / MaiViewer `.zip` package containing:
 * - `maidata.txt`
 * - `track.mp3` / `track.ogg` / `track.wav` (optional)
 * - `bg.jpg` / `bg.png` / `bg.webp` (optional)
 */
export async function importZipFile(file: File): Promise<LibrarySong> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const entries = unzipSync(buf);

  let maidataText = '';
  let audioBlob: Blob | undefined;
  let bgBlob: Blob | undefined;
  let videoBlob: Blob | undefined;

  for (const [rawPath, data] of Object.entries(entries)) {
    const lower = rawPath.toLowerCase();
    const base = lower.split('/').pop() || lower;
    if (base === 'maidata.txt' || base.endsWith('.simai')) {
      maidataText = strFromU8(data);
    } else if (
      base.startsWith('track.') ||
      base.endsWith('.mp3') ||
      base.endsWith('.ogg') ||
      base.endsWith('.wav') ||
      base.endsWith('.m4a')
    ) {
      const mime = base.endsWith('.ogg')
        ? 'audio/ogg'
        : base.endsWith('.wav')
        ? 'audio/wav'
        : base.endsWith('.m4a')
        ? 'audio/mp4'
        : 'audio/mpeg';
      audioBlob = new Blob([data], { type: mime });
    } else if (
      base.startsWith('pv.') ||
      base.endsWith('.mp4') ||
      base.endsWith('.webm')
    ) {
      const mime = base.endsWith('.webm') ? 'video/webm' : 'video/mp4';
      videoBlob = new Blob([data], { type: mime });
    } else if (
      base.startsWith('bg.') ||
      base.endsWith('.jpg') ||
      base.endsWith('.jpeg') ||
      base.endsWith('.png') ||
      base.endsWith('.webp')
    ) {
      const mime = base.endsWith('.png')
        ? 'image/png'
        : base.endsWith('.webp')
        ? 'image/webp'
        : 'image/jpeg';
      bgBlob = new Blob([data], { type: mime });
    }
  }

  if (!maidataText.trim()) {
    throw new Error('压缩包中未找到 maidata.txt');
  }

  const meta = extractMaidataMeta(maidataText);
  const song: LibrarySong = {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    source: 'local',
    title: meta.title === 'Imported Chart' ? file.name.replace(/\.zip$/i, '') : meta.title,
    artist: meta.artist,
    bpm: meta.bpm,
    maidata: maidataText,
    levels: meta.levels,
    audioBlob,
    bgBlob,
    videoBlob,
    addedAt: Date.now(),
  };

  await saveLocalSong(song);
  return song;
}

/** Imports a raw `maidata.txt` string with optional audio/bg blobs. */
export async function importRawMaidata(
  maidataText: string,
  audioBlob?: Blob,
  bgBlob?: Blob,
  fallbackTitle?: string,
  videoBlob?: Blob
): Promise<LibrarySong> {
  if (!maidataText.trim()) {
    throw new Error('maidata.txt 内容为空');
  }
  const meta = extractMaidataMeta(maidataText);
  const song: LibrarySong = {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    source: 'local',
    title: meta.title === 'Imported Chart' && fallbackTitle ? fallbackTitle : meta.title,
    artist: meta.artist,
    bpm: meta.bpm,
    maidata: maidataText,
    levels: meta.levels,
    audioBlob,
    bgBlob,
    videoBlob,
    addedAt: Date.now(),
  };
  await saveLocalSong(song);
  return song;
}

/**
 * Loads a remote static chart library index (e.g. `https://cdn.example.com/maimai/index.json`).
 * Expected `index.json` schema (array of items):
 * ```json
 * [
 *   {
 *     "id": "song-folder",
 *     "title": "Song Title",
 *     "artist": "Artist",
 *     "bpm": 150,
 *     "levels": [{ "slot": 5, "name": "MASTER", "level": "13+" }],
 *     "maidata": "song-folder/maidata.txt",
 *     "track": "song-folder/track.mp3",
 *     "bg": "song-folder/bg.jpg"
 *   }
 * ]
 * ```
 */
export async function fetchRemoteLibrary(
  indexUrlOrBase: string,
  mediaBaseOverride?: string
): Promise<LibrarySong[]> {
  const cleanBase = indexUrlOrBase.replace(/\/+$/, '');
  const indexUrl = cleanBase.endsWith('.json') ? cleanBase : `${cleanBase}/index.json`;
  const resp = await fetch(indexUrl);
  if (!resp.ok) {
    throw new Error(`无法读取远程谱面索引 ${indexUrl} (HTTP ${resp.status})`);
  }
  const list = (await resp.json()) as Array<{
    id: string;
    musicId?: number;
    title: string;
    sortName?: string;
    artist?: string;
    bpm?: number;
    genreId?: number;
    genre?: string;
    versionId?: number;
    version?: string;
    chartType?: 'DX' | 'STD' | 'UTAGE';
    counterpartId?: string;
    utageKanji?: string;
    utageComment?: string;
    levels?: {
      slot: number;
      name: string;
      level: string;
      levelId?: number;
      constant?: number;
      designer?: string;
      maxNotes?: number;
    }[];
    maidata?: string;
    track?: string;
    bg?: string;
    video?: string;
    pv?: string;
  }>;

  const rootDir = (
    mediaBaseOverride ||
    (cleanBase.endsWith('.json')
      ? cleanBase.slice(0, cleanBase.lastIndexOf('/'))
      : cleanBase)
  ).replace(/\/+$/, '');

  const resolveUrl = (rel?: string) => {
    if (!rel) return undefined;
    if (/^https?:\/\//i.test(rel)) return rel;
    return `${rootDir}/${rel.replace(/^\/+/, '')}`;
  };

  return list.map((item) => {
    const vidRel = item.video || item.pv;
    return {
      id: `remote-${item.id}`,
      musicId: item.musicId,
      source: 'remote',
      title: item.title || item.id,
      sortName: item.sortName || item.title || item.id,
      artist: item.artist || 'Remote Library',
      bpm: item.bpm || 120,
      genreId: item.genreId ?? 105,
      genre: item.genre || 'maimai',
      versionId: item.versionId ?? 0,
      version: item.version || '',
      chartType: item.chartType || 'DX',
      counterpartId: item.counterpartId ? `remote-${item.counterpartId}` : undefined,
      utageKanji: item.utageKanji,
      utageComment: item.utageComment,
      maidata: '',
      levels: item.levels?.length ? item.levels : [{ slot: 5, name: 'MASTER', level: '?' }],
      remoteMaidataUrl: resolveUrl(item.maidata || `${item.id}/maidata.txt`),
      remoteTrackUrl: item.track ? resolveUrl(item.track) : undefined,
      remoteBgUrl: item.bg ? resolveUrl(item.bg) : undefined,
      remoteVideoUrl: vidRel ? resolveUrl(vidRel) : undefined,
      addedAt: Date.now(),
    };
  });
}
