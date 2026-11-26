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
    return { x: x, y: 30 + Math.random() * 170, s: 0.6 + Math.random() * 0.9, v: 12 + Math.random() * 14 };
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
      }
    }

    var sunAmount = 1 - current.moon;
    if (sunAmount > 0.02) {
      ctx.fillStyle = 'rgba(255,217,100,' + (0.35 * sunAmount).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(856, current.sunY, 50, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = toRgba(current.sun, sunAmount);
      ctx.beginPath();
      ctx.arc(856, current.sunY, 34, 0, Math.PI * 2);
      ctx.fill();
    }
    if (current.moon > 0.02) {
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

    ctx.fillStyle = toRgba(current.cloud);
    for (var i = 0; i < clouds.length; i++) drawCloud(ctx, clouds[i]);

    if (gullAlpha > 0.02) {
      for (var g = 0; g < gulls.length; g++) drawGull(ctx, gulls[g], frame);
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
  }

  function drawCloud(ctx, c) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.scale(c.s, c.s);
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.arc(24, -6, 28, 0, Math.PI * 2);
    ctx.arc(52, 0, 20, 0, Math.PI * 2);
    ctx.arc(26, 8, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // A gull silhouette: two arcs for wings, flapping gently as it crosses.
  function drawGull(ctx, g, frame) {
    var flap = Math.sin(frame * 0.16 + g.phase);
    var s = g.size;
    ctx.save();
    ctx.translate(g.x, g.y + Math.sin(frame * 0.05 + g.phase) * 3);
    ctx.strokeStyle = 'rgba(28,42,52,' + (0.55 * gullAlpha).toFixed(3) + ')';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-s, -flap * s * 0.5);
    ctx.quadraticCurveTo(-s * 0.45, s * 0.3, 0, 0);
    ctx.quadraticCurveTo(s * 0.45, s * 0.3, s, -flap * s * 0.5);
    ctx.stroke();
    ctx.restore();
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
    color: color,
    pointsToNext: function (score) { return EVERY - (score % EVERY); }
  };
})();
