'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const E = require('../engine');
const R = require('../ranking');

// Tages-Seed: gleiche Verteilung bei gleichem Seed
function dailyHands(seed) {
  const t = E.createTable({ daily:true, dailyDate:'2026-12-28', seed, profile:{id:'p1',name:'Dennis'} });
  E.startGame(t);
  return { hands:t.players.map(p=>[...p.hand]), trump:t.trumpCard, phase:t.phase, rounds:t.totalRounds };
}
assert.deepStrictEqual(dailyHands('shadowtrick-daily-2026-12-28'), dailyHands('shadowtrick-daily-2026-12-28'));
assert.strictEqual(dailyHands('x').rounds, 8);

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
  E.playCard(t,0,'sonder-bannkreis'); E.playCard(t,1,'sonder-drache'); E.playCard(t,2,'blau-13');
  E.finishTrick(t);
  assert.strictEqual(t.players[0].stats.bannVsDrache, true);
  assert.strictEqual(t.trickHistory.length, 1);
  assert.strictEqual(t.trickHistory[0].plays.length, 3);
}

// Erfolge + Tages-Rangliste + Freunde/Presence/Einladung
{
  const store = R.emptyStore();
  const t = E.createTable({ daily:true, dailyDate:'2026-12-28', seed:'s', profile:{id:'p1',name:'Dennis'} });
  E.startGame(t); t.phase='gameEnd';
  t.players[0].score=120; t.players[0].stats.maxExactBid=10; t.players[0].stats.bombeLast=true;
  const award = R.recordGame(store, t);
  assert.ok(award.dailyAward);
  assert.strictEqual(R.dailyLeaderboard(store,'2026-12-28').list[0].score, 120);
  const ach = R.achievementsFor(store,'p1');
  assert.ok(ach.achievements.find(a=>a.id==='exact-10').unlocked);
  assert.ok(ach.achievements.find(a=>a.id==='daily-win').unlocked);
  assert.ok(ach.unlockedCardBacks.includes('phoenix'));
  assert.strictEqual(R.recordGame(store,t), null); // keine Doppelwertung
  R.upsertProfile(store,{id:'p2',name:'Sophia'});
  assert.strictEqual(R.setFriend(store,'p1','p2',true), true);
  assert.strictEqual(R.friendsData(store,'p1','soph').friends[0].name, 'Sophia');
  const hb = R.heartbeat(store,{id:'p2',name:'Sophia'});
  assert.ok(hb.ok);
  assert.strictEqual(R.friendsData(store,'p1','').friends[0].online, true);
  R.addInvite(store,'p1','p2','t123');
  assert.strictEqual(R.heartbeat(store,{id:'p2',name:'Sophia'}).invites[0].tableId, 't123');
}

// Turnierserie-Struktur
{
  const t = E.createTable({ seriesGames:3, profile:{id:'p1',name:'Dennis'} });
  assert.deepStrictEqual([t.series.games,t.series.current], [3,1]);
  assert.strictEqual(E.viewFor(t,0).series.games, 3);
}

// Client-Marker
{
  const app = fs.readFileSync(path.join(__dirname,'..','public','app.js'),'utf8');
  for (const marker of ['menu-daily','menu-achievements','menu-friends','showEmotes','showHistory','requestRematch','next-series','series-games','cardback-grid'])
    assert.ok(app.includes(marker), 'Client-Marker fehlt: '+marker);
  assert.ok(!app.includes('Ansagen. Stiche. Sonderkarten.'), 'Banner-Satz muss raus sein');
}
console.log('features.test.js OK');

// Titel-Freischaltung: Serien, Niederlagen, Abstufungen.
{
  const R = require('../ranking');
  const store = R.emptyStore();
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
    [[10,0,0,-10],[12,4,-4,-12],[14,5,-5,-14],[16,6,-6,-16]],
    'Ladder-Platzierungen falsch');
  assert.strictEqual(R.ladderDelta(4,1,2), 8, 'Ladder-Gleichstand Sieger falsch');
  assert.strictEqual(R.ladderDelta(4,3,2), -8, 'Ladder-Gleichstand Letzte falsch');
  assert.strictEqual(R.LADDER_START, 50, 'Ladder-Start muss 50 sein (Bronze 3)');
  // Umrechnung alte Skala (Start 1000) -> neue Skala (Start 50 = Bronze 3):
  // neu = 50 + (alt - 1000) / 2,5, gerundet, mindestens 0.
  assert.strictEqual(R.convertLadderPoints(1000), 50, 'Umrechnung Start falsch');
  assert.strictEqual(R.convertLadderPoints(1030), 62, 'Umrechnung Sieg falsch');
  assert.strictEqual(R.convertLadderPoints(970), 38, 'Umrechnung Minus falsch');
  assert.strictEqual(R.convertLadderPoints(2000), 450, 'Umrechnung Spitze falsch');
  assert.strictEqual(R.convertLadderPoints(0), 0, 'Umrechnung Boden falsch');
  const migStore = R.emptyStore(); delete migStore.ladderVersion;
  migStore.players.mig = { id:'mig', name:'Mig', ladder:{ points:1030, games:3, wins:1, seconds:0, lasts:0, bestPlace:1 } };
  R.leaderboard(migStore, 'mig');
  assert.strictEqual(migStore.players.mig.ladder.points, 62, 'Migration alter Punkte falsch');
  assert.strictEqual(migStore.ladderVersion, R.LADDER_VERSION, 'Migration nicht markiert');
  R.leaderboard(migStore, 'mig');
  assert.strictEqual(migStore.players.mig.ladder.points, 62, 'Migration doppelt angewendet');

  // Liga-System: Bronze < Silber < Gold < Diamant < Obsidian, je Liga
  // Staffel 1 (unterste) bis 3 (oberste), jede Staffel nur 25 Punkte breit.
  assert.deepStrictEqual(R.LEAGUES.map(l=>l.name),
    ['Bronze','Silber','Gold','Diamant','Obsidian'], 'Liga-Reihenfolge falsch');
  const liga = p => R.leagueForPoints(p).label;
  assert.strictEqual(liga(0), 'Bronze 1'); assert.strictEqual(liga(24), 'Bronze 1');
  assert.strictEqual(liga(25), 'Bronze 2'); assert.strictEqual(liga(49), 'Bronze 2');
  assert.strictEqual(liga(50), 'Bronze 3', 'Ladder-Start 50 muss Bronze 3 sein');
  assert.strictEqual(liga(74), 'Bronze 3'); assert.strictEqual(liga(75), 'Silber 1');
  assert.strictEqual(liga(100), 'Silber 2'); assert.strictEqual(liga(125), 'Silber 3');
  assert.strictEqual(liga(150), 'Gold 1'); assert.strictEqual(liga(200), 'Gold 3');
  assert.strictEqual(liga(225), 'Diamant 1'); assert.strictEqual(liga(275), 'Diamant 3');
  assert.strictEqual(liga(300), 'Obsidian 1'); assert.strictEqual(liga(325), 'Obsidian 2');
  assert.strictEqual(liga(350), 'Obsidian 3'); assert.strictEqual(liga(99999), 'Obsidian 3');
  assert.strictEqual(R.leagueForPoints(50).icon, '🥉');
  assert.strictEqual(R.leagueForPoints(350).icon, '🌑');
  assert.strictEqual(R.leagueForPoints(50).pointsToNext, 25);
  assert.strictEqual(R.leagueForPoints(350).nextAt, null);
  const table = R.leagueTable();
  assert.strictEqual(table.length, 5);
  assert.deepStrictEqual(table.map(l=>l.divisions.map(d=>d.from)),
    [[0,25,50],[75,100,125],[150,175,200],[225,250,275],[300,325,350]],
    'Liga-Tabelle falsch');

  const store = R.emptyStore();
  const online = { id:'ladder-1', phase:'gameEnd', difficulty:'schatten', playerCount:4, totalRounds:8,
    players:[
      {seat:0,claimed:true,isBot:false,profileId:'p1',name:'Dennis',title:'Magierjäger',score:100,stats:{exactRounds:3}},
      {seat:1,claimed:true,isBot:false,profileId:'p2',name:'Sophia',title:'Nebelkind',score:80,stats:{exactRounds:1}},
      {seat:2,claimed:true,isBot:false,isGuest:true,name:'Kalle',title:'Gast',score:60,stats:{exactRounds:8}},
      {seat:3,claimed:true,isBot:true,name:'Tharok',title:'Mondjäger',score:0,stats:{exactRounds:8}},
    ] };
  const award = R.recordGame(store, online);
  const a1 = award.awards.find(a=>a.profileId==='p1');
  const a2 = award.awards.find(a=>a.profileId==='p2');
  assert.strictEqual(a1.place, 1); assert.strictEqual(a2.place, 2);
  assert.strictEqual(a1.xpGain, 111, 'EP Sieger: 36 Teilnahme + 50 Platz + 15 Ansagen + 10 Online');
  assert.strictEqual(a2.xpGain, 81, 'EP Zweiter: 36 + 30 + 5 + 10');
  assert.strictEqual(a1.ladder.delta, 12); assert.strictEqual(a1.ladder.pointsAfter, 62);
  assert.strictEqual(a2.ladder.delta, 4); assert.strictEqual(a2.ladder.pointsAfter, 54);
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
  assert.strictEqual(lastAward.ladder.delta, -12);
  assert.strictEqual(lastAward.ladder.pointsAfter, 50);
  assert.strictEqual(lastAward.xpParts.placement, 5);

  // Liga-Aufstieg/Abstieg am Spielende: Sieg über eine Staffel-Grenze.
  const promoStore = R.emptyStore();
  const promoProf = R.upsertProfile(promoStore, { id:'promo', name:'Promo' });
  promoProf.ladder.points = 118; // Silber 2, Sieg +12 -> 130 = Silber 3
  const promoGame = { id:'liga-promo', phase:'gameEnd', difficulty:'schatten', playerCount:4, totalRounds:3,
    players:[
      {seat:0,claimed:true,isBot:false,profileId:'promo',name:'Promo',score:100,stats:{}},
      {seat:1,claimed:true,isBot:false,profileId:'gegner',name:'Gegner',score:50,stats:{}},
      {seat:2,claimed:true,isBot:true,name:'Tharok',score:10,stats:{}},
      {seat:3,claimed:true,isBot:true,name:'Fenris',score:0,stats:{}},
    ] };
  const promoAward = R.recordGame(promoStore, promoGame).awards.find(a=>a.profileId==='promo');
  assert.strictEqual(promoAward.ladder.pointsAfter, 130);
  assert.strictEqual(promoAward.ladder.leagueBefore, 'Silber 2');
  assert.strictEqual(promoAward.ladder.leagueAfter, 'Silber 3');
  assert.strictEqual(promoAward.ladder.leagueChange, 1, 'Liga-Aufstieg nicht erkannt');
  const demoProf = R.upsertProfile(promoStore, { id:'demo', name:'Demo' });
  demoProf.ladder.points = 125; // Silber 3, Letzter -12 -> 113 = Silber 2
  const demoGame = { id:'liga-demo', phase:'gameEnd', difficulty:'schatten', playerCount:4, totalRounds:3,
    players:[
      {seat:0,claimed:true,isBot:false,profileId:'gegner',name:'Gegner',score:100,stats:{}},
      {seat:1,claimed:true,isBot:false,profileId:'dritter',name:'Dritter',score:80,stats:{}},
      {seat:2,claimed:true,isBot:false,profileId:'zweiter',name:'Zweiter',score:60,stats:{}},
      {seat:3,claimed:true,isBot:false,profileId:'demo',name:'Demo',score:0,stats:{}},
    ] };
  const demoAward = R.recordGame(promoStore, demoGame).awards.find(a=>a.profileId==='demo');
  assert.strictEqual(demoAward.ladder.pointsAfter, 113);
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
  assert.strictEqual(legacyBoard.lists.ladder[0].points, 50);
  console.log('features.test.js Titel/Level/Ladder OK');
}
