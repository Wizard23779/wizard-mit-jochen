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
    assert.ok(/^[A-ZÄÖÜ][a-zäöü]+ [A-Z]\.$/.test(p.name),
      'normaler Name mit Nachnamen-Anfangsbuchstabe: ' + p.name);
    assert.ok(E.AVATARS.includes(p.avatar), 'normales Profil-Avatar: ' + p.avatar);
    assert.ok(p.id.startsWith('ai-'), 'stabile KI-ID: ' + p.id);
    assert.deepStrictEqual(p.categories, {}, 'KI startet ohne Menschen-Kategorien');
    assert.strictEqual(p.ladder.games, 0, 'KI startet ohne Liga-Spiele');
  }
  const names = residents.map(p => p.name);
  for (const n of ['Leon K.', 'Mia S.', 'Emma L.', 'Finn B.', 'Jonas W.', 'Lea H.', 'Marie P.'])
    assert.ok(names.includes(n), 'junger Normalname vorhanden: ' + n);
  // Nach einem Komplett-Reset (frischer Store) entstehen sie neu.
  const fresh = R.emptyStore();
  R.seedAiResidents(fresh);
  assert.strictEqual(R.aiProfiles(fresh).length, 14, 'nach Reset neu geseedet');
  console.log('OK KI-Welt: Seeden, normale junge Namen, ai-Markierung, Reset-Neuanlage');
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
  } finally {
    server.close();
  }
})().then(() => console.log('OK KI-Welt: alle Prüfungen bestanden'))
  .catch(e => { console.error(e); process.exit(1); });
