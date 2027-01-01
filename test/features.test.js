'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const E = require('../engine');
const R = require('../ranking');

// Tages-Challenge OHNE Datums-Seed (Dennis, 31.12.2026): Die Variante
// des Tages ist für alle gleich (deterministisch aus dem Datum, siehe
// Varianten-Block unten), aber die Kartenfolge ist für jeden Spieler
// und jeden Versuch zufällig. Daily-Tische werden deshalb – genau wie
// vom Server (server.js) – OHNE Seed erzeugt.
{
  const dv = E.dailyVariant('2026-12-28');
  const t = E.createTable({ daily:true, dailyDate:'2026-12-28', dailySpec: dv, profile:{id:'p1',name:'Dennis'} });
  assert.strictEqual(t.seed, null, 'Daily-Tisch hat keinen Seed');
  assert.strictEqual(t.rngState, null, 'Daily-Tisch hat keinen Seed-Zustand');
  assert.strictEqual(t.dealRngState, null, 'Daily-Tisch hat keinen Karten-Seed-Zustand');
  assert.strictEqual(E.tableRng(t), Math.random, 'Daily-Tisch: Tisch-Zufall ist Math.random');
  assert.strictEqual(E.dealRng(t), Math.random, 'Daily-Tisch: Austeilen ist Math.random (eigene Folge pro Spieler)');
  // Der Server darf Daily-Tischen keinen Datums-Seed mehr mitgeben.
  const serverSrc = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(!/seed:\s*b\.daily/.test(serverSrc), 'server.js setzt für Daily-Tische wieder einen Seed');
  assert.ok(!serverSrc.includes("'shadowtrick-daily-' + dailyDate"), 'server.js baut wieder einen Datums-Seed für Daily-Tische');
  // Normale Spiele unverändert ohne Seed.
  const normal = E.createTable({ profile:{id:'p1',name:'Dennis'} });
  assert.strictEqual(normal.seed, null, 'normales Spiel hat keinen Seed');
  assert.strictEqual(normal.rngState, null, 'normales Spiel hat keinen Seed-Zustand');
  assert.strictEqual(normal.dealRngState, null, 'normales Spiel hat keinen Karten-Seed-Zustand');
  assert.strictEqual(E.tableRng(normal), Math.random, 'normale Spiele bleiben un-geseedet zufällig');
  assert.strictEqual(E.dealRng(normal), Math.random, 'Austeilen normaler Spiele bleibt un-geseedet zufällig');
  console.log('OK Tages-Challenge: kein Datums-Seed – Variante datumsdeterministisch, Kartenfolge pro Spieler zufällig');
}

// Tages-Challenge-Varianten (Dennis): Rotation nach Datum – gleicher
// Tag = gleiche Variante für alle, verschiedene Tage = Abwechslung.
{
  const v1 = E.dailyVariant('2027-03-05');
  assert.deepStrictEqual(E.dailyVariant('2027-03-05'), v1, 'gleicher Tag = gleiche Variante');
  assert.ok(v1.title && v1.description.includes(v1.modeLabel), 'Variante hat Titel + Beschreibung');
  assert.ok(v1.description.includes(`${v1.playerCount} Spieler`), 'Beschreibung nennt Spielerzahl');
  // Über einen Monat müssen mehrere verschiedene Varianten drankommen.
  const keys = new Set();
  for (let d = 1; d <= 31; d++) keys.add(E.dailyVariant(`2027-03-${String(d).padStart(2, '0')}`).key);
  assert.ok(keys.size >= 6, 'Rotation bringt Abwechslung über den Monat: ' + keys.size + ' Varianten');
  // Zwei konkrete, verschiedene Tage mit verschiedener Variante finden.
  let pair = null;
  for (let d = 1; d < 31 && !pair; d++) {
    const a = E.dailyVariant(`2027-03-${String(d).padStart(2, '0')}`);
    const b = E.dailyVariant(`2027-03-${String(d + 1).padStart(2, '0')}`);
    if (a.key !== b.key) pair = [a, b];
  }
  assert.ok(pair, 'zwei verschiedene Tage liefern verschiedene Varianten');
  // Jede Variante lässt sich als Daily-Tisch anlegen und stimmt mit
  // ihrer Beschreibung überein (Spielerzahl, Runden, Stärke, Twists).
  for (const key of keys) {
    const v = [...Array(31)].map((_, i) => E.dailyVariant(`2027-03-${String(i + 1).padStart(2, '0')}`)).find(x => x.key === key);
    const t = E.createTable({ daily: true, dailyDate: '2027-03-05', dailySpec: v, mode: v.mode, specials: v.specials, bidMode: v.bidMode, seed: 's', profile: { id: 'p1', name: 'Dennis' } });
    assert.strictEqual(t.mode, v.mode, key + ': Paket');
    assert.strictEqual(t.bidMode, v.bidMode, key + ': Ansage-Modus');
    assert.strictEqual(t.playerCount, v.playerCount, key + ': Spielerzahl');
    assert.strictEqual(t.difficulty, v.difficulty, key + ': Bot-Stärke');
    assert.strictEqual(t.einfarbig, v.einfarbig, key + ': Einfarben-Fluch');
    assert.strictEqual(t.grossmagier, v.grossmagier, key + ': Großmagier-Modus');
    assert.strictEqual(t.trumpFirstRound, v.trumpFirstRound, key + ': Runde 1 mit Trumpf');
    if (v.rounds === 'turnier') assert.strictEqual(t.tournament, true, key + ': Turnier-Leiter');
    else assert.strictEqual(t.totalRounds, v.totalRounds, key + ': Runden');
  }
  // Ohne dailySpec bleibt die alte feste Konfiguration (4/8/Aufsteiger).
  const fix = E.createTable({ daily: true, dailyDate: '2027-03-05', profile: { id: 'p1', name: 'Dennis' } });
  assert.strictEqual(fix.playerCount, 4); assert.strictEqual(fix.totalRounds, 8);
  assert.strictEqual(fix.difficulty, 'schatten');
  console.log('OK Tages-Challenge: Varianten rotieren datums-deterministisch, Beschreibung passt zum Tisch');
}

// Emotes + Spam-Schutz
{
  const t = E.createTable({ profile:{id:'p1',name:'Dennis'} });
  const e = E.sendEmote(t, 0, 'gg', 1000);
  assert.strictEqual(e.text, 'Gutes Spiel!');
  assert.throws(() => E.sendEmote(t, 0, 'gg', 2000), /Emote-Pause/);
  E.sendEmote(t, 0, 'wow', 4500);
  assert.strictEqual(E.viewFor(t,0).emotes.length, 2);
}

// Verlauf + Erfolge-Flags über einen echten Stich (Bannkreis gegen Drache)
{
  const t = E.createTable({ playerCount:3, profile:{id:'p1',name:'Dennis'} });
  E.startGame(t);
  t.phase='playing'; t.round=2; t.trump=null; t.trick=[]; t.current=0; t.leader=0;
  t.players[0].hand=['sonder-bannkreis','rot-01'];
  t.players[1].hand=['sonder-drache','rot-02'];
  t.players[2].hand=['blau-13','rot-03'];
  t.players.forEach(p=>{p.bid=1;p.tricks=0;});
  // Bannkreis ohne Trumpf als erste Karte: Farbe wird gewählt (neue Regel).
  E.playCard(t,0,'sonder-bannkreis','rot'); E.playCard(t,1,'sonder-drache'); E.playCard(t,2,'rot-03');
  E.finishTrick(t);
  assert.strictEqual(t.players[0].stats.bannVsDrache, true);
  assert.strictEqual(t.trickHistory.length, 1);
  assert.strictEqual(t.trickHistory[0].plays.length, 3);
}

// Erfolge + Tages-Rangliste + Freunde/Presence/Einladung
{
  const store = R.emptyStore();
  const t = E.createTable({ daily:true, dailyDate:'2026-12-28', seed:'s', profile:{id:'p1',name:'Dennis'} });
  R.upsertProfile(store, { id:'p1', name:'Dennis' }); // Profil entsteht im Erstellen-Ablauf, nicht durch die Wertung
  E.startGame(t); t.phase='gameEnd';
  t.players[0].score=120; t.players[0].stats.maxExactBid=10; t.players[0].stats.bombeLast=true;
  const award = R.recordGame(store, t, '2026-12-28');
  assert.ok(award.dailyAward);
  assert.strictEqual(R.dailyLeaderboard(store,'2026-12-28').list[0].score, 120);
  const ach = R.achievementsFor(store,'p1');
  assert.ok(ach.achievements.find(a=>a.id==='exact-10').unlocked);
  assert.ok(ach.achievements.find(a=>a.id==='daily-win').unlocked);
  assert.ok(ach.unlockedCardBacks.includes('phoenix'));
  assert.strictEqual(R.recordGame(store,t,'2026-12-28'), null); // keine Doppelwertung
  // Genau EINE offene Challenge pro Tag (Dennis): Die vom Vortag
  // verfällt – kein Nachholen, kein Aufsammeln.
  {
    const s2 = R.emptyStore();
    R.upsertProfile(s2, { id:'p1', name:'Dennis' });
    s2.daily['2026-12-27'] = { p1:{ profileId:'p1', score:50, games:1, at:1 } };
    const board2 = R.dailyLeaderboard(s2, '2026-12-28');
    assert.deepStrictEqual(board2.list, [], 'Tages-Rangliste zeigt nur den laufenden Tag');
    assert.strictEqual(s2.daily['2026-12-27'], undefined, 'Vortages-Challenge ist nicht verfallen');
    assert.strictEqual(R.dailyStatus(s2,'2026-12-28','p1').open, true, 'Heutige Challenge muss offen sein');
    s2.daily['2026-12-28'] = { p1:{ profileId:'p1', score:70, games:1, at:2 } };
    const st2 = R.dailyStatus(s2,'2026-12-28','p1');
    assert.strictEqual(st2.done, true, 'Heutige Challenge nach Ergebnis nicht erledigt');
    assert.strictEqual(st2.score, 70);
    // Über Mitternacht gelaufenes Spiel: zählt NICHT als Tages-
    // Ergebnis nach (kein Nachholen), wird aber normal gewertet.
    const tLate = E.createTable({ daily:true, dailyDate:'2026-12-27', seed:'s', profile:{id:'p1',name:'Dennis'} });
    E.startGame(tLate); tLate.phase='gameEnd'; tLate.players[0].score=200;
    const lateAward = R.recordGame(s2, tLate, '2026-12-28');
    assert.ok(lateAward && !lateAward.dailyAward, 'Verfallene Challenge wurde als Tages-Ergebnis gewertet');
    assert.strictEqual(R.dailyStatus(s2,'2026-12-28','p1').score, 70, 'Verfallenes Spiel hat das Tages-Ergebnis verändert');
    console.log('features.test.js Tages-Challenge: eine pro Tag, Vortag verfällt OK');
  }
  // Wochen-Challenge (v129): Alle 7 Tages-Challenges einer Woche
  // (Fr–Do; die Challenge-Woche startet am Freitag) schalten die
  // Wochen-Belohnung frei (Kartenrücken + Titel, dauerhaft),
  // Wochen-Punkte = Summe der Tages-Bestwerte, Rotation
  // deterministisch.
  {
    assert.strictEqual(R.berlinWeekKey('2026-12-25'), '2026-12-25', 'Freitag eröffnet die Woche');
    assert.strictEqual(R.berlinWeekKey('2026-12-31'), '2026-12-25', 'Donnerstag gehört zur selben Freitag-Woche');
    assert.strictEqual(R.berlinWeekKey('2027-01-01'), '2027-01-01', 'Neuer Freitag = neue Woche');
    assert.notStrictEqual(R.berlinWeekKey('2026-12-31'), R.berlinWeekKey('2027-01-01'), 'Do 31.12. und Fr 01.01. liegen in verschiedenen Wochen');
    assert.strictEqual(R.berlinWeekKey('2027-01-07'), '2027-01-01', 'Fr 01.01. und Do 07.01. liegen in derselben Woche');
    const r0 = R.weeklyRewardFor('2026-12-25'), r1 = R.weeklyRewardFor('2027-01-01'),
      r2 = R.weeklyRewardFor('2027-01-08'), r3 = R.weeklyRewardFor('2027-01-15');
    assert.strictEqual(r0.key, 'mondphasen', 'Woche ab Fr 25.12.2026 = Mondphasen (Index 0)');
    assert.strictEqual(r1.key, 'sternenrunen', 'Woche ab Fr 01.01.2027 = Sternenrunen (Index 1)');
    assert.strictEqual(r2.key, 'drachenauge', 'Woche ab Fr 08.01.2027 = Drachenauge (Index 2)');
    assert.ok(r0.key !== r1.key && r1.key !== r2.key && r0.key !== r2.key, 'Rotation: 3 verschiedene Wochen-Belohnungen');
    assert.strictEqual(r3.key, r0.key, 'Rotation wiederholt sich nach 3 Wochen');
    const s3 = R.emptyStore();
    R.upsertProfile(s3, { id:'p1', name:'Dennis' });
    const days = ['2026-12-25','2026-12-26','2026-12-27','2026-12-28','2026-12-29','2026-12-30','2026-12-31'];
    let lastAward = null;
    days.forEach((day, i) => {
      const td = E.createTable({ daily:true, dailyDate:day, seed:'s', profile:{id:'p1',name:'Dennis'} });
      E.startGame(td); td.phase='gameEnd'; td.players[0].score = 100 + i * 10;
      lastAward = R.recordGame(s3, td, day);
      assert.ok(lastAward && lastAward.dailyAward, 'Tages-Abschluss muss gewertet werden: ' + day);
      if (i < 6) assert.ok(!lastAward.dailyAward.awards[0].weeklyUnlock, 'Vor Tag 7 keine Wochen-Freischaltung');
    });
    const unlock = lastAward.dailyAward.awards[0].weeklyUnlock;
    assert.ok(unlock, 'Am 7. Tag muss die Wochen-Belohnung freischalten');
    assert.strictEqual(unlock.key, r0.key, 'Freischaltung = Belohnung dieser Woche');
    assert.deepStrictEqual(s3.players.p1.weeklyUnlocks, [r0.key], 'weeklyUnlocks im Profil');
    const weekEntry = s3.weekly['2026-12-25'].p1;
    assert.strictEqual(Object.keys(weekEntry.days).length, 7, '7 Tage in der Wochen-Wertung');
    assert.strictEqual(weekEntry.points, 100+110+120+130+140+150+160, 'Wochen-Punkte = Summe der Tages-Bestwerte');
    // Rücken + Titel sind im Profil verfügbar (dauerhaft).
    const ach3 = R.achievementsFor(s3, 'p1');
    assert.ok(ach3.unlockedCardBacks.includes(r0.back), 'Wochen-Rücken freigeschaltet');
    assert.ok(ach3.unlockedTitles.includes(r0.title), 'Wochen-Titel freigeschaltet');
    assert.ok(ach3.titles.find(x => x.title === r0.title && x.unlocked), 'Wochen-Titel in der Titel-Liste als freigeschaltet');
    // Freischaltung erscheint einmalig als „neu“ und lässt sich abhaken.
    assert.ok(R.newUnlocksFor(s3, 'p1').some(u => u.id === 'weekly:' + r0.key), 'Wochen-Freischaltung als neu gemeldet');
    R.markUnlocksSeen(s3, 'p1', ['weekly:' + r0.key]);
    assert.ok(!R.newUnlocksFor(s3, 'p1').some(u => u.id === 'weekly:' + r0.key), 'Wochen-Freischaltung nach Abhaken nicht mehr neu');
    // Wochen-Status: Struktur + laufende Woche (deterministisch aus
    // dem heutigen Berlin-Datum abgeleitet).
    const ws = R.weeklyStatus(s3, 'p1');
    assert.strictEqual(ws.weekKey, R.berlinWeekKey(R.berlinDateKey()), 'weeklyStatus nutzt die laufende Woche');
    assert.ok(R.WEEKLY_REWARDS.some(r => r.key === ws.reward.key), 'weeklyStatus liefert eine gültige Belohnung');
    assert.ok(Array.isArray(ws.list), 'weeklyStatus liefert eine Liste');
    console.log('features.test.js Wochen-Challenge: 7 Tage → Rücken + Titel, Punkte, Rotation OK');
  }
  // Login-Challenge (v129): 3 aufeinanderfolgende Berlin-Tage mit
  // Profil → Titel „Treuer Schatten" (dauerhaft). Selber Tag zählt
  // einmal, Lücke setzt auf 1 zurück, Freischaltung exakt bei Tag 3
  // und nur einmal; Gäste zählen nicht.
  {
    const sl = R.emptyStore();
    R.upsertProfile(sl, { id:'p1', name:'Dennis' });
    // Gäste / unbekannte Profile: keine Zählung, kein Profil-Eintrag.
    assert.strictEqual(R.recordLoginChallenge(sl, '', '2026-12-29'), null, 'Gast ohne Profil-ID wird gezählt');
    assert.strictEqual(R.recordLoginChallenge(sl, 'gibts-nicht', '2026-12-29'), null, 'unbekanntes Profil wird gezählt');
    assert.strictEqual(R.loginChallengeStatus(sl, '').guest, true, 'Gast-Status ohne Profil');
    assert.strictEqual(R.loginChallengeStatus(sl, 'p1').daysDone, 0, 'Start bei 0 Tagen');
    let st = R.recordLoginChallenge(sl, 'p1', '2026-12-29');
    assert.strictEqual(st.daysDone, 1, 'Tag 1 zählt');
    assert.strictEqual(st.unlocked, false, 'Tag 1 schaltet noch nichts frei');
    st = R.recordLoginChallenge(sl, 'p1', '2026-12-29');
    assert.strictEqual(st.daysDone, 1, 'selber Tag zählt nicht doppelt (idempotent)');
    assert.strictEqual(st.unlocked, false, 'selber Tag schaltet nichts frei');
    st = R.recordLoginChallenge(sl, 'p1', '2026-12-30');
    assert.strictEqual(st.daysDone, 2, 'Folgetag: Serie steigt auf 2');
    assert.strictEqual(st.done, false, 'Tag 2 noch nicht geschafft');
    st = R.recordLoginChallenge(sl, 'p1', '2027-01-01'); // 31.12. ausgelassen
    assert.strictEqual(st.daysDone, 1, 'Lücke setzt die Serie auf 1 zurück');
    assert.strictEqual(st.done, false, 'nach Lücke nicht geschafft');
    st = R.recordLoginChallenge(sl, 'p1', '2027-01-02');
    assert.strictEqual(st.daysDone, 2, 'Serie steigt wieder (Tag 2)');
    assert.ok(!R.newUnlocksFor(sl, 'p1').some(u => u.id === R.LOGIN_CHALLENGE_UNLOCK_ID), 'vor Tag 3 keine Freischaltung als neu');
    st = R.recordLoginChallenge(sl, 'p1', '2027-01-03');
    assert.strictEqual(st.done, true, 'Tag 3: Challenge geschafft');
    assert.strictEqual(st.daysDone, 3, 'Tag 3: 3 von 3');
    assert.strictEqual(st.unlocked, true, 'Freischaltung exakt bei Tag 3');
    st = R.recordLoginChallenge(sl, 'p1', '2027-01-04');
    assert.strictEqual(st.unlocked, false, 'Freischaltung nur einmal');
    assert.strictEqual(st.done, true, 'Geschafft bleibt dauerhaft');
    // Titel ist über denselben Mechanismus wie Wochen-Titel da:
    // Overlay-Eintrag + Titel-Liste + UNLOCK-Auswahl.
    assert.ok(R.newUnlocksFor(sl, 'p1').some(u => u.id === R.LOGIN_CHALLENGE_UNLOCK_ID && u.title === 'Treuer Schatten'),
      'Login-Freischaltung erscheint als neu (Overlay)');
    const ach = R.achievementsFor(sl, 'p1');
    assert.ok(ach.unlockedTitles.includes('Treuer Schatten'), 'Titel in unlockedTitles');
    assert.ok(ach.titles.find(x => x.title === 'Treuer Schatten' && x.unlocked), 'Titel in der Titel-Liste freigeschaltet');
    R.markUnlocksSeen(sl, 'p1', [R.LOGIN_CHALLENGE_UNLOCK_ID]);
    assert.ok(!R.newUnlocksFor(sl, 'p1').some(u => u.id === R.LOGIN_CHALLENGE_UNLOCK_ID), 'nach Abhaken nicht mehr neu');
    // Migrationssicherheit: Altprofil ohne loginChallenge-Feld wird
    // von ensureStore/ensureProfileProgress sauber normalisiert.
    const old = R.emptyStore();
    old.players.p9 = { id:'p9', name:'Alt', categories:{}, achievements:{}, counters:{}, ladder:{ points:20, games:0, wins:0, seconds:0, lasts:0, bestPlace:null } };
    R.ensureStore(old);
    assert.deepStrictEqual(old.players.p9.loginChallenge, { streak:0, lastDay:null, done:false }, 'Altprofil bekommt leeren Login-Stand');
    console.log('features.test.js Login-Challenge: Serie/Lücke/Idempotenz/Freischaltung OK');
  }
  // Freischalt-Overlays: Neue Erfolge sind genau einmal „neu“ – nach
  // dem Als-gesehen-Markieren (serverseitig im Profil) kommen sie
  // nicht wieder, auch nicht über achievementsFor.
  const fresh = R.newUnlocksFor(store,'p1');
  assert.ok(fresh.length >= 2 && fresh.some(a=>a.id==='exact-10'), 'neue Erfolge werden als neu gemeldet');
  assert.ok(fresh.find(a=>a.id==='exact-10').cardBack === 'phoenix', 'Belohnung (Kartenrücken) hängt am Eintrag');
  assert.deepStrictEqual(R.achievementsFor(store,'p1').newUnlocks.map(a=>a.id), fresh.map(a=>a.id), 'achievementsFor liefert dieselben Neuigkeiten');
  R.markUnlocksSeen(store,'p1', fresh.map(a=>a.id));
  assert.deepStrictEqual(R.newUnlocksFor(store,'p1'), [], 'nach dem Anzeigen nichts mehr neu');
  assert.deepStrictEqual(R.achievementsFor(store,'p1').newUnlocks, [], 'auch in achievementsFor nichts mehr neu');
  R.markUnlocksSeen(store,'p1', ['gibt-es-nicht']);
  assert.deepStrictEqual(R.newUnlocksFor(store,'p1'), [], 'fremde IDs werden nicht als gesehen übernommen');
  // Neustart-Simulation: Store wird serialisiert und neu gelesen
  // (Deploy/Prozess-Neustart) – Gezeigtes bleibt gezeigt.
  const storeReloaded = JSON.parse(JSON.stringify(store));
  assert.deepStrictEqual(R.newUnlocksFor(storeReloaded,'p1'), [], 'nach Neustart-Simulation wieder als neu gemeldet');
  // Snapshot-Sicherung: unlockSeen steckt im Fortschritts-Snapshot und
  // eine Wiederherstellung lässt Gezeigtes nicht wieder auferstehen.
  const snap = R.progressSnapshotOf(storeReloaded.players.p1);
  assert.ok(Array.isArray(snap.unlockSeen) && snap.unlockSeen.includes('exact-10'), 'unlockSeen fehlt im Snapshot');
  const store2 = R.emptyStore();
  R.upsertProfile(store2, { id:'p1', name:'Dennis' });
  store2.players.p1.achievements = { ...storeReloaded.players.p1.achievements };
  assert.ok(R.newUnlocksFor(store2,'p1').length >= 2, 'Kontrolle: ohne Gesehen-Status wären die Erfolge neu');
  R.mergeProgressSnapshot(store2, snap);
  assert.deepStrictEqual(R.newUnlocksFor(store2,'p1'), [], 'nach Snapshot-Wiederherstellung wieder als neu gemeldet');
  // Umgekehrt: Ein Snapshot OHNE Gesehen-Status darf einen vorhandenen
  // serverseitigen Gesehen-Status nicht löschen.
  const snapOhneSeen = { ...snap }; delete snapOhneSeen.unlockSeen;
  R.mergeProgressSnapshot(storeReloaded, snapOhneSeen);
  assert.deepStrictEqual(R.newUnlocksFor(storeReloaded,'p1'), [], 'Snapshot ohne unlockSeen löscht den Gesehen-Status');
  R.upsertProfile(store,{id:'p2',name:'Sophia'});
  // Freundschaft nur mit Annahme: „add“ schickt erst eine Anfrage.
  assert.strictEqual(R.setFriend(store,'p1','p2',true), true);
  assert.strictEqual(R.friendState(store,'p1','p2'), 'outgoing');
  assert.strictEqual(R.friendsData(store,'p1','').friends.length, 0);
  assert.strictEqual(R.friendsData(store,'p2','').requestsIn[0].name, 'Dennis');
  assert.strictEqual(R.respondFriendRequest(store,'p2','p1',true), true);
  assert.strictEqual(R.friendState(store,'p1','p2'), 'friends');
  assert.strictEqual(R.friendsData(store,'p1','soph').friends[0].name, 'Sophia');
  const hb = R.heartbeat(store,{id:'p2',name:'Sophia'});
  assert.ok(hb.ok);
  assert.strictEqual(R.friendsData(store,'p1','').friends[0].online, true);
  R.addInvite(store,'p1','p2','t123');
  assert.strictEqual(R.heartbeat(store,{id:'p2',name:'Sophia'}).invites[0].tableId, 't123');
}

// Turnierserie entfernt (Dennis, 01.01.2027, v130): Spiele sind
// immer Einzelspiele – auch mit seriesGames-Wunsch entsteht keine
// Serie, die Ansicht zeigt series: null.
{
  const t = E.createTable({ seriesGames:3, profile:{id:'p1',name:'Dennis'} });
  assert.strictEqual(t.series, null, 'Turnierserie entfernt: createTable darf keine Serie anlegen');
  assert.strictEqual(E.viewFor(t,0).series, null, 'Turnierserie entfernt: view.series muss null sein');
}

// Profil-Bereinigung v130 (Dennis): Die zwei Alt-Profile werden beim
// Store-Laden restlos entfernt (inkl. Freundes-Verweisen), Haupt-
// profil/Ka05/Luna bleiben unberührt; die Bereinigung läuft einmalig.
{
  const store = R.emptyStore();
  const mk = (id, name) => ({ id, name, avatar: null, title: '', color: '', categories: {} });
  store.players['p-my9afk82-820bw3v3'] = mk('p-my9afk82-820bw3v3', 'Stichjäger Dennis');
  store.players['p-my9903ks-h148m15p'] = mk('p-my9903ks-h148m15p', 'Testprofil Jochen');
  store.players['p-my9ow5l2-7tr4h195'] = mk('p-my9ow5l2-7tr4h195', 'Dennis');
  store.players['p-mya2meg0-zarjoute'] = mk('p-mya2meg0-zarjoute', 'Ka05');
  store.players['p-myac3pwy-ceydvyty'] = mk('p-myac3pwy-ceydvyty', 'Luna');
  store.friends['p-my9ow5l2-7tr4h195'] = ['p-my9afk82-820bw3v3', 'p-mya2meg0-zarjoute'];
  store.friendRequests.push({ from: 'p-my9903ks-h148m15p', to: 'p-my9ow5l2-7tr4h195', at: 1 });
  R.ensureStore(store);
  assert.ok(!store.players['p-my9afk82-820bw3v3'], 'Purge v130: Alt-Profil Stichjäger Dennis nicht entfernt');
  assert.ok(!store.players['p-my9903ks-h148m15p'], 'Purge v130: Testprofil Jochen nicht entfernt');
  for (const keep of ['p-my9ow5l2-7tr4h195', 'p-mya2meg0-zarjoute', 'p-myac3pwy-ceydvyty'])
    assert.ok(store.players[keep], 'Purge v130: geschütztes Profil fehlt: ' + keep);
  assert.deepStrictEqual(store.friends['p-my9ow5l2-7tr4h195'], ['p-mya2meg0-zarjoute'],
    'Purge v130: Freundes-Verweis auf Alt-Profil nicht bereinigt');
  assert.strictEqual(store.friendRequests.length, 0, 'Purge v130: Anfrage des Testprofils nicht bereinigt');
  assert.strictEqual(store.profilePurgeV130, true, 'Purge v130: Einmal-Flag fehlt');
}

// Bewohner-Titel (Dennis, v130): Jeder der 27 Bewohner trägt einen
// Titel aus dem Katalog, deterministisch pro ID zugeordnet.
{
  const store = R.emptyStore();
  R.seedAiResidents(store);
  const residents = R.aiProfiles(store);
  assert.strictEqual(residents.length, 27, 'Bewohner-Pool muss 27 sein');
  for (const p of residents) {
    assert.ok(p.title && R.AI_RESIDENT_TITLES.includes(p.title),
      'Bewohner ohne Katalog-Titel: ' + p.id);
    assert.strictEqual(p.title, R.aiResidentTitle(p.id),
      'Bewohner-Titel nicht deterministisch: ' + p.id);
  }
}

// Client-Marker
{
  const app = fs.readFileSync(path.join(__dirname,'..','public','app.js'),'utf8');
  for (const marker of ['menu-daily','prof-achievements','menu-friends','showEmotes','showHistory','requestRematch','cardback-grid'])
    assert.ok(app.includes(marker), 'Client-Marker fehlt: '+marker);
  for (const gone of ['next-series', 'series-games', 'Turnierserie (mehrere Spiele'])
    assert.ok(!app.includes(gone), 'Turnierserie-Überrest im Client: '+gone);
  assert.ok(!app.includes('Ansagen. Stiche. Sonderkarten.'), 'Banner-Satz muss raus sein');
}
console.log('features.test.js OK');

// Titel-Freischaltung: Serien, Niederlagen, Abstufungen.
{
  const R = require('../ranking');
  const store = R.emptyStore();
  R.upsertProfile(store, { id:'p1', name:'Dennis' }); // Wertung setzt ein vorhandenes Profil voraus
  const mk = (id, won) => ({ id, phase:'gameEnd', difficulty:'bannkreis', playerCount:4, totalRounds:8,
    players:[{seat:0,claimed:true,isBot:false,profileId:'p1',name:'Dennis',score:won?100:0,stats:{exactRounds:5}},
      {seat:1,claimed:true,isBot:true,score:won?0:100}] });
  for (let i=0;i<3;i++) R.recordGame(store, mk('g'+i, true));
  let a = R.achievementsFor(store,'p1');
  if (!a.unlockedTitles.includes('Feuerlauf')) throw new Error('Feuerlauf nicht freigeschaltet');
  if (!a.titles.some(t=>t.title==='Untoter' && !t.unlocked && t.desc.includes('10'))) throw new Error('Titel-Bedingung fehlt');
  for (let i=0;i<3;i++) R.recordGame(store, mk('l'+i, false));
  a = R.achievementsFor(store,'p1');
  if (!a.unlockedTitles.includes('Pechvogel')) throw new Error('Pechvogel nicht freigeschaltet');
  console.log('features.test.js Titel-Freischaltung OK');
}

// Gast: GAST-Kennzeichnung, keine Profil-ID, keine Ranglisten-Wertung.
{
  const t = E.createTable({ playerCount:4, profile:{ guest:true, id:'p-gast', name:'Kalle' } });
  assert.strictEqual(t.players[0].isGuest, true);
  assert.strictEqual(t.players[0].profileId, null, 'Gast darf keine Profil-ID haben');
  assert.strictEqual(t.players[0].title, 'Gast');
  const j = E.joinTable(t, 'Sophia', 'tok-s', { id:'p-sophia', name:'Sophia' });
  assert.strictEqual(j.isGuest, false);
  const g = E.joinTable(t, 'Uwe', 'tok-u', { guest:true, name:'Uwe' });
  assert.strictEqual(g.isGuest, true);
  const view = E.viewFor(t, 0);
  assert.strictEqual(view.players[0].isGuest, true, 'GAST-Badge-Daten fehlen in Ansicht');
  assert.strictEqual(view.players[1].isGuest, false);
  E.startGame(t);
  assert.strictEqual(t.players[3].isBot, true);
  assert.strictEqual(t.players[3].isGuest, false, 'Bot ist kein Gast');
  t.phase = 'gameEnd'; t.players[0].score = 200;
  const store = R.emptyStore();
  R.upsertProfile(store, { id:'p-sophia', name:'Sophia' }); // Wertung setzt ein vorhandenes Profil voraus
  const award = R.recordGame(store, t);
  assert.ok(award, 'Profil-Spielerin wird gewertet');
  assert.ok(!award.awards.some(a => a.seat === 0), 'Gast in Ranglisten-Wertung');
  assert.ok(!Object.values(store.players).some(p => p.name === 'Kalle'), 'Gast in Rangliste');
  console.log('features.test.js Gast OK');
}

// Hauptmenü-Lobby: Online-Zähler, alle Profile, Chat + Spam-Schutz.
{
  const store = R.emptyStore();
  const now = 1700000000000;
  R.upsertProfile(store, { id:'p1', name:'Dennis', avatar:'rot-zauberer', title:'Feuerlauf', color:'#e6c877' });
  R.upsertProfile(store, { id:'p2', name:'Sophia', avatar:'sonder-fee', title:'Nebelfee', color:'#b48ce0' });
  R.upsertProfile(store, { id:'p3', name:'Alter Spieler', avatar:'rot-narr', title:'Pechvogel' });
  R.heartbeat(store, { id:'p1', name:'Dennis' }, now);
  R.heartbeat(store, { id:'p2', name:'Sophia' }, now - 1000);
  store.presence.p3 = now - 36000;
  R.setFriend(store, 'p1', 'p2', true);
  let lobby = R.lobbyData(store, 'p1', now);
  assert.strictEqual(lobby.onlinePlayers, 2, 'Online-Zähler falsch');
  assert.strictEqual(lobby.profileCount, 3, 'Profil-Zähler falsch');
  assert.strictEqual(lobby.profiles.length, 3, 'Nicht alle Profile gelistet');
  assert.strictEqual(lobby.profiles.find(p=>p.id==='p1').own, true);
  // Vor der Annahme keine Freundschaft, nur offene Anfrage.
  assert.strictEqual(lobby.profiles.find(p=>p.id==='p2').friend, false);
  assert.strictEqual(lobby.profiles.find(p=>p.id==='p2').friendState, 'outgoing');
  R.respondFriendRequest(store, 'p2', 'p1', true);
  lobby = R.lobbyData(store, 'p1', now);
  assert.strictEqual(lobby.profiles.find(p=>p.id==='p2').friend, true);
  assert.strictEqual(lobby.profiles.find(p=>p.id==='p3').online, false);
  assert.strictEqual(lobby.canChat, true);
  assert.strictEqual(R.lobbyData(store, '', now).canChat, false, 'Gast darf nicht schreiben');

  const msg = R.addChatMessage(store, { id:'p1', name:'Dennis' }, '  Moin   zusammen!  ', now);
  assert.strictEqual(msg.text, 'Moin zusammen!');
  assert.strictEqual(msg.title, 'Feuerlauf');
  assert.throws(() => R.addChatMessage(store, { id:'p1', name:'Dennis' }, 'Nochmal', now + 1000), /Kurz warten/);
  assert.throws(() => R.addChatMessage(store, { id:'p1', name:'Dennis' }, 'Moin zusammen!', now + 3000), /gerade schon/);
  assert.throws(() => R.addChatMessage(store, { id:'p2', name:'Sophia' }, 'x'.repeat(241), now + 3000), /höchstens 240/);
  assert.throws(() => R.addChatMessage(store, { guest:true, name:'Gast' }, 'Hallo', now + 3000), /Nur mit Profil/);
  R.addChatMessage(store, { id:'p2', name:'Sophia' }, 'Moin Dennis!', now + 3000);
  lobby = R.lobbyData(store, 'p2', now + 3000);
  assert.strictEqual(lobby.chat.length, 2);
  assert.strictEqual(lobby.chat[1].own, true);
  assert.strictEqual(lobby.chat[0].avatar, 'rot-zauberer');

  for (let i = 0; i < 205; i++)
    R.addChatMessage(store, { id:'p1', name:'Dennis' }, 'Nachricht ' + i, now + 20000 + i * 3000);
  assert.strictEqual(store.chat.length, R.CHAT_MAX_MESSAGES, 'Chat wird nicht begrenzt gespeichert');
  assert.strictEqual(store.chat[store.chat.length - 1].text, 'Nachricht 204');
  assert.strictEqual(R.lobbyData(store, 'p1', now + 700000).chat.length, 80, 'Anzeige nicht auf letzte 80 begrenzt');
  // Gleiches Profil mehrfach (App + Browser + Reconnect) = 1 Spieler.
  const dedupeStore = R.emptyStore();
  R.heartbeat(dedupeStore, { id:'p-dennis', name:'Dennis' }, now);
  R.heartbeat(dedupeStore, { id:'p-dennis', name:'Dennis' }, now + 1000);
  R.heartbeat(dedupeStore, { id:'p-dennis', name:'Dennis' }, now + 2000);
  assert.strictEqual(R.lobbyData(dedupeStore, 'p-dennis', now + 2000).onlinePlayers, 1,
    'Gleiches Profil wurde mehrfach als online gezählt');
  assert.strictEqual(R.lobbyData(dedupeStore, 'p-dennis', now + 2000 + R.PRESENCE_TTL_MS).onlinePlayers, 0,
    'Geister-Session verfällt nicht nach TTL');
  dedupeStore.presence['p-dennis'] = now + 999999;
  assert.strictEqual(R.lobbyData(dedupeStore, 'p-dennis', now).onlinePlayers, 0,
    'Presence aus der Zukunft zählt als Geist');
  console.log('features.test.js Hauptmenü-Lobby OK');
}

// Titel/Level/Ladder: EP pro Spiel + Erfolge, Ladder nur gegen Menschen.
{
  const R = require('../ranking');
  assert.deepStrictEqual([0,99,100,299,300,600,1000,4500].map(x=>R.levelFromXp(x)),
    [1,1,2,2,3,4,5,10], 'Level-Kurve falsch');
  assert.deepStrictEqual(R.progressForXp(160),
    { xp:160, level:2, currentLevelXp:100, nextLevelXp:300, intoLevel:60,
      neededForNext:140, progressPercent:30 }, 'Level-Fortschritt falsch');
  assert.deepStrictEqual([3,4,5,6].map(n=>[1,2,n-1,n].map(p=>R.ladderDelta(n,p))),
    [[6,0,0,-6],[7,2,-2,-7],[8,3,-3,-8],[10,4,-4,-10]],
    'Ladder-Platzierungen falsch');
  assert.strictEqual(R.ladderDelta(4,1,2), 5, 'Ladder-Gleichstand Sieger falsch');
  assert.strictEqual(R.ladderDelta(4,3,2), -4, 'Ladder-Gleichstand Letzte falsch');
  assert.strictEqual(R.LADDER_START, 20, 'Ladder-Start muss 20 sein (Bronze 3)');
  // Umrechnung Version-2-Skala (Staffeln je 25, Start 50) -> entzerrte
  // Skala: Stufe bleibt erhalten, Fortschritt in der Stufe anteilig.
  assert.strictEqual(R.convertLadderPoints(50), 20, 'Umrechnung Start falsch');
  assert.strictEqual(R.convertLadderPoints(62), 25, 'Umrechnung Sieg falsch');
  assert.strictEqual(R.convertLadderPoints(38), 15, 'Umrechnung Minus falsch');
  assert.strictEqual(R.convertLadderPoints(25), 10, 'Umrechnung Bronze 2 falsch');
  assert.strictEqual(R.convertLadderPoints(350), 305, 'Umrechnung Spitze falsch');
  assert.strictEqual(R.convertLadderPoints(0), 0, 'Umrechnung Boden falsch');
  // Stufe bleibt bei der Umrechnung erhalten (alle 15 Stufen-Grenzen).
  for (let i = 0; i < 15; i++) {
    const altGrenze = i * 25, neu = R.convertLadderPoints(altGrenze);
    assert.strictEqual(R.leagueForPoints(neu).index, i, 'Umrechnung Stufe ' + i + ' falsch');
  }
  const migStore = R.emptyStore(); delete migStore.ladderVersion;
  migStore.players.mig = { id:'mig', name:'Mig', ladder:{ points:1030, games:3, wins:1, seconds:0, lasts:0, bestPlace:1 } };
  R.leaderboard(migStore, 'mig');
  assert.strictEqual(migStore.players.mig.ladder.points, 25, 'Migration alter Punkte falsch');
  assert.strictEqual(migStore.ladderVersion, R.LADDER_VERSION, 'Migration nicht markiert');
  R.leaderboard(migStore, 'mig');
  assert.strictEqual(migStore.players.mig.ladder.points, 25, 'Migration doppelt angewendet');
  // Migration ab Version 2 (25er-Staffeln): Stufe bleibt erhalten.
  const mig2 = R.emptyStore(); mig2.ladderVersion = 2;
  mig2.players.mig2 = { id:'mig2', name:'Mig2', ladder:{ points:130, games:3, wins:1, seconds:0, lasts:0, bestPlace:1 } };
  R.leaderboard(mig2, 'mig2');
  assert.strictEqual(R.leagueForPoints(mig2.players.mig2.ladder.points).label, 'Silber 3',
    'Migration V2: Stufe nicht erhalten');

  // Liga-System: Bronze < Silber < Gold < Diamant < Obsidian, je Liga
  // Staffel 1 (unterste) bis 3 (oberste). Entzerrte Stufen: Abstände
  // wachsen nach oben (Bronze 10, Silber 15, Gold 20, Diamant 30,
  // Obsidian 40 Punkte je Staffel).
  assert.deepStrictEqual(R.LEAGUES.map(l=>l.name),
    ['Bronze','Silber','Gold','Diamant','Obsidian'], 'Liga-Reihenfolge falsch');
  assert.deepStrictEqual(R.LEAGUE_WIDTHS, [10,10,10,15,15,15,20,20,20,30,30,30,40,40,40],
    'Stufen-Breiten müssen nach oben wachsen');
  const liga = p => R.leagueForPoints(p).label;
  assert.strictEqual(liga(0), 'Bronze 1'); assert.strictEqual(liga(9), 'Bronze 1');
  assert.strictEqual(liga(10), 'Bronze 2'); assert.strictEqual(liga(19), 'Bronze 2');
  assert.strictEqual(liga(20), 'Bronze 3', 'Ladder-Start 20 muss Bronze 3 sein');
  assert.strictEqual(liga(29), 'Bronze 3'); assert.strictEqual(liga(30), 'Silber 1');
  assert.strictEqual(liga(45), 'Silber 2'); assert.strictEqual(liga(60), 'Silber 3');
  assert.strictEqual(liga(75), 'Gold 1'); assert.strictEqual(liga(95), 'Gold 2');
  assert.strictEqual(liga(115), 'Gold 3'); assert.strictEqual(liga(135), 'Diamant 1');
  assert.strictEqual(liga(165), 'Diamant 2'); assert.strictEqual(liga(195), 'Diamant 3');
  assert.strictEqual(liga(225), 'Obsidian 1'); assert.strictEqual(liga(265), 'Obsidian 2');
  assert.strictEqual(liga(305), 'Obsidian 3'); assert.strictEqual(liga(99999), 'Obsidian 3');
  assert.strictEqual(R.leagueForPoints(20).icon, '🥉');
  assert.strictEqual(R.leagueForPoints(305).icon, '🌑');
  assert.strictEqual(R.leagueForPoints(20).pointsToNext, 10);
  assert.strictEqual(R.leagueForPoints(305).nextAt, null);
  const table = R.leagueTable();
  assert.strictEqual(table.length, 5);
  assert.deepStrictEqual(table.map(l=>l.divisions.map(d=>d.from)),
    [[0,10,20],[30,45,60],[75,95,115],[135,165,195],[225,265,305]],
    'Liga-Tabelle falsch');

  const store = R.emptyStore();
  for (const [id, name] of [['p1','Dennis'],['p2','Sophia'],['p3','Uwe'],['p4','Anna']])
    R.upsertProfile(store, { id, name }); // Wertung setzt vorhandene Profile voraus
  const online = { id:'ladder-1', phase:'gameEnd', difficulty:'schatten', playerCount:4, totalRounds:8,
    players:[
      {seat:0,claimed:true,isBot:false,profileId:'p1',name:'Dennis',title:'Magierjäger',score:100,stats:{exactRounds:3}},
      {seat:1,claimed:true,isBot:false,profileId:'p2',name:'Sophia',title:'Nebelkind',score:80,stats:{exactRounds:1}},
      {seat:2,claimed:true,isBot:false,isGuest:true,name:'Kalle',title:'Gast',score:60,stats:{exactRounds:8}},
      {seat:3,claimed:true,isBot:true,name:'Tharok',title:'',score:0,stats:{exactRounds:8}},
    ] };
  const award = R.recordGame(store, online);
  const a1 = award.awards.find(a=>a.profileId==='p1');
  const a2 = award.awards.find(a=>a.profileId==='p2');
  assert.strictEqual(a1.place, 1); assert.strictEqual(a2.place, 2);
  assert.strictEqual(a1.xpGain, 111, 'EP Sieger: 36 Teilnahme + 50 Platz + 15 Ansagen + 10 Online');
  assert.strictEqual(a2.xpGain, 81, 'EP Zweiter: 36 + 30 + 5 + 10');
  assert.strictEqual(a1.ladder.delta, 7); assert.strictEqual(a1.ladder.pointsAfter, 27);
  assert.strictEqual(a2.ladder.delta, 2); assert.strictEqual(a2.ladder.pointsAfter, 22);
  assert.ok(!award.awards.some(a=>a.seat===2), 'Gast bekommt EP/Ladder');
  assert.ok(!Object.values(store.players).some(p=>p.name==='Kalle'), 'Gast im Profil-Store');
  // Erster Sieg gibt zusätzlich 50 EP und löst Levelaufstieg aus.
  assert.strictEqual(award.achievements.find(a=>a.profileId==='p1').xpGain, 50);
  assert.strictEqual(store.players.p1.xp, 161);
  assert.strictEqual(R.progressForXp(store.players.p1.xp).level, 2);
  assert.strictEqual(R.recordGame(store, online), null, 'EP/Ladder doppelt gewertet');
  assert.strictEqual(store.players.p1.xp, 161, 'EP bei Doppelwertung verändert');

  // Letzter gegen Menschen: mehr Minus, wenig Platzierungs-EP.
  const lastGame = { id:'ladder-2', phase:'gameEnd', difficulty:'schatten', playerCount:4, totalRounds:5,
    players:[
      {seat:0,claimed:true,isBot:false,profileId:'p2',name:'Sophia',score:100,stats:{exactRounds:0}},
      {seat:1,claimed:true,isBot:false,profileId:'p3',name:'Uwe',score:80,stats:{exactRounds:0}},
      {seat:2,claimed:true,isBot:false,profileId:'p4',name:'Anna',score:60,stats:{exactRounds:0}},
      {seat:3,claimed:true,isBot:false,profileId:'p1',name:'Dennis',title:'Magierjäger',score:0,stats:{exactRounds:0}},
    ] };
  const lastAward = R.recordGame(store, lastGame).awards.find(a=>a.profileId==='p1');
  assert.strictEqual(lastAward.place, 4);
  assert.strictEqual(lastAward.ladder.delta, -7);
  assert.strictEqual(lastAward.ladder.pointsAfter, 20);
  assert.strictEqual(lastAward.xpParts.placement, 5);

  // Liga-Aufstieg/Abstieg am Spielende: Sieg über eine Staffel-Grenze.
  const promoStore = R.emptyStore();
  const promoProf = R.upsertProfile(promoStore, { id:'promo', name:'Promo' });
  promoProf.ladder.points = 58; // Silber 2, Sieg +7 -> 65 = Silber 3
  const promoGame = { id:'liga-promo', phase:'gameEnd', difficulty:'schatten', playerCount:4, totalRounds:3,
    players:[
      {seat:0,claimed:true,isBot:false,profileId:'promo',name:'Promo',score:100,stats:{}},
      {seat:1,claimed:true,isBot:false,profileId:'gegner',name:'Gegner',score:50,stats:{}},
      {seat:2,claimed:true,isBot:true,name:'Tharok',score:10,stats:{}},
      {seat:3,claimed:true,isBot:true,name:'Fenris',score:0,stats:{}},
    ] };
  const promoAward = R.recordGame(promoStore, promoGame).awards.find(a=>a.profileId==='promo');
  assert.strictEqual(promoAward.ladder.pointsAfter, 65);
  assert.strictEqual(promoAward.ladder.leagueBefore, 'Silber 2');
  assert.strictEqual(promoAward.ladder.leagueAfter, 'Silber 3');
  assert.strictEqual(promoAward.ladder.leagueChange, 1, 'Liga-Aufstieg nicht erkannt');
  const demoProf = R.upsertProfile(promoStore, { id:'demo', name:'Demo' });
  demoProf.ladder.points = 60; // Silber 3, Letzter -7 -> 53 = Silber 2
  const demoGame = { id:'liga-demo', phase:'gameEnd', difficulty:'schatten', playerCount:4, totalRounds:3,
    players:[
      {seat:0,claimed:true,isBot:false,profileId:'gegner',name:'Gegner',score:100,stats:{}},
      {seat:1,claimed:true,isBot:false,profileId:'dritter',name:'Dritter',score:80,stats:{}},
      {seat:2,claimed:true,isBot:false,profileId:'zweiter',name:'Zweiter',score:60,stats:{}},
      {seat:3,claimed:true,isBot:false,profileId:'demo',name:'Demo',score:0,stats:{}},
    ] };
  const demoAward = R.recordGame(promoStore, demoGame).awards.find(a=>a.profileId==='demo');
  assert.strictEqual(demoAward.ladder.pointsAfter, 53);
  assert.strictEqual(demoAward.ladder.leagueBefore, 'Silber 3');
  assert.strictEqual(demoAward.ladder.leagueAfter, 'Silber 2');
  assert.strictEqual(demoAward.ladder.leagueChange, -1, 'Liga-Abstieg nicht erkannt');
  // Liga steht in Profil-Anzeige und Rangliste.
  const promoBoard = R.leaderboard(promoStore, 'promo');
  assert.strictEqual(promoBoard.profile.league.label, 'Silber 3');
  assert.strictEqual(promoBoard.lists.ladder.find(r=>r.id==='promo').league.label, 'Silber 3');
  assert.ok(Array.isArray(promoBoard.leagues) && promoBoard.leagues.length === 5,
    'Liga-Tabelle fehlt in der Rangliste');

  // Bot-Spiel: EP ja, Ladder nein.
  const beforeLadder = store.players.p1.ladder.points;
  const botGame = { id:'bot-xp', phase:'gameEnd', difficulty:'schatten', playerCount:4, totalRounds:5,
    players:[
      {seat:0,claimed:true,isBot:false,profileId:'p1',name:'Dennis',score:100,stats:{exactRounds:2}},
      {seat:1,claimed:true,isBot:true,name:'Tharok',score:0,stats:{}},
      {seat:2,claimed:true,isBot:true,name:'Morgana',score:0,stats:{}},
      {seat:3,claimed:true,isBot:true,name:'Fenris',score:0,stats:{}},
    ] };
  const botAward = R.recordGame(store, botGame).awards[0];
  assert.strictEqual(botAward.ladder, null, 'Ladder gegen Bots gewertet');
  assert.strictEqual(store.players.p1.ladder.points, beforeLadder);
  assert.ok(botAward.xpGain > 0, 'Keine EP gegen Bots');

  const board = R.leaderboard(store, 'p1');
  assert.strictEqual(board.categories.ladder, '⚔️ Online gegen Spieler',
    'Kategorie-Name muss „Online gegen Spieler“ heißen (kein „Ladder“)');
  assert.strictEqual(board.lists.ladder[0].points >= board.lists.ladder[1].points, true);
  assert.strictEqual(board.profile.progress.level, R.levelFromXp(store.players.p1.xp));
  assert.strictEqual(board.profile.ladder.points, beforeLadder);
  const summary = R.profileSummary(store, 'p1');
  assert.strictEqual(summary.level, board.profile.progress.level);
  assert.ok(summary.places.ladder >= 1);

  // Bestehende Profile: EP/Ladder-Spiele werden übernommen, nicht genullt.
  const legacy = R.emptyStore();
  legacy.players.old = { id:'old', name:'Alt', title:'Stammgast',
    categories:{ online:{ points:500, games:2, wins:1 } },
    achievements:{ 'first-win':1 }, counters:{ exactRounds:10 } };
  const legacyBoard = R.leaderboard(legacy, 'old');
  assert.strictEqual(legacy.players.old.xp, 140, 'Legacy-EP falsch');
  assert.strictEqual(legacyBoard.profile.progress.level, 2);
  assert.strictEqual(legacyBoard.lists.ladder[0].games, 2);
  assert.strictEqual(legacyBoard.lists.ladder[0].points, 20);
  console.log('features.test.js Titel/Level/Ladder OK');
}

// Fortschritts-Backup: Client-Snapshot stellt nach Server-Datenverlust
// EP/Level, Ladder, Statistiken, Erfolge und Profil wieder her, setzt
// einen neueren Serverstand aber nie zurück. Migration (ensureStore)
// darf EP nicht anfassen. Mail-Kopplung ist vorbereitet (Feld +
// Endpunkt-Logik), Fortschritt hängt an der stabilen Profil-ID.
{
  const store = R.emptyStore();
  R.upsertProfile(store, { id:'p-backup', name:'Dennis', avatar:'rot-zauberer', title:'Schattenwanderer', color:'#e6c877', cardBack:'standard' });
  const prof = store.players['p-backup'];
  prof.xp = 250; // Level 2
  prof.ladder.points = 45; prof.ladder.games = 3; prof.ladder.wins = 1; prof.ladder.bestPlace = 2;
  prof.categories['bots-schatten'] = { points:300, games:2, wins:1, streak:1, bestStreak:1, lossStreak:0, bestLossStreak:0 };
  prof.achievements['first-win'] = 123456;
  prof.counters.exactRounds = 7;
  const linked = R.linkEmail(store, 'p-backup', 'Dennis.Fricke@mail.de');
  assert.strictEqual(linked.ok, true);
  const snap = R.progressSnapshotOf(prof);
  assert.strictEqual(snap.email, 'dennis.fricke@mail.de', 'Snapshot ohne Mail-Kopplung');

  // Server verliert alles (Deploy/neue Instanz, Datei weg):
  const lost = R.emptyStore();
  const merged = R.mergeProgressSnapshot(lost, snap);
  assert.strictEqual(merged.xp, 250, 'EP nicht wiederhergestellt');
  assert.strictEqual(R.levelFromXp(merged.xp), 2, 'Level nicht wiederhergestellt');
  assert.strictEqual(merged.ladder.points, 45, 'Liga-Punkte nicht wiederhergestellt');
  assert.strictEqual(merged.ladder.games, 3);
  assert.strictEqual(merged.ladder.bestPlace, 2);
  assert.strictEqual(merged.categories['bots-schatten'].games, 2, 'Statistik nicht wiederhergestellt');
  assert.strictEqual(merged.categories['bots-schatten'].points, 300);
  assert.ok(merged.achievements['first-win'], 'Erfolg nicht wiederhergestellt');
  assert.strictEqual(merged.counters.exactRounds, 7, 'Genaue Ansagen nicht wiederhergestellt');
  assert.strictEqual(merged.name, 'Dennis');
  assert.strictEqual(merged.email, 'dennis.fricke@mail.de', 'Mail-Kopplung nicht wiederhergestellt');
  assert.strictEqual(R.findProfileByEmail(lost, 'dennis.fricke@mail.de').id, 'p-backup',
    'Profil über Mail nicht auffindbar (spätere Registrierung)');

  // Kein Downgrade: Neuerer Serverstand gewinnt gegen alten Snapshot.
  merged.xp = 900; merged.ladder.points = 60; merged.categories['bots-schatten'].games = 5;
  R.mergeProgressSnapshot(lost, snap);
  assert.strictEqual(lost.players['p-backup'].xp, 900, 'Snapshot setzt neueren EP-Stand zurück');
  assert.strictEqual(lost.players['p-backup'].ladder.points, 60, 'Snapshot setzt neuere Liga-Punkte zurück');
  assert.strictEqual(lost.players['p-backup'].categories['bots-schatten'].games, 5);

  // Sanity-Kappen: Absurde Snapshot-Werte werden begrenzt.
  const capped = R.mergeProgressSnapshot(R.emptyStore(), { ...snap, id:'p-cap', xp: 1e12, ladder:{ points: 1e12 } });
  assert.ok(capped.xp <= 10000000, 'EP-Kappe fehlt');
  assert.ok(capped.ladder.points <= 1000000, 'Liga-Kappe fehlt');

  // Mail-Konflikt: Zweites Profil darf dieselbe Mail nicht übernehmen.
  const conflict = R.linkEmail(lost, 'p-backup', 'dennis.fricke@mail.de');
  assert.strictEqual(conflict.ok, true, 'Eigene Mail erneut eintragen muss gehen');
  R.upsertProfile(lost, { id:'p-other', name:'Sophia' });
  assert.strictEqual(R.linkEmail(lost, 'p-other', 'dennis.fricke@mail.de').ok, false,
    'Mail eines anderen Profils wurde übernommen');
  assert.strictEqual(R.linkEmail(lost, 'p-other', 'keine-mail').ok, false, 'Ungültige Mail akzeptiert');

  // Migration/Ladder-Umrechnung darf EP nie zurücksetzen.
  const mig = R.emptyStore();
  R.upsertProfile(mig, { id:'p-mig', name:'Alt' });
  mig.players['p-mig'].xp = 345;
  mig.players['p-mig'].ladder.points = 1030;
  mig.ladderVersion = 1;
  R.ensureStore(mig);
  assert.strictEqual(mig.players['p-mig'].xp, 345, 'Migration setzt EP zurück');
  assert.strictEqual(mig.ladderVersion, R.LADDER_VERSION);
  console.log('features.test.js Fortschritts-Backup OK');
}

// Private Nachrichten: nur zwischen Freunden, nur für die beiden
// sichtbar, Spam-Schutz wie im Lobby-Chat.
{
  const store = R.emptyStore();
  R.upsertProfile(store, { id:'p-dm-1', name:'Dennis' });
  R.upsertProfile(store, { id:'p-dm-2', name:'Sophia' });
  R.upsertProfile(store, { id:'p-dm-3', name:'Dritter' });
  // Ohne Freundschaft kein Schreiben:
  assert.throws(() => R.sendDm(store, { id:'p-dm-1', name:'Dennis' }, 'p-dm-2', 'Hallo', 100000), /Nur Freunden/);
  // Auch eine offene Anfrage reicht nicht – erst nach Annahme Freunde:
  R.setFriend(store, 'p-dm-1', 'p-dm-2', true);
  assert.throws(() => R.sendDm(store, { id:'p-dm-1', name:'Dennis' }, 'p-dm-2', 'Hallo', 100000), /Nur Freunden/);
  R.respondFriendRequest(store, 'p-dm-2', 'p-dm-1', true);
  const msg = R.sendDm(store, { id:'p-dm-1', name:'Dennis' }, 'p-dm-2', 'Hallo Sophia, privat!', 100000);
  assert.strictEqual(msg.text, 'Hallo Sophia, privat!');
  assert.strictEqual(msg.own, true);
  // Benachrichtigung: Empfängerin hat 1 ungelesene DM, Zähler geht nach
  // dem Lesen auf 0 zurück.
  let unread = R.unreadDm(store, 'p-dm-2');
  assert.strictEqual(unread.total, 1, 'Ungelesene DM wird nicht gezählt');
  assert.strictEqual(unread.byFriend['p-dm-1'], 1);
  assert.strictEqual(unread.latest.fromName, 'Dennis');
  assert.strictEqual(R.unreadDm(store, 'p-dm-1').total, 0, 'Absender hat keine ungelesene DM');
  // Empfängerin sieht die Nachricht, ein Dritter sieht nichts:
  const inThread = R.dmThread(store, 'p-dm-2', 'p-dm-1');
  assert.strictEqual(R.unreadDm(store, 'p-dm-2').total, 0, 'DM-Zähler nach Lesen nicht zurückgesetzt');
  assert.strictEqual(inThread.messages.length, 1, 'Empfängerin sieht private Nachricht nicht');
  assert.strictEqual(inThread.messages[0].own, false);
  assert.strictEqual(inThread.messages[0].text, 'Hallo Sophia, privat!');
  const third = R.dmThread(store, 'p-dm-3', 'p-dm-1');
  assert.strictEqual(third.messages.length, 0, 'Dritter sieht private Nachrichten');
  assert.strictEqual(third.canWrite, false);
  // Spam-Schutz: zu schnell + Wiederholung werden abgelehnt.
  assert.throws(() => R.sendDm(store, { id:'p-dm-1', name:'Dennis' }, 'p-dm-2', 'Nochmal', 101000), /Kurz warten/);
  assert.throws(() => R.sendDm(store, { id:'p-dm-1', name:'Dennis' }, 'p-dm-2', 'Hallo Sophia, privat!', 110000), /schon geschickt/);
  // Ablehnung: Anfrage weg, keine Freundschaft, kein Schreiben.
  R.requestFriend(store, 'p-dm-3', 'p-dm-1');
  assert.strictEqual(R.friendState(store, 'p-dm-1', 'p-dm-3'), 'incoming');
  assert.strictEqual(R.respondFriendRequest(store, 'p-dm-1', 'p-dm-3', false), true);
  assert.strictEqual(R.friendState(store, 'p-dm-1', 'p-dm-3'), 'none', 'Abgelehnte Anfrage bleibt bestehen');
  assert.throws(() => R.sendDm(store, { id:'p-dm-3', name:'Dritter' }, 'p-dm-1', 'Hallo?', 130000), /Nur Freunden/);
  R.setFriend(store, 'p-dm-2', 'p-dm-1', true);
  const reply = R.sendDm(store, { id:'p-dm-2', name:'Sophia' }, 'p-dm-1', 'Moin Dennis!', 120000);
  assert.strictEqual(reply.own, true, 'Antwort der Freundin geht nicht (Gegenrichtung)');
  assert.strictEqual(R.dmThread(store, 'p-dm-1', 'p-dm-2').messages.length, 2);
  console.log('features.test.js Private Nachrichten OK');
}
// DM-Benachrichtigung bei JEDER weiteren Nachricht (Dennis/Sophia:
// „die ersten kamen super schnell mit Zeichen, danach nicht mehr“):
// Nach dem Lesen muss die nächste Nachricht wieder als ungelesen mit
// neuer latest.id auftauchen – mehrfach hintereinander und auch von
// einem zweiten Freund parallel.
{
  const store = R.emptyStore();
  R.upsertProfile(store, { id:'n1', name:'Dennis' });
  R.upsertProfile(store, { id:'n2', name:'Sophia' });
  R.upsertProfile(store, { id:'n3', name:'Kalle' });
  R.setFriend(store, 'n1', 'n2', true); R.respondFriendRequest(store, 'n2', 'n1', true);
  R.setFriend(store, 'n1', 'n3', true); R.respondFriendRequest(store, 'n3', 'n1', true);
  let lastToastId = 0, toasts = 0;
  const poll = () => { // simuliert den Client-Heartbeat wie updateDmNotice
    const u = R.unreadDm(store, 'n1');
    if (u.latest && u.latest.id > lastToastId) { lastToastId = u.latest.id; toasts++; }
    return u;
  };
  R.sendDm(store, { id:'n2', name:'Sophia' }, 'n1', 'Eins', 200000);
  let u = poll();
  assert.strictEqual(u.total, 1); assert.strictEqual(toasts, 1, 'erste Nachricht muss melden');
  R.dmThread(store, 'n1', 'n2'); // Empfänger liest
  assert.strictEqual(R.unreadDm(store, 'n1').total, 0, 'nach Lesen wieder 0');
  R.sendDm(store, { id:'n2', name:'Sophia' }, 'n1', 'Zwei', 260000);
  u = poll();
  assert.strictEqual(u.total, 1, 'zweite Nachricht nach dem Lesen nicht ungelesen');
  assert.strictEqual(toasts, 2, 'zweite Nachricht muss wieder melden');
  R.dmThread(store, 'n1', 'n2');
  R.sendDm(store, { id:'n2', name:'Sophia' }, 'n1', 'Drei', 320000);
  R.sendDm(store, { id:'n3', name:'Kalle' }, 'n1', 'Von Kalle', 330000);
  u = poll();
  assert.strictEqual(u.total, 2, 'zwei ungelesene aus zwei Threads');
  assert.strictEqual(u.byFriend['n2'], 1); assert.strictEqual(u.byFriend['n3'], 1);
  assert.strictEqual(u.latest.fromId, 'n3', 'latest ist die neueste Nachricht');
  assert.strictEqual(toasts, 3, 'auch die dritte Meldung muss kommen');
  // Nur einen Thread lesen: der andere bleibt ungelesen stehen.
  R.dmThread(store, 'n1', 'n2');
  u = poll();
  assert.strictEqual(u.total, 1, 'Kalles Nachricht bleibt ungelesen');
  assert.strictEqual(u.latest.fromId, 'n3');
  R.sendDm(store, { id:'n2', name:'Sophia' }, 'n1', 'Vier', 400000);
  u = poll();
  assert.strictEqual(toasts, 4, 'vierte Meldung (neuer latest) muss kommen');
  assert.strictEqual(u.latest.fromId, 'n2');
  console.log('features.test.js DM-Benachrichtigung mehrfach OK');
}
