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
