'use strict';
// Shadowtrick-Spiel-Engine (Hausregeln). Reine Logik, keine Timer/HTTP.
const SUITS = ['rot', 'blau', 'gruen', 'gelb'];
const SUIT_LABEL = { rot: 'Rot', blau: 'Blau', gruen: 'Grün', gelb: 'Gelb' };
const NAMES = {
  rot: ['Laternengeist','Feuerfuchs','Salamander','Feuerkäfer','Höllenhund','Magma-Golem','Feuerschlange','Gluthirsch','Flammengreif','Lavaschildkröte','Feuerlöwe','Glutdrache','Phönix'],
  blau: ['Muschel','Flussotter','Schattenaal','Panzerkrebs','Riffhai','Tiefengolem','Seeschlange','Kelpie','Nebelgreif','Tiefenangler','Riesenkrake','Wasserdrache','Leviathan'],
  gruen: ['Pilz','Waldkauz','Wurzelschlange','Waldspinne','Keiler','Baumgolem','Moorwyrm','Riesenelch','Nachtgreif','Sumpfkröte','Moosbär','Walddrache','Baumriese'],
  gelb: ['Sonnenstein','Wüstenfuchs','Sandschlange','Skorpion','Schakal','Sandgolem','Sandwyrm','Wüstenlinx','Sonnengreif','Dornenwaran','Sphinx','Golddrache','Riesenadler'],
};
const SPECIALS = ['drache','fee','bombe','werwolf','jongleur','wolke','gestaltenwandler','bannkreis','umkehr','farbwechsel','nebel','dieb'];
const SPECIAL_LABEL = { drache:'Drache', fee:'Fee', bombe:'Bombe', werwolf:'Werwolf', jongleur:'Jongleur', wolke:'Wolke', gestaltenwandler:'Gestaltenwandler', bannkreis:'Bannkreis', umkehr:'Umkehr', farbwechsel:'Farbwechsel', nebel:'Nebel', dieb:'Dieb' };
const BOT_NAMES = ['Jochen','Kalle','Uwe','Horst','Manni'];
const JUBILAEUM = ['drache','fee','bombe','werwolf','jongleur','wolke','gestaltenwandler'];
const MODES = {
  basis: { label:'Basis', specials: [] },
  jubilaeum: { label:'Jubiläum', specials: JUBILAEUM },
  dennis: { label:'Großes Deck', specials: SPECIALS },
  custom: { label:'Eigene Auswahl', specials: null },
};
function normalizeMode(opts = {}) {
  const mode = MODES[opts.mode] ? opts.mode : 'dennis';
  let specials;
  if (mode === 'custom') {
    const wanted = Array.isArray(opts.specials) ? opts.specials : SPECIALS;
    specials = SPECIALS.filter(s => wanted.includes(s));
  } else specials = [...MODES[mode].specials];
  return { mode, modeLabel: MODES[mode].label, specials, deckSize: 60 + specials.length };
}

function buildDeck(specials = SPECIALS) {
  const deck = [];
  for (const suit of SUITS) {
    for (let v = 1; v <= 13; v++) deck.push({ id: `${suit}-${String(v).padStart(2,'0')}`, kind:'suit', suit, value:v, name:NAMES[suit][v-1] });
    deck.push({ id:`${suit}-narr`, kind:'narr', suit, value:0, name:'Gaukler' });
    deck.push({ id:`${suit}-zauberer`, kind:'zauberer', suit, value:99, name:'Magier' });
  }
  for (const s of specials) deck.push({ id:`sonder-${s}`, kind:'special', special:s, suit:null,
    value: s==='jongleur'?7.5 : s==='wolke'?9.5 : s==='bannkreis'?3 : s==='dieb'?7 : 0, name:SPECIAL_LABEL[s] });
  return deck;
}
const CARDS = Object.fromEntries(buildDeck().map(c => [c.id, c]));
function cardLabel(c) {
  if (!c) return '';
  if (c.kind === 'suit') return `${SUIT_LABEL[c.suit]} ${c.value} (${c.name})`;
  if (c.kind === 'narr' || c.kind === 'zauberer') return `${c.name} ${SUIT_LABEL[c.suit]}`;
  return c.name;
}
function shuffle(a, rng) { for (let i=a.length-1;i>0;i--){ const j=Math.floor(rng()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; } return a; }

let tableSeq = 0;
function createTable(opts = {}) {
  const playerCount = Math.min(6, Math.max(3, opts.playerCount || 4));
  const { mode, modeLabel, specials, deckSize } = normalizeMode(opts);
  const fullRounds = Math.floor(deckSize / playerCount);
  const totalRounds = opts.rounds && opts.rounds < fullRounds ? opts.rounds : fullRounds;
  const t = {
    id: opts.id || ('t' + (++tableSeq) + Math.random().toString(36).slice(2,8)),
    playerCount, totalRounds, mode, modeLabel, specials, deckSize, phase:'lobby', round:0, dealer:-1, leader:0, current:0,
    trump:null, trumpCard:null, trumpViaFarbwechsel:false, deck:[], trick:[], pot:0,
    lastTrick:null, events:[], eventSeq:0, history:[], pending:null, version:0, paused:false, pausedBy:null, potWolke:false,
    players: Array.from({length:playerCount}, (_,i)=>({
      seat:i, name: i===0 ? (opts.hostName||'Spieler 1') : `Spieler ${i+1}`,
      isBot:false, claimed:i===0, token: i===0 ? opts.hostToken : null,
      tokens: i===0 && opts.hostToken ? [opts.hostToken] : [],
      hand:[], bid:null, tricks:0, score:0, newCardId:null })),
  };
  return t;
}
const ACTION_DELAY = 1800; // Karte erst auf dem Tisch sehen, dann Effekt-Ansage
function emit(t, text, cardId, big, duration, delay, showCard, seat, group) {
  // seat gesetzt = private Ansage nur für diesen Spieler (z. B. Jongleur:
  // jeder erfährt nur seine eigene neue Karte, keine fremden Hände).
  t.events.push({ id:++t.eventSeq, text, cardId:cardId||null, big:!!big, duration: duration||5400,
    delay: delay||0, showCard: !!showCard, seat: seat ?? null, group: group || null });
  if (t.events.length > 30) t.events.splice(0, t.events.length-30);
}
function joinTable(t, name, token) {
  if (t.phase !== 'lobby') throw new Error('Das Spiel läuft schon.');
  const clean = (name||'').trim().slice(0,20);
  const existing = clean && t.players.find(p => p.claimed && !p.isBot && p.name.toLowerCase() === clean.toLowerCase());
  // Gleicher Name tritt erneut bei (z. B. zweites Gerät / Link nochmal
  // geöffnet): alten Token NICHT ersetzen, sonst fliegt das erste Gerät
  // kommentarlos raus. Beide Tokens gelten für denselben Platz.
  if (existing) {
    existing.tokens = [...(existing.tokens || [existing.token].filter(Boolean)), token].slice(-5);
    existing.token = token; t.version++; return existing;
  }
  const p = t.players.find(p => !p.claimed);
  if (!p) throw new Error('Das Spiel ist voll.');
  p.claimed = true; p.name = (name||'').trim().slice(0,20) || `Spieler ${p.seat+1}`; p.token = token; p.tokens = [token];
  t.version++;
  return p;
}
function startGame(t, rng = Math.random) {
  if (t.phase !== 'lobby') throw new Error('Spiel läuft schon.');
  let bi = 0;
  for (const p of t.players) if (!p.claimed) { p.isBot = true; p.claimed = true; p.name = BOT_NAMES[bi++] || `Bot ${p.seat}`; }
  t.round = 0; t.dealer = -1;
  nextRound(t, rng);
}
function nextRound(t, rng = Math.random) {
  t.round++; t.dealer = (t.dealer + 1) % t.playerCount;
  t.leader = (t.dealer + 1) % t.playerCount; t.current = t.leader;
  t.trick = []; t.pot = 0; t.werwolfDone = false; t.lastTrick = null; t.pending = null; t.trumpViaFarbwechsel = false;
  const deck = shuffle(buildDeck(t.specials).map(c=>c.id), rng);
  for (const p of t.players) { p.hand = []; p.bid = null; p.tricks = 0; p.newCardId = null; }
  for (let i=0;i<t.round;i++) for (const p of t.players) p.hand.push(deck.pop());
  t.deck = deck;
  t.trumpCard = t.round === 1 ? null : (deck.pop() || null);
  t.trump = null;
  // Hausregel Trumpf (Dennis): Geber-Wahl NUR bei aufgedeckter Wolke/
  // Jongleur. Werwolf auf der Hand tauscht und wählt selbst (auch kein
  // Trumpf). Alle anderen Karten ohne eigene Farbe = kein Trumpf.
  const holder = t.players.find(p => p.hand.includes('sonder-werwolf'));
  if (holder) {
    t.werwolfDone = true;
    const taken = t.trumpCard || t.deck.pop();
    if (!taken) { // letztes Blatt komplett verteilt: Werwolf bleibt, Besitzer wählt Trumpf
      emit(t, `Werwolf! ${holder.name} hat den Werwolf und bestimmt den Trumpf.`, 'sonder-werwolf', true, 6000, 0, true);
      t.phase='trumpChoice'; t.pending={type:'trumpChoice', seat:holder.seat, reason:'werwolf'}; t.current=holder.seat; t.version++; return;
    }
    holder.hand = holder.hand.filter(id => id !== 'sonder-werwolf');
    holder.hand.push(taken);
    t.trumpCard = 'sonder-werwolf'; t.trump = null;
    if (t.round === 1) emit(t, `Werwolf! ${holder.name} hat den Werwolf, tauscht mit dem Stapel und bestimmt den Trumpf.`, 'sonder-werwolf', true, 6000, 0, true);
    else emit(t, `Werwolf! ${holder.name} nimmt ${cardLabel(CARDS[taken])} vom Stapel und bestimmt den Trumpf.`, taken, true, 6000, 0, true);
    t.phase='trumpChoice'; t.pending={type:'trumpChoice', seat:holder.seat, reason:'werwolf'}; t.current=holder.seat; t.version++; return;
  }
  if (t.trumpCard) {
    const tc = CARDS[t.trumpCard];
    if (tc.kind === 'suit') t.trump = tc.suit;
    else if (tc.special === 'wolke' || tc.special === 'jongleur') {
      t.phase = 'trumpChoice'; t.pending = { type:'trumpChoice', seat:t.dealer, reason:'trumpCard' }; t.current = t.dealer; t.version++; return;
    } else {
      // Magier, Gaukler, Drache, Fee, Bombe, Gestaltenwandler, Bannkreis,
      // Umkehr, Farbwechsel, Nebel, Dieb, Werwolf: keine Wahl, kein Trumpf.
      t.trump = null;
      const article = ['fee','bombe','wolke','umkehr'].includes(tc.special) ? 'eine' : 'ein';
      const cardName = tc.kind === 'zauberer' ? 'Magier' : tc.name;
      emit(t, `Trumpfkarte ist ${article} ${cardName} – kein Trumpf in dieser Runde.`, t.trumpCard, false, 4500, 0, true);
    }
  }
  beginBidding(t, rng);
}
function beginBidding(t, rng = Math.random) {
  t.phase = 'bidding'; t.current = t.leader; t.pending = null; t.version++;
}
function chooseTrump(t, seat, suit, rng = Math.random) {
  if (t.phase !== 'trumpChoice' || t.pending.seat !== seat) throw new Error('Du bist nicht mit Trumpfwahl dran.');
  if (suit === 'none' || suit === null) {
    if (t.pending.reason !== 'werwolf') throw new Error('Kein Trumpf geht nur beim Werwolf.');
    t.trump = null;
    emit(t, `${t.players[seat].name} wählt keinen Trumpf.`, t.trumpCard);
    beginBidding(t, rng); return;
  }
  if (!SUITS.includes(suit)) throw new Error('Ungültige Farbe.');
  t.trump = suit;
  emit(t, `${t.players[seat].name} bestimmt Trumpf: ${SUIT_LABEL[suit]}.`, t.trumpCard);
  beginBidding(t, rng);
}
function forbiddenBid(t) {
  const bids = t.players.filter(p=>p.bid!==null);
  if (bids.length !== t.playerCount - 1) return null;
  const sum = bids.reduce((s,p)=>s+p.bid,0);
  const f = t.round - sum;
  return (f >= 0 && f <= t.round) ? f : null;
}
function bid(t, seat, n) {
  if (t.phase !== 'bidding' || t.current !== seat) throw new Error('Du bist nicht mit Ansagen dran.');
  if (!Number.isInteger(n) || n < 0 || n > t.round) throw new Error('Ungültige Ansage.');
  if (n === forbiddenBid(t)) throw new Error('Diese Ansage geht genau auf – verboten (+1/−1-Regel).');
  t.players[seat].bid = n;
  t.current = (seat + 1) % t.playerCount;
  if (t.players.every(p=>p.bid!==null)) { t.phase='playing'; t.current=t.leader; }
  t.version++;
}
// --- Stichlogik ---
function effectiveSuit(t, play) {
  const c = CARDS[play.cardId];
  if (play.choice && SUITS.includes(play.choice)) return play.choice; // Jongleur/Wolke
  if (c.special === 'bannkreis' || c.special === 'dieb') return t.trump;
  return c.suit;
}
function ledSuit(t) {
  for (const play of t.trick) {
    const c = CARDS[play.cardId];
    if (c.kind === 'suit') return c.suit;
    if (c.special === 'jongleur' || c.special === 'wolke') return play.choice;
    if (c.special === 'bannkreis' || c.special === 'dieb') return t.trump;
  }
  return null;
}
function legalCards(t, seat) {
  const p = t.players[seat];
  if (t.phase !== 'playing' || t.current !== seat) return [];
  const led = ledSuit(t);
  if (!led) return [...p.hand];
  const follow = p.hand.filter(id => { const c=CARDS[id]; return c.kind==='suit' && c.suit===led; });
  if (!follow.length) return [...p.hand];
  const always = p.hand.filter(id => CARDS[id].kind !== 'suit');
  return [...new Set([...follow, ...always])];
}
function playStrength(t, play, idx) {
  const c = CARDS[play.cardId];
  const bann = t.trick.some(p => CARDS[p.cardId].special === 'bannkreis');
  const destroyed = bann && c.special !== 'bannkreis' && c.special !== 'farbwechsel' &&
    (c.kind === 'special' || c.kind === 'zauberer' || (c.special==='gestaltenwandler'));
  if (destroyed) return -50 - idx;
  if (c.special === 'drache') return 1000;
  if (c.kind === 'zauberer' || (c.special==='gestaltenwandler' && play.choice==='zauberer')) return 900 - idx;
  const suit = effectiveSuit(t, play);
  const val = c.value;
  if ((c.kind==='suit' || c.special==='jongleur' || c.special==='wolke' || c.special==='bannkreis' || c.special==='dieb')) {
    if (suit && suit === t.trump) return 500 + val;
    if (suit && suit === ledSuit(t)) return 300 + val;
    if (suit) return 100 + val;
    return 200 + val; // Bannkreis/Dieb ohne Trumpf
  }
  if (c.special === 'umkehr') return 20;
  if (c.kind === 'narr' || (c.special==='gestaltenwandler' && play.choice==='narr')) return 10 - idx*0.01;
  if (c.special === 'fee') return 5;
  return 1; // Farbwechsel, Werwolf, Bombe, Nebel (falls nicht ausgelöst)
}
// Höchste Karte nach normaler Wertung (ohne Bombe/Nebel-Auslöser).
// Für den Bombe-Fall: Wer ohne die Bombe gewonnen hätte, spielt als Nächster aus.
function winningPlay(t, plays) {
  const bann = plays.some(p => CARDS[p.cardId].special === 'bannkreis');
  const has = s => plays.some(p => CARDS[p.cardId].special === s);
  if (!bann && has('umkehr')) {
    const narr = plays.find(p => { const c=CARDS[p.cardId]; return c.kind==='narr' || (c.special==='gestaltenwandler' && p.choice==='narr'); });
    if (narr) return { play:narr, reason:'umkehr' };
  }
  if (!bann && has('drache') && has('fee')) {
    return { play: plays.find(p => CARDS[p.cardId].special === 'fee'), reason:'fee' };
  }
  let best = null, bestVal = -Infinity;
  plays.forEach((play) => {
    const idx = t.trick.indexOf(play); // Original-Reihenfolge (erster Magier zählt)
    const v = playStrength(t, play, idx);
    if (v > bestVal) { bestVal = v; best = play; }
  });
  return { play: best, reason:'normal' };
}
function trickResult(t) {
  const bann = t.trick.some(p => CARDS[p.cardId].special === 'bannkreis');
  const has = s => t.trick.some(p => CARDS[p.cardId].special === s);
  if (!bann && has('bombe')) {
    // Niemand bekommt den Stich, aber der ohne Bombe/Nebel höchste Spieler
    // (inkl. Umkehr/Fee-gegen-Drache/Magier/Trumpf) spielt als Nächster aus.
    const wb = winningPlay(t, t.trick.filter(p => !['bombe','nebel'].includes(CARDS[p.cardId].special)));
    return { winner:null, reason:'bombe', leader: wb.play.seat, cardId: wb.play.cardId };
  }
  if (!bann && has('nebel')) {
    // Stich bleibt als Pott liegen; wie bei der Bombe spielt der Spieler
    // aus, der ohne den Nebel gewonnen hätte – nicht der Nebel-Spieler.
    const wn = winningPlay(t, t.trick.filter(p => CARDS[p.cardId].special !== 'nebel'));
    return { winner:null, reason:'nebel', leader: wn.play.seat, cardId: wn.play.cardId };
  }
  const w = winningPlay(t, t.trick);
  return { winner: w.play.seat, reason: w.reason, cardId: w.play.cardId };
}
function playCard(t, seat, cardId, choice, rng = Math.random) {
  if (t.phase !== 'playing' || t.current !== seat) throw new Error('Du bist nicht dran.');
  const p = t.players[seat];
  if (!p.hand.includes(cardId)) throw new Error('Karte nicht auf der Hand.');
  if (!legalCards(t, seat).includes(cardId)) throw new Error('Du musst Farbe bekennen.');
  const c = CARDS[cardId];
  if ((c.special==='jongleur' || c.special==='wolke' || c.special==='farbwechsel') && !SUITS.includes(choice))
    throw new Error('Bitte eine Farbe wählen.');
  if (c.special==='gestaltenwandler' && !['zauberer','narr'].includes(choice))
    throw new Error('Bitte Magier oder Gaukler wählen.');
  p.hand = p.hand.filter(id => id !== cardId);
  p.newCardId = null;
  t.trick.push({ seat, cardId, choice: choice || null });
  // Sofort-Effekte / Ansagen
  if (c.special === 'farbwechsel') {
    t.trump = choice; t.trumpViaFarbwechsel = true;
    emit(t, `Farbwechsel! ${p.name} macht ${SUIT_LABEL[choice]} zum Trumpf.`, cardId, false, 5400, ACTION_DELAY);
  } else if (c.special === 'bannkreis') {
    const dead = t.trick.filter(x=>x.cardId!==cardId && (CARDS[x.cardId].kind==='special'||CARDS[x.cardId].kind==='zauberer') && CARDS[x.cardId].special!=='farbwechsel')
      .map(x=>CARDS[x.cardId].name);
    emit(t, dead.length ? `Bannkreis! ${p.name} zerstört: ${dead.join(', ')}.` : `Bannkreis! ${p.name} spielt die 3 in Trumpf.`, cardId, false, 5400, ACTION_DELAY);
  }
  else if (c.special === 'bombe') emit(t, `Bombe! ${p.name} sprengt den Stich – niemand bekommt ihn.`, cardId, false, 5400, ACTION_DELAY);
  else if (c.special === 'nebel') emit(t, `Nebel! Der Stich bleibt liegen – wer den nächsten gewinnt, bekommt beide.`, cardId, false, 5400, ACTION_DELAY);
  else if (c.special === 'umkehr') emit(t, `Umkehr! Der erste Gaukler gewinnt jetzt alles.`, cardId, false, 5400, ACTION_DELAY);
  else if (c.special === 'gestaltenwandler') emit(t, `Gestaltenwandler! ${p.name} spielt ihn als ${choice==='zauberer'?'Magier':'Gaukler'}.`, cardId, false, 5400, ACTION_DELAY);
  else if (c.special === 'jongleur') emit(t, `Jongleur! ${p.name} spielt 7½ in ${SUIT_LABEL[choice]}.`, cardId, false, 5400, ACTION_DELAY);
  else if (c.special === 'wolke') emit(t, `Wolke! ${p.name} spielt 9½ in ${SUIT_LABEL[choice]}.`, cardId, false, 5400, ACTION_DELAY);
  else if (c.special === 'dieb') {
    const canSwap = p.hand.length > 0 && t.players.some(x => x.seat !== seat && x.hand.length > 0);
    if (!canSwap) emit(t, `Dieb! ${p.name} spielt die 7 in Trumpf – zum Tauschen ist nix mehr da.`, cardId, false, 5400, ACTION_DELAY);
    else {
      emit(t, `Dieb! ${p.name} spielt die 7 in Trumpf und tauscht eine Karte.`, cardId, false, 5400, ACTION_DELAY);
      t.phase = 'diebChoice'; t.pending = { type:'dieb', seat }; t.version++; return;
    }
  }
  advanceAfterPlay(t, rng);
}
function advanceAfterPlay(t, rng = Math.random) {
  if (t.trick.length >= t.playerCount) {
    // Stich ist voll, aber noch NICHT ausgewertet: erst liegt er eine Pause
    // lang komplett auf dem Tisch (Phase trickPause), dann ruft der Server
    // finishTrick() auf – erst dann Gewinner-Ansage und Einsammeln.
    t.phase = 'trickPause'; t.pending = { type:'trickPause' };
    t.lastTrick = { plays:[...t.trick], winner:null, reason:null, cardId:null, pot:t.pot };
  }
  else t.current = (t.trick[t.trick.length-1].seat + 1) % t.playerCount;
  t.version++;
}
function diebSwap(t, seat, targetSeat, giveCardId, rng = Math.random) {
  if (t.phase !== 'diebChoice' || t.pending.seat !== seat) throw new Error('Kein Dieb-Tausch offen.');
  const p = t.players[seat], target = t.players[targetSeat];
  if (!target || targetSeat === seat || !target.hand.length) throw new Error('Ungültiges Tauschziel.');
  if (!p.hand.includes(giveCardId)) throw new Error('Karte nicht auf der Hand.');
  const idx = Math.floor(rng() * target.hand.length);
  const got = target.hand.splice(idx, 1)[0];
  p.hand = p.hand.filter(id => id !== giveCardId);
  target.hand.push(giveCardId);
  p.hand.push(got); p.newCardId = got;
  emit(t, `Dieb! ${p.name} tauscht mit ${target.name} und bekommt ${cardLabel(CARDS[got])}.`, got);
  t.phase = 'playing'; t.pending = null;
  advanceAfterPlay(t, rng);
}
function finishTrick(t) {
  if (t.phase !== 'trickPause') throw new Error('Stich ist noch nicht fertig gespielt.');
  const res = trickResult(t);
  t.phase = 'trickEnd'; t.pending = { type:'trickEnd', result:res };
  t.lastTrick = { plays:[...t.trick], winner:res.winner, reason:res.reason, cardId:res.cardId||null, leader:res.leader ?? res.winner, pot:t.pot };
  if (res.winner !== null) {
    const w = t.players[res.winner];
    const extra = t.pot ? ` und bekommt den Nebel-Pott dazu (${t.pot+1} Stiche)` : '';
    emit(t, `${w.name} gewinnt den Stich mit ${cardLabel(CARDS[res.cardId])}${extra}.`, res.cardId, true, 6000);
  } else if (res.reason === 'bombe') emit(t, `Bombe! Niemand bekommt den Stich. ${t.players[res.leader].name} spielt als Nächster aus.`, 'sonder-bombe', true, 6000);
  else if (res.reason === 'nebel') emit(t, `Nebel! Der Stich bleibt liegen. ${t.players[res.leader].name} spielt als Nächster aus.`, 'sonder-nebel', true, 6000);
  t.version++;
}
function collectTrick(t, rng = Math.random) {
  if (t.phase !== 'trickEnd') throw new Error('Kein Stich zum Einsammeln.');
  const res = t.pending.result;
  const jongleur = t.trick.find(p=>CARDS[p.cardId].special==='jongleur');
  const wolke = t.trick.find(p=>CARDS[p.cardId].special==='wolke');
  const bann = t.trick.some(p=>CARDS[p.cardId].special==='bannkreis');
  // Wolke: Nicht der Wolke-Spieler, sondern wer den Stich MIT der Wolke
  // gewinnt, muss seine Vorhersage ändern (Anleitung). Liegt der Stich im
  // Nebel, entscheidet sich das erst beim Pott-Gewinner; Bombe = keiner.
  let wolkeDue = false;
  if (res.winner !== null) {
    t.players[res.winner].tricks += 1 + t.pot; t.pot = 0; t.leader = res.winner;
    wolkeDue = (wolke && !bann) || t.potWolke; t.potWolke = false;
  }
  else if (res.reason === 'nebel') { t.pot += 1; if (wolke && !bann) t.potWolke = true; t.leader = res.leader ?? t.leader; } // höchster Spieler ohne Nebel spielt aus
  else { t.leader = res.leader ?? t.leader; t.pot = 0; t.potWolke = false; } // Bombe: höchster Spieler ohne Bombe spielt aus, Pott verfällt
  t.trick = []; t.pending = null;
  const cardsLeft = t.players.some(p=>p.hand.length>0);
  if (wolkeDue) {
    t.phase='wolkeChoice'; t.pending={type:'wolke', seat:res.winner};
    t.afterWolke = { jongleur: !!jongleur && !bann, cardsLeft };
    emit(t, `${t.players[res.winner].name} gewinnt den Stich mit der Wolke und muss seine Vorhersage um 1 ändern.`, 'sonder-wolke', false, 5400, ACTION_DELAY);
    t.version++; return;
  }
  afterTrickEffects(t, !!jongleur && !bann, cardsLeft, rng);
}
function wolkeAdjust(t, seat, delta, rng = Math.random) {
  if (t.phase !== 'wolkeChoice' || t.pending.seat !== seat) throw new Error('Keine Wolke offen.');
  if (![1,-1].includes(delta)) throw new Error('Nur +1 oder −1.');
  const p = t.players[seat];
  if (p.bid + delta < 0 || p.bid + delta > t.round) throw new Error('Vorhersage kann nicht weiter in diese Richtung.');
  p.bid += delta;
  emit(t, `${p.name} ändert seine Vorhersage um ${delta>0?'+1':'−1'} auf ${p.bid}.`, 'sonder-wolke');
  const { jongleur, cardsLeft } = t.afterWolke || {};
  t.pending = null;
  afterTrickEffects(t, jongleur, cardsLeft, rng);
}
function afterTrickEffects(t, jongleur, cardsLeft, rng = Math.random) {
  if (jongleur && cardsLeft) {
    t.phase = 'jongleurPass'; t.pending = { type:'jongleur', choices:{} };
    emit(t, 'Jongleur! Jeder gibt jetzt eine Karte nach links weiter.', 'sonder-jongleur', false, 5400, ACTION_DELAY);
    t.version++; return;
  }
  nextTrickOrRoundEnd(t, rng);
}
function jongleurPass(t, seat, cardId) {
  if (t.phase !== 'jongleurPass') throw new Error('Kein Jongleur-Weitergeben offen.');
  const p = t.players[seat];
  if (!p.hand.includes(cardId)) throw new Error('Karte nicht auf der Hand.');
  t.pending.choices[seat] = cardId;
  if (Object.keys(t.pending.choices).length >= t.playerCount) {
    const given = t.players.map(p=>t.pending.choices[p.seat]);
    const group = 'jongleur-' + (t.eventSeq + 1);
    t.players.forEach((p,i)=>{
      p.hand = p.hand.filter(id=>id!==given[i]);
      const giver = t.players[(i - 1 + t.playerCount) % t.playerCount];
      const got = given[giver.seat];
      p.hand.push(got); p.newCardId = got;
      // Private Info: jeder erfährt nur seine eigene neue Karte.
      emit(t, `Jongleur! Du bekommst ${cardLabel(CARDS[got])} von ${giver.name}.`, got, false, 5400, 0, false, p.seat, group);
    });
    t.pending = null;
    nextTrickOrRoundEnd(t);
  }
  t.version++;
}
function nextTrickOrRoundEnd(t, rng = Math.random) {
  if (t.players.some(p=>p.hand.length>0)) { t.phase='playing'; t.current=t.leader; t.version++; return; }
  t.pot = 0; t.potWolke = false; // Nebel-Pott am Rundenende verfällt
  // Runde werten
  const rows = t.players.map(p=>{
    const diff = Math.abs(p.bid - p.tricks);
    const pts = diff === 0 ? 20 + 10*p.tricks : -10*diff;
    p.score += pts;
    return { seat:p.seat, name:p.name, bid:p.bid, tricks:p.tricks, points:pts, score:p.score };
  });
  t.history.push({ round:t.round, rows });
  t.phase = t.round >= t.totalRounds ? 'gameEnd' : 'roundEnd';
  t.pending = null; t.version++;
}
// --- Bots ---
function botBid(t, seat, rng) {
  const p = t.players[seat];
  let est = 0;
  for (const id of p.hand) {
    const c = CARDS[id];
    if (c.kind==='zauberer' || c.special==='drache') est += 0.95;
    else if (c.kind==='suit' && c.suit===t.trump) est += c.value>=11?0.85:c.value>=8?0.5:0.2;
    else if (c.kind==='suit') est += c.value===13?0.7:c.value===12?0.45:c.value>=10?0.25:0.05;
    else if (c.special==='bannkreis'||c.special==='dieb') est += 0.55;
    else if (c.special==='jongleur'||c.special==='wolke') est += 0.4;
  }
  let n = Math.max(0, Math.min(t.round, Math.round(est + (rng()-0.5)*0.6)));
  if (n === forbiddenBid(t)) n = n < t.round ? n+1 : n-1;
  return n;
}
function botPlay(t, seat, rng) {
  const legal = legalCards(t, seat);
  const p = t.players[seat];
  const need = p.bid - p.tricks;
  const scored = legal.map(id=>{
    const c = CARDS[id];
    let s = rng()*2;
    if (c.kind==='zauberer'||c.special==='drache') s += need>0?10:-10;
    else if (c.kind==='narr'||c.special==='fee') s += need>0?-5:8;
    else if (c.kind==='suit') s += need>0 ? c.value*0.5 + (c.suit===t.trump?4:0) : -c.value*0.5;
    else s += need>0?3:0;
    return { id, s };
  }).sort((a,b)=>b.s-a.s);
  const id = scored[0].id, c = CARDS[id];
  let choice = null;
  if (c.special==='jongleur'||c.special==='wolke'||c.special==='farbwechsel') {
    const counts = {}; for (const h of p.hand) { const hc=CARDS[h]; if (hc.kind==='suit') counts[hc.suit]=(counts[hc.suit]||0)+1; }
    choice = [...SUITS].sort((a,b)=>(counts[b]||0)-(counts[a]||0))[0];
    if (c.special==='farbwechsel') choice = SUITS.reduce((best,s)=>(counts[s]||0)>(counts[best]||0)?s:best, SUITS[0]);
  }
  if (c.special==='gestaltenwandler') choice = need>0?'zauberer':'narr';
  return { cardId:id, choice };
}
function botStep(t, rng = Math.random) {
  // Führt genau einen Bot-Schritt aus, wenn ein Bot dran ist. Rückgabe true, wenn getan.
  if (t.phase==='trumpChoice' && t.players[t.pending.seat].isBot) {
    const p=t.players[t.pending.seat]; const counts={};
    for (const h of p.hand){const c=CARDS[h]; if(c.kind==='suit')counts[c.suit]=(counts[c.suit]||0)+1;}
    chooseTrump(t, t.pending.seat, SUITS.reduce((b,s)=>(counts[s]||0)>(counts[b]||0)?s:b,SUITS[0]), rng); return true;
  }
  if (t.phase==='bidding' && t.players[t.current].isBot) { bid(t, t.current, botBid(t,t.current,rng)); return true; }
  if (t.phase==='playing' && t.players[t.current].isBot) { const m=botPlay(t,t.current,rng); playCard(t,t.current,m.cardId,m.choice,rng); return true; }
  if (t.phase==='diebChoice' && t.players[t.pending.seat].isBot) {
    const seat=t.pending.seat, p=t.players[seat];
    const targets=t.players.filter(x=>x.seat!==seat&&x.hand.length);
    const target=targets[Math.floor(rng()*targets.length)];
    const give=p.hand.slice().sort((a,b)=>(CARDS[a].value||0)-(CARDS[b].value||0))[0];
    diebSwap(t,seat,target.seat,give,rng); return true;
  }
  if (t.phase==='wolkeChoice' && t.players[t.pending.seat].isBot) {
    const p=t.players[t.pending.seat];
    wolkeAdjust(t,t.pending.seat, p.bid>=t.round?-1 : p.bid<=0?1 : p.tricks>=p.bid?1:-1, rng); return true;
  }
  if (t.phase==='jongleurPass') {
    const bot=t.players.find(p=>p.isBot && !(p.seat in t.pending.choices));
    if (bot) { const give=bot.hand.slice().sort((a,b)=>(CARDS[a].value||0)-(CARDS[b].value||0))[0]; jongleurPass(t,bot.seat,give); return true; }
  }
  return false;
}
// --- Ansicht für einen Spieler (Hände anderer bleiben geheim) ---
function viewFor(t, seat) {
  const forehead = t.round===1 && (t.phase==='bidding'||t.phase==='trumpChoice');
  return {
    id:t.id, phase:t.phase, round:t.round, totalRounds:t.totalRounds, playerCount:t.playerCount,
    mode:t.mode, modeLabel:t.modeLabel, specials:t.specials, deckSize:t.deckSize,
    dealer:t.dealer, leader:t.leader, current:t.current, trump:t.trump, trumpCard:t.trumpCard,
    pot:t.pot, version:t.version, mySeat:seat, paused:!!t.paused, pausedBy:t.pausedBy ?? null, forbiddenBid: seat===t.current?forbiddenBid(t):null,
    pending: t.pending ? { type:t.pending.type, seat:t.pending.seat ?? null, reason:t.pending.reason || null,
      choices: t.pending.choices ? Object.keys(t.pending.choices).map(Number) : undefined } : null,
    trick: t.trick, lastTrick:t.lastTrick, events:t.events.filter(ev=>ev.seat===null||ev.seat===seat), history:t.history,
    legal: seat!==null ? legalCards(t,seat) : [],
    players: t.players.map(p=>({
      seat:p.seat, name:p.name, isBot:p.isBot, claimed:p.claimed, bid:p.bid, tricks:p.tricks,
      score:p.score, handCount:p.hand.length,
      hand: p.seat===seat ? (forehead?[]:p.hand) : (forehead?p.hand:[]),
      foreheadHidden: p.seat===seat && forehead,
      newCardId: p.seat===seat ? p.newCardId : null,
    })),
  };
}
module.exports = { SUITS, SUIT_LABEL, SPECIALS, SPECIAL_LABEL, MODES, buildDeck, normalizeMode, CARDS, cardLabel, createTable, joinTable, startGame, nextRound,
  chooseTrump, bid, forbiddenBid, legalCards, playCard, diebSwap, finishTrick, collectTrick, wolkeAdjust,
  jongleurPass, botStep, viewFor, trickResult, ACTION_DELAY };
