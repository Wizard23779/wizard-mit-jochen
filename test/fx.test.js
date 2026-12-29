'use strict';
// Effekt-Ketten-Test (Regression v102): In v102 fiel die Deklaration
// „let fxSpread = 1“ dem Spotlight-Rauswurf zum Opfer. Weil app.js im
// Strict Mode läuft, warf danach JEDE Effekt-Auslösung einen
// ReferenceError – keine Karten-Effekte und keine Effekt-Sounds, bei
// keinem Spieler, weder im normalen Spiel noch im Test-Spiel. Die
// alten Tests prüften nur Marker im Code und haben das nicht gesehen.
// Dieser Test lädt die echte Effekt-/Sound-Kette aus app.js in eine
// VM (Strict Mode, DOM-/Audio-Stubs) und spielt echte Züge durch:
// Bot spielt Weltenfresser, Dennis spielt Bluttrinker, Bot spielt
// Roten Magier, dazu der Solo-Test-Tisch. Nachgewiesen wird, dass
// Partikel erzeugt werden, die FX-Ebene angelegt wird und Audio
// startet – ohne einen einzigen unbehandelten Fehler.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CARDS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'cards.json'), 'utf8'));

// Statischer Schutz: fxSpread muss deklariert sein (v102-Regression).
assert.ok(/(?:let|var|const)\s+fxSpread\s*=/.test(appJs),
  'fxSpread ist nicht deklariert – Strict-Mode-ReferenceError killt alle Effekte (v102-Bug)');
console.log('OK FX: fxSpread ist deklariert');

const startIdx = appJs.indexOf('function sfxReady()');
const endIdx = appJs.indexOf('// Tasten-/Klick-Töne');
assert.ok(startIdx > 0 && endIdx > startIdx, 'FX-Region in app.js nicht gefunden');
const region = appJs.slice(startIdx, endIdx);

// ---------- DOM-Stubs ----------
function makeCtx() {
  const grad = { addColorStop() {} };
  const target = {};
  return new Proxy(target, {
    get(t, k) {
      if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => grad;
      if (typeof t[k] !== 'undefined') return t[k];
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}
function makeEl(tag) {
  const el = {
    tag, children: [], isConnected: true, style: { setProperty() {} },
    classList: { _s: new Set(), add(...c) { c.forEach(x => this._s.add(x)); }, remove(...c) { c.forEach(x => this._s.delete(x)); }, contains(c) { return this._s.has(c); }, toggle() {} },
    appendChild(c) { this.children.push(c); return c; },
    remove() { this.removed = true; },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    getBoundingClientRect() { return { left: 300, top: 380, width: 84, height: 117, right: 384, bottom: 497 }; },
    setAttribute() {}, addEventListener() {},
  };
  if (tag === 'canvas') { el.width = 0; el.height = 0; el.getContext = () => makeCtx(); }
  return el;
}
const documentStub = {
  body: makeEl('body'), visibilityState: 'visible',
  createElement: t => makeEl(t),
  querySelector(sel) { return (sel.includes('seat-card') || sel === '.table') ? makeEl('div') : null; },
  querySelectorAll() { return []; },
  addEventListener() {},
};

// ---------- Audio-Stubs ----------
const audio = { oscStarts: 0, srcStarts: 0 };
function param() { return { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {} }; }
class FakeAC {
  constructor() { this.currentTime = 0; this.sampleRate = 44100; this.state = 'running'; this.destination = {}; }
  createGain() { return { gain: param(), connect() {}, disconnect() {} }; }
  createOscillator() { return { type: '', frequency: param(), connect() {}, start() { audio.oscStarts++; }, stop() {} }; }
  createBufferSource() { return { buffer: null, loop: false, connect() {}, start() { audio.srcStarts++; }, stop() {} }; }
  createBiquadFilter() { return { type: '', Q: param(), frequency: param(), gain: param(), connect() {} }; }
  createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
  resume() { return Promise.resolve(); }
}

// ---------- VM mit Strict Mode (wie app.js) ----------
const errors = [];
let rafQueue = [];
function pumpFrames(n) {
  for (let i = 0; i < n; i++) {
    const q = rafQueue; rafQueue = [];
    q.forEach(cb => { try { cb(1000 + i * 16); } catch (e) { errors.push('rAF: ' + e.message); } });
  }
}
const safeSetTimeout = (fn, ms, ...a) => setTimeout(() => { try { fn(...a); } catch (e) { errors.push('timer: ' + e.message); } }, ms);
const prelude = `'use strict';
let audioCtx = new (window.AudioContext)();
let sfxMaster = audioCtx.createGain(); sfxMaster.connect(audioCtx.destination);
let noiseBuffer = null;
let state = null;
function getOptions() { return { sfx: true, sfxVolume: 45, music: true, musicVolume: 25, reduceMotion: false, name: 'T' }; }
function motionReduced() { return getOptions().reduceMotion; }
function cardImg(id) { return '/cards/' + id + '.webp'; }
function esc(s) { return String(s); }
const CARDS = ${JSON.stringify(CARDS)};
`;
const ctx = {
  console, setTimeout: safeSetTimeout, clearTimeout, setInterval, clearInterval,
  innerWidth: 400, innerHeight: 800,
  document: documentStub,
  requestAnimationFrame: cb => { rafQueue.push(cb); return rafQueue.length; },
  cancelAnimationFrame: () => {},
  Math, JSON, Object, Array, Set, Map, Promise, Error, Number, String, Boolean, parseInt, parseFloat, isNaN,
};
ctx.window = { addEventListener() {}, matchMedia: () => ({ matches: false }), devicePixelRatio: 1, AudioContext: FakeAC, innerWidth: 400, innerHeight: 800 };
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(prelude + '\n' + region + `
; this.__api = { observeAudioState, observeFxState, sfxOwnCard,
  setState: (s) => { state = s; },
  fxParts: () => fxParts.length,
  fxLayerChildren: () => (fxLayer ? fxLayer.children.length : -1) };`, ctx, { filename: 'app-fx-region.js' });
const api = ctx.__api;
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  // --- Normales Spiel (4 Spieler): Bot spielt Weltenfresser ---
  const base = { id: 'tbl-norm', mySeat: 0, round: 2, trump: 'rot', phase: 'playing', trick: [], lastTrick: null };
  api.setState(base); api.observeAudioState(base); api.observeFxState(base);
  const s1 = { ...base, version: 5, trick: [{ seat: 2, cardId: 'sonder-drache' }] };
  api.setState(s1); api.observeAudioState(s1); api.observeFxState(s1);
  await sleep(200); pumpFrames(5);
  assert.ok(api.fxLayerChildren() > 0, 'Bot-Weltenfresser: FX-Ebene wurde nicht angelegt');
  assert.ok(api.fxParts() > 0, 'Bot-Weltenfresser: keine Effekt-Partikel erzeugt');
  assert.ok(audio.oscStarts + audio.srcStarts > 0, 'Bot-Weltenfresser: kein Effekt-Sound gestartet');
  console.log('OK FX: Bot-Weltenfresser im normalen Spiel löst Effekt + Sound aus');

  // --- Eigene Karte: Bluttrinker ---
  const partsBefore = api.fxParts();
  const s2 = { ...base, version: 6, trick: [{ seat: 2, cardId: 'sonder-drache' }, { seat: 0, cardId: 'sonder-bluttrinker' }] };
  api.setState(s2); api.observeAudioState(s2); api.observeFxState(s2);
  await sleep(200); pumpFrames(5);
  assert.ok(api.fxParts() > partsBefore, 'Eigener Bluttrinker: keine neuen Effekt-Partikel');
  console.log('OK FX: Eigener Bluttrinker löst Effekt aus');

  // --- Bot spielt Roten Magier (Farb-Sound + Flammen) ---
  const oscBefore = audio.oscStarts;
  const s3 = { ...base, version: 7, trick: [{ seat: 1, cardId: 'rot-zauberer' }] };
  api.setState(s3); api.observeAudioState(s3); api.observeFxState(s3);
  await sleep(250); pumpFrames(5);
  assert.ok(audio.oscStarts > oscBefore, 'Roter Magier: kein Magier-Sound gestartet');
  assert.ok(api.fxParts() > 0, 'Roter Magier: keine Effekt-Partikel');
  console.log('OK FX: Roter Magier löst Effekt + Farb-Sound aus');

  // --- Test-Spiel (Solo, Runde 18): eigene Karte ---
  const solo = { id: 'tbl-fxtest', mySeat: 0, round: 18, trump: 'rot', phase: 'playing', trick: [], lastTrick: null, fxTest: true };
  api.setState(solo); api.observeAudioState(solo); api.observeFxState(solo);
  const partsSolo = api.fxParts();
  const s4 = { ...solo, version: 3, phase: 'trickPause', trick: [{ seat: 0, cardId: 'sonder-drache' }] };
  api.setState(s4); api.observeAudioState(s4); api.observeFxState(s4);
  await sleep(200); pumpFrames(5);
  assert.ok(api.fxParts() > partsSolo, 'Test-Spiel: eigene Karte ohne Effekt-Partikel');
  console.log('OK FX: Test-Spiel (Solo) – eigene Karte löst Effekt aus');

  assert.deepStrictEqual(errors, [], 'Unerwartete Fehler in der Effekt-Kette: ' + errors.join(' | '));
  console.log('OK FX: komplette Effekt-Kette fehlerfrei (Strict Mode)');
  process.exit(0);
})().catch(e => { console.error('FEHLER FX-Test:', e.message); process.exit(1); });
