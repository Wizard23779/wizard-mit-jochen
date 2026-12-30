'use strict';
// Lebendige Welt: Stamm-KI-Spieler mit normalen, jungen Namen haben
// persistente Profile (ai: true), sind zeitweise online und spielen
// untereinander – aber nie in der Menschen-Liga/Tages-Rangliste,
// keine Freundschaftsanfragen und keine DMs mit ihnen.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shadowtrick-ai-'));
process.env.PORT = '0';
process.env.SHADOWTRICK_RANKING_FILE = path.join(tmp, 'ranking.json');
process.env.SHADOWTRICK_STATE_FILE = path.join(tmp, 'tables.json');

const R = require('../ranking');
const E = require('../engine');

// Deterministischer Zufall für reproduzierbare Simulation.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// --- Seeden: 14 Bewohner, normale junge Namen, ai-Markierung ---
{
  const store = R.emptyStore();
  assert.strictEqual(R.aiProfiles(store).length, 0, 'frischer Store ohne KI');
  const created = R.seedAiResidents(store);
  assert.strictEqual(created, 14, '14 KI-Bewohner angelegt');
  assert.strictEqual(R.seedAiResidents(store), 0, 'Seeden ist idempotent');
  const residents = R.aiProfiles(store);
  assert.strictEqual(residents.length, 14, '14 KI-Profile im Store');
  const fantasyNames = new Set(E.BOT_PROFILES.map(b => b.name));
  for (const p of residents) {
    assert.strictEqual(p.ai, true, 'KI-Profil ist als ai markiert: ' + p.id);
    assert.ok(!fantasyNames.has(p.name), 'kein Fantasy-Name aus dem Bot-Pool: ' + p.name);
    assert.ok(/^[A-ZÄÖÜ][a-zäöü]+$/.test(p.name),
      'reiner Vorname ohne Nachnamen-Anfangsbuchstabe: ' + p.name);
    assert.ok(E.AVATARS.includes(p.avatar), 'normales Profil-Avatar: ' + p.avatar);
    assert.ok(p.id.startsWith('ai-'), 'stabile KI-ID: ' + p.id);
    assert.deepStrictEqual(p.categories, {}, 'KI startet ohne Menschen-Kategorien');
    assert.strictEqual(p.ladder.games, 0, 'KI startet ohne Liga-Spiele');
  }
  const names = residents.map(p => p.name);
  for (const n of ['Leon', 'Lukas', 'Mia', 'Emma', 'Finn', 'Hanna', 'Jonas', 'Lea', 'Tim', 'Laura', 'Max', 'Sophie', 'Elias', 'Marie'])
    assert.ok(names.includes(n), 'junger Normalname vorhanden: ' + n);
  // Nach einem Komplett-Reset (frischer Store) entstehen sie neu.
  const fresh = R.emptyStore();
  R.seedAiResidents(fresh);
  assert.strictEqual(R.aiProfiles(fresh).length, 14, 'nach Reset neu geseedet');
  console.log('OK KI-Welt: Seeden, normale junge Namen, ai-Markierung, Reset-Neuanlage');
}

// --- Umbenennung: Live-Bestand mit alten Namen („Leon K.“) wird über
// die stabile KI-ID auf reine Vornamen umbenannt, Stats bleiben ---
{
  const store = R.emptyStore();
  R.seedAiResidents(store);
  // Live-Altbestand simulieren: Namen auf die alte Form mit
  // Nachnamen-Anfangsbuchstabe zurücksetzen und Fortschritt anlegen.
  const altNamen = { 'ai-leon-k': 'Leon K.', 'ai-lukas-m': 'Lukas M.', 'ai-mia-s': 'Mia S.',
    'ai-emma-l': 'Emma L.', 'ai-finn-b': 'Finn B.', 'ai-hanna-r': 'Hanna R.',
    'ai-jonas-w': 'Jonas W.', 'ai-lea-h': 'Lea H.', 'ai-tim-g': 'Tim G.',
    'ai-laura-n': 'Laura N.', 'ai-max-f': 'Max F.', 'ai-sophie-a': 'Sophie A.',
    'ai-elias-d': 'Elias D.', 'ai-marie-p': 'Marie P.' };
  for (const p of R.aiProfiles(store)) p.name = altNamen[p.id];
  const leon = store.players['ai-leon-k'];
  leon.xp = 250;
  leon.aiStats.games = 7; leon.aiStats.wins = 3; leon.aiStats.points = 180;
  const created = R.seedAiResidents(store);
  assert.strictEqual(created, 0, 'Umbenennung legt keine neuen Profile an');
  assert.strictEqual(R.aiProfiles(store).length, 14, 'weiterhin genau 14 KI-Profile (keine Duplikate)');
  for (const p of R.aiProfiles(store))
    assert.ok(/^[A-ZÄÖÜ][a-zäöü]+$/.test(p.name), 'nach Seed reiner Vorname: ' + p.name);
  assert.strictEqual(store.players['ai-leon-k'].name, 'Leon', 'Bestand wurde umbenannt');
  assert.strictEqual(store.players['ai-leon-k'].xp, 250, 'EP bleibt bei Umbenennung erhalten');
  assert.strictEqual(store.players['ai-leon-k'].aiStats.games, 7, 'KI-Spiele bleiben erhalten');
  assert.strictEqual(store.players['ai-leon-k'].aiStats.wins, 3, 'KI-Siege bleiben erhalten');
  assert.strictEqual(store.players['ai-marie-p'].name, 'Marie', 'auch letzter Bestand umbenannt');
  console.log('OK KI-Welt: Umbenennung des Bestands über stabile IDs, Statistiken bleiben');
}

// --- Online-Simulation: plausibler Wechsel im Band 2–8 ---
{
  const store = R.emptyStore();
  R.seedAiResidents(store);
  const rand = mulberry32(42);
  let sawChange = false;
  for (let i = 0; i < 30; i++) {
    const before = R.aiOnlineIds(store).join(',');
    R.aiRotateOnline(store, rand);
    const ids = R.aiOnlineIds(store);
    assert.ok(ids.length >= 2 && ids.length <= 8,
      'Online-Zahl im plausiblen Band: ' + ids.length);
    if (ids.join(',') !== before) sawChange = true;
    for (const id of ids) {
      assert.strictEqual(R.aiIsOnline(store, id), true, 'aiIsOnline stimmt: ' + id);
      assert.strictEqual(R.publicProfile(store, id).online, true,
        'Profil zeigt online: ' + id);
    }
  }
  assert.ok(sawChange, 'Online-Besetzung wechselt über die Takte');
  console.log('OK KI-Welt: Online-Rotation wechselt plausibel (Band 2–8)');
}

// --- Simulierte Spiele: nur KI-Statistiken wachsen ---
{
  const store = R.emptyStore();
  R.seedAiResidents(store);
  const human = R.upsertProfile(store, { id: 'mensch-1', name: 'Dennis', avatar: 'rot-zauberer' });
  human.xp = 500;
  const humanBefore = JSON.stringify({ xp: human.xp, ladder: human.ladder, categories: human.categories });
  const rand = mulberry32(7);
  let totalGames = 0;
  for (let i = 0; i < 12; i++) {
    const m = R.aiSimulateMatch(store, rand);
    assert.ok(m && m.players.length >= 3 && m.players.length <= 6, 'Partie mit 3–6 KI-Spielern');
    totalGames += m.players.length;
  }
  const played = R.aiProfiles(store).reduce((s, p) => s + p.aiStats.games, 0);
  assert.strictEqual(played, totalGames, 'aiStats zählen alle Teilnahmen');
  assert.ok(R.aiProfiles(store).some(p => p.aiStats.wins > 0), 'es gibt KI-Siege');
  assert.ok(R.aiProfiles(store).some(p => p.xp > 0), 'KI sammeln EP/Level');
  for (const p of R.aiProfiles(store)) {
    assert.strictEqual(p.ladder.games, 0, 'KI spielt keine Liga: ' + p.name);
    assert.deepStrictEqual(p.categories, {}, 'KI hat keine Menschen-Kategorien: ' + p.name);
  }
  const humanAfter = JSON.stringify({ xp: human.xp, ladder: human.ladder, categories: human.categories });
  assert.strictEqual(humanAfter, humanBefore, 'echtes Profil bleibt unverändert');
  assert.deepStrictEqual(store.daily, {}, 'keine Tages-Wertung durch KI-Spiele');
  console.log('OK KI-Welt: simulierte Spiele verändern nur KI-Statistiken');
}

// --- Abgrenzung: keine Liga-/Tages-Rangliste, keine Anfragen/DMs ---
{
  const store = R.emptyStore();
  R.seedAiResidents(store);
  const rand = mulberry32(99);
  for (let i = 0; i < 5; i++) R.aiSimulateMatch(store, rand);
  const ai = R.aiProfiles(store)[0];
  // Selbst mit (künstlich) gesetzten Liga-/Kategorie-/Tages-Werten
  // darf kein KI-Profil in den Menschen-Listen auftauchen.
  ai.ladder.games = 3; ai.ladder.points = 90;
  ai.categories.online = { points: 500, games: 3, wins: 3, bestStreak: 3, streak: 3 };
  const today = R.berlinDateKey();
  store.daily[today] = { [ai.id]: { profileId: ai.id, score: 999, games: 1, at: Date.now() } };
  const board = R.leaderboard(store);
  assert.ok(!board.lists.ladder.some(r => r.id === ai.id), 'KI nicht in der Online-Liga');
  for (const cat of Object.keys(R.CATEGORIES))
    assert.ok(!board.lists[cat].some(r => r.id === ai.id), 'KI nicht in Liste ' + cat);
  assert.ok(!R.dailyLeaderboard(store, today).list.some(r => r.id === ai.id),
    'KI nicht in der Tages-Rangliste');

  const human = R.upsertProfile(store, { id: 'mensch-2', name: 'Sophia', avatar: 'blau-zauberer' });
  const out = R.requestFriend(store, human.id, ai.id);
  assert.strictEqual(out.ok, false, 'Anfrage an KI abgelehnt');
  assert.strictEqual(R.requestFriend(store, ai.id, human.id).ok, false, 'Anfrage von KI abgelehnt');
  assert.strictEqual(R.friendState(store, human.id, ai.id), 'none', 'kein Freundschafts-Status mit KI');
  assert.strictEqual((store.friendRequests || []).length, 0, 'keine offene Anfrage gespeichert');
  assert.throws(() => R.sendDm(store, { id: human.id, name: 'Sophia' }, ai.id, 'Hallo'),
    /keine Nachrichten/, 'DM an KI wirft');
  assert.strictEqual(R.dmThread(store, human.id, ai.id).canWrite, false, 'DM-Schreiben an KI gesperrt');
  // In der Spielersuche sind KI-Profile sichtbar (mit ai-Kennzeichen).
  const data = R.friendsData(store, human.id, '');
  const cand = data.candidates.find(c => c.id === ai.id);
  assert.ok(cand && cand.ai === true, 'KI in der Suche sichtbar und markiert');
  // Normale Freundschaft unter Menschen geht weiterhin.
  const human2 = R.upsertProfile(store, { id: 'mensch-3', name: 'Max', avatar: 'gruen-zauberer' });
  assert.strictEqual(R.requestFriend(store, human.id, human2.id).ok, true,
    'Anfrage zwischen Menschen weiterhin möglich');
  console.log('OK KI-Welt: keine Liga/Tages-Liste, keine Anfragen/DMs an KI');
}

// --- Client: keine Freundschafts-Buttons bei KI-Profilen ---
{
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const fn = appJs.slice(appJs.indexOf('function friendButtons'));
  assert.ok(fn.slice(0, 400).includes('p.ai'), 'friendButtons blendet KI-Aktionen aus');
  console.log('OK KI-Welt: Client zeigt bei KI-Profilen keine Anfragen-Buttons');
}

// --- Client: Bewohner ohne BOT-Vermerk, offene Liste zählt besetzt ---
{
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // Jede BOT-Markierung muss für Bewohner (aiResident) ausgenommen sein.
  assert.ok(!appJs.includes("isBot?' <span class=\"chip\">BOT</span>'"),
    'kein ungeschütztes BOT-Badge (playerBox/Punktetabelle)');
  assert.ok(!appJs.includes("isBot ? '<span class=\"chip\">BOT</span>'"),
    'kein ungeschütztes BOT-Badge (badge)');
  assert.ok(!appJs.includes("r.isBot?' <span class=\"chip\">BOT</span>'"),
    'kein ungeschütztes BOT-Badge (Verlauf)');
  assert.ok(appJs.includes("p.isBot && !p.aiResident ? '<span class=\"chip\">BOT</span>'"),
    'badge: BOT nur für Nicht-Bewohner');
  assert.ok(appJs.includes("(p.isBot && !p.aiResident) ? 'Bot'"),
    'Lobby-Unterzeile „Bot“ nur für Nicht-Bewohner');
  assert.ok(appJs.includes('g.occupied ?? (g.playerCount - g.freeSeats)'),
    'offene Liste zeigt die besetzten Plätze inkl. Gastgeber');
  console.log('OK KI-Welt: Client rendert Bewohner ohne BOT-Abzeichen/„Bot“-Zeile, Liste zählt besetzt korrekt');
}

// --- HTTP: Lobby zählt KI-Bewohner als online mit ---
(async () => {
  const server = require('../server');
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const ranking = server._ranking();
    const tick = server._aiWorldTick(mulberry32(5));
    assert.ok(tick.created >= 14 || R.aiProfiles(ranking).length === 14, 'Server-Takt seedet KI-Bewohner');
    const onlineCount = R.aiOnlineIds(ranking).length;
    assert.ok(onlineCount >= 2, 'nach dem Takt sind KI-Bewohner online');
    const res = await fetch(base + '/api/lobby');
    assert.strictEqual(res.status, 200, 'Lobby antwortet');
    const data = await res.json();
    assert.strictEqual(data.onlinePlayers, onlineCount,
      'Online-Anzeige zählt KI-Bewohner mit: ' + data.onlinePlayers);
    const aiInList = (data.profiles || []).filter(p => p.ai);
    assert.strictEqual(aiInList.length, 14, 'Alle Profile enthält die KI-Bewohner');
    assert.ok(aiInList.filter(p => p.online).length === onlineCount, 'Online-Status in der Liste stimmt');
    assert.ok((data.onlinePeople || []).some(p => p.ai), 'KI-Bewohner in „Gerade online“');
    console.log('OK KI-Welt: Lobby-Online-Anzeige inklusive KI-Bewohner');

    // --- KI-Lobbys: Bewohner als Gastgeber + Beitritte (Dennis) ---
    const post = async (p, b) => { const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, data: await r.json() }; };
    const zero = () => 0; // deterministisch: kleinste Zufallswerte
    const now0 = Date.now();
    // Ein Bewohner eröffnet eine offene Lobby (sichtbar wie eine Menschen-Lobby).
    const step1 = server._aiSocialStep(zero, now0);
    assert.ok(step1.hosted, 'KI-Lobby wurde eröffnet');
    const aiLobby = server._tables.get(step1.hosted);
    assert.ok(aiLobby && aiLobby.aiHost && aiLobby.phase === 'lobby', 'KI-Lobby wartet offen');
    const hostSeat = aiLobby.players[0];
    assert.ok(hostSeat.aiResident && hostSeat.isBot && hostSeat.claimed, 'Bewohner sitzt als Gastgeber');
    assert.strictEqual(hostSeat.name, ranking.players[hostSeat.aiResident].name, 'Gastgeber-Name = Bewohner-Profil');
    assert.ok(server._openGames().some(g => g.tableId === aiLobby.id && g.hostName === hostSeat.name),
      'KI-Lobby steht in der offenen Liste');
    // Sitz-Zählung der offenen Liste: Der Bewohner-Gastgeber besetzt
    // selbst Platz 1 – besetzt + frei muss die Gesamtzahl ergeben.
    const ogAi = server._openGames().find(g => g.tableId === aiLobby.id);
    assert.strictEqual(ogAi.occupied, 1, 'KI-Lobby: Gastgeber-Sitz zählt als besetzt');
    assert.strictEqual(ogAi.freeSeats, ogAi.playerCount - 1, 'KI-Lobby: freie Plätze = gesamt − 1');
    assert.strictEqual(ogAi.occupied + ogAi.freeSeats, ogAi.playerCount,
      'KI-Lobby: besetzt + frei = Plätze gesamt');
    // Immer nur eine KI-Lobby gleichzeitig.
    server._aiSocialStep(zero, now0 + 1000);
    assert.strictEqual([...server._tables.values()].filter(t => t.aiHost && t.phase === 'lobby').length, 1,
      'nur eine KI-Lobby gleichzeitig');
    // Ohne Beitritt löst sie sich nach dem Wartefenster auf (rand 0 → 3 Min).
    const step2 = server._aiSocialStep(zero, now0 + 3 * 60e3 + 1000);
    assert.ok(step2.dissolved.includes(aiLobby.id), 'KI-Lobby löst sich ohne Beitritt auf');
    assert.ok(!server._tables.has(aiLobby.id), 'KI-Lobby ist nach dem Fenster weg');

    // Neue Lobby: Mensch tritt bei → der Bewohner startet selbst.
    const now1 = now0 + 10 * 60e3;
    const step3 = server._aiSocialStep(zero, now1);
    assert.ok(step3.hosted, 'zweite KI-Lobby eröffnet');
    const aiLobby2 = server._tables.get(step3.hosted);
    const humanProf = { id: 'ki-gast-1', name: 'Gastmensch', avatar: 'rot-zauberer', title: 'Schattenwanderer', color: '#e6c877', cardBack: 'standard' };
    await post('/api/profile', { create: true, profile: humanProf });
    const joined = await post(`/api/tables/${aiLobby2.id}/join`, { name: 'Gastmensch', profile: humanProf });
    assert.strictEqual(joined.status, 200, 'Mensch kann der KI-Lobby beitreten');
    // Nach dem Beitritt: 2 besetzt, Rest frei (Summenprobe).
    const ogAi2 = server._openGames().find(g => g.tableId === aiLobby2.id);
    assert.strictEqual(ogAi2.occupied, 2, 'KI-Lobby nach Beitritt: 2 besetzt');
    assert.strictEqual(ogAi2.occupied + ogAi2.freeSeats, ogAi2.playerCount,
      'KI-Lobby nach Beitritt: besetzt + frei = Plätze gesamt');
    // Lobby-Ansicht: Der Bewohner-Sitz trägt seine Profil-Daten
    // (Level/Punkte/Liga) wie ein echtes Profil – Grundlage dafür,
    // dass der Client ihn ohne BOT-Vermerk rendert.
    const lobbyView = await (await fetch(base + `/api/tables/${aiLobby2.id}?token=${joined.data.token}`)).json();
    const resLobbySeat = lobbyView.players.find(p => p.aiResident);
    assert.ok(resLobbySeat, 'Bewohner-Sitz in der Lobby-Ansicht vorhanden');
    assert.ok(Number.isFinite(resLobbySeat.level) && resLobbySeat.level >= 1,
      'Bewohner zeigt Level wie ein Profil: ' + resLobbySeat.level);
    assert.ok(Number.isFinite(resLobbySeat.ladderPoints),
      'Bewohner zeigt Liga-Punkte wie ein Profil');
    assert.ok(resLobbySeat.league && resLobbySeat.league.label,
      'Bewohner zeigt Liga wie ein Profil');
    server._aiSocialStep(zero, now1 + 1000); // setzt nur die Start-Verzögerung (rand 0 → 10 s)
    assert.strictEqual(aiLobby2.phase, 'lobby', 'Spiel startet nicht sofort beim Beitritt');
    const step4 = server._aiSocialStep(zero, now1 + 1000 + 10e3 + 1);
    assert.ok(step4.started.includes(aiLobby2.id), 'KI-Gastgeber startet das Spiel von selbst');
    assert.notStrictEqual(aiLobby2.phase, 'lobby', 'Spiel läuft nach dem KI-Start');
    const resSeat = aiLobby2.players.find(p => p.aiResident);
    assert.ok(resSeat && resSeat.isBot && resSeat.name === ranking.players[resSeat.aiResident].name,
      'Bewohner spielt mit seiner Identität am Tisch');
    // Tisch-Ansicht: Bewohner mit Profil-Zeile (Level/Punkte/Liga),
    // Füll-Bot als Gegenprobe ohne Profil-Daten (bleibt BOT).
    const gameView = await (await fetch(base + `/api/tables/${aiLobby2.id}?token=${joined.data.token}`)).json();
    const resView = gameView.players.find(p => p.aiResident);
    assert.ok(resView && resView.isBot, 'Bewohner bleibt intern Bot (Wertung)');
    assert.ok(Number.isFinite(resView.level) && resView.level >= 1
      && Number.isFinite(resView.ladderPoints) && resView.league && resView.league.label,
      'Bewohner-Sitz am Tisch trägt Profil-Zeile (Level/Punkte/Liga)');
    const fillBot = gameView.players.find(p => p.isBot && !p.aiResident);
    assert.ok(fillBot, 'Füll-Bot am Tisch vorhanden');
    assert.strictEqual(fillBot.level, null, 'Füll-Bot ohne Level (Gegenprobe)');
    assert.strictEqual(fillBot.ladderPoints, null, 'Füll-Bot ohne Liga-Punkte (Gegenprobe)');
    console.log('OK KI-Welt: Bewohner-Sitz ohne BOT-Vermerk-Daten, mit Profil-Zeile; Füll-Bot unverändert');
    const resProf = ranking.players[resSeat.aiResident];
    assert.strictEqual(resProf.ladder.games, 0, 'Bewohner ohne Liga-Spiele');
    assert.deepStrictEqual(resProf.categories, {}, 'Bewohner ohne Menschen-Kategorien');
    assert.ok(!Object.values(ranking.daily || {}).some(d => d[resSeat.aiResident]),
      'kein Tages-Eintrag für den Bewohner');
    assert.ok(R.categoryOf(aiLobby2).startsWith('bots-'),
      'Partie zählt für den Menschen als Bot-Partie: ' + R.categoryOf(aiLobby2));
    console.log('OK KI-Welt: Bewohner-Lobby öffnet, wartet, startet bei Beitritt, löst sich sonst auf');

    // Beitritte: Bewohner treten echten offenen Lobbys verzögert bei (max. 2).
    const hostProf2 = { id: 'ki-gast-2', name: 'EchterGastgeber', avatar: 'blau-zauberer', title: 'Schattenwanderer', color: '#7a9cc6', cardBack: 'standard' };
    await post('/api/profile', { create: true, profile: hostProf2 });
    const created = await post('/api/tables', { name: 'EchterGastgeber', profile: hostProf2, playerCount: 5, rounds: 5, mode: 'basis' });
    assert.strictEqual(created.status, 200, 'echte Lobby erstellt');
    const humanLobby = server._tables.get(created.data.tableId);
    // Sitz-Zählung auch bei menschen-gehosteter Lobby (gleiche Logik).
    const ogHuman = server._openGames().find(g => g.tableId === humanLobby.id);
    assert.strictEqual(ogHuman.occupied, 1, 'Menschen-Lobby: Gastgeber besetzt Platz 1');
    assert.strictEqual(ogHuman.freeSeats, 4, 'Menschen-Lobby: 4 von 5 frei');
    assert.strictEqual(ogHuman.occupied + ogHuman.freeSeats, ogHuman.playerCount,
      'Menschen-Lobby: besetzt + frei = Plätze gesamt');
    const now2 = Date.now();
    server._aiSocialStep(zero, now2); // plant den Beitritt (rand 0 → +20 s)
    assert.strictEqual(humanLobby.players.filter(p => p.aiResident).length, 0, 'kein sofortiger Beitritt');
    server._aiSocialStep(zero, now2 + 19e3);
    assert.strictEqual(humanLobby.players.filter(p => p.aiResident).length, 0, 'Beitritt erst nach der Verzögerung');
    const stepJ = server._aiSocialStep(zero, now2 + 21e3);
    assert.strictEqual(stepJ.joined.filter(j => j.tableId === humanLobby.id).length, 1, 'Bewohner tritt verzögert bei');
    const joinedSeat = humanLobby.players.find(p => p.aiResident);
    assert.ok(joinedSeat.isBot && joinedSeat.name === ranking.players[joinedSeat.aiResident].name,
      'Bewohner sitzt mit seiner Identität in der echten Lobby');
    server._aiSocialStep(zero, now2 + 21e3 + 31e3);
    assert.strictEqual(humanLobby.players.filter(p => p.aiResident).length, 2, 'zweiter Bewohner tritt später bei');
    // Mit zwei Bewohnern in der Menschen-Lobby: 3 besetzt · 2 frei.
    const ogHuman2 = server._openGames().find(g => g.tableId === humanLobby.id);
    assert.strictEqual(ogHuman2.occupied, 3, 'Menschen-Lobby mit Bewohnern: 3 besetzt');
    assert.strictEqual(ogHuman2.freeSeats, 2, 'Menschen-Lobby mit Bewohnern: 2 frei');
    assert.strictEqual(ogHuman2.occupied + ogHuman2.freeSeats, ogHuman2.playerCount,
      'Menschen-Lobby mit Bewohnern: besetzt + frei = Plätze gesamt');
    console.log('OK KI-Welt: Sitz-Zählung der offenen Liste (besetzt inkl. Gastgeber, Summenprobe)');
    server._aiSocialStep(zero, now2 + 21e3 + 200e3);
    assert.strictEqual(humanLobby.players.filter(p => p.aiResident).length, 2, 'höchstens 2 Bewohner je Lobby');
    const started = await post(`/api/tables/${humanLobby.id}/action`, { token: created.data.token, type: 'start' });
    assert.strictEqual(started.status, 200, 'Gastgeber startet mit Bewohnern am Tisch');
    assert.notStrictEqual(humanLobby.phase, 'lobby', 'Spiel mit Bewohnern läuft');
    assert.ok(R.categoryOf(humanLobby).startsWith('bots-'), 'auch hier Bot-Partie für den Menschen');
    console.log('OK KI-Welt: Bewohner treten echten Lobbys verzögert bei (max. 2), Spielstart funktioniert');
  } finally {
    server.close();
  }
})().then(() => console.log('OK KI-Welt: alle Prüfungen bestanden'))
  .catch(e => { console.error(e); process.exit(1); });
