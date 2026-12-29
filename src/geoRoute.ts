import { REMOTE_MEDIA_BASE_URL, REMOTE_MEDIA_BASE_URL_INTL } from './types';
import type { MediaRouteMode } from './types';

export interface GeoDetectResult {
  isMainland: boolean;
  loc: string;
}

export interface ResolvedMediaRoute {
  url: string;
  active: 'cn' | 'intl' | 'none';
  reason: string;
}

const SESSION_GEO_KEY = 'maitouch_dx_geo_v2';

let cachedGeo: GeoDetectResult | null = null;

/**
 * Checks `https://perfops.cloudflareperf.com/cdn-cgi/trace` (`Access-Control-Allow-Origin: *`).
 * Returns `isMainland: true` iff `loc=CN`; otherwise `isMainland: false`.
 */
export async function detectMainlandChina(timeoutMs = 2800): Promise<GeoDetectResult> {
  if (cachedGeo) return cachedGeo;

  try {
    const saved = sessionStorage.getItem(SESSION_GEO_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as GeoDetectResult;
      if (typeof parsed.isMainland === 'boolean') {
        cachedGeo = parsed;
        return parsed;
      }
    }
  } catch {
    // ignore sessionStorage errors
  }

  let result: GeoDetectResult = { isMainland: false, loc: 'UNKNOWN' };
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch('https://perfops.cloudflareperf.com/cdn-cgi/trace', {
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: ctrl.signal,
    });
    if (resp.ok) {
      const text = await resp.text();
      const m = text.match(/^loc=([A-Z]{2})$/m);
      if (m) {
        result = { isMainland: m[1] === 'CN', loc: m[1] };
      }
    }
  } catch {
    // fallback to international route on network/timeout error
  } finally {
    window.clearTimeout(timer);
  }

  cachedGeo = result;
  try {
    sessionStorage.setItem(SESSION_GEO_KEY, JSON.stringify(result));
  } catch {
    // ignore
  }
  return result;
}

export async function resolveMediaRoute(mode: MediaRouteMode): Promise<ResolvedMediaRoute> {
  const cnUrl = REMOTE_MEDIA_BASE_URL;
  const intlUrl = REMOTE_MEDIA_BASE_URL_INTL;

  if (!cnUrl && !intlUrl) {
    return { url: '', active: 'none', reason: '未配置远端媒体环境变量' };
  }
  if (cnUrl && !intlUrl) {
    return { url: cnUrl, active: 'cn', reason: '仅配置中国大陆线路' };
  }
  if (!cnUrl && intlUrl) {
    return { url: intlUrl, active: 'intl', reason: '仅配置海外国际线路' };
  }

  if (mode === 'cn') {
    return { url: cnUrl, active: 'cn', reason: '手动选择 · 中国大陆线路' };
  }
  if (mode === 'intl') {
    return { url: intlUrl, active: 'intl', reason: '手动选择 · 海外国际线路' };
  }

  const geo = await detectMainlandChina();
  if (geo.isMainland) {
    return {
      url: cnUrl,
      active: 'cn',
      reason: `自动检测 · 中国大陆 (${geo.loc})`,
    };
  }
  return {
    url: intlUrl,
    active: 'intl',
    reason: `自动检测 · 海外线路 (${geo.loc})`,
  };
}
