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

/** Plays the opening chime now (from a tap, e.g. "Ascolta" in Account → Aspetto). */
export function previewIntroSound(): boolean {
  return window.otoIntro?.preview() ?? false;
}

export const introSoundSupported = (): boolean => !!window.otoIntro?.supported;
