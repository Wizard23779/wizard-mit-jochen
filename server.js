'use strict';
// Eigenständiger Shadowtrick-Server: fast nur Node-Standardbibliothek
// (+ optional qrcode, + Neon-Treiber für die optionale Datenbank).
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const E = require('./engine');
const R = require('./ranking');
const DB = require('./db');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const tables = new Map();
let QRCode = null;
try { QRCode = require('qrcode'); } catch { /* QR optional, Link geht immer */ }

const MIME = { '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.css':'text/css',
  '.json':'application/json', '.webmanifest':'application/manifest+json', '.png':'image/png',
  '.webp':'image/webp', '.svg':'image/svg+xml', '.ico':'image/x-icon',
  '.apk':'application/vnd.android.package-archive' };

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
// Ein-Spiel-Regel (Dennis): Jeder kann immer nur an EINEM Spiel
// teilnehmen. Durchgesetzt wird sie über die Profil-ID – Gäste haben
// bewusst keine (Namen sind nicht eindeutig, zwei verschiedene Gäste
// mit gleichem Namen dürfen sich nicht gegenseitig blockieren).
// Beendete Spiele (gameEnd) und Dev-Tische zählen nicht.
function samePerson(p, prof) {
  if (!p || !prof || !prof.profileId) return false;
  return p.profileId === prof.profileId;
}
function seatInOtherGame(prof, excludeId) {
  for (const [id, t] of tables) {
    if (id === excludeId || t.dev || t.phase === 'gameEnd') continue;
    if (t.players.some(p => p.claimed && !p.isBot && samePerson(p, prof))) return t;
  }
  return null;
}
// Wiedereinstieg-Platz (v129, „Wer geht, wird ersetzt“): Ein Spieler,
// der eine laufende Partie freiwillig verlassen hat, hat dort einen
// Away-Platz (Bot spielt weiter, Zugang bleibt für den Wiedereinstieg
// gültig). Findet der Tisch zu einem Profil.
function seatWithAwayMark(prof, excludeId) {
  if (!prof || !prof.profileId) return null;
  for (const [id, t] of tables) {
    if (id === excludeId || t.dev || t.phase === 'gameEnd') continue;
    const p = t.players.find(x => x.away && x.awayProfileId === prof.profileId);
    if (p) return { table: t, seat: p.seat };
  }
  return null;
}
// Away-Vermerk endgültig verwerfen (neues Spiel ersetzt altes,
// endgültiges Aufgeben): Der Platz bleibt ein reiner Bot-Platz,
// der alte Zugang wird tot gelegt.
function dropAwaySeat(prof, excludeId) {
  const found = seatWithAwayMark(prof, excludeId);
  if (!found) return false;
  const p = found.table.players[found.seat];
  p.away = false; p.awayProfileId = null; p.awayGuest = false;
  p.token = null; p.tokens = [];
  found.table.version++;
  touch(found.table);
  return true;
}
// Neuanlage ersetzt altes Spiel (Dennis, v129): Wer ein neues Spiel
// erstellt, während sein altes noch offen ist, gibt das alte auf –
// Solo-/Bot-Tisch oder eigene Lobby wird gelöscht; sitzen noch
// andere Menschen am alten Tisch, steigt er dort nur aus (Bot
// übernimmt seinen Platz, die Partie läuft für die anderen weiter).
function replaceExistingGame(t, prof) {
  const seat = t.players.findIndex(p => p.claimed && !p.isBot && samePerson(p, prof));
  if (seat < 0) return;
  if (t.phase === 'lobby') {
    E.leaveTable(t, seat);
    const humansLeft = t.players.some(p => p.claimed && !p.isBot);
    if (!humansLeft && !t.aiHost) {
      clearTimeout(t._timer); t._timer = null; t._timerKind = null;
      tables.delete(t.id); saveSoon();
    } else { restartStartCountdown(t); touch(t); }
    return;
  }
  noteStatsLeave(t, seat, 'leave');
  E.leaveTable(t, seat); // ohne Away: er startet bewusst ein neues Spiel
  const humansLeft = t.players.some(p => p.claimed && !p.isBot);
  if (!humansLeft) {
    finalizeStatsGame(t, 'aborted', 'aufgeloest');
    clearTimeout(t._timer); t._timer = null; t._timerKind = null;
    tables.delete(t.id); saveSoon();
  } else { touch(t); schedule(t); }
}
// Spieler-Status für Freunde-/Alle-Spieler-Listen (v129, Dennis):
// Wer an einem Tisch in der Lobby-Phase sitzt → 'lobby' („Spiel
// offen“), wer in einer laufenden Partie sitzt → 'playing'
// („Im Spiel“). Berechnet aus der Tische-Map; simulierte Partien
// der KI-Bewohner laufen nicht über Tische und zählen darum nicht.
function activityByProfile() {
  const map = new Map();
  for (const t of tables.values()) {
    if (!t || t.dev || t.phase === 'gameEnd') continue;
    const act = t.phase === 'lobby' ? 'lobby' : 'playing';
    for (const p of t.players || []) {
      if (p.claimed && p.profileId) {
        if (act === 'playing' || !map.has(p.profileId)) map.set(p.profileId, act);
      }
    }
  }
  return map;
}
// Freunde-Antworten (friendsData) mit dem Spieler-Status anreichern:
// Freunde, Kandidaten und offene Anfragen bekommen ihr activity-Feld.
function enrichFriendsActivity(data) {
  if (!data) return data;
  const activity = activityByProfile();
  for (const listName of ['friends', 'candidates', 'requestsIn']) {
    for (const p of data[listName] || []) {
      const a = activity.get(p.id);
      if (a) p.activity = a;
    }
  }
  return data;
}
// --- Geister-Tische (Dennis-Befund 31.12.): „Zurück ins Spiel“ zeigte
// ein Spiel, das es gar nicht mehr geben dürfte – beitreten ging
// nicht, verlassen ging nicht, nach dem lokalen Löschen tauchte es
// wieder auf. Ursachen: (1) Aufgeräumt wurde nur nach 24 h ohne
// JEGLICHE Aktivität, aber schon die Wiedereinstiegs-Suche des Clients
// (GET-Poll) frischte lastSeen auf – der Zombie fütterte sich selbst
// und wurde per tables-state.json bei jedem Boot restauriert.
// (2) Ein beendeter Tisch (gameEnd) galt clientseitig als gültiger
// Wiedereinstieg. (3) Leave scheiterte am Token, wenn der gespeicherte
// Zugang nicht mehr zum Platz passte (403) – der Platz blieb besetzt
// und blockierte per Ein-Spiel-Regel jedes neue Spiel.
// Gegenmittel hier: Menschen-Kontakt getrennt von bloßer Aktivität
// zählen (Sondieren per probe=1 zählt NICHT als Anwesenheit), ein
// Aufräumer für verwaiste Tische (Boot + laufend) und ein Leave, das
// den Platz auch per Profil-ID freigibt und idempotent ist.
// Fristen: Lobby ohne Menschen-Kontakt 45 Min., laufende Partie ohne
// Menschen-Kontakt 60 Min., beendete Tische 15 Min. Nachfrist.
const ZOMBIE_LOBBY_MS = 45 * 60e3;
const ZOMBIE_PLAYING_MS = 60 * 60e3;
const GAMEEND_KEEP_MS = 15 * 60e3;
function isHumanSeat(t, seat) {
  const p = seat === null || seat === undefined ? null : (t.players || [])[seat];
  return !!p && !!p.claimed && !p.isBot;
}
function noteHumanContact(t) { t.lastHumanSeen = Date.now(); }
// Letzter echter Menschen-Kontakt eines Tischs: ausdrücklicher
// Kontakt-Zeitstempel (Erstellen/Beitreten/Handeln/Pollen aus der
// Spielansicht), sonst die Sitz-Anwesenheit menschlicher Plätze,
// sonst (Altstand ohne beides) lastSeen.
function humanContactAt(t) {
  let latest = t.lastHumanSeen || 0;
  const seen = t._seatSeen || {};
  for (const p of t.players || [])
    if (p.claimed && !p.isBot && seen[p.seat]) latest = Math.max(latest, seen[p.seat]);
  return latest || t.lastSeen || 0;
}
// Verwaiste Tische endgültig auflösen. Laufende Spiele/Lobbys mit
// anwesenden Menschen bleiben unangetastet (ihr Kontakt ist frisch).
// Bewohner-Lobbys (aiHost, Phase Lobby) besitzt der Sozial-Takt-Wach-
// hund bereits – hier nicht doppelt anfassen.
function sweepZombieTables(now = Date.now()) {
  let changed = false;
  for (const [id, t] of [...tables]) {
    if (!t || t.dev) continue;
    let drop = false;
    if (t.phase === 'gameEnd') {
      drop = now - (t.endedAt || t.lastSeen || 0) > GAMEEND_KEEP_MS;
    } else if (t.phase === 'lobby') {
      drop = !t.aiHost && now - humanContactAt(t) > ZOMBIE_LOBBY_MS;
    } else {
      // Ausnahme (v129): Ein Tisch mit Away-Platz gehört einem
      // Spieler, der freiwillig gegangen ist und wieder einsteigen
      // kann – der Bot spielt die Partie regulär zu Ende, der Tisch
      // räumt sich danach über die gameEnd-Frist selbst ab.
      drop = !t.players.some(p => p.away) && now - humanContactAt(t) > ZOMBIE_PLAYING_MS;
      if (drop) finalizeStatsGame(t, 'aborted', 'verwaist');
    }
    if (drop) {
      clearTimeout(t._timer); t._timer = null; t._timerKind = null;
      tables.delete(id); changed = true;
      console.log(`Shadowtrick: Geister-Tisch ${id} (Phase ${t.phase}) aufgelöst`);
    }
  }
  if (changed) saveSoon();
  return changed;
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
    const data = [...tables.values()].filter(t => !t.dev).map(t => {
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
// Gegenmaßnahmen: 1) Rotierende Backup-Dateien (.bak1-3) neben der
// Hauptdatei, falls die Hauptdatei leer/korrupt wird oder ein leerer
// Stand sie überschreibt. 2) Beim Laden Fallback-Kette Hauptdatei
// → Backups (der erste Stand mit Profilen gewinnt). 3) Der Client-
// Snapshot: Jeder Client sichert seinen Fortschritt lokal und stellt
// ihn per /api/profile/restore wieder her (siehe ranking.js
// mergeProgressSnapshot). 4) Mit DATABASE_URL liegt der Store
// zusätzlich Deploy-fest in Postgres (Neon) und ist dann führend –
// siehe DB-Block unter saveRanking().
const RANKING_FILE = process.env.SHADOWTRICK_RANKING_FILE
  || (require.main === module ? path.join(__dirname, 'ranking-state.json') : null);
// Komplett-Reset (Dennis, 29.12.2026): Vor dem Zurücksetzen auf die
// neue Store-Generation (siehe STORE_EPOCH in ranking.js) wird der
// alte Stand einmalig als Notfall-Sicherung abgelegt – in der DB
// unter einem Key bzw. als Datei neben der Ranking-Datei, jeweils mit
// der verworfenen Generation im Namen, damit ein späterer Reset das
// Archiv eines früheren Resets nicht überschreibt. Sie wird NICHT
// wieder eingespielt, solange Dennis es nicht ausdrücklich sagt.
const preresetArchiveKey = oldEpoch => 'ranking-prereset-2026-12-29-epoch' + (oldEpoch ?? 'unbekannt');
const preresetArchiveFile = oldEpoch => RANKING_FILE ? RANKING_FILE + '.prereset-2026-12-29-epoch' + (oldEpoch ?? 'unbekannt') : null;
let ranking = R.emptyStore();
function loadRanking() {
  if (!RANKING_FILE) return;
  let fallback = null;
  for (const file of [RANKING_FILE, RANKING_FILE + '.bak1', RANKING_FILE + '.bak2', RANKING_FILE + '.bak3']) {
    try {
      if (!fs.existsSync(file)) continue;
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!data || !data.players || !data.countedGames) continue;
      const archiveFile = preresetArchiveFile(data.storeEpoch);
      if (data.storeEpoch !== R.STORE_EPOCH && Object.keys(data.players).length
          && archiveFile && !fs.existsSync(archiveFile)) {
        // Notfall-Sicherung des alten Stands, bevor ensureStore ihn
        // wegen der alten Store-Generation verwirft.
        try { fs.copyFileSync(file, archiveFile); } catch {}
      }
      if (Object.keys(data.players).length) {
        ranking = R.ensureStore(data);
        // Anwesenheit ist flüchtig: Nach Neustart/Deploy keine Geister
        // aus der Datei wiederbeleben.
        ranking.presence = {};
        if (file !== RANKING_FILE)
          console.log('Shadowtrick: Rangliste aus Backup wiederhergestellt (' + file + ')');
        return;
      }
      if (!fallback) fallback = data;
    } catch (e) { console.error('Rangliste laden fehlgeschlagen (' + file + '):', e.message); }
  }
  if (fallback) { ranking = R.ensureStore(fallback); ranking.presence = {}; }
}
let lastRankingBackupAt = 0;
function rotateRankingBackups() {
  // Höchstens einmal pro Minute rotieren (Speichern passiert oft).
  const now = Date.now();
  if (now - lastRankingBackupAt < 60e3) return;
  lastRankingBackupAt = now;
  try {
    if (!fs.existsSync(RANKING_FILE)) return;
    if (fs.existsSync(RANKING_FILE + '.bak2')) fs.copyFileSync(RANKING_FILE + '.bak2', RANKING_FILE + '.bak3');
    if (fs.existsSync(RANKING_FILE + '.bak1')) fs.copyFileSync(RANKING_FILE + '.bak1', RANKING_FILE + '.bak2');
    fs.copyFileSync(RANKING_FILE, RANKING_FILE + '.bak1');
  } catch (e) { console.error('Ranglisten-Backup fehlgeschlagen:', e.message); }
}
function serializeRanking() { return { ...ranking, presence:{} }; }
function saveRanking() {
  if (RANKING_FILE) {
    try {
      rotateRankingBackups();
      const tmp = RANKING_FILE + '.tmp';
      // Presence nicht persistieren, sonst stehen nach Neustart Geister online.
      fs.writeFileSync(tmp, JSON.stringify(serializeRanking()));
      fs.renameSync(tmp, RANKING_FILE);
    } catch (e) { console.error('Rangliste sichern fehlgeschlagen:', e.message); }
  }
  scheduleDbSave();
}
// --- Optionale Datenbank (Neon Postgres, Deploy-fest) ---
// Mit DATABASE_URL ist die Datenbank der führende Speicher: Beim Start
// wird der Store aus der DB geladen (vorhandene Datei-Daten werden
// einmalig migriert, wenn die DB noch leer ist), danach schreibt jede
// Änderung zusätzlich zeitverzögert in die DB. Die Datei bleibt als
// lokale Sicherung/Entwicklungs-Fallback bestehen; ohne DATABASE_URL
// läuft alles exakt wie bisher nur über die Datei. Der Client-Snapshot
// (lokale Fortschritts-Sicherung) bleibt als dritte Stufe bestehen.
// Ist die DB nicht erreichbar, fällt der Server auf die Datei zurück.
const rankingDb = DB.fromEnv(process.env, console);
let dbActive = false;
let dbReadyPromise = null;
let dbReady = false; // true, sobald initDb durch ist (Erfolg ODER Fehler)
// Reset-Signale („Profil unbekannt“) dürfen NUR aus dem geladenen,
// führenden Store kommen. Läuft der DB-Start noch, ist der Speicher-
// stand (frische Instanz = leer) nicht maßgeblich – Handler mit
// Profil-Existenz-Prüfung warten darum auf das Ladeende, statt aus
// dem leeren Fenster heraus echte Profile für unbekannt zu erklären
// (genau das hat Dennis' Profil nach Deploys verwaist: Der Client
// löschte auf das Reset-Signal seine lokale Identität samt Backup).
async function ensureDbReady() {
  if (dbReady || !dbReadyPromise) return;
  // Großzügige Obergrenze als Notbremse: Hängt die Datenbank
  // ausnahmsweise, warten Anfragen nicht ewig; die Reset-Zweige
  // prüfen danach storeAuthoritative() und bleiben notfalls ohne
  // Reset-Signal (lieber einmal „pending“ als ein falsches Löschen).
  await Promise.race([dbReadyPromise,
    new Promise(r => setTimeout(r, 15000))]);
}
// Ist der Speicherstand schon maßgeblich (DB geladen oder gar keine
// DB konfiguriert)? Nur dann sind „unbekannt“-Urteile belastbar.
const storeAuthoritative = () => dbReady || !rankingDb;
const DB_SAVE_MS = Math.max(0, +process.env.SHADOWTRICK_DB_SAVE_MS || 300);
let dbSaveTimer = null, dbSaveRunning = false, dbSaveAgain = false, lastDbErrorAt = 0;
function scheduleDbSave() {
  if (!rankingDb || !dbActive || dbSaveTimer) return;
  dbSaveTimer = setTimeout(() => { dbSaveTimer = null; flushDbSave(); }, DB_SAVE_MS);
  if (dbSaveTimer.unref) dbSaveTimer.unref();
}
async function flushDbSave() {
  if (!rankingDb || !dbActive) return;
  if (dbSaveRunning) { dbSaveAgain = true; return; }
  dbSaveRunning = true;
  try { await rankingDb.saveRankingDoc(serializeRanking()); }
  catch (e) {
    // Nicht bei jedem Heartbeat-Speichern das Log fluten.
    if (Date.now() - lastDbErrorAt > 60e3) {
      lastDbErrorAt = Date.now();
      console.error('Rangliste in Datenbank sichern fehlgeschlagen:', e.message);
    }
  } finally {
    dbSaveRunning = false;
    if (dbSaveAgain) { dbSaveAgain = false; scheduleDbSave(); }
  }
}
// Sofort-Flush (SIGTERM/Test): anstehenden Timer verwerfen und den
// aktuellen Stand direkt in die DB schreiben.
async function flushDbSaveNow() {
  if (dbSaveTimer) { clearTimeout(dbSaveTimer); dbSaveTimer = null; }
  if (!rankingDb || !dbActive) return;
  await rankingDb.saveRankingDoc(serializeRanking());
}
// Tiefkopie des aktuellen Speicherstands (ohne flüchtige Presence) –
// Ausgangspunkt für den Fenster-Merge in initDb.
function snapshotStore() {
  try { return JSON.parse(JSON.stringify(serializeRanking())); }
  catch { return null; }
}
// Änderungen, die WÄHREND des DB-Ladens im Speicher passiert sind
// (z. B. ein anonymer Besuch per /api/visit oder ein Profil, das in
// den ersten Sekunden angelegt wurde), auf den geladenen DB-Stand
// übertragen: Was sich gegenüber dem Stand zu Ladebeginn geändert
// hat oder neu ist, gewinnt – alles andere bleibt DB-Stand. So wird
// das DB-Dokument NIE mit einem noch leeren/halben Speicherstand
// überschrieben (das alte „laufender Stand gewinnt“ hat bei einem
// unglücklichen Speichern im Ladefenster den kompletten DB-Store
// mit dem leeren Startstand ersetzt und alle Profile gelöscht).
function mergeWindowChanges(base, from, into) {
  if (!base || !from || !into) return;
  const changed = (a, b) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
  // Objekt-Sammlungen: neue/geänderte Einträge aus dem Speicher holen.
  for (const key of ['players', 'countedGames', 'daily', 'friends', 'dms', 'dmRead', 'aiOnline', 'aiOnlineUntil', 'statsDays']) {
    const before = base[key] || {}, current = from[key] || {};
    into[key] = into[key] || {};
    for (const [id, val] of Object.entries(current))
      if (changed(val, before[id])) into[key][id] = val;
  }
  // Listen: Einträge anhängen, die es zu Ladebeginn noch nicht gab
  // (per Inhalt dedupliziert, danach wieder auf die Kappe kürzen).
  for (const key of ['visits', 'chat', 'friendRequests', 'invites']) {
    const before = new Set((base[key] || []).map(x => JSON.stringify(x)));
    into[key] = Array.isArray(into[key]) ? into[key] : [];
    const have = new Set(into[key].map(x => JSON.stringify(x)));
    for (const item of Array.isArray(from[key]) ? from[key] : []) {
      const s = JSON.stringify(item);
      if (!before.has(s) && !have.has(s)) { into[key].push(item); have.add(s); }
    }
  }
  if (Array.isArray(into.visits)) into.visits = into.visits.slice(-R.VISITS_MAX);
  if (Array.isArray(into.chat)) into.chat = into.chat.slice(-R.CHAT_MAX_MESSAGES);
  // Statistik-Listen per stabiler ID mergen (Sitzungen ändern sich
  // nachträglich: lastSeen/Zähler – die Fenster-Version ist neuer).
  for (const [key, idOf, cap] of [['statsSessions', x => x && x.id, R.STATS_SESSIONS_MAX],
      ['statsGames', x => x && x.tableId, R.STATS_GAMES_MAX]]) {
    const beforeIds = new Set((base[key] || []).map(idOf).filter(Boolean));
    into[key] = Array.isArray(into[key]) ? into[key] : [];
    const pos = new Map(into[key].map((x, i) => [idOf(x), i]));
    for (const item of Array.isArray(from[key]) ? from[key] : []) {
      const id = idOf(item);
      if (!id) continue;
      if (pos.has(id)) into[key][pos.get(id)] = item; // Fenster-Stand ist neuer
      else if (!beforeIds.has(id)) { pos.set(id, into[key].length); into[key].push(item); }
    }
    if (into[key].length > cap) into[key] = into[key].slice(-cap);
  }
}
async function initDb() {
  if (!rankingDb) { dbReady = true; return false; }
  // Stand zu Ladebeginn merken: Alles, was sich ab hier im Speicher
  // ändert, wird nach dem Laden in den DB-Stand gemergt (siehe
  // mergeWindowChanges) – der Speicher darf den DB-Stand während des
  // Ladens niemals ersetzen.
  const windowBase = snapshotStore();
  try {
    await rankingDb.init();
    const doc = await rankingDb.loadRankingDoc();
    if (doc && doc.storeEpoch !== R.STORE_EPOCH) {
      // Komplett-Reset: Der DB-Stand gehört zur alten Store-Generation.
      // Einmalig als Notfall-Sicherung unter eigenem Key ablegen, dann
      // mit dem frischen (bereits generationsbereinigten) Speicherstand
      // neu starten und ihn sofort führend in die DB schreiben – so
      // bleibt der Neustart leer, auch über weitere Deploys hinweg.
      try { await rankingDb.saveDoc(preresetArchiveKey(doc.storeEpoch), doc); }
      catch (e) { console.error('Notfall-Sicherung vor dem Reset fehlgeschlagen:', e.message); }
      if (ranking.storeEpoch !== R.STORE_EPOCH) ranking = R.emptyStore();
      dbActive = true;
      await rankingDb.saveRankingDoc(serializeRanking());
      saveRanking();
      console.log('Shadowtrick: Komplett-Reset – alter Store archiviert, Neustart mit leerem Store');
      dbReady = true;
      return true;
    }
    if (doc) {
      // DB ist führend: Ihr Stand wird geladen, die Änderungen aus
      // dem Ladefenster werden darauf gemergt (nie umgekehrt).
      const loaded = R.ensureStore(doc);
      loaded.presence = {}; // Anwesenheit ist flüchtig, keine Geister
      mergeWindowChanges(windowBase, ranking, loaded);
      ranking = loaded;
      dbActive = true;
      saveRanking(); // gemergten Stand in Datei + DB zurückschreiben
      console.log('Shadowtrick: Rangliste aus Datenbank geladen');
      dbReady = true;
      return true;
    }
    // DB noch leer: vorhandene Datei-Daten einmalig in die DB
    // migrieren. Danach steht ein Dokument in der DB und diese
    // Migration läuft nie wieder.
    dbActive = true;
    await rankingDb.saveRankingDoc(serializeRanking());
    console.log('Shadowtrick: Rangliste einmalig in die Datenbank migriert');
    dbReady = true;
    return true;
  } catch (e) {
    dbActive = false;
    console.error('Datenbank nicht erreichbar – Datei-Fallback aktiv:', e.message);
    dbReady = true;
    return false;
  }
}
// Online-Zählung: Anwesenheit wird pro Tab/Session gemeldet, gezählt
// werden aber eindeutige Menschen. Gleiches Profil in App + Browser,
// mehreren Tabs/Geräten oder nach Reconnect = 1 Spieler. Gäste werden
// über ihre Geräte-ID dedupliziert, Bots haben keine Presence und zählen
// nie mit. Heartbeat kommt alle 5 s, nach 15 s ist eine Session weg;
// beim Schließen/Verstecken meldet der Client sich zusätzlich ab.
// Gezählt wird nur Presence v2 mit active=true aus Hauptmenü/Spiel:
// Intro, reine Seitenaufrufe (z. B. Live-Check) und alte App-Versionen
// erzeugen keinen zweiten Spieler.
const PRESENCE_TTL_MS = R.PRESENCE_TTL_MS || 35000;
const GAME_ONLINE_TTL_MS = 90e3;
const presenceSessions = new Map(); // sessionId -> {identity, profileId, deviceId, at}
const cleanPresenceId = v => String(v || '').trim().slice(0, 96);
function prunePresenceSessions(now = Date.now()) {
  for (const [sessionId, s] of presenceSessions) {
    if (!s || !Number.isFinite(s.at) || s.at > now + PRESENCE_TTL_MS || now - s.at >= PRESENCE_TTL_MS)
      presenceSessions.delete(sessionId);
  }
  R.prunePresence(ranking, now);
  const activeProfiles = new Set([...presenceSessions.values()].map(x => x.profileId).filter(Boolean));
  for (const profileId of Object.keys(ranking.presence || {}))
    if (!activeProfiles.has(profileId)) delete ranking.presence[profileId];
}
const PRESENCE_SCREENS = new Set(['main','setup','profile','ranking','friends','achievements','daily','options','join','lobby','game']);
function isActivePresence(b) {
  return b && b.presenceVersion === 2 && b.active === true && PRESENCE_SCREENS.has(String(b.screen || ''));
}
function activePresence(now = Date.now()) {
  prunePresenceSessions(now);
  const identities = new Map();
  for (const s of presenceSessions.values()) {
    if (s.identity) identities.set(s.identity, s);
  }
  // ranking.presence allein zählt nicht: Das konnte ein alter Client im
  // Intro oder ein reiner Seitenaufruf setzen. Maßgeblich sind nur
  // aktive Sessions; Chat meldet seine Session ausdrücklich mit.
  let profiles = 0, guests = 0;
  for (const identity of identities.keys()) {
    if (identity.startsWith('profile:')) profiles++;
    else if (identity.startsWith('guest:')) guests++;
  }
  return { total: profiles + guests, profiles, guests, identities:[...identities.values()] };
}
function removeProfilePresenceIfGone(profileId) {
  if (!profileId) return;
  for (const s of presenceSessions.values())
    if (s.profileId === profileId) return;
  delete ranking.presence[profileId];
}
function notePresence({ sessionId, deviceId, profileId }) {
  const now = Date.now();
  prunePresenceSessions(now);
  const cleanSession = cleanPresenceId(sessionId)
    || ('legacy:' + (profileId ? 'profile:' + profileId : 'guest:' + deviceId));
  const cleanDevice = cleanPresenceId(deviceId);
  if (profileId) {
    // Derselbe Browser/dasselbe Gerät war eben noch Gast: Gast-Session
    // durch Profil ersetzen, nicht zusätzlich zählen.
    if (cleanDevice) {
      for (const [id, s] of presenceSessions)
        if (id !== cleanSession && !s.profileId && s.deviceId === cleanDevice)
          presenceSessions.delete(id);
    }
    presenceSessions.set(cleanSession, {
      identity:'profile:' + profileId, profileId, deviceId:cleanDevice, at:now,
    });
    return cleanSession;
  }
  // Alter Gast-Tab auf einem Gerät, das inzwischen mit Profil online ist:
  // gehört zum selben Menschen und darf keinen zweiten Spieler erzeugen.
  if (cleanDevice) {
    for (const s of presenceSessions.values()) {
      if (s.profileId && s.deviceId === cleanDevice) {
        presenceSessions.set(cleanSession, { ...s, at:now });
        ranking.presence[s.profileId] = now;
        return cleanSession;
      }
    }
  }
  presenceSessions.set(cleanSession, {
    identity:'guest:' + cleanDevice, profileId:'', deviceId:cleanDevice, at:now,
  });
  return cleanSession;
}
function leavePresence({ sessionId, deviceId, profileId }) {
  prunePresenceSessions();
  const cleanSession = cleanPresenceId(sessionId);
  const cleanDevice = cleanPresenceId(deviceId);
  const existing = cleanSession ? presenceSessions.get(cleanSession) : null;
  if (cleanSession) presenceSessions.delete(cleanSession);
  else if (cleanDevice) {
    for (const [id, s] of presenceSessions)
      if (s.deviceId === cleanDevice && (!profileId || s.profileId === profileId))
        presenceSessions.delete(id);
  }
  removeProfilePresenceIfGone(profileId || (existing && existing.profileId));
}
// --- Besuchs-Protokoll (Dennis): Wer war wann aus welcher Region da? ---
// Gespeichert wird nur die aufgelöste Region (Bundesland · Stadt, wenn
// die GeoIP-Auflösung eine Stadt liefert, sonst Bundesland/Land) plus
// Zeitpunkt und – bei Profilen – Name/ID. Die rohe IP wird NIE
// gespeichert; sie dient nur der Auflösung und dem flüchtigen
// Drossel-Zähler für anonyme Besuche. Profil-Besuche entstehen aus dem
// Presence-Heartbeat, aber höchstens EIN Eintrag pro Tag und Profil
// (nicht bei jedem Poll). Reine Seitenaufrufe ohne Profil meldet der
// Client einmal pro Tab-Sitzung an /api/visit.
const GEO_CACHE = new Map(); // ip -> { region, at } (nur im RAM)
const GEO_CACHE_MAX = 500;
const GEO_TTL_MS = 24 * 3600e3;
let geoLookupImpl = null; // Test-Hook: ersetzt die echte GeoIP-Auflösung
function clientIp(req) {
  const fwd = String((req.headers && req.headers['x-forwarded-for']) || '').split(',')[0].trim();
  const raw = fwd || (req.socket && req.socket.remoteAddress) || '';
  return raw.replace(/^::ffff:/, '');
}
function isPrivateIp(ip) {
  return !ip || ip === '::1' || ip.startsWith('127.') || ip.startsWith('10.')
    || ip.startsWith('192.168.') || /^172\.(1[6-9]|2\d|3[01])\./.test(ip)
    || ip.startsWith('169.254.') || ip.toLowerCase().startsWith('fe80:');
}
function formatRegion(geo) {
  if (!geo) return 'unbekannt';
  const region = String(geo.regionName || '').trim();
  const country = String(geo.country || '').trim();
  const city = String(geo.city || '').trim();
  const parts = [];
  if (region) parts.push(region); else if (country) parts.push(country);
  if (city && city !== region && city !== country) parts.push(city);
  return parts.length ? parts.join(' · ').slice(0, 80) : 'unbekannt';
}
async function defaultGeoLookup(ip) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 2500);
  try {
    const r = await fetch(`http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,country,regionName,city&lang=de`,
      { signal: ctl.signal });
    if (!r.ok) return 'unbekannt';
    const d = await r.json();
    if (!d || d.status !== 'success') return 'unbekannt';
    return formatRegion(d);
  } catch { return 'unbekannt'; }
  finally { clearTimeout(timer); }
}
async function regionForIp(ip) {
  if (isPrivateIp(ip)) return 'unbekannt';
  const now = Date.now();
  const hit = GEO_CACHE.get(ip);
  if (hit && now - hit.at < GEO_TTL_MS) return hit.region;
  let region = 'unbekannt';
  try { region = (geoLookupImpl ? await geoLookupImpl(ip) : await defaultGeoLookup(ip)) || 'unbekannt'; }
  catch { region = 'unbekannt'; }
  if (GEO_CACHE.size >= GEO_CACHE_MAX) GEO_CACHE.clear();
  GEO_CACHE.set(ip, { region: String(region).slice(0, 80), at: now });
  return GEO_CACHE.get(ip).region;
}
async function noteProfileVisit(req, prof) {
  try {
    if (!prof || !prof.profileId) return false;
    const day = berlinDateKey();
    if (R.hasProfileVisitOn(ranking, prof.profileId, day)) return false;
    const region = await regionForIp(clientIp(req));
    // Nach der (ggf. langsamen) Auflösung erneut prüfen: Ein paralleler
    // Heartbeat könnte den Eintrag schon gesetzt haben.
    if (R.hasProfileVisitOn(ranking, prof.profileId, day)) return false;
    R.recordVisit(ranking, { profileId: prof.profileId, name: prof.name, region });
    saveRanking();
    return true;
  } catch { return false; }
}
const anonVisitSeen = new Map(); // IP-Hash -> Zeitpunkt (nur RAM, nie gespeichert)
const ANON_VISIT_MIN_MS = 15 * 60e3;
async function noteAnonVisit(req) {
  try {
    const ip = clientIp(req);
    const hash = crypto.createHash('sha256').update('besuch:' + ip).digest('hex').slice(0, 16);
    const now = Date.now();
    if (now - (anonVisitSeen.get(hash) || 0) < ANON_VISIT_MIN_MS) return false;
    anonVisitSeen.set(hash, now);
    if (anonVisitSeen.size > 1000) anonVisitSeen.clear();
    const region = await regionForIp(ip);
    R.recordVisit(ranking, { profileId: '', name: '', region });
    saveRanking();
    return true;
  } catch { return false; }
}
// --- Spiel-Statistik: Sitzungen aus dem Presence-Heartbeat ---
// Quelle und Geräteklasse kommen aus dem User-Agent der Anfrage:
// Die APK-Hülle meldet sich mit dem Marker „ShadowtrickApp“ im
// User-Agent (alles andere ist Browser); Handy/Desktop ist nur eine
// grobe Kategorie. Die Region wird wie beim Besuchs-Protokoll nur
// beim Sitzungsstart aufgelöst und nachgetragen – keine rohe IP.
function statsSourceFor(req) {
  const ua = String((req.headers && req.headers['user-agent']) || '');
  return /ShadowtrickApp/i.test(ua) ? 'app' : 'browser';
}
function statsDeviceFor(req) {
  const ua = String((req.headers && req.headers['user-agent']) || '');
  return /Android|webOS|iPhone|iPad|iPod|Mobile/i.test(ua) ? 'handy' : 'desktop';
}
function noteStatsSession(req, info) {
  try {
    const r = R.statsTouchSession(ranking, {
      key: info.key, profileId: info.profileId || '', name: info.name || 'Spieler',
      guest: !!info.guest, source: statsSourceFor(req), device: statsDeviceFor(req),
    });
    if (r && r.created) {
      const id = r.session.id;
      regionForIp(clientIp(req)).then(region => {
        if (R.statsPatchSession(ranking, id, { region })) saveRanking();
      }).catch(() => {});
      saveRanking();
    }
    return r ? r.session : null;
  } catch { return null; }
}
// Verborgene Statistik-Seite: nicht verlinkt, Zugang nur mit dem
// Schlüssel aus der Umgebungsvariable STATS_KEY (?key=…). Ist kein
// Schlüssel gesetzt, bleibt die Seite immer gesperrt.
function statsKeyOk(given) {
  const expected = process.env.STATS_KEY || '';
  if (!expected || !given) return false;
  const a = Buffer.from(String(given));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function escHtml(s) {
  return String(s == null ? '' : s)
    .replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
}
function sendBesucherPage(req, res, url) {
  if (!statsKeyOk(url.searchParams.get('key') || ''))
    return send(res, 403, '<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Gesperrt</title></head>'
      + '<body style="background:#0b0906;color:#e8dcc0;font-family:sans-serif;padding:2rem">'
      + '<h1>🔒 Gesperrt</h1><p>Kein Zugang ohne Schlüssel.</p></body></html>', MIME['.html']);
  const fmt = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin',
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const visits = Array.isArray(ranking.visits) ? ranking.visits : [];
  const rows = [...visits].reverse().map(v => {
    const when = v && Number.isFinite(v.at) ? fmt.format(new Date(v.at)) + ' Uhr' : '–';
    const who = v && v.name ? escHtml(v.name) : 'Gast/Besucher';
    const region = escHtml((v && v.region) || 'unbekannt');
    return `<tr><td>${when}</td><td>${who}</td><td>${region}</td></tr>`;
  }).join('');
  const html = '<!DOCTYPE html><html lang="de"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<title>SHADOWTRICK – Besucher</title></head>'
    + '<body style="background:#0b0906;color:#e8dcc0;font-family:sans-serif;padding:1.2rem;max-width:44rem;margin:0 auto">'
    + '<h1 style="color:#c9a35c">👁️ Besucher &amp; Logins</h1>'
    + `<p>${visits.length} Einträge (neueste zuerst, höchstens ${R.VISITS_MAX}). Nur Region, keine IP-Adressen.</p>`
    + '<table style="width:100%;border-collapse:collapse">'
    + '<tr><th style="text-align:left;border-bottom:1px solid #8a713f;padding:.4rem">Zeit (Berlin)</th>'
    + '<th style="text-align:left;border-bottom:1px solid #8a713f;padding:.4rem">Wer</th>'
    + '<th style="text-align:left;border-bottom:1px solid #8a713f;padding:.4rem">Region</th></tr>'
    + (rows || '<tr><td colspan="3" style="padding:.4rem">Noch keine Einträge.</td></tr>')
    + '</table></body></html>';
  return send(res, 200, html, MIME['.html']);
}
function lobbyPayload(profileId = '', opts = {}) {
  const now = Date.now();
  const presence = activePresence(now);
  // Spiele: Map dedupliziert Tische per ID. Nur frisch bespielte/besuchte
  // Tische zählen; beendete und alte Lobby-/Geister-Tische nicht. Bot-
  // Schritte aktualisieren lastSeen nicht, ein verlassenes Bot-Spiel
  // verschwindet also nach 90 s aus der Online-Zahl.
  const activeTables = [...tables.values()]
    .filter(t => !t.dev && t.phase !== 'gameEnd'
      && now - (t.lastSeen || 0) < GAME_ONLINE_TTL_MS
      && (t.players || []).some(p => p.claimed && !p.isBot));
  const data = R.lobbyData(ranking, profileId, now);
  // Spieler-Status (v129): „Spiel offen“ (Lobby-Phase) / „Im Spiel“
  // (laufende Partie) aus der Tische-Map anreichern – die Ranglisten-
  // Daten kennen die Tische nicht. Offline → kein Status-Feld
  // (Client zeigt dann nichts). Bewohner zählen mit: eigene offene
  // Lobby = „Spiel offen“; ihre simulierten Partien laufen nicht
  // über Tische und zählen darum NICHT als „Im Spiel“.
  const activity = activityByProfile();
  for (const p of data.profiles) {
    const a = activity.get(p.id);
    if (a) p.activity = a;
  }
  const onlineProfileIds = new Set(presence.identities.map(x => x.profileId).filter(Boolean));
  // KI-Bewohner (lebendige Welt) haben keine Presence-Session – ihr
  // Online-Status kommt aus der Simulation (store.aiOnline).
  for (const p of data.profiles) p.online = onlineProfileIds.has(p.id) || R.aiIsOnline(ranking, p.id);
  let guestNo = 0;
  const onlinePeople = presence.identities.map(x => {
    if (x.profileId) {
      const p = data.profiles.find(y => y.id === x.profileId);
      return p ? { id:p.id, name:p.name, title:p.title, level:p.level, avatar:p.avatar,
        avatarImg:p.avatarImg, color:p.color, own:p.own, guest:false, online:true,
        activity: p.activity || null }
        : { id:x.profileId, name:'Spieler', guest:false, online:true };
    }
    guestNo++;
    return { id:'guest-online-' + guestNo, name:'Gast', guest:true, online:true };
  }).sort((a,b) => Number(b.own||false)-Number(a.own||false) || a.name.localeCompare(b.name,'de'));
  // Online-KI-Bewohner in die „Gerade online“-Liste aufnehmen und in
  // der Online-Anzeige mitzählen (lebendige Welt).
  for (const p of data.profiles) {
    if (p.ai && p.online && !onlinePeople.some(x => x.id === p.id))
      onlinePeople.push({ id:p.id, name:p.name, title:p.title, level:p.level, avatar:p.avatar,
        avatarImg:p.avatarImg, color:p.color, own:false, guest:false, online:true, ai:true,
        activity: p.activity || null });
  }
  const payload = {
    ...data,
    friendsOnline: data.profiles.filter(p => p.friend && p.online).length,
    onlinePlayers: presence.total + R.aiOnlineIds(ranking).length,
    onlineProfiles: presence.profiles,
    onlineGuests: presence.guests,
    onlinePeople,
    onlineGames: activeTables.length,
    waitingGames: activeTables.filter(t => t.phase === 'lobby').length,
    runningGames: activeTables.filter(t => t.phase !== 'lobby').length,
    openGames: openGamesList(),
  };
  // Hauptmenü-Polling braucht nur Zähler, Chat-Polling keine Profil-Liste
  // mit Selfie-Avataren. So bleibt der Datenverkehr klein.
  if (opts.summary) { delete payload.profiles; delete payload.chat; delete payload.onlinePeople; }
  if (opts.chatOnly) { delete payload.profiles; delete payload.onlinePeople; }
  return payload;
}
// Beendetes Spiel genau einmal werten (recordGame prüft Tutorial/Doppel).
function berlinDateKey(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone:'Europe/Berlin', year:'numeric', month:'2-digit', day:'2-digit' }).format(now);
}
function recordSeries(t) {
  if (!t.series || t.phase !== 'gameEnd' || t.seriesRecorded) return;
  t.seriesRecorded = true;
  for (const p of t.players) {
    const key = p.profileId || ((p.isGuest ? 'guest:' : 'bot:') + p.name);
    t.series.scores[key] = (t.series.scores[key] || 0) + (p.score || 0);
    const prof = p.profileId ? ranking.players[p.profileId] : null;
    const level = prof ? R.progressForXp(prof.xp || 0).level : null;
    t.series.names[key] = p.isGuest ? p.name
      : `${p.title ? p.title + ' ' : ''}${p.name}${level ? ' · Lv. ' + level : ''}`;
  }
  if (t.series.current >= t.series.games) {
    t.series.finished = true;
    const best = Object.entries(t.series.scores).sort((a,b)=>b[1]-a[1])[0];
    t.series.winner = best ? best[0] : null;
    t.series.winnerName = best ? t.series.names[best[0]] : null;
    if (best && !best[0].startsWith('bot:')) {
      const ach = R.evaluateAchievements(ranking, t, { seriesWinnerId: best[0] });
      if (ach.length) t.achievementAward = [...(t.achievementAward||[]), ...ach];
      saveRanking();
    }
  }
}
// --- Spiel-Statistik: Partie je Tisch genau einmal vermerken ---
// Beim Spielstart werden Zeitpunkt, echte Spieler und eine etwaige
// KI-Bewohner-Beteiligung auf dem Tisch festgehalten (flüchtige
// _stats*-Felder). Beim Abschluss (reguläres Ende, Auflösung oder
// Aufräum-Lauf) entsteht daraus genau ein Eintrag im Store. Reine
// KI-Partien untereinander laufen nie über Tische und fehlen hier
// darum vollständig; Dev-/Tutorial-Tische werden nicht gezählt.
function stampStatsStart(t) {
  if (!t || t.dev || t.tutorial) return;
  t._statsStartedAt = Date.now();
  t._statsHumans = (t.players || []).map((p, i) => ({ p, seat: typeof p.seat === 'number' ? p.seat : i }))
    .filter(x => x.p.claimed && !x.p.isBot)
    .map(x => ({ seat: x.seat, name: x.p.name || 'Spieler', profileId: x.p.profileId || '', guest: !!x.p.isGuest }));
  t._statsLeaves = [];
  const resident = (t.players || []).find(p => p.aiResident);
  t._statsAi = resident ? (t.aiHost ? 'host' : 'joined') : null;
}
// Spiel-Statistik: festhalten, wenn ein echter Spieler eine LAUFENDE
// Partie verlässt (bewusst per „leave“ oder per Kick-Abstimmung) –
// mit Runde und Phase in dem Moment. So zeigt der Abbruch-Eintrag
// später, wer zuerst/zuletzt ging und wie weit die Partie war.
// Muss VOR E.leaveTable laufen (danach ist der Platz ein Bot).
function noteStatsLeave(t, seat, how) {
  if (!t || t.dev || t.tutorial || !t._statsStartedAt) return;
  if (t.phase === 'lobby') return;
  const p = (t.players || [])[seat];
  if (!p || !p.claimed || p.isBot) return;
  if (!(t._statsHumans || []).some(h => h.seat === seat)) return;
  (t._statsLeaves = t._statsLeaves || []).push(
    { name: p.name || 'Spieler', seat, round: t.round || 0, phase: t.phase || '', how: how || 'leave' });
  if (t._statsLeaves.length > 6) t._statsLeaves.splice(0, t._statsLeaves.length - 6);
}
function startGameTracked(t, rng) {
  E.startGame(t, rng);
  stampStatsStart(t);
}
function finalizeStatsGame(t, outcome, abortReason) {
  if (!t || t.dev || t.tutorial || t._statsRecorded || !t._statsStartedAt) return;
  if (!t._statsHumans || !t._statsHumans.length) return; // keine echten Spieler → keine Partie
  t._statsRecorded = true;
  const now = Date.now();
  const twists = [];
  if (t.einfarbig) twists.push('Einfarben-Fluch');
  if (t.grossmagier) twists.push('Großmagier-Modus');
  if (t.trumpFirstRound) twists.push('Runde 1 mit Trumpf');
  if (t.tournament) twists.push('Schatten-Turnier');
  // Vertiefte Ergebnis-Daten je echtem Spieler: Punkte und
  // Platzierung (bei Abbruch der Stand in dem Moment), EP nur bei
  // regulärem Ende (Formel der Engine-Wertung), Ansage-Treffer und
  // der kumulative Punkteverlauf aus dem Spielverlauf (history-
  // Zeilen tragen je Runde und Platz bid/tricks und den Punktestand
  // nach der Runde). Dazu Aussteiger-Vermerke und die Punkte-
  // Spannweite über alle Plätze (knapp vs. Kantersieg).
  const placeMap = R.placements(t);
  const leaves = Array.isArray(t._statsLeaves) ? t._statsLeaves : [];
  const scores = (t._statsHumans || []).map(h => {
    const p = (t.players || [])[h.seat];
    const rows = [];
    for (const hist of (t.history || [])) {
      const row = (hist.rows || []).find(r => r.seat === h.seat);
      if (row) rows.push(row);
    }
    return {
      name: h.name, seat: h.seat, guest: !!h.guest,
      points: p ? (p.score || 0) : (rows.length ? (rows[rows.length - 1].score || 0) : 0),
      place: placeMap[h.seat] ? placeMap[h.seat].place : null,
      xp: outcome === 'finished' && p ? R.gameXp(t, p, placeMap[h.seat]).total : null,
      bidExact: rows.filter(r => r.bid === r.tricks).length,
      bidRounds: rows.length,
      progression: rows.map(r => r.score || 0),
      left: leaves.some(l => l.seat === h.seat),
    };
  });
  const allScores = (t.players || []).map(p => p.score || 0);
  const descScores = [...allScores].sort((a, b) => b - a);
  const lastLeave = leaves.length ? leaves[leaves.length - 1] : null;
  R.statsRecordGameEntry(ranking, {
    tableId: t.id, startedAt: t._statsStartedAt, endedAt: now,
    durationMs: Math.min(Math.max(0, now - t._statsStartedAt), 6 * 3600e3),
    pack: t.mode, packLabel: t.modeLabel,
    bidMode: t.bidMode, bidModeLabel: t.bidModeLabel, plusMinus: !!t.plusMinus,
    twists, playerCount: t.playerCount,
    humans: t._statsHumans.map(h => h.name),
    difficulty: t.difficulty, difficultyLabel: t.difficultyLabel,
    daily: !!t.daily,
    dailyVariant: t.daily ? (E.dailyVariant(t.dailyDate || berlinDateKey()).key || null) : null,
    aiResident: t._statsAi || null,
    outcome, abortReason: abortReason || null,
    roundsPlayed: outcome === 'finished' ? (t.totalRounds || (t.history || []).length) : (t.history || []).length,
    totalRounds: t.totalRounds || 0,
    rematch: !!t._statsIsRematch,
    scores,
    leaves: leaves.map(l => ({ name: l.name, round: l.round, phase: l.phase, how: l.how })),
    leftFirst: leaves.length ? leaves[0].name : null,
    leftLast: lastLeave ? lastLeave.name : null,
    lastLeaveRound: lastLeave ? lastLeave.round : null,
    lastLeavePhase: lastLeave ? lastLeave.phase : null,
    scoreSpread: allScores.length ? Math.max(...allScores) - Math.min(...allScores) : null,
    winMargin: descScores.length > 1 ? descScores[0] - descScores[1] : null,
  });
  saveRanking();
}
function maybeRecordRanking(t) {
  // Spiel-Statistik zuerst: Das reguläre Spielende wird hier (über
  // view()/Aktionen) zuverlässig zuerst bemerkt. Ist am Ende kein
  // Mensch mehr am Tisch (z. B. letzter Spieler per Abstimmung
  // rausgekickt, Bots haben zu Ende gespielt), zählt die Partie als
  // abgebrochen statt als beendet.
  if (t && t.phase === 'gameEnd') {
    // Ende-Zeitpunkt merken: Der Geister-Aufräumer löscht beendete
    // Tische nach kurzer Nachfrist (Ergebnis/Revanche kurz ansehen
    // geht weiter, aber kein ewiges Wiederherstellen als Zombie).
    if (!t.endedAt) { t.endedAt = Date.now(); saveSoon(); }
    const humansStill = (t.players || []).some(p => p.claimed && !p.isBot);
    finalizeStatsGame(t, humansStill ? 'finished' : 'aborted', humansStill ? null : 'alle-weg');
  }
  // Entwickler-Testspiele (Dev-Tool) werden NIE gewertet: keine
  // Rangliste, keine Liga-Punkte, keine EP, keine Erfolge.
  if (t.dev) return null;
  recordSeries(t);
  const award = R.recordGame(ranking, t, berlinDateKey());
  if (award) {
    t.rankingAward = award;
    if (award.dailyAward) t.dailyAward = award.dailyAward;
    if (award.achievements && award.achievements.length)
      t.achievementAward = [...(t.achievementAward||[]), ...award.achievements];
    saveRanking(); saveSoon();
  }
  return award;
}
// Komplett-Reset-Sperre: Meldet ein Client eine Store-Generation,
// die nicht der aktuellen entspricht, stammt seine lokale Profil-
// Identität von vor dem Reset. Solche Anfragen dürfen das alte
// Profil NICHT still wieder anlegen (kein Upsert) – der Client
// verwirft die Identität und der Spieler erstellt bewusst ein
// neues Profil.
// Verschärfung (Epoche 2): Die Epochen-Angabe allein reicht nicht –
// nach dem ersten Reset legte ein alter Client Dennis' Profil per
// Heartbeat OHNE Epochen-Angabe still wieder an. Darum gilt jetzt
// unabhängig von der Generation: Ein Profil entsteht NUR über den
// ausdrücklichen Profil-Erstellen-Ablauf (POST /api/profile mit
// create:true aus dem Profil-Formular) oder über einen Fortschritts-
// Snapshot der laufenden Generation (Restore). Heartbeat/Presence,
// Freunde, Chat, DMs und Mail-Kopplung dürfen unbekannte Profil-IDs
// NICHT anlegen – sie antworten stattdessen mit dem Reset-Signal,
// worauf der Client seine lokale Identität verwirft.
const staleClientEpoch = b => !!b && b.storeEpoch !== null && b.storeEpoch !== undefined
  && Number.isFinite(Number(b.storeEpoch)) && Number(b.storeEpoch) !== R.STORE_EPOCH;
const profileKnown = id => !!(id && ranking.players[id]);
const resetSignal = extra => ({ ok: true, reset: true, storeEpoch: R.STORE_EPOCH, ...(extra || {}) });
function cloneForRematch(old, requesterSeat, nextSeries) {
  const host = old.players[requesterSeat];
  const series = nextSeries && old.series && !old.series.finished
    ? { ...old.series, current: old.series.current + 1, scores:{...old.series.scores}, names:{...old.series.names} }
    : (old.series ? { games:old.series.games, current:1, scores:{}, names:{}, finished:false, winner:null } : null);
  const hostToken = token();
  const t = E.createTable({
    hostName: host.name, hostToken,
    profile: { id:host.profileId, guest:!!host.isGuest, name:host.name, avatar:host.avatar, avatarImg:host.avatarImg, title:host.title, color:host.color, cardBack:host.cardBack },
    playerCount: old.playerCount, totalRounds: old.tournament ? undefined : old.totalRounds,
    rounds: old.tournament ? 'turnier' : undefined,
    mode: old.mode, specials: old.specials, bidMode: old.bidMode, plusMinus: old.plusMinus,
    einfarbig: old.einfarbig, grossmagier: old.grossmagier, trumpFirstRound: old.trumpFirstRound, difficulty: old.difficulty,
    tempo: old.tempo, announce: old.announce, series,
  });
  tables.set(t.id, t); touch(t);
  // Spiel-Statistik: Revanche am alten Eintrag vermerken, neuen
  // Tisch als Revanche kennzeichnen (Serien-Fortsetzung zählt nicht).
  if (!nextSeries) { R.statsMarkRematch(ranking, old.id); t._statsIsRematch = true; saveRanking(); }
  old.rematchId = t.id; old.version++; saveSoon();
  return { tableId:t.id, token:hostToken, seat:0 };
}
// Revanche mit bestätigten Mitspielern: neuer Tisch mit denselben
// Einstellungen, die bestätigten Menschen sitzen in ihrer alten
// Reihenfolge (neue Tokens), freie Plätze füllen Bots – und das Spiel
// startet SOFORT, ohne Menü und ohne Lobby-Warterei.
function createRematchTableMulti(old, yesSeats, nextSeries) {
  const profOf = p => ({ id:p.profileId, guest:!!p.isGuest, name:p.name, avatar:p.avatar, avatarImg:p.avatarImg, title:p.title, color:p.color, cardBack:p.cardBack });
  const series = nextSeries && old.series && !old.series.finished
    ? { ...old.series, current: old.series.current + 1, scores:{...old.series.scores}, names:{...old.series.names} }
    : (old.series ? { games:old.series.games, current:1, scores:{}, names:{}, finished:false, winner:null } : null);
  const host = old.players[yesSeats[0]];
  const hostToken = token();
  const t = E.createTable({
    hostName: host.name, hostToken, profile: profOf(host),
    playerCount: old.playerCount, totalRounds: old.tournament ? undefined : old.totalRounds,
    rounds: old.tournament ? 'turnier' : undefined,
    mode: old.mode, specials: old.specials, bidMode: old.bidMode, plusMinus: old.plusMinus,
    einfarbig: old.einfarbig, grossmagier: old.grossmagier, trumpFirstRound: old.trumpFirstRound, difficulty: old.difficulty,
    tempo: old.tempo, announce: old.announce, series,
  });
  tables.set(t.id, t);
  const seats = { [yesSeats[0]]: { token: hostToken, seat: 0 } };
  for (const s of yesSeats.slice(1)) {
    const tok = token();
    const joined = E.joinTable(t, old.players[s].name, tok, profOf(old.players[s]));
    seats[s] = { token: tok, seat: joined.seat };
  }
  old.rematchId = t.id; old.version++;
  // Spiel-Statistik: Revanche am alten Eintrag vermerken, neuen
  // Tisch als Revanche kennzeichnen (Serien-Fortsetzung zählt nicht).
  if (!nextSeries) { R.statsMarkRematch(ranking, old.id); t._statsIsRematch = true; saveRanking(); }
  startGameTracked(t); // Bots füllen auf, Spiel läuft direkt los
  touch(t); saveSoon();
  return { tableId: t.id, seats };
}
// Revanche-Abstimmung am Tisch: Bots zählen als dabei, jeder Mensch
// muss selbst bestätigen. Wer ablehnt oder sich nicht meldet (30 s),
// ist raus – die Revanche startet ohne ihn, ein Bot füllt auf.
function startRematchVote(t, seat, type) {
  t.rematchVote = { by: seat, type, yes: [seat], no: [], deadline: Date.now() + REMATCH_VOTE_MS };
  t.version++;
}
function checkRematchResolve(t) {
  const v = t.rematchVote; if (!v) return;
  if (humanSeats(t).every(s => v.yes.includes(s) || v.no.includes(s))) resolveRematch(t);
}
function resolveRematch(t) {
  const v = t.rematchVote; if (!v) return;
  t.rematchVote = null;
  const yes = humanSeats(t).filter(s => v.yes.includes(s));
  if (!yes.length) { t.version++; return; }
  const made = createRematchTableMulti(t, yes, v.type === 'nextSeries');
  t.rematchSeats = made.seats;
  t.rematchTableId = made.tableId;
  t.rematchGone = true; // für alle, die nicht dabei sind (Client zeigt Hinweis)
  t.version++; saveSoon();
}
// Bot-Takt: ruhiges Tempo, Ansagen abwarten.
// Wichtig: Jeder Timer muss sich beim Feuern selbst löschen (t._timer = null),
// sonst blockiert der abgelaufene Timer jeden weiteren Bot-Schritt und das
// Spiel hängt (z. B. Bot sagt in Runde 2 nicht an). Zusätzlich startet das
// Client-Polling den Takt bei Bedarf neu (siehe GET unten).
const BOT_MS = +process.env.SHADOWTRICK_BOT_MS || 2600; // nur für Tests verkürzbar
const FAST = BOT_MS < 2600;
// Zug-Uhr in Spielen mit echten Mitspielern: 60 s Ziehzeit pro Zug,
// danach spielt der Server automatisch einen einfachen Bot-Zug.
// Revanche-Bestätigung: 30 s Zeit, sich zu melden, sonst startet die
// Revanche ohne den Spieler (Bot füllt auf).
// Zug-Uhr: 90 Sekunden pro Spieler und Zug (Dennis' Vorgabe – vorher
// standen hier fälschlich 60). Läuft sie ab, stimmen die anderen
// menschlichen Spieler ab, ob der Inaktive rausfliegt (Kick-Abstimmung,
// 30 s). Solange der Spieler am Zug getrennt ist (kein Polling), friert
// die Uhr ein – kein Ablauf, kein Auto-Zug, keine Abstimmung gegen
// jemanden, der gerade offline ist (Fehler Runde 8/8, Dennis).
const TURN_MS = +process.env.SHADOWTRICK_TURN_MS || 90000;
const KICK_VOTE_MS = +process.env.SHADOWTRICK_KICK_VOTE_MS || 30000;
// Offline-Schwelle der Zug-Uhr: Ein verbundener Client pollt alle
// ~0,9 s – wer deutlich länger nichts von sich hören lässt, ist
// getrennt. 8 s sind weit über dem Poll-Rhythmus (auch mit Netz-
// Rucklern) und weit unter der Zug-Zeit, damit ein Abbruch praktisch
// immer VOR dem Ablauf auffällt und die Uhr einfriert statt abläuft.
const SEAT_OFFLINE_MS = +process.env.SHADOWTRICK_OFFLINE_MS || 8000;
const REMATCH_VOTE_MS = +process.env.SHADOWTRICK_REMATCH_MS || 30000;
const humanSeats = t => t.players.filter(p => p.claimed && !p.isBot).map(p => p.seat);
// --- Bereit-System (Dennis) ---
// Der Gastgeber behält seinen Start-Knopf, aber starten geht erst,
// wenn alle anwesenden menschlichen GÄSTE „Bereit“ gedrückt haben.
// Bots und KI-Bewohner (als Gäste) zählen immer als bereit und
// blockieren nichts. Serverseitig erzwungen, nicht nur im Client.
const lobbyGuestsNotReady = t => (t.players || []).filter(p =>
  p.claimed && !p.isBot && p.seat !== (t.hostSeat ?? 0) && !p.ready);
// --- Start-Countdown (Dennis) ---
// Sobald alle menschlichen Gäste bereit sind (und mindestens einer
// anwesend ist), läuft ein serverseitiger Countdown von 5 s – für
// alle in der Lobby gleich sichtbar (View-Feld startCountdown mit
// Restsekunden). Läuft er ungestört ab, startet die Partie
// automatisch, genau einmal – der Gastgeber muss dann nicht mehr
// selbst drücken (darf es aber vor Ablauf jederzeit, wie in v115).
// Gilt für Menschen- und Bewohner-Gastgeber gleichermaßen. Bricht
// die Bedingung weg (Gast nimmt „Bereit“ zurück) oder ändert sich
// die Besetzung (Beitritt/Verlassen), wird der Countdown
// abgebrochen und neu bewertet – niemand legt ungewollt los und
// niemand hängt endlos (der 1-s-Takt pflegt alle Countdowns als
// Wachhund, Fehler werden protokolliert statt verschluckt).
// Sonderfall: Gastgeber ganz allein (keine menschlichen Gäste) –
// kein Countdown, Direktstart per Knopf wie bisher.
const START_COUNTDOWN_MS = +process.env.SHADOWTRICK_START_COUNTDOWN_MS || 5000;
function startConditionMet(t) {
  if (!t || t.phase !== 'lobby') return false;
  const guests = (t.players || []).filter(p =>
    p.claimed && !p.isBot && p.seat !== (t.hostSeat ?? 0));
  return guests.length > 0 && guests.every(p => p.ready);
}
function refreshStartCountdown(t, now = Date.now()) {
  if (!t) return;
  if (!startConditionMet(t)) {
    if (t.startCountdown) { t.startCountdown = null; t.version++; }
    return;
  }
  if (!t.startCountdown) {
    t.startCountdown = { endsAt: now + START_COUNTDOWN_MS };
    t.version++;
  }
}
// Besetzung hat sich geändert (Beitritt/Verlassen): laufenden
// Countdown verwerfen und frisch bewerten – die Partie startet
// frühestens einen vollen Countdown nach der letzten Änderung.
function restartStartCountdown(t, now = Date.now()) {
  if (t && t.startCountdown) { t.startCountdown = null; t.version++; }
  refreshStartCountdown(t, now);
}
// Ablauf eines fälligen Countdowns: genau einmal starten (der
// Countdown wird vorher gelöscht, die Phase wechselt – ein zweiter
// Ablauf desselben Countdowns ist damit ausgeschlossen).
function startCountdownTick(t, now = Date.now()) {
  const cd = t && t.startCountdown;
  if (!cd) return false;
  if (!startConditionMet(t)) { t.startCountdown = null; t.version++; return false; }
  if (now < cd.endsAt) return false;
  t.startCountdown = null;
  try { startGameTracked(t); }
  catch (e) { console.error('Auto-Start nach Countdown fehlgeschlagen:', e.message); return false; }
  touch(t);
  return true;
}
// Wachhund: Countdowns aller Lobbys pflegen und fällige starten –
// fängt auch verlorene Auslöser-Ereignisse ab (1-s-Takt + Tests).
function lobbyCountdownTick(now = Date.now()) {
  for (const t of tables.values()) {
    if (t.phase !== 'lobby') { if (t.startCountdown) t.startCountdown = null; continue; }
    refreshStartCountdown(t, now);
    startCountdownTick(t, now);
  }
}
// Bewohner-Gastgeber: Er „startet“ seine Lobby über denselben
// Countdown – sobald alle menschlichen Gäste bereit sind, läuft er
// los, und der Ablauf startet die Partie (kein Sofort-Start mehr,
// kein Zwangs-Start nach bloßer Zeit, kein Start bei unbereitem
// Gast). Geprüft bei jedem Ereignis und als Wachhund im Sozial-Takt.
function maybeStartAiLobby(t, now = Date.now()) {
  if (!t || !t.aiHost || t.phase !== 'lobby') return false;
  if (!t.players.some(p => p.claimed && !p.isBot)) return false;
  refreshStartCountdown(t, now);
  return startCountdownTick(t, now);
}
// Pausen, damit man jede Karte auf dem Tisch sehen kann (Dennis: kein
// Instant-Verlieren): nach jeder gespielten Karte 1,4 s, am Stichende
// liegt der volle Stich 1,9 s, bevor Gewinner-Ansage/Einsammeln kommen.
const CARD_PAUSE_MS = +process.env.SHADOWTRICK_CARD_PAUSE_MS || (FAST ? BOT_MS : 1400);
const TRICK_PAUSE_MS = +process.env.SHADOWTRICK_TRICK_PAUSE_MS || (FAST ? BOT_MS : 1900);
// Schwierigkeit steuert auch das Tempo: Lehrling (und Tutorial)
// deutlich gemütlicher, Bannkreis-Meister einen Tick flotter.
function pace(t) {
  // Dev-Testspiele laufen flott durch: Karten sollen schnell nacheinander
  // prüfbar sein, ohne die langen Lese-Pausen des echten Spiels.
  if (t.dev) return { card: 150, trick: 250, collect: 500, announce: 0.08, delayFactor: 0.08 };
  if (FAST) return { card: CARD_PAUSE_MS, trick: TRICK_PAUSE_MS, collect: BOT_MS, announce: 1, delayFactor: 1 };
  let base;
  if (t.tutorialSpecial)
    // Sonderkarten-Tutorial läuft flotter (Dennis): alle Pausen gut
    // ein Drittel kürzer als im (ebenfalls gemütlichen) Basis-Tutorial,
    // damit es sich nicht zieht. Nur dieser Modus – sonst nichts.
    base = { card: 1550, trick: 2100, collect: 5850, announce: 1.1 };
  else if (t.difficulty === 'lehrling' || t.tutorial)
    base = { card: 2400, trick: 3200, collect: 9000, announce: 1.7 };
  else if (t.difficulty === 'bannkreis')
    base = { card: 1200, trick: 1700, collect: 5500, announce: 0.9 };
  else if (t.difficulty === 'erzmagier')
    // Erzmagier rechnet jeden Zug durch – einen Tick bedächtiger,
    // damit die Simulation in die Denkpause passt.
    base = { card: 1500, trick: 1900, collect: 6000, announce: 0.95 };
  else
    base = { card: CARD_PAUSE_MS, trick: TRICK_PAUSE_MS, collect: 6000, announce: 1 };
  // Optionen des Gastgebers: Tempo skaliert alle Pausen, Ansagen-Dauer
  // skaliert nur, wie lange Ansagen stehen bleiben.
  const tempoFactor = t.tempoFactor || 1;
  // Auch die clientseitigen Ansage-Verzögerungen (delayFactor) ziehen
  // im Sonderkarten-Tutorial im selben Maß an (~35 % flotter).
  const delayFactor = tempoFactor * (t.tutorialSpecial ? 0.65 : 1);
  return { card: base.card * tempoFactor, trick: base.trick * tempoFactor,
    collect: base.collect * tempoFactor,
    announce: base.announce * (t.announceFactor || 1), delayFactor };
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
  // Level/Ladder kommen aus dem serverseitigen Profil, nicht vom Client.
  // Gäste und Füll-Bots haben kein Level; Füll-Bots behalten Titel +
  // BOT-Badge. KI-Bewohner dagegen rendern optisch exakt wie echte
  // Profil-Spieler: Level/Punkte/Liga aus ihrem Profil, kein
  // BOT-Vermerk (intern bleiben sie für die Wertung Bots).
  for (const vp of v.players) {
    const tp = t.players[vp.seat];
    const prof = tp && tp.profileId ? ranking.players[tp.profileId] : null;
    if (tp && tp.profileId && !vp.isGuest && (!vp.isBot || tp.aiResident)) {
      const progress = R.progressForXp(prof ? prof.xp || 0 : 0);
      vp.xp = progress.xp; vp.level = progress.level;
      vp.ladderPoints = prof && prof.ladder ? prof.ladder.points : R.LADDER_START;
      vp.league = R.leagueForPoints(vp.ladderPoints);
    } else {
      vp.xp = null; vp.level = null; vp.ladderPoints = null; vp.league = null;
    }
  }
  v.paceWaitMs = Math.max(0, (t._paceUntil || 0) - Date.now());
  const pc = pace(t);
  v.tempoFactor = pc.delayFactor; v.announceFactor = pc.announce;
  // Start-Countdown (Bereit-System): Läuft, sobald alle
  // menschlichen Gäste bereit sind; alle Clients sehen denselben
  // Server-Zustand inkl. Restsekunden.
  v.startCountdown = null;
  if (t.phase === 'lobby' && t.startCountdown) {
    v.startCountdown = { endsAt: t.startCountdown.endsAt,
      seconds: Math.max(0, Math.ceil((t.startCountdown.endsAt - Date.now()) / 1000)) };
  }
  // Zug-Uhr: nur in Spielen mit echten Mitspielern. Der Client zeigt
  // den Countdown für den Spieler, der dran ist.
  v.turnClock = null;
  if (humanSeats(t).length >= 2 && !t.paused) {
    const actor = turnActor(t);
    if (actor !== null && t._turnSince) v.turnClock = { seat: actor, deadline: t._turnSince + TURN_MS, limit: Math.round(TURN_MS / 1000), frozen: !!t._clockFrozen };
  }
  v.timeoutNote = t.timeoutNote && Date.now() - t.timeoutNote.at < 20000 ? t.timeoutNote : null;
  // Kick-Abstimmung (Zug-Uhr abgelaufen): die anderen menschlichen
  // Spieler stimmen ab; der Betroffene sieht nur, dass abgestimmt wird.
  v.kickVote = null;
  if (t.kickVote) {
    const kv = t.kickVote;
    v.kickVote = { seat: kv.seat, name: t.players[kv.seat] ? t.players[kv.seat].name : 'Spieler',
      yes: kv.yes, no: kv.no,
      waiting: humanSeats(t).filter(s => s !== kv.seat && !kv.yes.includes(s) && !kv.no.includes(s)),
      deadline: kv.deadline };
  }

  // Revanche-Abstimmung und fertige Revanche (eigener neuer Zugang).
  v.rematchVote = null;
  if (t.rematchVote) {
    v.rematchVote = { by: t.rematchVote.by, type: t.rematchVote.type,
      yes: t.rematchVote.yes, no: t.rematchVote.no,
      waiting: humanSeats(t).filter(s => !t.rematchVote.yes.includes(s) && !t.rematchVote.no.includes(s)),
      deadline: t.rematchVote.deadline };
  }
  v.myRematch = (seat !== null && seat !== undefined && t.rematchSeats && t.rematchSeats[seat])
    ? { tableId: t.rematchTableId, token: t.rematchSeats[seat].token, seat: t.rematchSeats[seat].seat } : null;
  v.rematchGone = !!t.rematchGone && !v.myRematch;
  // Wiedereinstieg (v129): Gehört der anfragende Sitz zu einem
  // Away-Platz (freiwillig verlassen, Bot spielt weiter), sagt die
  // Ansicht das dem Client – der übernimmt den Platz dann per
  // „reclaim“-Aktion vom Bot zurück.
  v.awaySeat = (seat !== null && seat !== undefined && t.players[seat] && t.players[seat].away) ? seat : null;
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
  if (t.dev) return 0; // Dev-Test: Ansagen nicht abwarten, Bots ziehen sofort weiter
  const wait = announceWait(t, beforeSeq);
  if (!FAST && t.eventSeq > beforeSeq) t._holdUntil = Date.now() + wait;
  return wait;
}
// --- Zug-Uhr: nur in Spielen mit echten Mitspielern (mind. 2 Menschen).
// Wer dran ist (Spielen, Ansagen, Trumpf-/Dieb-/Sturmwirbel-Wahl,
// Klingentänzer-Weitergeben), hat 90 Sekunden (TURN_MS) Zeit. Läuft
// die Zeit ab, stimmen die anderen menschlichen Spieler ab, ob der
// Inaktive rausfliegt (Bot übernimmt) oder bleibt (dann EIN Auto-Zug
// mit einfacher Bot-Logik und frischer Uhr). Ist der Spieler am Zug
// getrennt, friert die Uhr ein (siehe turnClockTick).
function turnActor(t) {
  if (!t || t.paused || t.phase === 'lobby' || t.phase === 'gameEnd') return null;
  const isHuman = s => { const p = t.players[s]; return !!p && p.claimed && !p.isBot; };
  if (t.phase === 'playing') return isHuman(t.current) ? t.current : null;
  if (t.phase === 'bidding') {
    if ((t.bidMode || 'offen') === 'offen') return isHuman(t.current) ? t.current : null;
    const p = t.players.find(x => x.claimed && !x.isBot && x.bid === null);
    return p ? p.seat : null;
  }
  if (t.phase === 'trumpChoice' || t.phase === 'diebChoice' || t.phase === 'wolkeChoice')
    return t.pending && isHuman(t.pending.seat) ? t.pending.seat : null;
  if (t.phase === 'jongleurPass') {
    const p = t.players.find(x => x.claimed && !x.isBot && !(x.seat in (t.pending.choices || {})));
    return p ? p.seat : null;
  }
  return null;
}
function turnKey(t, actor) {
  // Ändert sich bei jedem Spielfortschritt → die Uhr startet neu.
  const bidsDone = t.players.filter(p => p.bid !== null).length;
  const passDone = t.pending && t.pending.choices ? Object.keys(t.pending.choices).length : 0;
  return [t.phase, actor, t.round, t.trick.length, bidsDone, passDone].join('|');
}
// Notausgang, wenn die Bot-Logik für einen Auto-Zug wirft: irgendein
// legaler Zug, stur der Reihe nach – damit ein Auto-Zug den Tisch NIE
// festfährt (ein werfender Auto-Zug ließ früher Uhr + Spiel für immer
// auf demselben Zug stehen: Uhr bei 0, Spieler konnte nichts machen).
function fallbackMove(t, seat) {
  const p = t.players[seat];
  if (t.phase === 'playing') {
    for (const cardId of E.legalCards(t, seat)) {
      for (const choice of [undefined, ...E.SUITS]) {
        try { E.playCard(t, seat, cardId, choice); return; } catch {}
      }
    }
    throw new Error('Kein legaler Notzug gefunden.');
  }
  if (t.phase === 'bidding') {
    const cards = E.cardsThisRound(t);
    for (const n of [0, 1, cards]) { try { E.bid(t, seat, n); return; } catch {} }
    throw new Error('Kein legales Notgebot gefunden.');
  }
  if (t.phase === 'trumpChoice') { E.chooseTrump(t, seat, E.SUITS[0]); return; }
  if (t.phase === 'diebChoice') {
    const tgt = t.players.filter(x => x.seat !== seat && x.hand.length)[0];
    if (tgt) E.diebSwap(t, seat, tgt.seat, p.hand[0]);
    return;
  }
  if (t.phase === 'wolkeChoice') {
    try { E.wolkeAdjust(t, seat, 1); } catch { E.wolkeAdjust(t, seat, -1); }
    return;
  }
  if (t.phase === 'jongleurPass') { E.jongleurPass(t, seat, p.hand[0]); return; }
}
function autoMove(t, seat) {
  try { autoMoveInner(t, seat); return true; }
  catch (e) {
    console.error('autoMove', e.message);
    try { fallbackMove(t, seat); return true; }
    catch (e2) { console.error('autoMove-Notausgang', e2.message); return false; }
  }
}
function autoMoveInner(t, seat) {
  const lvl = 'schatten'; // einfache Bot-Logik, nur für diesen einen Zug
  const beforeSeq = t.eventSeq;
  const trickBefore = t.trick.length;
  if (t.phase === 'playing') { const m = E.botPlay(t, seat, Math.random, lvl); E.playCard(t, seat, m.cardId, m.choice); }
  else if (t.phase === 'bidding') E.bid(t, seat, E.botBid(t, seat, Math.random, lvl));
  else if (t.phase === 'trumpChoice') {
    const p = t.players[seat]; const counts = {};
    for (const h of p.hand) { const c = E.CARDS[h]; if (c.kind === 'suit') counts[c.suit] = (counts[c.suit] || 0) + 1; }
    E.chooseTrump(t, seat, E.SUITS.reduce((b, s) => (counts[s] || 0) > (counts[b] || 0) ? s : b, E.SUITS[0]));
  } else if (t.phase === 'diebChoice') {
    const p = t.players[seat];
    const tgt = t.players.filter(x => x.seat !== seat && x.hand.length).sort((a, b) => b.hand.length - a.hand.length)[0];
    if (!tgt) return;
    const give = p.hand.slice().sort((a, b) => (E.CARDS[a].value || 0) - (E.CARDS[b].value || 0))[0];
    E.diebSwap(t, seat, tgt.seat, give);
  } else if (t.phase === 'wolkeChoice') {
    const p = t.players[seat];
    E.wolkeAdjust(t, seat, p.bid >= E.cardsThisRound(t) ? -1 : p.bid <= 0 ? 1 : p.tricks >= p.bid ? 1 : -1);
  } else if (t.phase === 'jongleurPass') {
    const p = t.players[seat];
    const give = p.hand.slice().sort((a, b) => (E.CARDS[a].value || 0) - (E.CARDS[b].value || 0))[0];
    E.jongleurPass(t, seat, give);
  } else return;
  t.timeoutNote = { seat, name: t.players[seat].name, at: Date.now() };
  if (t.trick.length > trickBefore || t.phase === 'trickPause' || t.phase === 'diebChoice') noteCardPlayed(t);
  holdForAnnouncements(t, beforeSeq);
  maybeRecordRanking(t);
  t.version++;
  touch(t);
}
// Anwesenheit je Platz: Wer in den letzten SEAT_OFFLINE_MS per
// Tisch-Polling oder Aktion da war, gilt als verbunden.
function seatOnline(t, seat, now) {
  const seen = t._seatSeen && t._seatSeen[seat];
  return !!seen && now - seen <= SEAT_OFFLINE_MS;
}
// Kick-Abstimmung auswerten: Mehrheit der ÜBRIGEN menschlichen
// Spieler entscheidet. Sobald das Ergebnis rechnerisch feststeht
// (auch vor Fristende), wird aufgelöst.
function checkKickVote(t) {
  const kv = t.kickVote; if (!kv) return;
  const eligible = humanSeats(t).filter(s => s !== kv.seat).length;
  if (!eligible) { t.kickVote = null; return; }
  const needed = Math.floor(eligible / 2) + 1;
  if (kv.yes.length >= needed) return resolveKickVote(t, true);
  const remaining = eligible - kv.yes.length - kv.no.length;
  if (kv.yes.length + remaining < needed) return resolveKickVote(t, false);
  if (remaining <= 0) return resolveKickVote(t, kv.yes.length >= needed);
}
function resolveKickVote(t, passed) {
  const kv = t.kickVote; if (!kv) return;
  t.kickVote = null;
  const seat = kv.seat, p = t.players[seat];
  if (passed && p && p.claimed && !p.isBot) {
    // Rauswurf: Bot übernimmt den Platz (wie beim Verlassen), der
    // alte Zugang wird tot gelegt, der Rausgekickte bekommt beim
    // nächsten Polling ein klares „kicked“ statt eines Hängers.
    const name = p.name;
    t.kickedTokens = t.kickedTokens || {};
    for (const tok of [p.token, ...(p.tokens || [])]) if (tok) t.kickedTokens[tok] = seat;
    noteStatsLeave(t, seat, 'kick'); // Statistik: Aussteiger-Vermerk (vor der Bot-Übernahme)
    E.leaveTable(t, seat);
    t.timeoutNote = { seat, name, at: Date.now(), text: `🗳️ ${name} wurde per Abstimmung wegen Inaktivität rausgekickt – ein Bot spielt weiter.` };
  } else if (p) {
    // Abgelehnt oder Frist ohne Mehrheit: Spieler bleibt; als
    // Ausgleich für die abgelaufene Zeit EIN Auto-Zug wie bisher,
    // danach startet seine Uhr frisch (kein Abstimmungs-Dauerfeuer).
    // Vermerk NACH dem Auto-Zug setzen (der Auto-Zug setzt seinen
    // eigenen – der Abstimmungs-Ausgang ist die wichtigere Info).
    autoMove(t, seat);
    t.timeoutNote = { seat, name: p.name, at: Date.now(), text: `🗳️ Abstimmung: ${p.name} bleibt im Spiel.` };
  }
  t._turnKey = null; t._turnSince = Date.now();
  t.version++;
  touch(t); schedule(t);
}
function turnClockTick(t, now) {
  if (humanSeats(t).length < 2) { t._turnKey = null; t.kickVote = null; t._clockFrozen = false; return; }
  if (t.paused) { t._turnSince = now; return; } // Pause friert die Uhr ein
  // Laufende Kick-Abstimmung: Uhr steht, Fristende ohne Mehrheit
  // löst als „bleibt“ auf.
  if (t.kickVote) {
    if (now > t.kickVote.deadline) resolveKickVote(t, false);
    return;
  }
  const actor = turnActor(t);
  if (actor === null) { t._turnKey = null; t._clockFrozen = false; return; }
  const key = turnKey(t, actor);
  if (t._turnKey !== key) { t._turnKey = key; t._turnSince = now; t._clockFrozen = false; return; }
  // Spieler am Zug ist getrennt (Verbindung weg): Uhr einfrieren –
  // sie darf nicht gegen ihn ablaufen, kein Auto-Zug, keine
  // Abstimmung, solange er offline ist (Fehler Runde 8/8).
  if (!seatOnline(t, actor, now)) { t._turnSince = now; t._clockFrozen = true; return; }
  t._clockFrozen = false;
  if (now - (t._turnSince || now) >= TURN_MS) {
    // Zeit um (Dennis' Vorgabe): KEIN stiller Auto-Zug mehr – die
    // anderen menschlichen Spieler stimmen ab, ob der Inaktive
    // rausfliegt. Die Uhr steht, bis die Abstimmung entschieden ist.
    t.kickVote = { seat: actor, yes: [], no: [], deadline: now + KICK_VOTE_MS };
    t.version++;
    touch(t);
  }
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
  const firstDelay = t.dev ? 80
    : t.phase === 'trickPause' && t._trickPauseUntil
    ? Math.max(30, t._trickPauseUntil - Date.now())
    : (FAST ? BOT_MS : 900);
  arm(step, firstDelay, 'step');
}
// Offene (wartende) Spiele: nur Lobbys, die noch nicht gestartet sind,
// mit einem Gastgeber-Menschen – oder einer KI-Lobby (Bewohner als
// Gastgeber, t.aiHost). Keine Tokens oder privaten Daten.
function openGamesList() {
  const now = Date.now();
  return [...tables.values()]
    .filter(t => !t.dev && t.phase === 'lobby' && now - (t.lastSeen || 0) < 30 * 60e3
      && ((t.players || []).some(p => p.claimed && !p.isBot) || t.aiHost))
    .map(t => {
      const host = (t.players || [])[t.hostSeat ?? 0] || {};
      const humans = (t.players || []).filter(p => p.claimed && !p.isBot).length;
      const occupied = (t.players || []).filter(p => p.claimed).length;
      return { tableId: t.id, hostName: host.name || 'Spieler', hostTitle: host.title || '',
        hostProfileId: host.profileId || '', playerCount: t.playerCount,
        humans, occupied, freeSeats: Math.max(0, t.playerCount - occupied),
        totalRounds: t.totalRounds, mode: t.mode, modeLabel: t.modeLabel,
        specials: t.specials, deckSize: t.deckSize, difficultyLabel: t.difficultyLabel || '' };
    })
    .filter(g => g.freeSeats > 0);
}
// Einladungen leben nur so lange wie ihre Lobby: Tisch weg, Spiel
// gestartet oder Lobby geschlossen -> Einladung verfällt und wird aus
// dem Store geräumt. Pro Gastgeber sieht ein Eingeladener nur die
// neueste Einladung (keine drei offenen Spiele desselben Hosts).
function pruneInvites() {
  const now = Date.now();
  const before = (ranking.invites || []).length;
  const live = (ranking.invites || []).filter(i => {
    if (now - i.at >= 3600e3) return false;
    const t = tables.get(i.tableId);
    return !!t && t.phase === 'lobby';
  });
  const newest = new Map();
  for (const inv of live) {
    const key = inv.to + '|' + inv.from;
    if (!newest.has(key) || newest.get(key).at < inv.at) newest.set(key, inv);
  }
  ranking.invites = [...newest.values()];
  if (ranking.invites.length !== before) saveRanking();
  return ranking.invites;
}
// --- Entwickler-Testspiele (nur über die separate Seite /dev-test.html) ---
// Reines Prüf-Werkzeug, kein Teil des echten Spiels: Ein Testspiel läuft
// über die echte Engine, aber das Austeilen ist gesteuert – die gewählte
// Karte landet sicher auf der Hand von Sitz 0 (Dennis), der Trumpf kann
// vorgegeben werden. Dev-Tische sind mit t.dev markiert: Sie werden nie
// gewertet (siehe maybeRecordRanking), tauchen in keiner Lobby-/Online-
// Liste auf, werden nicht in die Tisch-Sicherung geschrieben und die
// Bots ziehen ohne die langen Lese-Pausen des echten Spiels.
// Fisher-Yates rückwärts: rng-Werte berechnen, die aus der Stapel-
// Reihenfolge von buildDeck exakt die gewünschte Reihenfolge machen.
function rngForDeckOrder(initial, target) {
  const cur = initial.slice();
  const seq = [];
  for (let i = cur.length - 1; i > 0; i--) {
    const m = cur.indexOf(target[i]);
    seq.push((m + 0.5) / (i + 1));
    [cur[i], cur[m]] = [cur[m], cur[i]];
  }
  let k = 0;
  return () => (k < seq.length ? seq[k++] : Math.random());
}
// Farblose Karten als „Trumpfkarte“ = kein Trumpf (keine Geber-Wahl wie
// bei Sturmwirbel/Klingentänzer, kein Tausch wie bei der Mondbestie).
const DEV_NO_TRUMP_CARDS = ['sonder-bombe','sonder-umkehr','sonder-fee','sonder-drache',
  'sonder-gestaltenwandler','sonder-bannkreis','sonder-nebel','sonder-dieb',
  'sonder-fluchweberin','sonder-bluttrinker'];
function createDevGame(b = {}) {
  const cardId = String(b.cardId || '');
  const full = E.buildDeck(E.SPECIALS);
  const target = full.find(c => c.id === cardId);
  if (!target || !['special', 'zauberer', 'narr'].includes(target.kind))
    throw new Error('Bitte eine Sonderkarte, einen Magier oder einen Gaukler wählen.');
  const trumpOpt = ['rot', 'blau', 'gruen', 'gelb', 'keiner', 'zufall'].includes(b.trump) ? b.trump : 'zufall';
  const playerCount = Math.min(6, Math.max(3, parseInt(b.playerCount, 10) || 4));
  const maxCards = Math.min(12, Math.floor((full.length - 1) / playerCount));
  const cards = Math.min(maxCards, Math.max(1, parseInt(b.cards, 10) || 6));
  const difficulty = ['lehrling', 'schatten', 'bannkreis', 'erzmagier'].includes(b.difficulty) ? b.difficulty : 'lehrling';
  // Trumpfkarte festlegen (wird nach dem Austeilen aufgedeckt).
  let trumpCardId;
  if (E.SUITS.includes(trumpOpt)) trumpCardId = trumpOpt + '-01';
  else if (trumpOpt === 'keiner') trumpCardId = DEV_NO_TRUMP_CARDS.find(id => id !== cardId);
  else { // Zufall: irgendeine übrige Karte, nur nicht die Mondbestie
    const rest = full.map(c => c.id).filter(id => id !== cardId && id !== 'sonder-werwolf');
    trumpCardId = rest[Math.floor(Math.random() * rest.length)];
  }
  // Austeilen planen: Die Engine teilt vom Stapelende aus (pop), reihum
  // ab Sitz 0. popOrder[s] ist die Karte, die als s-te vom Stapel geht.
  const pool = full.map(c => c.id).filter(id => id !== cardId && id !== trumpCardId);
  let werwolfAside = false;
  if (cardId !== 'sonder-werwolf') {
    // Mondbestie bleibt im Reststapel: Sonst tauscht ein Bot mit ihr und
    // bestimmt den Trumpf – der Test wäre nicht mehr kontrolliert. Nur
    // wenn sie selbst die Zielkarte ist, bekommt Dennis sie (echter
    // Mondbestie-Ablauf mit seiner Trumpfwahl).
    const wi = pool.indexOf('sonder-werwolf');
    if (wi >= 0) { pool.splice(wi, 1); werwolfAside = true; }
  }
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const slots = playerCount * cards;
  const popOrder = [cardId, ...pool.slice(0, slots - 1), trumpCardId];
  const leftover = pool.slice(slots - 1);
  if (werwolfAside) leftover.push('sonder-werwolf');
  const deckOrder = [...leftover, ...popOrder.slice().reverse()];
  const rng = rngForDeckOrder(full.map(c => c.id), deckOrder);
  const hostToken = token();
  const t = E.createTable({ hostName: 'Dennis (Dev)', hostToken, playerCount,
    totalRounds: cards, mode: 'custom', specials: E.SPECIALS, difficulty,
    trumpFirstRound: true, dev: true });
  // Bots füllen wie in startGame (wechselnde Profile aus dem Pool),
  // dann die Runde direkt auf die gewünschte Kartenzahl setzen
  // (Runde = Kartenzahl pro Spieler).
  const devPicks = E.pickBotProfiles(t.players.filter(p => !p.claimed).length, Math.random);
  let bi = 0;
  for (const p of t.players) if (!p.claimed) {
    const bp = devPicks[bi++] || { name: `Bot ${p.seat}`, avatar: 'sonder-nebel', title: '', color: '#b8a888' };
    p.isBot = true; p.isGuest = false; p.claimed = true; p.name = bp.name;
    p.avatar = bp.avatar; p.title = bp.title; p.color = bp.color; p.profileId = null;
  }
  t.round = cards - 1; t.dealer = -1; t.lastTrick = null;
  E.nextRound(t, rng);
  tables.set(t.id, t); touch(t);
  return { tableId: t.id, token: hostToken, seat: 0 };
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
        const creatorProf = E.normalizeProfile(b.profile, (b.name || 'Spieler 1'));
        let existingGame = seatInOtherGame(creatorProf, null);
        if (existingGame) {
          // Wartet die eigene Lobby noch, ist das kein Fehler, sondern
          // ein Wiedereinstieg: Die Setup-Ansicht fragt mit rejoinLobby
          // an und bekommt den Tisch zurückgemeldet – der Client hat
          // den Platz-Token gespeichert und steigt direkt wieder in
          // die bestehende Lobby ein, statt in einer Sackgasse zu
          // landen (Dennis: aus der Lobby per „← Zurück“ ins Setup
          // gegangen und kam nicht weiter).
          if (existingGame.phase === 'lobby' && b.rejoinLobby === true)
            return json(res, 200, { tableId: existingGame.id, existing: true, phase: 'lobby' });
          // Neuanlage ersetzt altes Spiel (Dennis, v129): Kein
          // Blockieren mehr – das alte Spiel wird aufgegeben
          // (Solo-Tisch/Lobby gelöscht, bei Mitspielern steigt er
          // aus und ein Bot übernimmt), dann wird frisch erstellt.
          replaceExistingGame(existingGame, creatorProf);
          existingGame = null;
        }
        // Auch ein Wiedereinstieg-Platz (freiwillig verlassene,
        // laufende Partie) wird durch die Neuanlage ersetzt: Der
        // Away-Vermerk fällt weg, die alte Partie läuft ohne ihn
        // als reines Bot-Spiel zu Ende.
        dropAwaySeat(creatorProf, null);
        const hostToken = token();
        const dailyDate = berlinDateKey();
        // Tages-Challenge: Die Variante des Tages (deterministisch aus
        // dem Datum) bestimmt Paket, Spielerzahl, Runden, Bot-Stärke
        // und Twists – für alle Spieler am selben Tag gleich.
        const dv = b.daily ? E.dailyVariant(dailyDate) : null;
        const t = E.createTable({ hostName: (b.name||'Spieler 1').slice(0,20), hostToken,
          profile: b.profile, playerCount: b.daily ? dv.playerCount : b.playerCount, rounds: b.rounds, mode: b.daily ? dv.mode : b.mode, specials: b.daily ? dv.specials : b.specials,
          bidMode: b.daily ? dv.bidMode : b.bidMode, plusMinus: true,
          einfarbig: b.daily ? dv.einfarbig : b.einfarbig, grossmagier: b.daily ? dv.grossmagier : b.grossmagier,
          trumpFirstRound: b.daily ? dv.trumpFirstRound : b.trumpFirstRound === true,
          difficulty: b.daily ? dv.difficulty : b.difficulty, tempo: b.tempo, announce: b.announce, tutorial: b.tutorial === true,
          tutorialSpecial: b.tutorialSpecial === true,
          daily: b.daily === true, dailyDate, dailySpec: dv, seed: b.daily ? 'shadowtrick-daily-' + dailyDate : null,
          seriesGames: b.seriesGames });
        tables.set(t.id, t); noteHumanContact(t); touch(t);
        return json(res, 200, { tableId: t.id, token: hostToken, seat: 0 });
      }
      // Entwickler-Testspiele (nur Dev-Seite /dev-test.html, kein Einstieg
      // in der normalen App): Kartenliste + gesteuertes Testspiel starten.
      if (req.method === 'GET' && parts[1] === 'dev' && parts[2] === 'cards' && parts.length === 3) {
        const cards = E.buildDeck(E.SPECIALS)
          .filter(c => ['special', 'zauberer', 'narr'].includes(c.kind))
          .map(c => ({ id: c.id, kind: c.kind, special: c.special || null, suit: c.suit || null,
            label: c.kind === 'special' ? c.name : `${c.name} ${E.SUIT_LABEL[c.suit]}` }));
        return json(res, 200, { cards });
      }
      if (req.method === 'POST' && parts[1] === 'dev' && parts[2] === 'start' && parts.length === 3) {
        const b = await readBody(req);
        return json(res, 200, createDevGame(b));
      }
      if (req.method === 'GET' && parts[1] === 'ranking' && parts.length === 2)
        return json(res, 200, R.leaderboard(ranking, url.searchParams.get('profileId') || ''));
      if (req.method === 'POST' && parts[1] === 'profile' && parts.length === 2) {
        const b = await readBody(req);
        // Reset-Sperre: Alte Identität aus der Zeit vor dem Reset
        // nicht wieder anlegen – Client verwirft sie lokal.
        if (staleClientEpoch(b))
          return json(res, 200, { ok: true, reset: true, storeEpoch: R.STORE_EPOCH });
        const prof = E.normalizeProfile(b.profile, b.name);
        if (!prof.profileId) return json(res, 400, { error: 'Profil-ID fehlt.' });
        // Anlage-Regel (Epoche 2): Ein NEUES Profil entsteht hier nur
        // mit dem ausdrücklichen Erstellen-Kennzeichen aus dem
        // Profil-Formular (create:true). Ohne das Kennzeichen werden
        // nur bereits vorhandene Profile aktualisiert; eine unbekannte
        // ID bekommt das Reset-Signal statt einer leeren Hülle.
        // DB-Start abwarten: Läuft das Laden noch (Neustart-Fenster),
        // ist „unbekannt“ kein belastbares Urteil – ein Reset-Signal
        // darf nur aus dem geladenen, führenden Store kommen.
        await ensureDbReady();
        if (!profileKnown(prof.profileId) && b.create !== true) {
          if (!storeAuthoritative())
            return json(res, 200, { ok: true, pending: true, storeEpoch: R.STORE_EPOCH });
          return json(res, 200, resetSignal({ unknownProfile: true }));
        }
        R.upsertProfile(ranking, { id: prof.profileId, name: prof.name, avatar: prof.avatar, avatarImg: prof.avatarImg, title: prof.title, color: prof.color, cardBack: prof.cardBack });
        saveRanking();
        return json(res, 200, { ok: true, storeEpoch: R.STORE_EPOCH });
      }
      // Fortschritts-Wiederherstellung: Client schickt seinen lokal
      // gesicherten Snapshot (localStorage), Server führt ihn mit dem
      // Serverstand zusammen (je Feld der höhere Wert, kein Downgrade)
      // und übernimmt das Ergebnis. So überleben EP/Level, Liga,
      // Statistiken, Erfolge und Profil auch einen Deploy, bei dem die
      // Server-Datei auf Render Free verloren geht.
      if (req.method === 'POST' && parts[1] === 'profile' && parts[2] === 'restore' && parts.length === 3) {
        const b = await readBody(req);
        const prof = E.normalizeProfile(b.profile, b.name);
        if (!prof.profileId) return json(res, 400, { error: 'Profil-ID fehlt.' });
        const snap = b.snapshot;
        if (!snap || String(snap.id || '') !== prof.profileId)
          return json(res, 400, { error: 'Snapshot passt nicht zum Profil.' });
        // Snapshot aus einer alten Store-Generation (vor dem Komplett-
        // Reset): Der alte Fortschritt wird NICHT eingespielt und das
        // alte Profil wird auch NICHT als leere Hülle wieder angelegt.
        // Der Client bekommt einen frischen Null-Stand samt aktueller
        // Generation zurück und verwirft seine alte Identität lokal
        // (siehe noteStoreEpoch/wipeLocalProfileIdentity im Client).
        if (snap.epoch !== R.STORE_EPOCH) {
          const fresh = { id: prof.profileId, name: '', avatar: null, avatarImg: '',
            title: '', color: '', cardBack: 'standard', xp: 0 };
          const freshSnap = R.progressSnapshotOf(fresh);
          return json(res, 200, { ok: true, reset: true,
            storeEpoch: R.STORE_EPOCH, profile: null,
            progress: R.progressForXp(0), ladder: { ...freshSnap.ladder },
            snapshot: freshSnap });
        }
        // DB-Start abwarten: Der Snapshot gehört in den führenden
        // (DB-geladenen) Store gemergt, nicht ins leere Startfenster.
        await ensureDbReady();
        R.upsertProfile(ranking, { id: prof.profileId, name: prof.name, avatar: prof.avatar, avatarImg: prof.avatarImg, title: prof.title, color: prof.color, cardBack: prof.cardBack });
        const merged = R.mergeProgressSnapshot(ranking, snap) || ranking.players[prof.profileId];
        saveRanking();
        return json(res, 200, { ok: true, reset: false,
          storeEpoch: R.STORE_EPOCH, profile: R.publicProfile(ranking, prof.profileId),
          progress: R.progressForXp(merged.xp), ladder: { ...merged.ladder },
          snapshot: R.progressSnapshotOf(merged) });
      }
      // Mail-Kopplung (nur Vorbereitung, noch keine Registrierung):
      // Profil trägt ab jetzt optional eine E-Mail. Verifizierung und
      // Login kommen später; die Kopplung ändert nichts am Fortschritt,
      // die stabile Profil-ID bleibt der Anker.
      if (req.method === 'POST' && parts[1] === 'profile' && parts[2] === 'link-email' && parts.length === 3) {
        const b = await readBody(req);
        const prof = E.normalizeProfile(b.profile, b.name);
        if (!prof.profileId) return json(res, 400, { error: 'Profil-ID fehlt.' });
        // Anlage-Regel (Epoche 2): Mail-Kopplung setzt ein vorhandenes
        // Profil voraus und legt keines an. Wie überall: „Unbekannt“
        // erst nach dem DB-Start beurteilen (Neustart-Fenster).
        await ensureDbReady();
        if (!profileKnown(prof.profileId)) {
          if (!storeAuthoritative())
            return json(res, 200, { ok: true, pending: true, storeEpoch: R.STORE_EPOCH });
          return json(res, 200, resetSignal({ unknownProfile: true }));
        }
        R.upsertProfile(ranking, { id: prof.profileId, name: prof.name, avatar: prof.avatar, avatarImg: prof.avatarImg, title: prof.title, color: prof.color, cardBack: prof.cardBack });
        const out = R.linkEmail(ranking, prof.profileId, b.email);
        if (!out.ok) return json(res, 400, { error: out.error });
        saveRanking();
        return json(res, 200, { ok: true, email: out.email, linkedAt: out.linkedAt });
      }
      if (req.method === 'GET' && parts[1] === 'daily' && parts.length === 2) {
        // Genau EINE offene Challenge: die von heute. Alte Tage sind
        // verfallen und werden weggeräumt; der Status sagt dem Client,
        // ob die heutige Challenge für dieses Profil noch offen ist.
        const date = berlinDateKey();
        if (R.pruneDaily(ranking, date)) saveRanking();
        const board = R.dailyLeaderboard(ranking, date);
        const status = R.dailyStatus(ranking, date, url.searchParams.get('profileId') || '');
        const dv = E.dailyVariant(date);
        // Wochen-Challenge (v129): Belohnung der Woche, eigener
        // Fortschritt und die Wochen-Rangliste der laufenden Woche.
        const weekly = R.weeklyStatus(ranking, url.searchParams.get('profileId') || '');
        return json(res, 200, { ...board, open: status.open, doneToday: status.done, myScore: status.score, myGames: status.games,
          weekly,
          variant: { key: dv.key, title: dv.title, description: dv.description, twists: dv.twists,
            playerCount: dv.playerCount, totalRounds: dv.totalRounds, mode: dv.mode, modeLabel: dv.modeLabel,
            difficulty: dv.difficulty, difficultyLabel: dv.difficultyLabel, bidMode: dv.bidMode, bidModeLabel: dv.bidModeLabel } });
      }
      if (req.method === 'GET' && parts[1] === 'achievements' && parts.length === 2)
        return json(res, 200, R.achievementsFor(ranking, url.searchParams.get('profileId') || ''));
      // Freischalt-Overlays: Gesehen-Status pro Profil serverseitig
      // merken, damit neue Erfolge/Belohnungen genau einmal groß
      // gezeigt werden (auch nach Deploy/Gerätewechsel).
      if (req.method === 'POST' && parts[1] === 'profile' && parts[2] === 'unlock-seen' && parts.length === 3) {
        const b = await readBody(req);
        const prof = E.normalizeProfile(b.profile, b.name);
        if (!prof.profileId) return json(res, 400, { error: 'Profil-ID fehlt.' });
        const rest = R.markUnlocksSeen(ranking, prof.profileId, Array.isArray(b.ids) ? b.ids.map(String).slice(0, 60) : []);
        saveRanking();
        return json(res, 200, { ok: true, newUnlocks: rest });
      }
      if (req.method === 'POST' && parts[1] === 'presence' && parts.length === 2) {
        const b = await readBody(req);
        // Reset-Sperre: Heartbeat mit veralteter Store-Generation
        // legt das alte Profil NICHT still wieder an. Der Client
        // verwirft daraufhin seine lokale Identität (reset: true).
        if (staleClientEpoch(b) && b.leave !== true)
          return json(res, 200, { ok:true, reset:true, storeEpoch: R.STORE_EPOCH, invites:[] });
        const prof = E.normalizeProfile(b.profile, b.name);
        const sessionId = cleanPresenceId(b.sessionId);
        const deviceId = cleanPresenceId(b.deviceId || b.guestId);
        if (b.leave === true) {
          leavePresence({ sessionId, deviceId, profileId:prof.profileId || '' });
          return json(res, 200, { ok:true, left:true, invites:[] });
        }
        const active = isActivePresence(b);
        if (!prof.profileId) {
          if (!deviceId) return json(res, 400, { error:'Profil-ID fehlt.' });
          if (!active) return json(res, 200, { ok:true, guest:true, ignored:true, invites:[] });
          notePresence({ sessionId, deviceId, profileId:'' });
          noteStatsSession(req, { key:'guest:' + deviceId, profileId:'',
            name: prof.name || 'Gast', guest:true });
          return json(res, 200, { ok:true, guest:true, invites:[] });
        }
        // Anlage-Regel (Epoche 2): Der Heartbeat legt KEIN Profil an.
        // Unbekannte Profil-ID (z. B. Identität von vor dem Reset,
        // egal ob mit, ohne oder mit veralteter Epochen-Angabe) →
        // Reset-Signal statt leerer Hülle; der Client verwirft seine
        // lokale Identität und bietet die Profil-Erstellung an.
        // Genau hier kam Dennis' Profil nach dem ersten Reset zurück.
        // ABER: Das Urteil darf erst fallen, wenn der führende Store
        // geladen ist – im Neustart-Fenster (DB lädt noch) kennt der
        // Server echte Profile kurzzeitig nicht; ein Reset-Signal
        // von hier hat Dennis' Profil nach Deploys verwaist.
        await ensureDbReady();
        if (!profileKnown(prof.profileId)) {
          if (!storeAuthoritative())
            return json(res, 200, { ok:true, pending:true, storeEpoch: R.STORE_EPOCH, invites:[] });
          return json(res, 200, resetSignal({ unknownProfile: true, invites: [] }));
        }
        if (active) notePresence({ sessionId, deviceId, profileId:prof.profileId });
        const out = R.heartbeat(ranking, { id:prof.profileId, name:prof.name, avatar:prof.avatar, avatarImg:prof.avatarImg, title:prof.title, color:prof.color, cardBack:prof.cardBack }, Date.now(), { presence:active });
        // Einladungen nur für noch lebende Lobbys ausliefern (Geister-Spiele
        // verschwinden damit beim Eingeladenen von selbst aus dem Hauptmenü).
        if (out) out.invites = pruneInvites().filter(i => i.to === prof.profileId);
        // Aktuelle Store-Generation mitmelden: Der Client verwirft
        // lokale Fortschritts-Sicherungen alter Generationen, statt
        // sie nach einem Komplett-Reset zurückzuspielen.
        if (out) out.storeEpoch = R.STORE_EPOCH;
        // Besuchs-Protokoll: höchstens ein Eintrag pro Tag und Profil
        // (die Funktion prüft das selbst und speichert bei Bedarf).
        if (active && out) await noteProfileVisit(req, prof);
        // Spiel-Statistik: Sitzung fortschreiben (Quelle/Gerät aus
        // dem User-Agent; neue Sitzung nach >30 Min. Pause).
        if (active && out) noteStatsSession(req, { key:'profile:' + prof.profileId,
          profileId: prof.profileId, name: prof.name, guest:false });
        saveRanking(); return json(res, 200, out);
      }
      // Anonyme Besuche (Seitenaufruf/Start ohne Profil): Der Client
      // meldet sich einmal pro Tab-Sitzung hier; gespeichert werden
      // nur Zeitpunkt + Region, keine IP (Drosselung im Server).
      if (req.method === 'POST' && parts[1] === 'visit' && parts.length === 2) {
        await noteAnonVisit(req);
        return json(res, 200, { ok: true });
      }
      // Verbindungs-Ereignisse des Clients für die Spiel-Statistik:
      // Verbindungsbalken wurde gezeigt („connbar“) oder der
      // „Wiederverbinden“-Knopf gedrückt („reconnect“). Zählt auf die
      // laufende Sitzung des Spielers/Gastes (wird bei Bedarf wie
      // beim Heartbeat angelegt).
      if (req.method === 'POST' && parts[1] === 'conn-event' && parts.length === 2) {
        const b = await readBody(req);
        const kind = b.kind === 'reconnect' || b.kind === 'connbar' ? b.kind : null;
        if (!kind) return json(res, 400, { error: 'Unbekanntes Ereignis.' });
        const prof = E.normalizeProfile(b.profile, b.name);
        const deviceId = cleanPresenceId(b.deviceId || b.guestId);
        const key = prof.profileId ? 'profile:' + prof.profileId
          : (deviceId ? 'guest:' + deviceId : '');
        if (!key) return json(res, 400, { error: 'Sitzung fehlt.' });
        noteStatsSession(req, { key, profileId: prof.profileId || '',
          name: prof.name || 'Gast', guest: !prof.profileId });
        R.statsNoteConnEvent(ranking, key, kind);
        saveRanking();
        return json(res, 200, { ok: true });
      }
      // Trichter-Ereignisse des Clients für die Spiel-Statistik:
      // Schlüssel-Schritte des Besucher-Wegs (Spiel geöffnet, Profil
      // erstellt, Lobby erstellt/beigetreten, Spiel gestartet/
      // beendet, Tages-Challenge, Tutorial, Regeln, Rangliste).
      // Landet als Ereignis auf der laufenden Sitzung und als
      // Tages-Zähler; unbekannte Arten werden abgelehnt.
      if (req.method === 'POST' && parts[1] === 'event' && parts.length === 2) {
        const b = await readBody(req);
        const kind = R.FUNNEL_KINDS.includes(b.kind) ? b.kind : null;
        if (!kind) return json(res, 400, { error: 'Unbekanntes Ereignis.' });
        const prof = E.normalizeProfile(b.profile, b.name);
        const deviceId = cleanPresenceId(b.deviceId || b.guestId);
        const key = prof.profileId ? 'profile:' + prof.profileId
          : (deviceId ? 'guest:' + deviceId : '');
        if (!key) return json(res, 400, { error: 'Sitzung fehlt.' });
        noteStatsSession(req, { key, profileId: prof.profileId || '',
          name: prof.name || 'Gast', guest: !prof.profileId });
        const noted = R.statsNoteEvent(ranking, key, kind);
        if (noted) saveRanking();
        return json(res, 200, { ok: true, noted });
      }
      // Umfassende Spiel-Statistik als JSON (nur mit STATS_KEY wie
      // die Besucher-Seite; ohne gesetzten Schlüssel immer 403).
      // Liefert fertige Aggregate, die Tages-Zähler und die letzten
      // Roh-Einträge (Sitzungen/Partien) für die Auswertung im Chat.
      if (req.method === 'GET' && parts[1] === 'stats' && parts.length === 2) {
        if (!statsKeyOk(url.searchParams.get('key') || ''))
          return json(res, 403, { error: 'Gesperrt.' });
        return json(res, 200, { ok: true,
          aggregates: R.statsAggregates(ranking),
          history: ranking.statsDays || {},
          sessions: [...(ranking.statsSessions || [])].slice(-200).reverse(),
          games: [...(ranking.statsGames || [])].slice(-200).reverse() });
      }
      if (req.method === 'GET' && parts[1] === 'lobby' && parts.length === 2)
        return json(res, 200, lobbyPayload(url.searchParams.get('profileId') || '',
          { summary: url.searchParams.get('summary') === '1' }));
      if (req.method === 'GET' && parts[1] === 'chat' && parts.length === 2)
        return json(res, 200, lobbyPayload(url.searchParams.get('profileId') || '', { chatOnly:true }));
      if (req.method === 'POST' && parts[1] === 'chat' && parts.length === 2) {
        const b = await readBody(req); const prof = E.normalizeProfile(b.profile, b.name);
        if (!prof.profileId)
          return json(res, 403, { error:'Nur mit Profil kannst du im Lobby-Chat schreiben. Als Gast kannst du mitlesen.' });
        // Anlage-Regel (Epoche 2): Schreiben setzt ein vorhandenes
        // Profil voraus – der Chat legt keines (wieder) an. Existenz
        // erst nach dem DB-Start beurteilen (Neustart-Fenster).
        await ensureDbReady();
        if (!profileKnown(prof.profileId))
          return json(res, 403, { error:'Profil unbekannt – bitte erst ein neues Profil erstellen.' });
        const message = R.addChatMessage(ranking,
          { id:prof.profileId, name:prof.name, avatar:prof.avatar, avatarImg:prof.avatarImg, title:prof.title, color:prof.color, cardBack:prof.cardBack },
          b.text);
        // Erst nach erfolgreichem Senden als aktive Lobby-Session zählen;
        // ein abgelehnter Spam-Versuch darf keinen Geist erzeugen.
        notePresence({ sessionId:cleanPresenceId(b.sessionId) || ('chat:' + prof.profileId),
          deviceId:cleanPresenceId(b.deviceId), profileId:prof.profileId });
        saveRanking();
        return json(res, 200, { ok:true, message, lobby:lobbyPayload(prof.profileId, { chatOnly:true }) });
      }
      // Private Nachrichten: nur zwischen Freunden, nur für die beiden
      // sichtbar. Schreiben darf, wer die Person als Freund hat.
      if (req.method === 'GET' && parts[1] === 'dm' && parts.length === 2) {
        const profileId = url.searchParams.get('profileId') || '';
        const friendId = url.searchParams.get('friendId') || '';
        await ensureDbReady(); // Existenz erst nach dem DB-Start beurteilen
        if (!profileId || !ranking.players[profileId] || !ranking.players[friendId])
          return json(res, 400, { error: 'Profil oder Freund nicht gefunden.' });
        return json(res, 200, R.dmThread(ranking, profileId, friendId));
      }
      if (req.method === 'POST' && parts[1] === 'dm' && parts.length === 2) {
        const b = await readBody(req); const prof = E.normalizeProfile(b.profile, b.name);
        if (!prof.profileId)
          return json(res, 403, { error: 'Nur mit Profil kannst du privat schreiben.' });
        // Anlage-Regel (Epoche 2): wie beim Chat kein Anlegen per DM.
        // Existenz erst nach dem DB-Start beurteilen.
        await ensureDbReady();
        if (!profileKnown(prof.profileId))
          return json(res, 403, { error: 'Profil unbekannt – bitte erst ein neues Profil erstellen.' });
        try {
          const message = R.sendDm(ranking,
            { id: prof.profileId, name: prof.name, avatar: prof.avatar, avatarImg: prof.avatarImg, title: prof.title, color: prof.color, cardBack: prof.cardBack },
            String(b.friendId || ''), b.text);
          saveRanking();
          return json(res, 200, { ok: true, message,
            thread: R.dmThread(ranking, prof.profileId, String(b.friendId || '')) });
        } catch (e) { return json(res, 400, { error: e.message }); }
      }
      if (req.method === 'GET' && parts[1] === 'open-games' && parts.length === 2)
        return json(res, 200, { games: openGamesList() });
      if (req.method === 'GET' && parts[1] === 'friends' && parts.length === 2) {
        prunePresenceSessions();
        const data = R.friendsData(ranking, url.searchParams.get('profileId') || '', url.searchParams.get('q') || '');
        enrichFriendsActivity(data);
        data.openGames = openGamesList();
        return json(res, 200, data);
      }
      if (req.method === 'POST' && parts[1] === 'friends' && parts.length === 2) {
        const b = await readBody(req); const prof = E.normalizeProfile(b.profile, b.name);
        if (!prof.profileId) return json(res, 400, { error:'Profil-ID fehlt.' });
        // Anlage-Regel (Epoche 2): Freunde-Aktionen setzen ein
        // vorhandenes Profil voraus und legen keines (wieder) an.
        // Existenz erst nach dem DB-Start beurteilen.
        await ensureDbReady();
        if (!profileKnown(prof.profileId))
          return json(res, 400, { error:'Profil unbekannt – bitte erst ein neues Profil erstellen.' });
        R.upsertProfile(ranking, { id:prof.profileId, name:prof.name, avatar:prof.avatar, avatarImg:prof.avatarImg, title:prof.title, color:prof.color, cardBack:prof.cardBack });
        if (b.action === 'invite') {
          const inv = R.addInvite(ranking, prof.profileId, b.friendId, b.tableId);
          if (!inv) return json(res, 400, { error:'Einladung nicht möglich.' });
          pruneInvites();
        } else if (b.action === 'add') {
          // Freundschaft nur noch als Anfrage – Freund wird man erst
          // nach Annahme durch die andere Seite.
          const out = R.requestFriend(ranking, prof.profileId, b.friendId);
          if (!out.ok) return json(res, 400, { error:'Anfrage nicht möglich.' });
        } else if (b.action === 'accept' || b.action === 'decline') {
          if (!R.respondFriendRequest(ranking, prof.profileId, b.friendId, b.action === 'accept'))
            return json(res, 400, { error:'Keine offene Anfrage gefunden.' });
        } else if (b.action === 'remove') {
          R.removeFriendship(ranking, prof.profileId, b.friendId);
        } else if (!R.setFriend(ranking, prof.profileId, b.friendId, b.action !== 'remove'))
          return json(res, 400, { error:'Freund nicht gefunden.' });
        saveRanking();
        const data = R.friendsData(ranking, prof.profileId, '');
        enrichFriendsActivity(data);
        data.openGames = openGamesList();
        return json(res, 200, data);
      }
      const t = tables.get(parts[2]);
      if (parts[1] === 'tables' && !t) {
        // Leave ist idempotent: Wer einen längst weggeräumten Tisch
        // verlässt, ist schon draußen – harmloses OK statt 404, damit
        // der Client seinen Platz-Eintrag endgültig löschen kann.
        if (req.method === 'POST' && parts[3] === 'action') {
          const lb = await readBody(req);
          if (lb.type === 'leave') return json(res, 200, { left: true, alreadyGone: true });
        }
        return json(res, 404, { error: 'Spiel nicht gefunden. Link prüfen oder neues Spiel starten.' });
      }
      if (req.method === 'GET' && parts.length === 3) {
        const tok = url.searchParams.get('token');
        let seat = seatOf(t, tok);
        // Wiedereinstieg-Platz (v129): Der Away-Platz läuft intern
        // als Bot – über seinen noch gültigen Token wird er hier
        // trotzdem gefunden, damit die Ansicht dem Client per
        // awaySeat den Wiedereinstieg anbieten kann.
        if (seat === null && tok) {
          const aw = t.players.find(p => p.away && (p.token === tok || (Array.isArray(p.tokens) && p.tokens.includes(tok))));
          if (aw) seat = aw.seat;
        }
        // Sondieren (probe=1, Wiedereinstiegs-Suche im Menü) ist KEINE
        // Anwesenheit: Es frischt weder lastSeen noch die Sitz-
        // Anwesenheit auf und startet keinen Bot-Takt – sonst hält
        // jede Menü-Prüfung einen Geister-Tisch ewig am Leben.
        const probe = url.searchParams.get('probe') === '1';
        if (probe && t.players.some(p => p.away)) {
          // Ausnahme (v129): An einem Tisch mit Away-Platz läuft eine
          // echte Partie weiter, die der Aussteiger wieder übernehmen
          // kann – der Bot-Takt darf dafür weiterlaufen (ohne
          // Anwesenheits-Auffrischung).
          schedule(t);
        }
        if (!probe) {
          t.lastSeen = Date.now(); schedule(t); // Polling belebt den Bot-Takt wieder
          // Anwesenheit je Platz: Die Zug-Uhr friert ein, solange der
          // Spieler am Zug nicht pollt (Verbindung weg) – Punkt 4.
          if (seat !== null) {
            (t._seatSeen ||= {})[seat] = Date.now();
            if (isHumanSeat(t, seat)) noteHumanContact(t);
          }
        }
        // Per Kick-Abstimmung rausgeflogen: Der alte Zugang ist tot,
        // der Client bekommt ein klares „du wurdest rausgekickt“
        // statt eines 403, an dem das Polling hängen bliebe.
        if (seat === null && tok && t.kickedTokens && t.kickedTokens[tok] !== undefined)
          return json(res, 200, { kicked: true, mySeat: t.kickedTokens[tok], version: t.version,
            phase: t.phase, players: [], events: [], lastTrick: null });
        return json(res, 200, view(t, seat));
      }
      if (req.method === 'POST' && parts[3] === 'join') {
        const b = await readBody(req);
        const joinProf = E.normalizeProfile(b.profile, b.name);
        const alreadyHere = t.players.some(p => p.claimed && !p.isBot && samePerson(p, joinProf));
        if (!alreadyHere && seatInOtherGame(joinProf, t.id))
          return json(res, 400, { error: 'Du bist schon in einem anderen Spiel. Verlasse es zuerst (im Hauptmenü über das rote ✕ daneben), dann kannst du hier beitreten.' });
        // Beitritt ersetzt einen etwaigen Wiedereinstieg-Platz in
        // einer verlassenen Partie (v129): Away-Vermerk dort fällt weg.
        if (!alreadyHere) dropAwaySeat(joinProf, t.id);
        const tok = token();
        const p = E.joinTable(t, b.name, tok, b.profile);
        noteHumanContact(t); // Beitritt = echter Menschen-Kontakt (Geister-Frist)
        restartStartCountdown(t); // Beitritt bricht einen laufenden Countdown ab und bewertet neu
        touch(t);
        return json(res, 200, { token: tok, seat: p.seat });
      }
      if (req.method === 'POST' && parts[3] === 'settings') {
        // Lobby-Einstellungen nachträglich ändern (Dennis): Der
        // Gastgeber geht aus der Lobby zurück ins Erstellen-Menü, passt
        // dort Kartenset/Runden/Ansage-Modus/Optionen an und übernimmt
        // sie in die BESTEHENDE Lobby – beigetretene Spieler bleiben am
        // Tisch und sehen die neuen Einstellungen in ihrer Lobby.
        // Nur Gastgeber, nur Wartephase; Daily/Tutorial/Dev haben feste
        // Einstellungen. Bei laufendem Spiel wird nichts angewendet.
        const b = await readBody(req);
        const seat = seatOf(t, b.token);
        if (seat === null) return json(res, 403, { error: 'Kein Platz in diesem Spiel.' });
        if (t.phase !== 'lobby')
          return json(res, 400, { error: 'Das Spiel läuft schon – Einstellungen lassen sich nur in der Lobby ändern.' });
        if (seat !== (t.hostSeat ?? 0))
          return json(res, 403, { error: 'Nur der Gastgeber kann die Einstellungen ändern.' });
        if (t.daily || t.tutorial || t.dev)
          return json(res, 400, { error: 'Bei diesem Spiel sind die Einstellungen fest vorgegeben.' });
        E.updateLobbySettings(t, { playerCount: b.playerCount, rounds: b.rounds, mode: b.mode, specials: b.specials,
          bidMode: b.bidMode, plusMinus: b.plusMinus, einfarbig: b.einfarbig, grossmagier: b.grossmagier,
          trumpFirstRound: b.trumpFirstRound === true, difficulty: b.difficulty, tempo: b.tempo,
          announce: b.announce, seriesGames: b.seriesGames });
        refreshStartCountdown(t); // Einstellungen setzen „Bereit“ zurück → Countdown ggf. abbrechen
        touch(t);
        return json(res, 200, view(t, seat));
      }
      if (req.method === 'POST' && parts[3] === 'action') {
        const b = await readBody(req);
        let seat = seatOf(t, b.token);
        // Wiedereinstieg in den eigenen Platz (v129): Wer eine
        // laufende Partie freiwillig verlassen hat (Bot spielt
        // seinen Platz weiter), übernimmt ihn hier vom Bot zurück.
        // Der Platz wird über den noch gültigen Token oder über die
        // Profil-ID im Away-Vermerk gefunden – auch wenn der normale
        // Sitz-Check (claimed && !isBot) ihn nicht mehr als eigenen
        // Platz zählt.
        if (b.type === 'reclaim') {
          let rSeat = seat;
          if (rSeat === null && b.profileId) {
            const idx = t.players.findIndex(p => p.away && p.awayProfileId === b.profileId);
            if (idx >= 0) rSeat = idx;
          }
          const rp = rSeat !== null ? t.players[rSeat] : null;
          if (!rp || !rp.away) return json(res, 400, { error: 'Kein Wiedereinstieg-Platz an diesem Tisch.' });
          rp.isBot = false; rp.profileId = rp.awayProfileId; rp.isGuest = !!rp.awayGuest;
          rp.away = false; rp.awayProfileId = null; rp.awayGuest = false;
          noteHumanContact(t);
          t.version++; touch(t); schedule(t);
          return json(res, 200, view(t, rSeat));
        }
        if (seat === null && b.type === 'leave') {
          // Leave hart machen (Geister-Befund): Passt der gespeicherte
          // Token nicht mehr zum Platz (alter/wiederhergestellter
          // Stand), gibt die Profil-ID den Platz trotzdem frei. Und
          // wer gar keinen Platz (mehr) hat, ist schon draußen –
          // idempotentes OK statt 403, damit kein Zombie-Platz die
          // Ein-Spiel-Regel für immer blockiert.
          const p = b.profileId
            ? t.players.find(x => x.claimed && !x.isBot && x.profileId && x.profileId === String(b.profileId))
            : null;
          if (p) seat = p.seat;
          else {
            // Wiedereinstieg-Platz endgültig aufgeben (v129): Der
            // Spieler sitzt nicht mehr selbst am Tisch (Bot spielt
            // seinen Platz) – Leave löscht nur seinen Away-Vermerk,
            // die Partie läuft als Bot-Partie weiter.
            const aw = b.profileId
              ? t.players.find(x => x.away && x.awayProfileId === String(b.profileId))
              : null;
            if (aw) {
              aw.away = false; aw.awayProfileId = null; aw.awayGuest = false;
              aw.token = null; aw.tokens = [];
              t.version++; touch(t);
              return json(res, 200, { left: true, gaveUp: true });
            }
            return json(res, 200, { left: true, noSeat: true });
          }
        }
        if (seat === null) return json(res, 403, { error: 'Kein Platz in diesem Spiel.' });
        (t._seatSeen ||= {})[seat] = Date.now(); // Anwesenheit für die Zug-Uhr
        if (isHumanSeat(t, seat)) noteHumanContact(t);
        const beforeSeq = t.eventSeq;
        if (b.type === 'kickVote') {
          // Kick-Abstimmung (Zug-Uhr): nur die ÜBRIGEN menschlichen
          // Spieler stimmen ab; der Betroffene selbst nicht.
          const kv = t.kickVote;
          if (!kv) throw new Error('Gerade läuft keine Abstimmung.');
          if (seat === kv.seat) throw new Error('Über dich wird abgestimmt – du kannst nicht mitstimmen.');
          if (!kv.yes.includes(seat) && !kv.no.includes(seat))
            (b.yes ? kv.yes : kv.no).push(seat);
          checkKickVote(t);
          touch(t);
          return json(res, 200, view(t, seat));
        }
        // Der Betroffene handelt selbst wieder → Abstimmung hinfällig.
        if (t.kickVote && t.kickVote.seat === seat) {
          t.kickVote = null; t._turnKey = null; t._turnSince = Date.now(); t.version++;
        }
        if (b.type === 'leave') {
          // Bewusstes Verlassen (Lobby-✕, Beenden, Hauptmenü-✕).
          // Lobby: Platz wird echt freigegeben (+ Führungs-Nachfolge
          // nach Beitrittsreihenfolge); ist danach kein Mensch mehr
          // da, wird der Tisch aufgelöst. LAUFENDE Partie (v129,
          // „Wer geht, wird ersetzt“): Ein Bot übernimmt den Platz,
          // die Partie läuft weiter – auch wenn er der einzige
          // Mensch war. Der Tisch bleibt bestehen und der Spieler
          // kann über „Zurück ins Spiel“ wieder einsteigen
          // (Aktion „reclaim“); kehrt er nicht zurück, zählt die
          // Partie für ihn als Abbruch (Statistik-Vermerk unten),
          // für andere Menschen am Tisch ganz normal.
          noteStatsLeave(t, seat, 'leave'); // Statistik: Aussteiger-Vermerk (vor der Bot-Übernahme)
          if (t.phase !== 'lobby' && t.phase !== 'gameEnd') {
            E.leaveTable(t, seat, { away: true });
            touch(t); schedule(t);
            return json(res, 200, { left: true, away: true });
          }
          E.leaveTable(t, seat);
          const humansLeft = t.players.some(p => p.claimed && !p.isBot);
          // Ausnahme KI-Lobby: Verlässt der letzte Mensch eine noch
          // wartende Bewohner-Lobby, bleibt sie bis zum Ablauf ihres
          // Wartefensters bestehen (der Sozial-Takt löst sie dann auf
          // oder startet sie bei einem neuen Beitritt).
          if (!humansLeft && !(t.aiHost && t.phase === 'lobby')) {
            // Spiel-Statistik: Laufende Partie ohne Menschen ist
            // abgebrochen; eine noch offene Lobby zählt gar nicht.
            if (t.phase === 'gameEnd') finalizeStatsGame(t, 'finished');
            else if (t.phase !== 'lobby') finalizeStatsGame(t, 'aborted', 'aufgeloest');
            clearTimeout(t._timer); t._timer = null; t._timerKind = null;
            tables.delete(t.id); saveSoon();
            return json(res, 200, { left: true, dissolved: true });
          }
          restartStartCountdown(t); // Verlassen bricht den Countdown ab und bewertet neu (Rest bereit → neuer Countdown)
          touch(t); schedule(t);
          return json(res, 200, { left: true });
        }
        if (b.type === 'pause') {
          // Pause nur in reinen Bot-Spielen (ein Mensch am Tisch) – und
          // beenden/fortsetzen darf sie nur, wer sie ausgelöst hat.
          const want = b.paused !== undefined ? !!b.paused : !t.paused;
          if (want && !t.paused) {
            if (humanSeats(t).length > 1) throw new Error('Pausieren geht nur in Spielen gegen Bots.');
            t.paused = true; t.pausedBy = seat; t._pausedAt = Date.now();
            clearTimeout(t._timer); t._timer = null; t._timerKind = null;
            t.version++;
          } else if (!want && t.paused) {
            if (t.pausedBy !== null && t.pausedBy !== undefined && t.pausedBy !== seat)
              throw new Error(`Nur ${t.players[t.pausedBy] ? t.players[t.pausedBy].name : 'der Spieler, der pausiert hat'} kann die Pause beenden.`);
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
        if (b.type === 'emote') { E.sendEmote(t, seat, b.emoteId); touch(t); return json(res, 200, view(t, seat)); }
        if (b.type === 'rematch' || b.type === 'nextSeries') {
          if (t.phase !== 'gameEnd') throw new Error('Spiel läuft noch.');
          if (b.type === 'nextSeries' && (!t.series || t.series.finished)) throw new Error('Kein nächstes Turnierspiel.');
          if (t.rematchId && tables.has(t.rematchId) && b.type === 'rematch')
            return json(res, 200, { ...view(t, seat), rematchId:t.rematchId });
          if (humanSeats(t).length <= 1) {
            // Reines Bot-Spiel: Revanche startet sofort mit denselben
            // Einstellungen – direkt ins neue Spiel, kein Menü.
            const made = cloneForRematch(t, seat, b.type === 'nextSeries');
            const nt = tables.get(made.tableId);
            if (nt && nt.phase === 'lobby') { startGameTracked(nt); touch(nt); }
            return json(res, 200, { ...view(t, seat), rematch:made });
          }
          // Echte Mitspieler am Tisch: Die müssen die Revanche erst
          // bestätigen (Bots zählen als dabei). Wer ablehnt oder sich
          // nicht meldet, ist raus – Bot füllt auf.
          if (!t.rematchVote) startRematchVote(t, seat, b.type);
          else if (!t.rematchVote.yes.includes(seat) && !t.rematchVote.no.includes(seat)) {
            t.rematchVote.yes.push(seat); t.version++; checkRematchResolve(t);
          }
          touch(t);
          return json(res, 200, view(t, seat));
        }
        if (b.type === 'rematchVote') {
          const vote = t.rematchVote;
          if (!vote) throw new Error('Keine Revanche-Abstimmung offen.');
          if (!vote.yes.includes(seat) && !vote.no.includes(seat)) {
            (b.accept ? vote.yes : vote.no).push(seat);
            t.version++;
            checkRematchResolve(t);
          }
          touch(t);
          return json(res, 200, view(t, seat));
        }
        if (t.paused) throw new Error('Pause – erst auf Weiter tippen.');
        // Karten-Pause gilt auch Mensch gegen Mensch: nächste Karte erst,
        // wenn die letzte kurz auf dem Tisch gelegen hat.
        if ((b.type === 'play' || b.type === 'dieb') && Date.now() < (t._paceUntil || 0))
          throw new Error('Einen Moment – die letzte Karte liegt noch.');
        const trickBefore = t.trick.length;
        switch (b.type) {
          case 'start': {
            if (seat !== (t.hostSeat ?? 0)) throw new Error('Nur der Gastgeber startet.');
            const missing = lobbyGuestsNotReady(t);
            if (missing.length) throw new Error('Noch nicht alle Gäste bereit – warte auf: ' + missing.map(p => p.name).join(', ') + '.');
            t.startCountdown = null; // manueller Start ersetzt den Countdown
            startGameTracked(t); break;
          }
          case 'ready': {
            // Bereit-Umschalter der Gäste (Dennis): Nur menschliche
            // Gäste in der Lobby; der Gastgeber hat keinen Bereit-
            // Knopf (er startet), Bots/Bewohner sind immer bereit.
            if (t.phase !== 'lobby') throw new Error('Das Spiel läuft schon.');
            if (seat === (t.hostSeat ?? 0)) throw new Error('Als Gastgeber startest du das Spiel, sobald alle Gäste bereit sind.');
            const me = t.players[seat];
            if (!me || !me.claimed || me.isBot) throw new Error('Kein Platz in diesem Spiel.');
            const wantReady = b.ready === undefined ? !me.ready : !!b.ready;
            if (me.ready !== wantReady) { me.ready = wantReady; t.version++; } // Wechsel für alle Clients sichtbar machen
            refreshStartCountdown(t); // alle Gäste bereit → Countdown läuft (auch beim Bewohner-Gastgeber)
            break;
          }
          case 'chooseTrump': E.chooseTrump(t, seat, b.suit); break;
          case 'bid': E.bid(t, seat, b.n); break;
          case 'play': E.playCard(t, seat, b.cardId, b.choice); break;
          case 'dieb': E.diebSwap(t, seat, b.target, b.giveCardId); break;
          case 'wolke': E.wolkeAdjust(t, seat, b.delta); break;
          case 'jongleur': E.jongleurPass(t, seat, b.cardId); break;
          case 'tutAck': E.tutAck(t, seat); break;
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
    // Verborgene Besucher-Statistik (nur mit STATS_KEY-Schlüssel) –
    // VOR den statischen Dateien, damit sie nie als Datei oder per
    // SPA-Fallback ohne Schlüsselprüfung ausgeliefert wird.
    if (req.method === 'GET' && url.pathname === '/besucher.html')
      return sendBesucherPage(req, res, url);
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
// Geister-Aufräumer: Jede Minute verwaiste Tische endgültig löschen
// (Lobby 45 Min. ohne Menschen-Kontakt, laufende Partie 60 Min.,
// beendete Tische nach 15 Min. Nachfrist) – siehe sweepZombieTables.
setInterval(() => {
  try { sweepZombieTables(Date.now()); } catch (e) { console.error('zombie', e.message); }
}, 60e3).unref();
// Alte Tische aufräumen (24 Stunden ohne Aktivität). Großzügig, damit ein
// Platz auch nach Handy-Sperre, App-Wechsel oder Pause über Nacht noch da
// ist und man per Token wieder einsteigen kann. Ist ein Mensch dran,
// warten die Bots einfach (botStep zieht nur für Bots).
setInterval(() => { const now = Date.now();
  for (const [id,t] of tables) if (now - (t.lastSeen||0) > 24*3600e3) {
    // Spiel-Statistik: Nie zu Ende gespielte Partie als abgebrochen
    // vermerken, bevor der Tisch weggeräumt wird.
    if (t.phase === 'gameEnd') finalizeStatsGame(t, 'finished');
    else if (t.phase !== 'lobby') finalizeStatsGame(t, 'aborted', 'verwaist');
    clearTimeout(t._timer); tables.delete(id); saveSoon();
  }
}, 3600e3).unref();
// Zug-Uhr + Revanche-Abstimmungen: einmal pro Sekunde alle Tische
// prüfen (Zeit um → Auto-Zug; Abstimmung abgelaufen → Revanche
// startet mit den bis dahin bestätigten Spielern).
setInterval(() => { const now = Date.now();
  for (const t of tables.values()) {
    try {
      if (t.rematchVote && now > t.rematchVote.deadline) resolveRematch(t);
      turnClockTick(t, now);
    } catch (e) { console.error('uhr', e.message); }
  }
  try { lobbyCountdownTick(now); } catch (e) { console.error('countdown', e.message); }
}, 1000).unref();

loadState();
loadRanking();
// Geister-Aufräumen schon beim Boot: Wiederhergestellte Tische, die
// beendet sind oder deren Menschen längst weg sind, werden gar nicht
// erst wieder angeboten (sonst lebt der Zombie per Sicherung weiter).
sweepZombieTables(Date.now());
// Mit DATABASE_URL danach den Stand aus der Datenbank holen (DB ist
// führend) bzw. Datei-Daten einmalig migrieren. Läuft asynchron
// nebenher; bis dahin gilt der Datei-Stand, bei DB-Fehler bleibt er es.
dbReadyPromise = initDb();
for (const t of tables.values()) schedule(t);
if (require.main === module) {
  // Render schickt vor Neustart/Einschlafen SIGTERM: noch schnell
  // sichern – Datei synchron, DB mit kurzer Wartezeit hinterher.
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, async () => {
    saveStateNow(); saveRanking();
    try {
      await Promise.race([flushDbSaveNow(),
        new Promise(r => setTimeout(r, 2500))]);
    } catch (e) { console.error('DB-Flush beim Beenden fehlgeschlagen:', e.message); }
    process.exit(0);
  });
  server.listen(PORT, () => console.log(`Shadowtrick-App läuft auf Port ${PORT}`));
  // Lebendige Welt: Stamm-KI-Spieler seeden und alle paar Minuten
  // einen Simulations-Takt laufen lassen (Online-Wechsel + Partien
  // untereinander). Gespeichert wird nur bei Änderungen, damit die
  // Simulation keine nennenswerte Schreib-/Server-Last erzeugt.
  const AI_TICK_MS = Math.max(5000, +process.env.SHADOWTRICK_AI_TICK_MS || 3 * 60e3);
  const runAiTick = () => {
    try {
      // Uhrzeit-Anwesenheit: Bewohner in laufenden Partien/offenen
      // Lobbys sind geschützt und werden nicht auf offline rotiert.
      const r = R.aiWorldTick(ranking, Math.random, { protectedIds: aiBusyResidentIds() });
      if (r.changed) saveRanking();
    } catch (e) { console.error('KI-Welt-Takt fehlgeschlagen:', e.message); }
  };
  // Erster Takt erst, wenn die Datenbank (falls vorhanden) geladen
  // ist – der DB-Stand ersetzt den Speicher und würde ein zu frühes
  // Seeden sonst wieder verwerfen (der Takt seedet ohnehin laufend).
  if (dbReadyPromise) dbReadyPromise.then(() => setTimeout(runAiTick, 5000));
  else setTimeout(runAiTick, 5000);
  const aiTimer = setInterval(runAiTick, AI_TICK_MS);
  if (aiTimer.unref) aiTimer.unref();
  // Sozial-Takt der lebendigen Welt: KI-Lobbys eröffnen/verwalten und
  // Bewohner in echte Lobbys setzen (alle 5 s, siehe aiSocialStep).
  const aiSocialTimer = setInterval(() => {
    try { aiSocialStep(Date.now(), Math.random); }
    catch (e) { console.error('KI-Lobby-Takt fehlgeschlagen:', e.message); }
  }, 5000);
  if (aiSocialTimer.unref) aiSocialTimer.unref();
}
// --- Lebendige Welt: Bewohner als Lobby-Gastgeber & Gäste (Dennis) ---
// Ein online seiender Bewohner macht gelegentlich eine offene Lobby
// auf – sichtbar in der Liste der offenen Spiele wie die Lobby eines
// Menschen, aber immer nur eine gleichzeitig. Die Lobby wartet 3–8
// Minuten: Kommt niemand, löst sie sich leise auf. Tritt ein echter
// Spieler bei, läuft der Start-Countdown, sobald alle menschlichen
// Gäste „Bereit“ gedrückt haben (Bereit-System + Countdown) – nie
// ungewollt und nie nach bloßer Zeit.
// Umgekehrt treten Bewohner auch offenen Lobbys echter Spieler bei –
// verzögert (30–90 s) und höchstens 2 je Lobby, ohne Chat-Texte.
// Das gilt für JEDE offene Menschen-Lobby, auch die von Gast-
// Spielern ohne Profil. Der Beitritt läuft nach dem Wachhund-
// Prinzip mit ZEITGARANTIE: Verfügbar ist jeder online Bewohner,
// der nicht an einem echten Tisch mit Menschen sitzt – wer nur
// eine eigene, noch menschenleere Lobby hostet, löst sie auf und
// kommt rüber (Menschen-Lobby hat Vorrang). So steht der erste
// Beitritt spätestens ~90 s nach Lobby-Erstellung, solange
// irgendein Bewohner online ist. Ist wirklich niemand online
// (früh morgens/nachts ist das Band 0–2 bzw. 0), wacht genau EIN
// Bewohner extra auf und tritt bei – der Beitritt steht dann
// spätestens nach ~2 Minuten. Ohne wartende Lobby bleiben die
// Uhrzeit-Bänder unverändert (nachts weiter leer).
// Am Tisch spielt der Bewohner mit Bot-Logik unter seiner eigenen
// Identität (Name/Avatar aus seinem Profil). Weil sein Sitz isBot ist,
// bleibt er von Menschen-Liga und Tages-Rangliste ausgeschlossen und
// die Partie zählt für den Menschen als normale Bot-Partie.
const AI_HOST_CHANCE = 0.05;                    // je Sozial-Takt, wenn keine KI-Lobby offen ist
const AI_HOST_WINDOW_MS = [3 * 60e3, 8 * 60e3]; // Wartefenster einer KI-Lobby
const AI_JOIN_DELAY_MS = [30e3, 90e3];          // Beitritts-Verzögerung in echte Lobbys
const AI_WAKE_DELAY_MS = [60e3, 110e3];         // Weck-Fall: Beitritt steht spätestens nach ~2 Min.
const AI_FIRST_JOIN_MS = 90e3;                  // Zeitgarantie: erster Beitritt ≤ ~90 s, sobald ein Bewohner online ist
let aiHostCooldownUntil = 0;
const aiRandBetween = (rand, [lo, hi]) => lo + rand() * (hi - lo);

function aiBusyResidentIds() {
  const busy = new Set();
  for (const t of tables.values()) {
    if (t.phase === 'gameEnd') continue;
    for (const p of t.players || []) if (p.aiResident) busy.add(p.aiResident);
  }
  return busy;
}
function aiFreeOnlineResidents() {
  const busy = aiBusyResidentIds();
  return R.aiProfiles(ranking)
    .filter(p => R.aiIsOnline(ranking, p.id) && !busy.has(p.id));
}
// --- Verfügbarkeit für Lobby-Beitritte NEU (Dennis, Live-Befund) ---
// Verfügbar ist jeder online Bewohner, der NICHT an einem echten
// Tisch mit Menschen sitzt. Wer nur eine eigene, noch menschenleere
// Bewohner-Lobby hostet, gilt als verfügbar – seine Lobby wird beim
// Beitritt aufgelöst (Menschen-Lobby hat immer Vorrang vor leerer
// Bewohner-Lobby). Simulierte Bewohner-Partien sind reine
// Buchhaltung ohne Sitz und blockieren niemanden. Geschützt bleiben
// nur echte Tische mit Menschen: wartende Lobbys mit Menschen und
// laufende echte Partien – von dort wird niemand abgezogen.
function aiSeatedWithHumans(id) {
  for (const t of tables.values()) {
    if (t.phase === 'gameEnd') continue;
    if (!(t.players || []).some(p => p.aiResident === id)) continue;
    if ((t.players || []).some(p => p.claimed && !p.isBot)) return true;
  }
  return false;
}
function aiJoinAvailableResidents() {
  return R.aiProfiles(ranking)
    .filter(p => R.aiIsOnline(ranking, p.id) && !aiSeatedWithHumans(p.id));
}
// Eigene, noch menschenleere Bewohner-Lobby des Bewohners (oder null).
function aiEmptyOwnLobby(id) {
  for (const t of tables.values())
    if (t.aiHost && t.aiHost.residentId === id && t.phase === 'lobby'
      && !(t.players || []).some(p => p.claimed && !p.isBot)) return t;
  return null;
}
// Bewohner für einen Beitritt freimachen: eigene leere Lobby ggf.
// auflösen (Menschen-Lobby hat Vorrang). Liefert die aufgelöste
// Lobby oder null.
function aiReleaseOwnLobby(prof, now, rand) {
  const own = aiEmptyOwnLobby(prof.id);
  if (!own) return null;
  dissolveAiLobby(own);
  aiHostCooldownUntil = now + aiRandBetween(rand, [2 * 60e3, 5 * 60e3]);
  return own;
}
// Wartende offene Lobby eines echten Spielers: Lobby-Phase, echter
// Gastgeber am Tisch, kein Dev-/Daily-/Tutorial-/Bewohner-Tisch.
function isWaitingHumanLobby(t) {
  if (!t || t.aiHost || t.dev || t.daily || t.tutorial || t.phase !== 'lobby') return false;
  const host = t.players[t.hostSeat ?? 0];
  if (!host || !host.claimed || host.isBot) return false; // echter Gastgeber nötig
  return t.players.some(p => p.claimed && !p.isBot);
}
// Weckt genau EINEN offline seienden Bewohner nur für eine wartende
// Menschen-Lobby (Dennis): Er kommt mit einer normalen Sitzung
// (30–60 Min., aiOnlineUntil) online – Tages-Schwerpunkte passend
// zur Uhrzeit zuerst – und wird vom Aufrufer sofort in die Lobby
// gesetzt (sitzend ist er danach wie gehabt rotationsgeschützt).
// Außerhalb wartender Lobbys wird nie geweckt: Die Uhrzeit-Bänder
// der Welt-Rotation bleiben unangetastet.
function aiWakeResident(now, rand) {
  const busy = aiBusyResidentIds();
  const prefs = R.aiPreferredTypes(R.berlinHour(now));
  const rankOf = p => { const i = prefs.indexOf(R.aiDayType(p.id)); return i === -1 ? prefs.length : i; };
  const candidates = R.aiProfiles(ranking)
    .filter(p => !R.aiIsOnline(ranking, p.id) && !busy.has(p.id))
    .sort((a, b) => (rankOf(a) - rankOf(b)) || (rand() - 0.5));
  if (!candidates.length) return null;
  const prof = candidates[0];
  ranking.aiOnline = ranking.aiOnline || {};
  ranking.aiOnline[prof.id] = true;
  ranking.aiOnlineUntil = ranking.aiOnlineUntil || {};
  ranking.aiOnlineUntil[prof.id] = R.aiSessionEnd(now, rand);
  return prof;
}
function seatAiResident(t, prof) {
  const p = (t.players || []).find(x => !x.claimed);
  if (!p) return null;
  p.claimed = true; p.isBot = true; p.aiResident = prof.id;
  if (t.joinSeq === undefined || t.joinSeq === null) t.joinSeq = 1;
  p.joinedSeq = t.joinSeq++;
  p.name = prof.name || 'Spieler'; p.profileId = prof.id; p.isGuest = false;
  p.avatar = prof.avatar || null; p.avatarImg = ''; p.title = prof.title || '';
  p.color = prof.color || ''; p.cardBack = prof.cardBack || 'standard';
  p.token = null; p.tokens = [];
  t.version++;
  return p;
}
function createAiLobby(now, rand) {
  const free = aiFreeOnlineResidents();
  if (!free.length) return null;
  const prof = free[Math.floor(rand() * free.length)];
  const playerCount = 3 + Math.floor(rand() * 4); // 3–6 Spieler
  const modes = ['dennis', 'jubilaeum', 'basis', 'dennis'];
  const mode = modes[Math.floor(rand() * modes.length)];
  const roundsPick = [5, 8, null][Math.floor(rand() * 3)]; // null = Standard-Runden
  const difficulties = ['schatten', 'schatten', 'lehrling', 'bannkreis'];
  const difficulty = difficulties[Math.floor(rand() * difficulties.length)];
  const hostToken = token();
  const t = E.createTable({ hostName: prof.name, hostToken,
    profile: { id: prof.id, name: prof.name, avatar: prof.avatar, title: prof.title, color: prof.color, cardBack: prof.cardBack },
    playerCount, mode, rounds: roundsPick === null ? undefined : roundsPick, difficulty });
  const seat0 = t.players[0];
  seat0.isBot = true; seat0.aiResident = prof.id;
  seat0.title = prof.title || ''; // Identität exakt wie im Profil (kein Standard-Titel)
  t.aiHost = { residentId: prof.id, openedAt: now,
    closesAt: now + aiRandBetween(rand, AI_HOST_WINDOW_MS) };
  tables.set(t.id, t); touch(t);
  return t;
}
function dissolveAiLobby(t) {
  clearTimeout(t._timer); t._timer = null; t._timerKind = null;
  tables.delete(t.id); saveSoon();
}
// Ein Sozial-Takt: KI-Lobbys verwalten (starten/auflösen), gelegentlich
// eine neue eröffnen, fällige Beitritte zu echten Lobbys ausführen.
function aiSocialStep(now = Date.now(), rand = Math.random) {
  const out = { hosted: null, started: [], dissolved: [], joined: [], woke: [] };
  R.seedAiResidents(ranking);
  // Sitzende Bewohner bleiben „online“ – die Online-Rotation darf sie
  // nicht mitten aus einer Lobby werfen.
  let onlineChanged = false;
  for (const t of tables.values())
    for (const p of t.players || [])
      if (p.aiResident && ranking.aiOnline && !ranking.aiOnline[p.aiResident]) {
        ranking.aiOnline[p.aiResident] = true; onlineChanged = true;
      }
  // 1) Bestehende KI-Lobbys verwalten.
  for (const t of [...tables.values()]) {
    if (!t.aiHost || t.phase !== 'lobby') continue;
    try {
      // Verwaiste Bewohner-Lobby: Der Gastgeber-Sitz gehört nicht mehr
      // dem Bewohner (z. B. Führungswechsel/Wiederherstellung) – dann
      // würde nie jemand starten. Sauber auflösen, statt einen
      // Menschen endlos auf „Warte, bis der Gastgeber startet …“
      // hängen zu lassen.
      const hostP = t.players[t.hostSeat ?? 0];
      if (!hostP || hostP.aiResident !== t.aiHost.residentId) {
        dissolveAiLobby(t); out.dissolved.push(t.id);
        aiHostCooldownUntil = now + aiRandBetween(rand, [2 * 60e3, 5 * 60e3]);
        continue;
      }
      const humans = t.players.filter(p => p.claimed && !p.isBot).length;
      if (humans > 0) {
        // Wachhund zum Bereit-System: Der Bewohner-Gastgeber lässt
        // den Start-Countdown laufen, sobald alle menschlichen
        // Gäste bereit sind, und startet bei dessen Ablauf (der
        // Bereit-Klick legt den Countdown sonst direkt beim
        // Ereignis an). Kein Zwangs-Start nach bloßer Zeit –
        // niemand legt ungewollt los.
        if (maybeStartAiLobby(t, now)) out.started.push(t.id);
      } else if (now >= t.aiHost.closesAt) {
        // Niemand beigetreten: nach dem Wartefenster leise auflösen.
        dissolveAiLobby(t); out.dissolved.push(t.id);
        aiHostCooldownUntil = now + aiRandBetween(rand, [2 * 60e3, 5 * 60e3]);
      }
    } catch (e) { console.error('KI-Lobby-Verwaltung fehlgeschlagen:', e.message); }
  }
  // 2) Beitritte zu offenen Lobbys echter Spieler (Wachhund, max. 2
  //    Bewohner je Lobby). Läuft VOR dem Eröffnen eigener KI-Lobbys:
  //    Ein wartender Mensch hat Vorrang, damit der einzige freie
  //    Bewohner nicht als Gastgeber einer leeren KI-Lobby „busy“
  //    wird, während ein echter Spieler wartet.
  for (const t of tables.values()) {
    if (!isWaitingHumanLobby(t)) continue;
    const seated = t.players.filter(p => p.aiResident).length;
    if (seated >= 2 || !t.players.some(p => !p.claimed)) { delete t._aiJoinAt; continue; }
    if (!t._aiJoinSeenAt) t._aiJoinSeenAt = now; // Beginn der Wartezeit (Garantie-/Wach-Frist)
    // Beitritt ausführen: Bewohner freimachen (seine eigene, noch
    // menschenleere Lobby wird aufgelöst – Menschen-Lobby hat
    // Vorrang) und sofort setzen. Gilt für JEDE offene Menschen-
    // Lobby, auch die von Gast-Spielern ohne Profil.
    const doJoin = (prof, woke) => {
      const dis = aiReleaseOwnLobby(prof, now, rand);
      if (dis) out.dissolved.push(dis.id);
      const seat = seatAiResident(t, prof);
      if (!seat) return false;
      if (woke) out.woke.push({ tableId: t.id, residentId: prof.id });
      out.joined.push({ tableId: t.id, residentId: prof.id, seat: seat.seat });
      touch(t);
      t._aiJoinAt = now + aiRandBetween(rand, AI_JOIN_DELAY_MS); // ggf. zweiter Bewohner später
      return true;
    };
    // ZEITGARANTIE (Dennis): Wartet die Lobby schon länger als
    // AI_FIRST_JOIN_MS auf ihren ERSTEN Bewohner und ist irgendein
    // Bewohner online verfügbar (notfalls aus seiner leeren eigenen
    // Lobby), kommt der Beitritt SOFORT – kein weiterer Zufalls-
    // Aufschub und kein verlorener Plan lässt ihn ausfallen.
    if (seated === 0 && now - t._aiJoinSeenAt > AI_FIRST_JOIN_MS) {
      const availNow = aiJoinAvailableResidents();
      if (availNow.length && doJoin(availNow[Math.floor(rand() * availNow.length)], false)) continue;
    }
    if (!t._aiJoinAt) { t._aiJoinAt = now + aiRandBetween(rand, AI_JOIN_DELAY_MS); continue; }
    if (now < t._aiJoinAt) continue;
    const avail = aiJoinAvailableResidents();
    if (avail.length) {
      // Fälliger Beitritt geschieht sofort – kein Würfel mehr, der
      // ihn immer wieder neu planen und die Lobby leer lassen könnte.
      doJoin(avail[Math.floor(rand() * avail.length)], false);
      continue;
    }
    // Niemand verfügbar online: Nach der Wach-Frist genau EINEN
    // Bewohner extra wecken und beitreten lassen – aber nur, wenn
    // noch keiner in dieser Lobby sitzt (für einen zweiten wird
    // niemand geweckt). Die Frist ist so kurz, dass der Beitritt
    // spätestens ~2 Min. nach Lobby-Erstellung steht. Geht der Plan
    // zwischendurch verloren (_aiJoinAt gelöscht), plant der Takt
    // oben einfach neu – die Wach-Frist ab _aiJoinSeenAt bleibt.
    if (seated === 0 && !t._aiWoke) {
      if (!t._aiWakeAt) t._aiWakeAt = t._aiJoinSeenAt + aiRandBetween(rand, AI_WAKE_DELAY_MS);
      if (now >= t._aiWakeAt) {
        const prof = aiWakeResident(now, rand);
        if (prof) {
          t._aiWoke = prof.id; onlineChanged = true;
          if (doJoin(prof, true)) continue;
        }
      }
    }
    t._aiJoinAt = now + 30e3; // wachsam bleiben, bis jemand frei ist / die Wach-Frist reift
  }
  // 3) Gelegentlich eine neue KI-Lobby eröffnen (immer nur eine) –
  //    aber nicht, solange eine Menschen-Lobby noch auf ihren ersten
  //    Bewohner wartet: Der freie Bewohner gehört dem Menschen.
  const anyAiLobby = [...tables.values()].some(t => t.aiHost && t.phase === 'lobby');
  const humanWaitsForResident = [...tables.values()].some(t =>
    isWaitingHumanLobby(t) && !t.players.some(p => p.aiResident));
  if (!anyAiLobby && !humanWaitsForResident && now >= aiHostCooldownUntil && rand() < AI_HOST_CHANCE) {
    const t = createAiLobby(now, rand);
    if (t) out.hosted = t.id;
  }
  if (onlineChanged) saveRanking();
  return out;
}
server._pace = (t) => pace(t);
server._ranking = () => ranking;
server._dbReady = () => dbReadyPromise;
server._dbActive = () => dbActive;
server._flushDb = flushDbSaveNow;
server._maybeRecordRanking = maybeRecordRanking;
server._tables = tables;
server._presenceSessions = presenceSessions;
server._berlinDateKey = berlinDateKey;
server._setGeoLookupForTest = fn => { geoLookupImpl = fn || null; };
server._aiWorldTick = (rand, opts) => {
  const r = R.aiWorldTick(ranking, rand, opts);
  if (r.changed) saveRanking();
  return r;
};
server._aiSocialStep = (rand, now) => aiSocialStep(
  now === undefined ? Date.now() : now, rand || Math.random);
// Test-Haken für den Start-Countdown: ein Wachhund-Takt mit
// wählbarer Zeit (Pflege + Ablauf aller Lobby-Countdowns).
server._lobbyTick = (now) => lobbyCountdownTick(now === undefined ? Date.now() : now);
server._openGames = () => openGamesList();
server._sweepZombies = (now) => sweepZombieTables(now === undefined ? Date.now() : now);
server._humanContactAt = (t) => humanContactAt(t);
server._formatRegion = formatRegion;
module.exports = server;
