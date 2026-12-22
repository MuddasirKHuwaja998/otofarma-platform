import { useEffect, type RefObject } from 'react';

/**
 * A page with a bar fixed to the bottom of the screen (the order flow's Indietro / Avanti) registers it here, so
 * Oto's robot and the notifications move up above it instead of covering its buttons. Sets `data-oto-bar` and the
 * bar's height as `--oto-bar` on <html>; both go away when the bar does.
 */
export function useBottomBar(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const set = () => root.style.setProperty('--oto-bar', `${Math.round(el.getBoundingClientRect().height)}px`);
    set();
    root.dataset.otoBar = '1';
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(set) : null;
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      delete root.dataset.otoBar;
      root.style.removeProperty('--oto-bar');
    };
  }, [ref]);
}
