'use strict';
// Geister-Lobby (Dennis-Befund, 31.12.): „Zurück ins Spiel“ zeigte ein
// Spiel, das es gar nicht mehr geben dürfte – beitreten ging nicht,
// verlassen ging nicht, nach dem lokalen Löschen tauchte es wieder
// auf. Diese Suite sichert die Gegenmittel ab:
//  Server: Geister-Aufräumer (Boot + laufend), Menschen-Kontakt statt
//    bloßer Aktivität (Sondieren zählt nicht), Leave per Profil-ID +
//    idempotent, Erstellen verwirft einen toten Bestandstisch.
//  Client: Die Wiedereinstiegs-Suche arbeitet ALLE Kandidaten ab und
//    räumt Leichen (beendet/ungültig/404) im selben Durchlauf weg;
//    ein beendetes Spiel wird nie als Wiedereinstieg angeboten; das
//    Menü-✕ verlässt auch alle übrigen Altlast-Plätze.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

// --- Boot-Stand: Sicherungsdatei mit Zombie-Tischen füllen, BEVOR
// der Server geladen wird (loadState + Boot-Aufräumer laufen beim
// Require).
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shadowtrick-zombie-'));
const stateFile = path.join(tmpDir, 'tables-state.json');
process.env.PORT = '0';
process.env.SHADOWTRICK_STATE_FILE = stateFile;
process.env.SHADOWTRICK_RANKING_FILE = path.join(tmpDir, 'ranking-state.json');
process.env.SHADOWTRICK_BOT_MS = '120';
process.env.SHADOWTRICK_CARD_PAUSE_MS = '350';
process.env.SHADOWTRICK_TRICK_PAUSE_MS = '650';

const now0 = Date.now();
const seat0 = { seat: 0, claimed: true, isBot: false, isGuest: false, name: 'Dennis',
  profileId: 'p-zombie-test', token: 'tok-boot', tokens: [], hand: [], bid: null, tricks: 0, score: 0 };
const mkTable = (id, phase, ageMs, extra = {}) => ({ id, phase, playerCount: 4, hostSeat: 0,
  lastSeen: now0 - ageMs, _seatSeen: { 0: now0 - ageMs }, players: [seat0],
  version: 1, eventSeq: 0, events: [], trick: [], ...extra });
fs.writeFileSync(stateFile, JSON.stringify([
  mkTable('z-end-alt', 'gameEnd', 20 * 60e3, { endedAt: now0 - 20 * 60e3 }),
  mkTable('z-lobby-alt', 'lobby', 2 * 3600e3),
  mkTable('z-play-alt', 'playing', 2 * 3600e3),
  mkTable('z-lobby-frisch', 'lobby', 0),
  mkTable('z-end-frisch', 'gameEnd', 2 * 60e3, { endedAt: now0 - 2 * 60e3 }),
  { ...mkTable('z-ai-lobby', 'lobby', 2 * 3600e3),
    aiHost: { residentId: 'ai-test', openedAt: now0 - 2 * 3600e3, closesAt: now0 - 2 * 3600e3 + 5 * 60e3 },
    players: [{ seat: 0, claimed: true, isBot: true, aiResident: 'ai-test', name: 'hxze',
      profileId: 'ai-test', token: 'tok-ai', tokens: [], hand: [] }] },
]));

const server = require('../server');
const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

// --- 1) Boot-Aufräumer: Zombies werden gar nicht erst wieder
// angelegt, echte/frische Tische bleiben.
assert.ok(!server._tables.has('z-end-alt'), 'Boot: beendeter Alt-Tisch (20 Min.) wird nicht wiederhergestellt');
assert.ok(!server._tables.has('z-lobby-alt'), 'Boot: Lobby ohne Menschen-Kontakt (2 Std.) wird aufgelöst');
assert.ok(!server._tables.has('z-play-alt'), 'Boot: laufende Partie ohne Menschen (2 Std.) wird geschlossen');
assert.ok(server._tables.has('z-lobby-frisch'), 'Boot: frische Lobby bleibt erhalten');
assert.ok(server._tables.has('z-end-frisch'), 'Boot: frisch beendeter Tisch bleibt (Nachfrist zum Ergebnis ansehen)');
assert.ok(server._tables.has('z-ai-lobby'), 'Boot: Bewohner-Lobby bleibt dem Sozial-Takt-Wachhund überlassen');
console.log('OK Zombie: Boot-Aufräumer trennt Geister von echten Tischen');

(async () => {
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const raw = async (method, p, b) => {
    const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json' },
      body: b === undefined ? undefined : JSON.stringify(b) });
    return { status: r.status, d: await r.json().catch(() => ({})) };
  };
  const post = async (p, b) => { const { status, d } = await raw('POST', p, b);
    assert.strictEqual(status, 200, `${p} → ${status}: ${JSON.stringify(d)}`); return d; };
  const get = async p => { const { status, d } = await raw('GET', p);
    assert.strictEqual(status, 200, `${p} → ${status}`); return d; };

  // --- 2) Sondieren ist keine Anwesenheit: Die Wiedereinstiegs-
  // Suche (probe=1) frischt weder lastSeen noch den Menschen-Kontakt
  // auf – sonst füttert jede Menü-Prüfung den Zombie weiter. Das
  // normale Pollen aus der Spielansicht zählt dagegen als Kontakt.
  {
    const h = await post('/api/tables', { name: 'Probe', profile: { id: 'p-probe-1', name: 'Probe' },
      playerCount: 4, rounds: 8, mode: 'basis' });
    const t = server._tables.get(h.tableId);
    const seen0 = t.lastSeen, contact0 = server._humanContactAt(t);
    await sleep(30);
    await get(`/api/tables/${h.tableId}?token=${h.token}&probe=1`);
    assert.strictEqual(t.lastSeen, seen0, 'Sondieren frischt lastSeen nicht auf');
    assert.strictEqual(server._humanContactAt(t), contact0, 'Sondieren zählt nicht als Menschen-Kontakt');
    await sleep(30);
    await get(`/api/tables/${h.tableId}?token=${h.token}`);
    assert.ok(t.lastSeen > seen0, 'echtes Pollen frischt lastSeen auf');
    assert.ok(server._humanContactAt(t) > contact0, 'echtes Pollen zählt als Menschen-Kontakt');
    console.log('OK Zombie: Sondieren (probe=1) hält keinen Tisch am Leben, Pollen schon');
  }

  // --- 3) Leave hart: Profil-ID gibt den Platz auch bei falschem
  // Token frei; Leave ist idempotent (auch auf weg-Tischen); ohne
  // Token UND ohne Profil wird fremder Platz NICHT freigegeben.
  {
    const prof = id => ({ id, name: 'Spieler ' + id });
    const h = await post('/api/tables', { name: 'Host', profile: prof('p-leave-1'),
      playerCount: 4, rounds: 8, mode: 'basis' });
    const g = await post(`/api/tables/${h.tableId}/join`, { name: 'Gast', profile: prof('p-leave-2') });
    assert.strictEqual(g.seat, 1);
    // Falscher Token + richtige Profil-ID → Platz wird frei.
    const lv = await post(`/api/tables/${h.tableId}/action`,
      { token: 'falscher-token', type: 'leave', profileId: 'p-leave-2' });
    assert.strictEqual(lv.left, true, 'Leave per Profil-ID meldet Erfolg');
    let v = await get(`/api/tables/${h.tableId}?token=${h.token}`);
    assert.strictEqual(v.players[1].claimed, false, 'Platz per Profil-ID freigegeben (Token passte nicht)');
    // Zweites Leave desselben (schon freien) Platzes: harmloses OK.
    const lv2 = await post(`/api/tables/${h.tableId}/action`,
      { token: 'falscher-token', type: 'leave', profileId: 'p-leave-2' });
    assert.strictEqual(lv2.left, true, 'wiederholtes Leave ist idempotent (OK)');
    assert.strictEqual(lv2.noSeat, true, 'zweites Leave meldet ehrlich: kein Platz mehr');
    // Fremder Platz ohne passenden Token/Profil bleibt besetzt.
    const lv3 = await post(`/api/tables/${h.tableId}/action`, { token: 'fremd', type: 'leave' });
    assert.strictEqual(lv3.noSeat, true, 'Leave ohne passenden Zugang meldet noSeat');
    v = await get(`/api/tables/${h.tableId}?token=${h.token}`);
    assert.strictEqual(v.players[0].claimed, true, 'fremder Platz wurde NICHT freigegeben');
    // Leave auf längst weggeräumtem Tisch: 200 statt 404.
    const weg = await raw('POST', '/api/tables/gibts-nicht/action', { token: 'x', type: 'leave' });
    assert.strictEqual(weg.status, 200, 'Leave auf weg-Tisch ist OK statt 404');
    assert.strictEqual(weg.d.alreadyGone, true, 'Leave auf weg-Tisch meldet alreadyGone');
    // Normales Leave per Token löst die Lobby wie bisher auf.
    const lv4 = await post(`/api/tables/${h.tableId}/action`, { token: h.token, type: 'leave' });
    assert.strictEqual(lv4.dissolved, true, 'letzter Mensch verlässt → Tisch aufgelöst');
    assert.ok(!server._tables.has(h.tableId), 'Tisch nach Leave gelöscht');
    console.log('OK Zombie: Leave per Profil-ID, idempotent, fremde Plätze geschützt');
  }

  // --- 4) Erstellen: Wartende eigene Lobby = Wiedereinstieg wie
  // bisher; ein toter Bestandstisch (laufende Phase, seit > 60 Min.
  // kein Mensch) wird verworfen und frisch erstellt; und seit v129
  // (Dennis) ersetzt die Neuanlage auch ein LEBENDIGES eigenes
  // laufendes Spiel – kein Blockieren (400) mehr, Neuanlage gewinnt
  // immer (Solo-Tisch wird gelöscht, bei Mitspielern Ausstieg).
  {
    const prof = id => ({ id, name: 'Spieler ' + id });
    const h = await post('/api/tables', { name: 'Host', profile: prof('p-rejoin-1'),
      playerCount: 4, rounds: 8, mode: 'basis' });
    const again = await post('/api/tables', { name: 'Host', profile: prof('p-rejoin-1'),
      playerCount: 4, rounds: 8, mode: 'basis', rejoinLobby: true });
    assert.strictEqual(again.existing, true, 'wartende Lobby wird als Wiedereinstieg gemeldet');
    assert.strictEqual(again.tableId, h.tableId, 'Wiedereinstieg zeigt auf dieselbe Lobby');

    const z = await post('/api/tables', { name: 'Zombie', profile: prof('p-zombie-1'),
      playerCount: 4, rounds: 8, mode: 'basis' });
    await post(`/api/tables/${z.tableId}/action`, { token: z.token, type: 'start' });
    const zt = server._tables.get(z.tableId);
    assert.notStrictEqual(zt.phase, 'lobby', 'Zombie-Testspiel läuft');
    zt.lastHumanSeen = Date.now() - 70 * 60e3; // seit 70 Min. kein Mensch mehr da
    zt._seatSeen = {};
    zt.lastSeen = Date.now() - 70 * 60e3;
    const fresh = await post('/api/tables', { name: 'Zombie', profile: prof('p-zombie-1'),
      playerCount: 4, rounds: 8, mode: 'basis', rejoinLobby: true });
    assert.ok(fresh.tableId && fresh.tableId !== z.tableId, 'toter Bestandstisch verworfen, frisch erstellt');
    assert.ok(fresh.token, 'frischer Tisch hat einen Zugang');
    assert.ok(!server._tables.has(z.tableId), 'Zombie-Tisch ist gelöscht');

    const live = await post('/api/tables', { name: 'Live', profile: prof('p-live-1'),
      playerCount: 4, rounds: 8, mode: 'basis' });
    await post(`/api/tables/${live.tableId}/action`, { token: live.token, type: 'start' });
    const replaced = await post('/api/tables', { name: 'Live', profile: prof('p-live-1'),
      playerCount: 4, rounds: 8, mode: 'basis', rejoinLobby: true });
    assert.ok(replaced.tableId && replaced.tableId !== live.tableId,
      'Neuanlage ersetzt das lebendige eigene Spiel (v129) statt zu blockieren');
    assert.ok(!server._tables.has(live.tableId), 'Ersetztes Solo-Spiel ist gelöscht');
    console.log('OK Zombie: Erstellen – Lobby-Wiedereinstieg ok, toter Tisch verworfen, Neuanlage ersetzt lebendiges Spiel (v129)');
  }

  // --- 5) Laufender Aufräumer: Verwaiste Lobby fliegt raus,
  // besuchte Partie bleibt; beendeter Tisch nach Nachfrist weg.
  {
    const prof = id => ({ id, name: 'Spieler ' + id });
    const h = await post('/api/tables', { name: 'Alt', profile: prof('p-sweep-1'),
      playerCount: 4, rounds: 8, mode: 'basis' });
    const ht = server._tables.get(h.tableId);
    ht.lastHumanSeen = Date.now() - 50 * 60e3; ht._seatSeen = {}; ht.lastSeen = Date.now() - 50 * 60e3;
    server._sweepZombies();
    assert.ok(!server._tables.has(h.tableId), 'Aufräumer löst verwaiste Lobby (50 Min.) auf');
    const gone = await raw('GET', `/api/tables/${h.tableId}?token=${h.token}`);
    assert.strictEqual(gone.status, 404, 'aufgelöste Lobby ist auch per API weg');

    const live = await post('/api/tables', { name: 'Da', profile: prof('p-sweep-2'),
      playerCount: 4, rounds: 8, mode: 'basis' });
    await post(`/api/tables/${live.tableId}/action`, { token: live.token, type: 'start' });
    await get(`/api/tables/${live.tableId}?token=${live.token}`); // frischer Kontakt
    server._sweepZombies();
    assert.ok(server._tables.has(live.tableId), 'besuchte laufende Partie bleibt unangetastet');

    server._tables.set('hand-end-alt', { id: 'hand-end-alt', phase: 'gameEnd',
      endedAt: Date.now() - 16 * 60e3, lastSeen: Date.now() - 16 * 60e3, players: [], _seatSeen: {} });
    server._tables.set('hand-end-frisch', { id: 'hand-end-frisch', phase: 'gameEnd',
      endedAt: Date.now() - 2 * 60e3, lastSeen: Date.now() - 2 * 60e3, players: [], _seatSeen: {} });
    server._sweepZombies();
    assert.ok(!server._tables.has('hand-end-alt'), 'beendeter Tisch nach Nachfrist (16 Min.) gelöscht');
    assert.ok(server._tables.has('hand-end-frisch'), 'frisch beendeter Tisch bleibt (Ergebnis ansehen)');
    server._tables.delete('hand-end-frisch');
    console.log('OK Zombie: Laufender Aufräumer – verwaisst fliegt, besucht bleibt');
  }

  // --- 6) Client: Wiedereinstiegs-Suche räumt Leichen im selben
  // Durchlauf weg und bietet nur echte, betretbare Tische an.
  {
    const graceSrc = appJs.match(/const GONE_GRACE_MS[\s\S]*?function pollGoneDecision[\s\S]*?\n\}/)[0];
    const rejoinSrc = appJs.match(/let rejoinCand = null;[\s\S]*?function wireRejoinButton\(cand, s\) \{[\s\S]*?\n\}/)[0];
    const mkEl = () => ({ textContent: '', onclick: null,
      classList: { _s: new Set(['hidden']),
        add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
        toggle(c, f) { if (f) this._s.add(c); else this._s.delete(c); },
        contains(c) { return this._s.has(c); } } });
    const flush = () => new Promise(r => setImmediate(r));
    const buildCtx = (seats, apiImpl) => {
      const els = { '#rejoin': mkEl(), '#rejoin-row': mkEl(), '#rejoin-hint': mkEl(), '#rejoin-leave': mkEl() };
      const calls = { cleared: [], saved: [] };
      const ctx = {
        $: sel => els[sel] || null,
        setInterval: () => 1, clearInterval: () => {},
        api: p => apiImpl(p),
        savedSeats: () => seats.slice(),
        clearSeat: id => { calls.cleared.push(id); const i = seats.findIndex(c => c.tableId === id); if (i >= 0) seats.splice(i, 1); },
        saveSeat: (id, tok) => calls.saved.push([id, tok]),
        setConnLost: () => {}, displayName: p => p.name,
        pushBackGuard: () => {}, startPolling: () => {}, confirmLeaveSavedGame: () => {},
        tableGoneHint: false, lastServerOkAt: 0,
        tableId: null, token: null, state: null, lastVersion: -1,
        eventsReady: false, shownEvents: new Set(),
      };
      vm.runInNewContext(graceSrc + '\n' + rejoinSrc +
        '; this.check = checkSavedTable; this.attempt = rejoinAttempt; this.noteTable = noteSessionTable;' +
        ' this.state2 = () => ({ search: rejoinSearch });', ctx);
      return { ctx, els, calls };
    };
    const viewFor = (phase, name) => ({ mySeat: 0, phase, players: [{ name, claimed: true }] });

    // 6a) Beendetes Spiel + echte Lobby: Die Leiche wird verworfen,
    // die Lobby angeboten – der Geist taucht nicht wieder auf.
    {
      const seats = [{ tableId: 't-ende', token: 'tok-ende' }, { tableId: 't-lobby', token: 'tok-lobby' }];
      const impl = async p => p.includes('t-ende') ? viewFor('gameEnd', 'Dennis') : viewFor('lobby', 'Dennis');
      const { ctx, els, calls } = buildCtx(seats, impl);
      await ctx.check(); await flush(); await flush();
      assert.deepStrictEqual(calls.cleared, ['t-ende'], 'beendeter Tisch wird als Kandidat verworfen');
      assert.deepStrictEqual(seats.map(c => c.tableId), ['t-lobby'], 'nur der echte Kandidat bleibt gespeichert');
      assert.strictEqual(els['#rejoin-row'].classList.contains('hidden'), false, 'echte Lobby wird angeboten');
      assert.ok(ctx.state2().search && ctx.state2().search.done === 'found', 'Suche endet mit Fund (Lobby)');
      console.log('OK Zombie: Client bietet beendetes Spiel nicht mehr an, echte Lobby schon');
    }
    // 6b) Mehrere Leichen + ein echter Tisch: Nach EINEM Durchlauf
    // bleibt höchstens der echte Kandidat (kein Whack-a-Mole mehr).
    {
      const seats = [{ tableId: 't-echt', token: 'tok-echt' },
        { tableId: 't-404', token: 'tok-404' }, { tableId: 't-leer', token: 'tok-leer' }];
      const impl = async p => {
        if (p.includes('t-404')) { const e = new Error('nicht gefunden'); e.status = 404; throw e; }
        if (p.includes('t-leer')) return { mySeat: null, phase: 'lobby', players: [] };
        return viewFor('bidding', 'Dennis');
      };
      const { ctx, calls } = buildCtx(seats, impl);
      await ctx.check(); await flush(); await flush();
      assert.deepStrictEqual(seats.map(c => c.tableId), ['t-echt'],
        'nach der Prüfung bleibt nur der echte Kandidat (404- und Leer-Leichen weg)');
      assert.ok(calls.cleared.includes('t-404') && calls.cleared.includes('t-leer'),
        'beide Leichen im selben Durchlauf geräumt');
      assert.ok(ctx.state2().search && ctx.state2().search.done === 'found', 'echter Tisch gefunden');
      console.log('OK Zombie: Client räumt alle Token-Leichen in einem Durchlauf weg');
    }
    // 6c) Ein in dieser Sitzung nur ANGESEHENES beendetes Spiel wird
    // nicht als „bekannt vorhanden“ angeboten.
    {
      const seats = [{ tableId: 't-vorbei', token: 'tok-vorbei' }];
      let apiCalls = 0;
      const impl = async () => { apiCalls++; throw new Error('Netzfehler'); };
      const { ctx } = buildCtx(seats, impl);
      ctx.noteTable('t-vorbei', viewFor('gameEnd', 'Dennis'));
      await ctx.check(); await flush();
      assert.ok(ctx.state2().search && !ctx.state2().search.done,
        'beendetes Spiel gilt nicht als bestätigt – normale Suche läuft');
      assert.ok(apiCalls > 0, 'es wird wirklich gesucht statt die Leiche anzubieten');
      console.log('OK Zombie: Angesehenes Ergebnis wird nicht als Wiedereinstieg angeboten');
    }
  }

  // --- 7) Client: Das Menü-✕ verlässt auch alle übrigen gespeicher-
  // ten Altlast-Plätze (serverseitig Leave + lokal löschen).
  {
    const src = appJs.match(/function confirmLeaveSavedGame\(cand\) \{[\s\S]*?\n\}/)[0];
    const seats = [{ tableId: 't-a', token: 'tok-a' }, { tableId: 't-b', token: 'tok-b' }, { tableId: 't-c', token: 'tok-c' }];
    const posts = [];
    const els = {};
    const mkEl = () => ({ textContent: '', onclick: null,
      classList: { add() {}, remove() {}, contains: () => true } });
    const ctx = {
      $: sel => (els[sel] = els[sel] || mkEl()),
      modal: () => {}, closeModal: () => {},
      post: async (p, b) => { posts.push([p, b]); return {}; },
      savedSeats: () => seats.slice(),
      clearSeat: id => { const i = seats.findIndex(c => c.tableId === id); if (i >= 0) seats.splice(i, 1); },
      myProfileId: () => 'p-denise-test',
      rejoinCand: { tableId: 't-a' },
    };
    vm.runInNewContext(src + '; this.confirm = confirmLeaveSavedGame;', ctx);
    ctx.confirm({ tableId: 't-a', token: 'tok-a' });
    assert.ok(els['#rejoin-leave-yes'].onclick, 'Bestätigungs-Knopf verdrahtet');
    await els['#rejoin-leave-yes'].onclick();
    assert.deepStrictEqual(posts.map(x => x[0]),
      ['/api/tables/t-a/action', '/api/tables/t-b/action', '/api/tables/t-c/action'],
      'Leave geht an den gewählten Tisch UND alle Altlasten');
    assert.ok(posts.every(x => x[1].type === 'leave' && x[1].profileId === 'p-denise-test'),
      'jedes Leave trägt Typ + Profil-ID');
    assert.strictEqual(seats.length, 0, 'alle gespeicherten Plätze lokal gelöscht');
    console.log('OK Zombie: Menü-✕ verlässt gewählten Tisch und alle Altlasten');
  }

  server.close();
  console.log('OK Zombie: alle Prüfungen bestanden');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
