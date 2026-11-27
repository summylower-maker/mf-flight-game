// Canyon Flight — scenery.
//
// One job: the world behind the airplane. Five landscapes (dawn, dusk, starry
// night, snowy peaks, island), each a palette of sky, sun or moon, clouds,
// hills and ground. Switching landscapes blends the whole palette over about
// a second and a half so the sky never jumps. The module also owns the drifting
// clouds, the rolling hills, the stars that fade in at night, and the gull
// silhouettes that only fly over the island. It draws everything except the
// pillars, the plane and the pickups — those belong to the game module.

(function () {
  'use strict';

  // Five landscapes. Each entry lists its sky as top/middle/bottom, its sun
  // (or moon) colour and height, and the colours of its clouds, hills, ground
  // and rock. Values are hand-picked per landscape.
  var LANDSCAPES = [
    {
      name: 'Dawn Canyon',
      sky: ['#79bfe6', '#b9e2f3', '#e9f4e1'],
      sun: '#ffd964', sunY: 84, moon: 0,
      cloud: 'rgba(255,255,255,.92)', hill: '#9ab886', ground: '#c68a52',
      groundEdge: '#a56c39', groundMark: 'rgba(118,70,30,.35)',
      rock: ['#8a6a4e', '#a37f57', '#7d5f43'], rockLine: 'rgba(70,48,28,.35)',
      moss: '#6f9e52', lip: '#f4b942'
    },
    {
      name: 'Dusk Canyon',
      sky: ['#df6e38', '#f0a258', '#fbe0ac'],
      sun: '#ffdf8a', sunY: 268, moon: 0,
      cloud: 'rgba(255,236,214,.92)', hill: '#877752', ground: '#b06e3d',
      groundEdge: '#8c5226', groundMark: 'rgba(92,50,19,.35)',
      rock: ['#7c5741', '#96684c', '#6e4c36'], rockLine: 'rgba(56,32,18,.35)',
      moss: '#7d8f3f', lip: '#ffd166'
    },
    {
      name: 'Starry Night Canyon',
      sky: ['#14273e', '#264a62', '#3c697c'],
      sun: '#f4f1de', sunY: 84, moon: 1,
      cloud: 'rgba(190,205,220,.55)', hill: '#2d4943', ground: '#493e34',
      groundEdge: '#372f29', groundMark: 'rgba(16,20,24,.4)',
      rock: ['#4c5560', '#5d6873', '#414a54'], rockLine: 'rgba(10,14,18,.45)',
      moss: '#3f7d5a', lip: '#ffe08a'
    },
    {
      name: 'Snowy Peaks Canyon',
      sky: ['#8cc7e6', '#cde9f6', '#ffffff'],
      sun: '#fff3b0', sunY: 84, moon: 0,
      cloud: 'rgba(255,255,255,.95)', hill: '#b7cdda', ground: '#edf3f7',
      groundEdge: '#c1d3de', groundMark: 'rgba(118,148,168,.35)',
      rock: ['#7d8ea0', '#97a9bb', '#6d8093'], rockLine: 'rgba(52,66,80,.35)',
      moss: '#ffffff', lip: '#f4b942'
    },
    {
      name: 'Island Canyon',
      sky: ['#4db4c7', '#9ddfdb', '#e5f6e7'],
      sun: '#ffe27a', sunY: 84, moon: 0,
      cloud: 'rgba(255,255,255,.92)', hill: '#6dac7c', ground: '#3c8ea7',
      groundEdge: '#f2d38a', groundMark: 'rgba(24,80,100,.3)',
      rock: ['#7a7a5e', '#93916c', '#666650'], rockLine: 'rgba(52,52,34,.35)',
      moss: '#58a05c', lip: '#ffd166'
    }
  ];

  var EVERY = 10; // points per landscape

  // ----- colour helpers -----

  function hexToRgb(hex) {
    return [
      parseInt(hex.slice(1, 3), 16),
      parseInt(hex.slice(3, 5), 16),
      parseInt(hex.slice(5, 7), 16)
    ];
  }

  // Accepts '#rrggbb' or 'rgba(r,g,b,a)' and returns [r, g, b, a].
  function readColor(str) {
    if (str.charAt(0) === '#') {
      var c = hexToRgb(str);
      return [c[0], c[1], c[2], 1];
    }
    var m = str.match(/[\d.]+/g);
    return [+m[0], +m[1], +m[2], m.length > 3 ? +m[3] : 1];
  }

  function toRgba(c, alpha) {
    return 'rgba(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' +
      Math.round(c[2]) + ',' + (alpha == null ? c[3] : alpha) + ')';
  }

  // Flatten one landscape into a palette of [r, g, b, a] colours plus numbers.
  function makePalette(land) {
    return {
      skyTop: readColor(land.sky[0]),
      skyMid: readColor(land.sky[1]),
      skyBot: readColor(land.sky[2]),
      sun: readColor(land.sun),
      sunY: land.sunY,
      moon: land.moon,
      cloud: readColor(land.cloud),
      hill: readColor(land.hill),
      ground: readColor(land.ground),
      groundEdge: readColor(land.groundEdge),
      groundMark: readColor(land.groundMark),
      rockA: readColor(land.rock[0]),
      rockB: readColor(land.rock[1]),
      rockC: readColor(land.rock[2]),
      rockLine: readColor(land.rockLine),
      moss: readColor(land.moss),
      lip: readColor(land.lip)
    };
  }

  var COLOR_KEYS = [
    'skyTop', 'skyMid', 'skyBot', 'sun', 'cloud', 'hill', 'ground',
    'groundEdge', 'groundMark', 'rockA', 'rockB', 'rockC', 'rockLine',
    'moss', 'lip'
  ];

  // ----- state -----

  var index = 0;              // current landscape
  var fromPal = makePalette(LANDSCAPES[0]);
  var toPal = fromPal;
  var blend = 1;              // 0..1, 1 means the blend is finished
  var current = fromPal;      // the palette actually being drawn
  var onSwitch = null;        // callback(name) when a landscape starts

  function mix(a, b, t) {
    return [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
      a[3] + (b[3] - a[3]) * t
    ];
  }

  function recompute() {
    if (blend >= 1) {
      current = toPal;
      return;
    }
    var out = {
      sunY: fromPal.sunY + (toPal.sunY - fromPal.sunY) * blend,
      moon: fromPal.moon + (toPal.moon - fromPal.moon) * blend
    };
    for (var i = 0; i < COLOR_KEYS.length; i++) {
      var k = COLOR_KEYS[i];
      out[k] = mix(fromPal[k], toPal[k], blend);
    }
    current = out;
  }

  // ----- drifting things: stars, clouds, hills, gulls -----

  var stars = [];
  for (var si = 0; si < 110; si++) {
    stars.push({
      x: Math.random() * 960,
      y: Math.random() * 396,
      r: 0.8 + Math.random() * 1.6,
      tw: Math.random() * 6.28
    });
  }

  function newCloud(x) {
    return {
      x: x, y: 30 + Math.random() * 170, s: 0.6 + Math.random() * 0.9,
      v: 12 + Math.random() * 14, shape: Math.floor(Math.random() * 3)
    };
  }

  var clouds = [];
  for (var ci = 0; ci < 7; ci++) clouds.push(newCloud(Math.random() * 960));

  var hills = [];
  (function seedHills() {
    var x = 0;
    while (x < 1160) {
      var w = 140 + Math.random() * 160;
      hills.push({ x: x, w: w, h: 40 + Math.random() * 70 });
      x += w * 0.75;
    }
  })();

  // A far ridge of taller, hazier peaks behind the hills: a second depth
  // layer that scrolls at barely a tenth of the world speed.
  var ridges = [];
  (function seedRidges() {
    var x = -40;
    while (x < 1300) {
      var w = 200 + Math.random() * 180;
      ridges.push({ x: x, w: w, h: 90 + Math.random() * 90 });
      x += w * 0.7;
    }
  })();

  // A few small, slow, faint clouds far behind the main ones.
  var farClouds = [];
  for (var fi = 0; fi < 4; fi++) {
    farClouds.push({
      x: Math.random() * 960, y: 44 + Math.random() * 120,
      s: 0.35 + Math.random() * 0.3, v: 6 + Math.random() * 5,
      shape: Math.floor(Math.random() * 3)
    });
  }

  var gulls = [];
  for (var gi = 0; gi < 6; gi++) {
    gulls.push({
      x: Math.random() * 960,
      y: 36 + Math.random() * 170,
      v: 22 + Math.random() * 20,
      phase: Math.random() * 6.28,
      size: 9 + Math.random() * 7
    });
  }
  var gullAlpha = 0;

  // A few small distant birds that drift over the dawn and dusk skies, so
  // the sky has life outside the island too. Same silhouette as the gulls,
  // smaller, higher and fainter.
  var birds = [];
  for (var bi = 0; bi < 5; bi++) {
    birds.push({
      x: Math.random() * 960,
      y: 24 + Math.random() * 110,
      v: 14 + Math.random() * 12,
      phase: Math.random() * 6.28,
      size: 6 + Math.random() * 4
    });
  }
  var birdAlpha = 0;

  // ----- public API -----

  function landscapeIndexFor(score) {
    return Math.floor(score / EVERY) % LANDSCAPES.length;
  }

  function switchTo(idx) {
    fromPal = current; // keep blending from wherever the colours are now
    toPal = makePalette(LANDSCAPES[idx]);
    blend = 0;
    index = idx;
    if (onSwitch) onSwitch(LANDSCAPES[idx].name);
  }

  function reset() {
    index = 0;
    fromPal = toPal = makePalette(LANDSCAPES[0]);
    blend = 1;
    current = toPal;
  }

  // Advance the blend and drift clouds, hills and gulls. `worldSpeed` is the
  // scrolling speed in px/s; hills move at a quarter of it for depth.
  function update(dt, worldSpeed, width) {
    if (blend < 1) {
      blend = Math.min(1, blend + dt / 1.4);
      recompute();
    }
    for (var i = 0; i < clouds.length; i++) {
      clouds[i].x -= clouds[i].v * dt;
      if (clouds[i].x < -140) clouds[i] = newCloud(width + 60);
    }
    for (var h = 0; h < hills.length; h++) {
      hills[h].x -= worldSpeed * 0.25 * dt;
      if (hills[h].x + hills[h].w < 0) {
        var far = 0;
        for (var m = 0; m < hills.length; m++) {
          far = Math.max(far, hills[m].x + hills[m].w * 0.75);
        }
        hills[h].x = far;
        hills[h].h = 40 + Math.random() * 70;
      }
    }
    for (var r = 0; r < ridges.length; r++) {
      ridges[r].x -= worldSpeed * 0.12 * dt;
      if (ridges[r].x + ridges[r].w < 0) {
        var farR = 0;
        for (var mr = 0; mr < ridges.length; mr++) {
          farR = Math.max(farR, ridges[mr].x + ridges[mr].w * 0.7);
        }
        ridges[r].x = farR;
        ridges[r].h = 90 + Math.random() * 90;
      }
    }
    for (var fc = 0; fc < farClouds.length; fc++) {
      farClouds[fc].x -= farClouds[fc].v * dt;
      if (farClouds[fc].x < -120) {
        farClouds[fc].x = width + 60;
        farClouds[fc].y = 44 + Math.random() * 120;
      }
    }
    // Gulls fade in over the island and out everywhere else.
    gullAlpha += ((index === 4 ? 1 : 0) - gullAlpha) * Math.min(1, dt * 1.5);
    if (gullAlpha < 0.01 && index !== 4) gullAlpha = 0;
    for (var g = 0; g < gulls.length; g++) {
      var gl = gulls[g];
      gl.x -= gl.v * dt;
      if (gl.x < -50) {
        gl.x = width + 50 + Math.random() * 220;
        gl.y = 36 + Math.random() * 170;
      }
    }
    // Distant birds fade in over dawn and dusk, out everywhere else.
    var birdTarget = (index === 0 || index === 1) ? 0.75 : 0;
    birdAlpha += (birdTarget - birdAlpha) * Math.min(1, dt * 1.2);
    if (birdAlpha < 0.01 && birdTarget === 0) birdAlpha = 0;
    for (var b = 0; b < birds.length; b++) {
      var bd = birds[b];
      bd.x -= bd.v * dt;
      if (bd.x < -40) {
        bd.x = width + 40 + Math.random() * 200;
        bd.y = 24 + Math.random() * 110;
      }
    }
  }

  // Draw the whole backdrop: sky, stars, sun/moon, clouds, gulls, hills and
  // ground. `frame` drives twinkles and the scrolling ground marks.
  function draw(ctx, width, height, groundH, frame) {
    var playH = height - groundH;
    var sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, toRgba(current.skyTop));
    sky.addColorStop(0.65, toRgba(current.skyMid));
    sky.addColorStop(1, toRgba(current.skyBot));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    if (current.moon > 0.02) {
      for (var s = 0; s < stars.length; s++) {
        var st = stars[s];
        var tw = 0.55 + 0.45 * Math.sin(frame * 0.06 + st.tw);
        ctx.fillStyle = 'rgba(255,255,240,' + (current.moon * tw * 0.9).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
        ctx.fill();
        // The brightest few stars get a little cross sparkle.
        if (st.r > 2.2) {
          ctx.strokeStyle = 'rgba(255,255,240,' + (current.moon * tw * 0.55).toFixed(3) + ')';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(st.x - 4, st.y);
          ctx.lineTo(st.x + 4, st.y);
          ctx.moveTo(st.x, st.y - 4);
          ctx.lineTo(st.x, st.y + 4);
          ctx.stroke();
        }
      }
    }

    // The sun (or moon) glows: a soft radial halo around a bright core,
    // so it reads as a light source rather than a flat disc.
    var sunAmount = 1 - current.moon;
    if (sunAmount > 0.02) {
      var glow = ctx.createRadialGradient(856, current.sunY, 10, 856, current.sunY, 110);
      glow.addColorStop(0, 'rgba(255,222,130,' + (0.55 * sunAmount).toFixed(3) + ')');
      glow.addColorStop(0.55, 'rgba(255,210,110,' + (0.22 * sunAmount).toFixed(3) + ')');
      glow.addColorStop(1, 'rgba(255,210,110,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(856, current.sunY, 110, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = toRgba(current.sun, sunAmount);
      ctx.beginPath();
      ctx.arc(856, current.sunY, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,235,' + (0.85 * sunAmount).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(856, current.sunY, 20, 0, Math.PI * 2);
      ctx.fill();
    }
    if (current.moon > 0.02) {
      var mglow = ctx.createRadialGradient(856, current.sunY, 8, 856, current.sunY, 80);
      mglow.addColorStop(0, 'rgba(220,230,240,' + (0.4 * current.moon).toFixed(3) + ')');
      mglow.addColorStop(1, 'rgba(220,230,240,0)');
      ctx.fillStyle = mglow;
      ctx.beginPath();
      ctx.arc(856, current.sunY, 80, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = toRgba(current.sun, current.moon);
      ctx.beginPath();
      ctx.arc(856, current.sunY, 30, 0, Math.PI * 2);
      ctx.fill();
      // Bite a crescent out of the moon with the current sky colour.
      ctx.fillStyle = toRgba(current.skyTop, current.moon);
      ctx.beginPath();
      ctx.arc(872, current.sunY - 9, 25, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = toRgba(current.cloud);
    for (var fc2 = 0; fc2 < farClouds.length; fc2++) drawCloud(ctx, farClouds[fc2]);
    ctx.restore();

    ctx.fillStyle = toRgba(current.cloud);
    for (var i = 0; i < clouds.length; i++) drawCloud(ctx, clouds[i]);

    if (gullAlpha > 0.02) {
      for (var g = 0; g < gulls.length; g++) drawGull(ctx, gulls[g], frame, gullAlpha);
    }
    if (birdAlpha > 0.02) {
      for (var b2 = 0; b2 < birds.length; b2++) drawGull(ctx, birds[b2], frame, birdAlpha);
    }

    ctx.fillStyle = toRgba(current.hill, 0.45);
    for (var r2 = 0; r2 < ridges.length; r2++) {
      var rg = ridges[r2];
      ctx.beginPath();
      ctx.moveTo(rg.x, playH);
      ctx.quadraticCurveTo(rg.x + rg.w / 2, playH - rg.h * 2, rg.x + rg.w, playH);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = toRgba(current.hill);
    for (var h = 0; h < hills.length; h++) {
      var hl = hills[h];
      ctx.beginPath();
      ctx.moveTo(hl.x, playH);
      ctx.quadraticCurveTo(hl.x + hl.w / 2, playH - hl.h * 2, hl.x + hl.w, playH);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = toRgba(current.ground);
    ctx.fillRect(0, playH, width, groundH);
    ctx.fillStyle = toRgba(current.groundEdge);
    ctx.fillRect(0, playH, width, 8);
    ctx.fillStyle = toRgba(current.groundMark);
    var off = (frame * 2) % 46;
    for (var gx = -off; gx < width; gx += 46) {
      ctx.fillRect(gx, playH + 26, 22, 6);
      ctx.fillRect(gx + 16, playH + 44, 16, 5);
    }

    // Ground detail, so the floor reads as terrain rather than a flat strip:
    // a winding darker band that scrolls with the world, plus little tufts
    // (soft snow drifts on the snowy peaks).
    var gOff = frame * 2;
    ctx.fillStyle = toRgba(current.groundMark, 0.45);
    ctx.beginPath();
    ctx.moveTo(0, playH + groundH * 0.6);
    for (var wx = 0; wx <= width; wx += 16) {
      ctx.lineTo(wx, playH + groundH * 0.6 + Math.sin((wx + gOff) * 0.012) * 7);
    }
    ctx.lineTo(width, playH + groundH);
    ctx.lineTo(0, playH + groundH);
    ctx.closePath();
    ctx.fill();
    if (index === 3) {
      // Snow drifts: soft pale mounds along the bottom of the strip.
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      for (var di = 0; di < 5; di++) {
        var dx = ((di * 211 + gOff) % (width + 120)) - 60;
        ctx.beginPath();
        ctx.ellipse(dx, playH + groundH - 6, 46, 10, 0, Math.PI, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.strokeStyle = toRgba(current.groundMark, 0.8);
      ctx.lineWidth = 2;
      for (var ti = 0; ti < 12; ti++) {
        var tx = ((ti * 89 + gOff) % (width + 60)) - 30;
        var ty = playH + 12 + ((ti * 53) % 34);
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(tx - 3, ty - 5);
        ctx.moveTo(tx + 2, ty);
        ctx.lineTo(tx + 4, ty - 6);
        ctx.stroke();
      }
    }
  }

  function drawCloud(ctx, c) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.scale(c.s, c.s);
    ctx.beginPath();
    // Three puff arrangements, so the clouds don't all look like siblings.
    if (c.shape === 1) {
      ctx.arc(-14, 4, 18, 0, Math.PI * 2);
      ctx.arc(10, -8, 26, 0, Math.PI * 2);
      ctx.arc(36, 2, 18, 0, Math.PI * 2);
      ctx.arc(12, 8, 22, 0, Math.PI * 2);
    } else if (c.shape === 2) {
      ctx.arc(0, 2, 26, 0, Math.PI * 2);
      ctx.arc(30, -2, 22, 0, Math.PI * 2);
      ctx.arc(56, 4, 16, 0, Math.PI * 2);
    } else {
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.arc(24, -6, 28, 0, Math.PI * 2);
      ctx.arc(52, 0, 20, 0, Math.PI * 2);
      ctx.arc(26, 8, 24, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.restore();
  }

  // A gull silhouette: two arcs for wings, flapping gently as it crosses.
  function drawGull(ctx, g, frame, alpha) {
    var flap = Math.sin(frame * 0.16 + g.phase);
    var s = g.size;
    ctx.save();
    ctx.translate(g.x, g.y + Math.sin(frame * 0.05 + g.phase) * 3);
    ctx.strokeStyle = 'rgba(28,42,52,' + (0.55 * alpha).toFixed(3) + ')';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-s, -flap * s * 0.5);
    ctx.quadraticCurveTo(-s * 0.45, s * 0.3, 0, 0);
    ctx.quadraticCurveTo(s * 0.45, s * 0.3, s, -flap * s * 0.5);
    ctx.stroke();
    ctx.restore();
  }

  // A classic flying saucer: a metallic disc, a glowing green dome and
  // blinking rim lights. `scale` sizes it — the big abduction saucer is the
  // same drawing, just larger.
  function drawUfo(ctx, x, y, scale, frame) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    var gl = ctx.createRadialGradient(0, 14, 2, 0, 14, 42);
    gl.addColorStop(0, 'rgba(150,255,190,.35)');
    gl.addColorStop(1, 'rgba(150,255,190,0)');
    ctx.fillStyle = gl;
    ctx.beginPath();
    ctx.arc(0, 14, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(170,255,205,.9)';
    ctx.beginPath();
    ctx.arc(0, -4, 13, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    ctx.beginPath();
    ctx.arc(-4, -9, 4, 0, Math.PI * 2);
    ctx.fill();
    var dg = ctx.createLinearGradient(0, -6, 0, 10);
    dg.addColorStop(0, '#d7dde2');
    dg.addColorStop(0.5, '#9aa5ad');
    dg.addColorStop(1, '#6b7680');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.ellipse(0, 2, 30, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(40,50,60,.5)';
    ctx.lineWidth = 1;
    ctx.stroke();
    var cols = ['#ff5f5f', '#ffd94d', '#5fd68a', '#7db8ff'];
    for (var li = 0; li < 4; li++) {
      var lx = -21 + li * 14;
      var on = (frame + li * 11) % 44 < 22;
      ctx.globalAlpha = on ? 1 : 0.25;
      ctx.fillStyle = cols[li];
      ctx.beginPath();
      ctx.arc(lx, 4, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // The alien bonus world: a purple-green sky, a big ringed planet, distant
  // saucers drifting by, and a dark ground studded with glowing crystals.
  // The distant saucers' positions are a pure function of `frame`, so the
  // scene needs no state of its own.
  function drawAlien(ctx, width, height, groundH, frame) {
    var playH = height - groundH;
    var sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, '#1c0b33');
    sky.addColorStop(0.55, '#3d1e63');
    sky.addColorStop(1, '#0e5c46');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);
    for (var s = 0; s < stars.length; s++) {
      var st = stars[s];
      var tw = 0.55 + 0.45 * Math.sin(frame * 0.06 + st.tw);
      ctx.fillStyle = 'rgba(220,255,230,' + (tw * 0.85).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
      ctx.fill();
    }
    var px = 780, py = 118;
    var pglow = ctx.createRadialGradient(px, py, 20, px, py, 150);
    pglow.addColorStop(0, 'rgba(190,120,255,.35)');
    pglow.addColorStop(1, 'rgba(190,120,255,0)');
    ctx.fillStyle = pglow;
    ctx.beginPath();
    ctx.arc(px, py, 150, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#8a5fd0';
    ctx.beginPath();
    ctx.arc(px, py, 62, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6f3fb0';
    ctx.beginPath();
    ctx.arc(px - 16, py - 10, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(190,140,255,.5)';
    ctx.beginPath();
    ctx.arc(px - 24, py - 26, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(140,230,180,.75)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(px, py, 104, 22, -0.28, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(190,255,210,.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(px, py, 118, 28, -0.28, 0, Math.PI * 2);
    ctx.stroke();
    for (var u = 0; u < 3; u++) {
      var ux = (((u * 370 + 200 - frame * 0.35) % (width + 160)) + width + 160) % (width + 160) - 80;
      var uy = 70 + u * 62 + Math.sin(frame * 0.03 + u * 2) * 8;
      drawUfo(ctx, ux, uy, 0.55, frame);
    }
    ctx.fillStyle = '#2a1745';
    ctx.fillRect(0, playH, width, groundH);
    ctx.fillStyle = '#3a2060';
    ctx.fillRect(0, playH, width, 8);
    ctx.fillStyle = 'rgba(120,255,170,.8)';
    for (var cx = 0; cx < 8; cx++) {
      var cgx = ((cx * 137 + 40) % (width + 80)) - 40;
      var ch = 8 + ((cx * 29) % 14);
      ctx.beginPath();
      ctx.moveTo(cgx - 5, playH + groundH - 4);
      ctx.lineTo(cgx, playH + groundH - 4 - ch);
      ctx.lineTo(cgx + 5, playH + groundH - 4);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Colour of the palette, for the game module's own drawing (pillars, lips).
  function color(key, alpha) {
    var c = current[key];
    return toRgba(c, alpha == null ? c[3] : alpha);
  }

  window.CF = window.CF || {};
  window.CF.scenery = {
    every: EVERY,
    count: LANDSCAPES.length,
    name: function (i) { return LANDSCAPES[i].name; },
    index: function () { return index; },
    indexFor: landscapeIndexFor,
    onSwitch: function (fn) { onSwitch = fn; },
    switchTo: switchTo,
    reset: reset,
    update: update,
    draw: draw,
    drawAlien: drawAlien,
    drawUfo: drawUfo,
    color: color,
    pointsToNext: function (score) { return EVERY - (score % EVERY); }
  };
})();
