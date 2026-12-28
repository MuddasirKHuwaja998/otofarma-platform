/** The opening screen and chime, set up by /intro.js before the app loads (see that file). */
declare global {
  interface Window {
    otoIntro?: {
      /** The app is ready to be shown (and who is here); called again after signing in. */
      ready: (info: { signedIn?: boolean; name?: string }) => void;
      preview: () => boolean;
      supported: boolean;
    };
  }
}

/**
 * Tells the opening screen that the app is ready to be shown, and who is here. Signed-in pages call it from the app
 * shell (so it never lifts onto a half-built screen); the sign-in pages call it with signedIn: false, and the shell
 * calls it again after signing in, when the chime of the opening rings.
 */
export function introReady(info: { signedIn?: boolean; name?: string } = {}) {
  if (window.otoIntro?.ready) {
    window.otoIntro.ready(info);
    return;
  }
  const el = document.getElementById('oto-preloader');
  if (!el || el.dataset.leaving) return;
  el.dataset.leaving = '1';
  el.style.transition = 'opacity .35s ease';
  el.style.opacity = '0';
  setTimeout(() => el.remove(), 400);
}

/** Plays the opening chime now (from a tap, e.g. "Ascolta" in Account → Aspetto). */
export function previewIntroSound(): boolean {
  return window.otoIntro?.preview() ?? false;
}

export const introSoundSupported = (): boolean => !!window.otoIntro?.supported;
