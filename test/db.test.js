'use strict';
// DB-Schicht-Test (Neon Postgres) mit Stub statt echter Datenbank:
// Das Fake-SQL bildet die Key/Value-Tabelle in einer Map nach, die
// über mehrere Server-"Prozesse" (erneutes require) hinweg bestehen
// bleibt – so lassen sich Migration (einmalig), Laden/Speichern und
// das Neustart-Szenario ohne Datenverlust prüfen, ohne dass ein
// echtes Neon-Konto nötig ist. Ohne DATABASE_URL bleibt der
// Datei-Fallback unverändert (die übrigen Testdateien decken ihn ab).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// --- Fake-SQL: Tagged Template wie der Neon-Treiber ---
function makeFakeSql(backing) {
  return (strings, ...values) => {
    const text = strings.join(' ? ');
    if (/CREATE TABLE/i.test(text)) return Promise.resolve([]);
    if (/SELECT doc/i.test(text)) {
      if (!backing.has(values[0])) return Promise.resolve([]);
      // Neon liefert JSONB bereits geparst als Objekt zurück.
      return Promise.resolve([{ doc: JSON.parse(backing.get(values[0])) }]);
    }
    if (/INSERT INTO/i.test(text)) {
      backing.set(values[0], String(values[1]));
      return Promise.resolve([]);
    }
    return Promise.reject(new Error('Fake-SQL kennt das Statement nicht: ' + text));
  };
}

const DB = require('../db');

(async () => {
  // --- 1. Einheit: createDb gegen das Fake ---
  const backing1 = new Map();
  const db1 = DB.createDb(makeFakeSql(backing1));
  await db1.init();
  assert.strictEqual(await db1.loadRankingDoc(), null, 'Leere DB liefert null');
  const docA = { players: { a: { id: 'a', xp: 10 } }, countedGames: {} };
  await db1.saveRankingDoc(docA);
  assert.deepStrictEqual(await db1.loadRankingDoc(), docA, 'Speichern/Laden rund');
  const docB = { players: { b: { id: 'b', xp: 99 } }, countedGames: { g1: 1 } };
  await db1.saveRankingDoc(docB);
  assert.deepStrictEqual(await db1.loadRankingDoc(), docB, 'Upsert überschreibt');
  // "Neustart" mit derselben DB: neuer Client, gleicher Bestand.
  const db1Restart = DB.createDb(makeFakeSql(backing1));
  await db1Restart.init();
  assert.deepStrictEqual(await db1Restart.loadRankingDoc(), docB,
    'Neustart mit gleicher DB: kein Datenverlust');
  console.log('db.test.js Einheit OK');

  // --- 2. fromEnv: ohne URL / ohne Treiber kein DB-Objekt ---
  assert.strictEqual(DB.fromEnv({}, console), null, 'Ohne DATABASE_URL null');
  DB._setDriverForTest(null);
  assert.strictEqual(DB.fromEnv({ DATABASE_URL: 'postgres://x' },
    { warn() {} }), null, 'Ohne Treiber null (Datei-Fallback)');
  console.log('db.test.js fromEnv OK');

  // --- 3. Integration: Migration Datei → DB (einmalig), DB führt ---
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shadowtrick-db-'));
  const rankingFile = path.join(tmpDir, 'ranking-state.json');
  const fileStore = store => JSON.stringify({
    players: { [store.id]: { id: store.id, name: store.name, xp: store.xp,
      categories: {}, achievements: {}, counters: {},
      ladder: { points: 20, games: 0, wins: 0, seconds: 0, lasts: 0, bestPlace: null } } },
    countedGames: {}, storeEpoch: require('../ranking').STORE_EPOCH,
  });
  fs.writeFileSync(rankingFile, fileStore({ id: 'file-profil', name: 'Datei', xp: 250 }));

  process.env.PORT = '0';
  process.env.DATABASE_URL = 'postgres://fake:fake@fake/shadowtrick';
  process.env.SHADOWTRICK_RANKING_FILE = rankingFile;
  const backing2 = new Map(); // die "echte" Datenbank, anfangs leer
  DB._setDriverForTest({ neon: () => makeFakeSql(backing2) });

  delete require.cache[require.resolve('../server')];
  const server1 = require('../server');
  assert.strictEqual(await server1._dbReady(), true, 'DB-Start erfolgreich');
  assert.strictEqual(server1._dbActive(), true, 'DB aktiv');
  // Migration: Datei-Profil steht jetzt in der DB.
  assert.ok(backing2.has('ranking'), 'Migration hat ein Dokument geschrieben');
  const migrated = JSON.parse(backing2.get('ranking'));
  assert.ok(migrated.players['file-profil'], 'Datei-Profil migriert');
  assert.strictEqual(migrated.players['file-profil'].xp, 250, 'EP migriert');
  assert.strictEqual(server1._ranking().players['file-profil'].xp, 250);

  await new Promise(r => server1.listen(0, r));
  const base1 = `http://127.0.0.1:${server1.address().port}`;
  const post1 = async (p, b) => {
    const r = await fetch(base1 + p, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    const d = await r.json(); assert.ok(r.ok, JSON.stringify(d)); return d;
  };
  await post1('/api/profile', { create: true, profile: { id: 'db-profil', name: 'Datenbank' } });
  await server1._flushDb();
  const inDb = JSON.parse(backing2.get('ranking'));
  assert.ok(inDb.players['db-profil'], 'Neues Profil landet in der DB');
  assert.ok(inDb.players['file-profil'], 'Migriertes Profil bleibt in der DB');
  await new Promise(r => server1.close(r));
  console.log('db.test.js Migration OK');

  // --- 4. Neustart: DB gewinnt gegen veraltete Datei ---
  fs.writeFileSync(rankingFile, fileStore({ id: 'nur-datei', name: 'Veraltet', xp: 5 }));
  delete require.cache[require.resolve('../server')];
  const server2 = require('../server');
  assert.strictEqual(await server2._dbReady(), true, 'DB-Neustart erfolgreich');
  const players2 = server2._ranking().players;
  assert.ok(players2['db-profil'], 'DB-Profil nach Neustart da');
  assert.ok(players2['file-profil'], 'Migriertes Profil nach Neustart da');
  assert.strictEqual(players2['file-profil'].xp, 250, 'EP nach Neustart unverändert');
  assert.ok(!players2['nur-datei'], 'Veraltete Datei überschreibt DB nicht');
  const stillDb = JSON.parse(backing2.get('ranking'));
  assert.ok(stillDb.players['db-profil'] && !stillDb.players['nur-datei'],
    'Keine zweite Migration über den DB-Stand');
  await new Promise(r => server2.listen(0, r));
  const board = await (await fetch(
    `http://127.0.0.1:${server2.address().port}/api/ranking?profileId=db-profil`)).json();
  assert.strictEqual(board.profile.name, 'Datenbank', 'Rangliste kommt aus der DB');
  await new Promise(r => server2.close(r));
  console.log('db.test.js Neustart OK');

  // --- 5. DB nicht erreichbar: Datei-Fallback, Server läuft ---
  DB._setDriverForTest({ neon: () => () => Promise.reject(new Error('Verbindung weg')) });
  delete require.cache[require.resolve('../server')];
  const server3 = require('../server');
  assert.strictEqual(await server3._dbReady(), false, 'DB-Fehler erkannt');
  assert.strictEqual(server3._dbActive(), false, 'DB inaktiv bei Fehler');
  await new Promise(r => server3.listen(0, r));
  const res = await fetch(`http://127.0.0.1:${server3.address().port}/api/ranking`);
  assert.strictEqual(res.status, 200, 'Server antwortet trotz DB-Ausfall');
  await new Promise(r => server3.close(r));

  console.log('db.test.js Fallback OK');

  // --- 6. Komplett-Reset: Alte Store-Generation wird archiviert und
  // verworfen, der Neustart bleibt auch über weitere Starts leer ---
  const altStore = JSON.stringify({
    players: { 'alt-profil': { id: 'alt-profil', name: 'Vor dem Reset', xp: 999,
      categories: {}, achievements: {}, counters: {},
      ladder: { points: 55, games: 3, wins: 1, seconds: 0, lasts: 0, bestPlace: null } } },
    countedGames: {},
  }); // bewusst OHNE storeEpoch = alte Generation
  fs.writeFileSync(rankingFile, altStore);
  const backing3 = new Map();
  // Alten Stand auch in die DB legen (führender Speicher vor dem Reset).
  backing3.set('ranking', altStore);
  DB._setDriverForTest({ neon: () => makeFakeSql(backing3) });
  delete require.cache[require.resolve('../server')];
  const server4 = require('../server');
  assert.strictEqual(await server4._dbReady(), true, 'Reset-Start erfolgreich');
  assert.deepStrictEqual(Object.keys(server4._ranking().players), [],
    'Alter Store wurde nicht zurückgesetzt');
  // Archiv-Key trägt die verworfene Generation (hier: keine Angabe im
  // alten Stand → „unbekannt“), damit spätere Resets frühere Archive
  // nicht überschreiben.
  const archiv = JSON.parse(backing3.get('ranking-prereset-2026-12-29-epochunbekannt'));
  assert.strictEqual(archiv.players['alt-profil'].xp, 999,
    'Notfall-Sicherung des alten Stands fehlt');
  const frisch = JSON.parse(backing3.get('ranking'));
  assert.deepStrictEqual(Object.keys(frisch.players), [],
    'DB-Stand nach Reset nicht leer');
  assert.strictEqual(frisch.storeEpoch, require('../ranking').STORE_EPOCH, 'Neuer Store ohne aktuelle Generation');
  // Zweiter Start mit derselben DB: bleibt leer, Archiv bleibt liegen.
  delete require.cache[require.resolve('../server')];
  const server5 = require('../server');
  assert.strictEqual(await server5._dbReady(), true, 'Start nach Reset erfolgreich');
  assert.deepStrictEqual(Object.keys(server5._ranking().players), [],
    'Reset bleibt nicht leer');
  assert.ok(backing3.has('ranking-prereset-2026-12-29-epochunbekannt'), 'Archiv nach Neustart weg');

  DB._setDriverForTest(undefined);
  delete process.env.DATABASE_URL;
  console.log('db.test.js Reset OK');
  console.log('db.test.js OK');
})().catch(e => { console.error(e); process.exit(1); });
