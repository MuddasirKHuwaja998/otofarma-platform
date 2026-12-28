// The opening chime ("Carillon", chosen in December 2026) and how long the opening screen stays.
// A plain script loaded before the app, so the sound lines up with the opening animation.
//
// Browsers only let a page make a sound after the person has touched it (every phone, and most computers the first
// times). So the chime plays as the platform opens when the browser allows it (an installed app, a computer that
// already knows the site), and otherwise at the first tap, click or key, once each time the platform is opened.
// It never plays over a test the patient is taking, nor on the pages patients and new shops fill in, and it can be
// turned off in Account → Aspetto → Suono di avvio. On a phone set to silent it stays silent, as it should.
(function () {
  'use strict';
  var PLAYED = 'oto-intro-played';
  var OPENED = 'oto-opened';
  var LATE_LIMIT_MS = 90000; // a first touch after this long would not feel like "opening" any more
  var start = Date.now();
  var AC = window.AudioContext || window.webkitAudioContext;

  function session(key, value) {
    try {
      if (value === undefined) return sessionStorage.getItem(key);
      sessionStorage.setItem(key, value);
    } catch (e) {
      /* private mode: no memory, fine */
    }
    return null;
  }

  function soundOn() {
    try {
      var p = JSON.parse(localStorage.getItem('oto-appearance') || '{}');
      return p.sound !== 'off';
    } catch (e) {
      return true;
    }
  }

  function quietHere() {
    var p = location.pathname;
    // Hearing tests (AUDIOTEST, an open Screening 112) need silence; patients and new shops use the public pages.
    return /^\/(prenota|modulo|invite)(\/|$)/.test(p) || /^\/centre\/(audiotest|screening112\/[^/]+)(\/|$)/.test(p);
  }

  var firstOpen = !session(OPENED);
  session(OPENED, '1');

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
    var t = c.currentTime + 0.05;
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

  /** Plays on a context that is running, then frees it (phones allow only a few at a time). */
  function ring(c) {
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

  // --- When it plays ---

  var ctx = null;
  var done = !!session(PLAYED);
  var events = ['pointerup', 'touchend', 'click', 'keydown'];

  function finish() {
    done = true;
    session(PLAYED, '1');
    for (var i = 0; i < events.length; i++) window.removeEventListener(events[i], onGesture, true);
  }

  function tryNow() {
    if (done || !ctx) return;
    if (ctx.state === 'running') {
      finish();
      ring(ctx);
      ctx = null;
    }
  }

  function onGesture() {
    if (done) return;
    if (!soundOn() || quietHere() || Date.now() - start > LATE_LIMIT_MS) {
      finish();
      if (ctx) {
        try {
          ctx.close();
        } catch (e) {
          /* fine */
        }
        ctx = null;
      }
      return;
    }
    try {
      if (!ctx || ctx.state === 'closed') ctx = new AC();
      // iPhone: a silent one-sample sound inside the tap is what really opens the audio.
      var b = ctx.createBufferSource();
      b.buffer = ctx.createBuffer(1, 1, 22050);
      b.connect(ctx.destination);
      b.start(0);
      var p = ctx.resume();
      tryNow();
      if (p && p.then) p.then(tryNow, function () {});
    } catch (e) {
      finish();
    }
  }

  if (AC && !done && soundOn() && !quietHere()) {
    try {
      ctx = new AC();
    } catch (e) {
      ctx = null;
    }
    if (ctx) {
      // Allowed straight away (installed app, a computer that knows the site): ring with the opening animation.
      setTimeout(tryNow, 160);
      for (var i = 0; i < events.length; i++) window.addEventListener(events[i], onGesture, true);
    }
  }

  window.otoIntro = {
    /** The opening screen stays until then, the first time the platform is opened in this tab or app. */
    holdUntil: firstOpen ? start + 1300 : 0,
    /** For "Ascolta" in Account → Aspetto: plays the chime now (called from a tap). */
    preview: function () {
      if (!AC) return false;
      try {
        var c = new AC();
        if (c.resume) c.resume();
        ring(c);
        return true;
      } catch (e) {
        return false;
      }
    },
    supported: !!AC,
  };
})();
