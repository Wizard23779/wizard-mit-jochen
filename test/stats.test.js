'use strict';
// Umfassende Spiel-Statistik (Dennis): Sitzungen aus dem Presence-
// Heartbeat (Quelle App/Browser, Gast/Profil, Dauer, neue Sitzung
// nach >30 Min. Inaktivität), Partie-Einträge (beendet vs.
// abgebrochen, Dauer, Paket/Optionen, Revanche), Aggregate und der
// schlüsselgeschützte JSON-Endpunkt /api/stats. Keine rohe IP.
// Vertiefung: Einzel-Stände je Partie (Punkte/Platz/EP, Ansage-
// Trefferquote, Punkteverlauf pro Runde; beim Abbruch der Stand im
// Moment plus Aussteiger-Vermerke) und Trichter-Ereignisse des
// Clients (POST /api/event) auf den Sitzungen mit Funnel-Aggregaten.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
process.env.PORT = '0';
process.env.STATS_KEY = 'geheim-test';
process.env.SHADOWTRICK_BOT_MS = '120';
const R = require('../ranking');
const server = require('../server');
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  // --- Einheiten: Sitzungen (ranking.js) ---
  {
    const store = R.emptyStore();
    assert.deepStrictEqual(store.statsSessions, [], 'frischer Store: keine Sitzungen');
    assert.deepStrictEqual(store.statsGames, [], 'frischer Store: keine Partien');
    assert.deepStrictEqual(store.statsDays, {}, 'frischer Store: keine Tages-Zähler');
    const t0 = Date.UTC(2026, 0, 5, 12, 0, 0); // 5. Jan. 2026, 13:00 Berlin
    const day = R.berlinDateKey(new Date(t0));
    const r1 = R.statsTouchSession(store, { key: 'profile:p1', profileId: 'p1', name: 'Anna',
      guest: false, source: 'app', device: 'handy' }, t0);
    assert.strictEqual(r1.created, true, 'erste Sitzung wird angelegt');
    assert.strictEqual(r1.session.source, 'app', 'Quelle App gespeichert');
    assert.strictEqual(r1.session.device, 'handy', 'Geräteklasse Handy gespeichert');
    assert.strictEqual(r1.session.guest, false, 'Profil-Sitzung');
    assert.strictEqual(r1.session.day, day, 'Sitzung trägt den Berlin-Tag');
    assert.ok(!('ip' in r1.session), 'Sitzung enthält kein IP-Feld');
    // Lebenszeichen innerhalb der Lücke: dieselbe Sitzung, nur lastSeen neu.
    const r2 = R.statsTouchSession(store, { key: 'profile:p1', profileId: 'p1', name: 'Anna',
      guest: false, source: 'app', device: 'handy' }, t0 + 5 * 60e3);
    assert.strictEqual(r2.created, false, 'innerhalb von 30 Min. keine neue Sitzung');
    assert.strictEqual(r2.session.id, r1.session.id, 'gleiche Sitzungs-ID');
    assert.strictEqual(r2.session.lastSeen, t0 + 5 * 60e3, 'lastSeen fortgeschrieben');
    assert.strictEqual(store.statsSessions.length, 1, 'weiter nur eine Sitzung');
    // Nach >30 Min. ohne Lebenszeichen beginnt eine neue Sitzung.
    const r3 = R.statsTouchSession(store, { key: 'profile:p1', profileId: 'p1', name: 'Anna',
      guest: false, source: 'app', device: 'handy' }, t0 + 36 * 60e3);
    assert.strictEqual(r3.created, true, 'nach >30 Min. Pause neue Sitzung');
    assert.notStrictEqual(r3.session.id, r1.session.id, 'neue Sitzungs-ID');
    assert.strictEqual(store.statsSessions.length, 2, 'zwei Sitzungen');
    // Verbindungs-Ereignisse zählen auf die offene Sitzung.
    assert.strictEqual(R.statsNoteConnEvent(store, 'profile:p1', 'reconnect', t0 + 37 * 60e3), true);
    assert.strictEqual(R.statsNoteConnEvent(store, 'profile:p1', 'connbar', t0 + 37 * 60e3), true);
    assert.strictEqual(r3.session.reconnects, 1, 'Wiederverbinden gezählt');
    assert.strictEqual(r3.session.connBars, 1, 'Verbindungsbalken gezählt');
    assert.strictEqual(R.statsNoteConnEvent(store, 'profile:unbekannt', 'reconnect', t0), false,
      'Ereignis ohne offene Sitzung wird verworfen');
    assert.strictEqual(R.statsNoteConnEvent(store, 'profile:p1', 'quatsch', t0 + 37 * 60e3), false,
      'unbekannte Ereignis-Art wird verworfen');
    // Region nachtragen (kommt serverseitig aus der GeoIP-Auflösung).
    assert.strictEqual(R.statsPatchSession(store, r3.session.id, { region: 'Hessen · Kassel' }), true);
    assert.strictEqual(r3.session.region, 'Hessen · Kassel', 'Region nachgetragen');
    // Tages-Zähler: 2 Sitzungen, 1 Spieler, Quelle/Gast-Aufteilung.
    const bucket = store.statsDays[day];
    assert.strictEqual(bucket.sessions, 2, 'Tages-Zähler: 2 Sitzungen');
    assert.deepStrictEqual(bucket.players, ['profile:p1'], 'Tages-Zähler: Spielerliste');
    assert.strictEqual(bucket.appSessions, 2, 'Tages-Zähler: App-Sitzungen');
    assert.strictEqual(bucket.profileSessions, 2, 'Tages-Zähler: Profil-Sitzungen');
    // Deckel: älteste Sitzungen fallen raus.
    const capped = R.emptyStore();
    for (let i = 0; i < R.STATS_SESSIONS_MAX + 5; i++)
      R.statsTouchSession(capped, { key: 'guest:d' + i, name: 'G' + i, guest: true }, t0 + i * 1000);
    assert.strictEqual(capped.statsSessions.length, R.STATS_SESSIONS_MAX, 'Sitzungs-Deckel greift');
    assert.strictEqual(capped.statsSessions[0].key, 'guest:d5', 'älteste Sitzungen fallen raus');
    console.log('OK Statistik: Sitzungen anlegen/fortschreiben, 30-Min.-Lücke, Verbindungs-Ereignisse, Deckel');
  }

  // --- Einheiten: Partien + Aggregate ---
  {
    const store = R.emptyStore();
    const t0 = Date.UTC(2026, 0, 5, 12, 0, 0);
    const day = R.berlinDateKey(new Date(t0));
    // Sitzungen: Anna an zwei Tagen (Wiederkehrerin), ein Gast.
    R.statsTouchSession(store, { key: 'profile:p1', profileId: 'p1', name: 'Anna', guest: false, source: 'app', device: 'handy' }, t0);
    R.statsTouchSession(store, { key: 'profile:p1', profileId: 'p1', name: 'Anna', guest: false, source: 'browser', device: 'desktop' }, t0 + 24 * 3600e3);
    R.statsTouchSession(store, { key: 'guest:d9', name: 'Gast', guest: true, source: 'browser', device: 'handy' }, t0 + 10 * 60e3);
    // Sitzungsdauern festziehen (lastSeen direkt setzen).
    store.statsSessions[0].lastSeen = t0 + 30 * 60e3;
    store.statsSessions[1].lastSeen = t0 + 24 * 3600e3 + 10 * 60e3;
    store.statsSessions[2].lastSeen = t0 + 15 * 60e3;
    // Partien: 3 beendet (eine davon Tages-Challenge), 1 abgebrochen.
    const base = { pack: 'dennis', packLabel: 'Das Große Ritual', bidMode: 'offen',
      bidModeLabel: 'Standard – Ansagen nacheinander', difficulty: 'schatten',
      difficultyLabel: 'Aufsteiger', playerCount: 4, humans: ['Anna'], totalRounds: 8 };
    R.statsRecordGameEntry(store, { ...base, tableId: 'spiel-1', startedAt: t0, endedAt: t0 + 600e3, durationMs: 600e3, outcome: 'finished', roundsPlayed: 8 });
    R.statsRecordGameEntry(store, { ...base, tableId: 'spiel-2', startedAt: t0, endedAt: t0 + 900e3, durationMs: 900e3, outcome: 'finished', roundsPlayed: 8, daily: true, dailyVariant: 'klassik' });
    R.statsRecordGameEntry(store, { ...base, tableId: 'spiel-3', startedAt: t0, endedAt: t0 + 300e3, durationMs: 300e3, outcome: 'finished', roundsPlayed: 8, rematch: true });
    const ab = R.statsRecordGameEntry(store, { ...base, tableId: 'spiel-4', startedAt: t0, endedAt: t0 + 200e3, durationMs: 200e3, outcome: 'aborted', abortReason: 'aufgeloest', roundsPlayed: 3 });
    assert.strictEqual(ab.outcome, 'aborted', 'Abbruch als solcher gespeichert');
    assert.strictEqual(ab.roundsPlayed, 3, 'gespielte Runden beim Abbruch');
    assert.strictEqual(R.statsMarkRematch(store, 'spiel-1'), true, 'Revanche auf Spiel 1 vermerkt');
    assert.strictEqual(R.statsMarkRematch(store, 'spiel-1'), false, 'Revanche-Vermerk nur einmal');
    assert.strictEqual(store.statsGames.find(g => g.tableId === 'spiel-1').rematchFollowed, true);
    const bucket = store.statsDays[day];
    assert.strictEqual(bucket.games, 4, 'Tages-Zähler: 4 Partien');
    assert.strictEqual(bucket.finished, 3, 'Tages-Zähler: 3 beendet');
    assert.strictEqual(bucket.aborted, 1, 'Tages-Zähler: 1 abgebrochen');
    assert.strictEqual(bucket.dailyGames, 1, 'Tages-Zähler: 1 Tages-Challenge');
    assert.strictEqual(bucket.rematchFollowed, 1, 'Tages-Zähler: 1 Revanche gefolgt');
    const agg = R.statsAggregates(store, t0 + 25 * 3600e3);
    assert.strictEqual(agg.sessions.total, 3, 'Aggregate: 3 Sitzungen');
    assert.strictEqual(agg.sessions.app, 1, 'Aggregate: 1 App-Sitzung');
    assert.strictEqual(agg.sessions.browser, 2, 'Aggregate: 2 Browser-Sitzungen');
    assert.strictEqual(agg.sessions.guest, 1, 'Aggregate: 1 Gast-Sitzung');
    assert.strictEqual(agg.sessions.profile, 2, 'Aggregate: 2 Profil-Sitzungen');
    assert.strictEqual(agg.sessions.avgDurationMs, 900e3, 'Aggregate: Ø Sitzungsdauer 15 Min.');
    assert.strictEqual(agg.games.total, 4, 'Aggregate: 4 Partien');
    assert.strictEqual(agg.games.finished, 3, 'Aggregate: 3 beendet');
    assert.strictEqual(agg.games.aborted, 1, 'Aggregate: 1 abgebrochen');
    assert.strictEqual(agg.games.abortRate, 0.25, 'Aggregate: Abbruchquote 25 %');
    assert.strictEqual(agg.games.rematchRate, 0.333, 'Aggregate: Revanche-Quote 1/3');
    assert.strictEqual(agg.games.rematches, 1, 'Aggregate: 1 Revanche-Partie');
    assert.strictEqual(agg.games.daily, 1, 'Aggregate: 1 Tages-Challenge');
    assert.strictEqual(agg.games.avgDurationMs, 500e3, 'Aggregate: Ø Partiedauer');
    assert.strictEqual(agg.games.byPack['Das Große Ritual'], 4, 'Aggregate: Paket-Zählung');
    assert.strictEqual(agg.games.byDifficulty['Aufsteiger'], 4, 'Aggregate: Stärke-Zählung');
    assert.strictEqual(agg.players.unique, 2, 'Aggregate: 2 verschiedene Spieler');
    assert.strictEqual(agg.players.returning, 1, 'Aggregate: 1 Wiederkehrer');
    assert.deepStrictEqual(agg.players.returningNames, ['Anna'], 'Aggregate: Wiederkehrer-Name');
    assert.strictEqual(agg.sessions.perDay[day].sessions, 2, 'Aggregate: Sitzungen am ersten Tag');
    assert.strictEqual(agg.games.perDay[day].games, 4, 'Aggregate: Partien am ersten Tag');
    console.log('OK Statistik: Partie-Einträge, Tages-Zähler, Aggregate (Abbruch-/Revanche-Quote, Wiederkehrer)');
  }

  // --- Einheiten: Trichter-Ereignisse + vertiefte Partie-Einträge ---
  {
    const store = R.emptyStore();
    const t0 = Date.UTC(2026, 0, 5, 12, 0, 0);
    const day = R.berlinDateKey(new Date(t0));
    R.statsTouchSession(store, { key: 'profile:p1', profileId: 'p1', name: 'Anna',
      guest: false, source: 'app', device: 'handy' }, t0);
    const sess = store.statsSessions[0];
    assert.deepStrictEqual(sess.events, [], 'neue Sitzung startet ohne Ereignisse');
    // Ereignisse landen in der Liste und im Tages-Funnel.
    assert.strictEqual(R.statsNoteEvent(store, 'profile:p1', 'app-opened', t0 + 1000), true);
    assert.strictEqual(R.statsNoteEvent(store, 'profile:p1', 'profile-created', t0 + 20000), true);
    assert.strictEqual(R.statsNoteEvent(store, 'profile:p1', 'game-started', t0 + 121000), true);
    assert.strictEqual(R.statsNoteEvent(store, 'profile:p1', 'game-finished', t0 + 900000), true);
    assert.deepStrictEqual(sess.events.map(e => e.k),
      ['app-opened', 'profile-created', 'game-started', 'game-finished'],
      'Ereignisse in Reihenfolge auf der Sitzung');
    assert.strictEqual(store.statsDays[day].funnel['profile-created'], 1, 'Tages-Funnel zählt Profil-Erstellung');
    assert.strictEqual(store.statsDays[day].funnel['game-started'], 1, 'Tages-Funnel zählt Spielstart');
    // Doppelte Meldung derselben Art in kurzer Folge zählt nicht.
    assert.strictEqual(R.statsNoteEvent(store, 'profile:p1', 'game-finished', t0 + 905000), false,
      'Doppel-Meldung innerhalb von 10 s wird verworfen');
    assert.strictEqual(sess.events.length, 4, 'Ereignisliste bleibt bei 4');
    assert.strictEqual(store.statsDays[day].funnel['game-finished'], 1, 'Tages-Funnel ohne Doppelzählung');
    // Unbekannte Art und fehlende Sitzung werden abgelehnt.
    assert.strictEqual(R.statsNoteEvent(store, 'profile:p1', 'quatsch', t0 + 950000), false,
      'unbekannte Ereignis-Art wird verworfen');
    assert.strictEqual(R.statsNoteEvent(store, 'profile:weg', 'app-opened', t0), false,
      'Ereignis ohne offene Sitzung wird verworfen');
    // Daily-Start- und Abschluss-Zähler im Tages-Zähler.
    R.statsNoteEvent(store, 'profile:p1', 'daily-started', t0 + 920000);
    R.statsNoteEvent(store, 'profile:p1', 'tutorial-started', t0 + 940000);
    R.statsNoteEvent(store, 'profile:p1', 'tutorial-finished', t0 + 960000);
    // Vertiefter Partie-Eintrag: Endstände, Verlauf, Trefferquote.
    const fin = R.statsRecordGameEntry(store, {
      tableId: 'tief-1', startedAt: t0, endedAt: t0 + 600e3, durationMs: 600e3,
      pack: 'basis', packLabel: 'Grunddeck', playerCount: 3, humans: ['Anna'],
      outcome: 'finished', roundsPlayed: 4, totalRounds: 4, daily: true,
      scoreSpread: 150, winMargin: 40,
      scores: [{ name: 'Anna', seat: 0, guest: false, points: 110, place: 1, xp: 96,
        bidExact: 3, bidRounds: 4, progression: [30, 50, 90, 110], left: false }],
    });
    assert.strictEqual(fin.scores.length, 1, 'Einzel-Stand gespeichert');
    assert.strictEqual(fin.scores[0].hitPct, 75, 'Trefferquote 3/4 = 75 %');
    assert.deepStrictEqual(fin.scores[0].progression, [30, 50, 90, 110], 'Punkteverlauf gespeichert');
    assert.strictEqual(fin.scores[0].xp, 96, 'EP beim regulären Ende gespeichert');
    assert.strictEqual(fin.scoreSpread, 150, 'Punkte-Spannweite gespeichert');
    assert.strictEqual(fin.winMargin, 40, 'Sieg-Vorsprung gespeichert');
    assert.strictEqual(store.statsDays[day].dailyFinished, 1, 'beendete Tages-Challenge gezählt');
    // Abbruch-Eintrag: Stand im Moment, Aussteiger, keine EP.
    const ab = R.statsRecordGameEntry(store, {
      tableId: 'tief-2', startedAt: t0, endedAt: t0 + 300e3, durationMs: 300e3,
      pack: 'basis', packLabel: 'Grunddeck', playerCount: 3, humans: ['Anna'],
      outcome: 'aborted', abortReason: 'aufgeloest', roundsPlayed: 2, totalRounds: 5, daily: true,
      scoreSpread: 60, winMargin: 20,
      scores: [{ name: 'Anna', seat: 0, guest: false, points: -20, place: 3, xp: null,
        bidExact: 1, bidRounds: 2, progression: [10, -20], left: true }],
      leaves: [{ name: 'Anna', round: 3, phase: 'playing', how: 'leave' }],
      leftFirst: 'Anna', leftLast: 'Anna', lastLeaveRound: 3, lastLeavePhase: 'playing',
    });
    assert.strictEqual(ab.scores[0].points, -20, 'Abbruch-Stand im Moment gespeichert');
    assert.strictEqual(ab.scores[0].xp, null, 'beim Abbruch keine EP');
    assert.strictEqual(ab.scores[0].hitPct, 50, 'Trefferquote beim Abbruch 1/2 = 50 %');
    assert.strictEqual(ab.leftFirst, 'Anna', 'erster Aussteiger vermerkt');
    assert.strictEqual(ab.leftLast, 'Anna', 'letzter Aussteiger vermerkt');
    assert.strictEqual(ab.lastLeaveRound, 3, 'Runde des letzten Ausstiegs vermerkt');
    assert.strictEqual(ab.lastLeavePhase, 'playing', 'Phase des letzten Ausstiegs vermerkt');
    assert.strictEqual(ab.leaves[0].how, 'leave', 'Ausstiegs-Art vermerkt');
    assert.strictEqual(store.statsDays[day].dailyFinished, 1,
      'abgebrochene Tages-Challenge zählt NICHT als abgeschlossen');
    // Aggregate: Funnel-Umwandlung, Zeit bis zum ersten Spiel,
    // Daily-/Tutorial-Quoten, Ergebnis-Kennzahlen.
    const agg = R.statsAggregates(store, t0 + 1000000);
    assert.strictEqual(agg.funnel.cohort.visitors, 1, 'Funnel: 1 Besucher');
    assert.strictEqual(agg.funnel.cohort.withProfile, 1, 'Funnel: Profil erstellt');
    assert.strictEqual(agg.funnel.cohort.withGameStart, 1, 'Funnel: Spiel gestartet');
    assert.strictEqual(agg.funnel.cohort.withGameFinish, 1, 'Funnel: Spiel beendet');
    assert.strictEqual(agg.funnel.cohort.profileRate, 1, 'Funnel: Profil-Quote 100 %');
    assert.strictEqual(agg.funnel.cohort.avgTimeToFirstGameMs, 121000,
      'Funnel: Ø 121 s bis zum ersten Spielstart');
    assert.strictEqual(agg.funnel.events['daily-started'], 1, 'Funnel-Ereignisse: Daily gestartet');
    assert.strictEqual(agg.funnel.dailyFinished, 1, 'Funnel: 1 Daily abgeschlossen');
    assert.strictEqual(agg.funnel.dailyFinishRate, 1, 'Funnel: Daily-Abschlussquote 100 %');
    assert.strictEqual(agg.funnel.tutorialFinishRate, 1, 'Funnel: Tutorial-Abschlussquote 100 %');
    assert.strictEqual(agg.funnel.perDay[day].gameStarted, 1, 'Funnel pro Tag: Spielstart');
    assert.strictEqual(agg.funnel.perDay[day].dailyFinished, 1, 'Funnel pro Tag: Daily abgeschlossen');
    assert.strictEqual(agg.games.avgScoreSpread, 150, 'Aggregate: Ø Spannweite nur aus beendeten Partien');
    assert.strictEqual(agg.games.avgWinMargin, 40, 'Aggregate: Ø Sieg-Vorsprung');
    assert.strictEqual(agg.games.avgBidHitPct, 66.7, 'Aggregate: Ø Trefferquote gewichtet (4/6)');
    assert.strictEqual(agg.sessions.gamesStarted, 1, 'Aggregate: 1 Spielstart in Sitzungen');
    assert.strictEqual(agg.sessions.avgGamesPerSession, 1, 'Aggregate: 1 Spiel pro Sitzung');
    assert.strictEqual(agg.players.multiDayShare, 0, 'Aggregate: keine Mehrtages-Spieler');
    console.log('OK Statistik: Trichter-Ereignisse, vertiefte Partie-Einträge, Funnel-Aggregate');
  }

  // --- Einheiten: Ereignis-Deckel je Sitzung ---
  {
    const store = R.emptyStore();
    const t0 = Date.UTC(2026, 0, 5, 12, 0, 0);
    R.statsTouchSession(store, { key: 'guest:cap', name: 'Cap', guest: true }, t0);
    let tt = t0;
    for (let i = 0; i < R.STATS_EVENTS_MAX + 5; i++) {
      tt += 11000; // >10 s Abstand: kein Dedupe-Verwurf
      assert.strictEqual(R.statsNoteEvent(store, 'guest:cap',
        i % 2 ? 'rules-opened' : 'ranking-viewed', tt), true);
    }
    assert.strictEqual(store.statsSessions[0].events.length, R.STATS_EVENTS_MAX,
      'Ereignisliste je Sitzung ist gedeckelt');
    assert.strictEqual(store.statsSessions[0].events[0].at, t0 + 6 * 11000,
      'älteste Ereignisse fallen raus');
    console.log('OK Statistik: Ereignis-Deckel je Sitzung');
  }

  // --- Client: Verbindungs-Ereignisse werden gemeldet ---
  {
    const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
    assert.ok(appJs.includes("post('/api/conn-event'"), 'Client meldet Verbindungs-Ereignisse an /api/conn-event');
    assert.ok(appJs.includes("reportConnEvent('reconnect')"), 'Wiederverbinden-Knopf wird gemeldet');
    assert.ok(appJs.includes("reportConnEvent('connbar')"), 'Verbindungsbalken wird gemeldet');
    console.log('OK Statistik: Client meldet Verbindungsbalken + Wiederverbinden');
  }

  // --- Client: Trichter-Ereignisse werden gemeldet ---
  {
    const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
    assert.ok(appJs.includes("post('/api/event'"), 'Client meldet Trichter-Ereignisse an /api/event');
    for (const marker of ["reportFunnel('app-opened'", "reportFunnel('profile-created'",
      "reportFunnel('lobby-created')", "reportFunnel('lobby-joined')",
      "reportFunnel('game-started')", "reportFunnel('daily-started')",
      "reportFunnel('tutorial-started')", "'tutorial-finished'", "'game-finished'",
      "reportFunnelSoft('rules-opened')", "reportFunnelSoft('ranking-viewed')",
      'observeFunnelState'])
      assert.ok(appJs.includes(marker), 'Trichter-Marker fehlt: ' + marker);
    console.log('OK Statistik: Client meldet Trichter-Ereignisse (Funnel)');
  }

  // --- HTTP: Sitzungen, Ereignisse, Partien, Endpunkt ---
  server._setGeoLookupForTest(async () => 'Hessen · Kassel');
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (p, b, headers = {}) => {
    const r = await fetch(base + p, { method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(b || {}) });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  const get = async (p, headers = {}) => {
    const r = await fetch(base + p, { headers });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  const APP_UA = { 'user-agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) ShadowtrickApp/1.7' };
  const BROWSER_UA = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36' };

  const prof = { id: 'stats-profil-1', name: 'StatAnna', avatar: 'rot-zauberer',
    avatarImg: '', title: '', color: '', cardBack: 'standard' };
  const created = await post('/api/profile', { profile: prof, create: true });
  assert.strictEqual(created.status, 200, 'Profil angelegt: ' + JSON.stringify(created.data));

  const presenceBody = { sessionId: 's-stats-1', deviceId: 'd-stats-1',
    presenceVersion: 2, active: true, screen: 'main', profile: prof };
  const p1 = await post('/api/presence', presenceBody, { ...APP_UA, 'x-forwarded-for': '203.0.113.7' });
  assert.strictEqual(p1.status, 200, 'Presence ok: ' + JSON.stringify(p1.data));
  await sleep(120); // Region wird asynchron nachgetragen
  let sessions = server._ranking().statsSessions;
  const anna = sessions.find(s => s.key === 'profile:stats-profil-1');
  assert.ok(anna, 'Profil-Sitzung angelegt');
  assert.strictEqual(anna.source, 'app', 'Sitzung aus der App-Hülle erkannt (UA-Marker)');
  assert.strictEqual(anna.device, 'handy', 'Geräteklasse Handy aus dem UA');
  assert.strictEqual(anna.guest, false, 'Profil-Sitzung ist kein Gast');
  assert.strictEqual(anna.name, 'StatAnna', 'Sitzung trägt den Spielernamen');
  assert.strictEqual(anna.region, 'Hessen · Kassel', 'Sitzung trägt die Region');
  assert.ok(!JSON.stringify(server._ranking()).includes('203.0.113.7'),
    'rohe IP darf NIRGENDWO im Store stehen');
  const p2 = await post('/api/presence', presenceBody, APP_UA);
  assert.strictEqual(p2.status, 200);
  sessions = server._ranking().statsSessions;
  assert.strictEqual(sessions.filter(s => s.key === 'profile:stats-profil-1').length, 1,
    'zweiter Heartbeat erzeugt keine neue Sitzung');

  // Gast-Sitzung per Browser.
  const g1 = await post('/api/presence', { sessionId: 's-stats-2', deviceId: 'd-stats-2',
    presenceVersion: 2, active: true, screen: 'main', name: 'StatGast' }, BROWSER_UA);
  assert.strictEqual(g1.status, 200, 'Gast-Presence ok: ' + JSON.stringify(g1.data));
  sessions = server._ranking().statsSessions;
  const gast = sessions.find(s => s.key === 'guest:d-stats-2');
  assert.ok(gast, 'Gast-Sitzung angelegt');
  assert.strictEqual(gast.source, 'browser', 'Gast per Browser erkannt');
  assert.strictEqual(gast.device, 'desktop', 'Geräteklasse Desktop aus dem UA');
  assert.strictEqual(gast.guest, true, 'Gast-Sitzung als Gast markiert');
  console.log('OK Statistik: Sitzungen per Heartbeat (App/Browser, Profil/Gast, Region, keine IP)');

  // Verbindungs-Ereignisse.
  const ce1 = await post('/api/conn-event', { kind: 'reconnect', profile: prof, deviceId: 'd-stats-1' }, APP_UA);
  assert.strictEqual(ce1.status, 200, 'Reconnect-Ereignis angenommen');
  const ce2 = await post('/api/conn-event', { kind: 'connbar', deviceId: 'd-stats-2' }, BROWSER_UA);
  assert.strictEqual(ce2.status, 200, 'Balken-Ereignis angenommen');
  const ceBad = await post('/api/conn-event', { kind: 'quatsch', deviceId: 'd-stats-2' }, BROWSER_UA);
  assert.strictEqual(ceBad.status, 400, 'unbekannte Ereignis-Art abgelehnt');
  sessions = server._ranking().statsSessions;
  assert.strictEqual(sessions.find(s => s.key === 'profile:stats-profil-1').reconnects, 1,
    'Reconnect auf der Profil-Sitzung gezählt');
  assert.strictEqual(sessions.find(s => s.key === 'guest:d-stats-2').connBars, 1,
    'Verbindungsbalken auf der Gast-Sitzung gezählt');
  console.log('OK Statistik: Verbindungs-Ereignisse pro Sitzung');

  // Trichter-Ereignisse per /api/event.
  const ev1 = await post('/api/event', { kind: 'rules-opened', profile: prof, deviceId: 'd-stats-1' }, APP_UA);
  assert.strictEqual(ev1.status, 200, 'Trichter-Ereignis angenommen: ' + JSON.stringify(ev1.data));
  assert.strictEqual(ev1.data.noted, true, 'Trichter-Ereignis vermerkt');
  const evDup = await post('/api/event', { kind: 'rules-opened', profile: prof, deviceId: 'd-stats-1' }, APP_UA);
  assert.strictEqual(evDup.status, 200, 'Doppel-Ereignis kein Fehler');
  assert.strictEqual(evDup.data.noted, false, 'Doppel-Ereignis in kurzer Folge wird verworfen');
  const evBad = await post('/api/event', { kind: 'quatsch', profile: prof, deviceId: 'd-stats-1' }, APP_UA);
  assert.strictEqual(evBad.status, 400, 'unbekannte Ereignis-Art abgelehnt');
  const ev2 = await post('/api/event', { kind: 'game-started', deviceId: 'd-stats-2' }, BROWSER_UA);
  assert.strictEqual(ev2.status, 200, 'Gast-Trichter-Ereignis angenommen');
  sessions = server._ranking().statsSessions;
  const annaEv = sessions.find(s => s.key === 'profile:stats-profil-1');
  assert.ok(Array.isArray(annaEv.events) && annaEv.events.some(e => e.k === 'rules-opened'),
    'Ereignis steht auf der Profil-Sitzung');
  assert.strictEqual(annaEv.events.filter(e => e.k === 'rules-opened').length, 1,
    'Ereignis nur einmal trotz Doppel-Meldung');
  const gastEv = sessions.find(s => s.key === 'guest:d-stats-2');
  assert.ok(gastEv.events.some(e => e.k === 'game-started'), 'Ereignis steht auf der Gast-Sitzung');
  console.log('OK Statistik: Trichter-Ereignisse per /api/event (inkl. Dedupe + Ablehnung)');

  // Partie regulär beendet (Ende wird wie in anderen Tests erzwungen).
  const tables = server._tables;
  const forceEnd = id => { const t = tables.get(id); assert.ok(t, 'Tisch existiert'); t.phase = 'gameEnd'; t.version++; };
  const host = await post('/api/tables', { name: 'StatAnna', profile: prof, playerCount: 3, rounds: 5, mode: 'basis' });
  assert.ok(host.data.tableId, 'Tisch erstellt: ' + JSON.stringify(host.data));
  await post(`/api/tables/${host.data.tableId}/action`, { token: host.data.token, type: 'start' });
  forceEnd(host.data.tableId);
  await get(`/api/tables/${host.data.tableId}?token=${host.data.token}`);
  let games = server._ranking().statsGames;
  const fin = games.find(g => g.tableId === host.data.tableId);
  assert.ok(fin, 'beendete Partie eingetragen');
  assert.strictEqual(fin.outcome, 'finished', 'Partie als beendet vermerkt');
  assert.strictEqual(fin.pack, 'basis', 'Partie trägt das Paket');
  assert.deepStrictEqual(fin.humans, ['StatAnna'], 'Partie trägt die echten Spieler');
  assert.strictEqual(fin.totalRounds, 5, 'Partie trägt die geplanten Runden');
  assert.strictEqual(fin.roundsPlayed, 5, 'beendete Partie: alle Runden gespielt');
  assert.strictEqual(fin.rematch, false, 'erste Partie ist keine Revanche');
  // Vertiefte Ergebnis-Daten: Einzel-Stand der echten Spielerin.
  assert.ok(Array.isArray(fin.scores) && fin.scores.length === 1, 'Einzel-Stand eingetragen');
  assert.strictEqual(fin.scores[0].name, 'StatAnna', 'Einzel-Stand trägt den Namen');
  assert.strictEqual(fin.scores[0].points, 0, 'Einzel-Stand trägt die Punkte');
  assert.strictEqual(fin.scores[0].place, 1, 'Einzel-Stand trägt die Platzierung');
  assert.strictEqual(fin.scores[0].xp, 80, 'Einzel-Stand trägt die EP (30 Teilnahme + 50 Platz 1)');
  assert.strictEqual(fin.scores[0].hitPct, null, 'ohne gespielte Runden keine Trefferquote');
  assert.deepStrictEqual(fin.scores[0].progression, [], 'ohne Runden leerer Punkteverlauf');
  assert.strictEqual(fin.scores[0].left, false, 'Spielerin ist nicht ausgestiegen');
  assert.strictEqual(fin.scoreSpread, 0, 'Spannweite bei Gleichstand 0');
  assert.strictEqual(fin.winMargin, 0, 'Sieg-Vorsprung bei Gleichstand 0');
  assert.strictEqual(fin.leftFirst, null, 'kein Aussteiger vermerkt');
  console.log('OK Statistik: Partie regulär beendet eingetragen (mit Einzel-Stand + EP)');

  // Revanche: alter Eintrag wird vermerkt, neue Partie als Revanche markiert.
  const rv = await post(`/api/tables/${host.data.tableId}/action`, { token: host.data.token, type: 'rematch' });
  assert.ok(rv.data.rematch && rv.data.rematch.tableId, 'Revanche startet: ' + JSON.stringify(rv.data).slice(0, 160));
  games = server._ranking().statsGames;
  assert.strictEqual(games.find(g => g.tableId === host.data.tableId).rematchFollowed, true,
    'Revanche am ursprünglichen Eintrag vermerkt');
  forceEnd(rv.data.rematch.tableId);
  await get(`/api/tables/${rv.data.rematch.tableId}?token=${rv.data.rematch.token}`);
  games = server._ranking().statsGames;
  const rem = games.find(g => g.tableId === rv.data.rematch.tableId);
  assert.ok(rem, 'Revanche-Partie eingetragen');
  assert.strictEqual(rem.rematch, true, 'neue Partie als Revanche markiert');
  console.log('OK Statistik: Revanche-Vermerk + Revanche-Partie');

  // Partie abgebrochen: einziger Mensch verlässt das laufende Spiel.
  // Dennis-Korrektur zu v129: KEIN Away-Platz mehr – der Tisch des
  // einzigen Menschen löst sich beim Verlassen auf und die Partie
  // wird sofort als Abbruch vermerkt (Grund „aufgeloest“), mit dem
  // Stand und dem Aussteiger-Vermerk aus dem Verlassen-Moment.
  const host2 = await post('/api/tables', { name: 'StatGast', playerCount: 3, rounds: 5, mode: 'basis' });
  await post(`/api/tables/${host2.data.tableId}/action`, { token: host2.data.token, type: 'start' });
  const left = await post(`/api/tables/${host2.data.tableId}/action`, { token: host2.data.token, type: 'leave' });
  assert.strictEqual(left.data.left, true, 'Verlassen muss klappen');
  assert.ok(!left.data.away, 'Verlassen ergibt KEINEN Away-Platz mehr (kein Wiedereinstieg)');
  assert.strictEqual(left.data.dissolved, true, 'Tisch des einzigen Menschen löst sich auf');
  assert.ok(!tables.get(host2.data.tableId), 'Tisch ist nach dem Verlassen weg');
  games = server._ranking().statsGames;
  const ab2 = games.find(g => g.tableId === host2.data.tableId);
  assert.ok(ab2, 'abgebrochene Partie eingetragen');
  assert.strictEqual(ab2.outcome, 'aborted', 'Partie als abgebrochen vermerkt');
  assert.strictEqual(ab2.abortReason, 'aufgeloest', 'Abbruchgrund: Tisch beim Verlassen aufgelöst');
  assert.deepStrictEqual(ab2.humans, ['StatGast'], 'Abbruch trägt die echten Spieler');
  assert.ok(ab2.roundsPlayed < ab2.totalRounds, 'Abbruch vor der letzten Runde');
  // Vertiefte Abbruch-Daten: Stand im Moment + Aussteiger-Vermerk.
  assert.ok(Array.isArray(ab2.scores) && ab2.scores.length === 1, 'Abbruch trägt den Einzel-Stand');
  assert.strictEqual(ab2.scores[0].name, 'StatGast', 'Abbruch-Stand trägt den Namen');
  assert.strictEqual(ab2.scores[0].xp, null, 'beim Abbruch keine EP im Einzel-Stand');
  assert.strictEqual(ab2.scores[0].left, true, 'Aussteiger im Einzel-Stand markiert');
  assert.strictEqual(ab2.leftFirst, 'StatGast', 'erster Aussteiger vermerkt');
  assert.strictEqual(ab2.leftLast, 'StatGast', 'letzter Aussteiger vermerkt');
  assert.strictEqual(ab2.lastLeaveRound, 1, 'letzter Mensch ging in Runde 1');
  assert.ok(typeof ab2.lastLeavePhase === 'string' && ab2.lastLeavePhase.length > 0,
    'Phase des letzten Ausstiegs vermerkt: ' + ab2.lastLeavePhase);
  assert.strictEqual(ab2.leaves.length, 1, 'ein Aussteiger-Eintrag');
  assert.strictEqual(ab2.leaves[0].how, 'leave', 'Ausstieg war bewusstes Verlassen');
  console.log('OK Statistik: Partie abgebrochen eingetragen (mit Stand + Aussteiger-Vermerk)');

  // Partie mit echt gespielter Runde: Punkteverlauf + Ausstieg in
  // Runde 2. Der Gast spielt Runde 1 über die API zu Ende (Bots
  // zieht der Server), geht per „Weiter“ in Runde 2 und verlässt
  // die Partie dort.
  const host3 = await post('/api/tables', { name: 'StatSpieler', playerCount: 3, rounds: 5, mode: 'basis' });
  assert.ok(host3.data.tableId, 'Verlaufs-Tisch erstellt: ' + JSON.stringify(host3.data));
  await post(`/api/tables/${host3.data.tableId}/action`, { token: host3.data.token, type: 'start' });
  const t3 = tables.get(host3.data.tableId);
  const driveDeadline = Date.now() + 90000;
  while (Date.now() < driveDeadline) {
    if ((t3.history || []).length >= 1 && t3.round >= 2) break;
    const v = (await get(`/api/tables/${host3.data.tableId}?token=${host3.data.token}`)).data;
    if (v.phase === 'roundEnd') {
      await post(`/api/tables/${host3.data.tableId}/action`, { token: host3.data.token, type: 'nextRound' });
    } else if (v.phase === 'trumpChoice') {
      await post(`/api/tables/${host3.data.tableId}/action`, { token: host3.data.token, type: 'chooseTrump', suit: 'rot' });
    } else if (v.phase === 'bidding' && v.mySeat !== null && v.players[v.mySeat] && v.players[v.mySeat].bid === null) {
      await post(`/api/tables/${host3.data.tableId}/action`,
        { token: host3.data.token, type: 'bid', n: v.forbiddenBid === 0 ? 1 : 0 });
    } else if (v.phase === 'playing' && v.legal && v.legal.length) {
      await post(`/api/tables/${host3.data.tableId}/action`,
        { token: host3.data.token, type: 'play', cardId: v.legal[0] });
    }
    await sleep(150);
  }
  assert.ok((t3.history || []).length >= 1, 'Runde 1 wurde echt gespielt');
  assert.strictEqual(t3.round, 2, 'Runde 2 erreicht');
  const left3 = await post(`/api/tables/${host3.data.tableId}/action`, { token: host3.data.token, type: 'leave' });
  assert.strictEqual(left3.data.left, true, 'Verlaufs-Tisch: Verlassen muss klappen');
  assert.ok(!left3.data.away, 'Verlaufs-Tisch: KEIN Away-Platz mehr (kein Wiedereinstieg)');
  assert.strictEqual(left3.data.dissolved, true, 'Verlaufs-Tisch löst sich beim Verlassen auf');
  assert.ok(!tables.get(host3.data.tableId), 'Verlaufs-Tisch ist nach dem Verlassen weg');
  games = server._ranking().statsGames;
  const ab3 = games.find(g => g.tableId === host3.data.tableId);
  assert.ok(ab3, 'Verlaufs-Partie eingetragen');
  assert.strictEqual(ab3.outcome, 'aborted', 'Verlaufs-Partie als abgebrochen vermerkt');
  assert.strictEqual(ab3.roundsPlayed, 1, 'genau eine Runde war gespielt');
  assert.ok(Array.isArray(ab3.scores) && ab3.scores.length === 1, 'Verlaufs-Partie trägt den Einzel-Stand');
  assert.strictEqual(ab3.scores[0].progression.length, 1, 'Punkteverlauf hat genau Runde 1');
  assert.strictEqual(ab3.scores[0].bidRounds, 1, 'eine gewertete Runde für die Trefferquote');
  assert.ok(ab3.scores[0].hitPct === 0 || ab3.scores[0].hitPct === 100,
    'Trefferquote nach einer Runde 0 oder 100: ' + ab3.scores[0].hitPct);
  assert.strictEqual(ab3.scores[0].points, ab3.scores[0].progression[0],
    'Punktestand beim Abbruch = letzter Verlaufswert');
  assert.strictEqual(ab3.scores[0].left, true, 'Aussteiger markiert');
  assert.strictEqual(ab3.leftFirst, 'StatSpieler', 'Aussteiger-Name vermerkt');
  assert.strictEqual(ab3.lastLeaveRound, 2, 'letzter Mensch ging in Runde 2');
  console.log('OK Statistik: Abbruch mit Punkteverlauf + Aussteiger-Runde');

  // --- Verborgener JSON-Endpunkt ---
  let res = await get('/api/stats');
  assert.strictEqual(res.status, 403, 'ohne Schlüssel gesperrt');
  res = await get('/api/stats?key=falsch');
  assert.strictEqual(res.status, 403, 'mit falschem Schlüssel gesperrt');
  res = await get('/api/stats?key=geheim-test');
  assert.strictEqual(res.status, 200, 'mit richtigem Schlüssel offen');
  assert.ok(res.data.aggregates, 'Endpunkt liefert Aggregate');
  assert.ok(res.data.aggregates.games.total >= 4, 'Aggregate zählen die Partien: '
    + JSON.stringify(res.data.aggregates.games));
  assert.strictEqual(res.data.aggregates.games.aborted, 2, 'Aggregate: 2 Abbrüche');
  assert.ok(res.data.aggregates.games.rematchRate > 0, 'Aggregate: Revanche-Quote > 0');
  assert.ok(res.data.aggregates.funnel, 'Endpunkt liefert Funnel-Aggregate');
  assert.ok(res.data.aggregates.funnel.events['rules-opened'] >= 1,
    'Funnel-Aggregate zählen das Regeln-Ereignis');
  assert.ok(res.data.aggregates.funnel.cohort.withGameStart >= 1,
    'Funnel-Kohorte zählt den Spielstart der Gast-Sitzung');
  const anyGame = res.data.games.find(g => g.tableId === host.data.tableId);
  assert.ok(anyGame && Array.isArray(anyGame.scores), 'Endpunkt liefert Einzel-Stände in den Partien');
  const anySession = res.data.sessions.find(s => s.name === 'StatAnna');
  assert.ok(anySession && Array.isArray(anySession.events), 'Endpunkt liefert Ereignislisten in den Sitzungen');
  assert.ok(Array.isArray(res.data.sessions) && res.data.sessions.some(s => s.name === 'StatAnna'),
    'Endpunkt liefert die letzten Sitzungen');
  assert.ok(Array.isArray(res.data.games) && res.data.games.some(g => g.tableId === host2.data.tableId),
    'Endpunkt liefert die letzten Partien');
  assert.ok(res.data.history && Object.keys(res.data.history).length >= 1,
    'Endpunkt liefert die Tages-Zähler');
  assert.ok(!JSON.stringify(res.data).includes('203.0.113.7'), 'Endpunkt enthält keine IP');
  delete process.env.STATS_KEY;
  res = await get('/api/stats?key=geheim-test');
  assert.strictEqual(res.status, 403, 'ohne STATS_KEY in der Umgebung immer gesperrt');
  process.env.STATS_KEY = 'geheim-test';
  console.log('OK Statistik: /api/stats nur mit Schlüssel, ohne STATS_KEY immer 403');

  server.close();
  console.log('stats.test.js: ALLE TESTS BESTANDEN');
})().catch(e => { console.error(e); process.exit(1); });
