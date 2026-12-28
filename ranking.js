'use strict';
// Ranglisten-Logik (rein, testbar). Bots werden nie gelistet, nur Menschen
// mit Profil-ID. Getrennte Wertungen: online gegen Menschen und gegen Bots
// je Schwierigkeit. Tutorial zählt nicht, jedes Spiel nur einmal.
const CATEGORIES = {
  online: 'Online gegen Menschen',
  'bots-lehrling': 'Gegen Bots · Gaukler-Lehrling',
  'bots-schatten': 'Gegen Bots · Schatten-Spieler',
  'bots-bannkreis': 'Gegen Bots · Bannkreis-Meister',
};
const DIFFICULTY_BONUS = { lehrling: 0, schatten: 50, bannkreis: 100 };

const ACHIEVEMENTS = [
  { id:'first-win', icon:'🏆', name:'Erster Sieg', desc:'Gewinne dein erstes Spiel.', reward:'Titel „Erster Sieger“', title:'Erster Sieger' },
  { id:'exact-10', icon:'🎯', name:'Präzisionsmagier', desc:'Sage 10 Stiche an und triff genau.', reward:'Titel „Präzisionsmagier“ + Kartenrücken Glut', title:'Präzisionsmagier', cardBack:'phoenix' },
  { id:'bombe-last', icon:'💣', name:'Bombenleger', desc:'Sprenge mit der Bombe den letzten Stich einer Runde.', reward:'Titel „Bombenleger“', title:'Bombenleger' },
  { id:'bann-drache', icon:'⛔', name:'Bannbrecher', desc:'Zerstöre einen Drachen mit dem Bannkreis.', reward:'Titel „Bannbrecher“ + Kartenrücken Bannkreis-Gold', title:'Bannbrecher', cardBack:'bannkreis' },
  { id:'fee-drache', icon:'🧚', name:'Drachentöter', desc:'Schlage den Drachen mit der Fee.', reward:'Titel „Drachentöter“ + Kartenrücken Drachen-Schwarz', title:'Drachentöter', cardBack:'drache' },
  { id:'umkehr-win', icon:'👑', name:'Gauklerkönig', desc:'Gewinne einen Stich als Gaukler durch Umkehr.', reward:'Kartenrücken Fee-Silber', cardBack:'fee' },
  { id:'nebel-pot', icon:'🌫️', name:'Nebelräuber', desc:'Gewinne einen Nebel-Pott.', reward:'Kartenrücken Werwolf-Mond', cardBack:'werwolf' },
  { id:'exact-zero', icon:'🕳️', name:'Nullnummer', desc:'Sage 0 Stiche an und triff genau.', reward:'Kartenrücken Tiefsee', cardBack:'leviathan' },
  { id:'exact-5', icon:'✨', name:'Sichere Hand', desc:'Triff in einem Spiel 5 Ansagen genau.', reward:'Kartenrücken Wald', cardBack:'baumriese' },
  { id:'wins-10', icon:'⚔️', name:'Schattenlegende', desc:'Gewinne 10 Spiele.', reward:'Kartenrücken Wüste', cardBack:'riesenadler' },
  { id:'daily-win', icon:'📅', name:'Tagesheld', desc:'Gewinne die tägliche Herausforderung.', reward:'Titel „Tagesheld“', title:'Tagesheld' },
  { id:'series-win', icon:'🏟️', name:'Turniermeister', desc:'Gewinne eine Turnierserie.', reward:'Titel „Turniermeister“', title:'Turniermeister' },
  { id:'streak-3', icon:'🔥', name:'Siegesserie', desc:'Gewinne 3 Spiele in Folge.', reward:'Titel „Feuerlauf“', title:'Feuerlauf' },
  { id:'streak-5', icon:'🌋', name:'Unaufhaltsam', desc:'Gewinne 5 Spiele in Folge.', reward:'Titel „Unaufhaltsamer“', title:'Unaufhaltsamer' },
  { id:'streak-10', icon:'☄️', name:'Schattensturm', desc:'Gewinne 10 Spiele in Folge.', reward:'Titel „Schattensturm“', title:'Schattensturm' },
  { id:'loss-3', icon:'🕯️', name:'Pechsträhne', desc:'Verliere 3 Spiele in Folge.', reward:'Titel „Pechvogel“', title:'Pechvogel' },
  { id:'loss-5', icon:'⚰️', name:'Grabesruhe', desc:'Verliere 5 Spiele in Folge.', reward:'Titel „Grabwanderer“', title:'Grabwanderer' },
  { id:'loss-10', icon:'💀', name:'Untot', desc:'Verliere 10 Spiele in Folge und spiel trotzdem weiter.', reward:'Titel „Untoter“', title:'Untoter' },
  { id:'wins-25', icon:'👑', name:'Schattenkönig', desc:'Gewinne 25 Spiele.', reward:'Titel „Schattenkönig“', title:'Schattenkönig' },
  { id:'wins-50', icon:'🌑', name:'Herr der Schatten', desc:'Gewinne 50 Spiele.', reward:'Titel „Herr der Schatten“', title:'Herr der Schatten' },
  { id:'online-5', icon:'🌐', name:'Menschenjäger', desc:'Gewinne 5 Online-Spiele gegen Menschen.', reward:'Titel „Menschenjäger“', title:'Menschenjäger' },
  { id:'online-15', icon:'🗡️', name:'Duellmeister', desc:'Gewinne 15 Online-Spiele gegen Menschen.', reward:'Titel „Duellmeister“', title:'Duellmeister' },
  { id:'bannkreis-3', icon:'⛔', name:'Meisterbrecher', desc:'Gewinne 3 Spiele gegen Bannkreis-Meister-Bots.', reward:'Titel „Meisterbrecher“', title:'Meisterbrecher' },
  { id:'bannkreis-10', icon:'🔮', name:'Großmagier-Schreck', desc:'Gewinne 10 Spiele gegen Bannkreis-Meister-Bots.', reward:'Titel „Großmagier-Schreck“', title:'Großmagier-Schreck' },
  { id:'exact-25', icon:'🎯', name:'Ansage-Orakel', desc:'Triff insgesamt 25 Ansagen genau.', reward:'Titel „Ansage-Orakel“', title:'Ansage-Orakel' },
  { id:'exact-100', icon:'🧿', name:'Schicksalsleser', desc:'Triff insgesamt 100 Ansagen genau.', reward:'Titel „Schicksalsleser“', title:'Schicksalsleser' },
  { id:'games-25', icon:'🃏', name:'Stammgast', desc:'Spiele 25 Spiele.', reward:'Titel „Stammgast“', title:'Stammgast' },
  { id:'games-100', icon:'🏰', name:'Burgherr', desc:'Spiele 100 Spiele.', reward:'Titel „Burgherr“', title:'Burgherr' },
];
const CHAT_MAX_MESSAGES = 200;
const CHAT_MAX_LENGTH = 240;
const CHAT_MIN_INTERVAL_MS = 2500;
const PRESENCE_TTL_MS = 35000;
function emptyStore() {
  return { players: {}, countedGames: {}, daily: {}, friends: {}, invites: [], presence: {}, chat: [], chatSeq: 0 };
}
function ensureStore(store) {
  store.players = store.players || {}; store.countedGames = store.countedGames || {};
  store.daily = store.daily || {}; store.friends = store.friends || {};
  store.invites = store.invites || []; store.presence = store.presence || {};
  store.chat = Array.isArray(store.chat) ? store.chat.slice(-CHAT_MAX_MESSAGES) : [];
  store.chatSeq = Number.isFinite(store.chatSeq)
    ? store.chatSeq
    : store.chat.reduce((max, m) => Math.max(max, Number(m && m.id) || 0), 0);
  return store;
}
function emptyStats() { return { points: 0, games: 0, wins: 0, bestStreak: 0, streak: 0 }; }

function categoryOf(t) {
  const humans = (t.players || []).filter(p => p.claimed && !p.isBot);
  if (humans.length >= 2) return 'online';
  const d = DIFFICULTY_BONUS[t.difficulty] !== undefined ? t.difficulty : 'schatten';
  return 'bots-' + d;
}
// Punkteformel für den Sieg (Platz 1, Gleichstand = alle Sieger):
// 100 Basis + 20 je Spieler über 3 + 5 je Runde + Schwierigkeits-Bonus
// (Lehrling 0 / Schatten 50 / Bannkreis 100, online 75) + Vorsprung-Bonus
// (Punkteabstand zum Zweiten, gedeckelt auf 50).
function winPoints(t, winnerScore, secondScore) {
  const cat = categoryOf(t);
  const diffBonus = cat === 'online' ? 75 : DIFFICULTY_BONUS[t.difficulty] || 0;
  const margin = Math.max(0, Math.min(50, winnerScore - secondScore));
  return 100 + 20 * Math.max(0, (t.playerCount || 4) - 3)
    + 5 * (t.totalRounds || 0) + diffBonus + margin;
}
function upsertProfile(store, profile) {
  if (!profile || !profile.id) return null;
  const id = String(profile.id).slice(0, 64);
  if (!store.players[id]) store.players[id] = { id, name: '', avatar: null, title: '', color: '', categories: {} };
  const p = store.players[id];
  if (profile.name) p.name = String(profile.name).slice(0, 20);
  if (profile.avatar) p.avatar = String(profile.avatar).slice(0, 40);
  if (profile.avatarImg !== undefined) p.avatarImg = (typeof profile.avatarImg === 'string'
    && profile.avatarImg.length <= 80000
    && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(profile.avatarImg)) ? profile.avatarImg : '';
  if (profile.title !== undefined) p.title = String(profile.title || '').slice(0, 30);
  if (profile.color) p.color = String(profile.color).slice(0, 20);
  if (profile.cardBack) p.cardBack = String(profile.cardBack).slice(0, 30);
  p.achievements = p.achievements || {};
  return p;
}
function totalsOf(prof) {
  const tot = { games:0, wins:0, points:0 };
  for (const st of Object.values(prof.categories || {})) { tot.games += st.games||0; tot.wins += st.wins||0; tot.points += st.points||0; }
  return tot;
}
function unlock(prof, id, out) {
  prof.achievements = prof.achievements || {};
  if (!prof.achievements[id]) { prof.achievements[id] = Date.now(); out.push(id); }
}
function evaluateAchievements(store, t, opts = {}) {
  ensureStore(store);
  const humans = (t.players || []).filter(p => p.claimed && !p.isBot && p.profileId);
  const scores = t.players.map(p=>p.score||0); const top = Math.max(...scores);
  const result = [];
  for (const p of humans) {
    const prof = upsertProfile(store, { id:p.profileId, name:p.name, avatar:p.avatar, avatarImg:p.avatarImg, title:p.title, color:p.color, cardBack:p.cardBack });
    const before = { ...prof.achievements }; const fresh = [];
    const tot = totalsOf(prof); const st = p.stats || {}; const won = (p.score||0) === top;
    if (won && tot.wins >= 1) unlock(prof,'first-win',fresh);
    if ((st.maxExactBid||0) >= 10) unlock(prof,'exact-10',fresh);
    if (st.bombeLast) unlock(prof,'bombe-last',fresh);
    if (st.bannVsDrache) unlock(prof,'bann-drache',fresh);
    if (st.feeVsDrache) unlock(prof,'fee-drache',fresh);
    if (st.umkehrWin) unlock(prof,'umkehr-win',fresh);
    if (st.nebelPotWin) unlock(prof,'nebel-pot',fresh);
    if ((st.exactZero||0) >= 1) unlock(prof,'exact-zero',fresh);
    if ((st.exactRounds||0) >= 5) unlock(prof,'exact-5',fresh);
    if (tot.wins >= 10) unlock(prof,'wins-10',fresh);
    if (t.daily && won) unlock(prof,'daily-win',fresh);
    if (opts.seriesWinnerId && opts.seriesWinnerId === p.profileId) unlock(prof,'series-win',fresh);
    prof.counters = prof.counters || {};
    if (!t.daily) prof.counters.exactRounds = (prof.counters.exactRounds||0) + (st.exactRounds||0);
    const cats = prof.categories || {};
    const bestStreak = Math.max(0, ...Object.values(cats).map(c=>c.bestStreak||0));
    const bestLoss = Math.max(0, ...Object.values(cats).map(c=>c.bestLossStreak||0));
    if (bestStreak >= 3) unlock(prof,'streak-3',fresh);
    if (bestStreak >= 5) unlock(prof,'streak-5',fresh);
    if (bestStreak >= 10) unlock(prof,'streak-10',fresh);
    if (bestLoss >= 3) unlock(prof,'loss-3',fresh);
    if (bestLoss >= 5) unlock(prof,'loss-5',fresh);
    if (bestLoss >= 10) unlock(prof,'loss-10',fresh);
    if (tot.wins >= 25) unlock(prof,'wins-25',fresh);
    if (tot.wins >= 50) unlock(prof,'wins-50',fresh);
    if (((cats.online||{}).wins||0) >= 5) unlock(prof,'online-5',fresh);
    if (((cats.online||{}).wins||0) >= 15) unlock(prof,'online-15',fresh);
    if (((cats['bots-bannkreis']||{}).wins||0) >= 3) unlock(prof,'bannkreis-3',fresh);
    if (((cats['bots-bannkreis']||{}).wins||0) >= 10) unlock(prof,'bannkreis-10',fresh);
    if ((prof.counters.exactRounds||0) >= 25) unlock(prof,'exact-25',fresh);
    if ((prof.counters.exactRounds||0) >= 100) unlock(prof,'exact-100',fresh);
    if (tot.games >= 25) unlock(prof,'games-25',fresh);
    if (tot.games >= 100) unlock(prof,'games-100',fresh);
    if (fresh.length) result.push({ seat:p.seat, profileId:p.profileId, unlocked:fresh });
  }
  return result;
}
function recordDaily(store, t) {
  ensureStore(store);
  if (!t.daily || !t.dailyDate || t.phase !== 'gameEnd') return null;
  if (store.countedGames['daily:'+t.id]) return null;
  const humans = (t.players||[]).filter(p=>p.claimed && !p.isBot && p.profileId);
  if (!humans.length) return null;
  const day = store.daily[t.dailyDate] || (store.daily[t.dailyDate] = {});
  const awards = [];
  for (const p of humans) {
    upsertProfile(store,{id:p.profileId,name:p.name,avatar:p.avatar,avatarImg:p.avatarImg,title:p.title,color:p.color,cardBack:p.cardBack});
    const prev = day[p.profileId];
    const entry = { profileId:p.profileId, score:p.score||0, games:((prev&&prev.games)||0)+1, at:Date.now() };
    if (!prev || entry.score > prev.score) day[p.profileId] = entry; else prev.games = entry.games;
    awards.push({ seat:p.seat, profileId:p.profileId, score:p.score||0, best:day[p.profileId].score });
  }
  store.countedGames['daily:'+t.id] = Date.now();
  return { date:t.dailyDate, awards };
}
function dailyLeaderboard(store, date) {
  ensureStore(store);
  const day = store.daily[date] || {};
  return { date, list:Object.values(day).map(e=>{ const p=store.players[e.profileId]||{};
    return { id:e.profileId, name:p.name||'Spieler', avatar:p.avatar, avatarImg:p.avatarImg||'', title:p.title||'', color:p.color||'', score:e.score, games:e.games||1 };
  }).sort((a,b)=>b.score-a.score || a.name.localeCompare(b.name)) };
}
function achievementsFor(store, profileId) {
  ensureStore(store); const p = store.players[profileId] || {};
  const unlocked = p.achievements || {};
  return { achievements: ACHIEVEMENTS.map(a=>({ ...a, unlocked:!!unlocked[a.id], unlockedAt:unlocked[a.id]||null })),
    unlockedTitles: ACHIEVEMENTS.filter(a=>a.title&&unlocked[a.id]).map(a=>a.title),
    titles: ACHIEVEMENTS.filter(a=>a.title).map(a=>({ title:a.title, desc:a.desc, unlocked:!!unlocked[a.id] })),
    unlockedCardBacks: ['standard', ...ACHIEVEMENTS.filter(a=>a.cardBack&&unlocked[a.id]).map(a=>a.cardBack)] };
}
function prunePresence(store, now = Date.now()) {
  ensureStore(store);
  for (const [id, at] of Object.entries(store.presence)) {
    const seen = Number(at);
    if (!Number.isFinite(seen) || seen > now + PRESENCE_TTL_MS || now - seen >= PRESENCE_TTL_MS)
      delete store.presence[id];
  }
  return store.presence;
}
function publicProfile(store, id, now = Date.now()) {
  const p = store.players[id]; if (!p) return null;
  const seen = Number((store.presence||{})[id] || 0);
  return { id:p.id, name:p.name||'Spieler', avatar:p.avatar, avatarImg:p.avatarImg||'', title:p.title||'', color:p.color||'',
    online: seen > 0 && seen <= now + PRESENCE_TTL_MS && now - seen < PRESENCE_TTL_MS,
    achievements:Object.keys(p.achievements||{}).length };
}
function heartbeat(store, profile, now = Date.now()) {
  ensureStore(store); prunePresence(store, now);
  const p = upsertProfile(store, profile); if (!p) return null;
  store.presence[p.id] = now;
  const invites = store.invites.filter(i=>i.to===p.id && now-i.at < 3600e3);
  return { ok:true, invites };
}
function friendsData(store, profileId, query, now = Date.now()) {
  ensureStore(store); prunePresence(store, now);
  const mine = new Set(store.friends[profileId] || []);
  const all = Object.keys(store.players).filter(id=>id!==profileId).map(id=>({ ...publicProfile(store,id,now), friend:mine.has(id) }));
  const q = String(query||'').trim().toLowerCase();
  return { friends: all.filter(p=>p.friend), candidates: (q ? all.filter(p=>p.name.toLowerCase().includes(q)) : all).slice(0,30) };
}
function setFriend(store, profileId, friendId, add) {
  ensureStore(store);
  if (!profileId || !friendId || profileId===friendId || !store.players[friendId]) return false;
  const set = new Set(store.friends[profileId] || []);
  if (add) set.add(friendId); else set.delete(friendId);
  store.friends[profileId] = [...set]; return true;
}
function addInvite(store, fromId, toId, tableId) {
  ensureStore(store);
  if (!store.players[toId] || !tableId) return null;
  const inv = { id:Date.now().toString(36)+Math.random().toString(36).slice(2,7), from:fromId, fromName:(store.players[fromId]||{}).name||'Spieler', to:toId, tableId:String(tableId), at:Date.now() };
  store.invites = store.invites.filter(i=>!(i.to===toId&&i.tableId===inv.tableId)&&Date.now()-i.at<3600e3);
  store.invites.push(inv); return inv;
}
// Hauptmenü-Lobby: alle angelegten Profile, Online-Zähler und globaler
// Chat. Schreiben dürfen nur Profil-Spieler; Gäste können mitlesen.
// Nachrichten bleiben begrenzt gespeichert (letzte 200), Anzeige letzte 80.
function publicChatMessage(store, message, profileId) {
  const current = publicProfile(store, message.profileId) || {};
  return {
    id: message.id,
    profileId: message.profileId,
    name: current.name || message.name || 'Spieler',
    avatar: current.avatar || message.avatar || null,
    // Selfie-Avatare stehen einmal in der Profil-Liste; im Chat nicht
    // bei jeder Nachricht wiederholen (Polling bleibt schlank).
    avatarImg: '',
    title: current.title || message.title || '',
    color: current.color || message.color || '',
    text: message.text,
    at: message.at,
    own: !!profileId && message.profileId === profileId,
  };
}
function lobbyData(store, profileId = '', now = Date.now()) {
  ensureStore(store); prunePresence(store, now);
  const mine = new Set(store.friends[profileId] || []);
  const profiles = Object.keys(store.players)
    .map(id => ({
      ...publicProfile(store, id, now),
      friend: mine.has(id),
      own: !!profileId && id === profileId,
    }))
    .sort((a, b) => Number(b.online) - Number(a.online)
      || Number(b.own) - Number(a.own)
      || a.name.localeCompare(b.name, 'de'));
  return {
    onlinePlayers: profiles.filter(p => p.online).length,
    profileCount: profiles.length,
    profiles,
    chat: store.chat.slice(-80).map(m => publicChatMessage(store, m, profileId)),
    chatMaxLength: CHAT_MAX_LENGTH,
    canChat: !!(profileId && store.players[profileId]),
  };
}
function addChatMessage(store, profile, text, now = Date.now()) {
  ensureStore(store); prunePresence(store, now);
  if (!profile || !profile.id) throw new Error('Nur mit Profil kannst du im Lobby-Chat schreiben.');
  const prof = upsertProfile(store, profile);
  if (!prof) throw new Error('Nur mit Profil kannst du im Lobby-Chat schreiben.');
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new Error('Bitte erst eine Nachricht schreiben.');
  if (clean.length > CHAT_MAX_LENGTH)
    throw new Error(`Nachricht zu lang – höchstens ${CHAT_MAX_LENGTH} Zeichen.`);
  const lastOwn = [...store.chat].reverse().find(m => m.profileId === prof.id);
  if (lastOwn && now - lastOwn.at < CHAT_MIN_INTERVAL_MS)
    throw new Error('Kurz warten – nicht so schnell hintereinander schreiben.');
  if (lastOwn && lastOwn.text === clean && now - lastOwn.at < 15000)
    throw new Error('Diese Nachricht hast du gerade schon geschickt.');
  const message = {
    id: ++store.chatSeq,
    profileId: prof.id,
    name: prof.name || 'Spieler',
    avatar: prof.avatar || null,
    title: prof.title || '',
    color: prof.color || '',
    text: clean,
    at: now,
  };
  store.chat.push(message);
  if (store.chat.length > CHAT_MAX_MESSAGES)
    store.chat = store.chat.slice(-CHAT_MAX_MESSAGES);
  store.presence[prof.id] = now;
  return publicChatMessage(store, message, prof.id);
}
// Wertet ein beendetes Spiel genau einmal. Rückgabe: Award-Info oder null.
function recordGame(store, t) {
  ensureStore(store);
  if (!store || !t || t.tutorial || t.phase !== 'gameEnd') return null;
  if (t.daily) {
    const dailyAward = recordDaily(store, t);
    const achievements = dailyAward ? evaluateAchievements(store, t) : [];
    return dailyAward ? { category:'daily', categoryLabel:'Tägliche Herausforderung', points:0, awards:[], dailyAward, achievements } : null;
  }
  if (store.countedGames[t.id]) return null;
  const humans = (t.players || []).filter(p => p.claimed && !p.isBot && p.profileId);
  if (!humans.length) return null;
  const category = categoryOf(t);
  const scores = t.players.map(p => p.score || 0).sort((a, b) => b - a);
  const top = scores[0], second = scores.length > 1 ? scores[1] : top;
  const points = winPoints(t, top, second);
  const awards = [];
  for (const p of humans) {
    const prof = upsertProfile(store, { id: p.profileId, name: p.name, avatar: p.avatar, avatarImg: p.avatarImg, title: p.title, color: p.color, cardBack: p.cardBack });
    if (!prof.categories[category]) prof.categories[category] = emptyStats();
    const st = prof.categories[category];
    st.games += 1;
    const won = (p.score || 0) === top;
    if (won) { st.wins += 1; st.points += points; st.streak = (st.streak || 0) + 1;
      st.bestStreak = Math.max(st.bestStreak || 0, st.streak); st.lossStreak = 0; }
    else { st.streak = 0; st.lossStreak = (st.lossStreak || 0) + 1;
      st.bestLossStreak = Math.max(st.bestLossStreak || 0, st.lossStreak); }
    awards.push({ seat: p.seat, profileId: p.profileId, won, points: won ? points : 0 });
  }
  store.countedGames[t.id] = Date.now();
  // Alte Spiel-IDs ausmisten, damit die Datei nicht endlos wächst.
  const ids = Object.keys(store.countedGames);
  if (ids.length > 2000) {
    ids.sort((a, b) => store.countedGames[a] - store.countedGames[b]);
    for (const id of ids.slice(0, ids.length - 2000)) delete store.countedGames[id];
  }
  const achievements = evaluateAchievements(store, t);
  return { category, categoryLabel: CATEGORIES[category], points, awards, achievements };
}
function leaderboard(store) { ensureStore(store);
  const out = {};
  for (const cat of Object.keys(CATEGORIES)) {
    out[cat] = Object.values(store.players || {})
      .filter(p => p.categories && p.categories[cat] && p.categories[cat].games > 0)
      .map(p => {
        const st = p.categories[cat];
        return { id: p.id, name: p.name || 'Spieler', avatar: p.avatar, avatarImg: p.avatarImg || '', title: p.title || '', color: p.color || '', cardBack:p.cardBack||'standard', achievements:Object.keys(p.achievements||{}).length,
          points: st.points, games: st.games, wins: st.wins, bestStreak: st.bestStreak || 0,
          winRate: st.games ? Math.round(100 * st.wins / st.games) : 0 };
      })
      .sort((a, b) => b.points - a.points || b.wins - a.wins || b.winRate - a.winRate || a.name.localeCompare(b.name));
  }
  return { categories: CATEGORIES, lists: out };
}
module.exports = { CATEGORIES, DIFFICULTY_BONUS, ACHIEVEMENTS, CHAT_MAX_MESSAGES, CHAT_MAX_LENGTH, CHAT_MIN_INTERVAL_MS, PRESENCE_TTL_MS, emptyStore, ensureStore, categoryOf, winPoints, upsertProfile, recordGame, leaderboard, recordDaily, dailyLeaderboard, achievementsFor, evaluateAchievements, prunePresence, heartbeat, friendsData, setFriend, addInvite, lobbyData, addChatMessage };
