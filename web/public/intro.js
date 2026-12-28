// The opening of the platform: the intro screen, its exit, and the opening chime ("Carillon", December 2026).
// A plain script loaded before the app, so everything lines up from the first frame.
//
// Every time the platform is OPENED (address typed, bookmark, app icon, a link from outside, a refresh) the full intro
// plays: the ring draws itself, the logo rises, the bar fills, then the screen lifts like a curtain onto the app.
// Steps inside the app never replay it.
//
// The chime: browsers (computers and phones alike) block a page's sound until the person clicks or taps it. So:
// - when the browser already allows sound (an installed app, a site it trusts) the chime rings with the logo;
// - otherwise, when someone is signed in, the intro ends on "Ciao, Miko! · Entra": that click rings the chime and
//   opens the app, every time;
// - on the sign-in page nothing waits: the chime rings as the person enters, after pressing Accedi.
// Never on the hearing-test pages (AUDIOTEST, an open Screening 112) or the public pages; off in
// Account → Aspetto → Suono di avvio (then no "Entra" step either). A phone set to silent stays silent.
(function () {
  'use strict';
  var started = Date.now();
  var root = document.documentElement;
  var AC = window.AudioContext || window.webkitAudioContext;
  var lang = /^en/i.test(root.getAttribute('lang') || '') ? 'en' : 'it';
  var TEXT = {
    it: { hi: 'Ciao, {name}!', welcome: 'Benvenuto', enter: 'Entra', tap: 'Tocca per entrare', click: 'Clicca o premi Invio per entrare', loading: 'Apertura della piattaforma Otofarma' },
    en: { hi: 'Hi, {name}!', welcome: 'Welcome', enter: 'Enter', tap: 'Tap to enter', click: 'Click or press Enter to continue', loading: 'Opening the Otofarma platform' },
  }[lang];
  var coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  var reduced =
    root.getAttribute('data-motion') === 'reduced' || !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function soundOn() {
    try {
      return JSON.parse(localStorage.getItem('oto-appearance') || '{}').sound !== 'off';
    } catch (e) {
      return true;
    }
  }

  // Hearing tests need silence; patients and new shops use the public pages.
  function quietPath(p) {
    return /^\/(prenota|modulo|invite)(\/|$)/.test(p) || /^\/centre\/(audiotest|screening112\/[^/]+)(\/|$)/.test(p);
  }

  // Opened, or a step inside the app (a link that reloads the page, back/forward, the reload after an update)?
  function opened() {
    if (document.hidden) return false;
    var nav = performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : null;
    var type = nav ? nav.type : 'navigate';
    if (type === 'back_forward') return false;
    try {
      if (Date.now() - Number(sessionStorage.getItem('oto:reloaded-at') || 0) < 15000) return false;
    } catch (e) {
      /* no storage */
    }
    if (type === 'reload') return true;
    // The app's own page was left a moment ago in this tab: a link inside the app, not an opening.
    try {
      if (Date.now() - Number(sessionStorage.getItem('oto:left-at') || 0) < 5000) return false;
    } catch (e) {
      /* no storage */
    }
    try {
      if (document.referrer && new URL(document.referrer).origin === location.origin) return false;
    } catch (e) {
      /* odd referrer: treat as opened */
    }
    return true;
  }

  var fresh = opened();
  var wantSound = fresh && !!AC && soundOn() && !quietPath(location.pathname);
  var MIN_SHOW = fresh ? (reduced ? 900 : 1950) : 0;
  root.setAttribute('data-intro', fresh ? (reduced ? 'still' : 'full') : 'quick');

  // --- The sound: four music-box notes (G, C, E, high G) with a soft room around them. ---

  function impulse(c, seconds, decay) {
    var rate = c.sampleRate;
    var length = Math.floor(rate * seconds);
    var buffer = c.createBuffer(2, length, rate);
    for (var ch = 0; ch < 2; ch++) {
      var d = buffer.getChannelData(ch);
      for (var i = 0; i < length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
    }
    return buffer;
  }

  function partial(c, dst, freq, t, amp, attack, decay) {
    var o = c.createOscillator();
    var g = c.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(amp, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    o.connect(g);
    g.connect(dst);
    o.start(t);
    o.stop(t + attack + decay + 0.05);
  }

  function carillon(c) {
    // Audio that has only just been opened (a tap a moment ago) gets a quarter of a second: speakers and Bluetooth
    // headphones that were asleep would otherwise swallow the first notes.
    var t = c.currentTime + (c.currentTime < 0.3 ? 0.25 : 0.04);
    var comp = c.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 3;
    comp.attack.value = 0.003;
    comp.release.value = 0.3;
    comp.connect(c.destination);
    var master = c.createGain();
    master.gain.value = 0.85;
    master.connect(comp);
    var room = c.createConvolver();
    room.buffer = impulse(c, 2.6, 3.4);
    var wet = c.createGain();
    wet.gain.value = 0.3;
    wet.connect(room);
    room.connect(comp);
    var bus = c.createGain();
    bus.connect(master);
    var send = c.createGain();
    send.gain.value = 1.1;
    bus.connect(send);
    send.connect(wet);
    var notes = [
      [783.99, 0],
      [1046.5, 0.13],
      [1318.51, 0.26],
      [1567.98, 0.42],
    ];
    for (var i = 0; i < notes.length; i++) {
      var f = notes[i][0];
      var s = t + notes[i][1];
      var len = i === notes.length - 1 ? 2.4 : 1.4;
      partial(c, bus, f, s, 0.15, 0.002, len);
      partial(c, bus, f * 1.003, s, 0.05, 0.002, len);
      partial(c, bus, f * 2, s, 0.03, 0.002, len * 0.4);
      partial(c, bus, f * 4.07, s, 0.02, 0.001, 0.25);
    }
  }

  function ringOn(c) {
    try {
      carillon(c);
    } catch (e) {
      /* an old browser without some audio node: no sound, nothing else changes */
    }
    setTimeout(function () {
      try {
        c.close();
      } catch (e) {
        /* already closed */
      }
    }, 6000);
  }

  // --- State ---

  var ctx = null;
  var played = false;
  var readyInfo = null; // { signedIn, name, quiet } from the app once it knows who is here
  var prompting = false;
  var leaving = false;
  var pendingWelcome = false;
  var timer = 0;
  var leaveTimer = 0;
  var entered = false; // "Entra" was pressed
  var events = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'];

  function context() {
    if (!ctx || ctx.state === 'closed') {
      try {
        ctx = new AC();
      } catch (e) {
        ctx = null;
      }
    }
    return ctx;
  }

  function stopListening() {
    for (var i = 0; i < events.length; i++) window.removeEventListener(events[i], onGesture, true);
  }

  function ring() {
    if (played || !ctx || ctx.state !== 'running') return;
    played = true;
    pendingWelcome = false;
    var c = ctx;
    ctx = null;
    stopListening();
    ringOn(c);
  }

  /** Rings as soon as the audio is allowed (right away, or when the browser confirms). */
  function ringWhenAllowed() {
    var c = ctx;
    if (!c) return;
    if (c.state === 'running') return ring();
    try {
      var p = c.resume();
      if (p && p.then) p.then(ring, function () {});
    } catch (e) {
      /* not allowed yet */
    }
  }

  /** Inside a click, tap or key: opens the audio (iPhone also needs a silent one-sample sound). */
  function unlock() {
    var c = context();
    if (!c) return;
    try {
      var b = c.createBufferSource();
      b.buffer = c.createBuffer(1, 1, 22050);
      b.connect(c.destination);
      b.start(0);
    } catch (e) {
      /* fine */
    }
    try {
      var p = c.resume();
      if (p && p.then) p.then(function () {}, function () {});
    } catch (e) {
      /* fine */
    }
  }

  function onGesture(e) {
    if (played || !wantSound || quietPath(location.pathname)) return;
    unlock();
    var waitForEntry = readyInfo && !readyInfo.signedIn;
    if (!waitForEntry) ringWhenAllowed();
    if (prompting) {
      if (e && e.type === 'keydown' && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
      prompting = false;
      entered = true;
      var btn = el('pl-enter');
      if (btn) btn.blur();
      leave();
    }
  }

  // --- The screen ---

  function el(id) {
    return document.getElementById(id);
  }

  function showPrompt() {
    var pre = el('oto-preloader');
    if (!pre) return leave();
    prompting = true;
    var name = readyInfo && readyInfo.name;
    var hello = el('pl-hello');
    var enter = el('pl-enter-label');
    var hint = el('pl-hint');
    if (hello) hello.textContent = name ? TEXT.hi.replace('{name}', name) : TEXT.welcome;
    if (enter) enter.textContent = TEXT.enter;
    if (hint) hint.textContent = coarse ? TEXT.tap : TEXT.click;
    pre.classList.add('is-prompt');
    var app = el('root');
    if (app) app.inert = true;
    var btn = el('pl-enter');
    if (btn) {
      btn.tabIndex = 0;
      // Focused once it is visible (next frames), and again if the app behind took the focus meanwhile.
      var focusIt = function () {
        if (!prompting) return;
        try {
          btn.focus({ preventScroll: true });
        } catch (e) {
          /* fine */
        }
      };
      requestAnimationFrame(function () {
        requestAnimationFrame(focusIt);
      });
      setTimeout(focusIt, 450);
    }
  }

  /**
   * The page behind is really there: not a loading placeholder, and its fonts in place (a font arriving later would
   * make the text jump just after the screen lifts).
   */
  function settled() {
    if (document.querySelector('[data-page-loading]')) return false;
    if (document.fonts && document.fonts.status === 'loading') return false;
    return true;
  }

  var readyAt = 0;
  function leave() {
    if (leaving) return;
    clearTimeout(timer);
    clearTimeout(leaveTimer);
    // Wait for the page (at most 3 seconds after the app said it was ready, then go anyway).
    if (!settled() && Date.now() - readyAt < 3000) {
      leaveTimer = setTimeout(leave, 60);
      return;
    }
    leaving = true;
    prompting = false;
    var pre = el('oto-preloader');
    var app = el('root');
    if (app) app.inert = false;
    if (!pre) return;
    var full = root.getAttribute('data-intro') === 'full';
    var gone = false;
    var remove = function () {
      if (gone) return;
      gone = true;
      if (pre.parentNode) pre.parentNode.removeChild(pre);
    };
    // Removed exactly when the lift has finished (with a safety net if the animation never reports its end).
    // (Only the screen's own lift or fade: the green line on its edge reports its own transition on the same element.)
    pre.addEventListener('animationend', function (e) {
      if (e.target === pre && !e.pseudoElement && e.animationName === 'pl-lift') remove();
    });
    pre.addEventListener('transitionend', function (e) {
      if (e.target === pre && !e.pseudoElement && e.propertyName === 'opacity' && !full) remove();
    });
    setTimeout(remove, full ? 1600 : 700);
    pre.classList.add('is-leaving');
  }

  function next() {
    clearTimeout(timer);
    if (leaving || prompting || entered || !readyInfo) return;
    var waited = Date.now() - started;
    if (waited < MIN_SHOW) {
      timer = setTimeout(next, MIN_SHOW - waited);
      return;
    }
    // Opening the app's pages straight away is pointless while they are still arriving: the bar stays full meanwhile.
    if (!settled() && Date.now() - readyAt < 3000 && !(wantSound && !played && readyInfo.signedIn)) {
      timer = setTimeout(next, 60);
      return;
    }
    if (wantSound && !played && !readyInfo.quiet) {
      if (ctx && ctx.state === 'running') {
        ring();
      } else if (readyInfo.signedIn) {
        return showPrompt();
      } else {
        // The sign-in page: no extra step; the chime rings as the person enters.
        pendingWelcome = true;
      }
    }
    leave();
  }

  if (wantSound) {
    context();
    // Allowed straight away: ring with the logo (it rises at about 0.3 s).
    setTimeout(function () {
      if (!played && ctx && ctx.state === 'running' && !quietPath(location.pathname)) ring();
    }, 380);
    for (var i = 0; i < events.length; i++) window.addEventListener(events[i], onGesture, true);
  }

  window.addEventListener('pagehide', function () {
    try {
      sessionStorage.setItem('oto:left-at', String(Date.now()));
    } catch (e) {
      /* no storage */
    }
  });

  document.addEventListener('DOMContentLoaded', function () {
    var pre = el('oto-preloader');
    if (pre) pre.setAttribute('aria-label', TEXT.loading);
  });

  // Still loading after the bar has filled (a slow connection): the bar keeps moving, so the screen never looks stuck.
  setTimeout(function () {
    var pre = el('oto-preloader');
    if (pre && !leaving && !prompting && !entered) pre.classList.add('is-waiting');
  }, MIN_SHOW + 400);

  // Safety net: if the app never reports in (it failed to load), the screen still lifts so its error page shows.
  setTimeout(function () {
    if (!readyInfo && !leaving) {
      readyAt = Date.now() - 3000;
      leave();
    }
  }, 45000);

  window.otoIntro = {
    /** Called by the app when it is ready to be shown, and again when someone signs in. */
    ready: function (info) {
      info = info || {};
      if (!readyAt) readyAt = Date.now();
      var wasOut = !!readyInfo && !readyInfo.signedIn;
      readyInfo = { signedIn: !!info.signedIn, name: info.name || '', quiet: quietPath(location.pathname) };
      if (!leaving) return next();
      // Entering after the sign-in page: the chime of the opening rings now.
      // (Only if the sign-in was done here with a click or key: a late chime at some later click would feel random.)
      if (wasOut && readyInfo.signedIn && pendingWelcome && !played && !readyInfo.quiet && soundOn()) {
        pendingWelcome = false;
        if (ctx && ctx.state === 'running') ring();
        else stopListening();
      }
    },
    /** For "Ascolta" in Account → Aspetto: plays the chime now (called from a tap). */
    preview: function () {
      if (!AC) return false;
      try {
        var c = new AC();
        if (c.resume) c.resume();
        ringOn(c);
        return true;
      } catch (e) {
        return false;
      }
    },
    supported: !!AC,
  };
})();
