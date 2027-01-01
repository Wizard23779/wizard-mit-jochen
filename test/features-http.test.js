'use strict';
const assert=require('assert');
process.env.PORT='0'; process.env.SHADOWTRICK_BOT_MS='100';
const server=require('../server');
(async()=>{
 await new Promise(r=>server.listen(0,r));
 const base=`http://127.0.0.1:${server.address().port}`;
 const post=async(p,b)=>{const r=await fetch(base+p,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});const d=await r.json();assert.ok(r.ok,JSON.stringify(d));return d;};
 const get=async p=>{const r=await fetch(base+p);assert.ok(r.ok);return r.json();};
 const prof={id:'p-http-1',name:'Dennis',avatar:'rot-zauberer',title:'Schattenwanderer',color:'#e6c877',cardBack:'standard'};
 await post('/api/profile',{create:true,profile:prof});
 await post('/api/profile',{create:true,profile:{...prof,id:'p-http-2',name:'Sophia'}});
 await post('/api/presence',{profile:{...prof,id:'p-http-2',name:'Sophia'},sessionId:'sophia-main',deviceId:'sophia-device',presenceVersion:2,active:true,screen:'main'});
 let friends=await post('/api/friends',{profile:prof,friendId:'p-http-2',action:'add'});
 // Anfrage allein macht noch keine Freundschaft:
 assert.strictEqual(friends.friends.length,0,'Anfrage ohne Annahme erzeugt Freundschaft');
 assert.strictEqual(friends.candidates.find(p=>p.id==='p-http-2').friendState,'outgoing');
 const sophiaProf={...prof,id:'p-http-2',name:'Sophia'};
 const reqView=await get('/api/friends?profileId=p-http-2');
 assert.strictEqual(reqView.requestsIn[0].name,'Dennis','Empfänger sieht Anfrage nicht');
 friends=await post('/api/friends',{profile:sophiaProf,friendId:'p-http-1',action:'accept'});
 assert.strictEqual(friends.friends[0].name,'Dennis','Annahme erzeugt keine Freundschaft');
 friends=await get('/api/friends?profileId=p-http-1');
 assert.strictEqual(friends.friends[0].online,true);
 assert.strictEqual(friends.friends[0].level,1,'Freund ohne Level');
 assert.strictEqual(friends.friends[0].ladderPoints,20,'Freund ohne Ladder-Start');
 const daily=await post('/api/tables',{name:'Dennis',profile:prof,daily:true});
 let v=await get(`/api/tables/${daily.tableId}?token=${daily.token}`);
 // Tages-Challenge folgt der Variante des Tages (Rotation nach Datum).
 const E2=require('../engine');
 const dvToday=E2.dailyVariant(server._berlinDateKey());
 assert.strictEqual(v.daily,true);
 assert.strictEqual(v.playerCount,dvToday.playerCount,'Daily-Spielerzahl = Tages-Variante');
 assert.strictEqual(v.difficulty,dvToday.difficulty,'Daily-Stärke = Tages-Variante');
 if (dvToday.rounds==='turnier') assert.strictEqual(v.tournament,true,'Daily-Turnier-Variante');
 else assert.strictEqual(v.totalRounds,dvToday.totalRounds,'Daily-Runden = Tages-Variante');
 assert.strictEqual(v.players[0].level,1,'Eigenes Level fehlt in Spielansicht');
 assert.strictEqual(v.players[0].ladderPoints,20);
 const em=await post(`/api/tables/${daily.tableId}/action`,{token:daily.token,type:'emote',emoteId:'gg'});
 assert.strictEqual(em.emotes.length,1);
 // Hauptmenü-Lobby: Gast zählt online, Spiele/ Profile zählen, Chat + Spam-Schutz
 await post('/api/presence',{guestId:'guest-http-1',deviceId:'guest-http-1',sessionId:'guest-tab-1',presenceVersion:2,active:true,screen:'main'});
 let lobby=await get('/api/lobby?profileId=p-http-1');
 assert.strictEqual(lobby.onlinePlayers,2,'Profil + Gast online');
 assert.strictEqual(lobby.onlineGuests,1);
 assert.strictEqual(lobby.onlinePeople.length,2,'Online-Liste passt nicht zur Zahl');
 assert.ok(lobby.onlinePeople.some(p=>p.guest),'Gast nicht in Online-Liste sichtbar');
 assert.strictEqual(lobby.profileCount,2);
 assert.strictEqual(lobby.profiles.length,2);
 assert.ok(lobby.profiles.every(p=>p.level===1 && p.ladderPoints===20),'Lobby-Profile ohne Level/Ladder');
 assert.strictEqual(lobby.onlineGames,1,'Tages-Spiel zählt als online');
 assert.strictEqual(lobby.waitingGames,1);
 const chat=await post('/api/chat',{profile:prof,text:'Moin aus der Lobby!',sessionId:'dennis-app',deviceId:'dennis-device',presenceVersion:2,active:true,screen:'main'});
 assert.strictEqual(chat.message.text,'Moin aus der Lobby!');
 assert.strictEqual(chat.message.title,'Schattenwanderer');
 assert.strictEqual(chat.message.level,1,'Chat ohne Level');
 assert.strictEqual(chat.lobby.chat.length,1);
 assert.strictEqual(chat.lobby.onlinePlayers,3,'Schreiber zählt jetzt auch online');
 const spam=await fetch(base+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({profile:prof,text:'Zu schnell'})});
 assert.strictEqual(spam.status,400,'Spam-Schutz greift nicht');
 const guestChat=await fetch(base+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({profile:{guest:true,name:'Gast'},text:'Hallo'})});
 assert.strictEqual(guestChat.status,403,'Gast darf nicht schreiben');
 lobby=await get('/api/lobby');
 assert.strictEqual(lobby.canChat,false);
 assert.strictEqual(lobby.chat[0].name,'Dennis');
 const summary=await get('/api/lobby?profileId=p-http-1&summary=1');
 assert.strictEqual(summary.onlinePlayers,3);
 assert.strictEqual(summary.profiles,undefined,'Summary ohne Profil-Liste');
 assert.strictEqual(summary.chat,undefined,'Summary ohne Chat');
 const chatOnly=await get('/api/chat?profileId=p-http-1');
 assert.strictEqual(chatOnly.chat.length,1);
 assert.strictEqual(chatOnly.profiles,undefined,'Chat-Polling ohne Profil-Liste');
 // Intro/reiner Seitenaufruf/alte App-Version erzeugt keinen Spieler:
 await post('/api/presence',{guestId:'intro-guest',deviceId:'intro-guest',sessionId:'intro-tab'});
 await post('/api/presence',{guestId:'intro-guest-2',deviceId:'intro-guest-2',sessionId:'intro-tab-2',presenceVersion:2,active:false,screen:'intro'});
 await post('/api/presence',{profile:{...prof,id:'p-http-2',name:'Sophia'},sessionId:'sophia-intro',deviceId:'sophia-device',presenceVersion:2,active:false,screen:'intro'});
 lobby=await get('/api/lobby?profileId=p-http-1&summary=1');
 assert.strictEqual(lobby.onlinePlayers,3,'Intro/Legacy-Client zählt als Spieler online');
 // Dedupe: gleiches Profil in App + Browser + Reconnect = 1 Spieler.
 await post('/api/presence',{profile:prof,sessionId:'dennis-app',deviceId:'dennis-device',presenceVersion:2,active:true,screen:'main'});
 await post('/api/presence',{profile:prof,sessionId:'dennis-browser',deviceId:'dennis-browser-device',presenceVersion:2,active:true,screen:'main'});
 await post('/api/presence',{profile:prof,sessionId:'dennis-app',deviceId:'dennis-device',presenceVersion:2,active:true,screen:'main'});
 lobby=await get('/api/lobby?profileId=p-http-1&summary=1');
 assert.strictEqual(lobby.onlinePlayers,3,'Gleiches Profil doppelt gezählt');
 assert.strictEqual(lobby.onlineProfiles,2);
 assert.strictEqual(lobby.onlineGuests,1);
 // Gleicher Gast in zwei Tabs und alter Gast-Tab auf Profil-Gerät: kein Extra-Spieler.
 await post('/api/presence',{guestId:'guest-http-1',deviceId:'guest-http-1',sessionId:'guest-tab-2',presenceVersion:2,active:true,screen:'main'});
 await post('/api/presence',{guestId:'dennis-device',deviceId:'dennis-device',sessionId:'old-guest-tab',presenceVersion:2,active:true,screen:'main'});
 lobby=await get('/api/lobby?profileId=p-http-1&summary=1');
 assert.strictEqual(lobby.onlinePlayers,3,'Gast wurde doppelt gezählt');
 // Eine Session schließen: Profil bleibt über andere Session online.
 await post('/api/presence',{profile:prof,sessionId:'dennis-browser',deviceId:'dennis-browser-device',leave:true});
 lobby=await get('/api/lobby?profileId=p-http-1&summary=1');
 assert.strictEqual(lobby.onlinePlayers,3,'Profil nach Schließen einer Session weg');
 // Letzte Profil-Session schließen: kein Geister-Spieler.
 await post('/api/presence',{profile:prof,sessionId:'dennis-app',deviceId:'dennis-device',leave:true});
 await post('/api/presence',{guestId:'dennis-device',deviceId:'dennis-device',sessionId:'old-guest-tab',leave:true});
 lobby=await get('/api/lobby?profileId=p-http-1&summary=1');
 assert.strictEqual(lobby.onlinePlayers,2,'Geister-Spieler nach Abmeldung');
 // Bots zählen nicht als Spieler; alter Tisch nicht als Online-Spiel.
 await post(`/api/tables/${daily.tableId}/action`,{token:daily.token,type:'start'});
 const dailyTable=server._tables.get(daily.tableId);
 assert.ok(dailyTable.players.some(p=>p.isBot),'Test braucht Bots am Tisch');
 lobby=await get('/api/lobby?profileId=p-http-1&summary=1');
 assert.strictEqual(lobby.onlinePlayers,2,'Bots zählen als Spieler online');
 dailyTable.lastSeen=Date.now()-91000;
 lobby=await get('/api/lobby?profileId=p-http-1&summary=1');
 assert.strictEqual(lobby.onlineGames,0,'Alter/Geister-Tisch zählt als Online-Spiel');
 dailyTable.lastSeen=Date.now();
 lobby=await get('/api/lobby?profileId=p-http-1&summary=1');
 assert.strictEqual(lobby.onlineGames,1,'Aktiver Tisch fehlt in Online-Spielen');
 await post('/api/presence',{profile:prof,sessionId:'dennis-app',deviceId:'dennis-device',presenceVersion:2,active:true,screen:'main'});
 const ach=await get('/api/achievements?profileId=p-http-1');
 assert.strictEqual(ach.achievements.length,28);
 assert.strictEqual(ach.achievementXp,50);
 assert.strictEqual(ach.progress.level,1);
 const day=await get('/api/daily'); assert.ok(day.date);
 // Die Challenge-Beschreibung des Tages wird mit ausgeliefert.
 assert.ok(day.variant && day.variant.title && day.variant.description,'Daily-Beschreibung fehlt');
 assert.strictEqual(day.variant.key,dvToday.key,'Daily-Beschreibung = Variante des Tages');
 assert.ok(day.variant.description.includes(day.variant.modeLabel),'Beschreibung nennt das Paket');
 // Genau eine offene Challenge pro Tag: Solange heute ungespielt,
 // meldet der Server die heutige Challenge als offen (Badge = 1).
 const dayMine=await get('/api/daily?profileId=p-http-1');
 assert.strictEqual(dayMine.open,true,'Heutige Challenge muss offen sein, solange ungespielt');
 assert.strictEqual(dayMine.doneToday,false,'Heutige Challenge fälschlich als erledigt gemeldet');
 // Verlassen (Dennis-Korrektur zu v129): Dennis verlässt das
 // LAUFENDE Tages-Spiel bewusst – er war der einzige Mensch, also
 // wird der Tisch aufgelöst (kein Away-Platz, kein Wiedereinstieg).
 // Ein neues Spiel darf er danach sofort erstellen.
 const lvDaily=await post(`/api/tables/${daily.tableId}/action`,{token:daily.token,type:'leave'});
 assert.strictEqual(lvDaily.left,true,'Verlassen des Tages-Spiels fehlgeschlagen');
 assert.ok(!lvDaily.away,'Verlassen darf KEINEN Away-Platz mehr ergeben (kein Wiedereinstieg)');
 assert.strictEqual(lvDaily.dissolved,true,'Tisch des einzigen Menschen muss sich auflösen');
 assert.ok(!server._tables.has(daily.tableId),'Aufgelöster Tisch darf nicht bestehen bleiben');
 // Einzelspiel + Revanche (Turnierserie in v130 entfernt): Tisch
 // künstlich beenden – auch mit mitgeschicktem seriesGames-Wunsch
 // eines alten Clients darf KEINE Serie entstehen.
 const h=await post('/api/tables',{name:'Dennis',profile:prof,playerCount:4,rounds:5,mode:'basis',seriesGames:2});
 await post(`/api/tables/${h.tableId}/action`,{token:h.token,type:'start'});
 const t=server._tables.get(h.tableId); t.phase='gameEnd'; t.players.forEach((p,i)=>p.score=100-i*10);
 v=await get(`/api/tables/${h.tableId}?token=${h.token}`);
 assert.strictEqual(v.series,null,'Turnierserie entfernt (v130): view.series muss null sein');
 assert.strictEqual(v.rankingAward.awards[0].xpGain,80,'EP im Bot-Spiel falsch');
 assert.strictEqual(v.rankingAward.awards[0].ladder,null,'Ladder im Bot-Spiel');
 assert.strictEqual(v.achievementAward[0].xpGain,50,'Erfolgs-EP fehlt');
 assert.strictEqual(v.players[0].level,2,'Levelaufstieg nicht in Spielansicht');
 const ranking=await get('/api/ranking?profileId=p-http-1');
 assert.strictEqual(ranking.profile.progress.xp,130);
 assert.strictEqual(ranking.profile.progress.level,2);
 assert.strictEqual(ranking.profile.ladder.points,20);
 assert.strictEqual(ranking.lists.ladder.length,0,'Bot-Spiel in Ladder-Liste');
 // nextSeries ist mit der Turnierserie tot (v130): Die Aktion wird
 // abgewiesen (400) und legt keinen Tisch an.
 const nextRes=await fetch(base+`/api/tables/${h.tableId}/action`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:h.token,type:'nextSeries'})});
 assert.strictEqual(nextRes.status,400,'nextSeries muss nach Serien-Entfernung fehlschlagen');
 const next=await nextRes.json(); assert.ok(next.error,'nextSeries-Fehler ohne Meldung');
 // Revanche aus beendetem Tisch
 const rem=await post(`/api/tables/${h.tableId}/action`,{token:h.token,type:'rematch'});
 assert.ok(rem.rematchId || rem.rematch);
 // Exakt Dennis: andere Sessions abmelden, Profil+Gast gleiches Gerät = 1.
 await post('/api/presence',{profile:{...prof,id:'p-http-2',name:'Sophia'},sessionId:'sophia-main',deviceId:'sophia-device',leave:true});
 await post('/api/presence',{guestId:'guest-http-1',deviceId:'guest-http-1',sessionId:'guest-tab-1',leave:true});
 await post('/api/presence',{guestId:'guest-http-1',deviceId:'guest-http-1',sessionId:'guest-tab-2',leave:true});
 await post('/api/presence',{guestId:'dennis-device',deviceId:'dennis-device',sessionId:'dennis-guest-same-device',presenceVersion:2,active:true,screen:'main'});
 lobby=await get('/api/lobby?profileId=p-http-1');
 assert.strictEqual(lobby.onlinePlayers,1,'Nur Dennis online, Anzeige nicht exakt 1');
 assert.strictEqual(lobby.onlinePeople.length,1);
 assert.strictEqual(lobby.onlinePeople[0].own,true);
 // Geschlossener Tab: Session künstlich altern lassen -> verfällt.
 for (const sess of server._presenceSessions.values()) sess.at=Date.now()-16000;
 lobby=await get('/api/lobby?profileId=p-http-1&summary=1');
 assert.strictEqual(lobby.onlinePlayers,0,'Geschlossene Session verfällt nicht');
 // Fortschritts-Backup über HTTP: Snapshot wiederherstellen (Server
 // hätte seine Datei verloren), danach steht der Fortschritt wieder.
 // Falsche Profil-ID wird abgelehnt, Mail-Kopplung ist vorbereitet.
 const snap={v:1,epoch:require('../ranking').STORE_EPOCH,id:'p-http-1',name:'Dennis',avatar:'rot-zauberer',title:'Schattenwanderer',color:'#e6c877',cardBack:'standard',
   xp:250,ladder:{points:45,games:3,wins:1,seconds:0,lasts:0,bestPlace:2},
   categories:{'bots-schatten':{points:300,games:2,wins:1,streak:1,bestStreak:1,lossStreak:0,bestLossStreak:0}},
   achievements:{'first-win':123456},counters:{exactRounds:7,exactCountedGames:{}}};
 const restored=await post('/api/profile/restore',{profile:prof,snapshot:snap});
 assert.strictEqual(restored.progress.xp,250,'Restore: EP fehlt');
 assert.strictEqual(restored.progress.level,2,'Restore: Level fehlt');
 assert.strictEqual(restored.ladder.points,45,'Restore: Liga-Punkte fehlen');
 assert.strictEqual(restored.snapshot.xp,250,'Restore: kein neuer Snapshot');
 const board=await get('/api/ranking?profileId=p-http-1');
 assert.strictEqual(board.profile.progress.xp,250,'Restore: Rangliste ohne EP');
 assert.strictEqual(board.profile.categories['bots-schatten'].games,2,'Restore: Statistik fehlt');
 const wrongId=await fetch(base+'/api/profile/restore',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({profile:prof,snapshot:{...snap,id:'p-anderer'}})});
 assert.strictEqual(wrongId.status,400,'Restore mit fremder ID nicht abgelehnt');
 // Komplett-Reset-Sperre: Ein Snapshot aus der alten Store-Generation
 // (epoch 0 / fehlend) darf keinen Fortschritt mehr einspielen – der
 // Neustart bleibt leer, das Profil startet frisch.
 const profAlt={...prof,id:'p-http-alt',name:'Altlast'};
 const altResp=await post('/api/profile/restore',{profile:profAlt,snapshot:{...snap,id:'p-http-alt',name:'Altlast',epoch:0}});
 assert.strictEqual(altResp.reset,true,'Alter Snapshot nicht als Reset erkannt');
 assert.strictEqual(altResp.progress.xp,0,'Alter Snapshot hat Fortschritt eingespielt');
 assert.strictEqual(altResp.storeEpoch,require('../ranking').STORE_EPOCH,'Aktuelle Store-Generation fehlt in der Antwort');
 const altBoard=await get('/api/ranking?profileId=p-http-alt');
 assert.strictEqual(altBoard.profile,undefined,'Alter Snapshot legt das Profil als Hülle wieder an');
 // Freischalt-Overlays exakt EINMAL (Dennis): Der per Snapshot
 // wiederhergestellte Erfolg „first-win“ ist zunächst neu, nach dem
 // Gesehen-Melden (wie im Moment des Anzeigens) nie wieder – und ein
 // Snapshot, der den Gesehen-Status schon enthält, präsentiert den
 // Erfolg gar nicht erst als neu.
 const achNeu=await get('/api/achievements?profileId=p-http-1');
 assert.ok(achNeu.newUnlocks.some(a=>a.id==='first-win'),'Wiederhergestellter Erfolg nicht als neu gemeldet');
 const seenResp=await post('/api/profile/unlock-seen',{profile:prof,ids:['first-win']});
 assert.ok(!seenResp.newUnlocks.some(a=>a.id==='first-win'),'Gesehen-Meldung übernimmt den Status nicht');
 const achDanach=await get('/api/achievements?profileId=p-http-1');
 assert.ok(!achDanach.newUnlocks.some(a=>a.id==='first-win'),'Erfolg nach dem Anzeigen erneut als neu gemeldet');
 const prof9={...prof,id:'p-http-9',name:'Neun'};
 const snap9={...snap,id:'p-http-9',name:'Neun',unlockSeen:['first-win']};
 const restored9=await post('/api/profile/restore',{profile:prof9,snapshot:snap9});
 assert.ok(restored9.snapshot.unlockSeen.includes('first-win'),'Snapshot übernimmt unlockSeen nicht');
 const ach9=await get('/api/achievements?profileId=p-http-9');
 assert.ok(ach9.achievements.find(a=>a.id==='first-win').unlocked,'Kontrolle: Erfolg bei p-http-9 nicht freigeschaltet');
 assert.deepStrictEqual(ach9.newUnlocks,[],'Schon gezeigter Erfolg wird nach Wiederherstellung als neu präsentiert');
 const prof10={...prof,id:'p-http-10',name:'Zehn'};
 await post('/api/profile/restore',{profile:prof10,snapshot:{...snap,id:'p-http-10',name:'Zehn'}});
 const ach10=await get('/api/achievements?profileId=p-http-10');
 assert.ok(ach10.newUnlocks.some(a=>a.id==='first-win'),'Kontrolle: ungesehener Erfolg nicht als neu gemeldet');
 const mailLink=await post('/api/profile/link-email',{profile:prof,email:'Dennis.Fricke@mail.de'});
 assert.strictEqual(mailLink.email,'dennis.fricke@mail.de','Mail-Kopplung nicht gespeichert');
 const mailBoard=await get('/api/ranking?profileId=p-http-1');
 assert.strictEqual(mailBoard.profile.email,'dennis.fricke@mail.de','Mail fehlt im Profil');
 assert.strictEqual(mailBoard.profile.snapshot.email,'dennis.fricke@mail.de','Mail fehlt im Snapshot');
 const mailConflict=await fetch(base+'/api/profile/link-email',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({profile:{...prof,id:'p-http-2',name:'Sophia'},email:'dennis.fricke@mail.de'})});
 assert.strictEqual(mailConflict.status,400,'Mail-Konflikt nicht abgelehnt');
 // Private Nachrichten über HTTP: Freund adden (wie aus „Alle
 // Profile“), Nachricht schreiben, nur Empfänger sieht sie, Invite
 // aus der Freundes-/Profil-Liste heraus funktioniert weiter.
 await post('/api/profile',{create:true,profile:{...prof,id:'p-http-3',name:'Dritter'}});
 const dmBad=await fetch(base+'/api/dm',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({profile:{...prof,id:'p-http-3',name:'Dritter'},friendId:'p-http-1',text:'Ich bin kein Freund'})});
 assert.strictEqual(dmBad.status,400,'DM ohne Freundschaft nicht abgelehnt');
 const dmMsg=await post('/api/dm',{profile:prof,friendId:'p-http-2',text:'Privat: Morgen 19 Uhr?'});
 assert.strictEqual(dmMsg.message.text,'Privat: Morgen 19 Uhr?');
 const dmInbox=await get('/api/dm?profileId=p-http-2&friendId=p-http-1');
 assert.strictEqual(dmInbox.messages.length,1,'Empfänger sieht private Nachricht nicht');
 assert.strictEqual(dmInbox.messages[0].own,false);
 const dmThird=await get('/api/dm?profileId=p-http-3&friendId=p-http-1');
 assert.strictEqual(dmThird.messages.length,0,'Dritter sieht private Nachrichten über HTTP');
 assert.strictEqual(dmThird.canWrite,false);
 // Aufräumen für die Ein-Spiel-Regel: Dennis sitzt noch in den
 // Revanche-Lobbys von oben – per Verlassen freigeben.
 for (const rt of [next.rematch, rem.rematch]) {
   if (rt && rt.tableId && rt.token)
     await post(`/api/tables/${rt.tableId}/action`,{token:rt.token,type:'leave'});
 }
 // Offene Spiele + Einladungs-Lebensdauer + Lobby-Invite + Freund-Beitreten
 const og1=await post('/api/tables',{name:'Dennis',profile:prof,playerCount:4,rounds:8,mode:'dennis'});
 let ogList=await get('/api/open-games');
 const ogame=ogList.games.find(g=>g.tableId===og1.tableId);
 assert.ok(ogame,'Offenes Spiel wird nicht gelistet');
 assert.strictEqual(ogame.hostName,'Dennis');
 assert.strictEqual(ogame.hostProfileId,'p-http-1');
 assert.strictEqual(ogame.modeLabel,'Das Große Ritual');
 assert.strictEqual(ogame.freeSeats,3,'Freie Plätze falsch');
 assert.ok(!('token' in ogame),'Offene-Spiele-Liste leakt Token');
 // Freund sieht das offene Spiel des Freundes (Beitreten-Button-Daten):
 let fdata=await get('/api/friends?profileId=p-http-2');
 assert.ok((fdata.openGames||[]).some(g=>g.tableId===og1.tableId),'Freund sieht offenes Spiel nicht');
 // Einladung direkt aus der Lobby an einen Freund kommt an:
 await post('/api/friends',{profile:prof,friendId:'p-http-2',action:'invite',tableId:og1.tableId});
 let hbS=await post('/api/presence',{profile:sophiaProf,sessionId:'sophia-main',deviceId:'sophia-device',presenceVersion:2,active:true,screen:'main'});
 assert.ok((hbS.invites||[]).some(i=>i.tableId===og1.tableId),'Lobby-Einladung kommt nicht an');
 // Ein-Spiel-Regel (v129/G2): Ein zweites Spiel desselben Hosts
 // ERSETZT sein altes – die wartende Lobby og1 wird aufgelöst, die
 // Neuanlage gewinnt immer (kein 400 mehr). Der BEITRITT zu einem
 // fremden Spiel bleibt dagegen gesperrt, solange er irgendwo sitzt.
 const og2=await post('/api/tables',{name:'Dennis',profile:prof,playerCount:4,rounds:8,mode:'dennis'});
 assert.ok(og2.tableId && og2.tableId!==og1.tableId,'Neuanlage muss einen frischen Tisch geben');
 assert.ok(!server._tables.has(og1.tableId),'Ersetzte Lobby og1 wird nicht aufgelöst');
 ogList=await get('/api/open-games');
 assert.ok(!ogList.games.some(g=>g.tableId===og1.tableId),'Ersetztes Spiel noch offen gelistet');
 const guestTable=await post('/api/tables',{name:'FremderHost',playerCount:4,rounds:5,mode:'basis'});
 const joinFail=await fetch(base+`/api/tables/${guestTable.tableId}/join`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Dennis',profile:prof})});
 assert.strictEqual(joinFail.status,400,'Beitritt zu zweitem Spiel trotz Ein-Spiel-Regel erlaubt');
 // Die Eingeladene sieht genau diese eine (neueste) Einladung.
 await post('/api/friends',{profile:prof,friendId:'p-http-2',action:'invite',tableId:og2.tableId});
 hbS=await post('/api/presence',{profile:sophiaProf,sessionId:'sophia-main',deviceId:'sophia-device',presenceVersion:2,active:true,screen:'main'});
 const fromDennis=(hbS.invites||[]).filter(i=>i.from==='p-http-1');
 assert.strictEqual(fromDennis.length,1,'Doppelte Geister-Einladungen desselben Hosts');
 assert.strictEqual(fromDennis[0].tableId,og2.tableId,'Nicht die neueste Einladung');
 // Spiel startet -> Einladung verfällt, Spiel nicht mehr offen gelistet.
 await post(`/api/tables/${og2.tableId}/action`,{token:og2.token,type:'start'});
 hbS=await post('/api/presence',{profile:sophiaProf,sessionId:'sophia-main',deviceId:'sophia-device',presenceVersion:2,active:true,screen:'main'});
 assert.ok(!(hbS.invites||[]).some(i=>i.tableId===og2.tableId),'Einladung lebt nach Spielstart weiter');
 ogList=await get('/api/open-games');
 assert.ok(!ogList.games.some(g=>g.tableId===og2.tableId),'Gestartetes Spiel noch als offen gelistet');
 console.log('OK HTTP: Offene Spiele, Lobby-Invite, Einladungen verfallen bei Spielstart, keine Geister');
 // Lobby-Führung wandert nach Beitrittsreihenfolge: Ersteller geht ->
 // Nr. 2 führt (und darf starten), geht Nr. 2 auch -> Nr. 3 führt.
 const hp1={...prof,id:'p-http-7',name:'HostA'};
 const hp2={...prof,id:'p-http-8',name:'Zweite'};
 const hp3={...prof,id:'p-http-9',name:'Dritte'};
 const ht=await post('/api/tables',{name:'HostA',profile:hp1,playerCount:4,rounds:5,mode:'basis'});
 const j2=await post(`/api/tables/${ht.tableId}/join`,{name:'Zweite',profile:hp2});
 const j3=await post(`/api/tables/${ht.tableId}/join`,{name:'Dritte',profile:hp3});
 let hv=await get(`/api/tables/${ht.tableId}?token=${ht.token}`);
 assert.strictEqual(hv.hostSeat,0,'Gastgeber ist anfangs nicht der Ersteller');
 await post(`/api/tables/${ht.tableId}/action`,{token:ht.token,type:'leave'});
 hv=await get(`/api/tables/${ht.tableId}?token=${j2.token}`);
 assert.strictEqual(hv.hostSeat,j2.seat,'Führung wandert nicht an die Nr. 2');
 // Bereit-System: Auch die neue Gastgeberin darf erst starten, wenn
 // die verbliebene Gästin bereit ist.
 const blockSucc=await fetch(base+`/api/tables/${ht.tableId}/action`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:j2.token,type:'start'})});
 assert.strictEqual(blockSucc.status,400,'Neue Gastgeberin startet trotz unbereiter Gästin');
 await post(`/api/tables/${ht.tableId}/action`,{token:j3.token,type:'ready',ready:true});
 await post(`/api/tables/${ht.tableId}/action`,{token:j2.token,type:'start'});
 await post(`/api/tables/${ht.tableId}/action`,{token:j2.token,type:'leave'});
 hv=await get(`/api/tables/${ht.tableId}?token=${j3.token}`);
 assert.strictEqual(hv.hostSeat,j3.seat,'Führung wandert nicht an die Nr. 3');
 console.log('OK HTTP: Ein-Spiel-Regel (Erstellen + Beitreten), Verlassen löst auf, Host-Nachfolge 1→2→3');
 // Wiedereinstieg aus der Setup-Ansicht (Dennis-Bug): Er ging aus der
 // Lobby per „← Zurück“ ins Setup und bekam dort nur die rote
 // Sackgasse „Du bist schon in einem Spiel“. Jetzt meldet der Server
 // die wartende Lobby an die Setup-Ansicht zurück (existing) und der
 // Client steigt mit dem gespeicherten Token wieder ein.
 const rp={...prof,id:'p-http-10',name:'Rueckkehr'};
 await post('/api/profile',{create:true,profile:rp});
 const rt1=await post('/api/tables',{name:'Rueckkehr',profile:rp,playerCount:4,rounds:5,mode:'basis'});
 const rtBack=await post('/api/tables',{name:'Rueckkehr',profile:rp,playerCount:4,rounds:5,mode:'basis',rejoinLobby:true});
 assert.strictEqual(rtBack.existing,true,'Wartende Lobby wird der Setup-Ansicht nicht als Wiedereinstieg gemeldet');
 assert.strictEqual(rtBack.tableId,rt1.tableId,'Wiedereinstieg zeigt auf einen anderen Tisch');
 // Ohne die Setup-Anfrage gilt seit v129 (Dennis, G2): Die
 // Neuanlage ersetzt die eigene wartende Lobby – frischer Tisch,
 // alte Lobby aufgelöst, kein Fehler mehr.
 const rtNeu=await post('/api/tables',{name:'Rueckkehr',profile:rp,playerCount:4,rounds:5,mode:'basis'});
 assert.ok(rtNeu.tableId && rtNeu.tableId!==rt1.tableId,'Neuanlage ohne Wiedereinstieg-Kontext muss ersetzen (v129)');
 assert.ok(!server._tables.has(rt1.tableId),'Ersetzte wartende Lobby nicht aufgelöst');
 // Nach Spielende darf keine veraltete Sperre hängen bleiben: Tisch
 // auf gameEnd setzen (so steht er nach dem letzten Stich serverseitig)
 // -> neues Erstellen geht sofort wieder.
 server._tables.get(rtNeu.tableId).phase='gameEnd';
 const rt2=await post('/api/tables',{name:'Rueckkehr',profile:rp,playerCount:4,rounds:5,mode:'basis'});
 assert.ok(rt2.tableId && rt2.tableId!==rtNeu.tableId,'Nach Spielende hängt eine veraltete Ein-Spiel-Sperre');
 await post(`/api/tables/${rt2.tableId}/action`,{token:rt2.token,type:'leave'});
 console.log('OK HTTP: Wiedereinstieg in wartende Lobby aus dem Setup, Neuanlage ersetzt (v129), keine Sperre nach Spielende');
 // Lobby-Einstellungen nachträglich ändern (Dennis): Der Gastgeber geht
 // aus der Lobby ins Erstellen-Menü zurück; dort darf der Button nicht
 // „Spiel erstellen“ heißen, sondern übernimmt die geänderten
 // Einstellungen in die BESTEHENDE Lobby – beigetretene Spieler bleiben
 // am Tisch und sehen die neuen Werte.
 const sp1={...prof,id:'p-http-11',name:'Steller'}; await post('/api/profile',{create:true,profile:sp1});
 const sp2={...prof,id:'p-http-12',name:'Mitspielerin'}; await post('/api/profile',{create:true,profile:sp2});
 const st=await post('/api/tables',{name:'Steller',profile:sp1,playerCount:4,rounds:5,mode:'basis'});
 const sj=await post(`/api/tables/${st.tableId}/join`,{name:'Mitspielerin',profile:sp2});
 // Bereit-System: Neue Gästin startet als „nicht bereit“; ihr Klick
 // setzt den Status (im View sichtbar). Der Gastgeber hat KEINEN
 // Bereit-Button – seine Bereit-Aktion wird abgelehnt.
 let svJ=await get('/api/tables/'+st.tableId+'?'+new URLSearchParams({token:sj.token}));
 assert.strictEqual(svJ.players[sj.seat].ready,false,'Neuer Gast startet nicht als „nicht bereit“');
 const hostReady=await fetch(base+`/api/tables/${st.tableId}/action`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:st.token,type:'ready',ready:true})});
 assert.strictEqual(hostReady.status,400,'Gastgeber kann sich selbst „bereit“ setzen');
 await post(`/api/tables/${st.tableId}/action`,{token:sj.token,type:'ready',ready:true});
 let sv0=await get('/api/tables/'+st.tableId+'?'+new URLSearchParams({token:sj.token}));
 assert.strictEqual(sv0.players[sj.seat].ready,true,'Bereit-Status der Gästin wird nicht angezeigt');
 // Nur der Gastgeber darf ändern:
 const fremdSet=await fetch(base+`/api/tables/${st.tableId}/settings`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:sj.token,playerCount:4,rounds:8,mode:'dennis'})});
 assert.strictEqual(fremdSet.status,403,'Nicht-Gastgeber darf Lobby-Einstellungen ändern');
 // Gastgeber ändert Kartenset, Runden, Ansage-Modus und Schwierigkeit:
 const setRes=await post(`/api/tables/${st.tableId}/settings`,{token:st.token,playerCount:4,rounds:8,mode:'dennis',bidMode:'geheim',difficulty:'bannkreis',einfarbig:true});
 assert.strictEqual(setRes.mode,'dennis','Neues Kartenset wird nicht übernommen');
 assert.strictEqual(setRes.deckSize,72,'Deckgröße folgt dem Kartenset nicht');
 assert.strictEqual(setRes.totalRounds,8,'Neue Rundenzahl wird nicht übernommen');
 assert.strictEqual(setRes.bidMode,'geheim','Neuer Ansage-Modus wird nicht übernommen');
 assert.strictEqual(setRes.difficulty,'bannkreis','Neue Schwierigkeit wird nicht übernommen');
 // Die beigetretene Spielerin bleibt am Tisch und sieht die neuen Werte:
 let sv=await get('/api/tables/'+st.tableId+'?'+new URLSearchParams({token:sj.token}));
 assert.strictEqual(sv.players[sj.seat].claimed,true,'Beigetretene Spielerin fliegt durch die Änderung raus');
 assert.strictEqual(sv.players[sj.seat].name,'Mitspielerin','Platz der Mitspielerin geht verloren');
 assert.strictEqual(sv.players[sj.seat].ready,false,'Einstellungsänderung setzt den Bereit-Status der Gästin nicht zurück');
 assert.strictEqual(sv.modeLabel,'Das Große Ritual','Mitspielerin sieht das neue Kartenset nicht in der Lobby');
 assert.strictEqual(sv.totalRounds,8,'Mitspielerin sieht die neue Rundenzahl nicht in der Lobby');
 assert.strictEqual(sv.hostSeat,0,'Gastgeber wechselt durch die Einstellungsänderung');
 // Spielerzahl schrumpfen geht nur bis zur Zahl der Beigetretenen:
 await post('/api/profile',{create:true,profile:{...prof,id:'p-http-13',name:'VollHost'}});
 const voll=await post('/api/tables',{name:'VollHost',profile:{...prof,id:'p-http-13',name:'VollHost'},playerCount:4,rounds:5,mode:'basis'});
 for (const [i,pid] of ['p-http-14','p-http-15','p-http-16'].entries()) {
   await post('/api/profile',{create:true,profile:{...prof,id:pid,name:'Voll'+i}});
   await post(`/api/tables/${voll.tableId}/join`,{name:'Voll'+i,profile:{...prof,id:pid,name:'Voll'+i}});
 }
 const zuKlein=await fetch(base+`/api/tables/${voll.tableId}/settings`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:voll.token,playerCount:3,rounds:5,mode:'basis'})});
 assert.strictEqual(zuKlein.status,400,'Weniger Plätze als beigetretene Spieler wird nicht abgelehnt');
 // Laufendes Spiel: Einstellungen werden NICHT mehr angewendet.
 // Erst ist der Start gesperrt (Gästin nach der Änderung unbereit,
 // Fehlermeldung nennt sie), nach ihrem erneuten Bereit geht er.
 const blockStart=await fetch(base+`/api/tables/${st.tableId}/action`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:st.token,type:'start'})});
 assert.strictEqual(blockStart.status,400,'Gastgeber startet trotz unbereiter Gästin');
 const blockMsg=(await blockStart.json()).error||'';
 assert.ok(blockMsg.includes('Mitspielerin'),'Start-Fehlermeldung nennt die fehlende Gästin nicht: '+blockMsg);
 await post(`/api/tables/${st.tableId}/action`,{token:sj.token,type:'ready',ready:true});
 await post(`/api/tables/${st.tableId}/action`,{token:st.token,type:'start'});
 const laufSet=await fetch(base+`/api/tables/${st.tableId}/settings`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:st.token,playerCount:4,rounds:5,mode:'basis'})});
 assert.strictEqual(laufSet.status,400,'Einstellungen werden trotz laufendem Spiel angewendet');
 sv=await get('/api/tables/'+st.tableId+'?'+new URLSearchParams({token:st.token}));
 assert.strictEqual(sv.totalRounds,8,'Laufendes Spiel wurde durch die abgelehnte Änderung verändert');
 console.log('OK HTTP: Lobby-Einstellungen übernehmen (Gastgeber), Mitspieler bleiben und sehen neue Werte, laufendes Spiel geschützt');
 // Start-Countdown (Dennis): Sind alle menschlichen Gäste bereit,
 // läuft ein serverseitiger Countdown (im Lobby-State für alle
 // gleich sichtbar) und die Partie startet nach Ablauf von selbst –
 // genau einmal. Abbruch bei Bereit-Rücknahme und bei Beitritt;
 // der Gastgeber darf vorher manuell starten; ganz allein gibt es
 // keinen Countdown (Direktstart wie bisher).
 const cd1={...prof,id:'p-http-20',name:'CdHost'}; await post('/api/profile',{create:true,profile:cd1});
 const cd2={...prof,id:'p-http-21',name:'CdGast'}; await post('/api/profile',{create:true,profile:cd2});
 const cd3={...prof,id:'p-http-22',name:'CdGast2'}; await post('/api/profile',{create:true,profile:cd3});
 const ct=await post('/api/tables',{name:'CdHost',profile:cd1,playerCount:4,rounds:5,mode:'basis'});
 const cj=await post(`/api/tables/${ct.tableId}/join`,{name:'CdGast',profile:cd2});
 let cv=await get('/api/tables/'+ct.tableId+'?'+new URLSearchParams({token:ct.token}));
 assert.strictEqual(cv.startCountdown,null,'Countdown läuft schon vor „Bereit“ der Gäste');
 await post(`/api/tables/${ct.tableId}/action`,{token:cj.token,type:'ready',ready:true});
 cv=await get('/api/tables/'+ct.tableId+'?'+new URLSearchParams({token:ct.token}));
 assert.ok(cv.startCountdown && cv.startCountdown.seconds>=1 && cv.startCountdown.seconds<=5,
   'Countdown erscheint nach „Bereit“ aller Gäste im Lobby-State');
 const cdEndsAt=cv.startCountdown.endsAt;
 const cvG=await get('/api/tables/'+ct.tableId+'?'+new URLSearchParams({token:cj.token}));
 assert.ok(cvG.startCountdown && cvG.startCountdown.endsAt===cdEndsAt,
   'Countdown ist für alle Clients gleich (gleiche Endzeit)');
 assert.strictEqual(cv.phase,'lobby','Partie läuft noch nicht während des Countdowns');
 server._lobbyTick(Date.now()+6000); // Countdown abgelaufen
 cv=await get('/api/tables/'+ct.tableId+'?'+new URLSearchParams({token:ct.token}));
 assert.notStrictEqual(cv.phase,'lobby','Partie startet nach Countdown-Ablauf von selbst');
 const phaseNachStart=cv.phase;
 server._lobbyTick(Date.now()+12000); // zweiter Takt darf nichts mehr starten/ändern
 cv=await get('/api/tables/'+ct.tableId+'?'+new URLSearchParams({token:ct.token}));
 assert.strictEqual(cv.phase,phaseNachStart,'Countdown startet die Partie genau einmal');
 console.log('OK HTTP: Start-Countdown – alle bereit → Auto-Start nach Ablauf, genau einmal');
 // Abbruch-Regeln: Bereit-Rücknahme stoppt den Countdown; ein
 // Beitritt während des Countdowns bricht ihn ab und bewertet neu.
 // (Frische Profile – die ersten sitzen schon in der laufenden Partie.)
 const cd4={...prof,id:'p-http-23',name:'CdHost2'}; await post('/api/profile',{create:true,profile:cd4});
 const cd5={...prof,id:'p-http-24',name:'CdGast3'}; await post('/api/profile',{create:true,profile:cd5});
 const cd6={...prof,id:'p-http-25',name:'CdGast4'}; await post('/api/profile',{create:true,profile:cd6});
 const ct2=await post('/api/tables',{name:'CdHost2',profile:cd4,playerCount:4,rounds:5,mode:'basis'});
 const cj2=await post(`/api/tables/${ct2.tableId}/join`,{name:'CdGast3',profile:cd5});
 await post(`/api/tables/${ct2.tableId}/action`,{token:cj2.token,type:'ready',ready:true});
 let cv2=await get('/api/tables/'+ct2.tableId+'?'+new URLSearchParams({token:ct2.token}));
 assert.ok(cv2.startCountdown,'Countdown läuft vor der Bereit-Rücknahme');
 await post(`/api/tables/${ct2.tableId}/action`,{token:cj2.token,type:'ready',ready:false});
 cv2=await get('/api/tables/'+ct2.tableId+'?'+new URLSearchParams({token:ct2.token}));
 assert.strictEqual(cv2.startCountdown,null,'Countdown bricht bei Bereit-Rücknahme ab');
 server._lobbyTick(Date.now()+10000);
 cv2=await get('/api/tables/'+ct2.tableId+'?'+new URLSearchParams({token:ct2.token}));
 assert.strictEqual(cv2.phase,'lobby','kein Start nach abgebrochenem Countdown');
 await post(`/api/tables/${ct2.tableId}/action`,{token:cj2.token,type:'ready',ready:true});
 cv2=await get('/api/tables/'+ct2.tableId+'?'+new URLSearchParams({token:ct2.token}));
 assert.ok(cv2.startCountdown,'Countdown läuft nach erneutem Bereit wieder');
 const cj3=await post(`/api/tables/${ct2.tableId}/join`,{name:'CdGast4',profile:cd6});
 cv2=await get('/api/tables/'+ct2.tableId+'?'+new URLSearchParams({token:ct2.token}));
 assert.strictEqual(cv2.startCountdown,null,'Beitritt während des Countdowns bricht ihn ab');
 await post(`/api/tables/${ct2.tableId}/action`,{token:cj3.token,type:'ready',ready:true});
 cv2=await get('/api/tables/'+ct2.tableId+'?'+new URLSearchParams({token:ct2.token}));
 assert.ok(cv2.startCountdown,'nach Bereit aller (inkl. neuem Gast) läuft der Countdown erneut');
 await post(`/api/tables/${ct2.tableId}/action`,{token:ct2.token,type:'start'});
 cv2=await get('/api/tables/'+ct2.tableId+'?'+new URLSearchParams({token:ct2.token}));
 assert.notStrictEqual(cv2.phase,'lobby','manueller Start vor Countdown-Ende bleibt möglich');
 console.log('OK HTTP: Start-Countdown – Abbruch bei Rücknahme/Beitritt, Neubewertung, manueller Start ok');
 // Gastgeber allein: kein Countdown, kein Selbststart, Direktstart.
 const cd7={...prof,id:'p-http-26',name:'CdHost3'}; await post('/api/profile',{create:true,profile:cd7});
 const ct3=await post('/api/tables',{name:'CdHost3',profile:cd7,playerCount:4,rounds:5,mode:'basis'});
 let cv3=await get('/api/tables/'+ct3.tableId+'?'+new URLSearchParams({token:ct3.token}));
 assert.strictEqual(cv3.startCountdown,null,'kein Countdown ohne menschliche Gäste');
 server._lobbyTick(Date.now()+10000);
 cv3=await get('/api/tables/'+ct3.tableId+'?'+new URLSearchParams({token:ct3.token}));
 assert.strictEqual(cv3.phase,'lobby','allein startet nichts von selbst');
 await post(`/api/tables/${ct3.tableId}/action`,{token:ct3.token,type:'start'});
 cv3=await get('/api/tables/'+ct3.tableId+'?'+new URLSearchParams({token:ct3.token}));
 assert.notStrictEqual(cv3.phase,'lobby','Direktstart des alleinigen Gastgebers klappt');
 console.log('OK HTTP: Start-Countdown – Gastgeber allein ohne Countdown, Direktstart wie bisher');
 // --- v129 + Dennis-Korrektur: Verlassen → Bot-Ersatz OHNE
 // Wiedereinstieg (G), Spieler-Status (E), Gesamt-Rangliste (H),
 // Neuanlage ersetzt altes Spiel (G2)
 {
   const awayProf={...prof,id:'p-http-40',name:'WegUndZurueck'};
   await post('/api/profile',{create:true,profile:awayProf});
   const g1=await post('/api/tables',{name:'WegUndZurueck',profile:awayProf,playerCount:3,rounds:5,mode:'basis'});
   await post(`/api/tables/${g1.tableId}/action`,{token:g1.token,type:'start'});
   let gv=await get(`/api/tables/${g1.tableId}?token=${g1.token}`);
   assert.notStrictEqual(gv.phase,'lobby','Bot-Partie läuft');
   // E: In der Lobby-Datenlieferung steht der Status „Im Spiel“.
   let lob=await get('/api/lobby?profileId=p-http-40');
   assert.strictEqual((lob.profiles.find(p=>p.id==='p-http-40')||{}).activity,'playing','Status „Im Spiel“ fehlt');
   // G (Korrektur): Freiwilliges Verlassen als einziger Mensch →
   // KEIN Away-Platz, Tisch wird aufgelöst, alter Zugang tot.
   const lv=await post(`/api/tables/${g1.tableId}/action`,{token:g1.token,type:'leave',profileId:'p-http-40'});
   assert.strictEqual(lv.left,true,'Leave muss klappen');
   assert.ok(!lv.away,'Leave darf KEINEN Away-Platz mehr ergeben');
   assert.strictEqual(lv.dissolved,true,'Solo-Tisch muss sich beim Verlassen auflösen');
   assert.ok(!server._tables.has(g1.tableId),'Aufgelöster Tisch darf nicht bestehen bleiben');
   // Kein Wiedereinstieg: „reclaim“ auf den toten Tisch läuft ins Leere.
   const rawPost=async(p,b)=>{const r=await fetch(base+p,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});return {status:r.status,data:await r.json()};};
   const rc=await rawPost(`/api/tables/${g1.tableId}/action`,{token:g1.token,type:'reclaim',profileId:'p-http-40'});
   assert.strictEqual(rc.status,404,'Reclaim auf aufgelösten Tisch muss fehlschlagen (404)');
   assert.ok(rc.data.error,'Reclaim-Antwort muss einen Fehler tragen');
   assert.ok(rc.data.mySeat===null||rc.data.mySeat===undefined,'Reclaim darf keinen Platz zurückgeben');
   // G mit Mitspieler: Sitzt noch ein zweiter Mensch am Tisch, läuft
   // die Partie mit Bot-Ersatz weiter – der Aussteiger bleibt aber
   // draußen (alter Zugang tot, Reclaim abgelehnt).
   const stayProf={...prof,id:'p-http-42',name:'BleibtDrin'};
   await post('/api/profile',{create:true,profile:stayProf});
   const g3=await post('/api/tables',{name:'WegUndZurueck',profile:awayProf,playerCount:4,rounds:5,mode:'basis'});
   const j3=await post(`/api/tables/${g3.tableId}/join`,{name:'BleibtDrin',profile:stayProf});
   assert.ok(j3.token,'Zweiter Mensch tritt bei');
   await post(`/api/tables/${g3.tableId}/action`,{token:j3.token,type:'ready',ready:true});
   await post(`/api/tables/${g3.tableId}/action`,{token:g3.token,type:'start'});
   gv=await get(`/api/tables/${g3.tableId}?token=${j3.token}`);
   assert.notStrictEqual(gv.phase,'lobby','Zwei-Menschen-Partie läuft');
   const lv3=await post(`/api/tables/${g3.tableId}/action`,{token:g3.token,type:'leave',profileId:'p-http-40'});
   assert.strictEqual(lv3.left,true,'Leave mit Mitspieler muss klappen');
   assert.ok(!lv3.dissolved,'Tisch mit verbleibendem Menschen darf sich NICHT auflösen');
   assert.ok(server._tables.has(g3.tableId),'Partie läuft für den Mitspieler weiter');
   gv=await get(`/api/tables/${g3.tableId}?token=${j3.token}`);
   assert.strictEqual(gv.players[0].isBot,true,'Platz des Aussteigers spielt ein Bot weiter');
   const backView=await get(`/api/tables/${g3.tableId}?token=${g3.token}`);
   assert.ok(backView.mySeat===null||backView.mySeat===undefined,'Alter Zugang des Aussteigers ist tot (kein Sitz)');
   const rc3=await rawPost(`/api/tables/${g3.tableId}/action`,{token:g3.token,type:'reclaim',profileId:'p-http-40'});
   assert.strictEqual(rc3.status,403,'Reclaim des Aussteigers muss abgelehnt werden (403)');
   assert.ok(rc3.data.error,'Reclaim-Ablehnung muss einen Fehler tragen');
   gv=await get(`/api/tables/${g3.tableId}?token=${j3.token}`);
   assert.strictEqual(gv.players[0].isBot,true,'Platz bleibt auch nach Reclaim-Versuch ein Bot-Platz');
   // G2: Neues Spiel erstellen geht für den Aussteiger sofort wieder.
   const g2=await post('/api/tables',{name:'WegUndZurueck',profile:awayProf,playerCount:3,rounds:5,mode:'basis'});
   assert.ok(g2.tableId && g2.tableId!==g3.tableId && g2.tableId!==g1.tableId,'Neuanlage erstellt einen frischen Tisch');
   // G2: Einrichten-Leiste ist weg – der Hauptmenü-Eintrag bleibt
   // (Client-Markup wird in client.test.js geprüft).
   // E: Offene Lobby eines anderen Spielers = „Spiel offen“.
   const lobProf={...prof,id:'p-http-41',name:'LobbyWart'};
   await post('/api/profile',{create:true,profile:lobProf});
   await post('/api/tables',{name:'LobbyWart',profile:lobProf,playerCount:4,rounds:5,mode:'basis'});
   lob=await get('/api/lobby?profileId=p-http-41');
   assert.strictEqual((lob.profiles.find(p=>p.id==='p-http-41')||{}).activity,'lobby','Status „Spiel offen“ fehlt');
   // H: Gesamt-Rangliste aller Spieler ist in der Ranking-Antwort.
   const rk=await get('/api/ranking?profileId=p-http-40');
   assert.ok(Array.isArray(rk.lists.allPlayers),'lists.allPlayers fehlt');
   const me40=rk.lists.allPlayers.find(p=>p.id==='p-http-40');
   assert.ok(me40,'Eigener Eintrag in der Gesamt-Rangliste fehlt');
   assert.strictEqual(me40.points,20,'Gesamt-Rangliste: Liga-Punkte am Eintrag');
   assert.ok(me40.league && me40.league.id==='bronze','Gesamt-Rangliste: Liga-Symbol/-Stufe am Eintrag');
   assert.ok(rk.lists.allPlayers.every(p=>!p.ai),'Keine Bewohner in der Gesamt-Rangliste');
   console.log('OK HTTP v129: Away/Reclaim, Neuanlage ersetzt, Spieler-Status, Gesamt-Rangliste');
 }
 console.log('features-http.test.js OK');
 server.close(); process.exit(0);
})().catch(e=>{console.error(e);process.exit(1);});
