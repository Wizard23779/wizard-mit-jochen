'use strict';
// Profil-Speicher-Fix (Dennis: „Mein Profil wird nicht gespeichert“):
// Die Diagnose hatte drei Ursachen Code-bewiesen –
// (a) Neustart-Fenster: Der Server startete mit leerem Speicher, die
//     Neon-DB lud asynchron nach; Heartbeats in diesem Fenster
//     bekamen reset/unknownProfile, der Client löschte daraufhin
//     seine Identität samt Fortschritts-Backup → Profil verwaist.
// (b) Überschreib-Rennen in initDb: Ein Speichern während des Ladens
//     (z. B. anonymer /api/visit) ließ den leeren Speicherstand das
//     DB-Dokument überschreiben.
// (c) Restore-Netz zu eng: Frische Level-1-Profile ohne Spiele/EP
//     heilten sich nie (backupHasProgress = false).
// Diese Suite verifiziert die Fixes als automatisierte Fälle:
// (i)   Presence/Profil während eines simulierten, noch nicht
//       DB-geladenen Zustands → KEIN Reset für ein DB-Profil; ein
//       wirklich unbekanntes Profil bekommt das Reset erst NACH dem
//       Laden (das Gate unterdrückt keine echten Resets).
// (ii)  Anonymer Visit-Save während des Ladens → DB-Dokument wird
//       nicht überschrieben, vorhandene Profile + der Besuch bleiben.
// (iii) Frisches Level-1-Profil (0 Spiele) heilt sich clientseitig
//       per Neu-Registrierung (create:true) statt Wipe; serverseitig
//       läuft der Heartbeat danach wieder normal.
// (iv)  Echter Epoch-Wechsel wischt weiterhin (Client-Heilung endet
//       im Wipe, wenn der Server eine neue Generation meldet).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const R = require('../ranking');
const DB = require('../db');
const EPOCH = R.STORE_EPOCH;

// --- Fake-SQL mit aufhaltbarem SELECT (simuliert das Ladefenster) ---
function makeGate() {
  let release;
  const promise = new Promise(r => { release = r; });
  return { promise, release };
}
function makeFakeSql(backing, gate) {
  return (strings, ...values) => {
    const text = strings.join(' ? ');
    if (/CREATE TABLE/i.test(text)) return Promise.resolve([]);
    if (/SELECT doc/i.test(text)) {
      const read = () => backing.has(values[0])
        ? [{ doc: JSON.parse(backing.get(values[0])) }] : [];
      return gate ? gate.promise.then(read) : Promise.resolve(read());
    }
    if (/INSERT INTO/i.test(text)) {
      backing.set(values[0], String(values[1]));
      return Promise.resolve([]);
    }
    return Promise.reject(new Error('Fake-SQL kennt das Statement nicht: ' + text));
  };
}
function docWithProfile(id, name) {
  const s = R.emptyStore();
  R.upsertProfile(s, { id, name, avatar: 'rot-zauberer', avatarImg: '',
    title: '', color: '#e6c877', cardBack: 'standard' });
  return JSON.stringify({ ...JSON.parse(JSON.stringify(s)), presence: {} });
}
function freshServer() {
  delete require.cache[require.resolve('../server')];
  return require('../server');
}
const presenceBody = (profile, extra = {}) => ({ profile,
  sessionId: 's-' + profile.id, deviceId: 'd-' + profile.id,
  presenceVersion: 2, active: true, screen: 'main', storeEpoch: EPOCH, ...extra });
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  process.env.PORT = '0';
  process.env.SHADOWTRICK_BOT_MS = '100';
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shadowtrick-persist-'));
  process.env.DATABASE_URL = 'postgres://fake:fake@fake/shadowtrick';

  // ---------- (i) Kein Reset aus dem Ladefenster ----------
  {
    const backing = new Map();
    backing.set('ranking', docWithProfile('db-exists', 'DatenbankGast'));
    const gate = makeGate();
    DB._setDriverForTest({ neon: () => makeFakeSql(backing, gate) });
    process.env.SHADOWTRICK_RANKING_FILE = path.join(tmpDir, 'ranking-i.json');
    const srv = freshServer();
    await new Promise(r => srv.listen(0, r));
    const base = `http://127.0.0.1:${srv.address().port}`;
    const post = async (p, b) => {
      const r = await fetch(base + p, { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
      const d = await r.json(); assert.ok(r.ok, JSON.stringify(d)); return d;
    };
    const prof = { id: 'db-exists', name: 'DatenbankGast', avatar: 'rot-zauberer',
      title: '', color: '#e6c877', cardBack: 'standard' };
    let done = 0;
    const track = p => p.then(d => { done++; return d; });
    // Alle drei Anfragen laufen ins Ladefenster (DB-SELECT hängt noch).
    const pHeartbeat = track(post('/api/presence', presenceBody(prof)));
    const pProfile = track(post('/api/profile', { profile: prof, storeEpoch: EPOCH }));
    const pUnknown = track(post('/api/presence',
      presenceBody({ ...prof, id: 'p-gibts-nicht' })));
    await sleep(400);
    assert.strictEqual(done, 0,
      'Antworten kamen schon im Ladefenster zurück – Reset-Gefahr nicht geschlossen');
    gate.release();
    assert.strictEqual(await srv._dbReady(), true, 'DB-Start nicht erfolgreich');
    const [hb, sp, hbUnknown] = await Promise.all([pHeartbeat, pProfile, pUnknown]);
    assert.ok(!hb.reset, 'Heartbeat für ein DB-Profil meldete im Neustart-Fenster Reset');
    assert.ok(hb.progress, 'Heartbeat ohne Fortschrittsdaten');
    assert.ok(!sp.reset, 'Profil-Speichern für ein DB-Profil meldete Reset');
    assert.strictEqual(hbUnknown.reset, true,
      'Wirklich unbekanntes Profil bekommt nach dem Laden kein Reset mehr (Gate zu breit)');
    assert.strictEqual(hbUnknown.unknownProfile, true, 'Unbekannt-Kennzeichen fehlt');
    assert.ok(srv._ranking().players['db-exists'], 'DB-Profil nach dem Laden nicht im Store');
    await new Promise(r => srv.close(r));
    console.log('OK Persistenz (i): Kein Reset aus dem DB-Ladefenster, echte Unbekannte erst nach dem Laden');
  }

  // ---------- (ii) Fenster-Speichern überschreibt die DB nicht ----------
  {
    const backing = new Map();
    backing.set('ranking', docWithProfile('db-bleibt', 'BleibtDa'));
    const gate = makeGate();
    DB._setDriverForTest({ neon: () => makeFakeSql(backing, gate) });
    process.env.SHADOWTRICK_RANKING_FILE = path.join(tmpDir, 'ranking-ii.json');
    const srv = freshServer();
    await new Promise(r => srv.listen(0, r));
    const base = `http://127.0.0.1:${srv.address().port}`;
    // Anonymer Besuch WÄHREND des Ladefensters: noteAnonVisit löst ein
    // saveRanking() aus, bevor der DB-Stand geladen ist – früher der
    // Auslöser für das Überschreiben des DB-Dokuments mit Leerstand.
    const v = await fetch(base + '/api/visit', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.ok(v.ok, 'Visit im Ladefenster nicht beantwortet');
    gate.release();
    assert.strictEqual(await srv._dbReady(), true, 'DB-Start nicht erfolgreich');
    const store = srv._ranking();
    assert.ok(store.players['db-bleibt'],
      'DB-Profil wurde durch das Speichern im Ladefenster überschrieben/gelöscht');
    assert.ok(store.visits.some(x => !x.profileId),
      'Anonymer Besuch aus dem Ladefenster ging beim Merge verloren');
    await srv._flushDb();
    const doc = JSON.parse(backing.get('ranking'));
    assert.ok(doc.players['db-bleibt'], 'DB-Dokument enthält das Profil nach dem Merge nicht mehr');
    assert.ok((doc.visits || []).some(x => !x.profileId),
      'DB-Dokument enthält den Fenster-Besuch nach dem Merge nicht');
    await new Promise(r => srv.close(r));
    console.log('OK Persistenz (ii): Speichern im Ladefenster überschreibt die DB nicht (Merge statt Ersatz)');
  }

  // ---------- (iii, Server-Hälfte) Heilung per Neu-Registrierung ----------
  {
    DB._setDriverForTest(undefined);
    delete process.env.DATABASE_URL;
    process.env.SHADOWTRICK_RANKING_FILE = path.join(tmpDir, 'ranking-iii.json');
    const srv = freshServer();
    await new Promise(r => srv.listen(0, r));
    const base = `http://127.0.0.1:${srv.address().port}`;
    const post = async (p, b) => {
      const r = await fetch(base + p, { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
      const d = await r.json(); assert.ok(r.ok, JSON.stringify(d)); return d;
    };
    const prof = { id: 'p-heal-server', name: 'Gast Eins', avatar: 'blau-zauberer',
      title: '', color: '#7a9cc6', cardBack: 'standard' };
    // Ausgangslage: Der Server kennt das frische Level-1-Profil nicht
    // (z. B. nach einem Server-Verlust) – der Heartbeat meldet Reset.
    const hb0 = await post('/api/presence', presenceBody(prof));
    assert.strictEqual(hb0.reset, true, 'Unbekanntes Profil ohne Reset gemeldet');
    assert.strictEqual(hb0.unknownProfile, true, 'Unbekannt-Kennzeichen fehlt');
    // Heilung: Der Client registriert seine eigene ID mit seinen
    // lokalen Daten neu (create:true) statt lokal zu löschen.
    const heal = await post('/api/profile', { profile: prof, storeEpoch: EPOCH, create: true });
    assert.ok(!heal.reset, 'Neu-Registrierung (Heilung) wurde vom Server abgelehnt');
    const p = srv._ranking().players['p-heal-server'];
    assert.ok(p, 'Geheiltes Profil fehlt im Store');
    assert.strictEqual(p.name, 'Gast Eins', 'Geheiltes Profil hat nicht die lokalen Daten');
    assert.strictEqual(p.xp, 0, 'Frisches Profil startet nicht bei 0 EP');
    const hb1 = await post('/api/presence', presenceBody(prof));
    assert.ok(!hb1.reset, 'Heartbeat nach der Heilung meldet weiter Reset');
    await new Promise(r => srv.close(r));
    console.log('OK Persistenz (iii): Frisches Level-1-Profil heilt sich per Neu-Registrierung');
  }

  // ---------- (iii + iv, Client-Hälfte) Geduld → Heilung / Wipe ----------
  {
    const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
    const startIdx = appJs.indexOf('const PROGRESS_BACKUP_KEY');
    const endIdx = appJs.indexOf('function avatarHtml(');
    assert.ok(startIdx > 0 && endIdx > startIdx, 'Identitäts-Region in app.js nicht gefunden');
    const region = appJs.slice(startIdx, endIdx);
    assert.ok(region.includes('async function handleUnknownProfile()'),
      'handleUnknownProfile fehlt in app.js');
    // Stubs: localStorage (Map), steuerbare Uhr, programmierbares
    // post() und schlanke getProfile/hasProfile über denselben
    // Schlüsseln wie der echte Client.
    const prelude = `
      const __ls = new Map();
      const localStorage = {
        getItem: k => (__ls.has(k) ? __ls.get(k) : null),
        setItem: (k, v) => { __ls.set(k, String(v)); },
        removeItem: k => { __ls.delete(k); },
      };
      let __now = 100000000;
      const Date = { now: () => __now };
      let __postHandler = async () => ({ ok: true, storeEpoch: ${EPOCH} });
      const __postCalls = [];
      function post(url, body) { __postCalls.push({ url, body }); return __postHandler(url, body); }
      function getProfile() {
        return { id: localStorage.getItem('wiz-profile-id') || '',
          name: (localStorage.getItem('wiz-name') || '').trim(),
          avatar: localStorage.getItem('wiz-avatar') || 'rot-zauberer',
          avatarImg: localStorage.getItem('wiz-avatar-img') || '',
          title: localStorage.getItem('wiz-title') || '',
          color: localStorage.getItem('wiz-color') || '#e6c877',
          cardBack: localStorage.getItem('wiz-cardback') || 'standard' };
      }
      function hasProfile() { return localStorage.getItem('wiz-profile-created') === '1'; }
      function validAvatarImg(v) { return typeof v === 'string' && v.startsWith('data:image/'); }
      function cacheOwnProgress() {}
      function __seedIdentity(id) {
        __ls.set('wiz-profile-id', id);
        __ls.set('wiz-profile-created', '1');
        __ls.set('wiz-name', 'Gast Eins');
        __ls.set('wiz-avatar', 'blau-zauberer');
        __ls.set('wiz-title', '');
        __ls.set('wiz-color', '#7a9cc6');
        __ls.set('wiz-cardback', 'standard');
        __ls.set('wiz-store-epoch', '${EPOCH}');
        __ls.set('wiz-progress-backup', JSON.stringify({ id, xp: 0, categories: {}, achievements: {} }));
      }
    `;
    const makeCtx = () => {
      const ctx = vm.createContext({});
      vm.runInContext(prelude + '\n' + region, ctx);
      return ctx;
    };
    const run = async (ctx, driver) => {
      vm.runInContext(`globalThis.__done = (async () => { ${driver} })();`, ctx);
      return ctx.__done;
    };

    // (iii) Geduld, dann Heilung – Identität + Backup bleiben liegen.
    {
      const ctx = makeCtx();
      const out = await run(ctx, `
        __seedIdentity('p-heal');
        const seq = [];
        seq.push(await handleUnknownProfile());
        __now += 4000; seq.push(await handleUnknownProfile());
        __now += 4000; seq.push(await handleUnknownProfile());
        const intactMid = __ls.get('wiz-profile-id') === 'p-heal'
          && __ls.has('wiz-progress-backup') && __postCalls.length === 0;
        __now += 5000; seq.push(await handleUnknownProfile());
        const healCalls = __postCalls.filter(c => c.url === '/api/profile' && c.body.create === true);
        return { seq, intactMid, healCalls: healCalls.length,
          healId: healCalls.length ? healCalls[0].body.profile.id : null,
          idKept: __ls.get('wiz-profile-id'), backupKept: __ls.has('wiz-progress-backup') };
      `);
      assert.strictEqual(JSON.stringify(out.seq), JSON.stringify(['wait', 'wait', 'wait', 'healed']),
        'Unbekannt-Heilung: erst Geduld (3× wait), dann Heilung erwartet: ' + JSON.stringify(out.seq));
      assert.ok(out.intactMid, 'Identität/Backup wurden schon während der Geduldsphase angefasst');
      assert.strictEqual(out.healCalls, 1, 'Genau eine Neu-Registrierung erwartet');
      assert.strictEqual(out.healId, 'p-heal', 'Heilung registriert nicht die eigene ID');
      assert.strictEqual(out.idKept, 'p-heal', 'Identität nach der Heilung gelöscht');
      assert.ok(out.backupKept, 'Fortschritts-Sicherung nach der Heilung gelöscht');
      console.log('OK Persistenz (iii): Client wartet ~15 s und heilt sich dann per Neu-Registrierung');
    }

    // (iii-b) Keine heilbare Identität (Name fehlt) → Wipe statt Heilung.
    {
      const ctx = makeCtx();
      const out = await run(ctx, `
        __seedIdentity('p-los');
        __ls.set('wiz-name', '');
        const seq = [];
        seq.push(await handleUnknownProfile());
        __now += 6000; seq.push(await handleUnknownProfile());
        __now += 6000; seq.push(await handleUnknownProfile());
        return { seq, id: __ls.get('wiz-profile-id') || null, posts: __postCalls.length };
      `);
      assert.strictEqual(JSON.stringify(out.seq), JSON.stringify(['wait', 'wait', 'wiped']),
        'Ohne vollständige Identität muss nach der Geduld gewischt werden: ' + JSON.stringify(out.seq));
      assert.strictEqual(out.id, null, 'Profil-ID nach dem Wipe noch vorhanden');
      assert.strictEqual(out.posts, 0, 'Ohne heilbare Identität darf keine Registrierung versucht werden');
      console.log('OK Persistenz (iii-b): Ohne heilbare Identität bleibt es beim Verwerfen');
    }

    // (iv) Echter Generationswechsel: Heilungs-Antwort mit neuer
    // Epoche → noteStoreEpoch wischt, kein Stillhalten der alten ID.
    {
      const ctx = makeCtx();
      const out = await run(ctx, `
        __seedIdentity('p-alt');
        __postHandler = async () => ({ ok: true, reset: true, storeEpoch: ${EPOCH} + 1 });
        const seq = [];
        seq.push(await handleUnknownProfile());
        __now += 6000; seq.push(await handleUnknownProfile());
        __now += 6000; seq.push(await handleUnknownProfile());
        return { seq, id: __ls.get('wiz-profile-id') || null,
          epoch: __ls.get('wiz-store-epoch'), backup: __ls.has('wiz-progress-backup') };
      `);
      assert.strictEqual(JSON.stringify(out.seq), JSON.stringify(['wait', 'wait', 'wiped']),
        'Generationswechsel muss trotz Heilungsversuch wischen: ' + JSON.stringify(out.seq));
      assert.strictEqual(out.id, null, 'Alte Identität steht nach Generationswechsel noch');
      assert.strictEqual(out.epoch, String(EPOCH + 1), 'Neue Generation wurde nicht übernommen');
      assert.strictEqual(out.backup, false, 'Alte Fortschritts-Sicherung steht nach Generationswechsel noch');
      console.log('OK Persistenz (iv): Echter Epoch-Wechsel wischt weiterhin');
    }

    // (iii-c) Erstellungs-Rennen: „Unbekannt“ direkt nach dem
    // Formular-Speichern zählt nicht als Strike (10-s-Schutz bleibt).
    {
      const ctx = makeCtx();
      const out = await run(ctx, `
        __seedIdentity('p-rennen');
        __postHandler = async () => ({ ok: true, storeEpoch: ${EPOCH} });
        await saveProfile({ name: 'Gast Eins', avatar: 'blau-zauberer', avatarImg: '',
          title: '', color: '#7a9cc6', cardBack: 'standard' });
        const seq = [];
        for (let i = 0; i < 5; i++) seq.push(await handleUnknownProfile());
        return { seq, posts: __postCalls.length, id: __ls.get('wiz-profile-id') };
      `);
      assert.strictEqual(JSON.stringify(out.seq), JSON.stringify(['wait', 'wait', 'wait', 'wait', 'wait']),
        'Im Erstellungs-Rennen darf nicht gewischt/geheilt werden: ' + JSON.stringify(out.seq));
      assert.strictEqual(out.posts, 1, 'Nur das Formular-Speichern selbst darf posten');
      assert.strictEqual(out.id, 'p-rennen', 'Identität im Erstellungs-Rennen gelöscht');
      console.log('OK Persistenz (iii-c): 10-s-Erstellungs-Rennen bleibt geschützt');
    }
  }

  DB._setDriverForTest(undefined);
  delete process.env.DATABASE_URL;
  console.log('profile-persistence.test.js OK');
})().catch(e => { console.error(e); process.exit(1); });
