/* =========================================================================
   BLIND MECH v0.2 — audio manager
   Vol. 3 mechanical / tactical SFX (OGG), pooled playback, loop fades,
   master volume, mute, and STREAMER MODE peak limiting.
   If a file cannot be decoded, a quiet WebAudio beep stands in.
   ========================================================================= */
(function () {
  'use strict';

  var BASE = 'assets/sfx/';
  var entries = {};     // key -> { pool: [Audio], bad: bool }
  var loops = {};       // key -> { el, vol, target, timer }
  var enabled = true;
  var master = 0.7;     // 0..1 user volume
  var streamer = false; // caps peaks + rate
  var ctx = null;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  /* STREAMER MODE: hard cap on effective gain so no cue can spike loud. */
  function gain(v) {
    var g = clamp(v, 0, 1) * master;
    if (streamer) g = Math.min(g * 0.5, 0.32);
    else g = Math.min(g, 0.85);
    return g;
  }

  function beep(freq, dur, vol) {
    if (!enabled) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!ctx) ctx = new AC();
      if (ctx.state === 'suspended') ctx.resume();
      var o = ctx.createOscillator();
      var g = ctx.createGain();
      o.type = 'square';
      o.frequency.value = freq || 200;
      var v = gain(vol == null ? 0.05 : vol);
      g.gain.value = 0.0001;
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), ctx.currentTime + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + (dur || 0.08));
      o.connect(g); g.connect(ctx.destination);
      o.start(); o.stop(ctx.currentTime + (dur || 0.08) + 0.02);
    } catch (e) { /* best effort */ }
  }

  function makeAudio(key, loop) {
    var a = new Audio();
    a.preload = 'auto';
    a.src = BASE + key + '.ogg';
    a.loop = !!loop;
    a.addEventListener('error', function () {
      var e = entries[key];
      if (e) e.bad = true;
    });
    return a;
  }

  function entry(key) {
    if (!entries[key]) entries[key] = { pool: [], bad: false };
    return entries[key];
  }

  /* one-shot. opts: { vol, rate, max, fallbackFreq } */
  function play(key, opts) {
    if (!enabled) return;
    opts = opts || {};
    var vol = opts.vol == null ? 0.6 : opts.vol;
    var e = entry(key);
    if (e.bad) { beep(opts.fallbackFreq || 180, 0.06, vol * 0.12); return; }
    var a = null;
    for (var i = 0; i < e.pool.length; i++) {
      if (e.pool[i].paused || e.pool[i].ended) { a = e.pool[i]; break; }
    }
    var max = opts.max || 3;
    if (!a) {
      if (e.pool.length < max) { a = makeAudio(key, false); e.pool.push(a); }
      else a = e.pool[Math.floor(Math.random() * e.pool.length)];
    }
    try {
      a.currentTime = 0;
      a.volume = gain(vol);
      var rate = opts.rate || 1;
      if (streamer) rate = Math.min(rate, 1.05);
      a.playbackRate = clamp(rate, 0.5, 1.6);
    } catch (err) { /* ignore */ }
    try {
      var p = a.play();
      if (p && p.catch) p.catch(function () {});
    } catch (err2) { /* ignore */ }
  }

  /* looping bed. vol is the target level before master/streamer gain. */
  function startLoop(key, vol) {
    if (!enabled) return;
    var l = loops[key];
    if (!l) {
      l = loops[key] = { el: makeAudio(key, true), vol: 0, target: 0, timer: null };
    }
    l.target = vol == null ? 0.2 : vol;
    if (l.el.paused) {
      try { l.el.volume = 0; var p = l.el.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {}
    }
    if (!l.timer) {
      l.timer = setInterval(function () {
        var d = l.target - l.vol;
        l.vol += clamp(d, -0.04, 0.04);
        try { l.el.volume = gain(l.vol); } catch (e) {}
        if (l.target === 0 && l.vol <= 0.005 && !l.el.paused) {
          try { l.el.pause(); } catch (e2) {}
        }
      }, 60);
    }
  }

  function stopLoop(key) {
    var l = loops[key];
    if (!l) return;
    l.target = 0;
  }

  function stopAllLoops() {
    for (var k in loops) if (loops.hasOwnProperty(k)) stopLoop(k);
  }

  function setEnabled(on) {
    enabled = !!on;
    if (!enabled) {
      stopAllLoops();
      for (var k in loops) if (loops[k]) { try { loops[k].el.pause(); loops[k].vol = 0; loops[k].target = 0; } catch (e) {} }
    }
  }

  function setVolume(v) { master = clamp(v, 0, 1); }

  function setStreamer(on) {
    streamer = !!on;
    /* re-apply gains to live loops immediately */
    for (var k in loops) if (loops[k]) { try { loops[k].el.volume = gain(loops[k].vol); } catch (e) {} }
  }

  window.Sound = {
    play: play,
    startLoop: startLoop,
    stopLoop: stopLoop,
    stopAllLoops: stopAllLoops,
    setEnabled: setEnabled,
    setVolume: setVolume,
    setStreamer: setStreamer,
    isEnabled: function () { return enabled; },
    isStreamer: function () { return streamer; },
    masterGain: function (v) { return gain(v); }
  };
})();
