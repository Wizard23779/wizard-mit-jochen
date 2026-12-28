'use strict';
// Eigenständiger Shadowtrick-Server: nur Node-Standardbibliothek (+ optional qrcode).
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const E = require('./engine');
const R = require('./ranking');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const tables = new Map();
let QRCode = null;
try { QRCode = require('qrcode'); } catch { /* QR optional, Link geht immer */ }

const MIME = { '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.css':'text/css',
  '.json':'application/json', '.webmanifest':'application/manifest+json', '.png':'image/png',
  '.webp':'image/webp', '.svg':'image/svg+xml', '.ico':'image/x-icon' };

function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control':'no-store' });
  res.end(body);
}
function json(res, code, obj) { send(res, code, JSON.stringify(obj)); }
function readBody(req) {
  return new Promise(resolve => {
    let d = ''; req.on('data', c => { d += c; if (d.length > 1e5) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(d || '{}')); } catch { resolve({}); } });
  });
}
const token = () => crypto.randomBytes(16).toString('hex');
function seatOf(t, tok) {
  if (!tok) return null;
  const p = t.players.find(p => (p.token && p.token === tok) || (p.tokens || []).includes(tok));
  return p ? p.seat : null;
}
// --- Sicherung gegen Server-Neustarts ---
// Render Free: Prozess schläft ein / startet neu / Deploy = Spiele im RAM
// wären weg („mein Tisch verschwindet einfach“). Darum Zustand in eine
// Datei sichern und beim Start wiederherstellen. Ehrlich: Die Platte auf
// Render Free ist flüchtig – bei Deploy/neuer Instanz ist die Datei weg,
// bei Prozess-Neustart/Einschlafen auf derselben Instanz hilft sie.
const STATE_FILE = process.env.SHADOWTRICK_STATE_FILE
  || (require.main === module ? path.join(__dirname, 'tables-state.json') : null);
let saveTimer = null;
function saveStateNow() {
  if (!STATE_FILE) return;
  try {
    const data = [...tables.values()].map(t => {
      const copy = { ...t };
      delete copy._timer; delete copy._timerKind; delete copy._botErrors;
      return copy;
    });
    const tmp = STATE_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, STATE_FILE);
  } catch (e) { console.error('Sicherung fehlgeschlagen:', e.message); }
}
function saveSoon() {
  if (!STATE_FILE || saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; saveStateNow(); }, 250);
  if (saveTimer.unref) saveTimer.unref();
}
function loadState() {
  if (!STATE_FILE) return;
  try {
    if (!fs.existsSync(STATE_FILE)) return;
    const data = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    const now = Date.now();
    for (const t of Array.isArray(data) ? data : []) {
      if (!t || !t.id || now - (t.lastSeen || 0) > 24*3600e3) continue;
      t._timer = null; t._timerKind = null; t._botErrors = 0;
      if (!t.paused) { t._holdUntil = 0; t._paceUntil = 0; t._trickPauseUntil = null; t._pausedAt = null; }
      tables.set(t.id, t);
    }
    if (tables.size) console.log(`Shadowtrick: ${tables.size} Spiel(e) aus Sicherung wiederhergestellt`);
  } catch (e) { console.error('Sicherung laden fehlgeschlagen:', e.message); }
}
// --- Rangliste (serverseitig, atomar in Datei) ---
// Ehrlich: Render Free hat eine flüchtige Platte – bei Deploy/neuer Instanz
// kann die Rangliste verloren gehen, wie die Spiel-Sicherung auch.
const RANKING_FILE = process.env.SHADOWTRICK_RANKING_FILE
  || (require.main === module ? path.join(__dirname, 'ranking-state.json') : null);
let ranking = R.emptyStore();
function loadRanking() {
  if (!RANKING_FILE) return;
  try {
    if (fs.existsSync(RANKING_FILE)) {
      const data = JSON.parse(fs.readFileSync(RANKING_FILE, 'utf8'));
      if (data && data.players && data.countedGames) ranking = data;
    }
  } catch (e) { console.error('Rangliste laden fehlgeschlagen:', e.message); }
}
function saveRanking() {
  if (!RANKING_FILE) return;
  try {
    const tmp = RANKING_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(ranking));
    fs.renameSync(tmp, RANKING_FILE);
  } catch (e) { console.error('Rangliste sichern fehlgeschlagen:', e.message); }
}
// Beendetes Spiel genau einmal werten (recordGame prüft Tutorial/Doppel).
function maybeRecordRanking(t) {
  const award = R.recordGame(ranking, t);
  if (award) { t.rankingAward = award; saveRanking(); saveSoon(); }
  return award;
}
// Bot-Takt: ruhiges Tempo, Ansagen abwarten.
// Wichtig: Jeder Timer muss sich beim Feuern selbst löschen (t._timer = null),
// sonst blockiert der abgelaufene Timer jeden weiteren Bot-Schritt und das
// Spiel hängt (z. B. Bot sagt in Runde 2 nicht an). Zusätzlich startet das
// Client-Polling den Takt bei Bedarf neu (siehe GET unten).
const BOT_MS = +process.env.SHADOWTRICK_BOT_MS || 2600; // nur für Tests verkürzbar
const FAST = BOT_MS < 2600;
// Pausen, damit man jede Karte auf dem Tisch sehen kann (Dennis: kein
// Instant-Verlieren): nach jeder gespielten Karte 1,4 s, am Stichende
// liegt der volle Stich 1,9 s, bevor Gewinner-Ansage/Einsammeln kommen.
const CARD_PAUSE_MS = +process.env.SHADOWTRICK_CARD_PAUSE_MS || (FAST ? BOT_MS : 1400);
const TRICK_PAUSE_MS = +process.env.SHADOWTRICK_TRICK_PAUSE_MS || (FAST ? BOT_MS : 1900);
// Schwierigkeit steuert auch das Tempo: Gaukler-Lehrling (und Tutorial)
// deutlich gemütlicher, Bannkreis-Meister einen Tick flotter.
function pace(t) {
  if (FAST) return { card: CARD_PAUSE_MS, trick: TRICK_PAUSE_MS, collect: BOT_MS, announce: 1, delayFactor: 1 };
  let base;
  if (t.difficulty === 'lehrling' || t.tutorial)
    base = { card: 2400, trick: 3200, collect: 9000, announce: 1.7 };
  else if (t.difficulty === 'bannkreis')
    base = { card: 1200, trick: 1700, collect: 5500, announce: 0.9 };
  else
    base = { card: CARD_PAUSE_MS, trick: TRICK_PAUSE_MS, collect: 6000, announce: 1 };
  // Optionen des Gastgebers: Tempo skaliert alle Pausen, Ansagen-Dauer
  // skaliert nur, wie lange Ansagen stehen bleiben.
  const tempoFactor = t.tempoFactor || 1;
  return { card: base.card * tempoFactor, trick: base.trick * tempoFactor,
    collect: base.collect * tempoFactor,
    announce: base.announce * (t.announceFactor || 1), delayFactor: tempoFactor };
}
// Nach einer gespielten Karte Fristen setzen: nächste Karte frühestens nach
// CARD_PAUSE_MS, Stich-Auswertung frühestens nach TRICK_PAUSE_MS.
function noteCardPlayed(t) {
  const now = Date.now();
  const pc = pace(t);
  t._paceUntil = now + pc.card;
  if (t.phase === 'trickPause' && !t._trickPauseUntil) t._trickPauseUntil = now + pc.trick;
}
function view(t, seat) {
  maybeRecordRanking(t);
  const v = E.viewFor(t, seat);
  v.paceWaitMs = Math.max(0, (t._paceUntil || 0) - Date.now());
  const pc = pace(t);
  v.tempoFactor = pc.delayFactor; v.announceFactor = pc.announce;
  return v;
}
// Wartezeit für neue Ansagen: erst Karte auf dem Tisch sehen (delay),
// dann Ansage lesen (duration). Mehrere Ansagen hintereinander summieren sich.
function announceWait(t, beforeSeq) {
  if (FAST) return BOT_MS;
  const fresh = t.events.filter(ev => ev.id > beforeSeq);
  if (!fresh.length) return BOT_MS;
  // Private Ansagen einer Gruppe (Jongleur: jeder bekommt seine eigene)
  // laufen parallel bei allen Spielern – nur einmal zählen, nicht summieren.
  const groups = {};
  let sum = 0;
  for (const ev of fresh) {
    const pc = pace(t);
    const wait = (ev.delay || 0) * pc.delayFactor + (ev.duration || 5400) * pc.announce;
    if (ev.group) groups[ev.group] = Math.max(groups[ev.group] || 0, wait);
    else sum += wait;
  }
  return Math.max(BOT_MS, sum + Object.values(groups).reduce((a,b)=>a+b,0));
}
function holdForAnnouncements(t, beforeSeq) {
  const wait = announceWait(t, beforeSeq);
  if (!FAST && t.eventSeq > beforeSeq) t._holdUntil = Date.now() + wait;
  return wait;
}
function schedule(t) {
  if (t.paused) return; // Pause: keine Bot-Schritte, kein Auto-Einsammeln
  if (t._timer) return;
  const arm = (fn, ms, kind) => { t._timerKind = kind; t._timer = setTimeout(fn, ms); };
  const step = () => {
    t._timer = null; t._timerKind = null;
    if (t.paused) return;
    try {
      // Stichende-Pause: voller Stich liegt erst TRICK_PAUSE_MS auf dem
      // Tisch, DANN erst auswerten (Gewinner-Ansage). Nicht wegklickbar.
      if (t.phase === 'trickPause') {
        if (!t._trickPauseUntil) t._trickPauseUntil = Date.now() + pace(t).trick;
        const left = t._trickPauseUntil - Date.now();
        if (left > 30) { arm(step, left, 'trickPause'); return; }
        t._trickPauseUntil = null;
        E.finishTrick(t);
        saveSoon();
        schedule(t);
        return;
      }
      // Ansage läuft noch (Pause + Anzeige) oder Karte liegt noch frisch:
      // Bots warten, bis man alles gesehen/gelesen hat.
      const holdLeft = FAST ? 0 : (t._holdUntil || 0) - Date.now();
      const paceLeft = (t._paceUntil || 0) - Date.now();
      const waitLeft = Math.max(holdLeft, paceLeft);
      if (waitLeft > 50) { arm(step, waitLeft, 'step'); return; }
      if (t.phase === 'trickEnd') {
        arm(() => {
          t._timer = null; t._timerKind = null;
          if (t.paused) return;
          const beforeSeq = t.eventSeq;
          try { E.collectTrick(t); } catch {}
          saveSoon();
          // Neue Ansagen aus dem Einsammeln (Wolke-Muss-Info, Jongleur-
          // Weitergeben) abwarten, bevor Bots entscheiden/weitergeben.
          holdForAnnouncements(t, beforeSeq);
          schedule(t);
        }, pace(t).collect, 'collect');
        return;
      }
      const before = t.eventSeq;
      const trickBefore = t.trick.length;
      if (E.botStep(t)) {
        t._botErrors = 0;
        saveSoon();
        // Bot hat eine Karte gelegt: erst CARD_PAUSE_MS liegen lassen,
        // bevor der nächste zieht (Ansagen-Wartezeit kann länger sein).
        const played = t.trick.length > trickBefore || t.phase === 'trickPause' || t.phase === 'diebChoice';
        if (played) noteCardPlayed(t);
        arm(step, Math.max(holdForAnnouncements(t, before), played ? pace(t).card : 0), 'step');
      }
    } catch (e) {
      console.error('bot', e.message);
      if ((t._botErrors = (t._botErrors || 0) + 1) <= 5) arm(step, BOT_MS, 'step');
    }
  };
  // Erster Schritt: bei laufender Stichende-Pause genau bis zu deren Ende
  // warten (wichtig nach Pause/Weiter), sonst ruhiger Anlauf.
  const firstDelay = t.phase === 'trickPause' && t._trickPauseUntil
    ? Math.max(30, t._trickPauseUntil - Date.now())
    : (FAST ? BOT_MS : 900);
  arm(step, firstDelay, 'step');
}
function touch(t) {
  t.lastSeen = Date.now();
  saveSoon();
  // Stich wurde von Hand eingesammelt: alten Einsammel-Timer verwerfen,
  // damit die Bots nicht erst nach dessen Ablauf weiterziehen.
  if (t._timer && t._timerKind === 'collect' && t.phase !== 'trickEnd') {
    clearTimeout(t._timer); t._timer = null; t._timerKind = null;
  }
  schedule(t);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const parts = url.pathname.split('/').filter(Boolean);
  try {
    if (parts[0] === 'api') {
      if (req.method === 'POST' && parts[1] === 'tables' && parts.length === 2) {
        const b = await readBody(req);
        const hostToken = token();
        const t = E.createTable({ hostName: (b.name||'Spieler 1').slice(0,20), hostToken,
          profile: b.profile, playerCount: b.playerCount, rounds: b.rounds, mode: b.mode, specials: b.specials,
          bidMode: b.bidMode, plusMinus: b.plusMinus,
          einfarbig: b.einfarbig, grossmagier: b.grossmagier, difficulty: b.difficulty, tempo: b.tempo, announce: b.announce, tutorial: b.tutorial === true });
        tables.set(t.id, t); touch(t);
        return json(res, 200, { tableId: t.id, token: hostToken, seat: 0 });
      }
      if (req.method === 'GET' && parts[1] === 'ranking' && parts.length === 2)
        return json(res, 200, R.leaderboard(ranking));
      if (req.method === 'POST' && parts[1] === 'profile' && parts.length === 2) {
        const b = await readBody(req);
        const prof = E.normalizeProfile(b.profile, b.name);
        if (!prof.profileId) return json(res, 400, { error: 'Profil-ID fehlt.' });
        R.upsertProfile(ranking, { id: prof.profileId, name: prof.name, avatar: prof.avatar, avatarImg: prof.avatarImg, title: prof.title, color: prof.color });
        saveRanking();
        return json(res, 200, { ok: true });
      }
      const t = tables.get(parts[2]);
      if (parts[1] === 'tables' && !t) return json(res, 404, { error: 'Spiel nicht gefunden. Link prüfen oder neues Spiel starten.' });
      if (req.method === 'GET' && parts.length === 3) {
        const seat = seatOf(t, url.searchParams.get('token'));
        t.lastSeen = Date.now(); schedule(t); // Polling belebt den Bot-Takt wieder
        return json(res, 200, view(t, seat));
      }
      if (req.method === 'POST' && parts[3] === 'join') {
        const b = await readBody(req);
        const tok = token();
        const p = E.joinTable(t, b.name, tok, b.profile); touch(t);
        return json(res, 200, { token: tok, seat: p.seat });
      }
      if (req.method === 'POST' && parts[3] === 'action') {
        const b = await readBody(req);
        const seat = seatOf(t, b.token);
        if (seat === null) return json(res, 403, { error: 'Kein Platz in diesem Spiel.' });
        const beforeSeq = t.eventSeq;
        if (b.type === 'pause') {
          // Jeder Mensch am Tisch kann pausieren/fortsetzen (Server-Zustand).
          const want = b.paused !== undefined ? !!b.paused : !t.paused;
          if (want && !t.paused) {
            t.paused = true; t.pausedBy = seat; t._pausedAt = Date.now();
            clearTimeout(t._timer); t._timer = null; t._timerKind = null;
            t.version++;
          } else if (!want && t.paused) {
            t.paused = false; t.pausedBy = null;
            // Alle Wartefristen (Ansage, Karten-Pause, Stichende-Pause) um
            // die Pausendauer verschieben, damit sie in der Pause einfrieren
            if (t._pausedAt) {
              const shift = Date.now() - t._pausedAt;
              if (t._holdUntil) t._holdUntil += shift;
              if (t._paceUntil) t._paceUntil += shift;
              if (t._trickPauseUntil) t._trickPauseUntil += shift;
            }
            t._pausedAt = null; t.version++;
          }
          touch(t); // schedule() läuft nur, wenn nicht pausiert
          return json(res, 200, view(t, seat));
        }
        if (t.paused) throw new Error('Pause – erst auf Weiter tippen.');
        // Karten-Pause gilt auch Mensch gegen Mensch: nächste Karte erst,
        // wenn die letzte kurz auf dem Tisch gelegen hat.
        if ((b.type === 'play' || b.type === 'dieb') && Date.now() < (t._paceUntil || 0))
          throw new Error('Einen Moment – die letzte Karte liegt noch.');
        const trickBefore = t.trick.length;
        switch (b.type) {
          case 'start': if (seat !== 0) throw new Error('Nur der Gastgeber startet.'); E.startGame(t); break;
          case 'chooseTrump': E.chooseTrump(t, seat, b.suit); break;
          case 'bid': E.bid(t, seat, b.n); break;
          case 'play': E.playCard(t, seat, b.cardId, b.choice); break;
          case 'dieb': E.diebSwap(t, seat, b.target, b.giveCardId); break;
          case 'wolke': E.wolkeAdjust(t, seat, b.delta); break;
          case 'jongleur': E.jongleurPass(t, seat, b.cardId); break;
          case 'collect': E.collectTrick(t); break;
          case 'nextRound':
            if (t.phase !== 'roundEnd') throw new Error('Runde läuft noch.');
            E.nextRound(t); break;
          default: throw new Error('Unbekannte Aktion.');
        }
        if (t.trick.length > trickBefore || t.phase === 'trickPause' || t.phase === 'diebChoice')
          noteCardPlayed(t);
        holdForAnnouncements(t, beforeSeq);
        maybeRecordRanking(t);
        touch(t);
        return json(res, 200, view(t, seat));
      }
      if (req.method === 'GET' && parts[1] === 'qr') {
        const text = url.searchParams.get('text') || '';
        if (!QRCode || !text) return json(res, 501, { error: 'QR nicht verfügbar' });
        const svg = await QRCode.toString(text, { type:'svg', margin:1, color:{ dark:'#111111', light:'#f5eeda' } });
        return send(res, 200, svg, 'image/svg+xml');
      }
      return json(res, 404, { error: 'Nicht gefunden.' });
    }
    // Statische Dateien
    let file = url.pathname === '/' ? '/index.html' : url.pathname;
    const fp = path.normalize(path.join(PUBLIC, file));
    if (!fp.startsWith(PUBLIC) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
      // SPA-Fallback für Einladungslinks
      const idx = path.join(PUBLIC, 'index.html');
      return send(res, 200, fs.readFileSync(idx), MIME['.html']);
    }
    const ext = path.extname(fp);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': file.startsWith('/cards/') ? 'public, max-age=604800' : 'no-cache' });
    fs.createReadStream(fp).pipe(res);
  } catch (e) {
    json(res, 400, { error: e.message || 'Fehler' });
  }
});
// Alte Tische aufräumen (24 Stunden ohne Aktivität). Großzügig, damit ein
// Platz auch nach Handy-Sperre, App-Wechsel oder Pause über Nacht noch da
// ist und man per Token wieder einsteigen kann. Ist ein Mensch dran,
// warten die Bots einfach (botStep zieht nur für Bots).
setInterval(() => { const now = Date.now();
  for (const [id,t] of tables) if (now - (t.lastSeen||0) > 24*3600e3) { clearTimeout(t._timer); tables.delete(id); saveSoon(); }
}, 3600e3).unref();

loadState();
loadRanking();
for (const t of tables.values()) schedule(t);
if (require.main === module) {
  // Render schickt vor Neustart/Einschlafen SIGTERM: noch schnell sichern.
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { saveStateNow(); saveRanking(); process.exit(0); });
  server.listen(PORT, () => console.log(`Shadowtrick-App läuft auf Port ${PORT}`));
}
server._ranking = () => ranking;
server._maybeRecordRanking = maybeRecordRanking;
module.exports = server;
