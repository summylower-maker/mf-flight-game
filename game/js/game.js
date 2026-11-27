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
  var windChip = el('windChip');
  var powerChips = el('powerChips');
  var finalCombo = el('finalCombo');

  // ----- flight states -----
  // Two ways to fly: Challenge (reach 50 and cross the finish line) and
  // Endless (fly as far as you can until you crash). ABDUCT is the short
  // tractor-beam scene between the night sky and the alien bonus; BONUS is
  // the alien bonus flight itself.
  var MODE = { READY: 0, PLAYING: 1, PAUSED: 2, OVER: 3, FINISH: 4, ABDUCT: 5, BONUS: 6 };
  var mode = MODE.READY;
  var playMode = 'challenge'; // 'challenge' | 'endless'
  var lastMode = 'challenge'; // the mode the next flight restarts in
  var score = 0;
  var best = 0; // kept only while this page stays open
  var frame = 0;
  var coinsGot = 0;
  var ringsGot = 0;
  var combo = 0;
  var comboTimer = 0;
  var bestCombo = 0; // best coin chain in this flight
  var elapsed = 0;   // seconds of play in this flight

  // Pickups and temporary effects.
  var powerups = []; // {x, y, kind, phase} — kind: 'shield' | 'slow' | 'magnet'
  var hasShield = false;
  var slowTimer = 0;   // seconds of slow motion left
  var magnetTimer = 0; // seconds of coin magnet left
  var invulnTimer = 0; // seconds of grace after the shield saves the plane

  // Wind gusts: idle (waiting), warn (telegraphed on the HUD), blow (pushing).
  var gust = { state: 'idle', timer: 9, dir: 1 };
  var gustPush = 0; // vertical speed the wind adds to the plane, px/s

  var craft = { x: 190, y: PLAY_H / 2, vy: 0, r: 17, tilt: 0 };
  var pillars = [];   // {x, gapY, gapH, passed, seed}
  var coins = [];     // {x, y, r, phase}
  var rings = [];     // {x, y, r, got}
  var particles = []; // puffs, sparks, confetti
  var floaters = [];  // floating score text {x, y, text, color, life, max}

  // The runway the flight starts from: a strip on the ground that scrolls
  // away with the world once the plane is airborne.
  var runway = { x: 0, w: 1500, gone: false };

  // The finish-line celebration at 50 points, once per flight — Challenge
  // mode only; Endless never finishes, it just flies on.
  var FINISH_SCORE = 50;
  var finishCelebrated = false;
  var finishX = -9999;
  var finishPassed = false;
  var finishTimer = 0;

  // The night-scene UFO: it only haunts the starry night. Touch it and it
  // beams the plane up to an alien bonus — never a crash.
  var ufo = { active: false, x: -9999, y: 120, cooldown: 2, phase: 0 };

  // The abduction: a big saucer sweeps in from the upper right, beams the
  // plane up, and a white flash carries the flight to the alien bonus.
  var abduct = { t: 0, ufoX: 0, ufoY: 0 };

  // The alien bonus: about 15 seconds of forgiving, coin-rich flight. The
  // canyon is frozen exactly where it was — its pickups and the plane's
  // position are stashed and put back when the bonus ends.
  var BONUS_SECONDS = 15;
  var bonus = { timeLeft: 0, spawnTimer: 0, coinsGot: 0, ringsGot: 0 };
  var bonusScore = 0; // points earned in the bonus, added on the way back
  var savedCoins = [], savedRings = [], savedPowerups = [];
  var savedCraftY = 0, savedCraftVy = 0, savedCraftTilt = 0;
  var flash = 0; // white fade overlay, 0..1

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
    if (mode === MODE.BONUS) {
      hudScene.textContent = 'Alien Bonus · ' + Math.max(0, Math.ceil(bonus.timeLeft)) + 's';
      return;
    }
    var name = scenery.name(scenery.index());
    // The "to go" countdown only makes sense in Challenge; Endless just
    // shows where the flight is.
    hudScene.textContent = playMode === 'endless' ? name :
      name + ' · ' + scenery.pointsToNext(score) + ' to go';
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
    // The finish line belongs to Challenge mode only; Endless flies past 50
    // without ever celebrating.
    if (playMode === 'challenge' && score >= FINISH_SCORE && !finishCelebrated && mode === MODE.PLAYING) {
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
    var pillar = { x: x, gapY: gapY, gapH: gh, passed: false, seed: Math.random() * 1000,
      baseY: gapY, driftAmp: 0, driftSpeed: 1, driftPhase: 0 };
    // Later pillars sometimes drift slowly up and down, so the gap is a
    // moving target — never fast, and never in the opening stretch.
    if (spawnCount >= 5 && Math.random() < 0.3) {
      pillar.driftAmp = rand(16, 34);
      pillar.driftSpeed = rand(0.7, 1.3);
      pillar.driftPhase = rand(0, 6.28);
    }
    pillars.push(pillar);

    // Every third pillar carries a golden target ring in the middle of its
    // gap instead of a coin: a clear target to thread, worth 2 points.
    if (spawnCount % 3 === 0) {
      rings.push({ x: x + PILLAR_W / 2, y: gapY, r: 34, got: false });
    } else if (spawnCount >= 3 && spawnCount % 5 === 0) {
      // Every fifth pillar hides a power-up in its gap: a shield that saves
      // the plane once, slow motion, or a coin magnet.
      var kinds = ['shield', 'slow', 'magnet'];
      powerups.push({
        x: x + PILLAR_W / 2, y: gapY,
        kind: kinds[Math.floor(Math.random() * kinds.length)],
        phase: Math.random() * 6.28
      });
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

    // Coin arc: five coins in a wide arc over the flight line between the
    // two pillars, for the pilot who likes to climb for a little extra.
    if (prev && Math.random() < 0.22) {
      var ax0 = prev.x + PILLAR_W + 60;
      var ax1 = x - 60;
      if (ax1 > ax0 + 80) {
        for (var ai = 0; ai < 5; ai++) {
          var at = ai / 4;
          coins.push({
            x: ax0 + (ax1 - ax0) * at,
            y: prev.gapY + (gapY - prev.gapY) * at - Math.sin(at * Math.PI) * 42,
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

  // A little golden starburst for coin and power-up pickups.
  function sparkle(x, y) {
    for (var i = 0; i < 7; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = 30 + Math.random() * 110;
      particles.push({
        x: x, y: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30,
        life: 0.55, max: 0.55, r: 2 + Math.random() * 2.5,
        kind: 'sparkle', color: '#ffd94d'
      });
    }
  }

  // A fast horizontal wind streak while a gust is blowing.
  function spawnStreak() {
    particles.push({
      x: W + 20, y: 30 + Math.random() * (PLAY_H - 60),
      vx: -520 - Math.random() * 160, vy: gust.dir * 40,
      life: 0.9, max: 0.9, r: 26 + Math.random() * 22, kind: 'streak'
    });
  }

  // Spends the shield if there is one: a blue burst, a grace period, and
  // the flight goes on. Returns true when a shield was spent.
  function spendShield() {
    if (!hasShield) return false;
    hasShield = false;
    invulnTimer = 1.4;
    audio.play('shield');
    addFloater(craft.x + 6, craft.y - 30, 'Shield saved you!', '#7db8ff');
    for (var i = 0; i < 18; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = 80 + Math.random() * 200;
      particles.push({
        x: craft.x, y: craft.y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.7, max: 0.7, r: 2 + Math.random() * 3,
        kind: 'sparkle', color: '#7db8ff'
      });
    }
    return true;
  }

  // ----- the UFO, the abduction and the alien bonus -----

  // The little night UFO was touched: a big saucer sweeps in from the upper
  // right, beams the plane up, and a white flash carries the flight away.
  // This is a treat, not a crash — nothing is lost.
  function beginAbduction() {
    mode = MODE.ABDUCT;
    abduct.t = 0;
    abduct.ufoX = W + 140;
    abduct.ufoY = 70;
    ufo.active = false;
    audio.play('abduct');
  }

  function updateAbduct(dt) {
    updateParticles(dt);
    updateFloaters(dt);
    abduct.t += dt;
    var t = abduct.t;
    var hoverX = craft.x, hoverY = 96;
    if (t < 1.2) {
      // The big saucer sweeps in from the upper right corner.
      var k = t / 1.2;
      abduct.ufoX = (W + 140) + (hoverX - (W + 140)) * k;
      abduct.ufoY = 70 + (hoverY - 70) * k;
    } else {
      abduct.ufoX = hoverX;
      abduct.ufoY = hoverY;
      // The beam lifts the plane gently toward the saucer.
      craft.y += (hoverY + 70 - craft.y) * Math.min(1, dt * 1.6);
      craft.vy = 0;
      craft.tilt *= 0.9;
      if (frame % 3 === 0) {
        particles.push({
          x: craft.x + (Math.random() - 0.5) * 40,
          y: craft.y + 10 + Math.random() * 20,
          vx: (Math.random() - 0.5) * 20, vy: -70 - Math.random() * 40,
          life: 0.7, max: 0.7, r: 2 + Math.random() * 2,
          kind: 'sparkle', color: '#a8ffb0'
        });
      }
    }
    if (t >= 3.0) {
      flash = Math.min(1, (t - 3.0) / 0.6);
      if (t >= 3.6) enterBonus();
    }
  }

  // The big saucer hovering over the plane, with its glowing tractor beam.
  function drawAbduction() {
    scenery.drawUfo(ctx, abduct.ufoX, abduct.ufoY, 2.2, frame);
    if (abduct.t > 1.2) {
      var a = Math.min(0.75, (abduct.t - 1.2) * 0.8);
      var topY = abduct.ufoY + 16 * 2.2;
      var grad = ctx.createLinearGradient(0, topY, 0, craft.y);
      grad.addColorStop(0, 'rgba(170,255,190,' + a.toFixed(3) + ')');
      grad.addColorStop(1, 'rgba(170,255,190,' + (a * 0.3).toFixed(3) + ')');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(abduct.ufoX - 12, topY);
      ctx.lineTo(abduct.ufoX + 12, topY);
      ctx.lineTo(craft.x + 34, craft.y + 6);
      ctx.lineTo(craft.x - 34, craft.y + 6);
      ctx.closePath();
      ctx.fill();
    }
  }

  // The flash carries the flight to the alien bonus: the canyon's pickups
  // and the plane's position are stashed, the world swaps to the alien sky,
  // and the plane starts fresh in the middle of it.
  function enterBonus() {
    savedCoins = coins;
    savedRings = rings;
    savedPowerups = powerups;
    coins = [];
    rings = [];
    powerups = [];
    savedCraftY = craft.y;
    savedCraftVy = craft.vy;
    savedCraftTilt = craft.tilt;
    bonus = { timeLeft: BONUS_SECONDS, spawnTimer: 0.4, coinsGot: 0, ringsGot: 0 };
    bonusScore = 0;
    mode = MODE.BONUS;
    flash = 1;
    craft.y = PLAY_H / 2;
    craft.vy = 0;
    craft.tilt = 0;
    audio.play('alien');
    sceneToast.textContent = 'Alien Bonus! Grab the coins!';
    sceneToast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { sceneToast.classList.remove('show'); }, 2300);
    updateSceneChip();
  }

  // A wave of coins in a gentle sine arc, sometimes with a ring to thread.
  function spawnBonusWave() {
    var baseY = rand(90, PLAY_H - 90);
    var x0 = W + 40;
    var n = 6;
    for (var i = 0; i < n; i++) {
      coins.push({
        x: x0 + i * 52,
        y: baseY + Math.sin(i / (n - 1) * Math.PI * 2) * 46,
        r: 11, phase: Math.random() * 6.28
      });
    }
    if (Math.random() < 0.45) {
      rings.push({ x: x0 + 160, y: baseY + rand(-40, 40), r: 34, got: false });
    }
  }

  function updateBonus(dt) {
    frame++;
    updateParticles(dt);
    updateFloaters(dt);
    bonus.timeLeft -= dt;
    if (flash > 0) flash = Math.max(0, flash - dt * 1.4);
    updateSceneChip();
    hudScore.textContent = score + bonusScore;

    bonus.spawnTimer -= dt;
    if (bonus.spawnTimer <= 0) {
      bonus.spawnTimer = 0.85;
      spawnBonusWave();
    }

    // The same gentle hold-to-climb feel, but the floor is a bounce, not a
    // crash — the bonus is for collecting, not for dying.
    var sp = 200;
    if (holding) {
      craft.vy += (HOLD_CLIMB - craft.vy) * Math.min(1, dt * 7);
    } else {
      craft.vy += GRAVITY * dt;
      if (craft.vy > MAX_FALL) craft.vy = MAX_FALL;
    }
    craft.y += craft.vy * dt;
    craft.tilt = clamp(craft.vy / 560, -0.38, 0.72);
    if (craft.y < craft.r) { craft.y = craft.r; craft.vy = 0; }
    if (craft.y + craft.r >= PLAY_H) {
      craft.y = PLAY_H - craft.r;
      craft.vy = -200;
    }
    if (frame % 5 === 0) {
      particles.push({
        x: craft.x - 22, y: craft.y + 6,
        vx: -90 - Math.random() * 40, vy: (Math.random() - 0.5) * 16,
        life: 0.5, max: 0.5, r: 2.5 + Math.random() * 2, kind: 'trail'
      });
    }

    for (var cn = coins.length - 1; cn >= 0; cn--) {
      var coin = coins[cn];
      coin.x -= sp * dt;
      if (coin.x < -30) { coins.splice(cn, 1); continue; }
      if (magnetTimer > 0) {
        var mdx = craft.x - coin.x, mdy = craft.y - coin.y;
        var md = Math.sqrt(mdx * mdx + mdy * mdy);
        if (md > 1 && md < 190) {
          coin.x += (mdx / md) * 260 * dt;
          coin.y += (mdy / md) * 260 * dt;
        }
      }
      var cdx = coin.x - craft.x, cdy = coin.y - craft.y;
      if (cdx * cdx + cdy * cdy < 32 * 32) {
        coins.splice(cn, 1);
        bonusScore += 1;
        bonus.coinsGot++;
        coinsGot++;
        audio.play('coin');
        addFloater(coin.x, coin.y - 18, '+1', '#ffd94d');
        sparkle(coin.x, coin.y);
      }
    }

    for (var ri = rings.length - 1; ri >= 0; ri--) {
      var ring = rings[ri];
      ring.x -= sp * dt;
      if (ring.x + ring.r < -30) { rings.splice(ri, 1); continue; }
      if (ring.got) continue;
      var rdx = ring.x - craft.x, rdy = ring.y - craft.y;
      if (rdx * rdx + rdy * rdy < 26 * 26) {
        ring.got = true;
        bonusScore += 3;
        bonus.ringsGot++;
        ringsGot++;
        audio.play('ring');
        addFloater(ring.x, ring.y - 26, 'Ring +3', '#7dd8a8');
        puff(ring.x, ring.y, 4);
      }
    }

    if (bonus.timeLeft <= 0) returnFromBonus();
  }

  // The bonus is over: the plane drops back into the canyon exactly where
  // it left, the bonus points join the score, and the flight goes on.
  function returnFromBonus() {
    var gained = bonusScore;
    coins = savedCoins;
    rings = savedRings;
    powerups = savedPowerups;
    craft.y = savedCraftY;
    craft.vy = savedCraftVy;
    craft.tilt = savedCraftTilt;
    mode = MODE.PLAYING;
    flash = 1;
    ufo.active = false;
    ufo.cooldown = 25; // don't get beamed again straight away
    addScore(gained);
    if (mode === MODE.PLAYING) {
      sceneToast.textContent = 'Back to the canyon · +' + gained + ' bonus';
      sceneToast.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { sceneToast.classList.remove('show'); }, 2300);
      updateSceneChip();
    }
  }

  // The white fade overlay for the abduction and bonus transitions.
  function drawFlash() {
    if (flash <= 0) return;
    ctx.fillStyle = 'rgba(255,255,255,' + flash.toFixed(3) + ')';
    ctx.fillRect(0, 0, W, H);
  }

  // ----- game flow -----

  function resetFlight() {
    craft.y = PLAY_H / 2;
    craft.vy = 0;
    craft.tilt = 0;
    pillars = [];
    coins = [];
    rings = [];
    powerups = [];
    hasShield = false;
    slowTimer = 0;
    magnetTimer = 0;
    invulnTimer = 0;
    bestCombo = 0;
    elapsed = 0;
    gust = { state: 'idle', timer: 9, dir: 1 };
    gustPush = 0;
    windChip.hidden = true;
    powerChips.innerHTML = '';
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
    ufo.active = false;
    ufo.cooldown = 2;
    abduct.t = 0;
    bonus.timeLeft = 0;
    bonus.spawnTimer = 0;
    bonus.coinsGot = 0;
    bonus.ringsGot = 0;
    bonusScore = 0;
    savedCoins = [];
    savedRings = [];
    savedPowerups = [];
    flash = 0;
    runway = { x: 0, w: 1500, gone: false };
    scenery.reset();
    hudScore.textContent = '0';
    updateSceneChip();
    spawnPillar(W + 180); // the first pillar waits a little way ahead
  }

  // Start a flight in `m` ('challenge' or 'endless'). With no argument the
  // flight restarts in the mode that was last flown.
  function startFlight(m) {
    playMode = m || lastMode;
    lastMode = playMode;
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
    for (var s = 0; s < 8; s++) {
      particles.push({
        x: craft.x + (Math.random() - 0.5) * 30,
        y: craft.y + (Math.random() - 0.5) * 20,
        vx: (Math.random() - 0.5) * 40, vy: -30 - Math.random() * 40,
        life: 1.1, max: 1.1, r: 5 + Math.random() * 5, kind: 'smoke'
      });
    }
    var isNew = score > best;
    if (isNew) best = score;
    hudBest.textContent = 'Best ' + best;
    finalScore.textContent = score;
    finalBest.textContent = 'Best ' + best;
    finalCoins.textContent = 'Coins collected: ' + coinsGot;
    finalRings.textContent = 'Rings flown: ' + ringsGot;
    finalCombo.textContent = 'Best combo ×' + bestCombo;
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

  el('startBtn').addEventListener('click', function () { audio.ensure(); startFlight('challenge'); });
  el('endlessBtn').addEventListener('click', function () { audio.ensure(); startFlight('endless'); });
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
    for (var w = powerups.length - 1; w >= 0; w--) {
      powerups[w].x -= sp * dt;
      if (powerups[w].x < -40) powerups.splice(w, 1);
    }
    if (!runway.gone) {
      runway.x -= sp * dt;
      if (runway.x + runway.w < 0) runway.gone = true;
    }
  }

  function update(dt) {
    frame++;
    // The abduction and the bonus run their own loops: the canyon is frozen
    // while the saucer does its work and while the plane is off-world.
    if (mode === MODE.ABDUCT) { updateAbduct(dt); return; }
    if (mode === MODE.BONUS) { updateBonus(dt); return; }
    scenery.update(dt, mode === MODE.PLAYING ? worldSpeed() : 0, W);
    updateParticles(dt);
    updateFloaters(dt);

    if (mode === MODE.FINISH) { updateFinish(dt); return; }
    if (flash > 0) flash = Math.max(0, flash - dt * 1.4);
    if (mode !== MODE.PLAYING) return;

    elapsed += dt;
    if (slowTimer > 0) slowTimer -= dt;
    if (magnetTimer > 0) magnetTimer -= dt;
    if (invulnTimer > 0) invulnTimer -= dt;

    // Wind gusts: a quiet spell, a short warning on the HUD, then a push
    // the pilot can feel and fly against. Never in the opening stretch.
    if (elapsed > 12) {
      if (gust.state === 'idle') {
        gust.timer -= dt;
        if (gust.timer <= 0) {
          gust.state = 'warn';
          gust.timer = 1.2;
          gust.dir = Math.random() < 0.5 ? -1 : 1;
          windChip.textContent = 'Wind soon ' + (gust.dir < 0 ? '↑' : '↓');
          windChip.hidden = false;
          audio.play('gustWarn');
        }
      } else if (gust.state === 'warn') {
        gust.timer -= dt;
        if (gust.timer <= 0) {
          gust.state = 'blow';
          gust.timer = rand(2.5, 3.5);
          gustPush = gust.dir * 55;
          windChip.textContent = 'Wind ' + (gust.dir < 0 ? '↑' : '↓');
        }
      } else {
        gust.timer -= dt;
        if (frame % 4 === 0) spawnStreak();
        if (gust.timer <= 0) {
          gust.state = 'idle';
          gust.timer = rand(9, 16);
          gustPush = 0;
          windChip.hidden = true;
        }
      }
    }

    // The night-scene UFO: it only haunts the starry night, riding in with
    // the world and leaning toward the plane's height, so an encounter is
    // likely but never forced. Touch it and it beams the plane up to an
    // alien bonus — never a crash.
    if (scenery.index() === 2) {
      if (!ufo.active) {
        ufo.cooldown -= dt;
        if (ufo.cooldown <= 0) {
          ufo.active = true;
          ufo.x = craft.x + 420;
          ufo.y = clamp(craft.y + rand(-60, 60), 80, 480);
          ufo.phase = Math.random() * 6.28;
        }
      } else {
        ufo.x -= worldSpeed() * dt;
        ufo.y += (craft.y - ufo.y) * Math.min(1, dt * 1.0);
        ufo.y = clamp(ufo.y, 70, 480);
        if (ufo.x < -90) {
          ufo.active = false;
          ufo.cooldown = rand(4, 8);
        } else {
          var udx = ufo.x - craft.x, udy = ufo.y - craft.y;
          if (udx * udx + udy * udy < 55 * 55) beginAbduction();
        }
      }
    } else if (ufo.active) {
      ufo.active = false;
      ufo.cooldown = 2;
    }

    // Slow motion eases the whole world down to a little over half speed.
    var sp = worldSpeed() * (slowTimer > 0 ? 0.55 : 1);

    // Flight physics: holding eases the climb toward a steady rise, letting
    // go lets gravity pull down gently to a capped fall. Both ways ease in,
    // so the plane never jerks up or nosedives.
    if (holding) {
      craft.vy += (HOLD_CLIMB - craft.vy) * Math.min(1, dt * 7);
    } else {
      craft.vy += GRAVITY * dt;
      if (craft.vy > MAX_FALL) craft.vy = MAX_FALL;
    }
    craft.y += (craft.vy + gustPush) * dt;
    craft.tilt = clamp(craft.vy / 560, -0.38, 0.72);

    if (frame % 5 === 0) {
      particles.push({
        x: craft.x - 22, y: craft.y + 6,
        vx: -90 - Math.random() * 40, vy: (Math.random() - 0.5) * 16,
        life: 0.5, max: 0.5, r: 2.5 + Math.random() * 2, kind: 'trail'
      });
    }

    // Faint speed lines once the flight is properly fast.
    if (sp > 210 && frame % 3 === 0 && Math.random() < 0.6) {
      particles.push({
        x: W + 20, y: 40 + Math.random() * (PLAY_H - 80),
        vx: -sp * 2.2, vy: 0,
        life: 0.5, max: 0.5, r: 18 + Math.random() * 22, kind: 'speedline'
      });
    }

    // Takeoff dust: soft puffs rising off the strip behind the plane while
    // it is still leaving Runway 27.
    if (!runway.gone && elapsed < 2.5 && frame % 4 === 0) {
      particles.push({
        x: craft.x - 40 - Math.random() * 30, y: PLAY_H - 6 + Math.random() * 6,
        vx: -40 - Math.random() * 40, vy: -14 - Math.random() * 18,
        life: 0.9, max: 0.9, r: 4 + Math.random() * 4, kind: 'dust'
      });
    }

    // Pillars move, drift, get passed and get spawned.
    for (var n = pillars.length - 1; n >= 0; n--) {
      var pillar = pillars[n];
      if (pillar.driftAmp) {
        pillar.gapY = pillar.baseY +
          Math.sin(elapsed * 1.4 * pillar.driftSpeed + pillar.driftPhase) * pillar.driftAmp;
      }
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

    // The runway scrolls away with the world once the plane is airborne.
    if (!runway.gone) {
      runway.x -= sp * dt;
      if (runway.x + runway.w < 0) runway.gone = true;
    }

    // Coins drift with the world and get collected on touch.
    for (var cn = coins.length - 1; cn >= 0; cn--) {
      var coin = coins[cn];
      coin.x -= sp * dt;
      if (coin.x < -30) { coins.splice(cn, 1); continue; }
      // The magnet pulls nearby coins toward the plane.
      if (magnetTimer > 0) {
        var mdx = craft.x - coin.x, mdy = craft.y - coin.y;
        var md = Math.sqrt(mdx * mdx + mdy * mdy);
        if (md > 1 && md < 190) {
          coin.x += (mdx / md) * 260 * dt;
          coin.y += (mdy / md) * 260 * dt;
        }
      }
      if (coinInsideRock(coin)) { coins.splice(cn, 1); continue; }
      var cdx = coin.x - craft.x, cdy = coin.y - craft.y;
      if (cdx * cdx + cdy * cdy < 32 * 32) {
        coins.splice(cn, 1);
        coinsGot++;
        combo = comboTimer > 0 ? combo + 1 : 1;
        comboTimer = 2.2;
        if (combo > bestCombo) bestCombo = combo;
        addScore(1);
        audio.play('coin');
        addFloater(coin.x, coin.y - 18, combo >= 3 ? 'Combo ×' + combo : '+1', '#ffd94d');
        puff(coin.x, coin.y, 2);
        sparkle(coin.x, coin.y);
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

    // Power-ups drift with the world and switch on when touched.
    for (var pi = powerups.length - 1; pi >= 0; pi--) {
      var pow = powerups[pi];
      pow.x -= sp * dt;
      if (pow.x < -40) { powerups.splice(pi, 1); continue; }
      var pdx = pow.x - craft.x, pdy = pow.y - craft.y;
      if (pdx * pdx + pdy * pdy < 34 * 34) {
        powerups.splice(pi, 1);
        if (pow.kind === 'shield') {
          hasShield = true;
          addFloater(pow.x, pow.y - 22, 'Shield!', '#7db8ff');
        } else if (pow.kind === 'slow') {
          slowTimer = 6;
          addFloater(pow.x, pow.y - 22, 'Slow motion!', '#c9a7ff');
        } else {
          magnetTimer = 8;
          addFloater(pow.x, pow.y - 22, 'Coin magnet!', '#ff9d5c');
        }
        addScore(1);
        audio.play('powerup');
        sparkle(pow.x, pow.y);
      }
    }

    // Ceiling clamps and clears upward speed; the ground and pillars end it —
    // unless the shield is up, in which case it spends itself and the plane
    // flies on with a short grace period.
    if (craft.y < craft.r) { craft.y = craft.r; craft.vy = 0; }
    if (craft.y + craft.r >= PLAY_H) {
      craft.y = PLAY_H - craft.r;
      if (invulnTimer > 0) {
        craft.vy = -260;
      } else if (spendShield()) {
        craft.vy = -260;
      } else {
        endFlight();
        return;
      }
    }
    if (invulnTimer <= 0) {
      for (var q = 0; q < pillars.length; q++) {
        if (pillarHits(pillars[q])) {
          if (spendShield()) break;
          endFlight();
          return;
        }
      }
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
  // Active power-ups show as little chips beside the instruments.
  function updateInstruments() {
    var alt = Math.max(0, Math.round((PLAY_H - craft.y) * 3));
    var spd = Math.round(worldSpeed() * 0.35);
    var hdg = Math.round(90 + craft.vy / 12);
    if (hdg < 0) hdg += 360;
    if (hdg > 359) hdg -= 360;
    instAlt.textContent = alt;
    instSpd.textContent = spd;
    instHdg.textContent = ('00' + hdg).slice(-3);
    var chips = [];
    if (hasShield) chips.push('SHIELD');
    if (slowTimer > 0) chips.push('SLOW ' + Math.ceil(slowTimer) + 's');
    if (magnetTimer > 0) chips.push('MAGNET ' + Math.ceil(magnetTimer) + 's');
    powerChips.innerHTML = chips.map(function (c) {
      return '<span class="chip">' + c + '</span>';
    }).join('');
  }

  // ----- drawing -----

  function draw() {
    if (mode === MODE.BONUS) {
      scenery.drawAlien(ctx, W, H, GROUND_H, frame);
      for (var g = 0; g < rings.length; g++) drawRing(rings[g]);
      for (var ci = 0; ci < coins.length; ci++) drawCoin(coins[ci]);
      drawParticles();
      drawCraft();
      drawFloaters();
      drawFlash();
      return;
    }
    scenery.draw(ctx, W, H, GROUND_H, frame);
    drawRunway();
    for (var n = 0; n < pillars.length; n++) drawPillar(pillars[n]);
    for (var g2 = 0; g2 < rings.length; g2++) drawRing(rings[g2]);
    for (var ci2 = 0; ci2 < coins.length; ci2++) drawCoin(coins[ci2]);
    for (var pw = 0; pw < powerups.length; pw++) drawPowerup(powerups[pw]);
    if (ufo.active && mode === MODE.PLAYING) {
      scenery.drawUfo(ctx, ufo.x, ufo.y + Math.sin(frame * 0.05 + ufo.phase) * 4, 1, frame);
    }
    if (mode === MODE.FINISH) drawFinishLine();
    drawParticles();
    drawCraft();
    drawFloaters();
    if (mode === MODE.ABDUCT) drawAbduction();
    drawFlash();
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
    // A few darker asphalt patches so the strip isn't one flat grey.
    ctx.fillStyle = 'rgba(0,0,0,.07)';
    for (var pk = 0; pk < 5; pk++) {
      var pkx = runway.x + 90 + pk * 280;
      if (pkx + 70 > x0 && pkx < x1) {
        ctx.fillRect(Math.max(x0, pkx), stripY + 8, Math.min(70, x1 - Math.max(x0, pkx)), 12);
      }
    }
    // White edge lines along both sides of the strip.
    ctx.fillStyle = 'rgba(244,246,247,.85)';
    ctx.fillRect(x0, stripY + 3, x1 - x0, 3);
    ctx.fillRect(x0, stripY + stripH - 6, x1 - x0, 3);
    // Threshold bars (piano keys) near the start of the runway.
    var thX = runway.x + 18;
    for (var tb = 0; tb < 4; tb++) {
      var bx = thX + tb * 12;
      if (bx > x0 && bx + 8 < x1) ctx.fillRect(bx, stripY + 10, 8, stripH - 20);
    }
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

  // A rock pillar: a jagged, gently bulging outline filled with a sideways
  // gradient, then — clipped to that outline — wavy strata bands, a sunlit
  // left edge, a shaded right edge and a couple of cracks, so the rock reads
  // as layered stone rather than a flat shape. The moss (snow on the snowy
  // peaks) on the gap-facing end has a wavy drift edge.
  function rockRect(x, y, w, h, seed, isTop) {
    if (h <= 0) return;
    var steps = Math.max(2, Math.floor(h / 46));
    function lx(i) {
      return x + jag(seed, i) + Math.sin((i / steps) * Math.PI * 1.4 + seed * 0.7) * 5;
    }
    function rx(j) {
      return x + w - jag(seed + 9, j) - Math.sin((j / steps) * Math.PI * 1.3 + seed) * 5;
    }
    ctx.beginPath();
    ctx.moveTo(lx(0), y);
    for (var i = 1; i <= steps; i++) ctx.lineTo(lx(i), y + (h / steps) * i);
    for (var j = steps; j >= 0; j--) ctx.lineTo(rx(j), y + (h / steps) * j);
    ctx.closePath();
    var grad = ctx.createLinearGradient(x, 0, x + w, 0);
    grad.addColorStop(0, scenery.color('rockA'));
    grad.addColorStop(0.5, scenery.color('rockB'));
    grad.addColorStop(1, scenery.color('rockC'));
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.save();
    ctx.clip();
    // Strata: a darker band below each wavy band line.
    ctx.strokeStyle = scenery.color('rockLine');
    ctx.lineWidth = 2;
    for (var t = 0; t < 3; t++) {
      var ty = y + ((t + 1) / 4) * h;
      ctx.fillStyle = scenery.color('rockA', 0.28);
      ctx.fillRect(x, ty, w, 12);
      ctx.beginPath();
      ctx.moveTo(x, ty + jag(seed, t * 3) * 0.5 - 3);
      ctx.lineTo(x + w, ty + jag(seed + 3, t) * 0.5 - 3);
      ctx.stroke();
    }
    // Sunlit left edge, shaded right edge.
    var hl = ctx.createLinearGradient(x, 0, x + 16, 0);
    hl.addColorStop(0, 'rgba(255,255,255,.20)');
    hl.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = hl;
    ctx.fillRect(x, y, 16, h);
    var sh = ctx.createLinearGradient(x + w - 20, 0, x + w, 0);
    sh.addColorStop(0, 'rgba(0,0,0,0)');
    sh.addColorStop(1, 'rgba(0,0,0,.20)');
    ctx.fillStyle = sh;
    ctx.fillRect(x + w - 20, y, 20, h);
    // A couple of short cracks.
    ctx.strokeStyle = scenery.color('rockLine', 0.7);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    var cy1 = y + h * 0.3, cy2 = y + h * 0.68;
    ctx.moveTo(x + 12 + jag(seed, 11), cy1);
    ctx.lineTo(x + 30 + jag(seed, 12), cy1 + 16);
    ctx.moveTo(x + w - 16 - jag(seed, 13), cy2);
    ctx.lineTo(x + w - 34 - jag(seed, 14), cy2 + 14);
    ctx.stroke();
    ctx.restore();
    // Moss on the gap-facing end (snow on the snowy peaks), wavy edge.
    ctx.fillStyle = scenery.color('moss');
    ctx.beginPath();
    if (isTop) {
      ctx.moveTo(x + 2, y + h);
      ctx.lineTo(x + w - 2, y + h);
      ctx.lineTo(x + w - 2, y + h - 7);
      for (var kx = Math.floor((w - 2) / 8); kx >= 0; kx--) {
        ctx.lineTo(x + 2 + kx * 8, y + h - 7 - jag(seed, kx + 20) * 0.6);
      }
      ctx.closePath();
    } else {
      ctx.moveTo(x + 2, y);
      ctx.lineTo(x + w - 2, y);
      ctx.lineTo(x + w - 2, y + 7);
      for (var kx2 = Math.floor((w - 2) / 8); kx2 >= 0; kx2--) {
        ctx.lineTo(x + 2 + kx2 * 8, y + 7 + jag(seed, kx2 + 20) * 0.6);
      }
      ctx.closePath();
    }
    ctx.fill();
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

  // A power-up orb: a glowing coloured bubble with a white glyph inside.
  // Shield is a shield, slow motion a clock, magnet a horseshoe magnet.
  function drawPowerup(pow) {
    var bob = Math.sin(frame * 0.08 + pow.phase) * 2.5;
    var pulse = 1 + 0.06 * Math.sin(frame * 0.1 + pow.phase);
    var col = pow.kind === 'shield' ? '#4d8fd9' : (pow.kind === 'slow' ? '#9b7ede' : '#e86a4a');
    ctx.save();
    ctx.translate(pow.x, pow.y + bob);
    ctx.scale(pulse, pulse);
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = '#ffffff';
    ctx.lineWidth = 2;
    if (pow.kind === 'shield') {
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(6, -5);
      ctx.lineTo(6, 1);
      ctx.quadraticCurveTo(6, 6, 0, 9);
      ctx.quadraticCurveTo(-6, 6, -6, 1);
      ctx.lineTo(-6, -5);
      ctx.closePath();
      ctx.stroke();
    } else if (pow.kind === 'slow') {
      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -5);
      ctx.moveTo(0, 0);
      ctx.lineTo(4, 2);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(0, -1, 7, Math.PI, 0, false);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-7, -1);
      ctx.lineTo(-7, 4);
      ctx.moveTo(7, -1);
      ctx.lineTo(7, 4);
      ctx.stroke();
    }
    ctx.restore();
  }

  // The finish line: a black-and-white chequered band with a pole, floor to
  // sky, plus bunting strung from the pole and a little checkered flag
  // waving at the top, so crossing it feels like a celebration.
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
    // Bunting: a sagging string from the pole top with triangle flags.
    var bx0 = finishX + bw + 2, by0 = 14;
    var bx1 = Math.min(W, finishX + bw + 260), by1 = 64;
    ctx.strokeStyle = 'rgba(32,38,43,.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx0, by0);
    ctx.quadraticCurveTo((bx0 + bx1) / 2, by1 + 26, bx1, by1);
    ctx.stroke();
    var nFlags = 7;
    for (var f = 0; f < nFlags; f++) {
      var t = (f + 0.5) / nFlags;
      var fx = bx0 + (bx1 - bx0) * t;
      var fy = (1 - t) * (1 - t) * by0 + 2 * (1 - t) * t * (by1 + 26) + t * t * by1;
      ctx.fillStyle = CONF_COLORS[f % CONF_COLORS.length];
      ctx.beginPath();
      ctx.moveTo(fx - 7, fy);
      ctx.lineTo(fx + 7, fy);
      ctx.lineTo(fx, fy + 12);
      ctx.closePath();
      ctx.fill();
    }
    // A small checkered flag waving at the top of the pole.
    var wave = Math.sin(frame * 0.15) * 3;
    ctx.save();
    ctx.translate(finishX + bw + 4, 6);
    for (var fr = 0; fr < 3; fr++) {
      for (var fc = 0; fc < 4; fc++) {
        ctx.fillStyle = (fr + fc) % 2 === 0 ? '#20262b' : '#f4f6f7';
        ctx.fillRect(fc * 7, fr * 7 + (fc % 2 === 0 ? wave * 0.4 : -wave * 0.4), 7, 7);
      }
    }
    ctx.restore();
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
      } else if (p.kind === 'streak') {
        // A fast wind streak: a short horizontal white line.
        ctx.strokeStyle = 'rgba(255,255,255,' + (a * 0.55) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(p.x - p.r, p.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      } else if (p.kind === 'sparkle') {
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color || '#ffd94d';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      } else if (p.kind === 'smoke') {
        ctx.fillStyle = 'rgba(120,130,140,' + (a * 0.45) + ')';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * (1 + (1 - a) * 1.6), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'trail') {
        ctx.fillStyle = 'rgba(255,255,255,' + (a * 0.35) + ')';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'speedline') {
        // A faint horizontal line rushing past at high speed.
        ctx.strokeStyle = 'rgba(255,255,255,' + (a * 0.35) + ')';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(p.x - p.r, p.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      } else if (p.kind === 'dust') {
        // Takeoff dust: a soft tan puff that grows as it fades.
        ctx.fillStyle = 'rgba(198,178,148,' + (a * 0.45) + ')';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * (1 + (1 - a) * 1.8), 0, Math.PI * 2);
        ctx.fill();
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
    // A soft shadow on the ground that grows as the plane comes down low.
    var groundGap = PLAY_H - craft.y;
    if (groundGap < 200) {
      var shA = 0.22 * (1 - groundGap / 200);
      var shW = Math.max(14, 34 * (1 - groundGap / 400));
      ctx.fillStyle = 'rgba(20,40,55,' + shA.toFixed(3) + ')';
      ctx.beginPath();
      ctx.ellipse(craft.x, PLAY_H - 4, shW, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.save();
    ctx.translate(craft.x, craft.y);
    ctx.rotate(craft.tilt * 0.7);
    // Shield bubble, drawn under the plane so the plane stays crisp.
    if (hasShield) {
      ctx.globalAlpha = 0.5 + 0.2 * Math.sin(frame * 0.12);
      ctx.strokeStyle = '#7db8ff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 31, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(125,184,255,.10)';
      ctx.beginPath();
      ctx.arc(0, 0, 31, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    // Tail fin.
    ctx.fillStyle = '#d94f30';
    ctx.beginPath();
    ctx.moveTo(-14, -2);
    ctx.lineTo(-24, -13);
    ctx.lineTo(-19, 0);
    ctx.lineTo(-24, 10);
    ctx.closePath();
    ctx.fill();
    // White tail light, plus red and green navigation lights with a soft
    // halo: red on the tail fin, green on the wingtip.
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-24, 0, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,80,80,.3)';
    ctx.beginPath();
    ctx.arc(-21, -10, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff4d4d';
    ctx.beginPath();
    ctx.arc(-21, -10, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(90,220,120,.3)';
    ctx.beginPath();
    ctx.arc(9, 15, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4fd66a';
    ctx.beginPath();
    ctx.arc(9, 15, 2, 0, Math.PI * 2);
    ctx.fill();
    // Fuselage.
    var body = ctx.createLinearGradient(0, -12, 0, 12);
    body.addColorStop(0, '#fdfdfd');
    body.addColorStop(1, '#cfd8de');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(0, 0, 24, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    // Red cheatline along the fuselage.
    ctx.fillStyle = '#e4572e';
    ctx.fillRect(-20, 2, 38, 3);
    // A thin highlight along the top of the fuselage.
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, 20, 8.5, 0, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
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
    // Blinking red beacon on top of the fuselage.
    ctx.globalAlpha = (frame % 44 < 22) ? 1 : 0.2;
    ctx.fillStyle = '#ff4d4d';
    ctx.beginPath();
    ctx.arc(0, -12, 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    // Spinning nose propeller: a soft blur disc (two faint ellipses) plus
    // two blades.
    var spin = frame * 0.9;
    ctx.fillStyle = 'rgba(55,66,74,.08)';
    ctx.beginPath();
    ctx.ellipse(24, 0, 4.5, 13.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(55,66,74,.14)';
    ctx.beginPath();
    ctx.ellipse(24, 0, 3.5, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#37424a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    var bx = Math.cos(spin) * 12, by = Math.sin(spin) * 12;
    ctx.moveTo(24 - bx, -by);
    ctx.lineTo(24 + bx, by);
    ctx.stroke();
    ctx.fillStyle = '#37424a';
    ctx.beginPath();
    ctx.arc(24, 0, 3.4, 0, Math.PI * 2);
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
      playMode: playMode,
      scene: scenery.name(scenery.index()),
      craftX: Math.round(craft.x),
      craftY: Math.round(craft.y),
      nextGapY: next ? Math.round(next.gapY) : null,
      nextGapX: next ? Math.round(next.x + PILLAR_W / 2) : null,
      wind: Math.round(gustPush),
      shield: hasShield,
      ufo: ufo.active,
      abduct: mode === MODE.ABDUCT,
      bonus: mode === MODE.BONUS,
      bonusTime: mode === MODE.BONUS ? Math.ceil(bonus.timeLeft) : null,
      bonusScore: bonusScore,
      over: !overOverlay.hidden,
      finish: !finishOverlay.hidden,
      ready: !startOverlay.hidden
    };
  };

  // Test hooks for automated play-testing: start a mode, or force the UFO
  // abduction. They change nothing the player cannot already do.
  window.__canyonFlightDebug = {
    start: function (m) {
      if (mode === MODE.READY || mode === MODE.OVER) startFlight(m);
    },
    triggerUfo: function () {
      if (mode === MODE.PLAYING) beginAbduction();
    },
    state: function () { return window.__canyonFlightProbe(); }
  };

  resetFlight();
  hudBest.textContent = 'Best ' + best;
  requestAnimationFrame(loop);
})();
