// Canyon Flight — the game itself.
//
// One job: everything that flies, scores or ends the flight. The plane and
// its gentle hold-to-climb physics, the rock pillars and their gaps, the coins
// that only ever spawn on the flight path, the golden target rings, the runway
// the flight starts from, the finish line and confetti at 50 points, the
// particles and floating score text, the pause and game-over flow, the flight
// instruments (altitude, speed, heading) and the main loop. The sky, the
// landscapes and the ground come from the scenery module; the sounds come
// from the audio module. Nothing here touches the network.

(function () {
  'use strict';

  var audio = window.CF.audio;
  var scenery = window.CF.scenery;

  // ----- canvas and HUD -----
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var W = 960, H = 600;
  var GROUND_H = 64;
  var PLAY_H = H - GROUND_H;
  var PILLAR_W = 84;

  function el(id) { return document.getElementById(id); }
  var hudScore = el('hudScore');
  var hudBest = el('hudBest');
  var hudScene = el('hudScene');
  var instAlt = el('instAlt');
  var instSpd = el('instSpd');
  var instHdg = el('instHdg');
  var sceneToast = el('sceneToast');
  var startOverlay = el('startOverlay');
  var overOverlay = el('overOverlay');
  var pauseOverlay = el('pauseOverlay');
  var finishOverlay = el('finishOverlay');
  var finalScore = el('finalScore');
  var finalBest = el('finalBest');
  var finalCoins = el('finalCoins');
  var finalRings = el('finalRings');
  var newBest = el('newBest');
  var finishScore = el('finishScore');
  var finishCoins = el('finishCoins');
  var finishRings = el('finishRings');
  var soundBtn = el('soundBtn');

  // ----- flight states -----
  var MODE = { READY: 0, PLAYING: 1, PAUSED: 2, OVER: 3, FINISH: 4 };
  var mode = MODE.READY;
  var score = 0;
  var best = 0; // kept only while this page stays open
  var frame = 0;
  var coinsGot = 0;
  var ringsGot = 0;
  var combo = 0;
  var comboTimer = 0;

  var craft = { x: 190, y: PLAY_H / 2, vy: 0, r: 17, tilt: 0 };
  var pillars = [];   // {x, gapY, gapH, passed, seed}
  var coins = [];     // {x, y, r, phase}
  var rings = [];     // {x, y, r, got}
  var particles = []; // puffs, sparks, confetti
  var floaters = [];  // floating score text {x, y, text, color, life, max}

  // The runway the flight starts from: a strip on the ground that scrolls
  // away with the world once the plane is airborne.
  var runway = { x: 0, w: 1500, gone: false };

  // Finish-line celebration at 50 points, once per flight.
  var FINISH_SCORE = 50;
  var finishCelebrated = false;
  var finishX = -9999;
  var finishPassed = false;
  var finishTimer = 0;

  // ----- flight feel -----
  var GRAVITY = 880;      // px/s^2, a soft fall
  var TAP_LIFT = -330;    // the little hop from one quick tap
  var HOLD_CLIMB = -215;  // steady climb speed while holding
  var MAX_FALL = 330;     // falling never gets faster than this

  function worldSpeed() { return 178 + Math.min(72, score * 2); }
  function gapHeight() { return Math.max(212, 258 - score * 0.7); }
  function pillarSpacing() { return Math.max(352, 412 - score); }

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function rand(lo, hi) { return lo + Math.random() * (hi - lo); }

  // ----- scenery chip and toast -----

  function updateSceneChip() {
    hudScene.textContent = scenery.name(scenery.index()) + ' · ' +
      scenery.pointsToNext(score) + ' to go';
  }

  var toastTimer = 0;
  function showSceneToast(name) {
    sceneToast.textContent = 'New scenery · ' + name;
    sceneToast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { sceneToast.classList.remove('show'); }, 2300);
  }

  scenery.onSwitch(function (name) {
    showSceneToast(name);
    audio.play('scenery');
    updateSceneChip();
  });

  // ----- scoring -----

  // Every point — pillar, coin, ring, near-miss — comes through here so the
  // landscape and the finish line both follow the same total.
  function addScore(n) {
    score += n;
    hudScore.textContent = score;
    var idx = scenery.indexFor(score);
    if (idx !== scenery.index()) scenery.switchTo(idx);
    else updateSceneChip();
    if (score >= FINISH_SCORE && !finishCelebrated && mode === MODE.PLAYING) {
      beginFinish();
    }
  }

  // ----- spawning -----

  var spawnCount = 0;

  function spawnPillar(x) {
    var gh = gapHeight();
    var margin = 56;
    var gapY = margin + gh / 2 + Math.random() * (PLAY_H - margin * 2 - gh);
    // The first few gaps sit near the middle and move gently, so the pilot
    // finds the feel before the course starts asking for real climbs.
    if (spawnCount < 4) {
      var mid = PLAY_H / 2;
      var range = 46 + spawnCount * 26;
      gapY = mid + (Math.random() * 2 - 1) * range;
    }
    // Cap how far the next gap can jump from the last one: no sudden dives.
    var prev = pillars[pillars.length - 1];
    if (prev) {
      var maxStep = 150;
      gapY = clamp(gapY, prev.gapY - maxStep, prev.gapY + maxStep);
      gapY = clamp(gapY, gh / 2 + 30, PLAY_H - gh / 2 - 30);
    }
    spawnCount++;
    pillars.push({ x: x, gapY: gapY, gapH: gh, passed: false, seed: Math.random() * 1000 });

    // Every third pillar carries a golden target ring in the middle of its
    // gap instead of a coin: a clear target to thread, worth 2 points.
    if (spawnCount % 3 === 0) {
      rings.push({ x: x + PILLAR_W / 2, y: gapY, r: 34, got: false });
    } else if (Math.random() < 0.3) {
      // Otherwise, about a third of the gaps hold a single coin dead centre.
      coins.push({ x: x + PILLAR_W / 2, y: gapY, r: 11, phase: Math.random() * 6.28 });
    }

    // Trail coins: a gentle arc strung along the flight line from the previous
    // gap centre to this one, in the open stretch between the two pillars.
    // A coin only ever appears on this must-fly line, never inside a pillar.
    if (prev && Math.random() < 0.35) {
      var tx0 = prev.x + PILLAR_W + 36;
      var tx1 = x - 36;
      if (tx1 > tx0 + 60) {
        var nTrail = 3;
        for (var ti = 0; ti < nTrail; ti++) {
          var t = (ti + 1) / (nTrail + 1);
          coins.push({
            x: tx0 + (tx1 - tx0) * t,
            y: prev.gapY + (gapY - prev.gapY) * t - Math.sin(t * Math.PI) * 14,
            r: 11,
            phase: Math.random() * 6.28
          });
        }
      }
    }
  }

  // Safety net: a coin sitting inside a pillar's solid rock is removed
  // outright, so the player never chases a coin they cannot reach.
  function coinInsideRock(c) {
    for (var i = 0; i < pillars.length; i++) {
      var p = pillars[i];
      if (c.x > p.x - c.r && c.x < p.x + PILLAR_W + c.r) {
        var top = p.gapY - p.gapH / 2;
        var bot = p.gapY + p.gapH / 2;
        if (c.y < top + c.r || c.y > bot - c.r) return true;
      }
    }
    return false;
  }

  // ----- finish line and confetti -----

  var CONF_COLORS = ['#e4572e', '#f6c945', '#3d8fa8', '#58a05c', '#e86a92', '#5b8dd9'];

  function spawnConfetti(x, y, n, burst) {
    for (var i = 0; i < n; i++) {
      var life = 2.2 + Math.random() * 1.4;
      var angle = Math.random() * Math.PI * 2;
      var speed = 120 + Math.random() * 320;
      particles.push({
        x: x, y: y,
        vx: burst ? Math.cos(angle) * speed : (Math.random() - 0.5) * 30,
        vy: burst ? Math.sin(angle) * speed - 150 : 26 + Math.random() * 40,
        life: life, max: life, r: 3 + Math.random() * 3, kind: 'confetti',
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 9,
        color: CONF_COLORS[Math.floor(Math.random() * CONF_COLORS.length)]
      });
    }
  }

  function beginFinish() {
    finishCelebrated = true;
    mode = MODE.FINISH;
    finishX = W + 80;
    finishPassed = false;
    finishTimer = 0;
    audio.play('fanfare');
    spawnConfetti(craft.x + 50, craft.y - 10, 46, true);
  }

  function showFinishOverlay() {
    finishScore.textContent = score;
    finishCoins.textContent = 'Coins collected: ' + coinsGot;
    finishRings.textContent = 'Rings flown: ' + ringsGot;
    finishOverlay.hidden = false;
  }

  function addFloater(x, y, text, color) {
    floaters.push({ x: x, y: y, text: text, color: color || '#ffffff', life: 0.9, max: 0.9 });
  }

  // ----- particles -----

  function puff(x, y, n) {
    for (var i = 0; i < n; i++) {
      particles.push({
        x: x, y: y + (Math.random() - 0.5) * 8,
        vx: -60 - Math.random() * 60, vy: (Math.random() - 0.5) * 30,
        life: 0.45, max: 0.45, r: 3 + Math.random() * 3, kind: 'puff'
      });
    }
  }

  function burst(x, y) {
    for (var i = 0; i < 26; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = 60 + Math.random() * 260;
      particles.push({
        x: x, y: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60,
        life: 0.8, max: 0.8, r: 2 + Math.random() * 4, kind: 'spark'
      });
    }
  }

  // ----- game flow -----

  function resetFlight() {
    craft.y = PLAY_H / 2;
    craft.vy = 0;
    craft.tilt = 0;
    pillars = [];
    coins = [];
    rings = [];
    particles = [];
    floaters = [];
    coinsGot = 0;
    ringsGot = 0;
    combo = 0;
    comboTimer = 0;
    finishCelebrated = false;
    finishX = -9999;
    finishPassed = false;
    finishTimer = 0;
    score = 0;
    frame = 0;
    spawnCount = 0;
    runway = { x: 0, w: 1500, gone: false };
    scenery.reset();
    hudScore.textContent = '0';
    updateSceneChip();
    spawnPillar(W + 180); // the first pillar waits a little way ahead
  }

  function startFlight() {
    resetFlight();
    mode = MODE.PLAYING;
    startOverlay.hidden = true;
    overOverlay.hidden = true;
    pauseOverlay.hidden = true;
    finishOverlay.hidden = true;
    tapLift();
  }

  function togglePause() {
    if (mode === MODE.PLAYING) {
      mode = MODE.PAUSED;
      pauseOverlay.hidden = false;
    } else if (mode === MODE.PAUSED) {
      mode = MODE.PLAYING;
      pauseOverlay.hidden = true;
    }
  }

  function endFlight() {
    mode = MODE.OVER;
    audio.play('crash');
    burst(craft.x, craft.y);
    var isNew = score > best;
    if (isNew) best = score;
    hudBest.textContent = 'Best ' + best;
    finalScore.textContent = score;
    finalBest.textContent = 'Best ' + best;
    finalCoins.textContent = 'Coins collected: ' + coinsGot;
    finalRings.textContent = 'Rings flown: ' + ringsGot;
    newBest.hidden = !isNew;
    overOverlay.hidden = false;
  }

  // ----- input -----

  var holding = false;

  function pressStart() {
    audio.ensure();
    holding = true;
    if (mode === MODE.READY) startFlight();
    else if (mode === MODE.PLAYING) tapLift();
    // On the game-over card the buttons restart, so stray taps do nothing.
  }
  function pressEnd() { holding = false; }

  function tapLift() {
    craft.vy = TAP_LIFT;
    audio.play('flap');
    puff(craft.x - 16, craft.y + 10, 3);
  }

  canvas.addEventListener('pointerdown', function (e) { e.preventDefault(); pressStart(); });
  window.addEventListener('pointerup', pressEnd);
  window.addEventListener('pointercancel', pressEnd);
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  el('startBtn').addEventListener('click', function () { audio.ensure(); startFlight(); });
  el('againBtn').addEventListener('click', function () { audio.ensure(); startFlight(); });
  el('finishAgainBtn').addEventListener('click', function () { audio.ensure(); startFlight(); });
  el('finishContinueBtn').addEventListener('click', function () {
    finishOverlay.hidden = true;
    holding = false;
    if (mode === MODE.FINISH) mode = MODE.PLAYING;
  });
  el('resumeBtn').addEventListener('click', function () { togglePause(); });
  el('pauseBtn').addEventListener('click', function () {
    if (mode === MODE.PLAYING || mode === MODE.PAUSED) togglePause();
  });
  el('restartBtn').addEventListener('click', function () { audio.ensure(); startFlight(); });
  soundBtn.addEventListener('click', function () {
    var on = !audio.isOn();
    audio.setOn(on);
    soundBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    soundBtn.textContent = on ? 'Sound: On' : 'Sound: Off';
  });

  window.addEventListener('keydown', function (e) {
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
      e.preventDefault();
      if (!e.repeat) pressStart();
    } else if (e.code === 'KeyP' || e.code === 'Escape') {
      if (mode === MODE.PLAYING || mode === MODE.PAUSED) togglePause();
    } else if (e.code === 'Enter') {
      if (mode === MODE.READY || mode === MODE.OVER) { audio.ensure(); startFlight(); }
    }
  });
  window.addEventListener('keyup', function (e) {
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') pressEnd();
  });
  window.addEventListener('blur', function () {
    holding = false;
    if (mode === MODE.PLAYING) togglePause();
  });

  // ----- collision -----

  function circleHitsRect(cx, cy, r, rx, ry, rw, rh) {
    var nx = Math.max(rx, Math.min(cx, rx + rw));
    var ny = Math.max(ry, Math.min(cy, ry + rh));
    var dx = cx - nx, dy = cy - ny;
    return dx * dx + dy * dy < r * r;
  }

  function pillarHits(p) {
    // The hit circle is a touch smaller than the plane: grazing a pillar
    // edge still counts as flying through, not as a crash.
    var top = p.gapY - p.gapH / 2;
    var bottom = p.gapY + p.gapH / 2;
    var r = craft.r - 6;
    return circleHitsRect(craft.x, craft.y, r, p.x, 0, PILLAR_W, top) ||
      circleHitsRect(craft.x, craft.y, r, p.x, bottom, PILLAR_W, PLAY_H - bottom);
  }

  // ----- updating -----

  // The finish celebration: the world keeps scrolling, the plane glides on
  // its own, the finish line slides in and gets crossed, confetti keeps
  // falling, then the "play again?" card appears.
  function updateFinish(dt) {
    finishTimer += dt;
    var sp = worldSpeed();
    scrollWorld(dt, sp);
    craft.vy += (Math.sin(frame * 0.045) * 46 - craft.vy) * Math.min(1, dt * 3);
    craft.y += craft.vy * dt;
    craft.y = clamp(craft.y, craft.r + 6, PLAY_H - craft.r - 6);
    craft.tilt = clamp(craft.vy / 560, -0.38, 0.72);
    if (frame % 6 === 0) puff(craft.x - 20, craft.y + 6, 1);
    if (finishX > craft.x + 26) {
      finishX -= sp * dt;
    } else if (!finishPassed) {
      finishPassed = true;
      spawnConfetti(craft.x + 40, craft.y - 16, 60, true);
    }
    if (Math.random() < dt * 22) spawnConfetti(Math.random() * W, -12, 1, false);
    if (finishTimer >= 1.9 && finishOverlay.hidden) showFinishOverlay();
  }

  // Scroll pillars, coins, rings and the runway left at world speed, and
  // drop whatever has left the screen.
  function scrollWorld(dt, sp) {
    for (var n = pillars.length - 1; n >= 0; n--) {
      pillars[n].x -= sp * dt;
      if (pillars[n].x + PILLAR_W < -20) pillars.splice(n, 1);
    }
    for (var c = coins.length - 1; c >= 0; c--) {
      coins[c].x -= sp * dt;
      if (coins[c].x < -30) coins.splice(c, 1);
    }
    for (var g = rings.length - 1; g >= 0; g--) {
      rings[g].x -= sp * dt;
      if (rings[g].x + rings[g].r < -30) rings.splice(g, 1);
    }
    if (!runway.gone) {
      runway.x -= sp * dt;
      if (runway.x + runway.w < 0) runway.gone = true;
    }
  }

  function update(dt) {
    frame++;
    scenery.update(dt, mode === MODE.PLAYING ? worldSpeed() : 0, W);
    updateParticles(dt);
    updateFloaters(dt);

    if (mode === MODE.FINISH) { updateFinish(dt); return; }
    if (mode !== MODE.PLAYING) return;

    var sp = worldSpeed();

    // Flight physics: holding eases the climb toward a steady rise, letting
    // go lets gravity pull down gently to a capped fall. Both ways ease in,
    // so the plane never jerks up or nosedives.
    if (holding) {
      craft.vy += (HOLD_CLIMB - craft.vy) * Math.min(1, dt * 7);
    } else {
      craft.vy += GRAVITY * dt;
      if (craft.vy > MAX_FALL) craft.vy = MAX_FALL;
    }
    craft.y += craft.vy * dt;
    craft.tilt = clamp(craft.vy / 560, -0.38, 0.72);

    if (frame % 6 === 0) puff(craft.x - 20, craft.y + 6, 1);

    // Pillars move, get passed and get spawned.
    for (var n = pillars.length - 1; n >= 0; n--) {
      var pillar = pillars[n];
      pillar.x -= sp * dt;
      if (!pillar.passed && pillar.x + PILLAR_W < craft.x) {
        pillar.passed = true;
        audio.play('point');
        // Skimming a gap edge earns a near-miss bonus point.
        var edge = Math.min(
          Math.abs(craft.y - (pillar.gapY - pillar.gapH / 2)),
          Math.abs(craft.y - (pillar.gapY + pillar.gapH / 2))
        );
        if (edge < 34) {
          addFloater(craft.x + 6, craft.y - 28, 'Close! +1', '#ffd94d');
          audio.play('nearMiss');
          addScore(1);
        }
        addScore(1);
      }
      if (pillar.x + PILLAR_W < -20) pillars.splice(n, 1);
    }
    var last = pillars[pillars.length - 1];
    if (!last || last.x < W - pillarSpacing()) {
      spawnPillar(last ? last.x + pillarSpacing() : W + 60);
    }

    // Coins drift with the world and get collected on touch.
    for (var cn = coins.length - 1; cn >= 0; cn--) {
      var coin = coins[cn];
      coin.x -= sp * dt;
      if (coin.x < -30) { coins.splice(cn, 1); continue; }
      if (coinInsideRock(coin)) { coins.splice(cn, 1); continue; }
      var cdx = coin.x - craft.x, cdy = coin.y - craft.y;
      if (cdx * cdx + cdy * cdy < 32 * 32) {
        coins.splice(cn, 1);
        coinsGot++;
        combo = comboTimer > 0 ? combo + 1 : 1;
        comboTimer = 2.2;
        addScore(1);
        audio.play('coin');
        addFloater(coin.x, coin.y - 18, combo >= 3 ? 'Combo ×' + combo : '+1', '#ffd94d');
        puff(coin.x, coin.y, 2);
      }
    }
    if (comboTimer > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0) combo = 0;
    }

    // Target rings: fly through the middle of one for 2 bonus points.
    for (var ri = rings.length - 1; ri >= 0; ri--) {
      var ring = rings[ri];
      ring.x -= sp * dt;
      if (ring.x + ring.r < -30) { rings.splice(ri, 1); continue; }
      if (ring.got) continue;
      var rdx = ring.x - craft.x, rdy = ring.y - craft.y;
      if (rdx * rdx + rdy * rdy < 26 * 26) {
        ring.got = true;
        ringsGot++;
        addScore(2);
        audio.play('ring');
        addFloater(ring.x, ring.y - 26, 'Ring +2', '#7dd8a8');
        puff(ring.x, ring.y, 4);
      }
    }

    // Ceiling clamps and clears upward speed; the ground and pillars end it.
    if (craft.y < craft.r) { craft.y = craft.r; craft.vy = 0; }
    if (craft.y + craft.r >= PLAY_H) {
      craft.y = PLAY_H - craft.r;
      endFlight();
      return;
    }
    for (var q = 0; q < pillars.length; q++) {
      if (pillarHits(pillars[q])) { endFlight(); return; }
    }
  }

  function updateParticles(dt) {
    for (var j = particles.length - 1; j >= 0; j--) {
      var p = particles[j];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(j, 1); continue; }
      if (p.kind === 'confetti') {
        p.vy = Math.min(150, p.vy + 260 * dt);
        p.x += (p.vx + Math.sin(frame * 0.12 + p.rot) * 26) * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        if (p.y > H + 14) p.life = 0;
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.kind === 'spark') p.vy += 500 * dt;
      }
    }
  }

  function updateFloaters(dt) {
    for (var f = floaters.length - 1; f >= 0; f--) {
      var fl = floaters[f];
      fl.life -= dt;
      if (fl.life <= 0) { floaters.splice(f, 1); continue; }
      fl.y -= 34 * dt;
    }
  }

  // ----- flight instruments -----

  // Altitude in feet above the ground, speed in knots, heading in degrees:
  // 090 is level flight east, lower while climbing, higher while descending.
  function updateInstruments() {
    var alt = Math.max(0, Math.round((PLAY_H - craft.y) * 3));
    var spd = Math.round(worldSpeed() * 0.35);
    var hdg = Math.round(90 + craft.vy / 12);
    if (hdg < 0) hdg += 360;
    if (hdg > 359) hdg -= 360;
    instAlt.textContent = alt;
    instSpd.textContent = spd;
    instHdg.textContent = ('00' + hdg).slice(-3);
  }

  // ----- drawing -----

  function draw() {
    scenery.draw(ctx, W, H, GROUND_H, frame);
    drawRunway();
    for (var n = 0; n < pillars.length; n++) drawPillar(pillars[n]);
    for (var g = 0; g < rings.length; g++) drawRing(rings[g]);
    for (var ci = 0; ci < coins.length; ci++) drawCoin(coins[ci]);
    if (mode === MODE.FINISH) drawFinishLine();
    drawParticles();
    drawCraft();
    drawFloaters();
  }

  // Runway 27: a dark strip with a dashed centreline and its number, lying
  // on the ground at the start of the flight and scrolling away after takeoff.
  function drawRunway() {
    if (runway.gone) return;
    var stripY = PLAY_H + 10;
    var stripH = 44;
    var x0 = Math.max(0, runway.x);
    var x1 = Math.min(W, runway.x + runway.w);
    if (x1 <= 0 || x0 >= W) return;
    ctx.fillStyle = '#3a454e';
    ctx.fillRect(x0, stripY, x1 - x0, stripH);
    ctx.fillStyle = '#f4f6f7';
    var dashX = x0 - ((runway.x % 44) + 44) % 44;
    for (var dx = dashX; dx < x1; dx += 44) {
      ctx.fillRect(dx, stripY + stripH / 2 - 2, 24, 4);
    }
    // The number sits clear of the instrument chips at the bottom left.
    if (runway.x + 320 < W && runway.x + 320 > -80) {
      ctx.fillStyle = '#f4f6f7';
      ctx.font = '700 26px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('27', runway.x + 320, stripY + 34);
    }
  }

  function drawPillar(p) {
    var top = p.gapY - p.gapH / 2;
    var bottom = p.gapY + p.gapH / 2;
    rockRect(p.x, -4, PILLAR_W, top + 4, p.seed, true);
    rockRect(p.x, bottom, PILLAR_W, PLAY_H - bottom + 4, p.seed + 40, false);
    // Bright lips mark the gap edges so the channel reads at a glance.
    ctx.fillStyle = scenery.color('lip');
    ctx.fillRect(p.x - 3, top - 6, PILLAR_W + 6, 6);
    ctx.fillRect(p.x - 3, bottom, PILLAR_W + 6, 6);
  }

  // Deterministic wobble so each pillar's edge looks hand-cut, not ruled.
  function jag(seed, i) {
    var v = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
    return (v - Math.floor(v)) * 7;
  }

  function rockRect(x, y, w, h, seed, isTop) {
    if (h <= 0) return;
    var grad = ctx.createLinearGradient(x, 0, x + w, 0);
    grad.addColorStop(0, scenery.color('rockA'));
    grad.addColorStop(0.5, scenery.color('rockB'));
    grad.addColorStop(1, scenery.color('rockC'));
    ctx.fillStyle = grad;
    ctx.beginPath();
    var steps = Math.max(2, Math.floor(h / 46));
    ctx.moveTo(x + jag(seed, 0), y);
    for (var i = 1; i <= steps; i++) ctx.lineTo(x + jag(seed, i), y + (h / steps) * i);
    for (var j = steps; j >= 0; j--) ctx.lineTo(x + w - jag(seed + 9, j), y + (h / steps) * j);
    ctx.closePath();
    ctx.fill();
    // Rock texture lines.
    ctx.strokeStyle = scenery.color('rockLine');
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (var t = 0; t < 3; t++) {
      var ty = y + ((t + 1) / 4) * h;
      ctx.moveTo(x + 10 + jag(seed, t * 3) * 0.6, ty);
      ctx.lineTo(x + w - 14 - jag(seed + 3, t) * 0.6, ty + jag(seed, t) - 3);
    }
    ctx.stroke();
    // Moss on the gap-facing end (snow on the snowy peaks).
    ctx.fillStyle = scenery.color('moss');
    if (isTop) ctx.fillRect(x + 2, y + h - 8, w - 4, 8);
    else ctx.fillRect(x + 2, y, w - 4, 8);
  }

  function drawCoin(c) {
    var bob = Math.sin(frame * 0.08 + c.phase) * 2.5;
    var squash = 0.82 + 0.18 * Math.abs(Math.sin(frame * 0.05 + c.phase));
    ctx.save();
    ctx.translate(c.x, c.y + bob);
    ctx.scale(squash, 1);
    ctx.fillStyle = '#f6c945';
    ctx.beginPath();
    ctx.arc(0, 0, c.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#cf8f1d';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ffe89a';
    ctx.beginPath();
    ctx.arc(0, 0, c.r - 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e8a91c';
    ctx.beginPath();
    ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // A golden target ring: a glowing torus with a pulsing halo. Fly through
  // the middle of it for the bonus.
  function drawRing(ring) {
    if (ring.got) return;
    var pulse = 1 + 0.08 * Math.sin(frame * 0.1 + ring.x * 0.01);
    ctx.save();
    ctx.translate(ring.x, ring.y);
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = '#ffd94d';
    ctx.beginPath();
    ctx.arc(0, 0, ring.r * pulse + 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#f6c945';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(0, 0, ring.r * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#fff3c4';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, ring.r * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // The finish line: a black-and-white chequered band with a pole, floor to sky.
  function drawFinishLine() {
    var bw = 26, sq = 13;
    for (var row = 0; row * sq < PLAY_H; row++) {
      for (var cI = 0; cI < bw / sq; cI++) {
        ctx.fillStyle = (row + cI) % 2 === 0 ? '#20262b' : '#f4f6f7';
        ctx.fillRect(finishX + cI * sq, row * sq, sq, Math.min(sq, PLAY_H - row * sq));
      }
    }
    ctx.fillStyle = '#37424a';
    ctx.fillRect(finishX + bw, 0, 4, PLAY_H);
  }

  function drawParticles() {
    for (var j = 0; j < particles.length; j++) {
      var p = particles[j];
      var a = Math.max(0, p.life / p.max);
      if (p.kind === 'confetti') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.r, -p.r * 0.62, p.r * 2, p.r * 1.24);
        ctx.restore();
        ctx.globalAlpha = 1;
      } else {
        if (p.kind === 'puff') ctx.fillStyle = 'rgba(255,255,255,' + (a * 0.7) + ')';
        else ctx.fillStyle = 'rgba(244,120,50,' + a + ')';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawCraft() {
    ctx.save();
    ctx.translate(craft.x, craft.y);
    ctx.rotate(craft.tilt * 0.7);
    // Tail fin.
    ctx.fillStyle = '#d94f30';
    ctx.beginPath();
    ctx.moveTo(-14, -2);
    ctx.lineTo(-24, -13);
    ctx.lineTo(-19, 0);
    ctx.lineTo(-24, 10);
    ctx.closePath();
    ctx.fill();
    // Fuselage.
    var body = ctx.createLinearGradient(0, -12, 0, 12);
    body.addColorStop(0, '#fdfdfd');
    body.addColorStop(1, '#cfd8de');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(0, 0, 24, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    // Wing.
    ctx.fillStyle = '#e4572e';
    ctx.beginPath();
    ctx.moveTo(-2, 2);
    ctx.lineTo(10, 16);
    ctx.lineTo(2, 17);
    ctx.lineTo(-10, 4);
    ctx.closePath();
    ctx.fill();
    // Cockpit window with a glint.
    ctx.fillStyle = '#3d7ca8';
    ctx.beginPath();
    ctx.ellipse(6, -6, 9, 6, -0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.65)';
    ctx.beginPath();
    ctx.ellipse(3, -8, 4, 2.4, -0.3, 0, Math.PI * 2);
    ctx.fill();
    // Spinning nose propeller.
    var spin = frame * 0.9;
    ctx.strokeStyle = '#37424a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(24, Math.sin(spin) * -11);
    ctx.lineTo(24, Math.sin(spin) * 11);
    ctx.stroke();
    ctx.fillStyle = '#37424a';
    ctx.beginPath();
    ctx.arc(23, 0, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawFloaters() {
    ctx.textAlign = 'center';
    ctx.font = '700 17px system-ui, sans-serif';
    for (var f = 0; f < floaters.length; f++) {
      var fl = floaters[f];
      ctx.globalAlpha = Math.max(0, fl.life / fl.max);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(20,40,55,.55)';
      ctx.strokeText(fl.text, fl.x, fl.y);
      ctx.fillStyle = fl.color;
      ctx.fillText(fl.text, fl.x, fl.y);
    }
    ctx.globalAlpha = 1;
  }

  // ----- main loop -----

  var lastT = 0;
  function loop(t) {
    requestAnimationFrame(loop);
    if (!lastT) lastT = t;
    var dt = Math.min(0.033, (t - lastT) / 1000);
    lastT = t;
    if (mode !== MODE.PAUSED) update(dt);
    if (frame % 3 === 0) updateInstruments();
    draw();
  }

  // A small read-only probe for automated play-testing: it reports the live
  // state, the plane, and the next gap to aim for. It changes nothing.
  window.__canyonFlightProbe = function () {
    var next = null;
    for (var i = 0; i < pillars.length; i++) {
      if (pillars[i].x + PILLAR_W > craft.x - 10) { next = pillars[i]; break; }
    }
    return {
      state: mode,
      score: score,
      scene: scenery.name(scenery.index()),
      craftX: Math.round(craft.x),
      craftY: Math.round(craft.y),
      nextGapY: next ? Math.round(next.gapY) : null,
      nextGapX: next ? Math.round(next.x + PILLAR_W / 2) : null,
      over: !overOverlay.hidden,
      finish: !finishOverlay.hidden,
      ready: !startOverlay.hidden
    };
  };

  resetFlight();
  hudBest.textContent = 'Best ' + best;
  requestAnimationFrame(loop);
})();
