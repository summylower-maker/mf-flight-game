// Canyon Flight — sound effects.
//
// Every sound is synthesized live with the Web Audio API. There are no audio
// files, no network requests, and nothing to download: the game stays fully
// offline. This module owns the audio context and every named effect the game
// plays. The game itself decides when each one fires.

(function () {
  'use strict';

  var ctx = null;
  var enabled = true;

  function ensure() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ctx = new AC();
    }
    if (ctx && ctx.state === 'suspended') ctx.resume();
  }

  // One short synthesized note. `slideTo` glides the pitch upward or down.
  function tone(freq, dur, type, vol, slideTo) {
    if (!enabled || !ctx) return;
    var now = ctx.currentTime;
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
    gain.gain.setValueAtTime(vol || 0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur);
  }

  // A little helper for two-note chimes: play `first` now, `second` after `gap` ms.
  function chime(first, second, gap, type, vol) {
    tone(first, 0.09, type, vol);
    setTimeout(function () { tone(second, 0.12, type, vol); }, gap);
  }

  var sounds = {
    flap: function () { tone(520, 0.09, 'triangle', 0.08, 760); },
    point: function () { chime(880, 1320, 70, 'sine', 0.12); },
    scenery: function () { chime(660, 990, 110, 'sine', 0.1); },
    coin: function () { chime(1318, 1760, 55, 'sine', 0.11); },
    ring: function () { chime(1046, 1568, 80, 'triangle', 0.12); },
    nearMiss: function () { tone(340, 0.14, 'triangle', 0.1, 620); },
    crash: function () { tone(220, 0.35, 'sawtooth', 0.14, 60); },
    fanfare: function () {
      var notes = [523, 659, 784, 1046];
      for (var i = 0; i < notes.length; i++) {
        (function (freq, delay) {
          setTimeout(function () { tone(freq, 0.22, 'triangle', 0.12); }, delay);
        })(notes[i], i * 110);
      }
    }
  };

  window.CF = window.CF || {};
  window.CF.audio = {
    ensure: ensure,
    isOn: function () { return enabled; },
    setOn: function (on) {
      enabled = !!on;
      if (enabled) ensure();
    },
    play: function (name) {
      var fn = sounds[name];
      if (fn) fn();
    }
  };
})();
