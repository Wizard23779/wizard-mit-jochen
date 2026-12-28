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
  { id:'exact-10', icon:'🎯', name:'Präzisionsmagier', desc:'Sage 10 Stiche an und triff genau.', reward:'Titel „Präzisionsmagier“ + Kartenrücken Phönix', title:'Präzisionsmagier', cardBack:'phoenix' },
  { id:'bombe-last', icon:'💣', name:'Bombenleger', desc:'Sprenge mit der Bombe den letzten Stich einer Runde.', reward:'Titel „Bombenleger“', title:'Bombenleger' },
  { id:'bann-drache', icon:'⛔', name:'Bannbrecher', desc:'Zerstöre einen Drachen mit dem Bannkreis.', reward:'Titel „Bannbrecher“ + Kartenrücken Bannkreis', title:'Bannbrecher', cardBack:'bannkreis' },
  { id:'fee-drache', icon:'🧚', name:'Drachentöter', desc:'Schlage den Drachen mit der Fee.', reward:'Titel „Drachentöter“ + Kartenrücken Drache', title:'Drachentöter', cardBack:'drache' },
  { id:'umkehr-win', icon:'👑', name:'Gauklerkönig', desc:'Gewinne einen Stich als Gaukler durch Umkehr.', reward:'Kartenrücken Fee', cardBack:'fee' },
  { id:'nebel-pot', icon:'🌫️', name:'Nebelräuber', desc:'Gewinne einen Nebel-Pott.', reward:'Kartenrücken Werwolf', cardBack:'werwolf' },
  { id:'exact-zero', icon:'🕳️', name:'Nullnummer', desc:'Sage 0 Stiche an und triff genau.', reward:'Kartenrücken Leviathan', cardBack:'leviathan' },
  { id:'exact-5', icon:'✨', name:'Sichere Hand', desc:'Triff in einem Spiel 5 Ansagen genau.', reward:'Kartenrücken Baumriese', cardBack:'baumriese' },
  { id:'wins-10', icon:'⚔️', name:'Schattenlegende', desc:'Gewinne 10 Spiele.', reward:'Kartenrücken Riesenadler', cardBack:'riesenadler' },
  { id:'daily-win', icon:'📅', name:'Tagesheld', desc:'Gewinne die tägliche Herausforderung.', reward:'Titel „Tagesheld“', title:'Tagesheld' },
  { id:'series-win', icon:'🏟️', name:'Turniermeister', desc:'Gewinne eine Turnierserie.', reward:'Titel „Turniermeister“', title:'Turniermeister' },
];
function emptyStore() { return { players: {}, countedGames: {}, daily: {}, friends: {}, invites: [], presence: {} }; }
function ensureStore(store) {
  store.players = store.players || {}; store.countedGames = store.countedGames || {};
  store.daily = store.daily || {}; store.friends = store.friends || {};
  store.invites = store.invites || []; store.presence = store.presence || {};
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
    unlockedCardBacks: ['standard', ...ACHIEVEMENTS.filter(a=>a.cardBack&&unlocked[a.id]).map(a=>a.cardBack)] };
}
function publicProfile(store, id) {
  const p = store.players[id]; if (!p) return null;
  return { id:p.id, name:p.name||'Spieler', avatar:p.avatar, avatarImg:p.avatarImg||'', title:p.title||'', color:p.color||'',
    online: Date.now() - ((store.presence||{})[id]||0) < 60000, achievements:Object.keys(p.achievements||{}).length };
}
function heartbeat(store, profile) {
  ensureStore(store); const p = upsertProfile(store, profile); if (!p) return null;
  store.presence[p.id] = Date.now();
  const invites = store.invites.filter(i=>i.to===p.id && Date.now()-i.at < 3600e3);
  return { ok:true, invites };
}
function friendsData(store, profileId, query) {
  ensureStore(store);
  const mine = new Set(store.friends[profileId] || []);
  const all = Object.keys(store.players).filter(id=>id!==profileId).map(id=>({ ...publicProfile(store,id), friend:mine.has(id) }));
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
      st.bestStreak = Math.max(st.bestStreak || 0, st.streak); }
    else st.streak = 0;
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
module.exports = { CATEGORIES, DIFFICULTY_BONUS, ACHIEVEMENTS, emptyStore, ensureStore, categoryOf, winPoints, upsertProfile, recordGame, leaderboard, recordDaily, dailyLeaderboard, achievementsFor, evaluateAchievements, heartbeat, friendsData, setFriend, addInvite };
