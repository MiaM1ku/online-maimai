/** Bump the version suffix after changing the notice text so everyone sees it once more. */
const NOTICE_KEY = 'maitouch-entry-notice-v1';

/** First-visit "for study only" notice, shown above the opening splash. */
export function showEntryNotice(): void {
  const el = document.getElementById('entryNotice');
  const btn = document.getElementById('btnEntryNoticeOk');
  if (!el || !btn) return;
  try {
    if (localStorage.getItem(NOTICE_KEY)) return;
  } catch {
    // Storage unavailable: show the notice every time.
  }

  // Keep key presses on the notice away from the window-level game shortcuts.
  el.addEventListener('keydown', (e) => e.stopPropagation());
  btn.addEventListener(
    'click',
    () => {
      try {
        localStorage.setItem(NOTICE_KEY, '1');
      } catch {
        // Ignore: the notice simply shows again next time.
      }
      el.classList.add('hidden');
    },
    { once: true }
  );
  el.classList.remove('hidden');
  btn.focus({ preventScroll: true });
}
