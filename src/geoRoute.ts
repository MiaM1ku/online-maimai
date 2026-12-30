import { REMOTE_MEDIA_BASE_URL, REMOTE_MEDIA_BASE_URL_INTL } from './types';
import type { MediaRouteMode } from './types';

export interface GeoDetectResult {
  isMainland: boolean;
  source: string;
}

export interface ResolvedMediaRoute {
  url: string;
  active: 'cn' | 'intl' | 'none';
  reason: string;
}

const SESSION_GEO_KEY = 'maitouch_dx_geo_v3';
const NON_MAINLAND_RE = /香港|澳门|澳門|台湾|台灣|Hong\s*Kong|Macau|Macao|Taiwan/i;

let cachedGeo: GeoDetectResult | null = null;

async function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, {
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: ctrl.signal,
    });
  } finally {
    window.clearTimeout(timer);
  }
}

/** 1. Domestic CN API (`ipip.net`, CORS *, stays DIRECT under Rule-Mode proxies) */
async function probeIpip(timeoutMs: number): Promise<boolean | null> {
  try {
    const resp = await fetchWithTimeout('https://myip.ipip.net/json', timeoutMs);
    if (!resp.ok) return null;
    const json = (await resp.json()) as {
      ret?: string;
      data?: { location?: string[] };
    };
    const loc = json.data?.location;
    if (json.ret !== 'ok' || !Array.isArray(loc) || loc.length === 0) return null;
    const country = (loc[0] || '').trim();
    const province = (loc[1] || '').trim();
    if (!country) return null;
    return (country === '中国' || country.toUpperCase() === 'CN') && !NON_MAINLAND_RE.test(province);
  } catch {
    return null;
  }
}

/** 2. Domestic CN API (`v2.xxapi.cn`, CORS *, `.cn` domain stays DIRECT under Rule-Mode proxies) */
async function probeXxapi(timeoutMs: number): Promise<boolean | null> {
  try {
    const resp = await fetchWithTimeout('https://v2.xxapi.cn/api/ip', timeoutMs);
    if (!resp.ok) return null;
    const json = (await resp.json()) as {
      code?: number;
      data?: { address?: string };
    };
    const addr = (json.data?.address || '').trim();
    if (json.code !== 200 || !addr) return null;
    return addr.includes('中国') && !NON_MAINLAND_RE.test(addr);
  } catch {
    return null;
  }
}

/** 3. Domestic CN API (`api.mir6.com`, CORS *, returns countryCode + province) */
async function probeMir6(timeoutMs: number): Promise<boolean | null> {
  try {
    const resp = await fetchWithTimeout('https://api.mir6.com/api/ip?type=json', timeoutMs);
    if (!resp.ok) return null;
    const json = (await resp.json()) as {
      code?: number;
      data?: { country?: string; countryCode?: string; province?: string };
    };
    if (json.code !== 200 || !json.data) return null;
    const code = (json.data.countryCode || '').trim().toUpperCase();
    const country = (json.data.country || '').trim();
    const province = (json.data.province || '').trim();
    if (!code && !country) return null;
    const isCn = code ? code === 'CN' : country === '中国';
    return isCn && !NON_MAINLAND_RE.test(province);
  } catch {
    return null;
  }
}

/** 4. Global Edge Trace (`perfops.cloudflareperf.com`, CORS *, fast worldwide) */
async function probeCfTrace(timeoutMs: number): Promise<boolean | null> {
  try {
    const resp = await fetchWithTimeout('https://perfops.cloudflareperf.com/cdn-cgi/trace', timeoutMs);
    if (!resp.ok) return null;
    const text = await resp.text();
    const m = text.match(/^loc=([A-Z]{2})$/m);
    if (!m) return null;
    return m[1] === 'CN';
  } catch {
    return null;
  }
}

/**
 * Queries multiple domestic CN + global CORS geo-IP APIs in parallel:
 * - Short-circuits to `isMainland: true` immediately if ANY API confirms China Mainland
 *   (ensures Chinese users running Clash/Shadowrocket Rule Mode stay on the CN route!).
 * - When a probe confirms non-Mainland, waits up to `650ms` for domestic CN probes to answer
 *   before committing to `isMainland: false` (fast overseas boot without hanging on CN timeouts).
 * - If ALL probes fail or time out, defaults safely to `isMainland: true` (CN).
 */
export async function detectMainlandChina(timeoutMs = 2400): Promise<GeoDetectResult> {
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

  const probes: Array<{ name: string; fn: (ms: number) => Promise<boolean | null> }> = [
    { name: 'xxapi', fn: probeXxapi },
    { name: 'ipip', fn: probeIpip },
    { name: 'mir6', fn: probeMir6 },
    { name: 'cf_trace', fn: probeCfTrace },
  ];

  const result = await new Promise<GeoDetectResult>((resolve) => {
    let settled = false;
    let remaining = probes.length;
    let nonCnSource: string | null = null;
    let graceTimer: number | null = null;

    const finish = (res: GeoDetectResult) => {
      if (settled) return;
      settled = true;
      if (graceTimer !== null) {
        window.clearTimeout(graceTimer);
        graceTimer = null;
      }
      resolve(res);
    };

    for (const p of probes) {
      void p.fn(timeoutMs).then((val) => {
        if (settled) return;
        if (val === true) {
          finish({ isMainland: true, source: p.name });
          return;
        }
        if (val === false && !nonCnSource) {
          nonCnSource = p.name;
          // Give domestic CN probes 650ms to beat a proxied global probe (Rule-Mode VPN fix!)
          graceTimer = window.setTimeout(() => {
            finish({ isMainland: false, source: nonCnSource || 'geo' });
          }, 650);
        }
        remaining -= 1;
        if (remaining <= 0) {
          if (nonCnSource) {
            finish({ isMainland: false, source: nonCnSource });
          } else {
            // Default fallback -> China Mainland (CN) when all probes fail/timeout
            finish({ isMainland: true, source: 'fallback_cn' });
          }
        }
      });
    }
  });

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
      reason: `自动检测 · 中国大陆 (${geo.source})`,
    };
  }
  return {
    url: intlUrl,
    active: 'intl',
    reason: `自动检测 · 海外线路 (${geo.source})`,
  };
}
