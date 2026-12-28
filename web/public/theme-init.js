// Applies saved appearance before the first paint, so there is no flash of the wrong theme.
(function () {
  try {
    var p = JSON.parse(localStorage.getItem('oto-appearance') || '{}');
    var root = document.documentElement;
    var mode = p.theme || 'system';
    var dark = mode === 'dark' || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    root.setAttribute('data-mode', dark ? 'dark' : 'light');
    // The phone's browser bar and the page behind the opening screen take their colour now, not when the app loads.
    // (One colour from now on, the one of the theme chosen in Aspetto, whatever the device's own setting.)
    var bars = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < bars.length; i++) {
      if (i === 0) {
        bars[i].removeAttribute('media');
        bars[i].setAttribute('content', dark ? '#0b111c' : '#f6f8fb');
      } else bars[i].parentNode.removeChild(bars[i]);
    }
    var accents = ['otofarma', 'blue', 'teal', 'violet', 'rose', 'amber', 'graphite'];
    root.setAttribute('data-accent', accents.indexOf(p.accent) >= 0 ? p.accent : 'otofarma');
    root.setAttribute('data-font', p.font || 'inter');
    root.setAttribute('data-density', p.density || 'comfortable');
    root.setAttribute('data-motion', p.motion || (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'full'));
    if (p.locale) root.setAttribute('lang', p.locale);
  } catch (e) {
    /* storage unavailable: keep defaults */
  }
})();
