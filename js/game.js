/* =========================================================================
   BLIND MECH v0.2 — game logic
   Loop: AIM -> SCAN (drone cam snapshot) -> pick RAIL / EMP / FLARE -> FIRE
   Survive 03:00 (3 watches). HULL 0% -> teardown with the evidence frame.
   All timing uses an accumulated gameplay clock (pauses when the tab hides).
   ========================================================================= */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var R = window.MechRender;
  var S = window.Sound;

  /* ------------------------------ CONSTANTS ----------------------------- */
  var SHIFT_SECONDS = 180;
  var WATCH_SECONDS = 60;
  var SECTOR_KEY = ['N', 'E', 'S', 'W'];
  var SECTOR_DEG = [0, 90, 180, 270];
  var HIT_R = 0.105;
  var HULL_HIT_REAL = 25;
  var HULL_HIT_MIMIC = 20;
  var HEAT_RAIL = 16;
  var HEAT_EMP = 9;
  var HEAT_FLARE = -24;
  var HEAT_MISFIRE = 40;
  var HEAT_DEFLECT = 20;
  var HEAT_COOL_RATE = 3.0;
  var OVERHEAT_TIME = 3.0;
  var OVERHEAT_END_HEAT = 30;
  var SCAN_HOLD = 2.0;
  var SCAN_COOLDOWN = 0.9;
  var BEST_KEY = 'blindmech_v02_best';

  var WEAPONS = {
    rail: { cost: HEAT_RAIL, cooldown: 0.55, key: 'wRail' },
    emp: { cost: HEAT_EMP, cooldown: 0.72, key: 'wEmp' },
    flare: { cost: HEAT_FLARE, cooldown: 0.9, key: 'wFlare' }
  };

  var WAVES = [
    { speed: 0.058, spawn: 6.5, max: 3, mix: { real: 0.5, mimic: 0.2, decoy: 0.3 } },
    { speed: 0.068, spawn: 5.4, max: 3, mix: { real: 0.34, mimic: 0.36, decoy: 0.30 } },
    { speed: 0.078, spawn: 4.6, max: 3, mix: { real: 0.36, mimic: 0.32, decoy: 0.32 } }
  ];

  var WHEEL_ANGLE = { rail: -90, emp: 135, flare: 45 };

  /* ------------------------------ MODULE VARS --------------------------- */
  var G = null;
  var clock = 0;
  var screen = 'title';
  var lang = 'en';
  var streamer = false;
  var soundOn = true;
  var volume = 0.7;
  var bestScore = 0;
  var lastFrame = 0;
  var bannerTimer = null;

  var camCanvas, camCtx, radarCanvas, radarCtx;
  var domCache = {};

  /* ------------------------------ HELPERS ------------------------------- */
  function t(key, params) {
    var dict = (window.I18N && (window.I18N[lang] || window.I18N.en)) || {};
    var s = dict[key];
    if (s == null) s = window.I18N.en[key];
    if (s == null) return key;
    if (params) {
      s = s.replace(/\{(\w+)\}/g, function (m, k) { return params[k] != null ? params[k] : m; });
    }
    return s;
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, k) { return a + (b - a) * k; }
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    var m = Math.floor(sec / 60), s = sec % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function setText(el, v) {
    if (el && el.textContent !== v) el.textContent = v;
  }
  function setClass(el, name, on) {
    if (!el) return;
    if (el.classList.contains(name) !== !!on) el.classList.toggle(name, !!on);
  }
  function setHidden(el, hid) {
    if (!el) return;
    if (el.hidden !== !!hid) el.hidden = !!hid;
  }

  /* ------------------------------ STATE FACTORY ------------------------- */
  function makeState(idle) {
    return {
      idle: !!idle,
      elapsed: 0,
      hull: 100,
      parts: [false, false, false, false],
      heat: 20,
      aim: 0,
      weapon: 'rail',
      score: 0,
      kills: 0, hits: 0, misfires: 0, scans: 0, streak: 0,
      contacts: [],
      nextId: 1,
      nextSpawnAt: 1.0,
      firstSpawn: true,
      bag: [],
      snap: null,
      lastSnap: null,
      fx: [],
      shakeUntil: -1,
      redUntil: -1,
      exposedUntil: -1,
      overheatUntil: -1,
      overheatStart: -1,
      overheatWas: false,
      fireReadyAt: 0,
      scanReadyAt: 0,
      wave: 0,
      hbTimer: 0,
      alarmAt: -99,
      creakAt: 0,
      hitEvidence: null,
      log: [],
      result: ''
    };
  }

  function makeIdleState() {
    var g = makeState(true);
    /* decorative blips for the title backdrop (not interactive) */
    var deco = [
      { id: 1, kind: 'real', sector: 1, angleDeg: 112, r: 0.62, thermal: 84, mass: 620, eyes: 0 },
      { id: 2, kind: 'mimic', sector: 2, angleDeg: 196, r: 0.80, thermal: 36.6, mass: 66, eyes: 2 },
      { id: 3, kind: 'decoy', sector: 0, angleDeg: 24, r: 0.46, thermal: 12.1, mass: 0, eyes: 0 }
    ];
    g.contacts = deco.map(function (d) {
      return { id: d.id, kind: d.kind, sector: d.sector, angleDeg: d.angleDeg, r: d.r, speedMul: 1, boostUntil: -1, boostMul: 1, scanned: false, snapData: null };
    });
    g.nextId = 4;
    return g;
  }

  /* ------------------------------ LOG ----------------------------------- */
  function logEvent(key, params, cls) {
    if (!G) return;
    G.log.push({ t: fmtTime(G.elapsed), key: key, params: params || null, cls: cls || '' });
    if (G.log.length > 60) G.log.shift();
    renderLog();
    var last = G.log[G.log.length - 1];
    var nowEl = $('log-now');
    nowEl.textContent = last.t + '  ' + t(last.key, last.params);
    nowEl.className = last.cls;
    setText($('log-count'), String(G.log.length));
  }

  function renderLog() {
    var ul = $('log-list');
    ul.innerHTML = '';
    /* column-reverse list: first DOM child sits at the bottom, so append newest first */
    var items = G.log.slice(-18).reverse();
    items.forEach(function (it) {
      var li = document.createElement('li');
      if (it.cls) li.className = 'lg-' + it.cls;
      var st = document.createElement('span');
      st.className = 'lg-t';
      st.textContent = it.t;
      var sx = document.createElement('span');
      sx.textContent = t(it.key, it.params);
      li.appendChild(st); li.appendChild(sx);
      ul.appendChild(li);
    });
    setText($('log-count'), String(G.log.length));
  }

  function clearLog() {
    $('log-list').innerHTML = '';
    $('log-now').textContent = '';
    $('log-now').className = '';
  }

  /* ------------------------------ BANNERS / FLASH ----------------------- */
  function showBanner(text, cls, dur) {
    var el = $('banner'), tx = $('banner-text');
    tx.textContent = text;
    el.className = cls || '';
    el.hidden = false;
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(function () { el.hidden = true; }, (dur || 1.2) * 1000);
  }

  function flashScreen(type) {
    var f = $('fx-flash');
    var bg = '#fff4dc', peak = 0.7, dur = 240;
    if (type === 'hit') {
      bg = 'radial-gradient(ellipse at 50% 50%, rgba(255,40,20,0.02) 38%, rgba(255,40,20,0.90) 100%)';
      peak = 0.92; dur = 520;
    }
    else if (type === 'scan') { bg = 'rgba(255,250,235,1)'; peak = 0.8; dur = 230; }
    else if (type === 'emp') { bg = 'rgba(160,230,255,1)'; peak = 0.32; dur = 300; }
    else if (type === 'flare') { bg = 'rgba(255,214,140,1)'; peak = 0.28; dur = 300; }
    else if (type === 'kill') { bg = 'rgba(255,180,90,1)'; peak = 0.34; dur = 300; }
    if (streamer) peak = Math.min(peak, 0.2);
    f.style.transition = 'none';
    f.style.background = bg;
    f.style.opacity = String(peak);
    /* force reflow then fade */
    void f.offsetWidth;
    f.style.transition = 'opacity ' + dur + 'ms ease-out';
    f.style.opacity = '0';
  }

  /* ------------------------------ CONTACTS ------------------------------ */
  function refillBag(wave) {
    var n = 10;
    var real = Math.round(wave.mix.real * n);
    var mimic = Math.round(wave.mix.mimic * n);
    var decoy = n - real - mimic;
    var arr = [];
    var i;
    for (i = 0; i < real; i++) arr.push('real');
    for (i = 0; i < mimic; i++) arr.push('mimic');
    for (i = 0; i < decoy; i++) arr.push('decoy');
    for (i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    G.bag = arr;
  }

  function drawKind(wave) {
    if (!G.bag.length) refillBag(wave);
    return G.bag.pop();
  }

  function pickSector() {
    for (var tries = 0; tries < 4; tries++) {
      var sec = Math.floor(Math.random() * 4);
      var crowded = G.contacts.some(function (c) { return c.sector === sec && c.r > 0.72; });
      if (!crowded) return sec;
    }
    return Math.floor(Math.random() * 4);
  }

  function addContact(kind) {
    var sector = pickSector();
    var angleDeg = (SECTOR_DEG[sector] + (Math.random() * 2 - 1) * 28 + 360) % 360;
    var thermal, mass, eyes;
    if (kind === 'real') {
      thermal = +(72 + Math.random() * 24).toFixed(1);
      mass = Math.round((420 + Math.random() * 520) / 10) * 10;
      eyes = 0;
    } else if (kind === 'mimic') {
      thermal = 36.6;
      mass = Math.round(58 + Math.random() * 18);
      eyes = 2;
    } else {
      thermal = +(10 + Math.random() * 4).toFixed(1);
      mass = 0;
      eyes = 0;
    }
    var c = {
      id: G.nextId++, kind: kind, sector: sector, angleDeg: angleDeg,
      r: 1.0, speedMul: 1, boostUntil: -1, boostMul: 1,
      thermal: thermal, mass: mass, eyes: eyes,
      scanned: false, snapData: null
    };
    G.contacts.push(c);
    return c;
  }

  function removeContact(c) {
    G.contacts = G.contacts.filter(function (x) { return x !== c; });
    if (G.snap && G.snap.contactId === c.id) closeSnapshot();
  }

  function nearestInSector(sec) {
    var best = null;
    for (var i = 0; i < G.contacts.length; i++) {
      var c = G.contacts[i];
      if (c.sector === sec && c.r <= 0.995 && (!best || c.r < best.r)) best = c;
    }
    return best;
  }

  function nearestContactR() {
    var best = 2;
    for (var i = 0; i < G.contacts.length; i++) {
      if (G.contacts[i].r < best) best = G.contacts[i].r;
    }
    return best;
  }

  function maybeSpawn() {
    var wave = WAVES[G.wave];
    if (G.elapsed > SHIFT_SECONDS - 2) return;
    if (G.contacts.length >= wave.max) return;
    if (clock < G.nextSpawnAt) return;
    var kind;
    if (G.firstSpawn) { kind = 'real'; G.firstSpawn = false; }
    else kind = drawKind(wave);
    addContact(kind);
    G.nextSpawnAt = clock + wave.spawn * (0.9 + Math.random() * 0.2);
    S.play('sonar_contact', { vol: 0.26 });
  }

  /* ------------------------------ HEAT ---------------------------------- */
  function addHeat(v) {
    G.heat = clamp(G.heat + v, 0, 100);
  }

  function checkOverheat() {
    if (G.heat >= 100 && clock >= G.overheatUntil) {
      G.overheatUntil = clock + OVERHEAT_TIME;
      G.overheatStart = clock;
      G.overheatWas = true;
      S.play('overheat_warning', { vol: 0.5 });
      S.play('overheat_vent_steam', { vol: 0.42 });
      S.play('servo_overdrive', { vol: 0.3 });
      showBanner(t('banOverheat'), 'b-hot', 1.6);
      logEvent('evOverheat', null, 'bad');
      G.shakeUntil = Math.max(G.shakeUntil, clock + 0.35);
    }
  }

  /* ------------------------------ SNAPSHOT ------------------------------ */
  function closeSnapshot() {
    if (G && G.snap && G.snap.active) G.snap.active = false;
    S.stopLoop('drone_rotor_loop');
    var sfx = $('cam-scanfx');
    if (sfx) sfx.classList.remove('on');
  }

  function doScan() {
    if (screen !== 'play') return;
    var now = clock;
    if (now < G.scanReadyAt) {
      S.play('ui_cancel', { vol: 0.3 });
      return;
    }
    var tgt = nearestInSector(G.aim);
    G.scanReadyAt = now + SCAN_COOLDOWN;
    G.scans++;
    pressBtn('btn-scan');
    if (tgt) {
      G.snap = {
        active: true, startedAt: now, until: now + SCAN_HOLD,
        sector: G.aim, contactId: tgt.id, kind: tgt.kind,
        thermal: tgt.thermal, mass: tgt.mass, eyes: tgt.eyes,
        angleDeg: tgt.angleDeg, r: tgt.r, dataUrl: null, captured: false,
        atElapsed: G.elapsed
      };
      G.lastSnap = G.snap;
      tgt.scanned = true;
      tgt.snapData = { thermal: tgt.thermal, mass: tgt.mass, eyes: tgt.eyes, kind: tgt.kind, dataUrl: null, atElapsed: G.elapsed };
      S.play('radio_squelch_open', { vol: 0.4 });
      S.play('target_lock_acquire', { vol: 0.42 });
      S.startLoop('drone_rotor_loop', 0.16);
      $('cam-scanfx').classList.add('on');
      flashScreen('scan');
      logEvent('evScanHit', { s: SECTOR_KEY[G.aim], n: ('0' + tgt.id).slice(-2) }, '');
    } else {
      G.snap = {
        active: true, startedAt: now, until: now + 1.2,
        sector: G.aim, contactId: null, kind: null,
        thermal: null, mass: null, eyes: null,
        angleDeg: SECTOR_DEG[G.aim], r: 0.5, dataUrl: null, captured: true,
        atElapsed: G.elapsed
      };
      S.play('radio_squelch_open', { vol: 0.32 });
      S.play('comms_static_burst', { vol: 0.32 });
      $('cam-scanfx').classList.remove('on');
      flashScreen('scan');
      logEvent('evScanNone', { s: SECTOR_KEY[G.aim] }, '');
    }
    updateHudDom();
  }

  /* ------------------------------ AWARD / HIT --------------------------- */
  function awardKill(tgt, kind, pts) {
    var now = clock;
    G.streak++;
    G.kills++;
    G.score += pts;
    G.fx.push({ kind: kind, angleDeg: tgt.angleDeg, r: tgt.r, at: now });
    removeContact(tgt);
    if (kind === 'real') {
      showBanner(t('banKillReal') + ' +' + pts, 'b-good', 1.0);
      S.play('shell_casing_drop', { vol: 0.28 });
      flashScreen('kill');
    } else if (kind === 'mimic') {
      showBanner(t('banKillMimic') + ' +' + pts, 'b-good', 1.0);
      S.play('target_lock_confirm', { vol: 0.4 });
      S.play('autocannon_single', { vol: 0.28 });
      flashScreen('emp');
    } else {
      showBanner(t('banKillEcho') + ' +' + pts, 'b-good', 1.0);
      S.play('radar_ping_short', { vol: 0.34 });
      flashScreen('flare');
    }
    logEvent(kind === 'real' ? 'evDestroyed' : kind === 'mimic' ? 'evMimicKill' : 'evDecoyKill', { pts: pts }, 'good');
    G.shakeUntil = Math.max(G.shakeUntil, now + 0.22);
  }

  function resolveArrival(c) {
    var now = clock;
    if (c.kind === 'decoy') {
      G.fx.push({ kind: 'decoy', angleDeg: c.angleDeg, r: 0.1, at: now });
      removeContact(c);
      logEvent('evDecoyGone', null, '');
      S.play('radar_ping_short', { vol: 0.22, rate: 0.7 });
      return;
    }
    var dmg = c.kind === 'real' ? HULL_HIT_REAL : HULL_HIT_MIMIC;
    G.hull = Math.max(0, G.hull - dmg);
    G.hits++;
    G.streak = 0;
    G.parts[c.sector] = true;
    G.hitEvidence = { sector: c.sector, kind: c.kind, snap: c.snapData || null, atElapsed: G.elapsed };
    G.shakeUntil = now + 0.5;
    G.redUntil = now + 0.55;
    $('cam-scanfx').classList.remove('on');
    if (G.snap && G.snap.contactId === c.id) closeSnapshot();
    removeContact(c);
    G.fx.push({ kind: c.kind, angleDeg: c.angleDeg, r: 0.1, at: now });
    S.play('hull_breach_alarm', { vol: 0.55 });
    flashScreen('hit');
    logEvent(c.kind === 'real' ? 'evHitReal' : 'evHitMimic', { s: SECTOR_KEY[c.sector] }, 'bad');
    showBanner(t('banBreach') + ' -' + dmg + '%', 'b-hot', 1.3);

    if (G.hull <= 0) {
      endShift('over');
      return;
    }
    if (G.hull <= 33) {
      S.play('critical_hull_alarm', { vol: 0.42 });
      S.startLoop('reactor_idle_loop', 0.13);
      logEvent('evHullCritical', null, 'bad');
    }
  }

  /* ------------------------------ WEAPON / FIRE ------------------------- */
  function selectWeapon(w) {
    if (!WEAPONS[w] || !G) return;
    if (G.weapon === w) return;
    G.weapon = w;
    if (screen === 'play') S.play('weapon_wheel_click', { vol: 0.42 });
    updateHudDom();
  }

  function doFire() {
    if (screen !== 'play') return;
    var now = clock;
    if (now < G.overheatUntil) {
      S.play('weapon_wheel_lock', { vol: 0.36 });
      return;
    }
    if (now < G.fireReadyAt) return;
    var w = G.weapon;
    var tgt = nearestInSector(G.aim);
    if (!tgt) {
      G.fireReadyAt = now + 0.35;
      S.play('ui_cancel', { vol: 0.28 });
      logEvent('evNoContact', null, '');
      return;
    }
    G.fireReadyAt = now + WEAPONS[w].cooldown;
    pressBtn('btn-fire');

    if (w === 'flare') {
      addHeat(HEAT_FLARE);
      S.play('steam_vent_burst', { vol: 0.4 });
      S.play('pressure_release', { vol: 0.28 });
      if (tgt.kind === 'decoy') {
        awardKill(tgt, 'decoy', 80);
      } else {
        G.streak = 0;
        logEvent('evFlareCoolOnly', null, '');
        showBanner(t('banCool'), 'b-warn', 0.9);
      }
      return;
    }

    if (w === 'rail') {
      S.play('railgun_capacitor', { vol: 0.42 });
      S.play('cannon_heavy_fire', { vol: 0.48 });
      if (tgt.kind === 'real') {
        addHeat(HEAT_RAIL);
        awardKill(tgt, 'real', 100);
      } else if (tgt.kind === 'mimic') {
        addHeat(HEAT_DEFLECT);
        G.streak = 0;
        tgt.boostUntil = now + 4.0;
        tgt.boostMul = 1.45;
        showBanner(t('banDeflect'), 'b-warn', 1.2);
        logEvent('evDeflect', null, 'bad');
        S.play('warning_tone_hi', { vol: 0.3 });
        G.shakeUntil = Math.max(G.shakeUntil, now + 0.18);
      } else {
        addHeat(HEAT_MISFIRE);
        G.streak = 0;
        G.misfires++;
        G.exposedUntil = now + 3.0;
        showBanner(t('banExposed'), 'b-hot', 1.6);
        logEvent('evMisfire', null, 'bad');
        S.play('overheat_warning', { vol: 0.42 });
      }
      checkOverheat();
      return;
    }

    if (w === 'emp') {
      S.play('charge_bolt', { vol: 0.4 });
      addHeat(HEAT_EMP);
      if (tgt.kind === 'mimic') {
        awardKill(tgt, 'mimic', 120);
      } else if (tgt.kind === 'real') {
        G.streak = 0;
        logEvent('evEmpArmor', null, 'bad');
        showBanner(t('banEmpNo'), 'b-warn', 1.0);
        S.play('warning_tone_lo', { vol: 0.3 });
      } else {
        G.streak = 0;
        logEvent('evEmpEcho', null, '');
        showBanner(t('banEmpNo'), 'b-warn', 1.0);
      }
      checkOverheat();
    }
  }

  function pressBtn(id) {
    var b = $(id);
    if (!b) return;
    b.classList.add('pressed');
    setTimeout(function () { b.classList.remove('pressed'); }, 130);
  }

  /* ------------------------------ AIM ----------------------------------- */
  function setAim(sec) {
    if (screen !== 'play') return;
    sec = ((sec % 4) + 4) % 4;
    if (sec === G.aim) return;
    G.aim = sec;
    S.play('servo_shoulder_turn', { vol: 0.26 });
    updateHudDom();
  }

  /* ------------------------------ SHIFT FLOW ---------------------------- */
  function startShift() {
    G = makeState(false);
    G.nextSpawnAt = clock + 1.0;
    screen = 'play';
    document.body.dataset.screen = 'play';
    document.body.dataset.result = '';
    setHidden($('title-screen'), true);
    setHidden($('end-screen'), true);
    setHidden($('banner'), true);
    clearLog();
    $('cam-scanfx').classList.remove('on');
    $('cam-reticle').hidden = true;
    var hps = document.querySelectorAll('.hp');
    for (var i = 0; i < hps.length; i++) hps[i].classList.remove('hit');
    $('hull-panel').classList.remove('critical', 'danger');
    S.stopAllLoops();
    S.startLoop('cockpit_hum_loop', 0.16);
    S.play('cockpit_canopy_seal', { vol: 0.44 });
    S.play('ui_confirm', { vol: 0.38 });
    logEvent('evShiftStart', null, '');
    logEvent('evWatch1', null, '');
    showBanner(t('banWatch1'), 'b-warn', 1.6);
    updateHudDom();
  }

  function showTitle() {
    screen = 'title';
    document.body.dataset.screen = 'title';
    document.body.dataset.result = '';
    setHidden($('end-screen'), true);
    setHidden($('title-screen'), false);
    setHidden($('banner'), true);
    $('cam-scanfx').classList.remove('on');
    S.stopAllLoops();
    G = makeIdleState();
    clearLog();
    setText($('title-best'), String(bestScore));
    updateHudDom();
  }

  function endShift(result) {
    if (screen !== 'play') return;
    screen = result === 'survived' ? 'survived' : 'over';
    G.result = result;
    document.body.dataset.screen = screen;
    document.body.dataset.result = result;
    $('cam-scanfx').classList.remove('on');
    S.stopAllLoops();
    S.play(result === 'survived' ? 'ui_confirm' : 'critical_hull_alarm', { vol: 0.5 });
    if (G.score > bestScore) {
      bestScore = G.score;
      try { localStorage.setItem(BEST_KEY, String(bestScore)); } catch (e) {}
    }
    fillEndScreen(result);
    setHidden($('end-screen'), false);
    updateHudDom();
  }

  function fillEndScreen(result) {
    var kicker = $('end-kicker'), title = $('end-title'), why = $('end-why'),
      reason = $('end-reason'), scan = $('end-scan'), stats = $('end-stats'),
      evLabel = $('end-ev-label'), evImg = $('end-ev-img'), evNone = $('end-ev-none'),
      evBox = $('end-evidence');

    if (result === 'over') {
      kicker.textContent = t('goKicker');
      title.textContent = t('goTitle');
      why.hidden = false;
      why.textContent = t('goWhy');
      var ev = G.hitEvidence;
      var secName = ev ? SECTOR_KEY[ev.sector] : '—';
      reason.textContent = t(ev && ev.kind === 'mimic' ? 'goReasonMimic' : 'goReasonReal', { s: secName });
      var sd = ev && ev.snap;
      if (sd) {
        scan.textContent = t('goScanHad', {
          t: sd.thermal.toFixed(1), m: sd.mass, e: sd.eyes,
          cls: t(sd.kind === 'real' ? 'classReal' : sd.kind === 'mimic' ? 'classMimic' : 'classEcho')
        });
      } else {
        scan.textContent = t('goScanNever');
      }
      evLabel.textContent = t('goEvidence');
      evBox.hidden = false;
      var killerSnapUrl = (sd && sd.dataUrl) ? sd.dataUrl : null;
      var imgUrl = killerSnapUrl || ((G.lastSnap && G.lastSnap.dataUrl) ? G.lastSnap.dataUrl : null);
      evLabel.textContent = t(killerSnapUrl ? 'goEvidence' : (imgUrl ? 'goEvidenceOther' : 'goEvidence'));
      if (imgUrl) {
        evImg.src = imgUrl;
        evImg.hidden = false;
        evNone.hidden = true;
      } else {
        evImg.hidden = true;
        evImg.removeAttribute('src');
        evNone.hidden = false;
        evNone.textContent = t('goNoEvidence');
      }
      stats.textContent = t('goStats', { t: fmtTime(G.elapsed), s: G.score, k: G.kills, h: G.hits, m: G.misfires });
      $('btn-retry-label').textContent = t('goRetry');
    } else {
      kicker.textContent = t('svKicker');
      title.textContent = t('svTitle');
      why.hidden = true;
      reason.textContent = t('svTwist');
      scan.textContent = t('svLine', { k: G.kills, m: G.misfires, h: Math.round(G.hull) });
      stats.textContent = t('svScore', { s: G.score, b: bestScore });
      evBox.hidden = true;
      $('btn-retry-label').textContent = t('svRetry');
    }
  }

  /* ------------------------------ UPDATE -------------------------------- */
  function onWaveStart(wi) {
    var now = clock;
    G.bag = [];
    if (wi === 1) {
      showBanner(t('banWatch2'), 'b-warn', 1.8);
      logEvent('evWatch2', null, '');
      S.play('warning_tone_lo', { vol: 0.32 });
      S.play('radar_ping_deep', { vol: 0.32 });
    } else if (wi === 2) {
      showBanner(t('banWatch3'), 'b-hot', 1.8);
      logEvent('evWatch3', null, 'bad');
      S.play('missile_lock_alarm', { vol: 0.28 });
    }
    G.nextSpawnAt = Math.min(G.nextSpawnAt, now + 1.2);
  }

  function update(dt) {
    var now = clock;
    G.elapsed += dt;

    /* watch (wave) transitions */
    var wi = Math.min(2, Math.floor(G.elapsed / WATCH_SECONDS));
    if (wi !== G.wave) {
      G.wave = wi;
      onWaveStart(wi);
    }

    maybeSpawn();

    /* contacts approach */
    var wave = WAVES[G.wave];
    var globalMul = (now < G.exposedUntil ? 1.5 : 1) * (now < G.overheatUntil ? 1.35 : 1);
    var snapshot = G.contacts.slice();
    for (var i = 0; i < snapshot.length; i++) {
      var c = snapshot[i];
      if (G.contacts.indexOf(c) < 0) continue;
      var sp = wave.speed * c.speedMul;
      if (now < c.boostUntil) sp *= c.boostMul;
      sp *= globalMul;
      c.r -= sp * dt;
      if (c.r <= HIT_R) {
        resolveArrival(c);
        if (screen !== 'play') return;
      }
    }

    /* heat / overheat */
    if (now < G.overheatUntil) {
      var frac = (now - G.overheatStart) / OVERHEAT_TIME;
      G.heat = Math.max(OVERHEAT_END_HEAT, 100 - frac * (100 - OVERHEAT_END_HEAT));
    } else {
      if (G.overheatWas) {
        G.overheatWas = false;
        G.heat = OVERHEAT_END_HEAT;
        logEvent('evOverheatEnd', null, '');
        S.play('joint_lock_click', { vol: 0.32 });
      }
      G.heat = Math.max(0, G.heat - HEAT_COOL_RATE * dt);
    }

    /* fx cleanup */
    G.fx = G.fx.filter(function (f) { return now - f.at < 0.9; });

    /* snapshot expiry */
    if (G.snap && G.snap.active && now >= G.snap.until) {
      closeSnapshot();
    }

    /* heartbeat / proximity ping — faster as a contact closes in */
    G.hbTimer -= dt;
    if (G.hbTimer <= 0) {
      var nearR = nearestContactR();
      if (nearR < 0.60) {
        var k = 1 - (nearR - HIT_R) / (0.60 - HIT_R);
        S.play('radar_ping_deep', { vol: 0.14 + k * 0.32, rate: 0.9 + k * 0.45 });
        G.hbTimer = lerp(1.5, 0.42, k);
      } else {
        G.hbTimer = 0.55;
      }
    }
    /* proximity alarm once when a contact enters 0.25 km */
    if (nearestContactR() < 0.255 && now - G.alarmAt > 5.5) {
      G.alarmAt = now;
      S.play('missile_lock_alarm', { vol: 0.3 });
      logEvent('evLockAlarm', null, 'bad');
    }

    /* hull critical creak */
    if (G.hull <= 33 && G.hull > 0 && now >= G.creakAt) {
      G.creakAt = now + 6 + Math.random() * 4;
      S.play('frame_stress_creak', { vol: 0.22 });
    }

    /* survive check */
    if (G.elapsed >= SHIFT_SECONDS) {
      endShift('survived');
    }
  }

  /* ------------------------------ HUD DOM ------------------------------- */
  function updateHudDom() {
    if (!G) return;
    var now = clock;

    /* top bar */
    setText($('watch-num'), (G.wave + 1) + '/3');
    setText($('clock'), fmtTime(Math.min(G.elapsed, SHIFT_SECONDS)));
    setText($('score'), String(G.score));
    setText($('best'), String(bestScore));
    var nearR = nearestContactR();
    var urgent = screen === 'play' && (nearR < 0.26 || (now < G.overheatUntil));
    setClass(document.querySelector('.tb-clock'), 'urgent', urgent);
    setText($('title-best'), String(bestScore));

    /* sound label + streamer buttons */
    setText($('sound-label'), soundOn ? t('soundOn') : t('soundOff'));
    var bs = $('btn-sound');
    if (bs.getAttribute('aria-pressed') !== String(soundOn)) bs.setAttribute('aria-pressed', String(soundOn));

    /* hull */
    var hp = Math.max(0, Math.round(G.hull));
    setText($('hull-pct'), hp + '%');
    var hullState = hp > 66 ? 'intact' : (hp > 33 ? 'damaged' : 'critical');
    if (domCache.hullState !== hullState) {
      domCache.hullState = hullState;
      $('hull-img').src = 'assets/theme/instruments/hull_' + hullState + '.png';
    }
    setClass($('hull-panel'), 'critical', hullState === 'critical');
    setClass($('hull-panel'), 'danger', hullState !== 'intact');
    var hps = document.querySelectorAll('.hp');
    for (var i = 0; i < hps.length; i++) {
      var p = Number(hps[i].dataset.part);
      setClass(hps[i], 'hit', !!G.parts[p]);
    }

    /* heat */
    var tempC = Math.round(40 + G.heat);
    setText($('heat-val'), tempC + '°C');
    var hb = $('heat-bar');
    var fill = $('heat-fill');
    var wPct = clamp(G.heat, 0, 100);
    fill.style.width = 'calc((100% - 14px) * ' + (wPct / 100).toFixed(3) + ')';
    setClass(hb, 'hot', G.heat >= 70 && now >= G.overheatUntil);
    setClass(hb, 'overheat', now < G.overheatUntil);

    /* fire button lock */
    var locked = now < G.overheatUntil;
    setClass($('btn-fire'), 'locked', locked);
    setText($('fire-sub'), locked ? ('LOCK ' + Math.max(0, G.overheatUntil - now).toFixed(1) + 's') : t(WEAPONS[G.weapon].key));

    /* scan button */
    var cooling = now < G.scanReadyAt;
    setClass($('btn-scan'), 'cooling', cooling);
    setText($('scan-sub'), cooling ? t('hScanWait') : t('hScanReady'));

    /* radar count */
    setText($('radar-count'), String(G.contacts.length));

    /* weapons */
    setText($('weapon-name'), t(WEAPONS[G.weapon].key));
    var chips = document.querySelectorAll('.chip');
    for (var c2 = 0; c2 < chips.length; c2++) {
      setClass(chips[c2], 'active', chips[c2].dataset.weapon === G.weapon);
    }
    var slots = document.querySelectorAll('.wheel-slot');
    for (var s2 = 0; s2 < slots.length; s2++) {
      setClass(slots[s2], 'active', slots[s2].dataset.weapon === G.weapon);
    }
    var wedges = document.querySelectorAll('#wheel-svg .wedge');
    for (var w2 = 0; w2 < wedges.length; w2++) {
      setClass(wedges[w2], 'active', wedges[w2].dataset.w === G.weapon);
    }
    setClass($('wheel-wrap'), 'locked', locked);

    /* cam header */
    var snapActive = !!(G.snap && G.snap.active);
    setText($('cam-mode'), snapActive ? t('hCamSnap') : t('hCamLive'));
    setClass(document.querySelector('.cam-top'), 'snapshot', snapActive);
    setText($('cam-bearing'), SECTOR_KEY[G.aim]);
    var compPos = ((0.5 - SECTOR_DEG[G.aim] / 180) * 100).toFixed(0) + '%';
    if (domCache.compass !== compPos) {
      domCache.compass = compPos;
      $('compass').style.backgroundPositionX = compPos;
    }
    setText($('cam-hold'), snapActive ? (t('hHold') + ' ' + Math.max(0, G.snap.until - now).toFixed(1) + 's') : '');

    /* reticle */
    var liveTgt = nearestInSector(G.aim);
    var ret = $('cam-reticle');
    var retSrc = '';
    if (!snapActive && liveTgt) retSrc = 'assets/theme/instruments/reticle_acquiring.png';
    if (domCache.reticle !== retSrc) {
      domCache.reticle = retSrc;
      if (retSrc) {
        ret.src = retSrc;
        ret.hidden = false;
      } else {
        ret.hidden = true;
      }
    }

    /* readout */
    var ro = $('readout');
    var modeEl = $('ro-mode');
    if (snapActive) {
      if (G.snap.contactId != null) {
        setText($('ro-thermal'), G.snap.thermal.toFixed(1) + '°C');
        setText($('ro-mass'), G.snap.mass + ' kg');
        setText($('ro-eyes'), String(G.snap.eyes));
        setText($('ro-range'), (G.snap.r * 1.2).toFixed(2) + ' km');
        setText(modeEl, 'SNAPSHOT #' + ('0' + G.snap.contactId).slice(-2) + ' · ' + SECTOR_KEY[G.snap.sector]);
        setText($('ro-note'), Math.max(0, G.snap.until - now).toFixed(1) + 's');
        ro.className = 'snap';
      } else {
        setText($('ro-thermal'), '---');
        setText($('ro-mass'), '---');
        setText($('ro-eyes'), '---');
        setText($('ro-range'), '---');
        setText(modeEl, t('hNoContactScan'));
        setText($('ro-note'), SECTOR_KEY[G.aim]);
        ro.className = 'snap';
      }
    } else if (G.lastSnap && G.lastSnap.contactId != null) {
      var ls = G.lastSnap;
      setText($('ro-thermal'), ls.thermal.toFixed(1) + '°C');
      setText($('ro-mass'), ls.mass + ' kg');
      setText($('ro-eyes'), String(ls.eyes));
      setText($('ro-range'), (ls.r * 1.2).toFixed(2) + ' km');
      setText(modeEl, t('hLastSnap') + ' #' + ('0' + ls.contactId).slice(-2) + ' · ' + SECTOR_KEY[ls.sector]);
      setText($('ro-note'), Math.max(0, G.elapsed - ls.atElapsed).toFixed(0) + 's');
      ro.className = 'stale';
    } else {
      setText($('ro-thermal'), '---');
      setText($('ro-mass'), '---');
      setText($('ro-eyes'), '---');
      setText($('ro-range'), '---');
      setText(modeEl, t('hNoScanYet'));
      setText($('ro-note'), '—');
      ro.className = 'live';
    }
  }

  /* ------------------------------ RENDER LOOP --------------------------- */
  function render() {
    var now = clock;
    var view = {
      aim: G.aim,
      contacts: G.contacts,
      snap: G.snap,
      streamer: streamer,
      shake: G.shakeUntil > now ? (G.shakeUntil - now) / 0.5 : 0,
      red: G.redUntil > now ? (G.redUntil - now) / 0.55 : 0,
      fx: G.fx,
      overheat: now < G.overheatUntil,
      exposed: now < G.exposedUntil,
      sweepDeg: (now * 85) % 360,
      snapCount: G.scans
    };
    R.drawCam(camCtx, view, now);
    R.drawRadar(radarCtx, view, now);

    /* capture the snapshot still as evidence for the teardown */
    if (screen === 'play' && G.snap && G.snap.active && G.snap.contactId != null && !G.snap.captured) {
      G.snap.captured = true;
      try {
        var url = camCanvas.toDataURL('image/jpeg', 0.82);
        G.snap.dataUrl = url;
        var c = null;
        for (var i = 0; i < G.contacts.length; i++) if (G.contacts[i].id === G.snap.contactId) c = G.contacts[i];
        if (c && c.snapData) c.snapData.dataUrl = url;
      } catch (e) { /* tainted canvas never happens on same-origin */ }
    }
  }

  function frame(ts) {
    requestAnimationFrame(frame);
    if (!lastFrame) lastFrame = ts;
    var dt = (ts - lastFrame) / 1000;
    lastFrame = ts;
    if (dt > 0.1) dt = 0.1;
    if (dt < 0) dt = 0;
    if (document.hidden) dt = 0;
    clock += dt;

    if (screen === 'play') update(dt);
    render();
    updateHudDom();
  }

  /* ------------------------------ LANGUAGE / OPTIONS -------------------- */
  function applyLang(next) {
    lang = next === 'kr' ? 'kr' : 'en';
    document.body.dataset.lang = lang;
    document.documentElement.lang = lang === 'kr' ? 'ko' : 'en';
    var nodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) {
      var k = nodes[i].dataset.i18n;
      nodes[i].textContent = t(k);
    }
    $('btn-en').classList.toggle('active', lang === 'en');
    $('btn-kr').classList.toggle('active', lang === 'kr');
    if (G) renderLog();
    if (screen === 'over' || screen === 'survived') fillEndScreen(G.result);
    updateHudDom();
  }

  function toggleStreamer() {
    streamer = !streamer;
    document.body.dataset.streamer = streamer ? '1' : '0';
    S.setStreamer(streamer);
    $('btn-streamer').setAttribute('aria-pressed', String(streamer));
    $('title-streamer').setAttribute('aria-pressed', String(streamer));
    if (screen === 'play') S.play('ui_click', { vol: 0.3 });
  }

  function toggleSound() {
    soundOn = !soundOn;
    S.setEnabled(soundOn);
    S.setVolume(volume);
    if (soundOn && screen === 'play') {
      S.startLoop('cockpit_hum_loop', 0.16);
      S.play('ui_click', { vol: 0.3 });
    }
    $('btn-sound').setAttribute('aria-pressed', String(soundOn));
    updateHudDom();
  }

  function setVolume(pct) {
    volume = clamp(pct / 100, 0, 1);
    S.setVolume(volume);
    setText($('vol-val'), String(Math.round(volume * 100)));
    $('vol').value = String(Math.round(volume * 100));
  }

  /* ------------------------------ WHEEL BUILD --------------------------- */
  function buildWheel() {
    var svg = $('wheel-svg');
    svg.innerHTML = '';
    var cx = 180, cy = 180, r0 = 92, r1 = 166, half = 20.5 * Math.PI / 180;
    Object.keys(WHEEL_ANGLE).forEach(function (w) {
      var th = WHEEL_ANGLE[w] * Math.PI / 180;
      var p1 = [cx + r0 * Math.cos(th - half), cy + r0 * Math.sin(th - half)];
      var p2 = [cx + r1 * Math.cos(th - half), cy + r1 * Math.sin(th - half)];
      var p3 = [cx + r1 * Math.cos(th + half), cy + r1 * Math.sin(th + half)];
      var p4 = [cx + r0 * Math.cos(th + half), cy + r0 * Math.sin(th + half)];
      var d = 'M ' + p1[0].toFixed(1) + ' ' + p1[1].toFixed(1) +
        ' L ' + p2[0].toFixed(1) + ' ' + p2[1].toFixed(1) +
        ' A ' + r1 + ' ' + r1 + ' 0 0 1 ' + p3[0].toFixed(1) + ' ' + p3[1].toFixed(1) +
        ' L ' + p4[0].toFixed(1) + ' ' + p4[1].toFixed(1) +
        ' A ' + r0 + ' ' + r0 + ' 0 0 0 ' + p1[0].toFixed(1) + ' ' + p1[1].toFixed(1) + ' Z';
      var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      path.setAttribute('class', 'wedge');
      path.setAttribute('data-w', w);
      svg.appendChild(path);
    });
    /* wheel hotspot buttons follow the same polar layout (radius 126 of 360) */
    var slots = document.querySelectorAll('.wheel-slot');
    for (var i = 0; i < slots.length; i++) {
      var w2 = slots[i].dataset.weapon;
      var th2 = WHEEL_ANGLE[w2] * Math.PI / 180;
      var lx = 180 + 122 * Math.cos(th2), ly = 180 + 122 * Math.sin(th2);
      slots[i].style.left = (lx / 360 * 100).toFixed(2) + '%';
      slots[i].style.top = (ly / 360 * 100).toFixed(2) + '%';
      slots[i].style.width = '24%';
      slots[i].style.height = '15%';
    }
  }

  /* ------------------------------ EVENTS -------------------------------- */
  function bindEvents() {
    /* title / end buttons */
    $('btn-begin').addEventListener('click', function () { S.play('ui_confirm', { vol: 0.4 }); startShift(); });
    $('btn-retry').addEventListener('click', function () { S.play('ui_confirm', { vol: 0.4 }); startShift(); });
    $('btn-to-title').addEventListener('click', function () { S.play('ui_click', { vol: 0.35 }); showTitle(); });

    /* actions */
    $('btn-scan').addEventListener('click', function () { doScan(); });
    $('btn-fire').addEventListener('click', function () { doFire(); });

    /* weapon selection */
    var wpnBtns = document.querySelectorAll('[data-weapon]');
    for (var i = 0; i < wpnBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () { selectWeapon(btn.dataset.weapon); });
      })(wpnBtns[i]);
    }

    /* radar click to aim */
    radarCanvas.addEventListener('pointerdown', function (e) {
      if (screen !== 'play') return;
      var rect = radarCanvas.getBoundingClientRect();
      var x = (e.clientX - rect.left) / rect.width * 420 - 210;
      var y = (e.clientY - rect.top) / rect.height * 420 - 210;
      var rad = Math.sqrt(x * x + y * y);
      if (rad < 14) return;
      var deg = Math.atan2(x, -y) * 180 / Math.PI;
      if (deg < 0) deg += 360;
      setAim(Math.round(deg / 90) % 4);
    });

    /* header toggles */
    $('btn-streamer').addEventListener('click', toggleStreamer);
    $('title-streamer').addEventListener('click', toggleStreamer);
    $('btn-sound').addEventListener('click', toggleSound);
    $('btn-en').addEventListener('click', function () { applyLang('en'); S.play('ui_click', { vol: 0.3 }); });
    $('btn-kr').addEventListener('click', function () { applyLang('kr'); S.play('ui_click', { vol: 0.3 }); });
    $('vol').addEventListener('input', function (e) { setVolume(Number(e.target.value)); });

    /* keyboard */
    window.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      var isBtn = tag === 'BUTTON' || tag === 'A';
      if (isBtn && (e.code === 'Space' || e.code === 'Enter')) return; // let the button take it
      var k = e.key;

      if (screen === 'title') {
        if (k === 'Enter' || k === ' ') { e.preventDefault(); startShift(); }
        return;
      }
      if (screen === 'over' || screen === 'survived') {
        if (k === 'r' || k === 'R' || k === 'Enter' || k === ' ') { e.preventDefault(); startShift(); }
        else if (k === 't' || k === 'T' || k === 'Escape') { e.preventDefault(); showTitle(); }
        return;
      }
      /* play */
      switch (e.key) {
        case 'ArrowLeft': case 'a': case 'A': e.preventDefault(); setAim(G.aim - 1); break;
        case 'ArrowRight': case 'd': case 'D': e.preventDefault(); setAim(G.aim + 1); break;
        case '1': e.preventDefault(); setAim(0); break;
        case '2': e.preventDefault(); setAim(1); break;
        case '3': e.preventDefault(); setAim(2); break;
        case '4': e.preventDefault(); setAim(3); break;
        case ' ': e.preventDefault(); if (!e.repeat) doScan(); break;
        case 'f': case 'F': case 'Enter': e.preventDefault(); if (!e.repeat) doFire(); break;
        case 'q': case 'Q': selectWeapon('rail'); break;
        case 'w': case 'W': selectWeapon('emp'); break;
        case 'e': case 'E': selectWeapon('flare'); break;
        case 'm': case 'M': toggleSound(); break;
      }
    });

    /* after clicking a cockpit / top-bar button, drop focus so Space / Enter stay gameplay keys */
    document.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('button') : null;
      if (b && (b.closest('#cockpit') || b.closest('#topbar'))) b.blur();
    });

    /* reset frame clock when returning from a hidden tab */
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) lastFrame = 0;
    });
  }

  /* ------------------------------ INIT ---------------------------------- */
  function init() {
    camCanvas = $('cam');
    radarCanvas = $('radar');
    camCtx = camCanvas.getContext('2d');
    radarCtx = radarCanvas.getContext('2d');
    try {
      var b = localStorage.getItem(BEST_KEY);
      if (b) bestScore = parseInt(b, 10) || 0;
    } catch (e) {}

    buildWheel();
    bindEvents();
    G = makeIdleState();
    applyLang('en');
    setVolume(70);

    /* read-only hook for the automated playtest */
    window.__BLIND_MECH__ = {
      version: '0.2',
      get screen() { return screen; },
      get clock() { return clock; },
      get state() { return G; },
      get lang() { return lang; },
      get streamer() { return streamer; },
      get soundOn() { return soundOn; }
    };

    R.preload().then(function () {
      /* fonts should be ready for canvas labels too */
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () {});
      updateHudDom();
    });
    requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
