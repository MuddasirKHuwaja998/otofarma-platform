/**
 * After a new version is deployed, a page that was already open asks for files that no longer exist, and the app
 * would stop with a blank screen. When that happens we reload the page once (never in a loop), which loads the new
 * version.
 */
const KEY = 'oto:reloaded-at';

export function isStaleChunkError(e: unknown): boolean {
  const m = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  return /dynamically imported module|Importing a module script failed|error loading dynamically|ChunkLoadError|Loading chunk|Failed to fetch dynamically|module script|Unable to preload CSS/i.test(m);
}

/** Reloads once; returns false if we already reloaded in the last minute (the error is real, not a stale page). */
export function reloadOnce(): boolean {
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? 0);
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    /* storage off: reload anyway, the browser will stop a real loop */
  }
  window.location.reload();
  return true;
}

export function installStaleVersionReload() {
  window.addEventListener('vite:preloadError', (event) => {
    if (reloadOnce()) event.preventDefault();
  });
}
