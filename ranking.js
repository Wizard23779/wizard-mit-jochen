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

function emptyStore() { return { players: {}, countedGames: {} }; }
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
  return p;
}
// Wertet ein beendetes Spiel genau einmal. Rückgabe: Award-Info oder null.
function recordGame(store, t) {
  if (!store || !t || t.tutorial || t.phase !== 'gameEnd') return null;
  if (store.countedGames[t.id]) return null;
  const humans = (t.players || []).filter(p => p.claimed && !p.isBot && p.profileId);
  if (!humans.length) return null;
  const category = categoryOf(t);
  const scores = t.players.map(p => p.score || 0).sort((a, b) => b - a);
  const top = scores[0], second = scores.length > 1 ? scores[1] : top;
  const points = winPoints(t, top, second);
  const awards = [];
  for (const p of humans) {
    const prof = upsertProfile(store, { id: p.profileId, name: p.name, avatar: p.avatar, avatarImg: p.avatarImg, title: p.title, color: p.color });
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
  return { category, categoryLabel: CATEGORIES[category], points, awards };
}
function leaderboard(store) {
  const out = {};
  for (const cat of Object.keys(CATEGORIES)) {
    out[cat] = Object.values(store.players || {})
      .filter(p => p.categories && p.categories[cat] && p.categories[cat].games > 0)
      .map(p => {
        const st = p.categories[cat];
        return { id: p.id, name: p.name || 'Spieler', avatar: p.avatar, avatarImg: p.avatarImg || '', title: p.title || '', color: p.color || '',
          points: st.points, games: st.games, wins: st.wins, bestStreak: st.bestStreak || 0,
          winRate: st.games ? Math.round(100 * st.wins / st.games) : 0 };
      })
      .sort((a, b) => b.points - a.points || b.wins - a.wins || b.winRate - a.winRate || a.name.localeCompare(b.name));
  }
  return { categories: CATEGORIES, lists: out };
}
module.exports = { CATEGORIES, DIFFICULTY_BONUS, emptyStore, categoryOf, winPoints, upsertProfile, recordGame, leaderboard };
