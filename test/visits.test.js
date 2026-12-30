'use strict';
// Besuchs-Protokoll: Profil-Besuch (1× pro Tag/Profil) + anonymer
// Besuch landen mit Region (Bundesland · Stadt) im Store – ohne rohe
// IP. Die verborgene Seite /besucher.html zeigt die Einträge nur mit
// dem richtigen STATS_KEY; ohne gesetzten Schlüssel immer 403.
const assert = require('assert');
process.env.PORT = '0';
process.env.STATS_KEY = 'geheim-test';
const R = require('../ranking');
const server = require('../server');

(async () => {
  // --- Einheiten: ranking.js ---
  const store = R.emptyStore();
  assert.deepStrictEqual(store.visits, [], 'frischer Store hat leeres Besuchs-Protokoll');
  const day = R.berlinDateKey(new Date());
  assert.strictEqual(R.hasProfileVisitOn(store, 'p1', day), false, 'noch kein Besuch heute');
  const e1 = R.recordVisit(store, { profileId: 'p1', name: 'Dennis', region: 'Hessen · Kassel' });
  assert.strictEqual(e1.day, day, 'Eintrag trägt den Berlin-Tag');
  assert.strictEqual(e1.region, 'Hessen · Kassel', 'Region mit Bundesland + Stadt gespeichert');
  assert.strictEqual(R.hasProfileVisitOn(store, 'p1', day), true, 'Besuch heute gefunden');
  assert.strictEqual(R.hasProfileVisitOn(store, 'p2', day), false, 'fremdes Profil ohne Besuch');
  const e2 = R.recordVisit(store, { profileId: '', name: '', region: '' });
  assert.strictEqual(e2.region, 'unbekannt', 'leere Region wird „unbekannt“');
  // Deckel: höchstens VISITS_MAX Einträge, die ältesten fallen raus.
  const capped = R.emptyStore();
  for (let i = 1; i <= R.VISITS_MAX + 5; i++)
    R.recordVisit(capped, { profileId: 'px', name: 'Besuch ' + i, region: 'Hessen · Kassel' });
  assert.strictEqual(capped.visits.length, R.VISITS_MAX, 'Protokoll auf VISITS_MAX begrenzt');
  assert.strictEqual(capped.visits[0].name, 'Besuch 6', 'älteste Einträge fallen raus');
  console.log('OK Besuche: recordVisit, Tages-Prüfung, Regions-Format, Deckel ' + R.VISITS_MAX);

  // Regions-Format aus GeoIP-Rohdaten (Server-Helfer)
  assert.strictEqual(server._formatRegion({ country: 'Deutschland', regionName: 'Hessen', city: 'Kassel' }),
    'Hessen · Kassel', 'Format: Bundesland · Stadt');
  assert.strictEqual(server._formatRegion({ country: 'Deutschland', regionName: 'Bayern', city: '' }),
    'Bayern', 'ohne Stadt nur Bundesland');
  assert.strictEqual(server._formatRegion({ country: 'Österreich', regionName: '', city: 'Wien' }),
    'Österreich · Wien', 'ohne Bundesland: Land · Stadt');
  assert.strictEqual(server._formatRegion(null), 'unbekannt', 'ohne Daten unbekannt');
  console.log('OK Besuche: Regions-Format „Hessen · Kassel“');

  // --- HTTP: Server mit gemockter GeoIP-Auflösung ---
  server._setGeoLookupForTest(async () => 'Hessen · Kassel');
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (p, b, headers = {}) => {
    const r = await fetch(base + p, { method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(b || {}) });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  const getText = async p => {
    const r = await fetch(base + p);
    return { status: r.status, text: await r.text() };
  };

  const prof = { id: 'besuch-profil-1', name: 'Testspieler', avatar: 'rot-zauberer',
    avatarImg: '', title: '', color: '', cardBack: 'standard' };
  const created = await post('/api/profile', { profile: prof, create: true });
  assert.strictEqual(created.status, 200, 'Profil angelegt: ' + JSON.stringify(created.data));

  const presenceBody = { sessionId: 's-besuch-1', deviceId: 'd-besuch-1',
    presenceVersion: 2, active: true, screen: 'main', profile: prof };
  const p1 = await post('/api/presence', presenceBody, { 'x-forwarded-for': '203.0.113.7' });
  assert.strictEqual(p1.status, 200, 'Presence ok: ' + JSON.stringify(p1.data));
  let visits = server._ranking().visits;
  assert.strictEqual(visits.length, 1, 'ein Protokoll-Eintrag nach erster Profil-Aktivität');
  assert.strictEqual(visits[0].profileId, 'besuch-profil-1', 'Eintrag trägt die Profil-ID');
  assert.strictEqual(visits[0].name, 'Testspieler', 'Eintrag trägt den Spielernamen');
  assert.strictEqual(visits[0].region, 'Hessen · Kassel', 'Eintrag trägt Bundesland · Stadt');
  assert.ok(!JSON.stringify(server._ranking()).includes('203.0.113.7'),
    'rohe IP darf NIRGENDWO im Store stehen');

  // Zweiter Heartbeat am selben Tag: kein weiterer Eintrag (kein Poll-Spam).
  const p2 = await post('/api/presence', presenceBody, { 'x-forwarded-for': '203.0.113.7' });
  assert.strictEqual(p2.status, 200);
  visits = server._ranking().visits;
  assert.strictEqual(visits.length, 1, 'zweiter Heartbeat am selben Tag erzeugt keinen Eintrag');

  // Anonymer Besuch (Seitenaufruf ohne Profil)
  const av = await post('/api/visit', {}, { 'x-forwarded-for': '198.51.100.9' });
  assert.strictEqual(av.status, 200, 'anonymer Besuch angenommen');
  visits = server._ranking().visits;
  assert.strictEqual(visits.length, 2, 'anonymer Besuch eingetragen');
  const anon = visits[visits.length - 1];
  assert.strictEqual(anon.profileId, '', 'anonymer Eintrag ohne Profil-ID');
  assert.strictEqual(anon.name, '', 'anonymer Eintrag ohne Name');
  assert.strictEqual(anon.region, 'Hessen · Kassel', 'anonymer Eintrag mit Region');
  assert.ok(!JSON.stringify(server._ranking()).includes('198.51.100.9'),
    'auch die anonyme IP darf nicht im Store stehen');
  console.log('OK Besuche: Profil-Eintrag 1×/Tag, anonymer Eintrag, keine rohe IP im Store');

  // Ohne GeoIP-Mock: lokale Adresse (127.0.0.1) → Region „unbekannt“,
  // kein Netz-Zugriff nötig, kein Fehler.
  server._setGeoLookupForTest(null);
  const prof2 = { ...prof, id: 'besuch-profil-2', name: 'Lokalspieler' };
  await post('/api/profile', { profile: prof2, create: true });
  const p3 = await post('/api/presence', { ...presenceBody, sessionId: 's-besuch-2', profile: prof2 });
  assert.strictEqual(p3.status, 200);
  const local = server._ranking().visits.find(v => v.profileId === 'besuch-profil-2');
  assert.ok(local, 'Eintrag für zweites Profil vorhanden');
  assert.strictEqual(local.region, 'unbekannt', 'private/lokale IP ergibt „unbekannt“');
  server._setGeoLookupForTest(async () => 'Hessen · Kassel');
  console.log('OK Besuche: Fehlertoleranz der GeoIP-Auflösung (lokal → unbekannt)');

  // --- Verborgene Statistik-Seite ---
  let page = await getText('/besucher.html');
  assert.strictEqual(page.status, 403, 'ohne Schlüssel gesperrt');
  page = await getText('/besucher.html?key=falsch');
  assert.strictEqual(page.status, 403, 'mit falschem Schlüssel gesperrt');
  page = await getText('/besucher.html?key=geheim-test');
  assert.strictEqual(page.status, 200, 'mit richtigem Schlüssel offen');
  assert.ok(page.text.includes('Testspieler'), 'Seite zeigt den Spielernamen');
  assert.ok(page.text.includes('Hessen · Kassel'), 'Seite zeigt Bundesland · Stadt');
  assert.ok(page.text.includes('Gast/Besucher'), 'Seite zeigt anonyme Besuche als Gast/Besucher');
  assert.ok(!page.text.includes('203.0.113.7') && !page.text.includes('198.51.100.9'),
    'Seite zeigt keine IP-Adressen');
  // Ohne gesetzten STATS_KEY bleibt die Seite immer gesperrt.
  delete process.env.STATS_KEY;
  page = await getText('/besucher.html?key=geheim-test');
  assert.strictEqual(page.status, 403, 'ohne STATS_KEY in der Umgebung immer gesperrt');
  process.env.STATS_KEY = 'geheim-test';
  console.log('OK Besuche: /besucher.html nur mit Schlüssel, ohne STATS_KEY immer 403');

  server.close();
  console.log('visits.test.js: ALLE TESTS BESTANDEN');
})().catch(e => { console.error(e); process.exit(1); });
