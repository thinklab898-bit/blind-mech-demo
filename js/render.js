/* =========================================================================
   BLIND MECH v0.2 — canvas rendering
   Drone cam (procedural thermal silhouettes) + Vol.3 tactical radar.
   Uses the loaded Vol.3 textures (radar disc, drone overlay, reticles)
   for the frame; the contacts / silhouettes / sweep are drawn live.
   ========================================================================= */
(function () {
  'use strict';

  var IMG = {};
  var noiseTiles = [];
  var scanPattern = null;

  var PATHS = {
    radar: 'assets/theme/instruments/radar_tactical_disc_clean.png',
    camOverlay: 'assets/theme/instruments/drone_feed_overlay.png',
    reticleAcquire: 'assets/theme/instruments/reticle_acquiring.png',
    reticleTrack: 'assets/theme/instruments/reticle_tracking.png',
    reticleLocked: 'assets/theme/instruments/reticle_locked.png',
    reticleReady: 'assets/theme/instruments/reticle_fire_ready.png',
    hullIntact: 'assets/theme/instruments/hull_intact.png',
    hullDamaged: 'assets/theme/instruments/hull_damaged.png',
    hullCritical: 'assets/theme/instruments/hull_critical.png',
    weaponWheel: 'assets/theme/instruments/weapon_wheel.png',
    weaponWheelLocked: 'assets/theme/instruments/weapon_wheel_locked.png'
  };

  function loadImg(src) {
    return new Promise(function (res) {
      var i = new Image();
      i.onload = function () { res(i); };
      i.onerror = function () { res(null); };
      i.src = src;
    });
  }

  function preload() {
    var keys = Object.keys(PATHS);
    return Promise.all(keys.map(function (k) { return loadImg(PATHS[k]); })).then(function (list) {
      keys.forEach(function (k, i) { IMG[k] = list[i]; });
      buildNoise();
      return true;
    });
  }

  /* deterministic PRNG for per-contact shapes */
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function buildNoise() {
    noiseTiles = [];
    for (var n = 0; n < 3; n++) {
      var c = document.createElement('canvas');
      c.width = 160; c.height = 160;
      var x = c.getContext('2d');
      var id = x.createImageData(160, 160);
      var rnd = mulberry32(1337 + n * 97);
      for (var i = 0; i < id.data.length; i += 4) {
        var v = rnd();
        var on = v > 0.72;
        id.data[i] = 255; id.data[i + 1] = 205 + (v * 50 | 0); id.data[i + 2] = 130;
        id.data[i + 3] = on ? (rnd() * 90 + 20) | 0 : 0;
      }
      x.putImageData(id, 0, 0);
      noiseTiles.push(c);
    }
    var sc = document.createElement('canvas');
    sc.width = 4; sc.height = 4;
    var sx = sc.getContext('2d');
    sx.fillStyle = 'rgba(0,0,0,0.55)'; sx.fillRect(0, 0, 4, 1);
    sx.fillStyle = 'rgba(0,0,0,0.00)'; sx.fillRect(0, 1, 4, 3);
    scanPattern = sc;
  }

  var SECTOR_DEG = [0, 90, 180, 270]; // N, E, S, W
  var SECTOR_KEY = ['N', 'E', 'S', 'W'];

  function sectorCenter(sec) { return SECTOR_DEG[sec]; }

  /* signed shortest difference a-b in degrees, -180..180 */
  function angDiff(a, b) {
    var d = (a - b) % 360;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    return d;
  }

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, k) { return a + (b - a) * k; }

  function drawText(ctx, text, x, y, size, color, align, weight) {
    ctx.save();
    ctx.font = (weight || 'bold') + ' ' + size + 'px "Glyph Terminal", "Glyph Dialogue", monospace';
    ctx.fillStyle = color;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  function drawTag(ctx, text, bx, by, ax, ay, color, bg) {
    ctx.save();
    ctx.font = 'bold 17px "Glyph Terminal", "Glyph Dialogue", monospace';
    var w = ctx.measureText(text).width + 20;
    var h = 28;
    if (ax != null) {
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx + (bx < ax ? w : 0), by + h / 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ax, ay, 4, 0, Math.PI * 2);
      ctx.fillStyle = color; ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = bg || 'rgba(8,10,6,0.84)';
    ctx.fillRect(bx, by, w, h);
    ctx.strokeStyle = color; ctx.lineWidth = 1.5;
    ctx.strokeRect(bx + 0.5, by + 0.5, w - 1, h - 1);
    ctx.fillStyle = color;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + 10, by + h / 2 + 1);
    ctx.restore();
  }

  /* =====================================================================
     SILHOUETTES  (drawn around x = center, yBase = feet line, h = height px)
     ===================================================================== */

  /* --- REAL: hulking armored machine/bio threat, hot core, visor slit --- */
  function realBody(ctx, x, yb, h, t, glow) {
    var u = h;
    var LW = 2.5 / u, LW3 = 3.2 / u, LW2 = 1.5 / u, LW6 = 6 / u;
    ctx.save();
    ctx.translate(x, yb);
    ctx.scale(u, u);

    /* thermal heat bloom behind */
    if (glow) {
      var g = ctx.createRadialGradient(0, -0.62, 0.04, 0, -0.55, 0.80);
      g.addColorStop(0, 'rgba(255,106,26,0.36)');
      g.addColorStop(0.55, 'rgba(255,106,26,0.11)');
      g.addColorStop(1, 'rgba(255,106,26,0)');
      ctx.fillStyle = g;
      ctx.fillRect(-1.05, -1.4, 2.1, 1.7);
    }

    var fill = '#180d06', rim = '#FFB224';
    ctx.lineJoin = 'round';

    function shape(pts, fillC, strokeC, lw) {
      ctx.beginPath();
      for (var i = 0; i < pts.length; i++) {
        if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]); else ctx.lineTo(pts[i][0], pts[i][1]);
      }
      ctx.closePath();
      if (fillC) { ctx.fillStyle = fillC; ctx.fill(); }
      if (strokeC) { ctx.strokeStyle = strokeC; ctx.lineWidth = lw || LW; ctx.stroke(); }
    }

    /* legs */
    shape([[-0.30, 0.00], [-0.08, 0.00], [-0.10, -0.20], [-0.20, -0.37], [-0.33, -0.37], [-0.35, -0.20]], fill, rim);
    shape([[0.30, 0.00], [0.08, 0.00], [0.10, -0.20], [0.20, -0.37], [0.33, -0.37], [0.35, -0.20]], fill, rim);
    /* feet */
    shape([[-0.38, 0.00], [-0.04, 0.00], [-0.06, -0.055], [-0.36, -0.055]], '#241207', rim);
    shape([[0.38, 0.00], [0.04, 0.00], [0.06, -0.055], [0.36, -0.055]], '#241207', rim);
    /* pelvis */
    shape([[-0.25, -0.36], [0.25, -0.36], [0.22, -0.47], [-0.22, -0.47]], fill, rim);
    /* torso trapezoid */
    shape([[-0.36, -0.84], [0.36, -0.84], [0.25, -0.46], [-0.25, -0.46]], fill, rim, LW3);
    /* chest plate hatch */
    ctx.strokeStyle = 'rgba(255,106,26,0.45)'; ctx.lineWidth = LW2;
    for (var k = -3; k <= 3; k++) {
      ctx.beginPath();
      ctx.moveTo(k * 0.065, -0.79);
      ctx.lineTo(k * 0.05, -0.62);
      ctx.stroke();
    }
    /* core */
    var pulse = 0.75 + 0.25 * Math.sin(t * 5.2);
    ctx.save();
    ctx.shadowColor = 'rgba(255,106,26,0.9)'; ctx.shadowBlur = 26 * pulse;
    ctx.fillStyle = '#FF6A1A';
    ctx.beginPath();
    var cx = 0, cy = -0.66, cr = 0.075 * (0.9 + 0.1 * pulse);
    for (var i = 0; i < 6; i++) {
      var a = Math.PI / 6 + i * Math.PI / 3;
      if (i === 0) ctx.moveTo(cx + Math.cos(a) * cr, cy + Math.sin(a) * cr);
      else ctx.lineTo(cx + Math.cos(a) * cr, cy + Math.sin(a) * cr);
    }
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#FFE3A6';
    ctx.beginPath(); ctx.arc(cx, cy, cr * 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    /* shoulder cannon pods */
    shape([[-0.64, -0.82], [-0.36, -0.86], [-0.34, -0.66], [-0.62, -0.62]], '#1d0f07', rim, LW3);
    shape([[0.64, -0.82], [0.36, -0.86], [0.34, -0.66], [0.62, -0.62]], '#1d0f07', rim, LW3);
    /* barrels */
    ctx.strokeStyle = rim; ctx.lineWidth = LW6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-0.60, -0.74); ctx.lineTo(-0.80, -0.66); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0.60, -0.74); ctx.lineTo(0.80, -0.66); ctx.stroke();
    ctx.lineCap = 'butt';
    /* arms / clamps */
    shape([[-0.56, -0.60], [-0.42, -0.60], [-0.40, -0.36], [-0.60, -0.36]], fill, rim);
    shape([[0.56, -0.60], [0.42, -0.60], [0.40, -0.36], [0.60, -0.36]], fill, rim);
    /* head */
    shape([[-0.12, -1.00], [0.12, -1.00], [0.14, -0.85], [-0.14, -0.85]], '#1d0f07', rim, LW3);
    /* visor slit (hot) */
    ctx.save();
    ctx.shadowColor = 'rgba(255,90,30,0.95)'; ctx.shadowBlur = 14;
    ctx.fillStyle = '#FF8A3C';
    ctx.fillRect(-0.085, -0.945, 0.17, 0.032);
    ctx.fillStyle = '#FFE9C4';
    ctx.fillRect(-0.05, -0.94, 0.10, 0.018);
    ctx.restore();

    /* heat shimmer above */
    ctx.strokeStyle = 'rgba(255,178,36,0.20)'; ctx.lineWidth = LW2;
    for (var s2 = -1; s2 <= 1; s2++) {
      ctx.beginPath();
      var bx = s2 * 0.30;
      for (var q = 0; q <= 8; q++) {
        var yy = -0.88 - q * 0.035;
        var xx = bx + Math.sin(t * 3 + q * 0.9 + s2) * 0.02;
        if (q === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  /* --- MIMIC: tall thin copy with two bright eyes + glitch slices --- */
  function mimicBody(ctx, x, yb, h) {
    var u = h;
    var LW = 3.2 / u, LW2 = 2.6 / u, LW15 = 1.8 / u, LW1 = 1.2 / u;
    ctx.save();
    ctx.translate(x, yb);
    ctx.scale(u, u);
    ctx.lineJoin = 'round';
    var fill = '#0a1014', rim = '#C9EEF5';

    /* legs */
    ctx.lineWidth = LW; ctx.strokeStyle = rim; ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(-0.075, -0.50); ctx.lineTo(-0.10, 0.0); ctx.lineTo(-0.03, 0.0); ctx.lineTo(0.0, -0.46);
    ctx.lineTo(0.03, 0.0); ctx.lineTo(0.10, 0.0); ctx.lineTo(0.075, -0.50);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    /* torso */
    ctx.beginPath();
    ctx.moveTo(-0.155, -0.78); ctx.lineTo(0.155, -0.78);
    ctx.quadraticCurveTo(0.11, -0.62, 0.085, -0.49);
    ctx.lineTo(-0.085, -0.49);
    ctx.quadraticCurveTo(-0.11, -0.62, -0.155, -0.78);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    /* long arms */
    ctx.lineWidth = LW2;
    ctx.beginPath();
    ctx.moveTo(-0.15, -0.77); ctx.quadraticCurveTo(-0.24, -0.62, -0.185, -0.30);
    ctx.lineTo(-0.15, -0.28);
    ctx.moveTo(0.15, -0.77); ctx.quadraticCurveTo(0.24, -0.62, 0.185, -0.30);
    ctx.lineTo(0.15, -0.28);
    ctx.stroke();
    /* fingers: three thin lines each */
    ctx.lineWidth = LW15;
    for (var f = -1; f <= 1; f++) {
      ctx.beginPath(); ctx.moveTo(-0.165 + f * 0.012, -0.29); ctx.lineTo(-0.17 + f * 0.03, -0.22); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0.165 + f * 0.012, -0.29); ctx.lineTo(0.17 - f * 0.03, -0.22); ctx.stroke();
    }
    /* neck */
    ctx.beginPath(); ctx.rect(-0.028, -0.825, 0.056, 0.05); ctx.fillStyle = fill; ctx.fill(); ctx.stroke();
    /* head */
    ctx.beginPath();
    ctx.ellipse(0, -0.900, 0.078, 0.094, -0.10, 0, Math.PI * 2);
    ctx.fillStyle = fill; ctx.fill(); ctx.stroke();

    /* eyes — two bright slits, the tell of a MIMIC */
    ctx.save();
    ctx.shadowColor = 'rgba(190,240,255,0.95)'; ctx.shadowBlur = 26;
    ctx.fillStyle = '#F2FBFF';
    ctx.beginPath(); ctx.ellipse(-0.033, -0.900, 0.027, 0.017, -0.18, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0.036, -0.904, 0.027, 0.017, -0.18, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#4FC4FF';
    ctx.beginPath(); ctx.arc(-0.033, -0.900, 0.008, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(0.036, -0.904, 0.008, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    /* thin crack / seam */
    ctx.strokeStyle = 'rgba(201,238,245,0.5)'; ctx.lineWidth = LW1;
    ctx.beginPath(); ctx.moveTo(0.004, -0.875); ctx.lineTo(0.012, -0.845); ctx.stroke();
    ctx.restore();
  }

  function drawMimic(ctx, x, yb, h, t, seed) {
    var u = h, y0 = yb - u;
    /* chromatic ghost copies */
    ctx.save(); ctx.globalAlpha = 0.30;
    ctx.translate(-0.012 * u, 0); mimicBody(ctx, x, yb, h); ctx.restore();
    ctx.save(); ctx.globalAlpha = 0.22;
    ctx.translate(0.014 * u, 0); mimicBody(ctx, x, yb, h); ctx.restore();
    /* main body */
    mimicBody(ctx, x, yb, h);
    /* glitch slices (torn horizontal bands) */
    var rnd = mulberry32(seed + Math.floor(t * 9) * 131);
    var slices = 7;
    for (var i = 0; i < slices; i++) {
      var syFrac = 0.08 + rnd() * 0.8;
      var sy = y0 + syFrac * u;
      var sh = 0.018 * u + rnd() * 0.03 * u;
      var dx = (rnd() * 2 - 1) * 0.09 * u;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x - 0.55 * u, sy, 1.1 * u, sh);
      ctx.clip();
      /* darken band, then redraw displaced */
      ctx.fillStyle = 'rgba(5,8,10,0.72)';
      ctx.fillRect(x - 0.55 * u, sy, 1.1 * u, sh);
      ctx.translate(dx, 0);
      mimicBody(ctx, x, yb, h);
      ctx.restore();
    }
    /* interference lines around the figure */
    ctx.save();
    ctx.strokeStyle = 'rgba(160,220,235,0.22)';
    ctx.lineWidth = 1.5;
    var r2 = mulberry32(seed * 3 + 7);
    for (var k = 0; k < 12; k++) {
      var ly = y0 + r2() * u;
      var lw = (0.12 + r2() * 0.3) * u;
      var lx = x + (r2() * 2 - 1) * 0.28 * u;
      ctx.beginPath(); ctx.moveTo(lx - lw, ly); ctx.lineTo(lx + lw, ly); ctx.stroke();
    }
    ctx.restore();
  }

  /* --- ECHO / DECOY: hollow broken transmission, 3 echo copies, no eyes --- */
  var DECOY_PROFILE = [
    [0.00, 0.050], [0.07, 0.068], [0.12, 0.030], [0.17, 0.205], [0.30, 0.195],
    [0.42, 0.125], [0.50, 0.100], [0.57, 0.135], [0.66, 0.120], [0.86, 0.085], [1.00, 0.075]
  ];
  function decoyHalf(f) {
    var a = DECOY_PROFILE;
    for (var i = 1; i < a.length; i++) {
      if (f <= a[i][0]) {
        var k = (f - a[i - 1][0]) / (a[i][0] - a[i - 1][0]);
        return a[i - 1][1] + (a[i][1] - a[i - 1][1]) * k;
      }
    }
    return a[a.length - 1][1];
  }
  function decoyBody(ctx, x, yb, h, t, seed, ghostAlpha) {
    var u = h, y0 = yb - u;
    ctx.save();
    var rnd = mulberry32(seed * 13 + 5);
    var bars = 24;
    for (var pass = 0; pass < 3; pass++) {
      var ox = (pass === 0 ? 0 : (pass === 1 ? -0.14 : 0.14) * u);
      var baseA = pass === 0 ? 0.55 : 0.17 * (ghostAlpha == null ? 1 : ghostAlpha);
      for (var i = 0; i < bars; i++) {
        var f = i / (bars - 1);
        var half = u * decoyHalf(f) * (0.82 + rnd() * 0.3);
        var yy = y0 + f * u * 0.985;
        var gap = rnd();
        if (gap < 0.24) continue;
        var jitter = (rnd() * 2 - 1) * 0.035 * u * (pass === 0 ? 1 : 0.4);
        var a = baseA * (0.35 + 0.65 * rnd());
        ctx.fillStyle = 'rgba(214,196,150,' + a.toFixed(3) + ')';
        var bh = 0.023 * u;
        ctx.fillRect(x + ox + jitter - half, yy, half * 2, bh);
        if (rnd() > 0.55) {
          ctx.fillStyle = 'rgba(255,227,166,' + (a * 0.9).toFixed(3) + ')';
          ctx.fillRect(x + ox + jitter - half, yy, half * 2, 1.5);
        }
      }
    }
    /* stray noise fragments */
    for (var s2 = 0; s2 < 26; s2++) {
      var fx = x + (rnd() * 2 - 1) * 0.34 * u;
      var fy = y0 + rnd() * u;
      var fw = (0.02 + rnd() * 0.08) * u;
      ctx.fillStyle = 'rgba(214,196,150,' + (0.10 + rnd() * 0.28).toFixed(3) + ')';
      ctx.fillRect(fx, fy, fw, 2 + rnd() * 3);
    }
    /* expanding echo rings */
    for (var e = 0; e < 3; e++) {
      var ph = ((t * 0.55 + e / 3) % 1);
      var rr = u * (0.14 + ph * 0.42);
      ctx.strokeStyle = 'rgba(214,196,150,' + ((1 - ph) * 0.35).toFixed(3) + ')';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(x, yb - u * 0.5, rr, rr * 0.92, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    /* center seek line */
    ctx.strokeStyle = 'rgba(255,227,166,0.35)'; ctx.lineWidth = 1;
    ctx.setLineDash([6, 7]);
    ctx.beginPath(); ctx.moveTo(x, y0 - 0.04 * u); ctx.lineTo(x, yb + 0.02 * u); ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  function drawDecoy(ctx, x, yb, h, t, seed) {
    decoyBody(ctx, x, yb, h, t, seed, 1);
  }

  /* =====================================================================
     DRONE CAM (960 x 600)
     ===================================================================== */
  function drawBackdrop(ctx, W, H, view, t) {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#04060a');
    g.addColorStop(0.52, '#070a07');
    g.addColorStop(0.66, '#0c0f08');
    g.addColorStop(1, '#131408');
    ctx.fillStyle = g;
    ctx.fillRect(-30, -30, W + 60, H + 60);

    var horizon = H * 0.60;
    var sec = view.aim;

    /* distant ridge line — deterministic per sector */
    var rndr = mulberry32(1000 + sec * 77);
    ctx.beginPath();
    ctx.moveTo(-30, horizon + 40);
    var px = -30;
    while (px < W + 30) {
      var step = 50 + rndr() * 90;
      var peak = horizon - (sec === 0 ? 26 : sec === 1 ? 54 : sec === 2 ? 38 : 18) * (0.4 + rndr() * 0.9);
      ctx.lineTo(px + step * 0.5, peak);
      px += step;
      ctx.lineTo(px, horizon + rndr() * 10);
    }
    ctx.lineTo(W + 30, horizon + 40);
    ctx.closePath();
    ctx.fillStyle = 'rgba(4,6,4,0.85)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,178,36,0.10)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    /* horizon glow */
    var hg = ctx.createLinearGradient(0, horizon - 20, 0, horizon + 70);
    hg.addColorStop(0, 'rgba(255,178,36,0)');
    hg.addColorStop(0.5, 'rgba(255,178,36,0.07)');
    hg.addColorStop(1, 'rgba(255,178,36,0)');
    ctx.fillStyle = hg;
    ctx.fillRect(0, horizon - 20, W, 90);

    /* perspective floor grid */
    ctx.strokeStyle = 'rgba(255,178,36,0.07)';
    ctx.lineWidth = 1;
    var vpx = W / 2, vpy = horizon;
    for (var i = -8; i <= 8; i++) {
      ctx.beginPath();
      ctx.moveTo(vpx + i * 26, vpy);
      ctx.lineTo(vpx + i * 210, H + 20);
      ctx.stroke();
    }
    for (var k = 1; k <= 6; k++) {
      var fy = vpy + (H - vpy) * Math.pow(k / 6, 1.7);
      ctx.beginPath(); ctx.moveTo(0, fy); ctx.lineTo(W, fy); ctx.stroke();
    }

    /* drifting dust / embers */
    ctx.save();
    var tsec = t * 0.35;
    for (var d = 0; d < 26; d++) {
      var rr = mulberry32(d * 911 + 3);
      var bx = rr() * W, by = rr() * H;
      var sp = 12 + rr() * 26;
      var dy = (by - tsec * sp) % H; if (dy < 0) dy += H;
      var dx = (bx + Math.sin(t * 0.6 + d) * 14 + W) % W;
      var a = 0.06 + rr() * 0.20;
      ctx.fillStyle = 'rgba(255,196,110,' + a.toFixed(3) + ')';
      ctx.fillRect(dx, dy, 2 + rr() * 2, 2 + rr() * 2);
    }
    ctx.restore();
  }

  function targetPos(W, H, view, angleDeg, r) {
    var center = sectorCenter(view.aim);
    var off = clamp(angDiff(angleDeg, center), -45, 45);
    var x = W / 2 + (off / 45) * W * 0.27;
    var h = lerp(150, 360, 1 - r) * (W / 960);
    var yb = H * 0.855;
    return { x: x, h: h, yb: yb, y0: yb - h };
  }

  /* live, unfiltered target: generic static-cloaked smear (no class leak) */
  function drawLiveSmear(ctx, W, H, contact, view, t) {
    var p = targetPos(W, H, view, contact.angleDeg, contact.r);
    var u = p.h, x = p.x + Math.sin(t * 2.2 + contact.id) * 5, yb = p.yb;
    var seed = contact.id * 131 + Math.floor(t * 12);
    var rnd = mulberry32(seed);

    /* faint cold halo */
    var g = ctx.createRadialGradient(x, yb - u * 0.5, 10, x, yb - u * 0.5, u * 0.62);
    g.addColorStop(0, 'rgba(190,170,120,0.12)');
    g.addColorStop(1, 'rgba(190,170,120,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - u, yb - u * 1.2, u * 2, u * 1.4);

    /* silhouette-shaped static smear */
    var bars = 34;
    for (var i = 0; i < bars; i++) {
      var f = i / (bars - 1);
      var half = u * (0.10 + 0.22 * Math.sin(Math.PI * clamp((f - 0.02) / 0.96, 0, 1)) * (0.6 + 0.4 * Math.sin(f * 9 + contact.id)));
      var yy = yb - u + f * u;
      var jx = (rnd() * 2 - 1) * u * 0.05;
      var w = half * (0.6 + rnd() * 0.8);
      var a = 0.10 + rnd() * 0.26;
      ctx.fillStyle = 'rgba(206,192,150,' + a.toFixed(3) + ')';
      ctx.fillRect(x + jx - w, yy, w * 2, 3 + rnd() * 5);
    }
    /* mosaic blocks */
    for (var b = 0; b < 46; b++) {
      var bx = x + (rnd() * 2 - 1) * u * 0.42;
      var by = yb - u + rnd() * u;
      var bs = 6 + rnd() * 18;
      ctx.fillStyle = 'rgba(180,170,130,' + (0.04 + rnd() * 0.14).toFixed(3) + ')';
      ctx.fillRect(bx - bs / 2, by, bs, bs * 0.6);
    }
    /* horizontal roll bar */
    var roll = ((t * 90) % (H * 0.6)) + H * 0.2;
    ctx.fillStyle = 'rgba(255,227,166,0.06)';
    ctx.fillRect(0, roll, W, 18);

    /* targeting brackets + label */
    var bw = u * 0.42, bh = u * 0.58, cx = x, cy = yb - u * 0.5;
    ctx.strokeStyle = 'rgba(255,178,36,0.85)';
    ctx.lineWidth = 3;
    var cl = 26;
    var corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    for (var c = 0; c < 4; c++) {
      var sx = cx + corners[c][0] * bw, sy = cy + corners[c][1] * bh;
      ctx.beginPath();
      ctx.moveTo(sx - corners[c][0] * cl, sy);
      ctx.lineTo(sx, sy);
      ctx.lineTo(sx, sy - corners[c][1] * cl);
      ctx.stroke();
    }
    var label = 'CONTACT #' + String(contact.id).padStart(2, '0') + '  ' + (contact.r * 1.2).toFixed(2) + ' KM';
    drawTag(ctx, label, cx - bw, cy - bh - 40, null, null, '#FFB224');
    drawTag(ctx, 'UNFILTERED', cx - bw, cy + bh + 10, null, null, 'rgba(255,227,166,0.85)', 'rgba(8,10,6,0.7)');
  }

  /* snapshot: crisp silhouette with readouts */
  function drawSnapshot(ctx, W, H, view, snap, t) {
    var p = targetPos(W, H, view, snap.angleDeg, snap.r);
    var kMul = snap.kind === 'mimic' ? 1.18 : snap.kind === 'decoy' ? 1.06 : 1.10;
    var u = p.h * kMul;
    var x = clamp(p.x, u * 0.5 + 20, W - u * 0.5 - 20);
    var yb = p.yb;
    var age = t - snap.startedAt;

    /* snapshot frame: brighter, cold-dim field */
    ctx.save();
    ctx.fillStyle = 'rgba(6,10,10,0.45)';
    ctx.fillRect(0, 0, W, H);

    /* scan band moving down across the figure */
    var bandY = yb - u - 30 + ((age * 1.6) % 1.3) * (u + 60);

    /* silhouette */
    ctx.save();
    if (snap.kind === 'real') {
      realBody(ctx, x, yb, u, t, true);
    } else if (snap.kind === 'mimic') {
      drawMimic(ctx, x, yb, u, t, snap.contactId || 3);
    } else {
      drawDecoy(ctx, x, yb, u, t, snap.contactId || 3);
    }
    ctx.restore();

    /* scan band overlay over figure */
    var sg = ctx.createLinearGradient(0, bandY - 26, 0, bandY + 26);
    sg.addColorStop(0, 'rgba(255,227,166,0)');
    sg.addColorStop(0.5, 'rgba(255,227,166,0.20)');
    sg.addColorStop(1, 'rgba(255,227,166,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(x - u * 0.9, bandY - 26, u * 1.8, 52);
    ctx.strokeStyle = 'rgba(255,227,166,0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x - u * 0.9, bandY); ctx.lineTo(x + u * 0.9, bandY); ctx.stroke();

    /* measurement bracket (height) */
    var mx = x - u * 0.58;
    ctx.strokeStyle = 'rgba(255,178,36,0.6)'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(mx, yb - u); ctx.lineTo(mx - 10, yb - u);
    ctx.moveTo(mx, yb); ctx.lineTo(mx - 10, yb);
    ctx.moveTo(mx - 5, yb - u); ctx.lineTo(mx - 5, yb);
    ctx.stroke();

    /* callout tags (placed on whichever side has room) */
    var calls, col;
    if (snap.kind === 'real') {
      col = '#FF8A3C';
      calls = [
        ['T ' + snap.thermal.toFixed(1) + '°C', 0.28, -0.74],
        ['M ' + snap.mass + ' KG', 0.34, -0.56],
        ['EYES 0 · SOLID', 0.24, -0.42]
      ];
    } else if (snap.kind === 'mimic') {
      col = '#BFE9F2';
      calls = [
        ['T ' + snap.thermal.toFixed(1) + '°C', 0.13, -0.92],
        ['M ' + snap.mass + ' KG', 0.15, -0.60],
        ['EYES 2 · ORGANIC', 0.10, -0.80]
      ];
    } else {
      col = '#D6C496';
      calls = [
        ['T ' + snap.thermal.toFixed(1) + '°C', 0.23, -0.68],
        ['M 0 KG', 0.26, -0.54],
        ['NO MASS · GHOST', 0.20, -0.44]
      ];
    }
    ctx.save();
    ctx.font = 'bold 17px "Glyph Terminal", "Glyph Dialogue", monospace';
    var maxW = 0;
    for (var ci = 0; ci < calls.length; ci++) maxW = Math.max(maxW, ctx.measureText(calls[ci][0]).width + 20);
    ctx.restore();
    var rightSide = (x + u * 0.40 + 18 + maxW) <= W - 12;
    var bx = rightSide ? (W - 12 - maxW) : 12;
    var topY = yb - u * 0.96;
    for (var k = 0; k < calls.length; k++) {
      var c = calls[k];
      var by = topY + k * 34;
      var ax = x + (rightSide ? c[1] : -c[1]) * u;
      var ay = yb + c[2] * u;
      drawTag(ctx, c[0], bx, by, ax, ay, col, 'rgba(8,10,6,0.88)');
    }

    /* crop corners around the still */
    ctx.strokeStyle = 'rgba(255,227,166,0.85)';
    ctx.lineWidth = 3;
    var fx0 = Math.max(16, x - u * 0.70), fx1 = Math.min(W - 16, x + u * 0.70);
    var fy0 = Math.max(30, yb - u * 1.06), fy1 = Math.min(H - 10, yb + 24);
    var L = 24;
    var cs = [[fx0, fy0, 1, 1], [fx1, fy0, -1, 1], [fx0, fy1, 1, -1], [fx1, fy1, -1, -1]];
    for (var q = 0; q < 4; q++) {
      ctx.beginPath();
      ctx.moveTo(cs[q][0] + cs[q][2] * L, cs[q][1]);
      ctx.lineTo(cs[q][0], cs[q][1]);
      ctx.lineTo(cs[q][0], cs[q][1] + cs[q][3] * L);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawEmptyFeed(ctx, W, H, view, t) {
    /* slow scan line */
    var y = (t * 60) % H;
    ctx.fillStyle = 'rgba(255,227,166,0.05)';
    ctx.fillRect(0, y, W, 14);
    drawText(ctx, 'NO CONTACT ON THIS BEARING', W / 2, H * 0.34, 26, 'rgba(255,178,36,0.62)', 'center');
    drawText(ctx, 'SECTOR ' + SECTOR_KEY[view.aim] + ' // ' + (view.aim * 90) + '°', W / 2, H * 0.34 + 32, 18, 'rgba(255,227,166,0.42)', 'center');
  }

  function drawCam(ctx, view, t) {
    /* view: {aim, contacts, snap, streamer, shake, red, fx:[{type,angleDeg,r,at}] } */
    var W = ctx.canvas.width, H = ctx.canvas.height;
    ctx.save();
    /* camera shake */
    if (view.shake > 0.001) {
      var k = view.shake * (view.streamer ? 0.35 : 1);
      ctx.translate((Math.random() * 2 - 1) * 14 * k, (Math.random() * 2 - 1) * 10 * k);
    }

    drawBackdrop(ctx, W, H, view, t);

    var snap = view.snap && view.snap.active ? view.snap : null;

    if (snap) {
      if (snap.contactId != null && snap.kind) {
        drawSnapshot(ctx, W, H, view, snap, t);
      } else {
        drawEmptyFeed(ctx, W, H, view, t);
        drawTag(ctx, 'SCAN — NO CONTACT', W / 2 - 130, H * 0.58, null, null, '#FFB224');
      }
    } else {
      var inCone = view.contacts.filter(function (c) { return c.sector === view.aim; })
        .sort(function (a, b) { return a.r - b.r; });
      if (inCone.length) {
        /* farther contacts first (smaller), nearest on top */
        for (var i = inCone.length - 1; i >= 0; i--) {
          if (i > 0) {
            var c2 = inCone[i];
            var p2 = targetPos(W, H, view, c2.angleDeg, c2.r);
            var u2 = p2.h * 0.72;
            var rnd = mulberry32(c2.id * 77 + Math.floor(t * 9));
            for (var b = 0; b < 16; b++) {
              var f = b / 15;
              var half = u2 * (0.09 + 0.16 * Math.sin(Math.PI * f));
              ctx.fillStyle = 'rgba(200,188,150,' + (0.08 + rnd() * 0.14).toFixed(3) + ')';
              ctx.fillRect(p2.x + (rnd() * 2 - 1) * 14 - half, p2.yb - u2 + f * u2, half * 2, 3 + rnd() * 4);
            }
          } else {
            drawLiveSmear(ctx, W, H, inCone[0], view, t);
          }
        }
      } else {
        drawEmptyFeed(ctx, W, H, view, t);
      }
    }

    /* destruction blast FX (screen-space ring at last target pos) */
    for (var k2 = 0; k2 < view.fx.length; k2++) {
      var fx = view.fx[k2];
      var age = t - fx.at;
      if (age < 0 || age > 0.7) continue;
      if (Math.abs(angDiff(fx.angleDeg, sectorCenter(view.aim))) > 48) continue;
      var k3 = age / 0.7;
      var pp = targetPos(W, H, view, fx.angleDeg, fx.r);
      var cx = pp.x, cy = pp.yb - pp.h * 0.5;
      ctx.save();
      ctx.globalAlpha = 1 - k3;
      var col = fx.kind === 'mimic' ? '160,230,255' : fx.kind === 'decoy' ? '230,210,160' : '255,150,60';
      ctx.strokeStyle = 'rgba(' + col + ',0.9)';
      ctx.lineWidth = 5 * (1 - k3) + 1;
      ctx.beginPath(); ctx.arc(cx, cy, 30 + k3 * 240, 0, Math.PI * 2); ctx.stroke();
      /* shards */
      var rndf = mulberry32(fx.at * 1000 ^ 17);
      ctx.strokeStyle = 'rgba(' + col + ',0.75)';
      ctx.lineWidth = 2.5;
      for (var s = 0; s < 20; s++) {
        var a = rndf() * Math.PI * 2;
        var r0 = 20 + k3 * (90 + rndf() * 190);
        var r1 = r0 + 14 + rndf() * 26;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        ctx.stroke();
      }
      ctx.restore();
    }

    /* static noise (tile pattern, jittered) */
    if (noiseTiles.length) {
      var tile = noiseTiles[Math.floor(t * 15) % noiseTiles.length];
      ctx.save();
      ctx.globalAlpha = 0.55;
      var ox = (Math.random() * 160) | 0, oy = (Math.random() * 160) | 0;
      for (var nx = -ox; nx < W; nx += 160) {
        for (var ny = -oy; ny < H; ny += 160) {
          ctx.drawImage(tile, nx, ny);
        }
      }
      ctx.restore();
    }
    /* scanlines */
    if (scanPattern) {
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = ctx.createPattern(scanPattern, 'repeat');
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    /* red damage vignette */
    if (view.red > 0.001) {
      var vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.85);
      var ra = Math.min(view.red, 1) * (view.streamer ? 0.45 : 0.9);
      vg.addColorStop(0, 'rgba(255,40,20,0)');
      vg.addColorStop(1, 'rgba(255,40,20,' + ra.toFixed(3) + ')');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);
    }
    /* speed straighten */
    if (view.snap && view.snap.active) {
      /* snapshot label */
      drawText(ctx, 'SNAPSHOT ' + Math.max(0, view.snap.until - t).toFixed(1) + 's', W - 26, 34, 20, '#FFE3A6', 'right');
    }
    ctx.restore();
  }

  /* =====================================================================
     TACTICAL RADAR (420 x 420)
     ===================================================================== */
  function radarPos(cx, cy, angleDeg, r) {
    var a = (angleDeg - 90) * Math.PI / 180; // bearing 0 = up, clockwise
    var rad = 24 + clamp(r, 0, 1) * 150;
    return { x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad, rad: rad };
  }

  function drawRadar(ctx, view, t) {
    /* view: {aim, contacts, snap, overheat, exposed, fx:[{at,angleDeg,r,kind}], sweepDeg} */
    var W = ctx.canvas.width, H = ctx.canvas.height;
    var cx = W / 2, cy = H / 2;
    ctx.clearRect(0, 0, W, H);

    if (IMG.radar) ctx.drawImage(IMG.radar, 0, 0, W, H);

    /* sweep */
    var sweep = view.sweepDeg % 360;
    var sweepRad = (sweep - 90) * Math.PI / 180;
    var R = 176;
    for (var k = 0; k < 14; k++) {
      var a0 = sweepRad - (k + 1) * 0.035, a1 = sweepRad - k * 0.035;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, R, a0, a1);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,178,36,' + (0.20 * Math.pow(1 - k / 14, 1.6)).toFixed(3) + ')';
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255,227,166,0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(sweepRad) * R, cy + Math.sin(sweepRad) * R);
    ctx.stroke();

    /* aim cone highlight (90° wedge) */
    var aimRad = (sectorCenter(view.aim) - 90) * Math.PI / 180;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, R, aimRad - Math.PI / 4, aimRad + Math.PI / 4);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,178,36,0.10)';
    ctx.fill();
    /* outer arc highlight for active sector */
    ctx.beginPath();
    ctx.arc(cx, cy, R + 4, aimRad - Math.PI / 4 + 0.02, aimRad + Math.PI / 4 - 0.02);
    ctx.strokeStyle = 'rgba(255,227,166,0.95)';
    ctx.lineWidth = 5;
    ctx.stroke();

    /* aim pointer from center */
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(aimRad);
    ctx.fillStyle = '#FFE3A6';
    ctx.beginPath();
    ctx.moveTo(34, 0); ctx.lineTo(16, -9); ctx.lineTo(16, 9); ctx.closePath();
    ctx.fill();
    ctx.restore();

    /* sector letters */
    for (var s = 0; s < 4; s++) {
      var ar = (sectorCenter(s) - 90) * Math.PI / 180;
      var lx = cx + Math.cos(ar) * (R - 26), ly = cy + Math.sin(ar) * (R - 26);
      drawText(ctx, SECTOR_KEY[s], lx, ly, 24, s === view.aim ? '#FFE3A6' : 'rgba(255,178,36,0.55)', 'center');
    }

    /* exposed / overheat pulse rings */
    if (view.exposed || view.overheat) {
      var ph = (t * 2.5) % 1;
      ctx.strokeStyle = 'rgba(255,70,40,' + (0.55 * (1 - ph)).toFixed(3) + ')';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, 40 + ph * 140, 0, Math.PI * 2); ctx.stroke();
    }

    /* contact blips */
    var sorted = view.contacts.slice().sort(function (a, b) { return b.r - a.r; });
    for (var i = 0; i < sorted.length; i++) {
      var c = sorted[i];
      var p = radarPos(cx, cy, c.angleDeg, c.r);
      var close = c.r < 0.30;
      var pulse = close ? (0.65 + 0.35 * Math.sin(t * 9)) : 1;
      var baseCol = close ? [255, 84, 48] : [255, 178, 36];

      /* glow */
      var gr = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, 20);
      gr.addColorStop(0, 'rgba(' + baseCol.join(',') + ',' + (0.65 * pulse).toFixed(3) + ')');
      gr.addColorStop(1, 'rgba(' + baseCol.join(',') + ',0)');
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.arc(p.x, p.y, 20, 0, Math.PI * 2); ctx.fill();

      /* core dot */
      ctx.fillStyle = 'rgb(' + baseCol.join(',') + ')';
      ctx.beginPath(); ctx.arc(p.x, p.y, close ? 7.5 : 6.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#FFF0CC';
      ctx.beginPath(); ctx.arc(p.x, p.y, 2.4, 0, Math.PI * 2); ctx.fill();

      /* scanned marker */
      if (c.scanned) {
        ctx.strokeStyle = 'rgba(255,227,166,0.9)';
        ctx.lineWidth = 1.5;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.PI / 4);
        ctx.strokeRect(-11, -11, 22, 22);
        ctx.restore();
      }
      /* id */
      drawText(ctx, String(c.id), p.x + 12, p.y - 10, 15, 'rgba(255,227,166,0.9)', 'left');

      /* blasted ghost progress (hazard ring toward center) */
      if (close) {
        ctx.strokeStyle = 'rgba(255,70,40,0.55)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(p.x, p.y, 13 + ((t * 22) % 9), 0, Math.PI * 2); ctx.stroke();
      }
    }

    /* snapshot target brackets */
    if (view.snap && view.snap.active && view.snap.contactId != null) {
      var tc = null;
      for (var j = 0; j < view.contacts.length; j++) if (view.contacts[j].id === view.snap.contactId) tc = view.contacts[j];
      if (tc) {
        var tp = radarPos(cx, cy, tc.angleDeg, tc.r);
        ctx.strokeStyle = '#FFE3A6';
        ctx.lineWidth = 2.5;
        var bs = 18, cl = 8;
        var cs = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
        for (var q = 0; q < 4; q++) {
          var qx = tp.x + cs[q][0] * bs, qy = tp.y + cs[q][1] * bs;
          ctx.beginPath();
          ctx.moveTo(qx - cs[q][0] * cl, qy); ctx.lineTo(qx, qy); ctx.lineTo(qx, qy - cs[q][1] * cl);
          ctx.stroke();
        }
      }
    }

    /* blast rings on radar */
    for (var f = 0; f < view.fx.length; f++) {
      var fx = view.fx[f];
      var age = t - fx.at;
      if (age < 0 || age > 0.7) continue;
      var kk = age / 0.7;
      var fp = radarPos(cx, cy, fx.angleDeg, fx.r);
      ctx.strokeStyle = fx.kind === 'mimic' ? 'rgba(160,230,255,' + (1 - kk).toFixed(3) + ')'
        : fx.kind === 'decoy' ? 'rgba(230,210,160,' + (1 - kk).toFixed(3) + ')'
          : 'rgba(255,150,60,' + (1 - kk).toFixed(3) + ')';
      ctx.lineWidth = 3 * (1 - kk) + 0.5;
      ctx.beginPath(); ctx.arc(fp.x, fp.y, 8 + kk * 46, 0, Math.PI * 2); ctx.stroke();
    }

    /* center mech marker */
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = '#FFE3A6';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (var hx = 0; hx < 6; hx++) {
      var ha = Math.PI / 6 + hx * Math.PI / 3;
      var hxx = Math.cos(ha) * 11, hyy = Math.sin(ha) * 11;
      if (hx === 0) ctx.moveTo(hxx, hyy); else ctx.lineTo(hxx, hyy);
    }
    ctx.closePath(); ctx.stroke();
    ctx.restore();

    /* bottom caption (replaces the baked one) */
    drawText(ctx, 'CONTACTS ' + String(view.contacts.length).padStart(2, '0') + ' // SCAN ' + String(view.snapCount || 0).padStart(2, '0'), cx, 396, 17, 'rgba(255,227,166,0.9)', 'center');
  }

  window.MechRender = {
    preload: preload,
    img: IMG,
    paths: PATHS,
    drawCam: drawCam,
    drawRadar: drawRadar,
    angDiff: angDiff,
    sectorCenter: sectorCenter,
    radarPos: radarPos,
    clamp: clamp,
    lerp: lerp
  };
})();
