/** The opening chime and screen timing, set up by /intro.js before the app loads (see that file). */
declare global {
  interface Window {
    otoIntro?: {
      holdUntil: number;
      preview: () => boolean;
      supported: boolean;
    };
  }
}

/** Plays the opening chime now (from a tap, e.g. "Ascolta" in Account → Aspetto). */
export function previewIntroSound(): boolean {
  return window.otoIntro?.preview() ?? false;
}

export const introSoundSupported = (): boolean => !!window.otoIntro?.supported;
