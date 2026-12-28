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
const SPECIALS = ['drache','fee','bombe','werwolf','jongleur','wolke','gestaltenwandler','bannkreis','umkehr','farbwechsel','nebel','dieb','fluchweberin','bluttrinker'];
const GROSSES_DECK = SPECIALS.slice(0, 12);
const SPECIAL_LABEL = { drache:'Urwyrm', fee:'Irrlicht', bombe:'Berstkugel', werwolf:'Mondbestie', jongleur:'Klingentänzer', wolke:'Sturmwirbel', gestaltenwandler:'Doppelgänger', bannkreis:'Bannkreis', umkehr:'Umkehr', farbwechsel:'Farbwechsel', nebel:'Nebel', dieb:'Dieb', fluchweberin:'Fluchweberin', bluttrinker:'Bluttrinker' };
// Bots mit Fantasy-Namen und eigenen Avataren (Kartenmotive).
const BOT_PROFILES = [
  { name:'Tharok', avatar:'sonder-werwolf', title:'Mondjäger', color:'#7a9cc6' },
  { name:'Morgana', avatar:'sonder-fee', title:'Nebellicht', color:'#b48ce0' },
  { name:'Fenris', avatar:'rot-05', title:'Höllenhund', color:'#e0664f' },
  { name:'Lilith', avatar:'sonder-fluchweberin', title:'Fluchweberin', color:'#8fd0a8' },
  { name:'Kael', avatar:'sonder-dieb', title:'Schattenhand', color:'#e6c877' },
];
const BOT_NAMES = BOT_PROFILES.map(b => b.name);
// Wählbare Avatare (vorhandene Kartenmotive, rund zugeschnitten) + Titel/Farben.
const AVATARS = ['rot-zauberer','blau-zauberer','gruen-zauberer','gelb-zauberer',
  'rot-narr','blau-narr','gruen-narr','gelb-narr','sonder-drache','sonder-fee',
  'sonder-werwolf','sonder-dieb','sonder-jongleur','sonder-gestaltenwandler',
  'sonder-bannkreis','sonder-umkehr','sonder-fluchweberin','sonder-bluttrinker',
  'rot-13','blau-13','gruen-13','gelb-13'];
const PROFILE_TITLES = ['Schattenwanderer','Bannkreis-Novize','Stichjäger','Nebelkind',
  'Trumpfflüsterer','Gauklerfreund','Magierjäger','Nachteule','Kartenhexe','Dunkler Recke',
  'Erster Sieger','Präzisionsmagier','Sprengmeister','Urwyrmtöter','Bannbrecher','Tagesheld','Turniermeister',
  'Feuerlauf','Unaufhaltsamer','Schattensturm','Pechvogel','Grabwanderer','Untoter','Schattenkönig',
  'Herr der Schatten','Menschenjäger','Duellmeister','Meisterbrecher','Großmagier-Schreck',
  'Ansage-Orakel','Schicksalsleser','Stammgast','Burgherr'];
const CARD_BACKS = ['standard','drache','fee','werwolf','bannkreis','phoenix','leviathan','baumriese','riesenadler'];
const PROFILE_COLORS = ['#e6c877','#e0664f','#7a9cc6','#8fd0a8','#b48ce0','#e8e3d5'];
function normalizeProfile(profile, fallbackName) {
  const pr = profile && typeof profile === 'object' ? profile : {};
  const guest = pr.guest === true || !pr.id; // ohne Profil-ID = Gast
  return {
    guest,
    // Gäste haben bewusst keine Profil-ID: kein Ranglisten-/Erfolgs-Eintrag.
    profileId: !guest && pr.id ? String(pr.id).slice(0,64) : null,
    name: (String(pr.name || fallbackName || '').trim().slice(0,20)) || 'Spieler',
    avatar: AVATARS.includes(pr.avatar) ? pr.avatar : 'rot-zauberer',
    avatarImg: (typeof pr.avatarImg === 'string' && pr.avatarImg.length <= 80000
      && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(pr.avatarImg)) ? pr.avatarImg : '',
    title: guest ? 'Gast' : (PROFILE_TITLES.includes(pr.title) ? pr.title : PROFILE_TITLES[0]),
    color: PROFILE_COLORS.includes(pr.color) ? pr.color : PROFILE_COLORS[0],
    cardBack: CARD_BACKS.includes(pr.cardBack) ? pr.cardBack : 'standard',
  };
}
const JUBILAEUM = ['drache','fee','bombe','werwolf','jongleur','wolke','gestaltenwandler'];
const MODES = {
  basis: { label:'Grunddeck', specials: [] },
  jubilaeum: { label:'Schattenpakt', specials: JUBILAEUM },
  dennis: { label:'Das Große Ritual', specials: GROSSES_DECK },
  custom: { label:'Eigene Mischung', specials: null },
};
const DIFFICULTIES = {
  lehrling: { label:'Lehrling', desc:'Bots machen Fehler, Pausen sind länger' },
  schatten: { label:'Aufsteiger', desc:'Solide Bots, normales Tempo' },
  bannkreis: { label:'Bannkreis-Meister', desc:'Bots zählen Karten und setzen dich unter Druck' },
};
function normalizeDifficulty(opts = {}) {
  const difficulty = DIFFICULTIES[opts.difficulty] ? opts.difficulty : 'schatten';
  return { difficulty, difficultyLabel: DIFFICULTIES[difficulty].label };
}
// Optionen aus dem Hauptmenü: Tempo (Pausen-Faktor) und Ansagen-Dauer.
// Werden vom Gastgeber beim Erstellen gesetzt und gelten für das ganze Spiel.
const TEMPOS = { gemuetlich: 1.5, normal: 1, flott: 0.7 };
const ANNOUNCE_DURATIONS = { kurz: 0.7, normal: 1, lang: 1.5 };
function normalizePaceOptions(opts = {}) {
  const tempo = TEMPOS[opts.tempo] ? opts.tempo : 'normal';
  const announce = ANNOUNCE_DURATIONS[opts.announce] ? opts.announce : 'normal';
  return { tempo, tempoFactor: TEMPOS[tempo], announce, announceFactor: ANNOUNCE_DURATIONS[announce] };
}
const BID_MODES = {
  offen: { label:'Standard – Ansagen nacheinander' },
  verdeckt: { label:'Nebel-Ansage' },
  geheim: { label:'Schweigegelübde' },
};
function normalizeBidMode(opts = {}) {
  const aliases = { open:'offen', hidden:'verdeckt', secret:'geheim' };
  const bidMode = BID_MODES[opts.bidMode] ? opts.bidMode : (aliases[opts.bidMode] || 'offen');
  // +1/-1 geht nur bei Standard (Ansagen nacheinander). Verdeckt/geheim:
  // automatisch aus, egal was der Client schickt.
  const plusMinus = bidMode === 'offen' && opts.plusMinus !== false;
  return { bidMode, bidModeLabel: BID_MODES[bidMode].label, plusMinus };
}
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
    value: s==='jongleur'?7.5 : s==='wolke'?9.5 : s==='bannkreis'?3 : s==='dieb'?7 : s==='bluttrinker'?8 : 0, name:SPECIAL_LABEL[s] });
  return deck;
}
const CARDS = Object.fromEntries(buildDeck().map(c => [c.id, c]));
function cardLabel(c) {
  if (!c) return '';
  if (c.kind === 'suit') return `${SUIT_LABEL[c.suit]} ${c.value} (${c.name})`;
  // Gaukler/Magier ohne Farbzusatz (Dennis): nur „Gaukler“ bzw. „Magier“
  if (c.kind === 'narr' || c.kind === 'zauberer') return c.name;
  return c.name;
}
function shuffle(a, rng) { for (let i=a.length-1;i>0;i--){ const j=Math.floor(rng()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; } return a; }

function seedFromString(str) { let h = 2166136261; for (const ch of String(str)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function tableRng(t) {
  if (!t || !t.seed) return Math.random;
  if (!t.rngState) t.rngState = seedFromString(t.seed) || 1;
  return () => { t.rngState = (t.rngState + 0x6D2B79F5) >>> 0; let x = t.rngState;
    x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}
function resolveRng(t, rng) { return rng || tableRng(t); }
let tableSeq = 0;
function createTable(opts = {}) {
  const tutorial = opts.tutorial === true;
  const daily = opts.daily === true;
  const playerCount = (tutorial || daily) ? 4 : Math.min(6, Math.max(3, opts.playerCount || 4));
  const { mode, modeLabel, specials, deckSize } = normalizeMode(opts);
  const { bidMode, bidModeLabel, plusMinus } = normalizeBidMode(opts);
  const { difficulty, difficultyLabel } = normalizeDifficulty(tutorial ? { difficulty:'lehrling' } : daily ? { difficulty:'schatten' } : opts);
  const { tempo, tempoFactor, announce, announceFactor } = normalizePaceOptions(opts);
  // Runden (Dennis): Standard nach Spielerzahl (3:20, 4:15, 5:12, 6:10),
  // schnell 5/8, Schatten-Turnier 10 Runden mit höherer Kartenzahl.
  // Nie mehr, als das Deck hergibt.
  const fullRounds = Math.floor(deckSize / playerCount);
  const standardRounds = Math.min({3:20,4:15,5:12,6:10}[playerCount], fullRounds);
  const tournament = opts.rounds === 'turnier' || opts.tournament === true;
  const wanted = tutorial ? 3 : daily ? 8 : tournament ? 10 : (Number.isInteger(opts.totalRounds) ? opts.totalRounds : [5, 8].includes(opts.rounds) ? opts.rounds : standardRounds);
  const totalRounds = Math.min(wanted, fullRounds);
  // Schatten-Turnier: 2,3,…,11 Karten; wenn das Deck zu sechst nicht reicht
  // (Basis 60), Staffel 1,…,10.
  const tournamentStart = tournament ? Math.max(1, Math.min(2, fullRounds - 9)) : 1;
  const einfarbig = opts.einfarbig === true;       // Einfarben-Fluch
  const grossmagier = opts.grossmagier === true;   // Großmagier-Modus
  // Option „Runde 1 mit Trumpf“: Runde 1 läuft wie jede andere Runde
  // (Trumpfkarte aufgedeckt, eigene Karte sichtbar). Tutorial und
  // Tages-Challenge bleiben immer beim Standard (verdeckte Karte).
  const trumpFirstRound = opts.trumpFirstRound === true && !tutorial && !daily;
  const t = {
    id: opts.id || ('t' + (++tableSeq) + Math.random().toString(36).slice(2,8)),
    playerCount, totalRounds, mode, modeLabel, specials, deckSize, bidMode, bidModeLabel, plusMinus, tournament, tournamentStart, einfarbig, grossmagier, trumpFirstRound, difficulty, difficultyLabel, tempo, tempoFactor, announce, announceFactor, tutorial, phase:'lobby', round:0, dealer:-1, leader:0, current:0,
    trump:null, trumpCard:null, trumpViaFarbwechsel:false, deck:[], trick:[], pot:0,
    lastTrick:null, events:[], eventSeq:0, history:[], trickHistory:[], emotes:[], emoteSeq:0,
    daily, dailyDate: daily ? String(opts.dailyDate || '') : null, seed: opts.seed ? String(opts.seed) : null, rngState: opts.seed ? seedFromString(opts.seed) : null,
    rematchId:null, series: opts.series && typeof opts.series === 'object' ? opts.series
      : (opts.seriesGames > 1 ? { games: Math.min(5, Math.max(2, opts.seriesGames|0)), current:1, scores:{}, names:{}, finished:false, winner:null } : null),
    pending:null, version:0, paused:false, pausedBy:null, potWolke:false,
    players: Array.from({length:playerCount}, (_,i)=>{
      const prof = i===0 ? normalizeProfile(opts.profile, opts.hostName||'Spieler 1') : null;
      return {
      seat:i, name: prof ? prof.name : `Spieler ${i+1}`,
      profileId: prof ? prof.profileId : null, isGuest: prof ? !!prof.guest : false,
      avatar: prof ? prof.avatar : null, avatarImg: prof ? prof.avatarImg : '', title: prof ? prof.title : '', color: prof ? prof.color : '', cardBack: prof ? prof.cardBack : 'standard',
      stats: { exactRounds:0, maxExactBid:0, exactZero:0, bombeLast:false, bannVsDrache:false, feeVsDrache:false, umkehrWin:false, nebelPotWin:false },
      isBot:false, claimed:i===0, token: i===0 ? opts.hostToken : null,
      tokens: i===0 && opts.hostToken ? [opts.hostToken] : [],
      hand:[], bid:null, tricks:0, score:0, newCardId:null }; }),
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
function joinTable(t, name, token, profile) {
  if (t.phase !== 'lobby') throw new Error('Das Spiel läuft schon.');
  const clean = (name||'').trim().slice(0,20);
  const prof = normalizeProfile(profile, clean);
  const existing = (prof.profileId && t.players.find(p => p.claimed && !p.isBot && p.profileId === prof.profileId))
    || (prof.guest && clean && t.players.find(p => p.claimed && !p.isBot && p.isGuest && p.name.toLowerCase() === clean.toLowerCase()));
  // Gleicher Name tritt erneut bei (z. B. zweites Gerät / Link nochmal
  // geöffnet): alten Token NICHT ersetzen, sonst fliegt das erste Gerät
  // kommentarlos raus. Beide Tokens gelten für denselben Platz.
  if (existing) {
    existing.tokens = [...(existing.tokens || [existing.token].filter(Boolean)), token].slice(-5);
    existing.token = token;
    existing.name = prof.name; existing.isGuest = !!prof.guest;
    existing.profileId = prof.profileId; existing.avatar = prof.avatar; existing.avatarImg = prof.avatarImg; existing.title = prof.title; existing.color = prof.color; existing.cardBack = prof.cardBack;
    t.version++; return existing;
  }
  const p = t.players.find(p => !p.claimed);
  if (!p) throw new Error('Das Spiel ist voll.');
  p.claimed = true; p.name = prof.name || `Spieler ${p.seat+1}`;
  p.profileId = prof.profileId; p.isGuest = !!prof.guest; p.avatar = prof.avatar; p.avatarImg = prof.avatarImg; p.title = prof.title; p.color = prof.color; p.cardBack = prof.cardBack;
  p.token = token; p.tokens = [token];
  t.version++;
  return p;
}
function startGame(t, rng) { rng = resolveRng(t, rng);
  if (t.phase !== 'lobby') throw new Error('Spiel läuft schon.');
  let bi = 0;
  for (const p of t.players) if (!p.claimed) { const bp = BOT_PROFILES[bi++] || { name:`Bot ${p.seat}`, avatar:'sonder-nebel', title:'Schattenbot', color:'#b8a888' };
    p.isBot = true; p.isGuest = false; p.claimed = true; p.name = bp.name; p.avatar = bp.avatar; p.title = bp.title; p.color = bp.color; p.profileId = null; }
  t.round = 0; t.dealer = -1; t.lastTrick = null; // nur ganz am Spielanfang gibt es noch keinen Stich
  nextRound(t, rng);
}
function cardsThisRound(t) {
  return t.tournament ? (t.tournamentStart || 1) + t.round - 1 : t.round;
}
function nextRound(t, rng) { rng = resolveRng(t, rng);
  t.round++; t.dealer = (t.dealer + 1) % t.playerCount;
  t.leader = (t.dealer + 1) % t.playerCount; t.current = t.leader;
  // lastTrick NICHT zurücksetzen: Der letzte Stich der Vorrunde bleibt in
  // der Letzter-Stich-Ansicht sichtbar, bis in dieser Runde einer gespielt ist.
  t.trick = []; t.pot = 0; t.werwolfDone = false; t.pending = null; t.trumpViaFarbwechsel = false;
  t.playedCards = []; t.voidSuits = {}; // öffentliche Info: gespielte Karten + abgeleitete Fehlfarben
  const deck = shuffle(buildDeck(t.specials).map(c=>c.id), rng);
  for (const p of t.players) { p.hand = []; p.bid = null; p.tricks = 0; p.newCardId = null; }
  for (let i=0;i<cardsThisRound(t);i++) for (const p of t.players) p.hand.push(deck.pop());
  t.deck = deck;
  // Runde 1 (1 Karte): Standard = keine Trumpfkarte, eigene Karte verdeckt.
  // Mit der Option „Runde 1 mit Trumpf“ wird wie sonst eine Karte aufgedeckt.
  t.trumpCard = (cardsThisRound(t) === 1 && !t.trumpFirstRound) ? null : (deck.pop() || null);
  t.trump = null;
  // Hausregel Trumpf (Dennis): Geber-Wahl NUR bei aufgedeckter Wolke/
  // Jongleur. Werwolf auf der Hand tauscht und wählt selbst (auch kein
  // Trumpf). Alle anderen Karten ohne eigene Farbe = kein Trumpf.
  const holder = t.players.find(p => p.hand.includes('sonder-werwolf'));
  if (holder) {
    t.werwolfDone = true;
    const taken = t.trumpCard || t.deck.pop();
    if (!taken) { // letztes Blatt komplett verteilt: Werwolf bleibt, Besitzer wählt Trumpf
      emit(t, `Mondbestie! ${holder.name} hat die Mondbestie und bestimmt den Trumpf.`, 'sonder-werwolf', true, 6000, 0, true);
      t.phase='trumpChoice'; t.pending={type:'trumpChoice', seat:holder.seat, reason:'werwolf'}; t.current=holder.seat; t.version++; return;
    }
    holder.hand = holder.hand.filter(id => id !== 'sonder-werwolf');
    holder.hand.push(taken);
    // Wie bei Jongleur/Dieb: genommene Karte in der Hand als NEU markieren.
    holder.newCardId = taken;
    t.trumpCard = 'sonder-werwolf'; t.trump = null;
    if (cardsThisRound(t) === 1 && !t.trumpFirstRound) {
      // Verdeckte Karte in Runde 1: eigene Karte bleibt verdeckt, also auch
      // keine Namens-Info an den Besitzer. Die NEU-Markierung erscheint,
      // sobald die Hand offen ist.
      emit(t, `Mondbestie! ${holder.name} hat die Mondbestie, tauscht mit dem Stapel und bestimmt den Trumpf.`, 'sonder-werwolf', true, 6000, 0, true);
    } else {
      emit(t, `Mondbestie! ${holder.name} nimmt ${cardLabel(CARDS[taken])} vom Stapel und bestimmt den Trumpf.`, taken, true, 6000, 0, true);
      // Private Info nur für den Besitzer, welche Karte neu auf seiner Hand ist.
      emit(t, `Mondbestie! Du nimmst ${cardLabel(CARDS[taken])} – sie ist auf deiner Hand als NEU markiert.`, taken, false, 5400, 0, false, holder.seat);
    }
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
      const article = ['bombe','werwolf','umkehr'].includes(tc.special) ? 'eine' : 'ein';
      const cardName = tc.kind === 'zauberer' ? 'Magier' : tc.name;
      emit(t, `Trumpfkarte ist ${article} ${cardName} – kein Trumpf in dieser Runde.`, t.trumpCard, false, 4500, 0, true);
    }
  }
  beginBidding(t, rng);
}
function beginBidding(t, rng) {
  t.phase = 'bidding'; t.current = t.leader; t.pending = null; t.version++;
}
function chooseTrump(t, seat, suit, rng) {
  if (t.phase !== 'trumpChoice' || t.pending.seat !== seat) throw new Error('Du bist nicht mit Trumpfwahl dran.');
  if (suit === 'none' || suit === null) {
    if (t.pending.reason !== 'werwolf') throw new Error('Kein Trumpf geht nur bei der Mondbestie.');
    t.trump = null;
    emit(t, `${t.players[seat].name} wählt keinen Trumpf.`, t.trumpCard);
    beginBidding(t, rng); return;
  }
  if (!SUITS.includes(suit)) throw new Error('Ungültige Farbe.');
  t.trump = suit;
  emit(t, `${t.players[seat].name} bestimmt Trumpf: ${SUIT_LABEL[suit]}.`, t.trumpCard);
  beginBidding(t, rng);
}
function bidModeOf(t) { return BID_MODES[t.bidMode] ? t.bidMode : 'offen'; }
function plusMinusOf(t) { return bidModeOf(t) === 'offen' && t.plusMinus !== false; }
function forbiddenBid(t) {
  if (!plusMinusOf(t)) return null; // aus oder verdeckt/geheim: keine verbotene Ansage
  const bids = t.players.filter(p=>p.bid!==null);
  if (bids.length !== t.playerCount - 1) return null;
  const sum = bids.reduce((s,p)=>s+p.bid,0);
  const cards = cardsThisRound(t);
  const f = cards - sum;
  return (f >= 0 && f <= cards) ? f : null;
}
function bid(t, seat, n) {
  if (t.phase !== 'bidding') throw new Error('Du bist nicht mit Ansagen dran.');
  if (!Number.isInteger(n) || n < 0 || n > cardsThisRound(t)) throw new Error('Ungültige Ansage.');
  if (bidModeOf(t) === 'offen') {
    if (t.current !== seat) throw new Error('Du bist nicht mit Ansagen dran.');
    if (n === forbiddenBid(t)) throw new Error('Diese Ansage geht genau auf – verboten (+1/−1-Regel).');
  } else if (t.players[seat].bid !== null) {
    throw new Error('Du hast schon angesagt.');
  }
  // Verdeckt/geheim: alle sagen gleichzeitig an, Reihenfolge egal.
  t.players[seat].bid = n;
  if (t.players.every(p=>p.bid!==null)) {
    t.phase='playing'; t.current=t.leader;
    if (bidModeOf(t) === 'verdeckt')
      emit(t, 'Alle Ansagen aufgedeckt: ' + t.players.map(p=>`${p.name} ${p.bid}`).join(' · ') + '.', null, true, 6000);
    else if (bidModeOf(t) === 'geheim')
      emit(t, 'Alle haben angesagt – die Ansagen bleiben bis zum Rundenende geheim.', null, false, 4500);
  } else if (bidModeOf(t) === 'offen') {
    t.current = (seat + 1) % t.playerCount;
  } else {
    const next = t.players.find(p=>p.bid===null);
    t.current = next ? next.seat : t.leader;
  }
  t.version++;
}
// --- Stichlogik ---
function ledSuit(t) {
  for (const play of (t.trick || [])) {
    const c = CARDS[play.cardId];
    if (c.kind === 'suit') return t.einfarbig ? (t.trump || 'einfarbig') : c.suit;
    if (c.special === 'jongleur' || c.special === 'wolke')
      return t.einfarbig ? (t.trump || 'einfarbig') : play.choice;
    if (c.special === 'bannkreis' || c.special === 'dieb' || c.special === 'bluttrinker') {
      // Bannkreis mit selbst gewählter Farbe (kein Trumpf, noch keine
      // Farbe angespielt): Die gewählte Farbe ist die aufgespielte Farbe.
      if (c.special === 'bannkreis' && play.choice && SUITS.includes(play.choice))
        return t.einfarbig ? (t.trump || 'einfarbig') : play.choice;
      // Mit Trumpf setzen sie die Trumpffarbe als aufgespielte Farbe.
      // Ohne Trumpf setzen sie selbst keine Farbe: Die erste Zahlenkarte
      // (oder Jongleur/Wolke) danach bestimmt die aufgespielte Farbe,
      // und Bannkreis/Dieb/Bluttrinker zählen in genau dieser Farbe.
      if (t.trump) return t.trump;
      if (t.einfarbig) return 'einfarbig';
    }
  }
  return null;
}
function effectiveSuit(t, play) {
  const c = CARDS[play.cardId];
  if (play.choice && SUITS.includes(play.choice)) return play.choice; // Jongleur/Wolke
  if (c.special === 'bannkreis' || c.special === 'dieb' || c.special === 'bluttrinker') {
    // Hausregel (Dennis): 3/7/8 in Trumpffarbe; gibt es keinen Trumpf,
    // in der aufgespielten Farbe (erste Zahlenkarte im Stich). Als erste
    // Karte ausgespielt noch ohne Farbe (null) – der Wert zählt dann
    // gegen die danach aufgespielte Farbe (siehe playStrength).
    if (t.trump) return t.trump;
    if (t.einfarbig) return 'einfarbig';
    return ledSuit(t);
  }
  // Einfarben-Fluch: alle Zahlenkarten gelten als eine Farbe (Trumpf,
  // oder ohne Trumpf als gemeinsame Farbe) – nur der Wert zählt.
  if (t.einfarbig && c.kind === 'suit') return t.trump || 'einfarbig';
  return c.suit;
}
// Ansagetext für Bannkreis/Dieb/Bluttrinker, z. B. „7 in Blau (Trumpf)“,
// ohne Trumpf „7 in der aufgespielten Farbe (Blau)“ oder „7 ohne Farbe“.
function trumpValueText(t, val) {
  if (t.trump) return `${val} in ${SUIT_LABEL[t.trump]} (Trumpf)`;
  const led = ledSuit(t);
  if (led && SUITS.includes(led)) return `${val} in der aufgespielten Farbe (${SUIT_LABEL[led]})`;
  if (t.einfarbig) return `${val} (Einfarben-Fluch)`;
  return `${val} ohne Farbe`;
}
function legalCards(t, seat) {
  const p = t.players[seat];
  if (t.phase !== 'playing' || t.current !== seat) return [];
  const led = ledSuit(t);
  if (!led) return [...p.hand];
  const follow = p.hand.filter(id => { const c=CARDS[id];
    return c.kind==='suit' && (t.einfarbig ? true : c.suit===led); });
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
  if (c.kind === 'zauberer' || (c.special==='gestaltenwandler' && play.choice==='zauberer')) return (t.grossmagier ? 1100 : 900) - idx; // Großmagier schlägt Drache
  if (c.special === 'drache') return 1000;
  const suit = effectiveSuit(t, play);
  const val = c.value;
  if ((c.kind==='suit' || c.special==='jongleur' || c.special==='wolke' || c.special==='bannkreis' || c.special==='dieb' || c.special==='bluttrinker')) {
    if (suit && suit === t.trump) return 500 + val;
    if (suit && suit === ledSuit(t)) return 300 + val;
    if (suit) return 100 + val;
    // Bannkreis/Dieb/Bluttrinker ohne Trumpf und noch ohne aufgespielte
    // Farbe (selbst als erste Karte ausgespielt): Der Wert zählt gegen
    // die aufgespielte Farbe – gewinnt nur, wenn keine höhere Karte
    // dieser Farbe kommt.
    return 300 + val;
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
  if (!bann && has('drache') && has('fee') && !t.grossmagier) {
    return { play: plays.find(p => CARDS[p.cardId].special === 'fee'), reason:'fee' };
  }
  if (!bann && has('fluchweberin')) {
    // Fluchweberin: Magier/Drache bleiben unberührt, sonst gewinnt die
    // niedrigste Zahlenkarte (Jongleur/Wolke/Bannkreis/Dieb/Bluttrinker zählen mit).
    const strong = plays.some(p => { const c=CARDS[p.cardId];
      return c.kind==='zauberer' || c.special==='drache' || (c.special==='gestaltenwandler' && p.choice==='zauberer'); });
    if (!strong) {
      const numbered = plays.filter(p => { const c=CARDS[p.cardId];
        return c.kind==='suit' || ['jongleur','wolke','bannkreis','dieb','bluttrinker'].includes(c.special); });
      if (numbered.length) {
        const lowest = numbered.slice().sort((a,b)=>CARDS[a.cardId].value-CARDS[b.cardId].value)[0];
        return { play: lowest, reason:'fluch' };
      }
      return { play: plays.find(p => CARDS[p.cardId].special === 'fluchweberin'), reason:'fluch' };
    }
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
    // Nur Bombe/Nebel im (Teil-)Stich: Bombe-Spieler bleibt Ausspieler.
    if (!wb.play) { const bp = t.trick.find(p => CARDS[p.cardId].special==='bombe'); return { winner:null, reason:'bombe', leader: bp.seat, cardId: bp.cardId }; }
    return { winner:null, reason:'bombe', leader: wb.play.seat, cardId: wb.play.cardId };
  }
  if (!bann && has('nebel')) {
    // Stich bleibt als Pott liegen; wie bei der Bombe spielt der Spieler
    // aus, der ohne den Nebel gewonnen hätte – nicht der Nebel-Spieler.
    const wn = winningPlay(t, t.trick.filter(p => CARDS[p.cardId].special !== 'nebel'));
    if (!wn.play) { const np = t.trick.find(p => CARDS[p.cardId].special==='nebel'); return { winner:null, reason:'nebel', leader: np.seat, cardId: np.cardId }; }
    return { winner:null, reason:'nebel', leader: wn.play.seat, cardId: wn.play.cardId };
  }
  const w = winningPlay(t, t.trick);
  return { winner: w.play.seat, reason: w.reason, cardId: w.play.cardId };
}
function playCard(t, seat, cardId, choice, rng) { rng = resolveRng(t, rng);
  if (t.phase !== 'playing' || t.current !== seat) throw new Error('Du bist nicht dran.');
  const p = t.players[seat];
  if (!p.hand.includes(cardId)) throw new Error('Karte nicht auf der Hand.');
  if (!legalCards(t, seat).includes(cardId)) throw new Error('Du musst Farbe bekennen.');
  const c = CARDS[cardId];
  if ((c.special==='jongleur' || c.special==='wolke' || c.special==='farbwechsel') && !SUITS.includes(choice))
    throw new Error('Bitte eine Farbe wählen.');
  // Farbwechsel darf die aktuell gültige Trumpffarbe nicht erneut wählen
  // (auch nicht, wenn sie erst in diesem Stich per Farbwechsel gesetzt wurde).
  if (c.special==='farbwechsel' && t.trump && choice === t.trump)
    throw new Error('Farbwechsel muss eine andere Farbe als der aktuelle Trumpf nehmen.');
  // Bannkreis ohne Trumpf und ohne angespielte Farbe: Wer ihn als erste
  // (farblose) Karte spielt, wählt selbst die Farbe, in der er als 3 zählt.
  // Ist schon eine Farbe angespielt, zählt er automatisch in dieser Farbe.
  const bannNeedsChoice = c.special==='bannkreis' && !t.trump && !t.einfarbig && !ledSuit(t);
  if (bannNeedsChoice && !SUITS.includes(choice))
    throw new Error('Bitte eine Farbe für den Bannkreis wählen.');
  if (c.special==='bannkreis' && !bannNeedsChoice) choice = null;
  if (c.special==='gestaltenwandler' && !['zauberer','narr'].includes(choice))
    throw new Error('Bitte Magier oder Gaukler wählen.');
  // Fehlfarbe ableiten (öffentlich): Wer eine andere Zahlenfarbe spielt,
  // obwohl eine Farbe aufgespielt ist, hat diese Farbe nicht mehr.
  const ledBefore = ledSuit(t);
  if (ledBefore && SUITS.includes(ledBefore) && c.kind === 'suit' && c.suit !== ledBefore && !t.einfarbig) {
    (t.voidSuits || (t.voidSuits = {}));
    (t.voidSuits[seat] || (t.voidSuits[seat] = [])).push(ledBefore);
  }
  p.hand = p.hand.filter(id => id !== cardId);
  p.newCardId = null;
  (t.playedCards || (t.playedCards = [])).push(cardId);
  t.trick.push({ seat, cardId, choice: choice || null });
  // Sofort-Effekte / Ansagen
  if (c.special === 'farbwechsel') {
    t.trump = choice; t.trumpViaFarbwechsel = true;
    emit(t, `Farbwechsel! ${p.name} macht ${SUIT_LABEL[choice]} zum Trumpf.`, cardId, false, 5400, ACTION_DELAY);
  } else if (c.special === 'bannkreis') {
    const dead = t.trick.filter(x=>x.cardId!==cardId && (CARDS[x.cardId].kind==='special'||CARDS[x.cardId].kind==='zauberer') && CARDS[x.cardId].special!=='farbwechsel')
      .map(x=>CARDS[x.cardId].name);
    const choiceText = choice ? ` ${p.name} wählt ${SUIT_LABEL[choice]} – der Bannkreis zählt als 3 in ${SUIT_LABEL[choice]}.` : '';
    emit(t, dead.length ? `Bannkreis! ${p.name} zerstört: ${dead.join(', ')}.${choiceText}`
      : choice ? `Bannkreis!${choiceText}`
      : `Bannkreis! ${p.name} spielt die ${trumpValueText(t, 3)}.`, cardId, false, 5400, ACTION_DELAY);
  }
  else if (c.special === 'bombe') emit(t, `Berstkugel! ${p.name} sprengt den Stich – niemand bekommt ihn.`, cardId, false, 5400, ACTION_DELAY);
  else if (c.special === 'nebel') emit(t, `Nebel! Der Stich bleibt liegen – wer den nächsten gewinnt, bekommt beide.`, cardId, false, 5400, ACTION_DELAY);
  else if (c.special === 'umkehr') emit(t, `Umkehr! Der erste Gaukler gewinnt jetzt alles.`, cardId, false, 5400, ACTION_DELAY);
  else if (c.special === 'gestaltenwandler') emit(t, `Doppelgänger! ${p.name} spielt ihn als ${choice==='zauberer'?'Magier':'Gaukler'}.`, cardId, false, 5400, ACTION_DELAY);
  else if (c.special === 'jongleur') emit(t, `Klingentänzer! ${p.name} spielt 7½ in ${SUIT_LABEL[choice]}.`, cardId, false, 5400, ACTION_DELAY);
  else if (c.special === 'wolke') emit(t, `Sturmwirbel! ${p.name} spielt 9½ in ${SUIT_LABEL[choice]}.`, cardId, false, 5400, ACTION_DELAY);
  else if (c.special === 'fluchweberin') emit(t, `Fluchweberin! ${p.name} verflucht den Stich – die niedrigste Zahlenkarte gewinnt.`, cardId, false, 5400, ACTION_DELAY);
  else if (c.special === 'bluttrinker') emit(t, `Bluttrinker! ${p.name} spielt die ${trumpValueText(t, 8)} und saugt am Stich.`, cardId, false, 5400, ACTION_DELAY);
  else if (c.special === 'dieb') {
    const canSwap = p.hand.length > 0 && t.players.some(x => x.seat !== seat && x.hand.length > 0);
    if (!canSwap) emit(t, `Dieb! ${p.name} spielt die ${trumpValueText(t, 7)} – zum Tauschen ist nix mehr da.`, cardId, false, 5400, ACTION_DELAY);
    else {
      emit(t, `Dieb! ${p.name} spielt die ${trumpValueText(t, 7)} und tauscht eine Karte.`, cardId, false, 5400, ACTION_DELAY);
      t.phase = 'diebChoice'; t.pending = { type:'dieb', seat }; t.version++; return;
    }
  }
  advanceAfterPlay(t, rng);
}
function advanceAfterPlay(t, rng) {
  if (t.trick.length >= t.playerCount) {
    // Stich ist voll, aber noch NICHT ausgewertet: erst liegt er eine Pause
    // lang komplett auf dem Tisch (Phase trickPause), dann ruft der Server
    // finishTrick() auf – erst dann Gewinner-Ansage und Einsammeln.
    t.phase = 'trickPause'; t.pending = { type:'trickPause' };
    t.lastTrick = { plays:[...t.trick], winner:null, reason:null, cardId:null, pot:t.pot, round:t.round };
  }
  else t.current = (t.trick[t.trick.length-1].seat + 1) % t.playerCount;
  t.version++;
}
function diebSwap(t, seat, targetSeat, giveCardId, rng) { rng = resolveRng(t, rng);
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
  t.lastTrick = { plays:[...t.trick], winner:res.winner, reason:res.reason, cardId:res.cardId||null, leader:res.leader ?? res.winner, pot:t.pot, round:t.round };
  (t.trickHistory || (t.trickHistory = [])).push({ round:t.round, plays:t.trick.map(x=>({...x})), winner:res.winner,
    reason:res.reason, cardId:res.cardId||null, leader:res.leader ?? res.winner, pot:t.pot,
    bids:t.players.map(p=>bidModeOf(t)==='geheim' ? null : p.bid) });
  const specialsInTrick = t.trick.map(x=>CARDS[x.cardId].special);
  const lastTrickOfRound = t.players.every(p=>!p.hand.length);
  for (const play of t.trick) {
    const st = t.players[play.seat].stats || (t.players[play.seat].stats = {});
    const sp = CARDS[play.cardId].special;
    if (sp === 'bombe' && lastTrickOfRound) st.bombeLast = true;
    if (sp === 'bannkreis' && specialsInTrick.includes('drache')) st.bannVsDrache = true;
    if (sp === 'fee' && res.winner === play.seat && specialsInTrick.includes('drache')) st.feeVsDrache = true;
    if (res.reason === 'umkehr' && res.winner === play.seat && CARDS[play.cardId].kind === 'narr') st.umkehrWin = true;
  }
  if (res.winner !== null && t.pot > 0) { const st=t.players[res.winner].stats||(t.players[res.winner].stats={}); st.nebelPotWin = true; }
  if (res.winner !== null) {
    const w = t.players[res.winner];
    const extra = t.pot ? ` und bekommt den Nebel-Pott dazu (${t.pot+1} Stiche)` : '';
    emit(t, `${w.name} gewinnt den Stich mit ${cardLabel(CARDS[res.cardId])}${extra}.`, res.cardId, true, 6000);
  } else if (res.reason === 'bombe') emit(t, `Berstkugel! Niemand bekommt den Stich. ${t.players[res.leader].name} spielt als Nächster aus.`, 'sonder-bombe', true, 6000);
  else if (res.reason === 'nebel') emit(t, `Nebel! Der Stich bleibt liegen. ${t.players[res.leader].name} spielt als Nächster aus.`, 'sonder-nebel', true, 6000);
  t.version++;
}
function collectTrick(t, rng) {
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
    const blut = t.trick.find(p=>CARDS[p.cardId].special==='bluttrinker');
    if (blut && !bann && blut.seat !== res.winner && t.players[res.winner].tricks > 0) {
      // Bluttrinker saugt einen Stich vom Gewinner ab.
      t.players[res.winner].tricks -= 1;
      t.players[blut.seat].tricks += 1;
      emit(t, `Bluttrinker! ${t.players[blut.seat].name} saugt ${t.players[res.winner].name} einen Stich ab.`, 'sonder-bluttrinker', false, 5400, ACTION_DELAY);
    }
    wolkeDue = (wolke && !bann) || t.potWolke; t.potWolke = false;
  }
  else if (res.reason === 'nebel') { t.pot += 1; if (wolke && !bann) t.potWolke = true; t.leader = res.leader ?? t.leader; } // höchster Spieler ohne Nebel spielt aus
  else { t.leader = res.leader ?? t.leader; t.pot = 0; t.potWolke = false; } // Bombe: höchster Spieler ohne Bombe spielt aus, Pott verfällt
  t.trick = []; t.pending = null;
  const cardsLeft = t.players.some(p=>p.hand.length>0);
  if (wolkeDue) {
    t.phase='wolkeChoice'; t.pending={type:'wolke', seat:res.winner};
    t.afterWolke = { jongleur: !!jongleur && !bann, cardsLeft };
    emit(t, `${t.players[res.winner].name} gewinnt den Stich mit dem Sturmwirbel und muss seine Vorhersage um 1 ändern.`, 'sonder-wolke', false, 5400, ACTION_DELAY);
    t.version++; return;
  }
  afterTrickEffects(t, !!jongleur && !bann, cardsLeft, rng);
}
function wolkeAdjust(t, seat, delta, rng) {
  if (t.phase !== 'wolkeChoice' || t.pending.seat !== seat) throw new Error('Kein Sturmwirbel offen.');
  if (![1,-1].includes(delta)) throw new Error('Nur +1 oder −1.');
  const p = t.players[seat];
  if (p.bid + delta < 0 || p.bid + delta > cardsThisRound(t)) throw new Error('Vorhersage kann nicht weiter in diese Richtung.');
  p.bid += delta;
  if (bidModeOf(t) === 'geheim') {
    // Geheime Ansage nicht über die Wolke verraten: öffentlich nur neutral,
    // Richtung/neue Zahl nur privat für den Spieler selbst.
    emit(t, `${p.name} ändert seine Vorhersage um 1.`, 'sonder-wolke');
    emit(t, `Du änderst deine Vorhersage um ${delta>0?'+1':'−1'} auf ${p.bid}.`, 'sonder-wolke', false, 5400, 0, false, seat);
  } else {
    emit(t, `${p.name} ändert seine Vorhersage um ${delta>0?'+1':'−1'} auf ${p.bid}.`, 'sonder-wolke');
  }
  const { jongleur, cardsLeft } = t.afterWolke || {};
  t.pending = null;
  afterTrickEffects(t, jongleur, cardsLeft, rng);
}
function afterTrickEffects(t, jongleur, cardsLeft, rng) {
  if (jongleur && cardsLeft) {
    t.phase = 'jongleurPass'; t.pending = { type:'jongleur', choices:{} };
    emit(t, 'Klingentänzer! Jeder gibt jetzt eine Karte nach links weiter.', 'sonder-jongleur', false, 5400, ACTION_DELAY);
    t.version++; return;
  }
  nextTrickOrRoundEnd(t, rng);
}
function jongleurPass(t, seat, cardId) {
  if (t.phase !== 'jongleurPass') throw new Error('Kein Klingentänzer-Weitergeben offen.');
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
      emit(t, `Klingentänzer! Du bekommst ${cardLabel(CARDS[got])} von ${giver.name}.`, got, false, 5400, 0, false, p.seat, group);
    });
    t.pending = null;
    nextTrickOrRoundEnd(t, tableRng(t));
  }
  t.version++;
}
function nextTrickOrRoundEnd(t, rng) {
  if (t.players.some(p=>p.hand.length>0)) { t.phase='playing'; t.current=t.leader; t.version++; return; }
  t.pot = 0; t.potWolke = false; // Nebel-Pott am Rundenende verfällt
  // Runde werten
  const rows = t.players.map(p=>{
    const diff = Math.abs(p.bid - p.tricks);
    const pts = diff === 0 ? 20 + 10*p.tricks : -10*diff;
    p.score += pts;
    if (diff === 0) { const st=p.stats||(p.stats={}); st.exactRounds=(st.exactRounds||0)+1;
      st.maxExactBid=Math.max(st.maxExactBid||0,p.bid); if (p.bid===0) st.exactZero=(st.exactZero||0)+1; }
    return { seat:p.seat, name:p.name, isBot:!!p.isBot, isGuest:!!p.isGuest, bid:p.bid, tricks:p.tricks, points:pts, score:p.score };
  });
  t.history.push({ round:t.round, rows });
  t.phase = t.round >= t.totalRounds ? 'gameEnd' : 'roundEnd';
  t.pending = null; t.version++;
}
// --- Bots ---
// Neue Bot-KI: nutzt nur eigene Hand + öffentliche Info (gespielte Karten,
// Trumpfkarte, Ansagen, Stiche, Punkte). Keine fremden Hände. In Runde 1
// (Stirn-Karten) kennt der Bot seine eigene Karte nicht – er sieht nur die
// Karten der anderen, wie ein Mensch.
// Die alte, dumme Logik bleibt als *Old erhalten, nur für Simulations-
// vergleiche in den Tests (botStyle 'old' wird im Spiel nie gesetzt).
function botBidOld(t, seat, rng) {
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
  const cards = cardsThisRound(t);
  let n = Math.max(0, Math.min(cards, Math.round(est + (rng()-0.5)*0.6)));
  if (n === forbiddenBid(t)) n = n < cards ? n+1 : n-1;
  return n;
}
function botPlayOld(t, seat, rng) {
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
  if (c.special==='jongleur'||c.special==='wolke'||c.special==='farbwechsel'
      || (c.special==='bannkreis' && !t.trump && !t.einfarbig && !ledSuit(t))) {
    const counts = {}; for (const h of p.hand) { const hc=CARDS[h]; if (hc.kind==='suit') counts[hc.suit]=(counts[hc.suit]||0)+1; }
    choice = [...SUITS].sort((a,b)=>(counts[b]||0)-(counts[a]||0))[0];
    if (c.special==='farbwechsel') {
      // Nie die aktuelle Trumpffarbe wählen – sie ist gesperrt.
      const allowed = SUITS.filter(s => s !== t.trump);
      choice = allowed.reduce((best,s)=>(counts[s]||0)>(counts[best]||0)?s:best, allowed[0]);
    }
  }
  if (c.special==='gestaltenwandler') choice = need>0?'zauberer':'narr';
  return { cardId:id, choice };
}

// Öffentlich bekannte Karten: ausgespielte + Trumpfkarte (+ Werwolf-Tauschkarte
// ist als Trumpfkarte/Ansage öffentlich, steht aber auf fremder Hand – sie
// wird über die Ansage bekannt, sobald sie genommen wurde; wir zählen sie
// nicht doppelt, sondern nur die offen liegende Trumpfkarte).
function seenCards(t, seat) {
  const seen = new Set(t.playedCards || []);
  if (t.trumpCard) seen.add(t.trumpCard);
  for (const id of t.players[seat].hand) seen.add(id);
  return seen;
}
function unseenCards(t, seat) {
  const seen = seenCards(t, seat);
  return buildDeck(t.specials).filter(c => !seen.has(c.id));
}
// Erwartete Stiche einer Hand (Karten-IDs) bei gegebenem Trumpf.
// seen = Set bekannter Karten-IDs (eigene Hand + gespielte + Trumpfkarte).
function estimateHand(t, hand, trump, seen) {
  const n = t.playerCount;
  const seenSet = seen || new Set(hand);
  const unseen = buildDeck(t.specials).filter(c => !seenSet.has(c.id));
  const unseenSpecial = s => unseen.some(c => c.special === s);
  const unseenKind = k => unseen.filter(c => c.kind === k).length;
  const higherUnseen = (suit, v) => unseen.filter(c => c.kind==='suit' && c.suit===suit && c.value>v).length;
  const trumpUnseen = trump ? unseen.filter(c => c.kind==='suit' && c.suit===trump).length : 0;
  const suitCount = {}; let trumpCount = 0, narrCount = 0;
  for (const id of hand) { const c = CARDS[id];
    if (c.kind==='suit') { suitCount[c.suit]=(suitCount[c.suit]||0)+1; if (c.suit===trump) trumpCount++; }
    if (c.kind==='narr') narrCount++;
  }
  const voids = SUITS.filter(s => s!==trump && !suitCount[s]).length;
  let est = 0;
  for (const id of hand) {
    const c = CARDS[id];
    if (c.special==='drache') est += t.grossmagier ? 0.8 : (unseenSpecial('fee') ? 0.93 : 0.98);
    else if (c.kind==='zauberer') est += (t.grossmagier ? 0.97 : 0.92) - 0.04*Math.min(3, unseenKind('zauberer'));
    else if (c.special==='gestaltenwandler') est += 0.85;
    else if (c.special==='bannkreis') est += trump ? 0.5 : 0.4;
    else if (c.special==='dieb') est += trump ? 0.58 : 0.45;
    else if (c.special==='bluttrinker') est += trump ? 0.68 : 0.55;
    else if (c.special==='fluchweberin') est += 0.3;
    else if (c.special==='wolke') est += 0.55;
    else if (c.special==='jongleur') est += 0.42;
    else if (c.special==='farbwechsel') {
      // Wert: stärkste eigene Farbe wird Trumpf (grobe Näherung)
      const best = Math.max(0, ...SUITS.map(s => hand.filter(h=>{const hc=CARDS[h];return hc.kind==='suit'&&hc.suit===s&&hc.value>=9;}).length));
      est += 0.15 + 0.18*best;
    }
    else if (c.special==='umkehr') est += narrCount ? 0.45 : 0.05;
    else if (c.kind==='suit' && c.suit===trump) {
      const higher = higherUnseen(c.suit, c.value);
      // Höhere Trumpf + Magier/Drache/Bannkreis können stechen
      est += Math.max(0.03, 0.97 - 0.16*higher - 0.05*Math.min(2, unseenKind('zauberer')));
      if (trumpCount >= 3 && c.value >= 6) est += 0.06; // lange Trumpffarbe
    }
    else if (c.kind==='suit') {
      const higher = higherUnseen(c.suit, c.value);
      let pWin = Math.max(0.01, 0.9 - 0.22*higher);
      // Trumpf-Gefahr: je mehr Spieler/Karten, desto eher sticht wer
      pWin *= Math.max(0.35, 1 - 0.09*(n-1) - 0.012*trumpUnseen);
      if ((suitCount[c.suit]||0) >= 3 && c.value >= 10) pWin += 0.08; // Farbe lang = Trumpf draußen
      if (t.einfarbig) pWin = Math.max(0.02, 0.95 - 0.13*higherUnseen(c.suit, c.value) - 0.06*unseen.filter(u=>u.kind==='suit'&&u.value>c.value).length/4);
      est += pWin;
    }
    // narr, fee, bombe, nebel, werwolf: kein eigener Stich (Verteidigung)
  }
  // Fehlfarben + Trumpf auf der Hand = Einstech-Chancen
  if (trump && trumpCount) est += Math.min(0.5, 0.14*voids*Math.min(3,trumpCount));
  // Kalibrierung nach Spielerzahl (Simulation): bei 3 Spielern gewinnt
  // jede Karte öfter, bei 6 Spielern seltener als die Rohschätzung sagt.
  est *= Math.pow(4 / n, 0.38);
  return Math.min(hand.length, est);
}
// Erwarteter Punktwert einer Ansage n bei erwarteten Stichen mu (Normal-Näherung)
function bidUtility(mu, n, tricksLeft) {
  const sd = Math.max(0.55, Math.sqrt(Math.max(0.25, mu*0.38 + tricksLeft*0.05)));
  let u = 0;
  for (let k = 0; k <= tricksLeft + 2; k++) {
    const z = (k - mu) / sd;
    const prob = Math.exp(-0.5*z*z);
    const pts = k === n ? 20 + 10*k : -10*Math.abs(k-n);
    u += prob * pts;
  }
  return u;
}
// Runde 1 (Stirn-Karten): Gewinnwahrscheinlichkeit des Ansagers, wenn die
// eigene Karte jede noch ungesehene Karte sein kann (Verteilung statt
// Wissen – kein Cheating) und die fremden Stirn-Karten bekannt sind.
// Farb-/Gestaltwahlen werden je Spieler so angenommen, dass er selbst
// gewinnen will (Rückwärtsinduktion in Spielreihenfolge).
function round1WinProb(t, seat) {
  const visible = {};
  const known = new Set();
  for (const o of t.players) {
    if (o.seat === seat || !o.hand.length) continue;
    visible[o.seat] = o.hand[0]; known.add(o.hand[0]);
  }
  if (t.trumpCard) known.add(t.trumpCard);
  const order = Array.from({ length: t.playerCount }, (_, i) => (t.leader + i) % t.playerCount);
  const options = id => {
    const c = CARDS[id];
    if (['jongleur','wolke','farbwechsel'].includes(c.special)) return SUITS;
    if (c.special === 'gestaltenwandler') return ['zauberer','narr'];
    return [null];
  };
  const outcome = (plays, idx = 0) => {
    if (idx >= plays.length) {
      let trump = t.trump;
      for (const pl of plays) if (CARDS[pl.cardId].special === 'farbwechsel') trump = pl.choice;
      return trickResult(Object.assign({}, t, { trump, trick: plays })).winner;
    }
    let best = null, bestScore = -1;
    for (const choice of options(plays[idx].cardId)) {
      plays[idx].choice = choice;
      const w = outcome(plays, idx + 1);
      const score = w === plays[idx].seat ? 1 : 0;
      if (score > bestScore) { bestScore = score; best = w; if (score === 1) break; }
    }
    plays[idx].choice = null;
    return best;
  };
  let wins = 0, total = 0;
  for (const cand of buildDeck(t.specials)) {
    // Werwolf kann beim Ansagen nicht mehr auf der Hand sein (Tausch vorher).
    if (known.has(cand.id) || cand.special === 'werwolf') continue;
    const plays = order.map(s => ({ seat: s, cardId: s === seat ? cand.id : visible[s], choice: null }));
    if (outcome(plays) === seat) wins++;
    total++;
  }
  return total ? wins / total : 0;
}
// Was ein Bot über eine fremde Ansage wissen darf: bei geheimer Ansage
// nichts (bis Rundenende), bei verdeckter erst nach dem Aufdecken.
// Unbekannt wird als fairer Anteil geschätzt, nicht aus dem echten Wert.
function knownBid(t, viewerSeat, targetSeat) {
  if (viewerSeat === targetSeat) return t.players[targetSeat].bid;
  if (bidModeOf(t) === 'geheim' && !['roundEnd','gameEnd'].includes(t.phase)) return null;
  if (bidModeOf(t) === 'verdeckt' && t.phase === 'bidding') return null;
  return t.players[targetSeat].bid;
}
function estimatedNeed(t, viewerSeat, targetSeat) {
  const b = knownBid(t, viewerSeat, targetSeat);
  const p = t.players[targetSeat];
  if (b !== null && b !== undefined) return b - p.tricks;
  return cardsThisRound(t) / t.playerCount - p.tricks; // fairer Anteil als Schätzung
}
function botBid(t, seat, rng, level) {
  level = level || t.difficulty || 'schatten';
  const p = t.players[seat];
  if (cardsThisRound(t) === 1 && !t.trumpFirstRound) {
    // Hauskonvention (Dennis): In Runde 1 sagt man standardmäßig 1 an –
    // die eigene Stirn-Karte ist unbekannt und der Ausspieler gewinnt
    // den Stich überdurchschnittlich oft. Ausnahme: An anderen Stirnen
    // liegen sichtbar gute Karten (Magier/Drache/Gestaltenwandler oder
    // zwei hohe 12/13), die den Stich wahrscheinlich holen, bzw. die
    // aus den sichtbaren Karten gerechnete Gewinnchance ist unter 10 %
    // (z. B. Ausspieler hat eine 13). Dann 0. Eine einzelne 12 gegen
    // den Ausspieler reicht nicht: Der gewinnt dann immer noch in
    // knapp 60 % der Fälle. +1/−1-Regel für den letzten Ansager geht vor.
    // Feiner (Dennis): Ist man nicht selbst Ausspieler und der Ausspieler
    // hat sichtbar eine ordentliche Karte (Zahlenkarte 8+ oder starke
    // Sonderkarte wie Wolke/Jongleur), ist der eigene Stich unwahr-
    // scheinlich – dann ebenfalls 0 statt der Standard-1.
    const forbidden = forbiddenBid(t);
    if (forbidden === 1) return 0;
    if (forbidden === 0) return 1;
    const visible = t.players.filter(o => o.seat !== seat && o.hand.length).map(o => CARDS[o.hand[0]]);
    const strongVisible = visible.some(c => c.kind === 'zauberer' || c.special === 'drache' || c.special === 'gestaltenwandler');
    const highCount = visible.filter(c => c.kind === 'suit' && c.value >= 12).length;
    if (level === 'lehrling' && rng() < 0.3) return forbidden === 0 ? 1 : 0; // Lehrling verschätzt sich
    if (strongVisible || highCount >= 2) return 0;
    if (seat !== t.leader) {
      const lead = t.players[t.leader] && t.players[t.leader].hand.length
        ? CARDS[t.players[t.leader].hand[0]] : null;
      const leadDecent = lead && ((lead.kind === 'suit' && lead.value >= 8)
        || lead.kind === 'zauberer'
        || ['drache','gestaltenwandler','wolke','jongleur'].includes(lead.special));
      if (leadDecent) return 0;
    }
    return round1WinProb(t, seat) < 0.10 ? 0 : 1;
  }
  let est;
  {
    est = estimateHand(t, p.hand, t.trump, seenCards(t, seat));
    // Konkurrenzdruck: Haben die bisherigen Ansager schon viel angesagt,
    // wird es enger; haben sie wenig angesagt, bleibt mehr übrig.
    // Konkurrenzdruck nur bei Standard-Ansage: verdeckt/geheim kennt der
    // Bot die fremden Ansagen nicht und darf sie nicht einrechnen.
    const done = bidModeOf(t) === 'offen' ? t.players.filter(x => x.bid !== null) : [];
    if (done.length) {
      const avg = done.reduce((s,x)=>s+x.bid,0) / done.length;
      const fair = cardsThisRound(t) / t.playerCount;
      est *= Math.max(0.8, Math.min(1.18, 1 - 0.1*(avg-fair)));
    }
    // Position: Letzter Ansager kennt alle Ansagen (+1/-1 beachten unten)
    if (level === 'bannkreis') {
      // Taktik: konservativ ansagen (lieber unter- als überbieten),
      // als Führender noch vorsichtiger, als Rückstand etwas mutiger.
      est -= 0.1;
      const scores = t.players.map(x=>x.score);
      if (p.score >= Math.max(...scores) && t.round > 2) est -= 0.12;
      else if (p.score <= Math.min(...scores) && t.round > 2) est += 0.12;
      // Flexibilität: Gaukler/Magier schützen die Hand vor Zwangslagen
      est += 0.05 * p.hand.filter(id=>['narr','zauberer'].includes(CARDS[id].kind)).length;
    }
    est += (rng()-0.5) * (level === 'lehrling' ? 2.2 : level === 'schatten' ? 0.45 : 0.15);
  }
  let best = 0, bestU = -Infinity;
  for (let n = 0; n <= cardsThisRound(t); n++) {
    if (n === forbiddenBid(t)) continue;
    const u = bidUtility(est, n, cardsThisRound(t)) + rng()*(level==='lehrling'?22:level==='schatten'?3.5:0.4);
    if (u > bestU) { bestU = u; best = n; }
  }
  return best;
}
// Kann diese (unbekannte) Karte unseren Zug schlagen? Grobe Prüfung.
function couldBeat(t, cand, myPlay, trump) {
  const c = cand;
  if (c.special==='bombe' || c.special==='nebel' || c.special==='bannkreis') return true; // Stich kaputt/zerstört
  const mine = CARDS[myPlay.cardId];
  if (mine.special==='drache') return c.special==='fee';
  if (c.special==='drache') return true;
  if (c.kind==='zauberer' || c.special==='gestaltenwandler') return !(mine.kind==='zauberer');
  if (mine.kind==='zauberer') return false;
  const ctx = { trump, einfarbig: !!t.einfarbig, trick: [...(t.trick || []), myPlay] };
  const led = ledSuit(t) || effectiveSuit(ctx, myPlay);
  // Bannkreis/Dieb/Bluttrinker ohne Trumpf zählen in der aufgespielten
  // Farbe; als erste Karte noch ohne Farbe, Wert zählt dagegen.
  let mySuit = effectiveSuit(ctx, myPlay);
  if (!mySuit && ['bannkreis','dieb','bluttrinker'].includes(mine.special)) mySuit = led || 'ohne-farbe';
  const myVal = mine.value || 0;
  // Einfarben-Fluch: Jede höhere Zahlenkarte schlägt unsere Zahlenkarte,
  // egal welche Farbe sie hat (gleiche Wertung wie trickResult).
  if (t.einfarbig && c.kind==='suit' && (mine.kind==='suit' || ['jongleur','wolke','bannkreis','dieb','bluttrinker'].includes(mine.special)))
    return c.value > myVal;
  if (c.kind==='suit' && trump && c.suit===trump)
    return !(mySuit===trump && myVal>c.value);
  if (c.kind==='suit' && led && c.suit===led)
    return mySuit!==trump && !(mySuit===led && myVal>c.value);
  if (c.kind==='suit' && mySuit==='ohne-farbe') return c.value > myVal;
  if (c.special==='jongleur' || c.special==='wolke') {
    const v = c.value;
    return !(mySuit===trump && myVal>v) && !(mySuit===led && myVal>v);
  }
  if (c.special==='dieb' || c.special==='bluttrinker') {
    const v = c.value; // 7 bzw. 8 in Trumpf, ohne Trumpf in aufgespielter Farbe
    if (trump) return !(mySuit===trump && myVal>v);
    return !(mySuit && mySuit===led && myVal>v);
  }
  return false;
}
function botPlay(t, seat, rng, level) {
  level = level || t.difficulty || 'schatten';
  const profi = level === 'bannkreis';
  const p = t.players[seat];
  const legal = legalCards(t, seat);
  const need = p.bid - p.tricks;
  const tricksLeft = p.hand.length; // inkl. aktuellem Stich
  const potValue = t.pot + 1;
  const seen = seenCards(t, seat);
  const unseen = unseenCards(t, seat);
  const remainingAfter = t.playerCount - t.trick.length - 1;
  // Alle Zugvarianten inkl. Farb-/Gestaltwahl
  const moves = [];
  for (const id of legal) {
    const c = CARDS[id];
    if (c.special==='jongleur' || c.special==='wolke')
      for (const s of SUITS) moves.push({ cardId:id, choice:s });
    else if (c.special==='farbwechsel')
      // Aktuelle Trumpffarbe ist gesperrt – Bots wählen nur andere Farben.
      for (const s of SUITS.filter(x => x !== t.trump)) moves.push({ cardId:id, choice:s });
    else if (c.special==='bannkreis' && !t.trump && !t.einfarbig && !ledSuit(t))
      // Ohne Trumpf und ohne angespielte Farbe wählt der Bot seine
      // stärkste Farbe selbst (alle vier als Varianten durchspielen).
      for (const s of SUITS) moves.push({ cardId:id, choice:s });
    else if (c.special==='gestaltenwandler') { moves.push({cardId:id,choice:'zauberer'}); moves.push({cardId:id,choice:'narr'}); }
    else moves.push({ cardId:id, choice:null });
  }
  if (level === 'lehrling' && rng() < 0.35) return moves[Math.floor(rng()*moves.length)];
  let best = moves[0], bestU = -Infinity;
  for (const move of moves) {
    const c = CARDS[move.cardId];
    const trumpAfter = c.special==='farbwechsel' ? move.choice : t.trump;
    const restHand = p.hand.filter(id => id !== move.cardId);
    // Stich simulieren, als wäre er jetzt zu Ende
    const sim = Object.assign({}, t, { trump: trumpAfter, trick: [...t.trick, { seat, cardId:move.cardId, choice:move.choice }] });
    const res = trickResult(sim);
    const iWinNow = res.winner === seat;
    const nobodyWins = res.winner === null;
    // Gewinnwahrscheinlichkeit unter Berücksichtigung der Spieler hinter uns
    let pWin = 0;
    if (iWinNow) {
      pWin = 1;
      if (remainingAfter > 0 && unseen.length) {
        const beaters = unseen.filter(u => couldBeat(t, u, move, trumpAfter)).length;
        const frac = beaters / unseen.length;
        for (let i = 1; i <= remainingAfter; i++) {
          const opp = t.players[(seat+i)%t.playerCount];
          const oppNeed = level === 'lehrling' ? 1 : estimatedNeed(t, seat, opp.seat);
          // Wer keine Stiche mehr braucht, sticht seltener zu (außer Bombe etc.)
          const willing = oppNeed > 0 ? 0.9 : 0.25;
          let has = 1 - Math.pow(1-frac, Math.max(1, opp.hand.length));
          if (profi) {
            const ledNow = ledSuit(t);
            const voids = (t.voidSuits && t.voidSuits[opp.seat]) || [];
            if (ledNow && voids.includes(ledNow) && oppNeed > 0) has = Math.min(0.95, has + 0.25); // Fehlfarbe: sticht eher mit Trumpf zu
            if (oppNeed <= 0) has *= 0.55; // will keinen Stich mehr: sticht selten zu
          }
          pWin *= 1 - willing*has;
        }
      }
    }
    // Zukunft: erwartete Stiche aus der Resthand (Runde 1: keine Hand-Info)
    const future = cardsThisRound(t)===1 ? 0 : estimateHand(t, restHand, trumpAfter, new Set([...seen, move.cardId]));
    const projected = p.tricks + pWin*potValue + Math.min(future, Math.max(0,tricksLeft-1));
    let u = bidUtility(projected, p.bid, Math.max(1,tricksLeft)) * 1.6;
    // Stich-Gewinner-Identität: Gegner zum Überstechen zwingen ist gut,
    // Gegner seinen benötigten Stich schenken ist schlecht.
    if (!iWinNow && !nobodyWins && res.winner !== null) {
      const w = t.players[res.winner];
      const wNeed = estimatedNeed(t, seat, w.seat);
      u += wNeed <= 0 ? 2.2 : -1.6;
      if (t.pot) u += wNeed <= 0 ? 1.5 : -2.5; // Pott an den Falschen = doppelt schlecht
    }
    if (nobodyWins) {
      // Bombe/Nebel: Stich (und ggf. Pott) verweigern
      if (need <= 0) u += 3 + (t.pot ? 2 : 0);
      else u -= 2;
      if (c.special==='nebel' && need > 0) {
        // Pott wächst – nur gut, wenn Resthand stark ist
        u += future >= 1 ? 1.2 : -1.5;
      }
      if (c.special==='bombe' && t.pot && need <= 0) u += 2;
    }
    // Sonderkarten-Sinn
    if (c.special==='dieb' && restHand.length) u += need>0 ? 1.6 : 0.4; // Tausch bringt bessere Karte
    if (c.special==='jongleur' && restHand.length) u += 0.7; // schwache Karte loswerden
    if (c.special==='wolke') u += iWinNow ? 1.2 : -0.8; // Gewinner darf Ansage anpassen
    if (c.special==='bannkreis') {
      const kills = t.trick.some(x => { const xc=CARDS[x.cardId]; return xc.kind==='zauberer'||xc.special==='drache'; });
      u += kills && need>0 ? 2.5 : (need>0 ? 0 : -1);
    }
    if (c.special==='umkehr') {
      const firstNarr = t.trick.find(x => CARDS[x.cardId].kind==='narr');
      if (firstNarr && firstNarr.seat !== seat) u += estimatedNeed(t, seat, firstNarr.seat) <= 0 ? 2 : -2;
      else u -= 0.5; // ohne Gaukler im Stich fast wertlos – nur Abwurf
    }
    if (c.special==='farbwechsel') {
      // Eigene starke Farbe als Trumpf ist schon in future enthalten;
      // kleiner Bonus, wenn es den laufenden Stich dreht.
      if (iWinNow && need>0) u += 1.5;
    }
    if (profi) {
      const totalBids = t.players.reduce((sum,x)=>sum+(knownBid(t,seat,x.seat) ?? cardsThisRound(t)/t.playerCount),0);
      const underbid = totalBids < cardsThisRound(t) - 0.5;
      // Aktueller Stichführer unter Druck: Wer seinen Stich noch braucht
      // (besonders der Gesamtführende), dem den Stich wegnehmen.
      if (t.trick.length && !iWinNow && !nobodyWins && res.winner !== null && res.winner !== seat) {
        const w = t.players[res.winner];
        const wNeed = estimatedNeed(t, seat, w.seat);
        const leaderScore = Math.max(...t.players.map(x=>x.score));
        if (wNeed > 0 && w.score >= leaderScore && t.round > 2) u -= 2.5; // Führenden nicht ans Ziel lassen
        if (wNeed > 0 && c.kind === 'zauberer') u += 1.8; // Magier gegen fremden hohen Trumpf
      }
      if (iWinNow && need > 0) {
        // Letzter, der noch einen Stich will: billiger Gewinn reicht
        const behindWant = t.players.filter(x=>x.seat!==seat && estimatedNeed(t,seat,x.seat)>0).length;
        if (!behindWant) u += 1.2;
      }
      if (!t.trick.length) {
        // Hohe Nicht-Trumpf früh ausspielen, solange alle bedienen müssen
        if (need > 0 && c.kind === 'suit' && c.suit !== t.trump && c.value >= 12 && tricksLeft > 2) u += 1.6;
        // Niedriger Trumpf als Anspiel zieht hohe Trümpfe heraus
        if (need > 0 && c.kind === 'suit' && c.suit === t.trump && c.value <= 5 && tricksLeft > 3
            && p.hand.some(id=>{const hc=CARDS[id];return hc.kind==='suit'&&hc.suit===t.trump&&hc.value>=11;})) u += 1.1;
        // Fehlfarbe früh schaffen: einzige Karte einer Farbe loswerden
        if (need <= 0 && c.kind === 'suit' && c.suit !== t.trump
            && p.hand.filter(id=>CARDS[id].kind==='suit'&&CARDS[id].suit===c.suit).length === 1) u += 1.0;
        // Magier/Gaukler nicht ohne Not anspielen (Gegner werfen Problemkarten ab)
        if (tricksLeft > 2 && (c.kind === 'zauberer')) u -= 1.6;
      }
      // Unterbiet-Runde: früh keine Stiche nehmen, andere zuerst ans Ziel lassen
      if (underbid && need <= 0 && iWinNow) u -= 2.0;
      // Endspiel: Magier+Gaukler als Versicherung für den letzten Stich sparen
      if (tricksLeft <= 3 && need === 1 && (c.kind === 'zauberer' || c.kind === 'narr')) u -= 1.4;
      if (tricksLeft === 1 && need === 1 && iWinNow) u += 3;
      if (tricksLeft === 1 && need <= 0 && !iWinNow) u += 3;
    }
    // Kartenkosten: Bei gleichem Ausgang die billigere Karte spielen,
    // Magier/Drache nicht für wertlose Stiche verballern.
    const cost = c.kind==='zauberer'||c.special==='drache' ? 6
      : c.special==='gestaltenwandler' ? 4
      : c.kind==='suit' ? c.value*0.22 + (c.suit===t.trump?1.2:0)
      : c.kind==='narr'||c.special==='fee' ? 0.1 : 1.5;
    u -= cost * (tricksLeft>1 ? 0.55 : 0.12);
    // Führen: Gaukler/Narr-Anspiel, wenn wir verlieren wollen, ist stark;
    // hohes Anspiel, wenn wir Stiche brauchen.
    if (!t.trick.length) {
      if (need<=0 && (c.kind==='narr'||c.special==='fee')) u += 2;
      if (need>0 && c.kind==='suit' && c.value>=12) u += 0.8;
    }
    u += rng()*(level==='lehrling' ? 16 : profi ? 0.12 : 1.7);
    if (u > bestU) { bestU = u; best = move; }
  }
  return best;
}
function botTrumpChoice(t, seat, rng) {
  const p = t.players[seat];
  const seen = seenCards(t, seat);
  let bestSuit = SUITS[0], bestEst = -Infinity;
  for (const s of SUITS) {
    const est = estimateHand(t, p.hand, s, seen)
      + p.hand.filter(id=>{const c=CARDS[id];return c.kind==='suit'&&c.suit===s;}).length*0.08;
    if (est > bestEst) { bestEst = est; bestSuit = s; }
  }
  if (t.pending.reason === 'werwolf') {
    const noneEst = estimateHand(t, p.hand, null, seen);
    // Kein Trumpf, wenn die Hand davon nicht schlechter wird (wenig eigene Farbe)
    if (noneEst >= bestEst - 0.1) return 'none';
  }
  return bestSuit;
}
function botWolkeDelta(t, seat) {
  const p = t.players[seat];
  const rest = p.hand.length;
  const future = estimateHand(t, p.hand, t.trump, seenCards(t, seat));
  const projected = p.tricks + Math.min(future, rest);
  const up = p.bid+1<=cardsThisRound(t) ? bidUtility(projected, p.bid+1, Math.max(1,rest)) : -Infinity;
  const down = p.bid-1>=0 ? bidUtility(projected, p.bid-1, Math.max(1,rest)) : -Infinity;
  return up >= down ? 1 : -1;
}
// Karte zum Abgeben (Jongleur/Dieb): schwache loswerden, aber dem Gegner
// keine Bombe in Form eines Magiers schenken.
function botGiveCard(t, seat) {
  const p = t.players[seat];
  const need = p.bid - p.tricks;
  let best = p.hand[0], bestScore = Infinity;
  for (const id of p.hand) {
    const c = CARDS[id];
    const rest = p.hand.filter(x=>x!==id);
    const future = estimateHand(t, rest, t.trump, seenCards(t, seat));
    const gift = c.kind==='zauberer'||c.special==='drache' ? 1.2
      : c.kind==='suit' ? c.value/22 + (c.suit===t.trump?0.35:0)
      : c.kind==='narr'||c.special==='fee' ? 0 : 0.35;
    // Wer verlieren muss, gibt auch gefährliche hohe Karten ab (trotz Geschenk)
    const danger = need<=0 ? (c.kind==='suit' ? c.value/14 + (c.suit===t.trump?0.6:0) : (c.kind==='zauberer'?1:0)) : 0;
    const score = future + gift*0.55 - danger*0.8;
    if (score < bestScore) { bestScore = score; best = id; }
  }
  return best;
}
function botStep(t, rng) { rng = resolveRng(t, rng);
  // Führt genau einen Bot-Schritt aus, wenn ein Bot dran ist. Rückgabe true, wenn getan.
  const styleOf = seat => t.players[seat].botStyle === 'old' ? 'old' : (t.players[seat].botDifficulty || t.difficulty || 'schatten');
  if (t.phase==='trumpChoice' && t.players[t.pending.seat].isBot) {
    const seat = t.pending.seat;
    if (styleOf(seat)==='old') {
      const p=t.players[seat]; const counts={};
      for (const h of p.hand){const c=CARDS[h]; if(c.kind==='suit')counts[c.suit]=(counts[c.suit]||0)+1;}
      chooseTrump(t, seat, SUITS.reduce((b,s)=>(counts[s]||0)>(counts[b]||0)?s:b,SUITS[0]), rng);
    } else chooseTrump(t, seat, botTrumpChoice(t, seat, rng), rng);
    return true;
  }
  if (t.phase==='bidding') {
    // Offen: nur wer dran ist. Verdeckt/geheim: irgendein Bot ohne Ansage.
    const bot = bidModeOf(t) === 'offen'
      ? (t.players[t.current].isBot ? t.players[t.current] : null)
      : t.players.find(p => p.isBot && p.bid === null);
    if (bot) {
      bid(t, bot.seat, styleOf(bot.seat)==='old' ? botBidOld(t,bot.seat,rng) : botBid(t,bot.seat,rng,styleOf(bot.seat)));
      return true;
    }
  }
  if (t.phase==='playing' && t.players[t.current].isBot) {
    const m = styleOf(t.current)==='old' ? botPlayOld(t,t.current,rng) : botPlay(t,t.current,rng,styleOf(t.current));
    playCard(t,t.current,m.cardId,m.choice,rng); return true;
  }
  if (t.phase==='diebChoice' && t.players[t.pending.seat].isBot) {
    const seat=t.pending.seat, p=t.players[seat];
    const targets=t.players.filter(x=>x.seat!==seat&&x.hand.length);
    let target, give;
    if (styleOf(seat)==='old') {
      target=targets[Math.floor(rng()*targets.length)];
      give=p.hand.slice().sort((a,b)=>(CARDS[a].value||0)-(CARDS[b].value||0))[0];
    } else if (styleOf(seat)==='lehrling' && rng() < 0.5) {
      target=targets[Math.floor(rng()*targets.length)];
      give=p.hand[Math.floor(rng()*p.hand.length)];
    } else {
      // Ziel: wer viel angesagt hat / stark wirkt, hat eher gute Karten
      target = targets.slice().sort((a,b)=>
        (estimatedNeed(t,seat,b.seat)+b.hand.length*0.15) - (estimatedNeed(t,seat,a.seat)+a.hand.length*0.15))[0];
      give = botGiveCard(t, seat);
    }
    diebSwap(t,seat,target.seat,give,rng); return true;
  }
  if (t.phase==='wolkeChoice' && t.players[t.pending.seat].isBot) {
    const seat=t.pending.seat, p=t.players[seat];
    const delta = styleOf(seat)==='old'
      ? (p.bid>=cardsThisRound(t)?-1 : p.bid<=0?1 : p.tricks>=p.bid?1:-1)
      : botWolkeDelta(t, seat);
    wolkeAdjust(t,seat,delta,rng); return true;
  }
  if (t.phase==='jongleurPass') {
    const bot=t.players.find(p=>p.isBot && !(p.seat in t.pending.choices));
    if (bot) {
      const give = styleOf(bot.seat)==='old'
        ? bot.hand.slice().sort((a,b)=>(CARDS[a].value||0)-(CARDS[b].value||0))[0]
        : botGiveCard(t, bot.seat);
      jongleurPass(t,bot.seat,give); return true;
    }
  }
  return false;
}
const EMOTES = [
  { id:'gl', icon:'🍀', text:'Viel Glück!' }, { id:'stark', icon:'💪', text:'Stark!' },
  { id:'aua', icon:'😖', text:'Aua!' }, { id:'haha', icon:'😂', text:'Haha!' },
  { id:'denk', icon:'🤔', text:'Hmm …' }, { id:'wow', icon:'😲', text:'Wow!' },
  { id:'drache', icon:'🐉', text:'Drache!' }, { id:'nebel', icon:'🌫️', text:'Nebel!' },
  { id:'prost', icon:'🍺', text:'Prost!' }, { id:'gg', icon:'🤝', text:'Gutes Spiel!' },
  { id:'knapp', icon:'😅', text:'Knapp!' }, { id:'rache', icon:'😈', text:'Rache!' },
];
function sendEmote(t, seat, emoteId, now = Date.now()) {
  const em = EMOTES.find(e=>e.id===emoteId);
  if (!em) throw new Error('Unbekanntes Emote.');
  t.emotes = t.emotes || [];
  const last = [...t.emotes].reverse().find(e=>e.seat===seat);
  if (last && now - last.at < 3000) throw new Error('Nicht so schnell – Emote-Pause.');
  t.emoteSeq = (t.emoteSeq || 0) + 1;
  const item = { id:t.emoteSeq, seat, emoteId:em.id, icon:em.icon, text:em.text, at:now };
  t.emotes.push(item);
  if (t.emotes.length > 30) t.emotes.splice(0, t.emotes.length-30);
  t.version++; return item;
}
// --- Ansicht für einen Spieler (Hände anderer bleiben geheim) ---
function viewFor(t, seat) {
  const forehead = cardsThisRound(t)===1 && !t.trumpFirstRound && (t.phase==='bidding'||t.phase==='trumpChoice');
  return {
    id:t.id, phase:t.phase, round:t.round, totalRounds:t.totalRounds, playerCount:t.playerCount,
    mode:t.mode, modeLabel:t.modeLabel, specials:t.specials, deckSize:t.deckSize,
    bidMode:bidModeOf(t), bidModeLabel:BID_MODES[bidModeOf(t)].label, plusMinus:plusMinusOf(t),
    tournament:!!t.tournament, einfarbig:!!t.einfarbig, grossmagier:!!t.grossmagier, trumpFirstRound:!!t.trumpFirstRound, difficulty:t.difficulty||'schatten', difficultyLabel:t.difficultyLabel||DIFFICULTIES[t.difficulty||'schatten'].label, tempo:t.tempo||'normal', tempoFactor:t.tempoFactor||1, announce:t.announce||'normal', announceFactor:t.announceFactor||1, tutorial:!!t.tutorial, cardsThisRound:cardsThisRound(t),
    dealer:t.dealer, leader:t.leader, current:t.current, trump:t.trump, trumpCard:t.trumpCard,
    pot:t.pot, version:t.version, mySeat:seat, paused:!!t.paused, pausedBy:t.pausedBy ?? null, forbiddenBid: seat===t.current?forbiddenBid(t):null,
    pending: t.pending ? { type:t.pending.type, seat:t.pending.seat ?? null, reason:t.pending.reason || null,
      choices: t.pending.choices ? Object.keys(t.pending.choices).map(Number) : undefined } : null,
    trick: t.trick, lastTrick:t.lastTrick, trickHistory:t.trickHistory || [], emotes:t.emotes || [],
    daily:!!t.daily, dailyDate:t.dailyDate || null, rematchId:t.rematchId || null, series:t.series || null,
    rankingAward: t.rankingAward || null, achievementAward:t.achievementAward || null, dailyAward:t.dailyAward || null, events:t.events.filter(ev=>ev.seat===null||ev.seat===seat), history:t.history,
    legal: seat!==null ? legalCards(t,seat) : [],
    players: t.players.map(p=>({
      seat:p.seat, name:p.name, isBot:p.isBot, isGuest:!!p.isGuest, claimed:p.claimed,
      avatar:p.avatar || null, avatarImg:p.avatarImg || '', title:p.title || '', color:p.color || '', cardBack:p.cardBack || 'standard',
      profileId: p.seat===seat ? (p.profileId || null) : null,
      // Verdeckt: fremde Ansagen erst nach dem Aufdecken. Geheim: erst am
      // Rundenende. Eigene Ansage sieht man immer.
      bid: knownBid(t, seat, p.seat), bidDone: p.bid !== null, tricks:p.tricks,
      score:p.score, handCount:p.hand.length,
      hand: p.seat===seat ? (forehead?[]:p.hand) : (forehead?p.hand:[]),
      foreheadHidden: p.seat===seat && forehead,
      // Stirn-Runde: NEU-Markierung würde die eigene verdeckte Karte verraten
      newCardId: p.seat===seat && !forehead ? p.newCardId : null,
    })),
  };
}
module.exports = { BOT_PROFILES, BOT_NAMES, AVATARS, PROFILE_TITLES, PROFILE_COLORS, CARD_BACKS, EMOTES, sendEmote, seedFromString, tableRng, normalizeProfile, cardsThisRound, SUITS, SUIT_LABEL, SPECIALS, SPECIAL_LABEL, MODES, BID_MODES, DIFFICULTIES, normalizeDifficulty, normalizePaceOptions, TEMPOS, ANNOUNCE_DURATIONS, normalizeBidMode, knownBid, buildDeck, normalizeMode, CARDS, cardLabel, createTable, joinTable, startGame, nextRound,
  chooseTrump, bid, forbiddenBid, legalCards, playCard, diebSwap, finishTrick, collectTrick, wolkeAdjust,
  jongleurPass, botStep, botBid, botPlay, estimateHand, round1WinProb, viewFor, trickResult, ACTION_DELAY };
