'use strict';
// Komplett-Reset (Dennis): Ein Client mit alter lokaler Identität
// (Profil-ID + Snapshot aus der Zeit VOR dem Reset) darf sein altes
// Profil beim Server-Kontakt NICHT still wieder anlegen.
// Epoche 2 verschärfte die Regel, nachdem Dennis' Profil nach dem
// ersten Reset per Heartbeat OHNE Epochen-Angabe als leere Hülle
// zurückgekommen war: Ein Profil entsteht NUR über den ausdrücklichen
// Erstellen-Ablauf (POST /api/profile mit create:true) oder einen
// Fortschritts-Snapshot der laufenden Generation. Heartbeat/Presence,
// Freunde, Chat, DMs, Mail-Kopplung und sogar ein Spielende legen
// nichts an – unbekannte IDs bekommen das Reset-Signal.
const assert = require('assert');
process.env.PORT = '0'; process.env.SHADOWTRICK_BOT_MS = '100';
const R = require('../ranking');
const server = require('../server');
const EPOCH = R.STORE_EPOCH;
const STALE = EPOCH - 1;
(async () => {
  // 0) Dritter Reset: Die laufende Generation ist 3 (Dennis will den
  // neuen Erststart-Ablauf wie ein neuer Spieler testen), und ein
  // Store der Vorgeneration (mit Profilen) wird von ensureStore
  // leer geräumt.
  assert.strictEqual(EPOCH, 3, 'STORE_EPOCH muss für den dritten Reset auf 3 stehen');
  const altStore = { storeEpoch: STALE, players: { 'p-alt': { id: 'p-alt', name: 'Alt' } },
    countedGames: {}, daily: {}, friends: {}, friendRequests: [], invites: [], presence: {}, chat: [], chatSeq: 0, dms: {}, dmRead: {} };
  R.ensureStore(altStore);
  assert.deepStrictEqual(altStore.players, {}, 'Store der alten Generation wurde nicht geleert');
  assert.strictEqual(altStore.storeEpoch, EPOCH, 'Geleerter Store trägt nicht die neue Generation');

  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (p, b) => {
    const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    const d = await r.json(); assert.ok(r.ok, JSON.stringify(d)); return d;
  };
  const postRaw = async (p, b) => {
    const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    return { status: r.status, body: await r.json() };
  };
  const store = () => server._ranking();
  const alt = { id: 'p-reset-alt', name: 'AltDennis', avatar: 'rot-zauberer', title: 'Schattenwanderer', color: '#e6c877', cardBack: 'standard' };
  const presence = (profile, extra = {}) => ({ profile, sessionId: 's-' + profile.id, deviceId: 'd-' + profile.id,
    presenceVersion: 2, active: true, screen: 'main', ...extra });

  // 1) Heartbeat mit veralteter Generation: kein Profil angelegt.
  const hb = await post('/api/presence', presence(alt, { storeEpoch: STALE }));
  assert.strictEqual(hb.reset, true, 'Veralteter Heartbeat nicht als Reset erkannt');
  assert.strictEqual(hb.storeEpoch, EPOCH, 'Aktuelle Generation fehlt in der Heartbeat-Antwort');
  assert.strictEqual(store().players[alt.id], undefined, 'Veralteter Heartbeat hat das alte Profil wieder angelegt');

  // 2) Heartbeat mit unbekannter ID OHNE Epochen-Angabe (genau Dennis'
  // Rückweg nach Reset 1): Reset-Signal, keine leere Hülle.
  const hb2 = await post('/api/presence', presence(alt));
  assert.strictEqual(hb2.reset, true, 'Heartbeat ohne Epoche hat unbekanntes Profil nicht als Reset gemeldet');
  assert.strictEqual(hb2.unknownProfile, true, 'Unbekannt-Kennzeichen fehlt in der Heartbeat-Antwort');
  assert.strictEqual(store().players[alt.id], undefined, 'Heartbeat ohne Epoche hat eine leere Profil-Hülle angelegt');

  // 3) Heartbeat mit unbekannter ID und AKTUELLER Generation: legt
  // ebenfalls nichts an (der Server kennt die ID einfach nicht).
  const hb3 = await post('/api/presence', presence(alt, { storeEpoch: EPOCH }));
  assert.strictEqual(hb3.reset, true, 'Heartbeat mit aktueller Epoche hat unbekanntes Profil nicht als Reset gemeldet');
  assert.strictEqual(store().players[alt.id], undefined, 'Heartbeat mit aktueller Epoche hat ein Profil angelegt');

  // 4) Profil-Speichern mit veralteter Generation: kein Profil angelegt.
  const sp = await post('/api/profile', { profile: alt, storeEpoch: STALE, create: true });
  assert.strictEqual(sp.reset, true, 'Veraltetes Profil-Speichern nicht als Reset erkannt');
  assert.strictEqual(store().players[alt.id], undefined, 'Veraltetes Profil-Speichern hat das Profil wieder angelegt');

  // 5) Profil-Speichern OHNE Erstellen-Kennzeichen: unbekannte ID wird
  // nicht angelegt (nur der ausdrückliche Erstellen-Ablauf darf das).
  const sp2 = await post('/api/profile', { profile: alt, storeEpoch: EPOCH });
  assert.strictEqual(sp2.reset, true, 'Profil-Speichern ohne create:true nicht als Reset erkannt');
  assert.strictEqual(store().players[alt.id], undefined, 'Profil-Speichern ohne create:true hat ein Profil angelegt');

  // 6) Restore mit altem Snapshot: kein Fortschritt, kein Profil.
  const snap = { v: 1, epoch: STALE, id: alt.id, name: alt.name, avatar: alt.avatar, title: alt.title,
    color: alt.color, cardBack: 'standard', xp: 900,
    ladder: { points: 80, games: 5, wins: 3, seconds: 0, lasts: 0, bestPlace: 1 },
    categories: {}, achievements: { 'first-win': 123 }, counters: { exactRounds: 2, exactCountedGames: {} } };
  const rs = await post('/api/profile/restore', { profile: alt, snapshot: snap });
  assert.strictEqual(rs.reset, true, 'Alter Snapshot nicht als Reset erkannt');
  assert.strictEqual(rs.progress.xp, 0, 'Alter Snapshot hat Fortschritt eingespielt');
  assert.strictEqual(store().players[alt.id], undefined, 'Alter Snapshot hat das Profil als Hülle angelegt');

  // 7) Freunde, Chat und Mail-Kopplung mit unbekannter ID legen nichts an.
  const fr = await postRaw('/api/friends', { profile: alt, friendId: 'p-irgendwer', action: 'add' });
  assert.strictEqual(fr.status, 400, 'Freunde-Aktion mit unbekanntem Profil nicht abgelehnt');
  assert.strictEqual(store().players[alt.id], undefined, 'Freunde-Aktion hat ein Profil angelegt');
  const ch = await postRaw('/api/chat', { profile: alt, text: 'Hallo?' });
  assert.strictEqual(ch.status, 403, 'Chat mit unbekanntem Profil nicht abgelehnt');
  assert.strictEqual(store().players[alt.id], undefined, 'Chat hat ein Profil angelegt');
  const le = await post('/api/profile/link-email', { profile: alt, email: 'a@b.de' });
  assert.strictEqual(le.reset, true, 'Mail-Kopplung mit unbekanntem Profil nicht als Reset erkannt');
  assert.strictEqual(store().players[alt.id], undefined, 'Mail-Kopplung hat ein Profil angelegt');

  // 8) Spielende mit unbekannter Profil-ID wertet nichts und legt
  // kein Profil an (Engine-Tisch direkt an die Wertung gegeben).
  const ghostTable = { id: 'g-reset-geist', phase: 'gameEnd', difficulty: 'bannkreis', playerCount: 4, totalRounds: 8,
    players: [{ seat: 0, claimed: true, isBot: false, profileId: alt.id, name: 'AltDennis', score: 100, stats: {} },
      { seat: 1, claimed: true, isBot: true, name: 'Bot', score: 0, stats: {} }] };
  assert.strictEqual(R.recordGame(store(), ghostTable), null, 'Spielende mit unbekanntem Profil wurde gewertet');
  assert.strictEqual(store().players[alt.id], undefined, 'Spielende hat ein Profil angelegt');

  // 9) Bewusst neu erstelltes Profil (create:true, aktuelle
  // Generation) geht normal – und danach auch der Heartbeat, mit und
  // ohne Epochen-Angabe (bekannte ID).
  const neu = { ...alt, id: 'p-reset-neu', name: 'NeuDennis' };
  const okProfile = await post('/api/profile', { profile: neu, storeEpoch: EPOCH, create: true });
  assert.ok(!okProfile.reset, 'Neues Profil faelschlich als Reset abgelehnt');
  assert.ok(store().players[neu.id], 'Neues Profil wurde nicht angelegt');
  const okHb = await post('/api/presence', presence(neu, { storeEpoch: EPOCH }));
  assert.ok(!okHb.reset, 'Neuer Heartbeat faelschlich als Reset abgelehnt');
  assert.strictEqual(okHb.progress.xp, 0, 'Neues Profil startet nicht bei 0 EP');
  const okHb2 = await post('/api/presence', presence(neu));
  assert.ok(!okHb2.reset, 'Heartbeat bekanntes Profil ohne Epoche faelschlich als Reset abgelehnt');

  // 10) Erstellen ganz ohne Epochen-Angabe (frischer Client nach dem
  // lokalen Verwerfen) geht mit create:true ebenfalls.
  const frisch = { ...alt, id: 'p-reset-frisch', name: 'Frisch' };
  await post('/api/profile', { profile: frisch, create: true });
  assert.ok(store().players[frisch.id], 'Profil-Erstellung ohne Epochen-Angabe (create:true) wurde nicht angelegt');

  // 11) Restore mit Snapshot der LAUFENDEN Generation bleibt der
  // erlaubte Wiederherstellungs-Weg (Server-Verlust ohne Reset).
  const snapNeu = { v: 1, epoch: EPOCH, id: 'p-reset-restore', name: 'WiederDa', avatar: 'rot-zauberer', title: '',
    color: '#e6c877', cardBack: 'standard', xp: 120,
    ladder: { points: 25, games: 2, wins: 1, seconds: 0, lasts: 0, bestPlace: 1 },
    categories: {}, achievements: {}, counters: { exactRounds: 0, exactCountedGames: {} } };
  const rsNeu = await post('/api/profile/restore', { profile: { ...alt, id: 'p-reset-restore', name: 'WiederDa' }, snapshot: snapNeu });
  assert.ok(!rsNeu.reset, 'Restore mit aktueller Generation faelschlich als Reset abgelehnt');
  assert.ok(store().players['p-reset-restore'], 'Restore mit aktueller Generation hat das Profil nicht wiederhergestellt');
  assert.strictEqual(rsNeu.progress.xp, 120, 'Restore mit aktueller Generation hat den Fortschritt nicht übernommen');

  console.log('OK Reset-Identität: Nur Erstellen-Ablauf/Restore (laufende Generation) legt Profile an – Heartbeat & Co. nicht mehr');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
