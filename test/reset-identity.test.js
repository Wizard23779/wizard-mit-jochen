'use strict';
// Komplett-Reset (Dennis): Ein Client mit alter lokaler Identität
// (Profil-ID + Snapshot aus der Zeit VOR dem Reset) darf sein altes
// Profil beim Server-Kontakt NICHT still wieder anlegen. Der Server
// meldet reset:true und legt nichts an; erst eine bewusste neue
// Profil-Erstellung (aktuelle Store-Generation) funktioniert wieder.
const assert = require('assert');
process.env.PORT = '0'; process.env.SHADOWTRICK_BOT_MS = '100';
const R = require('../ranking');
const server = require('../server');
const EPOCH = R.STORE_EPOCH;
const STALE = EPOCH - 1;
(async () => {
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (p, b) => {
    const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    const d = await r.json(); assert.ok(r.ok, JSON.stringify(d)); return d;
  };
  const store = () => server._ranking();
  const alt = { id: 'p-reset-alt', name: 'AltDennis', avatar: 'rot-zauberer', title: 'Schattenwanderer', color: '#e6c877', cardBack: 'standard' };

  // 1) Heartbeat mit veralteter Generation: kein Profil angelegt.
  const hb = await post('/api/presence', { profile: alt, storeEpoch: STALE,
    sessionId: 'alt-session', deviceId: 'alt-device', presenceVersion: 2, active: true, screen: 'main' });
  assert.strictEqual(hb.reset, true, 'Veralteter Heartbeat nicht als Reset erkannt');
  assert.strictEqual(hb.storeEpoch, EPOCH, 'Aktuelle Generation fehlt in der Heartbeat-Antwort');
  assert.strictEqual(store().players[alt.id], undefined, 'Veralteter Heartbeat hat das alte Profil wieder angelegt');

  // 2) Profil-Speichern mit veralteter Generation: kein Profil angelegt.
  const sp = await post('/api/profile', { profile: alt, storeEpoch: STALE });
  assert.strictEqual(sp.reset, true, 'Veraltetes Profil-Speichern nicht als Reset erkannt');
  assert.strictEqual(store().players[alt.id], undefined, 'Veraltetes Profil-Speichern hat das Profil wieder angelegt');

  // 3) Restore mit altem Snapshot: kein Fortschritt, kein Profil.
  const snap = { v: 1, epoch: STALE, id: alt.id, name: alt.name, avatar: alt.avatar, title: alt.title,
    color: alt.color, cardBack: 'standard', xp: 900,
    ladder: { points: 80, games: 5, wins: 3, seconds: 0, lasts: 0, bestPlace: 1 },
    categories: {}, achievements: { 'first-win': 123 }, counters: { exactRounds: 2, exactCountedGames: {} } };
  const rs = await post('/api/profile/restore', { profile: alt, snapshot: snap });
  assert.strictEqual(rs.reset, true, 'Alter Snapshot nicht als Reset erkannt');
  assert.strictEqual(rs.progress.xp, 0, 'Alter Snapshot hat Fortschritt eingespielt');
  assert.strictEqual(store().players[alt.id], undefined, 'Alter Snapshot hat das Profil als Hülle angelegt');

  // 4) Bewusst neu erstelltes Profil (aktuelle Generation) geht normal.
  const neu = { ...alt, id: 'p-reset-neu', name: 'NeuDennis' };
  const okProfile = await post('/api/profile', { profile: neu, storeEpoch: EPOCH });
  assert.ok(!okProfile.reset, 'Neues Profil faelschlich als Reset abgelehnt');
  assert.ok(store().players[neu.id], 'Neues Profil wurde nicht angelegt');
  const okHb = await post('/api/presence', { profile: neu, storeEpoch: EPOCH,
    sessionId: 'neu-session', deviceId: 'neu-device', presenceVersion: 2, active: true, screen: 'main' });
  assert.ok(!okHb.reset, 'Neuer Heartbeat faelschlich als Reset abgelehnt');
  assert.strictEqual(okHb.progress.xp, 0, 'Neues Profil startet nicht bei 0 EP');

  // 5) Ohne Epochen-Angabe bleibt der bisherige Weg (neue Clients).
  const legacy = { ...alt, id: 'p-reset-legacy', name: 'Legacy' };
  await post('/api/profile', { profile: legacy });
  assert.ok(store().players[legacy.id], 'Profil ohne Epochen-Angabe wurde nicht angelegt');

  console.log('OK Reset-Identität: alte Identität legt nichts wieder an, neues Profil geht normal');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
