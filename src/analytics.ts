declare global {
  interface Window {
    umami?: {
      track: (
        eventOrFn?: string | ((props: Record<string, unknown>) => Record<string, unknown>),
        data?: Record<string, string | number | boolean>
      ) => void;
      identify?: (
        idOrData: string | Record<string, string | number | boolean>,
        data?: Record<string, string | number | boolean>
      ) => void;
    };
  }
}

/**
 * Safe wrapper around Umami tracker functions (`window.umami.track`).
 * Silently no-ops when Umami is not configured or blocked.
 */
export function trackEvent(
  eventName: string,
  data?: Record<string, string | number | boolean>
): void {
  try {
    if (typeof window !== 'undefined' && typeof window.umami?.track === 'function') {
      if (data) {
        window.umami.track(eventName, data);
      } else {
        window.umami.track(eventName);
      }
    }
  } catch {
    // Never let analytics interfere with gameplay
  }
}
