'use strict';
// Umfassende Spiel-Statistik (Dennis): Sitzungen aus dem Presence-
// Heartbeat (Quelle App/Browser, Gast/Profil, Dauer, neue Sitzung
// nach >30 Min. Inaktivität), Partie-Einträge (beendet vs.
// abgebrochen, Dauer, Paket/Optionen, Revanche), Aggregate und der
// schlüsselgeschützte JSON-Endpunkt /api/stats. Keine rohe IP.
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

  // --- Client: Verbindungs-Ereignisse werden gemeldet ---
  {
    const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
    assert.ok(appJs.includes("post('/api/conn-event'"), 'Client meldet Verbindungs-Ereignisse an /api/conn-event');
    assert.ok(appJs.includes("reportConnEvent('reconnect')"), 'Wiederverbinden-Knopf wird gemeldet');
    assert.ok(appJs.includes("reportConnEvent('connbar')"), 'Verbindungsbalken wird gemeldet');
    console.log('OK Statistik: Client meldet Verbindungsbalken + Wiederverbinden');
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
  console.log('OK Statistik: Partie regulär beendet eingetragen');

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
  const host2 = await post('/api/tables', { name: 'StatGast', playerCount: 3, rounds: 5, mode: 'basis' });
  await post(`/api/tables/${host2.data.tableId}/action`, { token: host2.data.token, type: 'start' });
  const left = await post(`/api/tables/${host2.data.tableId}/action`, { token: host2.data.token, type: 'leave' });
  assert.strictEqual(left.data.dissolved, true, 'Tisch nach Verlassen aufgelöst');
  games = server._ranking().statsGames;
  const ab2 = games.find(g => g.tableId === host2.data.tableId);
  assert.ok(ab2, 'abgebrochene Partie eingetragen');
  assert.strictEqual(ab2.outcome, 'aborted', 'Partie als abgebrochen vermerkt');
  assert.strictEqual(ab2.abortReason, 'aufgeloest', 'Abbruchgrund: Tisch aufgelöst');
  assert.deepStrictEqual(ab2.humans, ['StatGast'], 'Abbruch trägt die echten Spieler');
  assert.ok(ab2.roundsPlayed < ab2.totalRounds, 'Abbruch vor der letzten Runde');
  console.log('OK Statistik: Partie abgebrochen eingetragen');

  // --- Verborgener JSON-Endpunkt ---
  let res = await get('/api/stats');
  assert.strictEqual(res.status, 403, 'ohne Schlüssel gesperrt');
  res = await get('/api/stats?key=falsch');
  assert.strictEqual(res.status, 403, 'mit falschem Schlüssel gesperrt');
  res = await get('/api/stats?key=geheim-test');
  assert.strictEqual(res.status, 200, 'mit richtigem Schlüssel offen');
  assert.ok(res.data.aggregates, 'Endpunkt liefert Aggregate');
  assert.ok(res.data.aggregates.games.total >= 3, 'Aggregate zählen die Partien: '
    + JSON.stringify(res.data.aggregates.games));
  assert.strictEqual(res.data.aggregates.games.aborted, 1, 'Aggregate: 1 Abbruch');
  assert.ok(res.data.aggregates.games.rematchRate > 0, 'Aggregate: Revanche-Quote > 0');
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
