'use strict';
// Ranglisten-Logik (rein, testbar). Bots werden nie gelistet, nur Menschen
// mit Profil-ID. Getrennte Wertungen: Ladder gegen andere Spieler,
// Sieg-Punkte online und gegen Bots je Schwierigkeit. Dazu EP/Level pro
// Profil. Tutorial zählt nicht, jedes Spiel nur einmal.
const CATEGORIES = {
  online: 'Online-Siege gegen Menschen',
  'bots-lehrling': 'Gegen Bots · Lehrling',
  'bots-schatten': 'Gegen Bots · Aufsteiger',
  'bots-bannkreis': 'Gegen Bots · Bannkreis-Meister',
  'bots-erzmagier': 'Gegen Bots · Erzmagier',
};
const DIFFICULTY_BONUS = { lehrling: 0, schatten: 50, bannkreis: 100, erzmagier: 150 };
// EP/Level: Level 2 ab 100 EP, danach steigt die nötige EP je Level um
// 100 (Level 3 ab 300, Level 4 ab 600, Level 5 ab 1000, Level 10 ab 4500).
const ACHIEVEMENT_XP = 50;
// Ladder: Start 20 Punkte = Bronze 3, Platzierung gegen mindestens einen
// anderen Menschen. Sieg deutlich plus, 2. Platz wenig plus, Vorletzter
// minus, Letzter mehr minus, Mitte neutral/klein. Bei Gleichstand wird
// der Mittelwert der belegten Plätze genommen. Die Deltas sind an die
// entzerrten Liga-Stufen angepasst: unten geht ein Aufstieg schnell,
// oben (breite Stufen) ist er anspruchsvoll.
// Alte Skalen: Version 1 = Start 1000, Staffeln 100 breit; Version 2 =
// Start 50, Staffeln 25 breit. Umrechnung Stufe bleibt erhalten (siehe
// convertLadderPointsFromVersion).
const LADDER_START = 20;
const LADDER_VERSION = 3;
// Store-Generation (Epoche): Dennis wollte am 29.12.2026 einen
// kompletten Neustart aller persönlichen Daten. Jeder Store und jeder
// Fortschritts-Snapshot trägt seine Generation. Passt die Generation
// eines geladenen Stores nicht zur aktuellen, wird er NICHT migriert,
// sondern durch einen frischen, leeren Store ersetzt (ensureStore) –
// und alte Snapshots werden von mergeProgressSnapshot abgelehnt.
// So können weder Server-Backups noch Handy-Sicherungen den
// zurückgesetzten Stand still wiederherstellen. Für einen künftigen
// erneuten Komplett-Reset einfach diese Zahl erhöhen.
// Epoche 2 (29.12.2026, zweiter Reset): Nach dem ersten Reset (Epoche 1)
// hatte ein alter Client Dennis' Identität per Heartbeat ohne
// Epochen-Angabe still wieder angelegt (leere Hülle mit frischen
// Werten). Darum: Epoche erhöht (der Epoche-1-Stand wird beim Start
// archiviert und geleert) UND die Anlage-Regel verschärft – ein Profil
// entsteht nur noch über den ausdrücklichen Profil-Erstellen-Ablauf
// bzw. einen Snapshot der laufenden Generation, nie mehr über
// Heartbeat/Presence/Abfragen (siehe server.js und weiter unten bei
// recordGame/recordDaily/evaluateAchievements).
const STORE_EPOCH = 3;
const LADDER_DELTAS = {
  3: [6, 0, -6],
  4: [7, 2, -2, -7],
  5: [8, 3, 0, -3, -8],
  6: [10, 4, 1, -1, -4, -10],
};
// Liga-System auf der Ladder, aufsteigend: Bronze, Silber, Gold, Diamant,
// Obsidian als oberste Liga. Jede Liga hat die Staffeln 1, 2 und 3 –
// innerhalb einer Liga ist 1 die unterste und 3 die oberste Staffel,
// danach folgt Staffel 1 der nächsten Liga (Bronze 1 → Bronze 2 →
// Bronze 3 → Silber 1 → … → Obsidian 3). Die Stufen sind entzerrt:
// unten kleine Abstände, nach oben immer größer (Bronze 10, Silber 15,
// Gold 20, Diamant 30, Obsidian 40 Punkte je Staffel). Start mit
// 20 Punkten ist Bronze 3, Obsidian 3 gibt es ab 305 Punkten.
const LEAGUE_WIDTHS = [10, 10, 10, 15, 15, 15, 20, 20, 20, 30, 30, 30, 40, 40, 40];
const LEAGUE_BOUNDS = [0];
for (const w of LEAGUE_WIDTHS) LEAGUE_BOUNDS.push(LEAGUE_BOUNDS[LEAGUE_BOUNDS.length - 1] + w);
const LEAGUES = [
  { id:'bronze', name:'Bronze', icon:'🥉', color:'#cd7f32' },
  { id:'silber', name:'Silber', icon:'🥈', color:'#c7ccd6' },
  { id:'gold', name:'Gold', icon:'🥇', color:'#f2c230' },
  { id:'diamant', name:'Diamant', icon:'💎', color:'#7fd4ff' },
  { id:'obsidian', name:'Obsidian', icon:'🌑', color:'#9a7bff' },
];
function leagueIndexForPoints(p) {
  let idx = 0;
  while (idx < 14 && p >= LEAGUE_BOUNDS[idx + 1]) idx++;
  return idx;
}
function leagueForPoints(points) {
  const p = Math.max(0, Math.round(Number(points) || 0));
  const idx = leagueIndexForPoints(p);
  const league = LEAGUES[Math.floor(idx / 3)];
  const division = (idx % 3) + 1;
  const nextAt = idx >= 14 ? null : LEAGUE_BOUNDS[idx + 1];
  return { id:league.id, name:league.name, icon:league.icon, color:league.color,
    division, index:idx, label:`${league.name} ${division}`,
    minPoints: LEAGUE_BOUNDS[idx], width: LEAGUE_WIDTHS[idx],
    nextAt, pointsToNext: nextAt === null ? 0 : nextAt - p };
}
function leagueTable() {
  return LEAGUES.map((l, i) => ({ id:l.id, name:l.name, icon:l.icon, color:l.color,
    divisions:[1, 2, 3].map(d => ({ division:d, from:LEAGUE_BOUNDS[i * 3 + d - 1],
      width:LEAGUE_WIDTHS[i * 3 + d - 1] })) }));
}
// Umrechnung von der Version-2-Skala (Staffeln je 25, Start 50) auf die
// entzerrte Skala: Die alte Stufe bleibt erhalten, der Fortschritt
// innerhalb der Stufe wird anteilig in die neue Stufenbreite übertragen.
function convertLadderPoints(oldPoints) {
  const p = Math.max(0, Math.round(Number.isFinite(oldPoints) ? oldPoints : LADDER_START));
  const idx = Math.max(0, Math.min(14, Math.floor(p / 25)));
  const frac = (p - idx * 25) / 25;
  return Math.max(0, Math.round(LEAGUE_BOUNDS[idx] + frac * LEAGUE_WIDTHS[idx]));
}
// Umrechnung je nach gespeicherter Skalen-Version (1 = alte 1000er-Skala
// über die Version-2-Formel, 2 = 25er-Staffeln, 3 = bereits aktuell).
function convertLadderPointsFromVersion(points, version) {
  let p = Number.isFinite(points) ? points : LADDER_START;
  if (!version || version < 2) p = Math.max(0, Math.round(50 + (p - 1000) / 2.5));
  if (!version || version < 3) p = convertLadderPoints(p);
  return Math.max(0, Math.round(p));
}

const ACHIEVEMENTS = [
  { id:'first-win', icon:'🏆', name:'Erster Sieg', desc:'Gewinne dein erstes Spiel.', reward:'Titel „Erster Sieger“', title:'Erster Sieger' },
  { id:'exact-10', icon:'🎯', name:'Präzisionsmagier', desc:'Sage 10 Stiche an und triff genau.', reward:'Titel „Präzisionsmagier“ + Kartenrücken Feuerberge', title:'Präzisionsmagier', cardBack:'phoenix' },
  { id:'bombe-last', icon:'💥', name:'Rissmeister', desc:'Reiße mit dem Riss den letzten Stich einer Runde ins Nichts.', reward:'Titel „Rissmeister“', title:'Rissmeister' },
  { id:'bann-drache', icon:'⛔', name:'Bannbrecher', desc:'Zerstöre einen Weltenfresser mit dem Bannkreis.', reward:'Titel „Bannbrecher“ + Kartenrücken Bannkreis', title:'Bannbrecher', cardBack:'bannkreis' },
  { id:'fee-drache', icon:'🧚', name:'Weltenfressertöter', desc:'Schlage den Weltenfresser mit dem Irrlicht.', reward:'Titel „Weltenfressertöter“ + Kartenrücken Weltenfresser', title:'Weltenfressertöter', cardBack:'drache' },
  { id:'umkehr-win', icon:'👑', name:'Gauklerkönig', desc:'Gewinne einen Stich als Gaukler durch Umkehr.', reward:'Kartenrücken Irrlicht', cardBack:'fee' },
  { id:'nebel-pot', icon:'🌫️', name:'Nebelräuber', desc:'Gewinne einen Nebel-Pott.', reward:'Kartenrücken Mondbestie', cardBack:'werwolf' },
  { id:'exact-zero', icon:'🕳️', name:'Nullnummer', desc:'Sage 0 Stiche an und triff genau.', reward:'Kartenrücken Tiefsee-Krake', cardBack:'leviathan' },
  { id:'exact-5', icon:'✨', name:'Sichere Hand', desc:'Triff in einem Spiel 5 Ansagen genau.', reward:'Kartenrücken Waldgeist', cardBack:'baumriese' },
  { id:'wins-10', icon:'⚔️', name:'Schattenlegende', desc:'Gewinne 10 Spiele.', reward:'Kartenrücken Wüsten-Sphinx', cardBack:'riesenadler' },
  { id:'daily-win', icon:'📅', name:'Tagesheld', desc:'Gewinne die tägliche Herausforderung.', reward:'Titel „Tagesheld“', title:'Tagesheld' },
  { id:'series-win', icon:'🏟️', name:'Turniermeister', desc:'Gewinne eine Turnierserie.', reward:'Titel „Turniermeister“', title:'Turniermeister' },
  { id:'streak-3', icon:'🔥', name:'Siegesserie', desc:'Gewinne 3 Spiele in Folge.', reward:'Titel „Feuerlauf“', title:'Feuerlauf' },
  { id:'streak-5', icon:'🌋', name:'Unaufhaltsam', desc:'Gewinne 5 Spiele in Folge.', reward:'Titel „Unaufhaltsamer“', title:'Unaufhaltsamer' },
  { id:'streak-10', icon:'☄️', name:'Schattensturm', desc:'Gewinne 10 Spiele in Folge.', reward:'Titel „Schattensturm“', title:'Schattensturm' },
  { id:'loss-3', icon:'🕯️', name:'Pechsträhne', desc:'Verliere 3 Spiele in Folge.', reward:'Titel „Pechvogel“', title:'Pechvogel' },
  { id:'loss-5', icon:'⚰️', name:'Grabesruhe', desc:'Verliere 5 Spiele in Folge.', reward:'Titel „Grabwanderer“', title:'Grabwanderer' },
  { id:'loss-10', icon:'💀', name:'Untot', desc:'Verliere 10 Spiele in Folge und spiel trotzdem weiter.', reward:'Titel „Untoter“', title:'Untoter' },
  { id:'wins-25', icon:'👑', name:'Schattenkönig', desc:'Gewinne 25 Spiele.', reward:'Titel „Schattenkönig“', title:'Schattenkönig' },
  { id:'wins-50', icon:'🌑', name:'Herr der Schatten', desc:'Gewinne 50 Spiele.', reward:'Titel „Herr der Schatten“', title:'Herr der Schatten' },
  { id:'online-5', icon:'🌐', name:'Menschenjäger', desc:'Gewinne 5 Online-Spiele gegen Menschen.', reward:'Titel „Menschenjäger“', title:'Menschenjäger' },
  { id:'online-15', icon:'🗡️', name:'Duellmeister', desc:'Gewinne 15 Online-Spiele gegen Menschen.', reward:'Titel „Duellmeister“', title:'Duellmeister' },
  { id:'bannkreis-3', icon:'⛔', name:'Meisterbrecher', desc:'Gewinne 3 Spiele gegen Bannkreis-Meister-Bots.', reward:'Titel „Meisterbrecher“', title:'Meisterbrecher' },
  { id:'bannkreis-10', icon:'🔮', name:'Großmagier-Schreck', desc:'Gewinne 10 Spiele gegen Bannkreis-Meister-Bots.', reward:'Titel „Großmagier-Schreck“', title:'Großmagier-Schreck' },
  { id:'exact-25', icon:'🎯', name:'Ansage-Orakel', desc:'Triff insgesamt 25 Ansagen genau.', reward:'Titel „Ansage-Orakel“', title:'Ansage-Orakel' },
  { id:'exact-100', icon:'🧿', name:'Schicksalsleser', desc:'Triff insgesamt 100 Ansagen genau.', reward:'Titel „Schicksalsleser“', title:'Schicksalsleser' },
  { id:'games-25', icon:'🃏', name:'Stammgast', desc:'Spiele 25 Spiele.', reward:'Titel „Stammgast“', title:'Stammgast' },
  { id:'games-100', icon:'🏰', name:'Burgherr', desc:'Spiele 100 Spiele.', reward:'Titel „Burgherr“', title:'Burgherr' },
];
const CHAT_MAX_MESSAGES = 200;
const CHAT_MAX_LENGTH = 240;
const CHAT_MIN_INTERVAL_MS = 2500;
const PRESENCE_TTL_MS = 15000;
const VISITS_MAX = 200;
const STATS_SESSIONS_MAX = 500;
const STATS_GAMES_MAX = 500;
const STATS_SESSION_GAP_MS = 30 * 60e3; // neue Sitzung nach >30 Min. ohne Lebenszeichen
const STATS_DAYS_MAX = 120;
const STATS_EVENTS_MAX = 40; // Trichter-Ereignisse je Sitzung (Deckel)
// Trichter-Ereignisse (Funnel) des Clients: Schlüssel-Schritte vom
// Öffnen des Spiels bis zur beendeten Partie. Nur diese Arten nimmt
// der Server an (POST /api/event); alles andere wird verworfen.
const FUNNEL_KINDS = ['app-opened', 'profile-created', 'lobby-created',
  'lobby-joined', 'game-started', 'game-finished', 'daily-started',
  'tutorial-started', 'tutorial-finished', 'tutorial-special-started',
  'tutorial-special-finished', 'rules-opened', 'ranking-viewed'];
function emptyStore() {
  return { players: {}, countedGames: {}, daily: {}, weekly: {}, friends: {}, friendRequests: [], invites: [], presence: {}, chat: [], chatSeq: 0, dms: {}, dmRead: {}, visits: [], statsSessions: [], statsGames: [], statsDays: {}, ladderVersion: LADDER_VERSION, storeEpoch: STORE_EPOCH };
}
function ensureStore(store) {
  if (!store || typeof store !== 'object') return emptyStore();
  if (store.storeEpoch !== STORE_EPOCH) {
    // Alte Store-Generation (Komplett-Reset): Inhalt vollständig durch
    // einen frischen, leeren Store ersetzen – an Ort und Stelle, damit
    // alle Referenzen auf das Store-Objekt gültig bleiben. Es wird
    // nichts aus der alten Generation übernommen.
    const fresh = emptyStore();
    for (const key of Object.keys(store)) delete store[key];
    Object.assign(store, fresh);
    return store;
  }
  store.players = store.players || {}; store.countedGames = store.countedGames || {};
  if (store.ladderVersion !== LADDER_VERSION) {
    // Bestehende Profile einmalig fair auf die entzerrte Skala umrechnen:
    // Die bisherige Liga-Stufe bleibt erhalten (Versions-Marker schützt
    // vor Doppel-Umrechnung).
    const fromVersion = store.ladderVersion;
    for (const prof of Object.values(store.players)) {
      if (prof && prof.ladder && Number.isFinite(prof.ladder.points))
        prof.ladder.points = convertLadderPointsFromVersion(prof.ladder.points, fromVersion);
    }
    store.ladderVersion = LADDER_VERSION;
  }
  if (!store.aiProgressResetV1) {
    // Einmaliger Level-Reset ALLER KI-Bewohner (Dennis): Sämtliche
    // Bewohner starten wieder bei Level 1 / 0 EP mit Liga-Startwert,
    // genullten Simulations-Statistiken und ohne Erfolge – wie neue
    // Profile. Identität (ID, Name, Avatar, Farbe) bleibt. Das Flag
    // im Store-Dokument sorgt dafür, dass der Reset genau EINMAL
    // läuft und bei späteren Starts/Deploys nie wieder. Es werden
    // ausschließlich Bewohner-Profile (ai: true) angefasst –
    // menschliche Profile/Fortschritte bleiben zu 100 % unberührt.
    for (const prof of Object.values(store.players))
      if (prof && prof.ai) resetAiResidentProgress(prof);
    store.aiProgressResetV1 = true;
  }
  if (!store.profilePurgeV130) {
    // Einmalige Profil-Bereinigung (Dennis, 01.01.2027, v130): Die
    // Alt-Profile „Stichjäger Dennis“ und „Testprofil Jochen“ werden
    // restlos vom Server entfernt – Profil selbst plus alle
    // Verweise (Freundeslisten/-anfragen, Einladungen, Anwesenheit,
    // Nachrichten-Verläufe/-Lesestände). Das Flag sorgt dafür, dass
    // die Bereinigung genau EINMAL läuft. Dennis' Hauptprofil,
    // Ka05 und die echte Luna stehen NICHT auf dieser Liste und
    // bleiben zu 100 % unberührt.
    const PURGE_IDS = ['p-my9afk82-820bw3v3', 'p-my9903ks-h148m15p'];
    for (const id of PURGE_IDS) {
      delete store.players[id];
      if (store.friends) delete store.friends[id];
      for (const [a, list] of Object.entries(store.friends || {}))
        if (Array.isArray(list)) store.friends[a] = list.filter(x => x !== id);
      store.friendRequests = (store.friendRequests || [])
        .filter(r => r && r.from !== id && r.to !== id);
      store.invites = (store.invites || [])
        .filter(i => i && i.from !== id && i.to !== id);
      if (store.presence) delete store.presence[id];
      if (store.aiOnline) delete store.aiOnline[id];
      if (store.aiOnlineUntil) delete store.aiOnlineUntil[id];
      for (const key of Object.keys(store.dms || {}))
        if (key.split('|').includes(id)) delete store.dms[key];
      delete (store.dmRead || {})[id];
      for (const other of Object.keys(store.dmRead || {}))
        if (store.dmRead[other]) delete store.dmRead[other][id];
    }
    store.profilePurgeV130 = true;
  }
  store.daily = store.daily || {}; store.friends = store.friends || {};
  store.weekly = store.weekly && typeof store.weekly === 'object' ? store.weekly : {};
  store.friendRequests = Array.isArray(store.friendRequests) ? store.friendRequests : [];
  store.dmRead = store.dmRead || {};
  if (!store.friendsMutualV2) {
    // Migration auf Freundschaft nur mit Annahme: Bisherige Einträge
    // waren einseitige Freundeslisten (man konnte jemanden einfach
    // „als Freund“ eintragen). Bestehende Einträge werden als bereits
    // bestehende Freundschaften behandelt und gegenseitig gemacht,
    // damit niemand seine Freunde verliert. Neue Freundschaften
    // entstehen ab jetzt nur noch über Anfrage + Annahme.
    for (const [a, list] of Object.entries(store.friends)) {
      for (const b of Array.isArray(list) ? list : []) {
        if (b === a || !store.players[b]) continue;
        const back = new Set(store.friends[b] || []);
        back.add(a); store.friends[b] = [...back];
      }
    }
    store.friendsMutualV2 = true;
  }
  store.dms = store.dms || {};
  store.invites = store.invites || []; store.presence = store.presence || {};
  store.aiOnline = store.aiOnline || {};
  store.aiOnlineUntil = store.aiOnlineUntil || {};
  store.visits = Array.isArray(store.visits) ? store.visits.slice(-VISITS_MAX) : [];
  store.statsSessions = Array.isArray(store.statsSessions) ? store.statsSessions.slice(-STATS_SESSIONS_MAX) : [];
  store.statsGames = Array.isArray(store.statsGames) ? store.statsGames.slice(-STATS_GAMES_MAX) : [];
  store.statsDays = store.statsDays && typeof store.statsDays === 'object' ? store.statsDays : {};
  store.chat = Array.isArray(store.chat) ? store.chat.slice(-CHAT_MAX_MESSAGES) : [];
  store.chatSeq = Number.isFinite(store.chatSeq)
    ? store.chatSeq
    : store.chat.reduce((max, m) => Math.max(max, Number(m && m.id) || 0), 0);
  for (const prof of Object.values(store.players)) ensureProfileProgress(prof);
  return store;
}
function emptyStats() { return { points: 0, games: 0, wins: 0, bestStreak: 0, streak: 0 }; }
function xpForLevel(level) {
  const l = Math.max(1, Math.floor(level) || 1);
  return l <= 1 ? 0 : 50 * (l - 1) * l;
}
function levelFromXp(xp) {
  const clean = Math.max(0, Math.floor(Number(xp) || 0));
  return Math.max(1, Math.floor((1 + Math.sqrt(1 + clean / 12.5)) / 2));
}
function progressForXp(xp) {
  const clean = Math.max(0, Math.floor(Number(xp) || 0));
  const level = levelFromXp(clean);
  const currentLevelXp = xpForLevel(level);
  const nextLevelXp = xpForLevel(level + 1);
  const intoLevel = clean - currentLevelXp;
  const neededForNext = nextLevelXp - clean;
  const span = nextLevelXp - currentLevelXp;
  return { xp: clean, level, currentLevelXp, nextLevelXp, intoLevel,
    neededForNext, progressPercent: span ? Math.min(100, Math.round(100 * intoLevel / span)) : 100 };
}
function emptyLadder() {
  return { points: LADDER_START, games: 0, wins: 0, seconds: 0, lasts: 0, bestPlace: null };
}
// --- Spätere Mail-Kopplung (nur vorbereitet, keine Registrierung) ---
// Die stabile Profil-ID ist der dauerhafte Anker des Fortschritts.
// Ein Profil kann schon heute optional eine E-Mail-Adresse tragen
// (email + linkedAt). Kommt später eine echte Registrierung, läuft
// die Kopplung so: 1) Tester trägt seine Mail im Profil ein (Endpunkt
// /api/profile/link-email), 2) bei der Registrierung wird die Mail
// verifiziert (Code/Link – kommt erst mit dem Login-System), 3) der
// Login findet über findProfileByEmail genau dieses Profil samt
// kompletter Historie wieder – es wird nichts migriert oder kopiert,
// die Profil-ID und alle Fortschritte bleiben einfach bestehen.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function normalizeEmail(v) {
  const e = String(v || '').trim().toLowerCase().slice(0, 120);
  return EMAIL_RE.test(e) ? e : null;
}
function linkEmail(store, profileId, email) {
  ensureStore(store);
  const prof = store.players[profileId];
  if (!prof) return { ok: false, error: 'Profil nicht gefunden.' };
  const e = normalizeEmail(email);
  if (!e) return { ok: false, error: 'Bitte eine gültige E-Mail-Adresse angeben.' };
  const other = Object.values(store.players).find(p => p.id !== profileId && p.email === e);
  if (other) return { ok: false, error: 'Diese E-Mail ist schon mit einem anderen Profil verknüpft.' };
  ensureProfileProgress(prof);
  prof.email = e;
  prof.linkedAt = prof.linkedAt || Date.now();
  return { ok: true, email: e, linkedAt: prof.linkedAt };
}
function findProfileByEmail(store, email) {
  ensureStore(store);
  const e = normalizeEmail(email);
  if (!e) return null;
  return Object.values(store.players).find(p => p.email === e) || null;
}
function ensureProfileProgress(prof) {
  if (!prof || typeof prof !== 'object') return prof;
  if (prof.email === undefined) prof.email = null;
  if (prof.linkedAt === undefined) prof.linkedAt = null;
  if (!Array.isArray(prof.unlockSeen)) prof.unlockSeen = [];
  if (!Array.isArray(prof.weeklyUnlocks)) prof.weeklyUnlocks = []; // Wochen-Challenge-Freischaltungen (v129)
  prof.loginChallenge = sanitizeLoginChallenge(prof.loginChallenge); // Login-Challenge (v129): Serie + letzter Tag + Geschafft-Flag
  prof.categories = prof.categories || {};
  prof.achievements = prof.achievements || {};
  prof.counters = prof.counters || {};
  if (!prof.ladder || typeof prof.ladder !== 'object') {
    // Bestehende Online-Spiele übernehmen, Ladder startet bei 50 (Bronze 3).
    const online = prof.categories.online || {};
    prof.ladder = { ...emptyLadder(), games: online.games || 0, wins: online.wins || 0 };
  } else {
    const ladder = prof.ladder;
    ladder.points = Number.isFinite(ladder.points) ? Math.max(0, Math.round(ladder.points)) : LADDER_START;
    ladder.games = Math.max(0, Math.floor(ladder.games) || 0);
    ladder.wins = Math.max(0, Math.floor(ladder.wins) || 0);
    ladder.seconds = Math.max(0, Math.floor(ladder.seconds) || 0);
    ladder.lasts = Math.max(0, Math.floor(ladder.lasts) || 0);
    ladder.bestPlace = Number.isFinite(ladder.bestPlace) ? ladder.bestPlace : null;
  }
  if (!Number.isFinite(prof.xp)) {
    // Einmalige Übernahme für Profile von vor dem Level-System, damit
    // bisherige Spiele/Siege/Erfolge nicht bei Level 1 neu anfangen.
    const tot = totalsOf(prof);
    prof.xp = tot.games * 20 + tot.wins * 30
      + Object.keys(prof.achievements).length * ACHIEVEMENT_XP
      + (prof.counters.exactRounds || 0) * 2;
  }
  prof.xp = Math.max(0, Math.floor(prof.xp));
  return prof;
}
function awardXp(prof, amount) {
  ensureProfileProgress(prof);
  const xpGain = Math.max(0, Math.round(Number(amount) || 0));
  const xpBefore = prof.xp;
  const levelBefore = levelFromXp(xpBefore);
  prof.xp += xpGain;
  const levelAfter = levelFromXp(prof.xp);
  return { xpGain, xpBefore, xpAfter: prof.xp, levelBefore, levelAfter,
    levelUp: levelAfter > levelBefore };
}
function placements(t) {
  const scores = (t.players || []).map(p => p.score || 0);
  const out = {};
  for (const p of t.players || []) {
    const score = p.score || 0;
    out[p.seat] = {
      place: 1 + scores.filter(s => s > score).length,
      tieCount: scores.filter(s => s === score).length,
      score,
    };
  }
  return out;
}
function ladderDelta(playerCount, place, tieCount = 1) {
  const table = LADDER_DELTAS[Math.min(6, Math.max(3, playerCount || 4))];
  const start = Math.min(table.length, Math.max(1, place || table.length));
  const count = Math.max(1, Math.min(tieCount || 1, table.length - start + 1));
  const sum = table.slice(start - 1, start - 1 + count).reduce((a, b) => a + b, 0);
  return Math.round(sum / count);
}
function gameXp(t, p, placeInfo) {
  const rounds = Math.max(0, t.totalRounds || 0);
  const place = placeInfo ? placeInfo.place : (t.playerCount || 4);
  const participation = 20 + rounds * 2;
  const placement = place === 1 ? 50
    : place === 2 ? 30
    : place >= (t.playerCount || 4) ? 5 : 15;
  const exact = 5 * Math.min(rounds, Math.max(0, (p.stats && p.stats.exactRounds) || 0));
  const humans = (t.players || []).filter(x => x.claimed && !x.isBot).length;
  const bonus = t.daily || humans >= 2 ? 10 : 0;
  return { total: participation + placement + exact + bonus,
    participation, placement, exact, bonus };
}
function recordLadder(prof, t, placeInfo) {
  const humans = (t.players || []).filter(p => p.claimed && !p.isBot).length;
  if (humans < 2 || t.tutorial) return null;
  ensureProfileProgress(prof);
  const ladder = prof.ladder;
  const pointsBefore = ladder.points;
  const nominalDelta = ladderDelta(t.playerCount || (t.players || []).length,
    placeInfo.place, placeInfo.tieCount);
  ladder.points = Math.max(0, ladder.points + nominalDelta);
  ladder.games += 1;
  if (placeInfo.place === 1) ladder.wins += 1;
  if (placeInfo.place === 2) ladder.seconds += 1;
  if (placeInfo.place >= (t.playerCount || 4)) ladder.lasts += 1;
  ladder.bestPlace = ladder.bestPlace === null
    ? placeInfo.place : Math.min(ladder.bestPlace, placeInfo.place);
  const leagueBefore = leagueForPoints(pointsBefore);
  const leagueAfter = leagueForPoints(ladder.points);
  return { place: placeInfo.place, tieCount: placeInfo.tieCount,
    delta: ladder.points - pointsBefore, nominalDelta,
    pointsBefore, pointsAfter: ladder.points, games: ladder.games, wins: ladder.wins,
    leagueBefore: leagueBefore.label, leagueAfter: leagueAfter.label,
    leagueChange: leagueAfter.index - leagueBefore.index };
}

function categoryOf(t) {
  const humans = (t.players || []).filter(p => p.claimed && !p.isBot);
  if (humans.length >= 2) return 'online';
  const d = DIFFICULTY_BONUS[t.difficulty] !== undefined ? t.difficulty : 'schatten';
  return 'bots-' + d;
}
// Punkteformel für den Sieg (Platz 1, Gleichstand = alle Sieger):
// 100 Basis + 20 je Spieler über 3 + 5 je Runde + Schwierigkeits-Bonus
// (Lehrling 0 / Aufsteiger 50 / Bannkreis-Meister 100, online 75) + Vorsprung-Bonus
// (Punkteabstand zum Zweiten, gedeckelt auf 50).
function winPoints(t, winnerScore, secondScore) {
  const cat = categoryOf(t);
  const diffBonus = cat === 'online' ? 75 : DIFFICULTY_BONUS[t.difficulty] || 0;
  const margin = Math.max(0, Math.min(50, winnerScore - secondScore));
  return 100 + 20 * Math.max(0, (t.playerCount || 4) - 3)
    + 5 * (t.totalRounds || 0) + diffBonus + margin;
}
function upsertProfile(store, profile) {
  if (!profile || !profile.id) return null;
  const id = String(profile.id).slice(0, 64);
  if (!store.players[id]) store.players[id] = { id, name: '', avatar: null, title: '', color: '', categories: {} };
  const p = store.players[id];
  if (profile.email !== undefined) {
    const e = normalizeEmail(profile.email);
    if (e) { p.email = e; p.linkedAt = p.linkedAt || Date.now(); }
  }
  if (profile.name) p.name = String(profile.name).slice(0, 20);
  if (profile.avatar) p.avatar = String(profile.avatar).slice(0, 40);
  if (profile.avatarImg !== undefined) p.avatarImg = (typeof profile.avatarImg === 'string'
    && profile.avatarImg.length <= 80000
    && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(profile.avatarImg)) ? profile.avatarImg : '';
  if (profile.title !== undefined) p.title = String(profile.title || '').slice(0, 30);
  if (profile.color) p.color = String(profile.color).slice(0, 20);
  if (profile.cardBack) p.cardBack = String(profile.cardBack).slice(0, 30);
  p.achievements = p.achievements || {};
  ensureProfileProgress(p);
  return p;
}
// --- Fortschritts-Backup (Client-Snapshot + Server-Abgleich) ---
// Der komplette Fortschritt (EP/Level, Ladder, Statistiken, Erfolge)
// liegt serverseitig in einer Datei auf Render Frees flüchtiger Platte.
// Geht die Datei bei Deploy/neuer Instanz verloren, war bisher alles
// auf 0. Darum bekommt der Client bei jeder Antwort einen Snapshot
// seines Fortschritts, sichert ihn lokal (localStorage) und schickt
// ihn nach einem Server-Verlust zurück. Zusammenführen heißt: je Feld
// gewinnt der höhere Wert (Union bei Erfolgen) – ein Snapshot kann
// einen neueren Serverstand also nie zurücksetzen, und der Server
// übernimmt wiederhergestellte Werte als neuen Stand. Sanity-Kappen
// begrenzen, was ein Snapshot überhaupt behaupten kann.
const SNAPSHOT_CAPS = { xp: 10000000, ladderPoints: 1000000, count: 1000000, points: 100000000 };
function snapNum(v, cap) {
  const n = Math.floor(Number(v) || 0);
  return Math.max(0, Math.min(cap, Number.isFinite(n) ? n : 0));
}
function snapshotCategories(cats) {
  const out = {};
  for (const key of Object.keys(CATEGORIES)) {
    const st = cats && cats[key];
    if (!st || typeof st !== 'object') continue;
    out[key] = { points: snapNum(st.points, SNAPSHOT_CAPS.points),
      games: snapNum(st.games, SNAPSHOT_CAPS.count), wins: snapNum(st.wins, SNAPSHOT_CAPS.count),
      streak: snapNum(st.streak, SNAPSHOT_CAPS.count), bestStreak: snapNum(st.bestStreak, SNAPSHOT_CAPS.count),
      lossStreak: snapNum(st.lossStreak, SNAPSHOT_CAPS.count), bestLossStreak: snapNum(st.bestLossStreak, SNAPSHOT_CAPS.count) };
  }
  return out;
}
function progressSnapshotOf(prof) {
  if (!prof || !prof.id) return null;
  ensureProfileProgress(prof);
  const achievements = {};
  for (const id of Object.keys(prof.achievements || {}))
    if (ACHIEVEMENTS.some(a => a.id === id)) achievements[id] = snapNum(prof.achievements[id], 1e15) || Date.now();
  const exactCountedGames = {};
  const counted = Object.entries((prof.counters && prof.counters.exactCountedGames) || {})
    .sort((a, b) => (Number(a[1]) || 0) - (Number(b[1]) || 0)).slice(-500);
  for (const [gid, at] of counted) exactCountedGames[String(gid).slice(0, 64)] = snapNum(at, 1e15) || Date.now();
  return { v: 1, epoch: STORE_EPOCH, id: prof.id,
    name: prof.name || '', avatar: prof.avatar || null, avatarImg: '',
    title: prof.title || '', color: prof.color || '', cardBack: prof.cardBack || 'standard',
    email: prof.email || null, linkedAt: prof.linkedAt || null,
    xp: snapNum(prof.xp, SNAPSHOT_CAPS.xp),
    ladder: { points: snapNum(prof.ladder.points, SNAPSHOT_CAPS.ladderPoints),
      games: snapNum(prof.ladder.games, SNAPSHOT_CAPS.count), wins: snapNum(prof.ladder.wins, SNAPSHOT_CAPS.count),
      seconds: snapNum(prof.ladder.seconds, SNAPSHOT_CAPS.count), lasts: snapNum(prof.ladder.lasts, SNAPSHOT_CAPS.count),
      bestPlace: Number.isFinite(prof.ladder.bestPlace) ? prof.ladder.bestPlace : null },
    categories: snapshotCategories(prof.categories),
    achievements,
    // Gesehen-Status der Freischalt-Overlays mit ins Backup nehmen,
    // sonst kämen schon gezeigte Erfolge nach einer Wiederherstellung
    // als „neu“ zurück (Dennis: jede Freischaltung nur EINMAL zeigen).
    // Wochen-Freischaltungen (v129, „weekly:<key>“) zählen mit.
    unlockSeen: (Array.isArray(prof.unlockSeen) ? prof.unlockSeen : [])
      .map(String).filter(x => ACHIEVEMENTS.some(a => a.id === x)
        || (x.startsWith('weekly:') && WEEKLY_REWARDS.some(r => r.key === x.slice(7)))
        || x === LOGIN_CHALLENGE_UNLOCK_ID).slice(0, 100),
    // Wochen-Challenge-Freischaltungen (v129) bleiben dauerhaft –
    // auch über eine Snapshot-Wiederherstellung hinweg.
    weeklyUnlocks: (Array.isArray(prof.weeklyUnlocks) ? prof.weeklyUnlocks : [])
      .map(String).filter(k => WEEKLY_REWARDS.some(r => r.key === k)),
    // Login-Challenge (v129): Serie/letzter Tag/Geschafft mit ins
    // Backup nehmen, damit der Stand einen Server-Verlust überlebt.
    loginChallenge: sanitizeLoginChallenge(prof.loginChallenge),
    counters: { exactRounds: snapNum((prof.counters || {}).exactRounds, SNAPSHOT_CAPS.count), exactCountedGames } };
}
function mergeProgressSnapshot(store, snapshot) {
  ensureStore(store);
  if (!snapshot || typeof snapshot !== 'object') return null;
  // Snapshots aus einer alten Store-Generation (vor dem Komplett-
  // Reset) werden nicht mehr eingespielt – der Neustart bleibt leer.
  if (snapshot.epoch !== STORE_EPOCH) return null;
  const id = String(snapshot.id || '').slice(0, 64);
  if (!id) return null;
  const prof = upsertProfile(store, { id, name: snapshot.name, avatar: snapshot.avatar,
    avatarImg: snapshot.avatarImg, title: snapshot.title, color: snapshot.color,
    cardBack: snapshot.cardBack });
  if (!prof) return null;
  // Mail-Kopplung mit wiederherstellen, aber nie einer anderen
  // Profil-ID wegnehmen (Konflikt = Kopplung bleibt serverseitig).
  const snapMail = normalizeEmail(snapshot.email);
  if (snapMail && !Object.values(store.players).some(p => p.id !== id && p.email === snapMail)) {
    prof.email = snapMail;
    prof.linkedAt = prof.linkedAt || snapNum(snapshot.linkedAt, 1e15) || Date.now();
  }
  // EP: nur hoch, nie runter.
  prof.xp = Math.max(prof.xp, snapNum(snapshot.xp, SNAPSHOT_CAPS.xp));
  // Ladder: Punkte und Zähler je Feld max, bester Platz min.
  const sl = snapshot.ladder && typeof snapshot.ladder === 'object' ? snapshot.ladder : {};
  prof.ladder.points = Math.max(prof.ladder.points, snapNum(sl.points, SNAPSHOT_CAPS.ladderPoints));
  for (const f of ['games', 'wins', 'seconds', 'lasts'])
    prof.ladder[f] = Math.max(prof.ladder[f] || 0, snapNum(sl[f], SNAPSHOT_CAPS.count));
  if (Number.isFinite(sl.bestPlace))
    prof.ladder.bestPlace = prof.ladder.bestPlace === null
      ? sl.bestPlace : Math.min(prof.ladder.bestPlace, sl.bestPlace);
  // Statistiken je Kategorie und Feld max.
  const cats = snapshotCategories(snapshot.categories);
  for (const [key, st] of Object.entries(cats)) {
    if (!prof.categories[key]) prof.categories[key] = emptyStats();
    const cur = prof.categories[key];
    for (const f of ['points', 'games', 'wins', 'streak', 'bestStreak', 'lossStreak', 'bestLossStreak'])
      cur[f] = Math.max(cur[f] || 0, st[f] || 0);
  }
  // Erfolge: Union, frühester Zeitpunkt bleibt.
  for (const [aid, at] of Object.entries(snapshot.achievements || {})) {
    if (!ACHIEVEMENTS.some(a => a.id === aid)) continue;
    const when = snapNum(at, 1e15) || Date.now();
    if (!prof.achievements[aid] || when < prof.achievements[aid]) prof.achievements[aid] = when;
  }
  // Freischalt-Gesehen: Union – was irgendwo schon als Overlay gezeigt
  // wurde, wird nach einer Wiederherstellung nie wieder als neu gezeigt.
  if (Array.isArray(snapshot.unlockSeen)) {
    const seen = new Set(Array.isArray(prof.unlockSeen) ? prof.unlockSeen.map(String) : []);
    for (const x of snapshot.unlockSeen) {
      const aid = String(x);
      if (ACHIEVEMENTS.some(a => a.id === aid)
        || (aid.startsWith('weekly:') && WEEKLY_REWARDS.some(r => r.key === aid.slice(7)))
        || aid === LOGIN_CHALLENGE_UNLOCK_ID) seen.add(aid);
    }
    prof.unlockSeen = [...seen].slice(0, 100);
  }
  // Wochen-Challenge-Freischaltungen (v129): Union – einmal
  // freigeschaltete Rücken/Titel gehen nie wieder verloren.
  if (Array.isArray(snapshot.weeklyUnlocks)) {
    const have = new Set(Array.isArray(prof.weeklyUnlocks) ? prof.weeklyUnlocks.map(String) : []);
    for (const k of snapshot.weeklyUnlocks) {
      const key = String(k);
      if (WEEKLY_REWARDS.some(r => r.key === key)) have.add(key);
    }
    prof.weeklyUnlocks = [...have];
  }
  // Login-Challenge (v129): Geschafft ist dauerhaft (Union). Bei der
  // laufenden Serie gewinnt der Stand mit dem späteren Login-Tag;
  // am selben Tag gewinnt die längere Serie.
  if (snapshot.loginChallenge) {
    const snapLc = sanitizeLoginChallenge(snapshot.loginChallenge);
    const curLc = prof.loginChallenge;
    if (snapLc.done) prof.loginChallenge = { streak: LOGIN_CHALLENGE_TARGET, lastDay: snapLc.lastDay || curLc.lastDay, done: true };
    else if (snapLc.lastDay && (!curLc.lastDay || snapLc.lastDay > curLc.lastDay)) prof.loginChallenge = snapLc;
    else if (snapLc.lastDay && snapLc.lastDay === curLc.lastDay)
      prof.loginChallenge = { streak: Math.max(curLc.streak, snapLc.streak), lastDay: curLc.lastDay, done: curLc.done };
  }
  // Genaue Ansagen: Zähler max, gezählte Spiele Union (Doppelzählungsschutz).
  prof.counters = prof.counters || {};
  prof.counters.exactRounds = Math.max(prof.counters.exactRounds || 0,
    snapNum((snapshot.counters || {}).exactRounds, SNAPSHOT_CAPS.count));
  const scg = (snapshot.counters || {}).exactCountedGames;
  if (scg && typeof scg === 'object') {
    prof.counters.exactCountedGames = prof.counters.exactCountedGames || {};
    for (const [gid, at] of Object.entries(scg))
      if (!(gid in prof.counters.exactCountedGames))
        prof.counters.exactCountedGames[String(gid).slice(0, 64)] = snapNum(at, 1e15) || Date.now();
    const keys = Object.keys(prof.counters.exactCountedGames);
    if (keys.length > 500) {
      keys.sort((a, b) => prof.counters.exactCountedGames[a] - prof.counters.exactCountedGames[b]);
      for (const gid of keys.slice(0, keys.length - 500)) delete prof.counters.exactCountedGames[gid];
    }
  }
  return prof;
}
function totalsOf(prof) {
  const tot = { games:0, wins:0, points:0 };
  for (const st of Object.values(prof.categories || {})) { tot.games += st.games||0; tot.wins += st.wins||0; tot.points += st.points||0; }
  return tot;
}
function unlock(prof, id, out, details) {
  prof.achievements = prof.achievements || {};
  if (!prof.achievements[id]) {
    prof.achievements[id] = Date.now();
    out.push(id);
    const xp = awardXp(prof, ACHIEVEMENT_XP);
    if (details) details.push({ id, ...xp });
  }
}
function evaluateAchievements(store, t, opts = {}) {
  ensureStore(store);
  // Nur Profile werten, die es im Store schon gibt: Ein Spielende darf
  // kein Profil (wieder) anlegen – Profile entstehen nur über den
  // ausdrücklichen Erstellen-Ablauf (Komplett-Reset-Härtung, Epoche 2).
  const humans = (t.players || []).filter(p => p.claimed && !p.isBot && p.profileId && store.players[p.profileId]);
  const scores = t.players.map(p=>p.score||0); const top = Math.max(...scores);
  const result = [];
  for (const p of humans) {
    const prof = upsertProfile(store, { id:p.profileId, name:p.name, avatar:p.avatar, avatarImg:p.avatarImg, title:p.title, color:p.color, cardBack:p.cardBack });
    const fresh = []; const freshDetails = [];
    const tot = totalsOf(prof); const st = p.stats || {}; const won = (p.score||0) === top;
    if (won && tot.wins >= 1) unlock(prof,'first-win',fresh,freshDetails);
    if ((st.maxExactBid||0) >= 10) unlock(prof,'exact-10',fresh,freshDetails);
    if (st.bombeLast) unlock(prof,'bombe-last',fresh,freshDetails);
    if (st.bannVsDrache) unlock(prof,'bann-drache',fresh,freshDetails);
    if (st.feeVsDrache) unlock(prof,'fee-drache',fresh,freshDetails);
    if (st.umkehrWin) unlock(prof,'umkehr-win',fresh,freshDetails);
    if (st.nebelPotWin) unlock(prof,'nebel-pot',fresh,freshDetails);
    if ((st.exactZero||0) >= 1) unlock(prof,'exact-zero',fresh,freshDetails);
    if ((st.exactRounds||0) >= 5) unlock(prof,'exact-5',fresh,freshDetails);
    if (tot.wins >= 10) unlock(prof,'wins-10',fresh,freshDetails);
    if (t.daily && won) unlock(prof,'daily-win',fresh,freshDetails);
    if (opts.seriesWinnerId && opts.seriesWinnerId === p.profileId) unlock(prof,'series-win',fresh,freshDetails);
    prof.counters = prof.counters || {};
    // Erfolge können bei Turnierende + Spielwertung zweimal ausgewertet
    // werden: genaue Ansagen (und damit EP-Erfolge) nur einmal je Spiel zählen.
    prof.counters.exactCountedGames = prof.counters.exactCountedGames || {};
    if (!t.daily && !(t.id && prof.counters.exactCountedGames[t.id])) {
      prof.counters.exactRounds = (prof.counters.exactRounds||0) + (st.exactRounds||0);
      if (t.id) prof.counters.exactCountedGames[t.id] = Date.now();
      const counted = Object.keys(prof.counters.exactCountedGames);
      if (counted.length > 500) {
        counted.sort((a,b)=>prof.counters.exactCountedGames[a]-prof.counters.exactCountedGames[b]);
        for (const id of counted.slice(0, counted.length - 500)) delete prof.counters.exactCountedGames[id];
      }
    }
    const cats = prof.categories || {};
    const bestStreak = Math.max(0, ...Object.values(cats).map(c=>c.bestStreak||0));
    const bestLoss = Math.max(0, ...Object.values(cats).map(c=>c.bestLossStreak||0));
    if (bestStreak >= 3) unlock(prof,'streak-3',fresh,freshDetails);
    if (bestStreak >= 5) unlock(prof,'streak-5',fresh,freshDetails);
    if (bestStreak >= 10) unlock(prof,'streak-10',fresh,freshDetails);
    if (bestLoss >= 3) unlock(prof,'loss-3',fresh,freshDetails);
    if (bestLoss >= 5) unlock(prof,'loss-5',fresh,freshDetails);
    if (bestLoss >= 10) unlock(prof,'loss-10',fresh,freshDetails);
    if (tot.wins >= 25) unlock(prof,'wins-25',fresh,freshDetails);
    if (tot.wins >= 50) unlock(prof,'wins-50',fresh,freshDetails);
    if (((cats.online||{}).wins||0) >= 5) unlock(prof,'online-5',fresh,freshDetails);
    if (((cats.online||{}).wins||0) >= 15) unlock(prof,'online-15',fresh,freshDetails);
    if (((cats['bots-bannkreis']||{}).wins||0) >= 3) unlock(prof,'bannkreis-3',fresh,freshDetails);
    if (((cats['bots-bannkreis']||{}).wins||0) >= 10) unlock(prof,'bannkreis-10',fresh,freshDetails);
    if ((prof.counters.exactRounds||0) >= 25) unlock(prof,'exact-25',fresh,freshDetails);
    if ((prof.counters.exactRounds||0) >= 100) unlock(prof,'exact-100',fresh,freshDetails);
    if (tot.games >= 25) unlock(prof,'games-25',fresh,freshDetails);
    if (tot.games >= 100) unlock(prof,'games-100',fresh,freshDetails);
    if (fresh.length) result.push({ seat:p.seat, profileId:p.profileId, unlocked:fresh,
      unlockedNames:fresh.map(id => (ACHIEVEMENTS.find(a=>a.id===id)||{}).name || id),
      xpGain:freshDetails.reduce((sum,d)=>sum+d.xpGain,0),
      xpBefore:freshDetails[0].xpBefore, xpAfter:freshDetails[freshDetails.length-1].xpAfter,
      levelBefore:freshDetails[0].levelBefore, levelAfter:freshDetails[freshDetails.length-1].levelAfter,
      levelUp:freshDetails.some(d=>d.levelUp), details:freshDetails });
  }
  return result;
}
// Tages-Challenge (Dennis): Es gibt jeden Tag genau EINE neue
// Herausforderung. Die vom Vortag verfällt – kein Nachholen, kein
// Aufsammeln offener Challenges. Der Server hält deshalb nur den
// laufenden Tag vor und wertet Ergebnisse nur für ihn.
function berlinDateKey(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone:'Europe/Berlin', year:'numeric', month:'2-digit', day:'2-digit' }).format(now);
}
function pruneDaily(store, keepDate) {
  ensureStore(store);
  let changed = false;
  for (const d of Object.keys(store.daily)) if (d !== keepDate) { delete store.daily[d]; changed = true; }
  return changed;
}
function dailyStatus(store, date, profileId) {
  ensureStore(store);
  const entry = profileId ? (store.daily[date] || {})[profileId] : null;
  return { date, open: !entry, done: !!entry, score: entry ? entry.score : null, games: entry ? (entry.games || 1) : 0 };
}
function recordDaily(store, t, refDate) {
  ensureStore(store);
  if (!t.daily || !t.dailyDate || t.phase !== 'gameEnd') return null;
  // Verfall: Nur der laufende Tag zählt. Ein Spiel, das über
  // Mitternacht endet, holt die Challenge von gestern nicht nach.
  const today = refDate || berlinDateKey();
  if (t.dailyDate !== today) return null;
  pruneDaily(store, today);
  if (store.countedGames['daily:'+t.id]) return null;
  // Wie bei recordGame: nur bereits vorhandene Profile werten.
  const humans = (t.players||[]).filter(p=>p.claimed && !p.isBot && p.profileId && store.players[p.profileId]);
  if (!humans.length) return null;
  const day = store.daily[t.dailyDate] || (store.daily[t.dailyDate] = {});
  const awards = [];
  for (const p of humans) {
    upsertProfile(store,{id:p.profileId,name:p.name,avatar:p.avatar,avatarImg:p.avatarImg,title:p.title,color:p.color,cardBack:p.cardBack});
    const prev = day[p.profileId];
    const entry = { profileId:p.profileId, score:p.score||0, games:((prev&&prev.games)||0)+1, at:Date.now() };
    if (!prev || entry.score > prev.score) day[p.profileId] = entry; else prev.games = entry.games;
    const award = { seat:p.seat, profileId:p.profileId, score:p.score||0, best:day[p.profileId].score };
    // Wochen-Challenge (v129): Tages-Abschluss zählt auch für die
    // laufende Woche; wer damit alle 7 Tage komplett hat, schaltet
    // die Wochen-Belohnung frei (Vermerk am Award für die Anzeige).
    const weeklyUnlock = recordWeekly(store, t.dailyDate, p.profileId, day[p.profileId].score);
    if (weeklyUnlock) award.weeklyUnlock = weeklyUnlock;
    awards.push(award);
  }
  store.countedGames['daily:'+t.id] = Date.now();
  return { date:t.dailyDate, awards };
}
function dailyLeaderboard(store, date) {
  ensureStore(store);
  pruneDaily(store, date); // nur der abgefragte (laufende) Tag bleibt
  const day = store.daily[date] || {};
  return { date, list:Object.values(day).filter(e=>{ const p=store.players[e.profileId]||{}; return !p.ai; }).map(e=>{ const p=store.players[e.profileId]||{};
    const progress = progressForXp(p.xp || 0);
    return { id:e.profileId, name:p.name||'Spieler', avatar:p.avatar, avatarImg:p.avatarImg||'', title:p.title||'', color:p.color||'', xp:progress.xp, level:progress.level, league:leagueForPoints(p.ladder ? p.ladder.points : LADDER_START), score:e.score, games:e.games||1 };
  }).sort((a,b)=>b.score-a.score || a.name.localeCompare(b.name)) };
}
// --- Wochen-Challenge (Dennis, v129) ---
// Woche Freitag–Donnerstag (Europe/Berlin; Dennis' Korrektur vom
// 31.12.2026: Die Challenge-Woche startet am Freitag). Wer alle 7
// Tages-Challenges einer Woche schafft, schaltet die Belohnung der
// Woche frei: einen exklusiven Kartenrücken + einen Spezial-Titel.
// Die drei Motiv/Titel-Paare rotieren deterministisch wochenweise.
// Wochen-Punkte = Summe der Tages-Bestwerte der Woche je Spieler
// (nur Menschen); die Wochen-Rangliste gilt immer nur für die
// laufende Woche (Freitag Neustart). Freigeschaltete Rücken/Titel
// bleiben dauerhaft im Profil (prof.weeklyUnlocks).
const WEEKLY_REWARDS = [
  { key: 'mondphasen', back: 'mondphasen', backLabel: 'Mondphasen', title: 'Mondwächter' },
  { key: 'sternenrunen', back: 'sternenrunen', backLabel: 'Sternenrunen', title: 'Sternenläufer' },
  { key: 'drachenauge', back: 'drachenauge', backLabel: 'Drachenauge', title: 'Drachenhüter' },
];
// Freitag (Berlin) der Woche, zu der ein Tages-Schlüssel gehört –
// die Challenge-Woche läuft Freitag 00:00 bis Donnerstag 24:00.
function berlinWeekKey(dateKey) {
  const [y, m, d] = String(dateKey).split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const dow = dt.getUTCDay(); // 0 = Sonntag, 5 = Freitag
  dt.setUTCDate(dt.getUTCDate() - ((dow + 2) % 7)); // zurück auf Freitag
  return dt.toISOString().slice(0, 10);
}
// Deterministische Wochen-Rotation: Wochen seit dem Referenz-Freitag
// 2026-12-25 modulo 3 (Woche Fr 25.12.–Do 31.12.2026 = Index 0).
function weeklyRewardFor(weekKey) {
  const [y, m, d] = String(weekKey).split('-').map(Number);
  const weeks = Math.round((Date.UTC(y, (m || 1) - 1, d || 1) - Date.UTC(2026, 11, 25)) / (7 * 86400000));
  const idx = ((weeks % WEEKLY_REWARDS.length) + WEEKLY_REWARDS.length) % WEEKLY_REWARDS.length;
  return WEEKLY_REWARDS[idx];
}
function weeklyEntry(store, weekKey, profileId) {
  if (!store.weekly || typeof store.weekly !== 'object') store.weekly = {};
  if (!store.weekly[weekKey]) store.weekly[weekKey] = {};
  if (!store.weekly[weekKey][profileId])
    store.weekly[weekKey][profileId] = { days: {}, points: 0 };
  return store.weekly[weekKey][profileId];
}
// Einen Tages-Abschluss in die Wochen-Wertung übernehmen. Gibt bei
// erstmaligem Komplettieren aller 7 Tage die freigeschaltete
// Belohnung zurück (sonst null). Alte Wochen werden weggeräumt
// (nur laufende + Vorwoche bleiben im Store).
function recordWeekly(store, dateKey, profileId, score) {
  const weekKey = berlinWeekKey(dateKey);
  const entry = weeklyEntry(store, weekKey, profileId);
  const prev = entry.days[dateKey];
  if (prev === undefined || score > prev) entry.days[dateKey] = score;
  entry.points = Object.values(entry.days).reduce((a, b) => a + b, 0);
  const prevWeek = berlinWeekKey(new Date(Date.parse(weekKey + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10));
  for (const k of Object.keys(store.weekly)) if (k !== weekKey && k !== prevWeek) delete store.weekly[k];
  const prof = store.players[profileId];
  if (!prof) return null;
  if (!Array.isArray(prof.weeklyUnlocks)) prof.weeklyUnlocks = [];
  if (Object.keys(entry.days).length >= 7) {
    const reward = weeklyRewardFor(weekKey);
    if (!prof.weeklyUnlocks.includes(reward.key)) {
      prof.weeklyUnlocks.push(reward.key);
      return { key: reward.key, back: reward.back, backLabel: reward.backLabel, title: reward.title };
    }
  }
  return null;
}
// Status für die Tages-Challenge-Ansicht: Belohnung der laufenden
// Woche, eigener Fortschritt und die Wochen-Rangliste (nur
// Menschen, nach Wochen-Punkten sortiert).
function weeklyStatus(store, profileId) {
  ensureStore(store);
  const weekKey = berlinWeekKey(berlinDateKey());
  const reward = weeklyRewardFor(weekKey);
  const week = (store.weekly && store.weekly[weekKey]) || {};
  const list = [];
  for (const [id, e] of Object.entries(week)) {
    const p = store.players[id];
    if (!p || p.ai) continue; // nur Menschen, keine Bewohner/Bots
    list.push({ id, name: p.name, avatar: p.avatar, avatarImg: p.avatarImg || '',
      title: p.title || '', color: p.color || '', level: progressForXp(p.xp || 0).level,
      league: leagueForPoints(p.ladder ? p.ladder.points : LADDER_START),
      points: e.points || 0, days: Object.keys(e.days || {}).length });
  }
  list.sort((a, b) => b.points - a.points || b.days - a.days || a.name.localeCompare(b.name, 'de'));
  const mine = profileId ? week[profileId] : null;
  const prof = profileId ? store.players[profileId] : null;
  return {
    weekKey,
    reward: { key: reward.key, back: reward.back, backLabel: reward.backLabel, title: reward.title },
    daysDone: mine ? Object.keys(mine.days || {}).length : 0,
    myDays: mine ? Object.keys(mine.days || {}).sort() : [],
    myPoints: mine ? (mine.points || 0) : 0,
    unlocked: !!(prof && Array.isArray(prof.weeklyUnlocks) && prof.weeklyUnlocks.includes(reward.key)),
    list,
  };
}
// --- Login-Challenge (Dennis, v129) ---
// An 3 aufeinanderfolgenden Tagen (Europe/Berlin) mit einem Profil
// einloggen (Spiel öffnen, Profil aktiv – der Server zählt über den
// Presence-Heartbeat/das Besuchs-Protokoll, höchstens einmal pro Tag)
// schaltet dauerhaft den Titel „Treuer Schatten" frei. Ein
// ausgelassener Tag setzt die laufende Serie auf 1 zurück (der
// Login-Tag selbst zählt). Gäste haben kein Profil und zählen nicht;
// KI-Bewohner zählen ebenfalls nicht. Der Stand liegt im Profil
// (prof.loginChallenge: { streak, lastDay, done }) und wird per
// ensureProfileProgress migrationssicher normalisiert.
const LOGIN_CHALLENGE_TARGET = 3;
const LOGIN_CHALLENGE_TITLE = 'Treuer Schatten';
const LOGIN_CHALLENGE_UNLOCK_ID = 'login:treuer-schatten';
function sanitizeLoginChallenge(v) {
  const o = v && typeof v === 'object' ? v : {};
  let streak = Math.max(0, Math.min(LOGIN_CHALLENGE_TARGET, Math.floor(Number(o.streak) || 0)));
  const lastDay = typeof o.lastDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.lastDay) ? o.lastDay : null;
  let done = o.done === true;
  if (streak >= LOGIN_CHALLENGE_TARGET && lastDay) done = true; // konsistenter Altstand
  if (done) streak = LOGIN_CHALLENGE_TARGET;
  return { streak, lastDay, done };
}
function loginDayDiff(laterKey, earlierKey) {
  const a = Date.parse(String(laterKey || '') + 'T00:00:00Z');
  const b = Date.parse(String(earlierKey || '') + 'T00:00:00Z');
  if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
  return Math.round((a - b) / 86400000);
}
function loginChallengeStatus(store, profileId) {
  ensureStore(store);
  const base = { target: LOGIN_CHALLENGE_TARGET, title: LOGIN_CHALLENGE_TITLE,
    daysDone: 0, streak: 0, lastDay: null, done: false };
  if (!profileId) return { ...base, guest: true };
  const prof = store.players[String(profileId).slice(0, 64)];
  if (!prof || prof.ai) return base;
  ensureProfileProgress(prof);
  const lc = prof.loginChallenge;
  return { target: LOGIN_CHALLENGE_TARGET, title: LOGIN_CHALLENGE_TITLE,
    daysDone: lc.done ? LOGIN_CHALLENGE_TARGET : Math.min(LOGIN_CHALLENGE_TARGET, lc.streak),
    streak: lc.streak, lastDay: lc.lastDay, done: lc.done };
}
// Einen Profil-Login an einem Berlin-Tag verbuchen. Idempotent am
// selben Tag; Folgetag = Serie +1; Lücke = Neustart bei 1. Gibt den
// Status plus `unlocked: true` genau in dem Aufruf zurück, in dem
// Tag 3 erreicht wird (danach nie wieder). Gäste (keine Profil-ID),
// unbekannte Profile und KI-Bewohner werden nicht gezählt.
function recordLoginChallenge(store, profileId, dayKey) {
  ensureStore(store);
  if (!profileId) return null;
  const prof = store.players[String(profileId).slice(0, 64)];
  if (!prof || prof.ai) return null;
  ensureProfileProgress(prof);
  const day = typeof dayKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dayKey) ? dayKey : berlinDateKey();
  const lc = prof.loginChallenge;
  let unlocked = false;
  if (!lc.done) {
    if (lc.lastDay === day) {
      // Selber Tag: kein Doppelzählen.
    } else if (lc.lastDay && loginDayDiff(day, lc.lastDay) <= 0) {
      // Tag liegt nicht nach dem letzten Login-Tag: nichts ändern.
    } else {
      lc.streak = lc.lastDay && loginDayDiff(day, lc.lastDay) === 1
        ? Math.min(LOGIN_CHALLENGE_TARGET, lc.streak + 1) : 1;
      lc.lastDay = day;
      if (lc.streak >= LOGIN_CHALLENGE_TARGET) { lc.streak = LOGIN_CHALLENGE_TARGET; lc.done = true; unlocked = true; }
    }
  }
  return { ...loginChallengeStatus(store, prof.id), unlocked };
}
// Freischaltungen, die dem Spieler noch nicht als Overlay gezeigt
// wurden (Dennis): neue Erfolge inkl. ihrer Belohnungen (Titel,
// Kartenrücken). Der Gesehen-Status liegt im Profil (unlockSeen),
// überlebt also Deploys und Gerätewechsel am selben Profil.
function newUnlocksFor(store, profileId) {
  ensureStore(store); const p = store.players[profileId];
  if (!p) return [];
  ensureProfileProgress(p);
  const unlocked = p.achievements || {}, seen = new Set(p.unlockSeen || []);
  const out = ACHIEVEMENTS.filter(a => unlocked[a.id] && !seen.has(a.id))
    .map(a => ({ id:a.id, icon:a.icon, name:a.name, reward:a.reward || '', title:a.title || null, cardBack:a.cardBack || null }));
  // Wochen-Challenge-Freischaltungen (v129) erscheinen ebenfalls
  // einmalig als „neu“ im Freischalt-Overlay.
  for (const key of p.weeklyUnlocks || []) {
    const rw = WEEKLY_REWARDS.find(r => r.key === key);
    if (rw && !seen.has('weekly:' + key))
      out.push({ id:'weekly:' + key, icon:'🌙', name:'Wochen-Challenge geschafft',
        reward:`Kartenrücken „${rw.backLabel}“ + Titel „${rw.title}“`, title:rw.title, cardBack:rw.back });
  }
  // Login-Challenge (v129): Titel-Freischaltung erscheint ebenfalls
  // einmalig als „neu“ im Freischalt-Overlay.
  if (p.loginChallenge && p.loginChallenge.done && !seen.has(LOGIN_CHALLENGE_UNLOCK_ID))
    out.push({ id: LOGIN_CHALLENGE_UNLOCK_ID, icon: '🌒', name: 'Login-Challenge geschafft',
      reward: `Titel „${LOGIN_CHALLENGE_TITLE}“`, title: LOGIN_CHALLENGE_TITLE, cardBack: null });
  return out;
}
function markUnlocksSeen(store, profileId, ids) {
  ensureStore(store); const p = store.players[profileId];
  if (!p) return [];
  ensureProfileProgress(p);
  const unlocked = p.achievements || {}, seen = new Set(p.unlockSeen || []);
  const weeklyKeys = new Set((p.weeklyUnlocks || []).map(k => 'weekly:' + k));
  if (p.loginChallenge && p.loginChallenge.done) weeklyKeys.add(LOGIN_CHALLENGE_UNLOCK_ID);
  for (const id of Array.isArray(ids) ? ids : [])
    if (unlocked[id] || weeklyKeys.has(String(id))) seen.add(String(id));
  p.unlockSeen = [...seen];
  return newUnlocksFor(store, profileId);
}
function achievementsFor(store, profileId) {
  ensureStore(store); const p = store.players[profileId] || {};
  const unlocked = p.achievements || {};
  // Wochen-Challenge (v129): Freigeschaltete Wochen-Titel und
  // -Kartenrücken zählen wie Erfolgs-Belohnungen (dauerhaft).
  const weeklyKeys = Array.isArray(p.weeklyUnlocks) ? p.weeklyUnlocks : [];
  const weeklyTitles = WEEKLY_REWARDS
    .map(r => ({ title: r.title, desc: `Wochen-Challenge: alle 7 Tages-Challenges einer Woche schaffen (${r.backLabel})`, unlocked: weeklyKeys.includes(r.key) }));
  const weeklyBacks = WEEKLY_REWARDS.filter(r => weeklyKeys.includes(r.key)).map(r => r.back);
  // Login-Challenge (v129): Titel „Treuer Schatten“ zählt wie ein
  // Erfolgs-/Wochen-Titel (dauerhaft, im Profil wählbar).
  const loginDone = !!(p.loginChallenge && p.loginChallenge.done);
  return { newUnlocks: newUnlocksFor(store, profileId),
    achievements: ACHIEVEMENTS.map(a=>({ ...a, unlocked:!!unlocked[a.id], unlockedAt:unlocked[a.id]||null })),
    unlockedTitles: [...ACHIEVEMENTS.filter(a=>a.title&&unlocked[a.id]).map(a=>a.title),
      ...WEEKLY_REWARDS.filter(r => weeklyKeys.includes(r.key)).map(r => r.title),
      ...(loginDone ? [LOGIN_CHALLENGE_TITLE] : [])],
    titles: [...ACHIEVEMENTS.filter(a=>a.title).map(a=>({ title:a.title, desc:a.desc, unlocked:!!unlocked[a.id] })),
      ...weeklyTitles,
      { title: LOGIN_CHALLENGE_TITLE, desc: 'Login-Challenge: an 3 aufeinanderfolgenden Tagen einloggen', unlocked: loginDone }],
    unlockedCardBacks: ['standard', ...ACHIEVEMENTS.filter(a=>a.cardBack&&unlocked[a.id]).map(a=>a.cardBack), ...weeklyBacks],
    achievementXp: ACHIEVEMENT_XP,
    progress: progressForXp(p.xp || 0),
    ladder: p.ladder ? { ...p.ladder } : emptyLadder(),
    league: leagueForPoints(p.ladder ? p.ladder.points : LADDER_START) };
}
function prunePresence(store, now = Date.now()) {
  ensureStore(store);
  for (const [id, at] of Object.entries(store.presence)) {
    const seen = Number(at);
    if (!Number.isFinite(seen) || seen > now + PRESENCE_TTL_MS || now - seen >= PRESENCE_TTL_MS)
      delete store.presence[id];
  }
  return store.presence;
}
function publicProfile(store, id, now = Date.now()) {
  const p = store.players[id]; if (!p) return null;
  const seen = Number((store.presence||{})[id] || 0);
  ensureProfileProgress(p);
  const progress = progressForXp(p.xp);
  return { id:p.id, name:p.name||'Spieler', avatar:p.avatar, avatarImg:p.avatarImg||'', title:p.title||'', color:p.color||'',
    accountLinked: !!p.email, ai: !!p.ai,
    xp:progress.xp, level:progress.level, ladderPoints:p.ladder.points,
    league:leagueForPoints(p.ladder.points),
    ladderGames:p.ladder.games, ladderWins:p.ladder.wins,
    online: (seen > 0 && seen <= now + PRESENCE_TTL_MS && now - seen < PRESENCE_TTL_MS)
      || aiIsOnline(store, id),
    achievements:Object.keys(p.achievements||{}).length };
}
function heartbeat(store, profile, now = Date.now(), opts = {}) {
  ensureStore(store); prunePresence(store, now);
  const p = upsertProfile(store, profile); if (!p) return null;
  if (opts.presence !== false) store.presence[p.id] = now;
  else if (!store.presence[p.id]) delete store.presence[p.id];
  const invites = store.invites.filter(i=>i.to===p.id && now-i.at < 3600e3);
  return { ok:true, invites, profile:publicProfile(store, p.id, now), progress:progressForXp(p.xp), ladder:{ ...p.ladder },
    snapshot:progressSnapshotOf(p),
    // Für Badge/Overlay beim Empfänger: ungelesene private Nachrichten
    // und offene Freundschaftsanfragen.
    unreadDm: unreadDm(store, p.id),
    friendRequestsIn: (store.friendRequests || []).filter(r => r.to === p.id).length };
}
// --- Besuchs-Protokoll (für Dennis' verborgene Statistik-Seite) ---
// Pro Eintrag nur: Profil-ID (leer = anonymer Besuch), Spielername,
// Zeitpunkt und die serverseitig aufgelöste Region (z. B. „Hessen ·
// Kassel“). Die rohe IP wird NIE gespeichert – sie dient nur kurz der
// GeoIP-Auflösung im Server. Die Liste ist auf die letzten VISITS_MAX
// Einträge begrenzt; Profil-Besuche trägt der Server höchstens einmal
// pro Tag und Profil ein (hasProfileVisitOn).
function cleanVisitText(v, max) { return String(v == null ? '' : v).trim().slice(0, max); }
function recordVisit(store, entry, now = Date.now()) {
  ensureStore(store);
  const at = entry && Number.isFinite(entry.at) ? entry.at : now;
  const e = {
    profileId: cleanVisitText(entry && entry.profileId, 64),
    name: cleanVisitText(entry && entry.name, 40),
    at,
    day: berlinDateKey(new Date(at)),
    region: cleanVisitText(entry && entry.region, 80) || 'unbekannt',
  };
  store.visits.push(e);
  if (store.visits.length > VISITS_MAX)
    store.visits.splice(0, store.visits.length - VISITS_MAX);
  return e;
}
function hasProfileVisitOn(store, profileId, dayKey) {
  if (!profileId || !store || !Array.isArray(store.visits)) return false;
  return store.visits.some(v => v && v.profileId === profileId && v.day === dayKey);
}
// --- Spiel-Statistiken (für Dennis' Auswertung im Chat) ---
// Sitzungen werden aus dem Presence-Heartbeat abgeleitet: pro Spieler
// (Profil-ID oder Gast-Gerät) ein Eintrag mit Start, letztem
// Lebenszeichen, Quelle (App-Hülle oder Browser), Geräteklasse
// (Handy/Desktop – nur Kategorie) und Region wie im Besuchs-Protokoll.
// Nach mehr als STATS_SESSION_GAP_MS ohne Lebenszeichen beginnt eine
// neue Sitzung. Partien trägt der Server je Tisch genau einmal ein
// (beendet oder abgebrochen, mit Dauer, Paket, Optionen, Ergebnis).
// Dazu laufen Tages-Zähler (statsDays) mit, die länger bleiben als
// die auf je STATS_*_MAX gedeckelten Roh-Listen. Es wird NIE eine
// IP-Adresse gespeichert. Simulierte Partien der KI-Bewohner
// untereinander erzeugen keine Tische und tauchen hier nicht auf.
// Vertiefung: Partie-Einträge tragen zusätzlich die Einzel-Stände
// der echten Spieler (Punkte/Platz/EP, Ansage-Trefferquote und der
// Punkteverlauf pro Runde; beim Abbruch der Stand in dem Moment
// plus Aussteiger-Vermerke), und der Client meldet Trichter-
// Ereignisse (Funnel: geöffnet → Profil → Lobby → Spiel …) an
// POST /api/event, die als Ereignisliste auf der Sitzung und als
// Tages-Zähler im Funnel des Tages landen.
function statsDayBucket(store, dayKey) {
  store.statsDays = store.statsDays && typeof store.statsDays === 'object' ? store.statsDays : {};
  if (!store.statsDays[dayKey])
    store.statsDays[dayKey] = { sessions: 0, players: [], games: 0, finished: 0,
      aborted: 0, rematchFollowed: 0, dailyGames: 0, dailyFinished: 0, funnel: {},
      appSessions: 0, browserSessions: 0, guestSessions: 0, profileSessions: 0 };
  const b = store.statsDays[dayKey];
  b.players = Array.isArray(b.players) ? b.players : [];
  if (typeof b.dailyFinished !== 'number') b.dailyFinished = 0;
  if (!b.funnel || typeof b.funnel !== 'object') b.funnel = {};
  const keys = Object.keys(store.statsDays).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - STATS_DAYS_MAX)))
    delete store.statsDays[k];
  return b;
}
let statsSeq = 0;
function statsTouchSession(store, info, now = Date.now()) {
  ensureStore(store);
  if (!info || !info.key) return null;
  const key = cleanVisitText(info.key, 96);
  if (!key) return null;
  const list = store.statsSessions;
  let open = null;
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i] && list[i].key === key) { open = list[i]; break; }
  }
  if (open && now - (open.lastSeen || 0) <= STATS_SESSION_GAP_MS) {
    open.lastSeen = Math.max(open.lastSeen || 0, now);
    if (info.name) open.name = cleanVisitText(info.name, 40);
    if (info.source) open.source = info.source === 'app' ? 'app' : 'browser';
    if (info.device) open.device = info.device === 'handy' ? 'handy' : 'desktop';
    if (!Array.isArray(open.events)) open.events = []; // Alt-Einträge vor dem Funnel
    return { session: open, created: false };
  }
  const e = {
    id: 'ss-' + (++statsSeq).toString(36) + '-' + Math.random().toString(36).slice(2, 9),
    key,
    profileId: cleanVisitText(info.profileId, 64),
    name: cleanVisitText(info.name, 40) || 'Spieler',
    guest: !!info.guest,
    source: info.source === 'app' ? 'app' : 'browser',
    device: info.device === 'handy' ? 'handy' : 'desktop',
    region: cleanVisitText(info.region, 80) || 'unbekannt',
    start: now, lastSeen: now, day: berlinDateKey(new Date(now)),
    connBars: 0, reconnects: 0, events: [],
  };
  list.push(e);
  if (list.length > STATS_SESSIONS_MAX) list.splice(0, list.length - STATS_SESSIONS_MAX);
  const bucket = statsDayBucket(store, e.day);
  bucket.sessions += 1;
  if (!bucket.players.includes(key)) bucket.players.push(key);
  if (e.source === 'app') bucket.appSessions += 1; else bucket.browserSessions += 1;
  if (e.guest) bucket.guestSessions += 1; else bucket.profileSessions += 1;
  return { session: e, created: true };
}
function statsPatchSession(store, id, patch) {
  ensureStore(store);
  const s = (store.statsSessions || []).find(x => x && x.id === id);
  if (!s || !patch) return false;
  if (patch.region !== undefined) s.region = cleanVisitText(patch.region, 80) || 'unbekannt';
  if (patch.name) s.name = cleanVisitText(patch.name, 40);
  return true;
}
function statsOpenSession(store, key, now = Date.now()) {
  const list = (store && store.statsSessions) || [];
  for (let i = list.length - 1; i >= 0; i--)
    if (list[i] && list[i].key === key)
      return now - (list[i].lastSeen || 0) <= STATS_SESSION_GAP_MS ? list[i] : null;
  return null;
}
// Verbindungs-Ereignisse des Clients (Verbindungsbalken gezeigt /
// „Wiederverbinden“-Knopf gedrückt) auf die laufende Sitzung zählen.
function statsNoteConnEvent(store, key, kind, now = Date.now()) {
  ensureStore(store);
  const s = statsOpenSession(store, key, now);
  if (!s) return false;
  if (kind === 'reconnect') s.reconnects = (s.reconnects || 0) + 1;
  else if (kind === 'connbar') s.connBars = (s.connBars || 0) + 1;
  else return false;
  return true;
}
// Trichter-Ereignis des Clients (z. B. „profile-created“,
// „game-started“) auf die laufende Sitzung schreiben: als Eintrag in
// ihrer Ereignisliste (gedeckelt auf STATS_EVENTS_MAX) und als
// Zähler im Funnel des Tages-Zählers (der bleibt länger erhalten als
// die Roh-Sitzungen). Dieselbe Art zweimal in kurzer Folge (Render-/
// Polling-Schleifen des Clients) zählt nur einmal.
function statsNoteEvent(store, key, kind, now = Date.now()) {
  ensureStore(store);
  if (!FUNNEL_KINDS.includes(kind)) return false;
  const s = statsOpenSession(store, key, now);
  if (!s) return false;
  if (!Array.isArray(s.events)) s.events = [];
  const last = s.events[s.events.length - 1];
  if (last && last.k === kind && now - (last.at || 0) < 10000) return false;
  s.events.push({ k: kind, at: now });
  if (s.events.length > STATS_EVENTS_MAX)
    s.events.splice(0, s.events.length - STATS_EVENTS_MAX);
  const bucket = statsDayBucket(store, berlinDateKey(new Date(now)));
  bucket.funnel[kind] = (bucket.funnel[kind] || 0) + 1;
  return true;
}
// Einzel-Ergebnis eines echten Spielers in einem Partie-Eintrag:
// End- bzw. Abbruch-Punktestand, Platzierung, EP (nur bei regulärem
// Ende, sonst null), Ansage-Treffer (exakt getroffene Ansagen von
// gespielten Runden, daraus hitPct in %) und der kumulative
// Punkteverlauf pro Runde – kompakt und zahlenmäßig sauber gekappt.
function cleanStatsScore(x) {
  if (!x || typeof x !== 'object') return null;
  const num = (v, lo, hi) => { const n = Number(v);
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : null; };
  const bidRounds = num(x.bidRounds, 0, 30) || 0;
  const bidExact = Math.min(bidRounds, num(x.bidExact, 0, 30) || 0);
  return {
    name: cleanVisitText(x.name, 40) || 'Spieler',
    seat: num(x.seat, 0, 5),
    guest: !!x.guest,
    points: num(x.points, -100000, 100000) || 0,
    place: num(x.place, 1, 6),
    xp: x.xp === null || x.xp === undefined ? null : num(x.xp, 0, 100000),
    hitPct: bidRounds > 0 ? Math.round(100 * bidExact / bidRounds) : null,
    bidExact, bidRounds,
    progression: Array.isArray(x.progression)
      ? x.progression.slice(0, 24).map(v => num(v, -100000, 100000) || 0) : [],
    left: !!x.left,
  };
}
function statsRecordGameEntry(store, entry, now = Date.now()) {
  ensureStore(store);
  if (!entry) return null;
  const endedAt = Number.isFinite(entry.endedAt) ? entry.endedAt : now;
  const e = {
    tableId: cleanVisitText(entry.tableId, 64),
    startedAt: Number.isFinite(entry.startedAt) ? entry.startedAt : endedAt,
    endedAt,
    day: berlinDateKey(new Date(endedAt)),
    durationMs: Math.max(0, Math.min(Number(entry.durationMs) || 0, 24 * 3600e3)),
    pack: cleanVisitText(entry.pack, 24), packLabel: cleanVisitText(entry.packLabel, 40),
    bidMode: cleanVisitText(entry.bidMode, 24), bidModeLabel: cleanVisitText(entry.bidModeLabel, 48),
    plusMinus: entry.plusMinus !== false,
    twists: Array.isArray(entry.twists) ? entry.twists.map(x => cleanVisitText(x, 40)).slice(0, 6) : [],
    playerCount: Math.max(0, Math.floor(Number(entry.playerCount) || 0)),
    humans: Array.isArray(entry.humans) ? entry.humans.map(x => cleanVisitText(x, 40)).slice(0, 6) : [],
    difficulty: cleanVisitText(entry.difficulty, 24), difficultyLabel: cleanVisitText(entry.difficultyLabel, 40),
    daily: !!entry.daily, dailyVariant: entry.dailyVariant ? cleanVisitText(entry.dailyVariant, 32) : null,
    aiResident: entry.aiResident === 'host' || entry.aiResident === 'joined' ? entry.aiResident : null,
    outcome: entry.outcome === 'aborted' ? 'aborted' : 'finished',
    abortReason: entry.abortReason ? cleanVisitText(entry.abortReason, 32) : null,
    roundsPlayed: Math.max(0, Math.floor(Number(entry.roundsPlayed) || 0)),
    totalRounds: Math.max(0, Math.floor(Number(entry.totalRounds) || 0)),
    rematch: !!entry.rematch, rematchFollowed: false,
    // Vertiefte Ergebnis-Daten: Einzel-Stände je echtem Spieler
    // (beim Abbruch der Stand in dem Moment), Aussteiger-Vermerke
    // (wer ging zuerst/zuletzt, in welcher Runde/Phase der letzte
    // Mensch ging) und die Punkte-Spannweite über alle Plätze.
    scores: Array.isArray(entry.scores)
      ? entry.scores.map(cleanStatsScore).filter(Boolean).slice(0, 6) : [],
    leaves: Array.isArray(entry.leaves) ? entry.leaves.slice(0, 6).map(l => ({
      name: cleanVisitText(l && l.name, 40),
      round: Math.max(0, Math.floor(Number(l && l.round) || 0)),
      phase: cleanVisitText(l && l.phase, 24),
      how: cleanVisitText(l && l.how, 16),
    })) : [],
    leftFirst: entry.leftFirst ? cleanVisitText(entry.leftFirst, 40) : null,
    leftLast: entry.leftLast ? cleanVisitText(entry.leftLast, 40) : null,
    lastLeaveRound: Number.isFinite(entry.lastLeaveRound)
      ? Math.max(0, Math.floor(entry.lastLeaveRound)) : null,
    lastLeavePhase: entry.lastLeavePhase ? cleanVisitText(entry.lastLeavePhase, 24) : null,
    scoreSpread: Number.isFinite(entry.scoreSpread) ? Math.round(entry.scoreSpread) : null,
    winMargin: Number.isFinite(entry.winMargin) ? Math.round(entry.winMargin) : null,
  };
  store.statsGames.push(e);
  if (store.statsGames.length > STATS_GAMES_MAX)
    store.statsGames.splice(0, store.statsGames.length - STATS_GAMES_MAX);
  const bucket = statsDayBucket(store, e.day);
  bucket.games += 1;
  if (e.outcome === 'aborted') bucket.aborted += 1; else bucket.finished += 1;
  if (e.daily) {
    bucket.dailyGames += 1;
    if (e.outcome !== 'aborted') bucket.dailyFinished += 1;
  }
  return e;
}
// Auf ein beendetes Spiel folgte eine Revanche (neuer Tisch aus dem
// alten entstanden): am ursprünglichen Eintrag vermerken, damit die
// Revanche-Quote ausweisbar ist.
function statsMarkRematch(store, tableId, now = Date.now()) {
  ensureStore(store);
  const e = (store.statsGames || []).find(x => x && x.tableId === tableId);
  if (!e || e.rematchFollowed) return false;
  e.rematchFollowed = true;
  statsDayBucket(store, e.day || berlinDateKey(new Date(now))).rematchFollowed += 1;
  return true;
}
// Fertig aggregierte Kennzahlen über die (gedeckelten) Roh-Einträge –
// der /api/stats-Endpunkt liefert sie zusammen mit den letzten
// Roh-Einträgen und den länger lebenden Tages-Zählern aus.
function statsAggregates(store, now = Date.now()) {
  ensureStore(store);
  const sessions = Array.isArray(store.statsSessions) ? store.statsSessions : [];
  const games = Array.isArray(store.statsGames) ? store.statsGames : [];
  const avg = (sum, n) => n > 0 ? Math.round(sum / n) : 0;
  const ratio = (a, b) => b > 0 ? +(a / b).toFixed(3) : 0;
  const countBy = (list, fn) => { const out = {}; for (const x of list) { const k = fn(x); if (k) out[k] = (out[k] || 0) + 1; } return out; };
  const dur = s => Math.max(0, (s.lastSeen || 0) - (s.start || 0));
  const sPerDay = {};
  const daysByPlayer = new Map();
  for (const s of sessions) {
    const d = (sPerDay[s.day] ||= { sessions: 0, players: new Set(), durationMs: 0 });
    d.sessions += 1; d.players.add(s.key); d.durationMs += dur(s);
    if (!daysByPlayer.has(s.key)) daysByPlayer.set(s.key, new Set());
    daysByPlayer.get(s.key).add(s.day);
  }
  const sPerDayOut = {};
  for (const [day, d] of Object.entries(sPerDay))
    sPerDayOut[day] = { sessions: d.sessions, players: d.players.size, avgDurationMs: avg(d.durationMs, d.sessions) };
  const returning = [...daysByPlayer.entries()].filter(([, days]) => days.size > 1);
  const finished = games.filter(g => g.outcome !== 'aborted');
  const aborted = games.filter(g => g.outcome === 'aborted');
  const gPerDay = {};
  for (const g of games) {
    const d = (gPerDay[g.day] ||= { games: 0, finished: 0, aborted: 0, daily: 0 });
    d.games += 1; if (g.outcome === 'aborted') d.aborted += 1; else d.finished += 1;
    if (g.daily) d.daily += 1;
  }
  // Spieler über die Tages-Zähler gerechnet (die bleiben bis zu
  // STATS_DAYS_MAX Tage erhalten, die Roh-Sitzungen nur 500 Stück):
  // Wer an mehreren Tagen da war, ist ein Wiederkehrer – auch dann
  // noch sichtbar, wenn seine Sitzungen längst aus der Roh-Liste
  // gefallen sind. Nur ohne Tages-Zähler (Alt-Bestand) zählt die
  // Sitzungs-Rechnung von oben.
  const dayBuckets = store.statsDays && typeof store.statsDays === 'object' ? store.statsDays : {};
  const bucketDaysByPlayer = new Map();
  for (const [day, b] of Object.entries(dayBuckets))
    for (const key of (b && Array.isArray(b.players) ? b.players : [])) {
      if (!bucketDaysByPlayer.has(key)) bucketDaysByPlayer.set(key, new Set());
      bucketDaysByPlayer.get(key).add(day);
    }
  const nameOfKey = key => {
    const s = [...sessions].reverse().find(x => x.key === key);
    return s ? s.name : key;
  };
  const uniquePlayers = bucketDaysByPlayer.size ? bucketDaysByPlayer.size : daysByPlayer.size;
  const returningKeys = bucketDaysByPlayer.size
    ? [...bucketDaysByPlayer.entries()].filter(([, d]) => d.size > 1).map(([k]) => k)
    : returning.map(([k]) => k);
  // Trichter (Funnel): Ereignis-Zähler je Art aus den Tages-Zählern,
  // dazu die sitzungsbezogene Umwandlung (Besucher → Profil erstellt
  // → erstes Spiel gestartet → erstes Spiel beendet) und die Zeit
  // bis zum ersten Spielstart je Sitzung.
  const evCount = (s, kind) => (Array.isArray(s.events) ? s.events : [])
    .filter(e => e && e.k === kind).length;
  const hasEv = (s, kind) => evCount(s, kind) > 0;
  const gamesStartedTotal = sessions.reduce((a, s) => a + evCount(s, 'game-started'), 0);
  const sessionsWithGame = sessions.filter(s => hasEv(s, 'game-started')).length;
  const funnelEvents = {};
  for (const kind of FUNNEL_KINDS) funnelEvents[kind] = 0;
  let dailyFinishedTotal = 0;
  const funnelPerDay = {};
  for (const [day, b] of Object.entries(dayBuckets)) {
    if (!b) continue;
    dailyFinishedTotal += b.dailyFinished || 0;
    const f = b.funnel || {};
    for (const kind of FUNNEL_KINDS) funnelEvents[kind] += f[kind] || 0;
    funnelPerDay[day] = {
      sessions: b.sessions || 0,
      profileCreated: f['profile-created'] || 0,
      lobbyCreated: f['lobby-created'] || 0,
      lobbyJoined: f['lobby-joined'] || 0,
      gameStarted: f['game-started'] || 0,
      gamesFinished: b.finished || 0,
      dailyStarted: f['daily-started'] || 0,
      dailyFinished: b.dailyFinished || 0,
      tutorialStarted: f['tutorial-started'] || 0,
      tutorialFinished: f['tutorial-finished'] || 0,
      profileRate: ratio(f['profile-created'] || 0, b.sessions || 0),
      dailyFinishRate: ratio(b.dailyFinished || 0, f['daily-started'] || 0),
      tutorialFinishRate: ratio(f['tutorial-finished'] || 0, f['tutorial-started'] || 0),
    };
  }
  const firstGameTimes = [];
  for (const s of sessions) {
    const ev = (Array.isArray(s.events) ? s.events : []).find(e => e && e.k === 'game-started');
    if (ev && Number.isFinite(ev.at) && Number.isFinite(s.start))
      firstGameTimes.push(Math.max(0, ev.at - s.start));
  }
  const cohort = {
    visitors: sessions.length,
    withProfile: sessions.filter(s => hasEv(s, 'profile-created')).length,
    withGameStart: sessionsWithGame,
    withGameFinish: sessions.filter(s => hasEv(s, 'game-finished')).length,
  };
  cohort.profileRate = ratio(cohort.withProfile, cohort.visitors);
  cohort.gameStartRate = ratio(cohort.withGameStart, cohort.visitors);
  cohort.finishRate = ratio(cohort.withGameFinish, cohort.visitors);
  cohort.avgTimeToFirstGameMs = avg(firstGameTimes.reduce((a, x) => a + x, 0), firstGameTimes.length);
  cohort.timedSessions = firstGameTimes.length;
  // Ergebnis-Kennzahlen aus den Einzel-Ständen der Partien:
  // Punkte-Spannweite und Sieg-Vorsprung am Spielende (knapp oder
  // Kantersieg?) sowie die Ansage-Trefferquote über alle echten
  // Spieler (nach gespielten Runden gewichtet).
  const withSpread = finished.filter(g => typeof g.scoreSpread === 'number');
  const withMargin = finished.filter(g => typeof g.winMargin === 'number');
  let bidExactSum = 0, bidRoundsSum = 0;
  for (const g of games)
    for (const sc of (Array.isArray(g.scores) ? g.scores : [])) {
      bidExactSum += sc.bidExact || 0; bidRoundsSum += sc.bidRounds || 0;
    }
  return {
    generatedAt: now,
    sessions: {
      total: sessions.length,
      avgDurationMs: avg(sessions.reduce((a, s) => a + dur(s), 0), sessions.length),
      app: sessions.filter(s => s.source === 'app').length,
      browser: sessions.filter(s => s.source !== 'app').length,
      guest: sessions.filter(s => s.guest).length,
      profile: sessions.filter(s => !s.guest).length,
      handy: sessions.filter(s => s.device === 'handy').length,
      desktop: sessions.filter(s => s.device !== 'handy').length,
      connBars: sessions.reduce((a, s) => a + (s.connBars || 0), 0),
      reconnects: sessions.reduce((a, s) => a + (s.reconnects || 0), 0),
      gamesStarted: gamesStartedTotal,
      withGame: sessionsWithGame,
      avgGamesPerSession: ratio(gamesStartedTotal, sessions.length),
      avgGamesPerActiveSession: ratio(gamesStartedTotal, sessionsWithGame),
      perDay: sPerDayOut,
    },
    games: {
      total: games.length,
      finished: finished.length,
      aborted: aborted.length,
      abortRate: ratio(aborted.length, games.length),
      rematchRate: ratio(finished.filter(g => g.rematchFollowed).length, finished.length),
      rematches: games.filter(g => g.rematch).length,
      avgDurationMs: avg(games.reduce((a, g) => a + (g.durationMs || 0), 0), games.length),
      avgScoreSpread: avg(withSpread.reduce((a, g) => a + g.scoreSpread, 0), withSpread.length),
      avgWinMargin: avg(withMargin.reduce((a, g) => a + g.winMargin, 0), withMargin.length),
      avgBidHitPct: bidRoundsSum > 0 ? +(100 * bidExactSum / bidRoundsSum).toFixed(1) : null,
      daily: games.filter(g => g.daily).length,
      withAiResident: games.filter(g => g.aiResident).length,
      byPack: countBy(games, g => g.packLabel || g.pack),
      byDifficulty: countBy(games, g => g.difficultyLabel || g.difficulty),
      byBidMode: countBy(games, g => g.bidModeLabel || g.bidMode),
      perDay: gPerDay,
    },
    players: {
      unique: uniquePlayers,
      returning: returningKeys.length,
      returningNames: returningKeys.map(nameOfKey).slice(0, 50),
      multiDayShare: ratio(returningKeys.length, uniquePlayers),
    },
    funnel: {
      events: funnelEvents,
      dailyFinished: dailyFinishedTotal,
      dailyFinishRate: ratio(dailyFinishedTotal, funnelEvents['daily-started']),
      tutorialFinishRate: ratio(funnelEvents['tutorial-finished'], funnelEvents['tutorial-started']),
      cohort,
      perDay: funnelPerDay,
    },
  };
}
// --- Freundschaften nur mit Annahme ---
// „Freund“ ist man erst, wenn eine Anfrage angenommen wurde. Anfragen
// liegen in store.friendRequests ({from,to,at}); bestätigte Freunde
// stehen gegenseitig in store.friends. Niemand kann sich eine
// Freundschaft mehr einseitig erzwingen.
function friendState(store, profileId, otherId) {
  if (!profileId || !otherId || profileId === otherId) return 'none';
  if (((store.friends || {})[profileId] || []).includes(otherId)) return 'friends';
  const reqs = store.friendRequests || [];
  if (reqs.some(r => r.from === profileId && r.to === otherId)) return 'outgoing';
  if (reqs.some(r => r.from === otherId && r.to === profileId)) return 'incoming';
  return 'none';
}
function linkFriends(store, a, b) {
  for (const [x, y] of [[a, b], [b, a]]) {
    const set = new Set(store.friends[x] || []);
    set.add(y); store.friends[x] = [...set];
  }
  store.friendRequests = (store.friendRequests || [])
    .filter(r => !(r.from === a && r.to === b) && !(r.from === b && r.to === a));
}
function requestFriend(store, profileId, friendId) {
  ensureStore(store);
  // KI-Bewohner sind keine Freunde: keine Anfragen an sie oder von ihnen.
  if ((store.players[profileId] || {}).ai || (store.players[friendId] || {}).ai)
    return { ok:false, status:'invalid' };
  if (!profileId || !friendId || profileId === friendId || !store.players[friendId] || !store.players[profileId])
    return { ok:false, status:'invalid' };
  const state = friendState(store, profileId, friendId);
  if (state === 'friends') return { ok:true, status:'friends' };
  if (state === 'outgoing') return { ok:true, status:'outgoing' };
  if (state === 'incoming') { // Gegen-Anfrage = Annahme
    linkFriends(store, profileId, friendId);
    return { ok:true, status:'accepted' };
  }
  store.friendRequests.push({ from: profileId, to: friendId, at: Date.now() });
  return { ok:true, status:'outgoing' };
}
function respondFriendRequest(store, profileId, fromId, accept) {
  ensureStore(store);
  const idx = (store.friendRequests || []).findIndex(r => r.from === fromId && r.to === profileId);
  if (idx < 0) return false;
  store.friendRequests.splice(idx, 1);
  if (accept) linkFriends(store, profileId, fromId);
  return true;
}
function removeFriendship(store, profileId, friendId) {
  ensureStore(store);
  if (!profileId || !friendId) return false;
  for (const [x, y] of [[profileId, friendId], [friendId, profileId]]) {
    store.friends[x] = (store.friends[x] || []).filter(id => id !== y);
  }
  store.friendRequests = (store.friendRequests || [])
    .filter(r => !(r.from === profileId && r.to === friendId) && !(r.from === friendId && r.to === profileId));
  return true;
}
function friendsData(store, profileId, query, now = Date.now()) {
  ensureStore(store); prunePresence(store, now);
  const mine = new Set(store.friends[profileId] || []);
  const all = Object.keys(store.players).filter(id=>id!==profileId).map(id=>({
    ...publicProfile(store,id,now), friend:mine.has(id),
    friendState: friendState(store, profileId, id) }));
  const q = String(query||'').trim().toLowerCase();
  const requestsIn = (store.friendRequests || []).filter(r => r.to === profileId)
    .map(r => ({ ...publicProfile(store, r.from, now), friend:false, friendState:'incoming', requestAt:r.at }))
    .filter(p => p.id);
  const requestsOut = (store.friendRequests || []).filter(r => r.from === profileId)
    .map(r => r.to);
  return { friends: all.filter(p=>p.friend), candidates: (q ? all.filter(p=>p.name.toLowerCase().includes(q)) : all).slice(0,30),
    requestsIn, requestsOut };
}
function setFriend(store, profileId, friendId, add) {
  // Alter Einstieg (Kompatibilität): „add“ schickt jetzt eine Anfrage,
  // „remove“ beendet Freundschaft/Anfrage beidseitig.
  if (add) return requestFriend(store, profileId, friendId).ok;
  return removeFriendship(store, profileId, friendId);
}
function addInvite(store, fromId, toId, tableId) {
  ensureStore(store);
  if (!store.players[toId] || !tableId) return null;
  const from = store.players[fromId] || {};
  if (from.id) ensureProfileProgress(from);
  const inv = { id:Date.now().toString(36)+Math.random().toString(36).slice(2,7), from:fromId,
    fromName:from.name||'Spieler', fromTitle:from.title||'',
    fromLevel:from.id ? progressForXp(from.xp).level : null,
    to:toId, tableId:String(tableId), at:Date.now() };
  store.invites = store.invites.filter(i=>!(i.to===toId&&i.tableId===inv.tableId)&&Date.now()-i.at<3600e3);
  store.invites.push(inv); return inv;
}
// Hauptmenü-Lobby: alle angelegten Profile, Online-Zähler und globaler
// Chat. Schreiben dürfen nur Profil-Spieler; Gäste können mitlesen.
// Nachrichten bleiben begrenzt gespeichert (letzte 200), Anzeige letzte 80.
function publicChatMessage(store, message, profileId) {
  const current = publicProfile(store, message.profileId) || {};
  return {
    id: message.id,
    profileId: message.profileId,
    name: current.name || message.name || 'Spieler',
    avatar: current.avatar || message.avatar || null,
    // Selfie-Avatare stehen einmal in der Profil-Liste; im Chat nicht
    // bei jeder Nachricht wiederholen (Polling bleibt schlank).
    avatarImg: '',
    title: current.title || message.title || '',
    level: current.level || message.level || 1,
    xp: current.xp || message.xp || 0,
    color: current.color || message.color || '',
    text: message.text,
    at: message.at,
    own: !!profileId && message.profileId === profileId,
  };
}
function lobbyData(store, profileId = '', now = Date.now()) {
  ensureStore(store); prunePresence(store, now);
  const mine = new Set(store.friends[profileId] || []);
  const profiles = Object.keys(store.players)
    .map(id => ({
      ...publicProfile(store, id, now),
      friend: mine.has(id),
      friendState: friendState(store, profileId, id),
      own: !!profileId && id === profileId,
    }))
    .sort((a, b) => Number(b.online) - Number(a.online)
      || Number(b.own) - Number(a.own)
      || a.name.localeCompare(b.name, 'de'));
  return {
    onlinePlayers: profiles.filter(p => p.online).length,
    profileCount: profiles.length,
    profiles,
    chat: store.chat.slice(-80).map(m => publicChatMessage(store, m, profileId)),
    chatMaxLength: CHAT_MAX_LENGTH,
    canChat: !!(profileId && store.players[profileId]),
  };
}
function addChatMessage(store, profile, text, now = Date.now()) {
  ensureStore(store); prunePresence(store, now);
  if (!profile || !profile.id) throw new Error('Nur mit Profil kannst du im Lobby-Chat schreiben.');
  const prof = upsertProfile(store, profile);
  if (!prof) throw new Error('Nur mit Profil kannst du im Lobby-Chat schreiben.');
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new Error('Bitte erst eine Nachricht schreiben.');
  if (clean.length > CHAT_MAX_LENGTH)
    throw new Error(`Nachricht zu lang – höchstens ${CHAT_MAX_LENGTH} Zeichen.`);
  const lastOwn = [...store.chat].reverse().find(m => m.profileId === prof.id);
  if (lastOwn && now - lastOwn.at < CHAT_MIN_INTERVAL_MS)
    throw new Error('Kurz warten – nicht so schnell hintereinander schreiben.');
  if (lastOwn && lastOwn.text === clean && now - lastOwn.at < 15000)
    throw new Error('Diese Nachricht hast du gerade schon geschickt.');
  const message = {
    id: ++store.chatSeq,
    profileId: prof.id,
    name: prof.name || 'Spieler',
    avatar: prof.avatar || null,
    title: prof.title || '',
    level: progressForXp(prof.xp).level,
    xp: prof.xp,
    color: prof.color || '',
    text: clean,
    at: now,
  };
  store.chat.push(message);
  if (store.chat.length > CHAT_MAX_MESSAGES)
    store.chat = store.chat.slice(-CHAT_MAX_MESSAGES);
  store.presence[prof.id] = now;
  return publicChatMessage(store, message, prof.id);
}
// --- Private Nachrichten (nur zwischen Freunden) ---
// Direktnachrichten laufen pro Freundespaar in einem eigenen Verlauf,
// sichtbar nur für die beiden. Schreiben darf, wer die andere Person
// als Freund hinzugefügt hat. Spam-Schutz wie im Lobby-Chat (Pause
// zwischen Nachrichten, keine Wiederholung), Verlauf auf die letzten
// 100 Nachrichten je Gespräch begrenzt.
const DM_MAX_MESSAGES = 100;
function dmKey(a, b) { return [String(a), String(b)].sort().join('|'); }
function areFriends(store, a, b) {
  return ((store.friends || {})[a] || []).includes(b)
    || ((store.friends || {})[b] || []).includes(a);
}
function publicDmMessage(store, message, profileId) {
  const current = publicProfile(store, message.profileId) || {};
  return { id: message.id, profileId: message.profileId,
    name: current.name || message.name || 'Spieler',
    title: current.title || message.title || '',
    level: current.level || message.level || 1,
    color: current.color || message.color || '',
    text: message.text, at: message.at,
    own: !!profileId && message.profileId === profileId };
}
function dmThread(store, profileId, friendId) {
  ensureStore(store);
  if (!profileId || !friendId || profileId === friendId || !store.players[friendId])
    return { messages: [], canWrite: false };
  const thread = store.dms[dmKey(profileId, friendId)] || [];
  const canWrite = !((store.players[friendId] || {}).ai)
    && ((store.friends || {})[profileId] || []).includes(friendId);
  if (!canWrite && !thread.length) return { messages: [], canWrite: false };
  // Lesen markiert den Verlauf für diesen Spieler als gelesen
  // (Benachrichtigungs-Zähler für ungelesene DMs geht zurück).
  const last = thread[thread.length - 1];
  if (last) {
    store.dmRead[profileId] = store.dmRead[profileId] || {};
    store.dmRead[profileId][friendId] = Math.max(store.dmRead[profileId][friendId] || 0, last.id);
  }
  return { messages: thread.slice(-80).map(m => publicDmMessage(store, m, profileId)), canWrite };
}
// Ungelesene private Nachrichten eines Spielers: Gesamtzahl, pro Freund
// und die neueste Nachricht (für Badge + Hinweis-Overlay beim Empfänger).
function unreadDm(store, profileId) {
  ensureStore(store);
  const out = { total: 0, byFriend: {}, latest: null };
  if (!profileId || !store.players[profileId]) return out;
  const read = (store.dmRead || {})[profileId] || {};
  for (const [key, thread] of Object.entries(store.dms || {})) {
    const ids = key.split('|');
    if (!ids.includes(profileId)) continue;
    const other = ids.find(id => id !== profileId);
    const lastRead = read[other] || 0;
    const unread = (thread || []).filter(m => m.profileId === other && m.id > lastRead);
    if (!unread.length) continue;
    out.byFriend[other] = unread.length;
    out.total += unread.length;
    const newest = unread[unread.length - 1];
    if (!out.latest || newest.id > out.latest.id) {
      const prof = store.players[other] || {};
      out.latest = { id: newest.id, fromId: other, fromName: prof.name || newest.name || 'Spieler',
        text: newest.text, at: newest.at };
    }
  }
  return out;
}
function sendDm(store, profile, friendId, text, now = Date.now()) {
  ensureStore(store); prunePresence(store, now);
  if (!profile || !profile.id) throw new Error('Nur mit Profil kannst du privat schreiben.');
  const prof = upsertProfile(store, profile);
  if (!prof || !friendId || !store.players[friendId])
    throw new Error('Freund nicht gefunden.');
  if ((store.players[friendId] || {}).ai)
    throw new Error('Mit dieser Person kannst du keine Nachrichten austauschen.');
  if (!((store.friends || {})[prof.id] || []).includes(friendId))
    throw new Error('Nur Freunden kannst du privat schreiben. Füge die Person zuerst als Freund hinzu.');
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new Error('Bitte erst eine Nachricht schreiben.');
  if (clean.length > CHAT_MAX_LENGTH)
    throw new Error(`Nachricht zu lang – höchstens ${CHAT_MAX_LENGTH} Zeichen.`);
  const key = dmKey(prof.id, friendId);
  const thread = store.dms[key] || (store.dms[key] = []);
  const lastOwn = [...thread].reverse().find(m => m.profileId === prof.id);
  if (lastOwn && now - lastOwn.at < CHAT_MIN_INTERVAL_MS)
    throw new Error('Kurz warten – nicht so schnell hintereinander schreiben.');
  if (lastOwn && lastOwn.text === clean && now - lastOwn.at < 15000)
    throw new Error('Diese Nachricht hast du gerade schon geschickt.');
  const message = { id: ++store.chatSeq, profileId: prof.id,
    name: prof.name || 'Spieler', title: prof.title || '',
    level: progressForXp(prof.xp).level, color: prof.color || '',
    text: clean, at: now };
  thread.push(message);
  if (thread.length > DM_MAX_MESSAGES) store.dms[key] = thread.slice(-DM_MAX_MESSAGES);
  store.presence[prof.id] = now;
  return publicDmMessage(store, message, prof.id);
}
// Wertet ein beendetes Spiel genau einmal. Rückgabe: Award-Info oder null.
// EP gibt es für Teilnahme, Platzierung, genaue Ansagen und Online/Tages-
// Bonus; Erfolge geben zusätzlich ACHIEVEMENT_XP. Ladder nur gegen andere
// Menschen, Gäste/Bots bekommen keine EP/Ladder.
function recordGame(store, t, refDate) {
  ensureStore(store);
  if (!store || !t || t.tutorial || t.phase !== 'gameEnd') return null;
  // Wie bei evaluateAchievements: nur bereits vorhandene Profile
  // werten – ein Spielende legt kein Profil (wieder) an.
  const humans = (t.players || []).filter(p => p.claimed && !p.isBot && p.profileId && store.players[p.profileId]);
  if (!humans.length) return null;
  const placeMap = placements(t);
  const awardProgress = p => {
    const prof = upsertProfile(store, { id:p.profileId, name:p.name, avatar:p.avatar,
      avatarImg:p.avatarImg, title:p.title, color:p.color, cardBack:p.cardBack });
    const xpParts = gameXp(t, p, placeMap[p.seat]);
    const xp = awardXp(prof, xpParts.total);
    const ladder = recordLadder(prof, t, placeMap[p.seat]);
    return { prof, place:placeMap[p.seat].place, tieCount:placeMap[p.seat].tieCount,
      xpGain:xp.xpGain, xpParts, xpBefore:xp.xpBefore, xpAfter:xp.xpAfter,
      levelBefore:xp.levelBefore, levelAfter:xp.levelAfter, levelUp:xp.levelUp, ladder };
  };
  if (t.daily) {
    const dailyAward = recordDaily(store, t, refDate);
    if (dailyAward) {
      for (const award of dailyAward.awards) {
        const p = humans.find(x => x.seat === award.seat);
        if (p) Object.assign(award, awardProgress(p), { won:placeMap[p.seat].place === 1 });
        delete award.prof;
      }
      const achievements = evaluateAchievements(store, t);
      return { category:'daily', categoryLabel:'Tägliche Herausforderung', points:0,
        awards:dailyAward.awards, dailyAward, achievements };
    }
    // Challenge verfallen: Das Spiel wurde noch zur Challenge von
    // gestern gestartet, endet aber erst heute. Kein Nachholen – es
    // zählt nicht mehr als Tages-Ergebnis, wird aber wie ein normales
    // Bot-Spiel gewertet (EP/Erfolge), statt ganz unter den Tisch zu
    // fallen. Ist das Datum dagegen heute, war das Spiel nur schon
    // gewertet (Doppel-Schutz in recordDaily) → nichts tun.
    const today = refDate || berlinDateKey();
    if (t.dailyDate === today) return null;
    t = Object.assign({}, t, { daily:false, dailyExpired:true });
  }
  if (store.countedGames[t.id]) return null;
  const category = categoryOf(t);
  const scores = t.players.map(p => p.score || 0).sort((a, b) => b - a);
  const top = scores[0], second = scores.length > 1 ? scores[1] : top;
  const points = winPoints(t, top, second);
  const awards = [];
  for (const p of humans) {
    const progress = awardProgress(p);
    const prof = progress.prof; delete progress.prof;
    if (!prof.categories[category]) prof.categories[category] = emptyStats();
    const st = prof.categories[category];
    st.games += 1;
    const won = (p.score || 0) === top;
    if (won) { st.wins += 1; st.points += points; st.streak = (st.streak || 0) + 1;
      st.bestStreak = Math.max(st.bestStreak || 0, st.streak); st.lossStreak = 0; }
    else { st.streak = 0; st.lossStreak = (st.lossStreak || 0) + 1;
      st.bestLossStreak = Math.max(st.bestLossStreak || 0, st.lossStreak); }
    awards.push({ seat:p.seat, profileId:p.profileId, won,
      points:won ? points : 0, ...progress });
  }
  store.countedGames[t.id] = Date.now();
  // Alte Spiel-IDs ausmisten, damit die Datei nicht endlos wächst.
  const ids = Object.keys(store.countedGames);
  if (ids.length > 2000) {
    ids.sort((a, b) => store.countedGames[a] - store.countedGames[b]);
    for (const id of ids.slice(0, ids.length - 2000)) delete store.countedGames[id];
  }
  const achievements = evaluateAchievements(store, t);
  return { category, categoryLabel:CATEGORIES[category], points, awards, achievements };
}
function profileSummary(store, profileId, now = Date.now()) {
  ensureStore(store);
  const prof = store.players[profileId];
  if (!prof) return null;
  ensureProfileProgress(prof);
  const board = leaderboard(store);
  const places = {};
  for (const [key, list] of Object.entries(board.lists)) {
    const idx = list.findIndex(r => r.id === profileId);
    places[key] = idx >= 0 ? idx + 1 : null;
  }
  return { ...publicProfile(store, profileId, now), progress:progressForXp(prof.xp),
    email: prof.email || null, linkedAt: prof.linkedAt || null,
    snapshot: progressSnapshotOf(prof),
    ladder:{ ...prof.ladder }, categories:prof.categories || {}, places,
    totals:totalsOf(prof) };
}
function leaderboard(store, profileId = '') {
  ensureStore(store);
  const base = p => {
    ensureProfileProgress(p);
    const progress = progressForXp(p.xp);
    return { id:p.id, name:p.name || 'Spieler', avatar:p.avatar,
      avatarImg:p.avatarImg || '', title:p.title || '', color:p.color || '',
      cardBack:p.cardBack || 'standard', xp:progress.xp, level:progress.level,
      ladderPoints:p.ladder.points, league:leagueForPoints(p.ladder.points),
      ladderGames:p.ladder.games, ladderWins:p.ladder.wins,
      achievements:Object.keys(p.achievements || {}).length };
  };
  const out = {
    ladder: Object.values(store.players || {})
      .filter(p => { ensureProfileProgress(p); return !p.ai && p.ladder.games > 0; })
      .map(p => ({ ...base(p), points:p.ladder.points, games:p.ladder.games,
        wins:p.ladder.wins, seconds:p.ladder.seconds, lasts:p.ladder.lasts,
        bestPlace:p.ladder.bestPlace, bestStreak:(p.categories.online || {}).bestStreak || 0,
        winRate:p.ladder.games ? Math.round(100 * p.ladder.wins / p.ladder.games) : 0 }))
      .sort((a,b)=>b.points-a.points || b.wins-a.wins || b.winRate-a.winRate || a.name.localeCompare(b.name)),
    // Gesamt-Rangliste (v129): ALLE Spieler (nur Menschen, keine
    // Bewohner/Bots) in einer Liste, sortiert nach Liga-Punkten –
    // auch Spieler ohne Online-Partie stehen mit ihrem Punktestand
    // drin. Punkte + Liga kommen aus base() (ladderPoints/league).
    allPlayers: Object.values(store.players || {})
      .filter(p => { ensureProfileProgress(p); return !p.ai; })
      .map(p => ({ ...base(p), points:p.ladder.points, games:p.ladder.games,
        wins:p.ladder.wins,
        winRate:p.ladder.games ? Math.round(100 * p.ladder.wins / p.ladder.games) : 0 }))
      .sort((a,b)=>b.points-a.points || b.wins-a.wins || b.winRate-a.winRate || a.name.localeCompare(b.name)),
  };
  for (const cat of Object.keys(CATEGORIES)) {
    out[cat] = Object.values(store.players || {})
      .filter(p => !p.ai && p.categories && p.categories[cat] && p.categories[cat].games > 0)
      .map(p => {
        const st = p.categories[cat];
        return { ...base(p), points:st.points, games:st.games, wins:st.wins,
          bestStreak:st.bestStreak || 0,
          winRate:st.games ? Math.round(100 * st.wins / st.games) : 0 };
      })
      .sort((a,b)=>b.points-a.points || b.wins-a.wins || b.winRate-a.winRate || a.name.localeCompare(b.name));
  }
  const result = { categories:{ ladder:'⚔️ Online gegen Spieler', ...CATEGORIES },
    lists:out, ladderStart:LADDER_START, ladderDeltas:LADDER_DELTAS,
    leagues:leagueTable(),
    achievementXp:ACHIEVEMENT_XP };
  if (profileId && store.players[profileId]) {
    const prof = store.players[profileId];
    ensureProfileProgress(prof);
    result.profile = { ...publicProfile(store, profileId), progress:progressForXp(prof.xp),
      email: prof.email || null, linkedAt: prof.linkedAt || null, snapshot: progressSnapshotOf(prof),
      ladder:{ ...prof.ladder }, categories:prof.categories || {}, totals:totalsOf(prof) };
  }
  return result;
}
// --- Lebendige Welt: Stamm-KI-Spieler (Dennis) ---
// Feste KI-Bewohner mit GAMER-TAGS, so wie sich echte Spieler nennen.
// Finale Kalibrierung (Dennis): ein WILDER, zufällig wirkender Mix,
// der bewusst NICHT nach System aussieht – deutsche und englische
// Namen gemischt: kurze Tags, Wort-Kombis (CamelCase, DE + EN),
// klein geschriebene Tags, gestylte Varianten (Doppel-Buchstabe,
// sinnvolle Zahl). Einzelne Namen dürfen Zahlen tragen, wenn sie in
// den Mix passen – aber NICHT mehr alle einheitlich Initialen +
// Ziffern („le04“/„ha03“ & Co. sind ausdrücklich raus). Keine zwei
// Namen sind nach derselben Formel gebaut. Bewusst KEINE vollen,
// brav klingenden Vornamen mehr (die frühere Regel „nur Vornamen“
// ist ausdrücklich überholt) und KEINE Fantasy-Namen wie die
// Tisch-Bots. „Luna“ (ai-lara) wurde am 31.12.2026 auf Dennis'
// Wunsch entfernt, weil eine echte Spielerin so heißt –
// Verwechslungsgefahr. Kein Bewohner darf je den Namen eines
// echten Spielers tragen; ai-lara bleibt draußen.
// Sie haben echte, persistente Profile, sind zeitweise „online“ und
// spielen untereinander Partien, damit die Welt bewohnt wirkt. Harte
// Grenzen: Sie nehmen NIE an der Menschen-Liga („Online gegen
// Spieler“) oder der Tages-Rangliste teil (ihre Spiele laufen nur
// über aiStats + EP, nie über recordGame/recordDaily/Ladder),
// Freundschaftsanfragen und private Nachrichten mit ihnen sind
// nicht möglich.
// Die `id` ist FIX in der Liste verankert (nicht aus dem Namen
// abgeleitet): Die Bewohner liefen live schon unter mehreren
// Namensgenerationen („Leon K.“, dann „Leon“) – über die unveränderte
// ID erkennt der Seed den Bestand und benennt ihn um, statt ein
// zweites Profil anzulegen. Auch die Pool-Erweiterung trägt ihre
// IDs deshalb ausdrücklich mit (sie entstanden ursprünglich aus
// aiResidentId der alten Vornamen, z. B. ai-lena).
const AI_RESIDENTS = [
  { id:'ai-leon-k', name:'Nox', avatar:'rot-zauberer', color:'#e6c877' },
  { id:'ai-lukas-m', name:'FrostyVolt', avatar:'blau-zauberer', color:'#7a9cc6' },
  { id:'ai-mia-s', name:'miesepeter', avatar:'gruen-zauberer', color:'#8fd0a8' },
  { id:'ai-emma-l', name:'Vexa', avatar:'gelb-zauberer', color:'#e0664f' },
  { id:'ai-finn-b', name:'TurboSchnecke', avatar:'rot-narr', color:'#7a9cc6' },
  { id:'ai-hanna-r', name:'hxze', avatar:'blau-narr', color:'#b48ce0' },
  { id:'ai-jonas-w', name:'QuietStorm', avatar:'gruen-narr', color:'#e6c877' },
  { id:'ai-lea-h', name:'Pausenbrot', avatar:'gelb-narr', color:'#8fd0a8' },
  { id:'ai-tim-g', name:'1Tap', avatar:'rot-13', color:'#e0664f' },
  { id:'ai-laura-n', name:'Pesto', avatar:'blau-13', color:'#b48ce0' },
  { id:'ai-max-f', name:'Starkk', avatar:'gruen-13', color:'#e6c877' },
  { id:'ai-sophie-a', name:'SnackScout', avatar:'gelb-13', color:'#7a9cc6' },
  { id:'ai-elias-d', name:'Onyx', avatar:'sonder-drache', color:'#e0664f' },
  { id:'ai-marie-p', name:'Keksdose', avatar:'sonder-fee', color:'#b48ce0' },
  // Erweiterung des Pools (Dennis): mehr Tags, damit über den Tag
  // verteilt unterschiedliche Gesichter auftauchen. IDs fix wie oben.
  { id:'ai-lena', name:'Nxva', avatar:'sonder-werwolf', color:'#8fd0a8' },
  { id:'ai-paul', name:'LagMuffin', avatar:'sonder-dieb', color:'#e6c877' },
  { id:'ai-felix', name:'Frostyy', avatar:'sonder-jongleur', color:'#7a9cc6' },
  { id:'ai-noah', name:'Donnerwetter', avatar:'sonder-gestaltenwandler', color:'#e0664f' },
  { id:'ai-ben', name:'famos', avatar:'sonder-bannkreis', color:'#b48ce0' },
  { id:'ai-luis', name:'PixelPilgrim', avatar:'sonder-umkehr', color:'#8fd0a8' },
  { id:'ai-anna', name:'SofaSurfer', avatar:'sonder-fluchweberin', color:'#e6c877' },
  { id:'ai-clara', name:'kyro', avatar:'sonder-bluttrinker', color:'#7a9cc6' },
  { id:'ai-david', name:'Fehler404', avatar:'blau-zauberer', color:'#e0664f' },
  { id:'ai-simon', name:'Bolt', avatar:'gruen-narr', color:'#b48ce0' },
  { id:'ai-julia', name:'mondlicht', avatar:'gelb-zauberer', color:'#8fd0a8' },
  { id:'ai-nico', name:'Rogue', avatar:'rot-narr', color:'#e6c877' },
  { id:'ai-lisa', name:'Zimtschnecke', avatar:'blau-13', color:'#e0664f' },
];
function aiResidentId(name) {
  return 'ai-' + String(name || '').toLowerCase()
    .replace(/[^a-zäöü]+/g, '-').replace(/^-+|-+$/g, '');
}
// Bewohner-Titel (Dennis, 01.01.2027, v130): Jeder KI-Bewohner trägt
// einen Titel aus dem vorhandenen Titel-Katalog (Basis-Titel wie im
// Profil wählbar plus bekannte Erfolgs-Titel), damit die Bewohner in
// Rangliste und Spielerlisten exakt wie andere Spieler als „Titel +
// Name“ erscheinen. Die Zuordnung ist deterministisch pro
// Bewohner-ID (stabiler Hash wie beim Bewohner-Tempo) – kein
// Neu-Würfeln bei jedem Start, der Titel bleibt dem Bewohner fest
// zugeordnet. Reine Anzeige: keine Nachrichten/Freundschaften, keine
// Teilnahme an der Menschen-Rangliste „Online gegen Spieler“.
const AI_RESIDENT_TITLES = ['Schattenwanderer', 'Bannkreis-Novize', 'Stichjäger', 'Nebelkind',
  'Trumpfflüsterer', 'Gauklerfreund', 'Magierjäger', 'Nachteule', 'Kartenhexe', 'Dunkler Recke',
  'Rissmeister', 'Erster Sieger', 'Tagesheld', 'Feuerlauf', 'Stammgast', 'Pechvogel'];
function aiResidentTitle(id) {
  let h = 0; const s = String(id || '');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return AI_RESIDENT_TITLES[h % AI_RESIDENT_TITLES.length];
}
function emptyAiStats() {
  return { games: 0, wins: 0, points: 0, streak: 0, bestStreak: 0, lossStreak: 0, bestLossStreak: 0 };
}
function ensureAiStats(prof) {
  if (!prof.aiStats || typeof prof.aiStats !== 'object') prof.aiStats = emptyAiStats();
  for (const f of Object.keys(emptyAiStats()))
    if (!Number.isFinite(prof.aiStats[f])) prof.aiStats[f] = 0;
  return prof.aiStats;
}
// Setzt den kompletten Fortschritt EINES Bewohners auf den Stand
// eines neuen Profils zurück (Level 1 / 0 EP, Liga-Startwert,
// keine Kategorien/Erfolge/Zähler, genullte Simulations-Statistik).
// Identität (ID, Name, Avatar, Farbe, ai-Markierung) bleibt
// unberührt. Läuft nur über die einmalige Migration in ensureStore
// (Flag aiProgressResetV1) – nie für menschliche Profile.
function resetAiResidentProgress(prof) {
  if (!prof || !prof.ai) return prof;
  prof.xp = 0;
  prof.ladder = emptyLadder();
  prof.categories = {};
  prof.achievements = {};
  prof.unlockSeen = [];
  prof.counters = {};
  prof.title = '';
  prof.aiStats = emptyAiStats();
  return prof;
}
// --- Bewohner-Tempo (Dennis) ---
// Bewohner leveln nur etwa HALB so schnell wie früher: Jede EP, die
// eine simulierte Partie vergibt (Spiel-EP + Erfolgs-EP), wird mit
// AI_XP_RATE gekürzt. Dazu hat jeder Bewohner einen eigenen, festen
// Tempo-Faktor (deterministisch aus seiner ID abgeleitet, 0,4×–1,4×)
// – so streuen die Level mit der Zeit sichtbar, statt dass alle
// gleichauf liegen. Der Faktor wird nirgends gespeichert oder neu
// gewürfelt; er ergibt sich bei jedem Aufruf stabil aus der ID.
const AI_XP_RATE = 0.5;
function aiTempoFactor(id) {
  let h = 0; const s = String(id || '');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return Math.round((0.4 + (h % 1000) / 1000) * 100) / 100;
}
// Legt fehlende KI-Bewohner an (idempotent). Läuft beim Serverstart
// und bei jedem Simulations-Takt – so entstehen die Profile nach
// einem Komplett-Reset (neue Store-Generation) von selbst neu.
function seedAiResidents(store) {
  ensureStore(store);
  store.aiOnline = store.aiOnline || {};
  // Der Pool ist die Wahrheit: KI-Profile, deren ID nicht (mehr) in
  // AI_RESIDENTS steht, werden entfernt – so verschwindet z. B.
  // „Luna“ (ai-lara) beim nächsten Seed auch aus einem Live-Bestand,
  // in dem sie noch herumliegt (Dennis, 31.12.2026: echte Spielerin
  // heißt so). Gelöscht wird AUSSCHLIESSLICH, was ai:true trägt und
  // nicht im Pool ist – menschliche Profile (auch eine echte
  // Spielerin namens „Luna“) werden nie angefasst. Die
  // Aufräum-Schleifen unten ziehen die aiOnline-/aiOnlineUntil-
  // Einträge entfernter IDs gleich mit leer. Idempotent.
  const poolIds = new Set(AI_RESIDENTS.map(d => d.id || aiResidentId(d.name)));
  for (const id of Object.keys(store.players || {})) {
    const p = store.players[id];
    if (p && p.ai && !poolIds.has(id)) delete store.players[id];
  }
  let created = 0;
  for (const def of AI_RESIDENTS) {
    const id = def.id || aiResidentId(def.name);
    if (!store.players[id]) {
      store.players[id] = { id, name: def.name, avatar: def.avatar, title: aiResidentTitle(id),
        color: def.color, categories: {}, ai: true };
      created++;
    }
    const p = store.players[id];
    p.ai = true;
    // Bewohner-Titel (v130): Wer noch keinen Titel trägt, bekommt
    // seinen fest zugeordneten Katalog-Titel; ein vorhandener Titel
    // bleibt unverändert stehen.
    if (!p.title) p.title = aiResidentTitle(id);
    // Name wird über die stabile ID mit der Liste abgeglichen und bei
    // Abweichung umbenannt (Bestand zieht bei jeder Namensgeneration
    // per ID mit, z. B. „Leon“ → … → aktueller Gamer-Tag);
    // Statistiken, EP und Level des Profils bleiben dabei vollständig
    // erhalten – der einmalige Level-Reset läuft getrennt davon über
    // die Migration in ensureStore (Flag aiProgressResetV1).
    p.name = def.name;
    if (!p.avatar) p.avatar = def.avatar;
    if (!p.color) p.color = def.color;
    ensureProfileProgress(p);
    ensureAiStats(p);
  }
  for (const id of Object.keys(store.aiOnline))
    if (!store.players[id] || !store.players[id].ai) delete store.aiOnline[id];
  store.aiOnlineUntil = store.aiOnlineUntil || {};
  for (const id of Object.keys(store.aiOnlineUntil))
    if (!store.players[id] || !store.players[id].ai) delete store.aiOnlineUntil[id];
  return created;
}
function aiProfiles(store) {
  ensureStore(store);
  return Object.values(store.players || {}).filter(p => p && p.ai);
}
function aiOnlineIds(store) {
  ensureStore(store);
  store.aiOnline = store.aiOnline || {};
  return Object.keys(store.aiOnline)
    .filter(id => store.players[id] && store.players[id].ai);
}
function aiIsOnline(store, id) {
  return !!(id && store && store.aiOnline && store.aiOnline[id]
    && store.players && store.players[id] && store.players[id].ai);
}
// --- Uhrzeit-Anwesenheit der Bewohner (Dennis) ---
// Ziel-Anzahl Online-Bewohner nach Berliner Uhrzeit: abends die
// Spitze (17–22 Uhr), danach läuft die Anwesenheit aus – 23–1 Uhr
// nur noch wenige, 2–5 Uhr niemand, früh morgens (6–8 Uhr) nur
// vereinzelt, ab 9 Uhr füllt es sich Richtung Tagesband.
// SITZUNGEN statt Takt-Zufall (Dennis): Wer online kommt, bleibt
// eine geplante Sitzung von ca. 30–60 Minuten online (das gezogene
// Sitzungsende steht in store.aiOnlineUntil) und geht erst danach
// wieder offline – kein Hin-und-Her im Minutentakt. Dafür kommen
// andere Bewohner rein, um das Uhrzeit-Band zu halten; pro Takt
// ändern sich höchstens 1–2 Plätze (keine Sprünge). Nachts startet
// niemand neu (Zielwert 0), die letzten Sitzungen laufen einfach
// aus – spätestens gegen 1–2 Uhr ist die Welt leer.
// Jeder Bewohner hat einen festen Tages-Schwerpunkt (stabil aus
// seiner ID abgeleitet): Nachtaktive kommen abends/nachts eher dazu
// und gehen morgens eher – so variiert das Bild über die Tage, statt
// dass immer dieselben Gesichter da sind. Bewohner, die gerade in
// einer Partie oder einer offenen Lobby sitzen (protectedIds),
// werden nie mitten drin auf offline gesetzt – ihre Sitzung endet
// erst, wenn sie wieder frei sind.
function berlinHour(nowMs) {
  const h = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: 'numeric', hour12: false })
    .format(new Date(nowMs === undefined ? Date.now() : nowMs));
  return parseInt(h, 10) % 24;
}
const AI_BANDS = [ // [ab Stunde, min, max] – die letzte passende Zeile gilt
  [0, 0, 2], [1, 0, 1], [2, 0, 0], [6, 0, 2], [9, 3, 5], [12, 4, 7], [17, 6, 9], [23, 2, 4],
];
const AI_SESSION_MS = [30 * 60e3, 60 * 60e3]; // geplante Online-Dauer je Sitzung
function aiTargetBand(hour) {
  let band = AI_BANDS[0];
  for (const row of AI_BANDS) if (hour >= row[0]) band = row;
  return [band[1], band[2]];
}
function aiTargetCount(hour, rand = Math.random) {
  const [lo, hi] = aiTargetBand(hour);
  return lo + Math.floor(rand() * (hi - lo + 1));
}
const AI_DAY_TYPES = ['morgen', 'tag', 'abend', 'nacht'];
function aiDayType(id) {
  let h = 0; const s = String(id || '');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return AI_DAY_TYPES[h % AI_DAY_TYPES.length];
}
function aiPreferredTypes(hour) {
  if (hour < 6) return ['nacht', 'abend'];
  if (hour < 9) return ['morgen', 'tag'];
  if (hour < 12) return ['tag', 'morgen'];
  if (hour < 17) return ['tag', 'abend'];
  return ['abend', 'nacht'];
}
const AI_STEP_MAX = 2; // max. Änderungen pro Takt (Kommen + Gehen zusammen)
function aiSessionEnd(now, rand) {
  return now + AI_SESSION_MS[0] + rand() * (AI_SESSION_MS[1] - AI_SESSION_MS[0]);
}
function aiRotateOnline(store, rand = Math.random, opts = {}) {
  ensureStore(store);
  store.aiOnline = store.aiOnline || {};
  store.aiOnlineUntil = store.aiOnlineUntil || {};
  const residents = aiProfiles(store);
  if (!residents.length) return false;
  const now = opts.now !== undefined ? opts.now : Date.now();
  const hour = opts.hour !== undefined ? opts.hour : berlinHour(now);
  const target = opts.target !== undefined ? opts.target : aiTargetCount(hour, rand);
  const protectedIds = opts.protectedIds || new Set();
  const before = aiOnlineIds(store).sort().join(',');
  const online = new Set(aiOnlineIds(store));
  let changed = false;
  // Bestand ohne Sitzungsende (von vor der Umstellung oder vom
  // Sozial-Takt direkt auf online gesetzt): Ende jetzt ziehen, damit
  // auch diese Sitzungen nach 30–60 Minuten auslaufen.
  for (const id of online)
    if (!Number.isFinite(store.aiOnlineUntil[id])) {
      store.aiOnlineUntil[id] = aiSessionEnd(now, rand);
      changed = true;
    }
  let budget = AI_STEP_MAX;
  // 1) Abgelaufene Sitzungen enden (früheste zuerst). Geschützte
  //    Bewohner (Partie/Lobby) bleiben über ihr Ende hinaus online,
  //    bis sie frei sind – niemand fliegt mitten aus einem Spiel.
  const expired = [...online]
    .filter(id => store.aiOnlineUntil[id] <= now && !protectedIds.has(id))
    .sort((a, b) => store.aiOnlineUntil[a] - store.aiOnlineUntil[b]);
  for (const id of expired) {
    if (budget <= 0) break;
    online.delete(id); delete store.aiOnlineUntil[id];
    budget--; changed = true;
  }
  // 2) Unter dem Zielwert kommen andere Bewohner rein (passende
  //    Tages-Schwerpunkte zuerst) und ziehen ihre Sitzungsdauer.
  //    Über dem Zielwert wird niemand vorzeitig weggeschickt – die
  //    Anwesenheit läuft über die Sitzungsenden von selbst aus.
  if (online.size < target && budget > 0) {
    const prefs = aiPreferredTypes(hour);
    const rankOf = p => { const i = prefs.indexOf(aiDayType(p.id)); return i === -1 ? prefs.length : i; };
    const candidates = residents.filter(p => !online.has(p.id)).slice().sort((a, b) => {
      const d = rankOf(a) - rankOf(b);
      return d || (rand() - 0.5);
    });
    const need = Math.min(budget, target - online.size);
    for (let i = 0; i < need && i < candidates.length; i++) {
      online.add(candidates[i].id);
      store.aiOnlineUntil[candidates[i].id] = aiSessionEnd(now, rand);
      changed = true;
    }
  }
  store.aiOnline = {};
  for (const id of online) store.aiOnline[id] = true;
  // Sitzungsenden von Offline-Bewohnern nicht mitschleppen.
  for (const id of Object.keys(store.aiOnlineUntil))
    if (!online.has(id)) { delete store.aiOnlineUntil[id]; changed = true; }
  return changed || before !== aiOnlineIds(store).sort().join(',');
}
// Eine simulierte Partie unter KI-Bewohnern (3–6 Spieler, 6–15
// Runden): Punkte aus einer plausiblen Verteilung (getroffene Ansage
// +20 + 10 je Stich, daneben −10 je Stich Abweichung). Es wachsen
// nur aiStats, EP/Level und passende Erfolge der Beteiligten –
// keine Liga, keine Tages-Wertung, keine echten Spieler.
function aiSimulateMatch(store, rand = Math.random) {
  ensureStore(store);
  const residents = aiProfiles(store);
  if (residents.length < 3) return null;
  const online = new Set(aiOnlineIds(store));
  const pool = residents.slice().sort((a, b) =>
    (online.has(b.id) ? 1 : 0) - (online.has(a.id) ? 1 : 0) || rand() - 0.5);
  const count = 3 + Math.floor(rand() * Math.min(4, pool.length - 2)); // 3–6
  const players = pool.slice(0, count);
  const rounds = 6 + Math.floor(rand() * 10); // 6–15 Runden
  const results = players.map(p => {
    let score = 0;
    for (let r = 0; r < rounds; r++) {
      if (rand() < 0.45) score += 20 + 10 * Math.floor(rand() * 4);
      else score -= 10 * (1 + Math.floor(rand() * 3));
    }
    return { id: p.id, score };
  });
  const top = Math.max(...results.map(r => r.score));
  for (const r of results) {
    const prof = store.players[r.id];
    ensureProfileProgress(prof);
    const xpBefore = prof.xp;
    const st = ensureAiStats(prof);
    const place = 1 + results.filter(x => x.score > r.score).length;
    const won = r.score === top;
    st.games += 1;
    if (r.score > 0) st.points += r.score;
    if (won) { st.wins += 1; st.streak += 1;
      st.bestStreak = Math.max(st.bestStreak, st.streak); st.lossStreak = 0; }
    else { st.streak = 0; st.lossStreak += 1;
      st.bestLossStreak = Math.max(st.bestLossStreak, st.lossStreak); }
    awardXp(prof, 20 + rounds * 2
      + (place === 1 ? 50 : place === 2 ? 30 : place >= results.length ? 5 : 15));
    const fresh = [];
    if (st.wins >= 1) unlock(prof, 'first-win', fresh);
    if (st.wins >= 10) unlock(prof, 'wins-10', fresh);
    if (st.wins >= 25) unlock(prof, 'wins-25', fresh);
    if (st.wins >= 50) unlock(prof, 'wins-50', fresh);
    if (st.games >= 25) unlock(prof, 'games-25', fresh);
    if (st.games >= 100) unlock(prof, 'games-100', fresh);
    if (st.bestStreak >= 3) unlock(prof, 'streak-3', fresh);
    if (st.bestStreak >= 5) unlock(prof, 'streak-5', fresh);
    if (st.bestStreak >= 10) unlock(prof, 'streak-10', fresh);
    if (st.bestLossStreak >= 3) unlock(prof, 'loss-3', fresh);
    if (st.bestLossStreak >= 5) unlock(prof, 'loss-5', fresh);
    if (st.bestLossStreak >= 10) unlock(prof, 'loss-10', fresh);
    // Bewohner-Tempo (Dennis): Die gesamte EP dieser Partie (Spiel-
    // EP + ggf. Erfolgs-EP aus den Freischaltungen oben) wird auf
    // die halbe Rate × eigenem Tempo-Faktor des Bewohners gekürzt –
    // Bewohner leveln dadurch langsamer und ungleichmäßig.
    const xpGained = prof.xp - xpBefore;
    if (xpGained > 0)
      prof.xp = xpBefore + Math.round(xpGained * AI_XP_RATE * aiTempoFactor(prof.id));
    r.place = place; r.won = won;
  }
  return { players: results, rounds };
}
// Ein Simulations-Takt: Seeden (Selbstheilung nach Reset), Online-
// Wechsel, mit 65 % eine Partie. Der Server ruft das alle paar
// Minuten auf und speichert nur, wenn sich etwas geändert hat.
function aiWorldTick(store, rand = Math.random, opts = {}) {
  ensureStore(store);
  const created = seedAiResidents(store);
  const rotated = aiRotateOnline(store, rand, opts);
  const match = rand() < 0.65 ? aiSimulateMatch(store, rand) : null;
  return { changed: created > 0 || rotated || !!match, created, match };
}
module.exports = { CATEGORIES, DIFFICULTY_BONUS, ACHIEVEMENTS, ACHIEVEMENT_XP, LADDER_START, LADDER_VERSION, STORE_EPOCH, LADDER_DELTAS, LEAGUES, LEAGUE_WIDTHS, LEAGUE_BOUNDS, convertLadderPoints, convertLadderPointsFromVersion, leagueForPoints, leagueTable, xpForLevel, levelFromXp, progressForXp, placements, ladderDelta, gameXp, profileSummary, CHAT_MAX_MESSAGES, CHAT_MAX_LENGTH, CHAT_MIN_INTERVAL_MS, PRESENCE_TTL_MS, VISITS_MAX, recordVisit, hasProfileVisitOn, STATS_SESSIONS_MAX, STATS_GAMES_MAX, STATS_SESSION_GAP_MS, STATS_EVENTS_MAX, FUNNEL_KINDS, statsTouchSession, statsPatchSession, statsOpenSession, statsNoteConnEvent, statsNoteEvent, statsRecordGameEntry, statsMarkRematch, statsAggregates, emptyStore, ensureStore, categoryOf, winPoints, upsertProfile, recordGame, leaderboard, recordDaily, dailyLeaderboard, dailyStatus, pruneDaily, berlinDateKey, WEEKLY_REWARDS, berlinWeekKey, weeklyRewardFor, recordWeekly, weeklyStatus, LOGIN_CHALLENGE_TARGET, LOGIN_CHALLENGE_TITLE, LOGIN_CHALLENGE_UNLOCK_ID, loginChallengeStatus, recordLoginChallenge, achievementsFor, newUnlocksFor, markUnlocksSeen, evaluateAchievements, prunePresence, heartbeat, friendsData, setFriend, friendState, requestFriend, respondFriendRequest, removeFriendship, addInvite, lobbyData, addChatMessage, progressSnapshotOf, mergeProgressSnapshot, normalizeEmail, linkEmail, findProfileByEmail, publicProfile, dmThread, sendDm, areFriends, unreadDm, DM_MAX_MESSAGES, AI_RESIDENTS, aiResidentId, AI_RESIDENT_TITLES, aiResidentTitle, emptyAiStats, ensureAiStats, resetAiResidentProgress, AI_XP_RATE, aiTempoFactor, seedAiResidents, aiProfiles, aiOnlineIds, aiIsOnline, aiRotateOnline, aiSimulateMatch, aiWorldTick, berlinHour, aiTargetBand, aiTargetCount, aiDayType, aiPreferredTypes, AI_SESSION_MS, aiSessionEnd };
