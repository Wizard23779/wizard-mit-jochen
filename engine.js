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
// Sonderkarten-Tutorial (Dennis): Lehrplan über 3 Runden ab Runde 5 –
// ALLE 14 Sonderkarten kommen dran, aber VERTEILT: pro Runde nur ein
// paar neue (5/5/4), in dieser Reihenfolge. Fluchweberin und
// Bluttrinker gehören sonst nur zur Eigenen Mischung – das Tutorial-
// Deck wird dafür auf 74 Karten erweitert (siehe createTable).
const TUT_SPECIAL_PLAN = ['nebel','dieb','jongleur','wolke','farbwechsel','umkehr',
  'bannkreis','gestaltenwandler','werwolf','bombe','drache','fee','fluchweberin','bluttrinker'];
const TUT_SPECIAL_CHUNKS = [5, 5, 4];
const SPECIAL_LABEL = { drache:'Weltenfresser', fee:'Irrlicht', bombe:'Riss', werwolf:'Mondbestie', jongleur:'Klingentänzer', wolke:'Sturmwirbel', gestaltenwandler:'Doppelgänger', bannkreis:'Bannkreis', umkehr:'Umkehr', farbwechsel:'Farbwechsel', nebel:'Nebel', dieb:'Dieb', fluchweberin:'Fluchweberin', bluttrinker:'Bluttrinker' };
// Bots mit Fantasy-Namen und eigenen Avataren (Kartenmotive).
// Großer Pool im Dark-Fantasy-Stil (Dennis): Bei jedem Spiel werden
// die Bot-Profile per Tisch-Zufall neu gezogen – keine doppelten
// Namen an einem Tisch, innerhalb eines Spiels bleibt der Name fix.
// Bots tragen KEINE Zusatztitel (Dennis): angezeigt wird überall
// nur der reine Name – Titel gibt es nur für echte Spieler-Profile.
const BOT_PROFILES = [
  { name:'Tharok', avatar:'sonder-werwolf', color:'#7a9cc6' },
  { name:'Morgana', avatar:'sonder-fee', color:'#b48ce0' },
  { name:'Fenris', avatar:'rot-05', color:'#e0664f' },
  { name:'Lilith', avatar:'sonder-fluchweberin', color:'#8fd0a8' },
  { name:'Kael', avatar:'sonder-dieb', color:'#e6c877' },
  { name:'Vesper', avatar:'blau-narr', color:'#7a9cc6' },
  { name:'Morvain', avatar:'sonder-drache', color:'#e0664f' },
  { name:'Ravenna', avatar:'gruen-narr', color:'#8fd0a8' },
  { name:'Korvath', avatar:'sonder-bannkreis', color:'#b48ce0' },
  { name:'Selene', avatar:'blau-zauberer', color:'#7a9cc6' },
  { name:'Vargrim', avatar:'gelb-05', color:'#e6c877' },
  { name:'Mirela', avatar:'sonder-nebel', color:'#b48ce0' },
  { name:'Orin', avatar:'rot-zauberer', color:'#e0664f' },
  { name:'Thessa', avatar:'gruen-zauberer', color:'#8fd0a8' },
  { name:'Alaric', avatar:'sonder-gestaltenwandler', color:'#e6c877' },
  { name:'Nyx', avatar:'blau-13', color:'#7a9cc6' },
  { name:'Dorian', avatar:'sonder-umkehr', color:'#b48ce0' },
  { name:'Isolde', avatar:'gelb-zauberer', color:'#e6c877' },
  { name:'Sylas', avatar:'sonder-jongleur', color:'#e0664f' },
  { name:'Runa', avatar:'rot-13', color:'#e0664f' },
  { name:'Velkan', avatar:'sonder-bombe', color:'#e6c877' },
  { name:'Morrigan', avatar:'gruen-13', color:'#8fd0a8' },
  { name:'Ansgar', avatar:'gelb-13', color:'#e6c877' },
  { name:'Odric', avatar:'blau-05', color:'#7a9cc6' },
  { name:'Ysolde', avatar:'rot-narr', color:'#e0664f' },
  { name:'Garrick', avatar:'sonder-farbwechsel', color:'#b48ce0' },
  { name:'Vanya', avatar:'sonder-wolke', color:'#7a9cc6' },
  { name:'Bram', avatar:'gruen-05', color:'#8fd0a8' },
  { name:'Elowen', avatar:'gelb-narr', color:'#e6c877' },
  { name:'Kaspar', avatar:'sonder-bluttrinker', color:'#e0664f' },
  { name:'Wulfric', avatar:'gruen-07', color:'#8fd0a8' },
  { name:'Tamina', avatar:'blau-07', color:'#7a9cc6' },
];
const BOT_NAMES = BOT_PROFILES.map(b => b.name);
// Zieht `count` verschiedene Bot-Profile aus dem Pool (Fisher-Yates
// mit der übergebenen Zufallsquelle): wechselnde Besetzung je Spiel,
// nie zweimal derselbe Name an einem Tisch.
function pickBotProfiles(count, rng) {
  const rand = typeof rng === 'function' ? rng : Math.random;
  const pool = BOT_PROFILES.slice();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.max(0, count));
}
// Wählbare Avatare (vorhandene Kartenmotive, rund zugeschnitten) + Titel/Farben.
const AVATARS = ['rot-zauberer','blau-zauberer','gruen-zauberer','gelb-zauberer',
  'rot-narr','blau-narr','gruen-narr','gelb-narr','sonder-drache','sonder-fee',
  'sonder-werwolf','sonder-dieb','sonder-jongleur','sonder-gestaltenwandler',
  'sonder-bannkreis','sonder-umkehr','sonder-fluchweberin','sonder-bluttrinker',
  'rot-13','blau-13','gruen-13','gelb-13'];
const PROFILE_TITLES = ['Schattenwanderer','Bannkreis-Novize','Stichjäger','Nebelkind',
  'Trumpfflüsterer','Gauklerfreund','Magierjäger','Nachteule','Kartenhexe','Dunkler Recke',
  'Erster Sieger','Präzisionsmagier','Rissmeister','Weltenfressertöter','Bannbrecher','Tagesheld','Turniermeister',
  'Feuerlauf','Unaufhaltsamer','Schattensturm','Pechvogel','Grabwanderer','Untoter','Schattenkönig',
  'Herr der Schatten','Menschenjäger','Duellmeister','Meisterbrecher','Großmagier-Schreck',
  'Ansage-Orakel','Schicksalsleser','Stammgast','Burgherr',
  // Login-Challenge-Titel: nur über die Login-Challenge freischaltbar
  // (3 Tage in Folge mit Profil eingeloggt, siehe ranking.js).
  'Treuer Schatten'];
const CARD_BACKS = ['standard','drache','fee','werwolf','bannkreis','phoenix','leviathan','baumriese','riesenadler',
  // Wochen-Challenge-Belohnungen (v129): nur über die Wochen-Challenge
  // freischaltbar (alle 7 Tages-Challenges einer Woche schaffen).
  'mondphasen','sternenrunen','drachenauge'];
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
  schatten: { label:'Aufsteiger', desc:'Sehr leichte Bots – gut für Anfänger' },
  bannkreis: { label:'Bannkreis-Meister', desc:'Bots zählen Karten und setzen dich unter Druck' },
  erzmagier: { label:'Erzmagier', desc:'Bots simulieren jeden Zug per Monte-Carlo durch' },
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
// Eigener Zufallsstrom NUR fürs Austeilen geseedeter Spiele:
// Er wird ausschließlich von nextRound() gezogen. Bot-Profile,
// Bot-Entscheidungen und Simulationen laufen über tableRng() und
// können die Kartenfolge dadurch weder verschieben noch
// zurücksetzen – innerhalb des Spiels zieht jede Runde neue Werte
// aus dem fortlaufenden Strom (keine Runde wiederholt die Austeilung
// einer anderen). Die Tages-Challenge nutzt bewusst KEINEN Seed mehr
// (Dennis, 31.12.2026: jeder Spieler eigene zufällige Kartenfolge);
// der Mechanismus bleibt für ausdrücklich geseedete Tische bestehen.
function dealRng(t) {
  if (!t || !t.seed) return Math.random;
  if (!t.dealRngState) t.dealRngState = seedFromString(String(t.seed) + '|karten') || 1;
  return () => { t.dealRngState = (t.dealRngState + 0x6D2B79F5) >>> 0; let x = t.dealRngState;
    x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}
function resolveRng(t, rng) { return rng || tableRng(t); }
let tableSeq = 0;
// Leerer Sitzplatz in der Form, wie createTable ihn anlegt. Wird auch
// gebraucht, wenn der Gastgeber in der Lobby die Spielerzahl ändert
// (updateLobbySettings): neue Plätze anhängen bzw. Plätze neu ordnen,
// ohne dass beigetretene Spieler ihre Daten verlieren.
function blankPlayer(seat) {
  return {
    seat, joinedSeq: null, name: `Spieler ${seat + 1}`,
    profileId: null, isGuest: false,
    avatar: null, avatarImg: '', title: '', color: '', cardBack: 'standard',
    stats: { exactRounds:0, maxExactBid:0, exactZero:0, bombeLast:false, bannVsDrache:false, feeVsDrache:false, umkehrWin:false, nebelPotWin:false },
    isBot: false, claimed: false, ready: false, token: null, tokens: [],
    away: false, awayProfileId: null, awayGuest: false,
    hand: [], bid: null, tricks: 0, score: 0, newCardId: null };
}
// --- Tages-Challenge: rotierende Varianten (Dennis) ---
// Statt jeden Tag dieselbe feste Konfiguration (4 Spieler, Großes
// Ritual, 8 Runden, Aufsteiger) rotiert die Challenge deterministisch
// nach dem Berlin-Datum durch diesen Pool: Paket, Spielerzahl, Runden,
// Bot-Stärke und gelegentlich ein Modus-Twist wechseln täglich –
// gleicher Tag = gleiche Variante für alle Spieler (deterministisch
// aus dem Datum). Die Kartenfolge ist davon getrennt und pro Spieler
// zufällig (kein Datums-Seed, siehe server.js).
const DAILY_VARIANTS = [
  { key:'klassik', title:'Der Klassiker', mode:'dennis', playerCount:4, totalRounds:8, difficulty:'schatten' },
  { key:'grunddeck', title:'Grunddeck pur', mode:'basis', playerCount:4, totalRounds:10, difficulty:'schatten' },
  { key:'pakt-zu-dritt', title:'Schattenpakt zu dritt', mode:'jubilaeum', playerCount:3, totalRounds:12, difficulty:'bannkreis' },
  { key:'ritual-zu-sechst', title:'Großes Ritual zu sechst', mode:'dennis', playerCount:6, totalRounds:10, difficulty:'schatten' },
  { key:'einfarben', title:'Einfarben-Fluch', mode:'dennis', playerCount:4, totalRounds:8, difficulty:'schatten', einfarbig:true },
  { key:'grossmagier', title:'Großmagier-Runde', mode:'dennis', playerCount:5, totalRounds:8, difficulty:'bannkreis', grossmagier:true },
  { key:'nebel', title:'Im Nebel angesagt', mode:'jubilaeum', playerCount:4, totalRounds:8, difficulty:'schatten', bidMode:'verdeckt' },
  { key:'schweigen', title:'Schweigegelübde', mode:'dennis', playerCount:4, totalRounds:10, difficulty:'bannkreis', bidMode:'geheim' },
  { key:'turnier', title:'Schatten-Turnier', mode:'basis', playerCount:4, rounds:'turnier', difficulty:'schatten' },
  { key:'trumpfstart', title:'Trumpf von Anfang an', mode:'dennis', playerCount:5, totalRounds:10, difficulty:'schatten', trumpFirstRound:true },
  { key:'mischung', title:'Wilde Mischung', mode:'custom', specials:['drache','fee','bombe','dieb','farbwechsel'], playerCount:4, totalRounds:8, difficulty:'lehrling' },
  { key:'kurz', title:'Kurz & knackig', mode:'dennis', playerCount:3, totalRounds:5, difficulty:'bannkreis' },
];
function dailyVariant(dateKey) {
  const idx = seedFromString('shadowtrick-daily-' + String(dateKey || '')) % DAILY_VARIANTS.length;
  const v = DAILY_VARIANTS[idx];
  const mode = normalizeMode(v);
  const diff = normalizeDifficulty(v);
  const bid = normalizeBidMode(v);
  const twists = [];
  if (v.einfarbig) twists.push('Einfarben-Fluch');
  if (v.grossmagier) twists.push('Großmagier-Modus');
  if (v.trumpFirstRound) twists.push('Runde 1 mit Trumpf');
  if (v.rounds === 'turnier') twists.push('Schatten-Turnier-Leiter');
  const parts = [mode.modeLabel, `${v.playerCount} Spieler`,
    v.rounds === 'turnier' ? 'Turnier-Leiter' : `${v.totalRounds} Runden`,
    `${diff.difficultyLabel}-Bots`];
  if (bid.bidMode !== 'offen') parts.push(bid.bidModeLabel);
  parts.push(...twists);
  return { index: idx, key: v.key, title: v.title,
    mode: v.mode, specials: mode.specials, modeLabel: mode.modeLabel,
    playerCount: v.playerCount,
    totalRounds: v.rounds === 'turnier' ? null : v.totalRounds,
    rounds: v.rounds || null,
    difficulty: diff.difficulty, difficultyLabel: diff.difficultyLabel,
    bidMode: bid.bidMode, bidModeLabel: bid.bidModeLabel,
    einfarbig: !!v.einfarbig, grossmagier: !!v.grossmagier,
    trumpFirstRound: !!v.trumpFirstRound, twists,
    description: parts.join(' · ') };
}
function createTable(opts = {}) {
  const tutorialSpecial = opts.tutorialSpecial === true;
  const tutorial = opts.tutorial === true || tutorialSpecial;
  const daily = opts.daily === true;
  // Tages-Challenge: Die Tages-Variante (dailySpec vom Server, siehe
  // dailyVariant) bestimmt Spielerzahl, Stärke, Runden und Twists.
  // Ohne dailySpec gilt die alte feste Konfiguration (4/8/Aufsteiger).
  const ds = daily && opts.dailySpec && typeof opts.dailySpec === 'object' ? opts.dailySpec : null;
  const playerCount = tutorial ? 4
    : daily ? Math.min(6, Math.max(3, (ds && ds.playerCount) || 4))
    : Math.min(6, Math.max(3, opts.playerCount || 4));
  const modeInfo = normalizeMode(tutorialSpecial ? { ...opts, mode: 'dennis' } : opts);
  // Sonderkarten-Tutorial: Deck wie eine Eigene Mischung mit ALLEN 14
  // Sonderkarten – Großes Ritual (72) plus Fluchweberin und
  // Bluttrinker = 74 Karten, damit auch die beiden drankommen (Dennis).
  const { mode, modeLabel } = modeInfo;
  const specials = tutorialSpecial ? [...SPECIALS] : modeInfo.specials;
  const deckSize = tutorialSpecial ? 60 + SPECIALS.length : modeInfo.deckSize;
  const { bidMode, bidModeLabel, plusMinus } = normalizeBidMode(opts);
  const { difficulty, difficultyLabel } = normalizeDifficulty(tutorial ? { difficulty:'lehrling' } : daily ? { difficulty: ds && DIFFICULTIES[ds.difficulty] ? ds.difficulty : 'schatten' } : opts);
  const { tempo, tempoFactor, announce, announceFactor } = normalizePaceOptions(opts);
  // Runden (Dennis): Standard nach Spielerzahl (3:20, 4:15, 5:12, 6:10),
  // schnell 5/8, Schatten-Turnier 10 Runden mit höherer Kartenzahl.
  // Nie mehr, als das Deck hergibt.
  const fullRounds = Math.floor(deckSize / playerCount);
  const standardRounds = Math.min({3:20,4:15,5:12,6:10}[playerCount] || fullRounds, fullRounds);
  const tournament = opts.rounds === 'turnier' || opts.tournament === true || !!(ds && ds.rounds === 'turnier');
  const wanted = tutorialSpecial ? 3 : tutorial ? 3 : daily ? (tournament ? 10 : (ds && Number.isInteger(ds.totalRounds) ? ds.totalRounds : 8)) : tournament ? 10 : (Number.isInteger(opts.totalRounds) ? opts.totalRounds : [5, 8].includes(opts.rounds) ? opts.rounds : standardRounds);
  const totalRounds = Math.min(wanted, fullRounds);
  // Schatten-Turnier: 2,3,…,11 Karten; wenn das Deck zu sechst nicht reicht
  // (Basis 60), Staffel 1,…,10.
  const tournamentStart = tournament ? Math.max(1, Math.min(2, fullRounds - 9)) : 1;
  // Twists (Einfarben-Fluch/Großmagier) kommen bei der Tages-Challenge
  // nur aus der Tages-Variante, sonst aus den Erstell-Optionen.
  const einfarbig = daily ? !!(ds && ds.einfarbig) : opts.einfarbig === true;
  const grossmagier = daily ? !!(ds && ds.grossmagier) : opts.grossmagier === true;
  // Option „Runde 1 mit Trumpf“: Runde 1 läuft wie jede andere Runde
  // (Trumpfkarte aufgedeckt, eigene Karte sichtbar). Tutorial bleibt
  // immer beim Standard (verdeckte Karte); bei der Tages-Challenge
  // entscheidet die Tages-Variante (Twist „Runde 1 mit Trumpf“).
  const trumpFirstRound = tutorial ? false
    : daily ? !!(ds && ds.trumpFirstRound)
    : opts.trumpFirstRound === true;
  const t = {
    id: opts.id || ('t' + (++tableSeq) + Math.random().toString(36).slice(2,8)),
    playerCount, totalRounds, mode, modeLabel, specials, deckSize, bidMode, bidModeLabel, plusMinus, tournament, tournamentStart, einfarbig, grossmagier, trumpFirstRound, difficulty, difficultyLabel, tempo, tempoFactor, announce, announceFactor, tutorial, tutorialSpecial,
    // Sonderkarten-Tutorial: startet bei Runde 5 (5 Karten, dann 6–7);
    // Lehrplan-Fortschritt als Arrays (JSON-sicher für den Tisch-Speicher).
    startRound: tutorialSpecial ? 5 : 1, tutSpecPlayed: [], tutSpecDealt: [], tutInfoSeq: 0,
    dev: opts.dev === true, phase:'lobby', round:0, dealer:-1, leader:0, current:0,
    trump:null, trumpCard:null, trumpViaFarbwechsel:false, farbTrumpBefore:null, deck:[], trick:[], pot:0,
    lastTrick:null, events:[], eventSeq:0, history:[], trickHistory:[], emotes:[], emoteSeq:0,
    daily, dailyDate: daily ? String(opts.dailyDate || '') : null, seed: opts.seed ? String(opts.seed) : null, rngState: opts.seed ? seedFromString(opts.seed) : null,
    dealRngState: opts.seed ? (seedFromString(String(opts.seed) + '|karten') || 1) : null,
    rematchId:null, series: opts.series && typeof opts.series === 'object' ? opts.series
      : (opts.seriesGames > 1 ? { games: Math.min(5, Math.max(2, opts.seriesGames|0)), current:1, scores:{}, names:{}, finished:false, winner:null } : null),
    pending:null, version:0, paused:false, pausedBy:null, potWolke:false,
    // Lobby-Führung: hostSeat = Sitz des Gastgebers (Start-Recht +
    // Kennzeichnung). Wandert bei Verlassen nach Beitrittsreihenfolge
    // weiter (joinedSeq: Ersteller 0, dann 1, 2, … je Beitritt).
    hostSeat: 0, joinSeq: 1,
    players: Array.from({length:playerCount}, (_,i)=>{
      const p = blankPlayer(i);
      if (i === 0) {
        const prof = normalizeProfile(opts.profile, opts.hostName||'Spieler 1');
        p.joinedSeq = 0;
        p.name = prof.name; p.profileId = prof.profileId; p.isGuest = !!prof.guest;
        p.avatar = prof.avatar; p.avatarImg = prof.avatarImg; p.title = prof.title; p.color = prof.color; p.cardBack = prof.cardBack;
        p.claimed = true; p.token = opts.hostToken || null;
        p.tokens = opts.hostToken ? [opts.hostToken] : [];
      }
      return p; }),
  };
  return t;
}
// Einstellungen einer BESTEHENDEN Lobby nachträglich ändern (Dennis):
// Der Gastgeber geht aus der Lobby zurück ins Erstellen-Menü und darf
// dort Kartenset, Runden, Ansage-Modus und Optionen anpassen – die
// beigetretenen Spieler bleiben am Tisch, niemand fliegt raus. Nur in
// der Wartephase (phase 'lobby'); Sitzplätze und Beitritte (Tokens,
// joinedSeq, Profile) bleiben unangetastet. Spielerzahl darf wachsen
// (neue leere Plätze) oder schrumpfen (nur leere Plätze fallen weg;
// sitzt ein beigetretener Spieler jenseits der neuen Zahl, rücken die
// belegten Plätze in Beitrittsreihenfolge zusammen – Tokens finden
// ihren Spieler weiterhin, nur die Sitznummer ändert sich).
function updateLobbySettings(t, opts = {}) {
  if (!t || t.phase !== 'lobby') throw new Error('Einstellungen lassen sich nur in der Lobby ändern.');
  const newCount = Math.min(6, Math.max(3, opts.playerCount || t.playerCount));
  if (newCount !== t.playerCount) {
    const claimed = t.players.filter(p => p.claimed);
    if (claimed.length > newCount)
      throw new Error(`Es sind schon ${claimed.length} Spieler am Tisch – weniger Plätze gehen nicht.`);
    const hostPlayer = t.players[t.hostSeat ?? 0];
    const claimedBeyond = claimed.some(p => p.seat >= newCount);
    if (claimedBeyond) {
      const key = x => (x.joinedSeq === null || x.joinedSeq === undefined) ? 1000 + x.seat : x.joinedSeq;
      const ordered = [...claimed].sort((a, b) => key(a) - key(b));
      const players = ordered.map((p, i) => { p.seat = i; return p; });
      for (let i = players.length; i < newCount; i++) players.push(blankPlayer(i));
      t.players = players;
      if (hostPlayer && hostPlayer.claimed) t.hostSeat = hostPlayer.seat;
    } else if (newCount > t.playerCount) {
      for (let i = t.playerCount; i < newCount; i++) t.players.push(blankPlayer(i));
    } else {
      t.players.length = newCount; // nur leere Plätze am Ende fallen weg
    }
    t.playerCount = newCount;
  }
  const { mode, modeLabel, specials, deckSize } = normalizeMode(opts);
  const { bidMode, bidModeLabel, plusMinus } = normalizeBidMode(opts);
  const { difficulty, difficultyLabel } = normalizeDifficulty(opts);
  const { tempo, tempoFactor, announce, announceFactor } = normalizePaceOptions(opts);
  // Runden wie beim Erstellen: Standard nach Spielerzahl, schnell 5/8,
  // Schatten-Turnier 10 – nie mehr, als das (neue) Deck hergibt.
  const fullRounds = Math.floor(deckSize / t.playerCount);
  const standardRounds = Math.min({3:20,4:15,5:12,6:10}[t.playerCount], fullRounds);
  const tournament = opts.rounds === 'turnier' || opts.tournament === true;
  const wanted = tournament ? 10 : (Number.isInteger(opts.totalRounds) ? opts.totalRounds : [5, 8].includes(opts.rounds) ? opts.rounds : standardRounds);
  const totalRounds = Math.min(wanted, fullRounds);
  const tournamentStart = tournament ? Math.max(1, Math.min(2, fullRounds - 9)) : 1;
  Object.assign(t, { mode, modeLabel, specials, deckSize, bidMode, bidModeLabel, plusMinus,
    difficulty, difficultyLabel, tempo, tempoFactor, announce, announceFactor,
    totalRounds, tournament, tournamentStart,
    einfarbig: opts.einfarbig === true, grossmagier: opts.grossmagier === true,
    trumpFirstRound: opts.trumpFirstRound === true });
  t.series = opts.seriesGames > 1
    ? { games: Math.min(5, Math.max(2, opts.seriesGames|0)), current: 1, scores: {}, names: {}, finished: false, winner: null }
    : null;
  // Bereit-System (Dennis): Ändert der Gastgeber die Einstellungen,
  // müssen die Gäste erneut „Bereit“ drücken – alle Status zurück.
  for (const p of t.players)
    if (p.claimed && !p.isBot && p.seat !== (t.hostSeat ?? 0)) p.ready = false;
  t.version++;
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
  p.claimed = true;
  p.ready = false; // Bereit-System: Jeder neue Gast startet als „nicht bereit“
  if (t.joinSeq === undefined || t.joinSeq === null) t.joinSeq = 1;
  p.joinedSeq = t.joinSeq++;
  p.name = prof.name || `Spieler ${p.seat+1}`;
  p.profileId = prof.profileId; p.isGuest = !!prof.guest; p.avatar = prof.avatar; p.avatarImg = prof.avatarImg; p.title = prof.title; p.color = prof.color; p.cardBack = prof.cardBack;
  p.token = token; p.tokens = [token];
  t.version++;
  return p;
}
// Bewusstes Verlassen (Dennis): In der Lobby wird der Platz komplett
// frei; in einem laufenden Spiel übernimmt ein Bot den Platz (Name
// bleibt, Profil-ID weg – keine Wertung für den Aussteiger) und der
// Zugang wird tot gelegt: Wer freiwillig geht, ist endgültig raus,
// kein Wiedereinstieg in diese Partie (Dennis-Korrektur zu v129).
// Wiedereinstieg gibt es nur bei Verbindungsverlust/App-Schließen
// OHNE bewusstes Verlassen – dann bleibt der Platz unangetastet.
// War der Aussteiger Gastgeber, rutscht die Führung nach
// Beitrittsreihenfolge nach vorne: Der am frühesten beigetretene
// verbliebene Mensch wird neuer Gastgeber (Ersteller geht → Nr. 2
// führt, dann Nr. 3, …).
function leaveTable(t, seat, opts = {}) {
  const p = t.players[seat];
  if (!p || !p.claimed || p.isBot) return false;
  const wasHost = (t.hostSeat ?? 0) === seat;
  if (t.phase === 'lobby') {
    p.claimed = false; p.isBot = false; p.isGuest = false; p.ready = false;
    p.profileId = null; p.token = null; p.tokens = []; p.joinedSeq = null;
    p.away = false; p.awayProfileId = null; p.awayGuest = false;
    p.name = `Spieler ${seat + 1}`; p.avatar = null; p.avatarImg = ''; p.title = ''; p.color = ''; p.cardBack = 'standard';
    p.hand = []; p.bid = null; p.tricks = 0; p.score = 0; p.newCardId = null;
  } else {
    p.isBot = true; p.profileId = null; p.isGuest = false;
    p.away = false; p.awayProfileId = null; p.awayGuest = false;
    p.token = null; p.tokens = [];
  }
  if (wasHost) {
    const key = x => (x.joinedSeq === null || x.joinedSeq === undefined) ? 1000 + x.seat : x.joinedSeq;
    const next = t.players
      .filter(x => x.claimed && !x.isBot)
      .sort((a, b) => key(a) - key(b))[0];
    if (next) {
      t.hostSeat = next.seat;
      emit(t, `⭐ ${next.name} ist jetzt Gastgeber.`, null, false);
    }
  }
  t.version++;
  return true;
}
function startGame(t, rng) { rng = resolveRng(t, rng);
  if (t.phase !== 'lobby') throw new Error('Spiel läuft schon.');
  // Bot-Besetzung aus dem großen Pool ziehen (wechselt je Spiel,
  // keine Dopplung am Tisch, Name bleibt fürs ganze Spiel fix).
  const picks = pickBotProfiles(t.players.filter(p => !p.claimed).length, rng);
  let bi = 0;
  for (const p of t.players) if (!p.claimed) { const bp = picks[bi++] || { name:`Bot ${p.seat}`, avatar:'sonder-nebel', color:'#b8a888' };
    p.isBot = true; p.isGuest = false; p.claimed = true; p.name = bp.name; p.avatar = bp.avatar; p.title = bp.title || ''; p.color = bp.color; p.profileId = null; }
  t.round = 0; t.dealer = -1; t.lastTrick = null; // nur ganz am Spielanfang gibt es noch keinen Stich
  nextRound(t, rng);
}
function cardsThisRound(t) {
  return t.tournament ? (t.tournamentStart || 1) + t.round - 1 : (t.startRound || 1) + t.round - 1;
}
// Sonderkarten-Tutorial: vermerkte Präsentation einer Sonderkarte
// (ausgespielt oder – Mondbestie – beim Tausch vor der Ansage gezeigt).
function tutSpecMarkPlayed(t, special) {
  t.tutSpecPlayed = t.tutSpecPlayed || [];
  if (!t.tutSpecPlayed.includes(special)) t.tutSpecPlayed.push(special);
}
// Erklär-Pause des Sonderkarten-Tutorials: Das Spiel bleibt in der
// Phase „tutInfo“ stehen, bis der (menschliche) Spieler per tutAck
// bestätigt. `next` sagt, wie es danach weitergeht ('advance' = normal
// weiter im Stich, 'dieb' = Dieb-Tausch steht noch aus,
// 'trumpChoice' = Mondbestie-Tausch geschehen, Trumpfwahl folgt).
function tutInfoPause(t, special, cardId, seat, next) {
  t.tutInfoSeq = (t.tutInfoSeq || 0) + 1;
  t.phase = 'tutInfo';
  t.pending = { type:'tutInfo', special, cardId, seat, next, seq: t.tutInfoSeq };
  t.version++;
}
// Gesteuerte Austeilung im Sonderkarten-Tutorial: Die nächsten
// Lehrplan-Karten (höchstens das Runden-Kontingent, in der letzten
// Runde der ganze Rest) werden gezielt in die Hände getauscht –
// frische Karten rotieren über alle Spieler (Mensch inkl.), schon
// einmal ausgeteilte, aber nicht gespielte Karten gehen an Bots,
// damit sie garantiert noch drankommen. Damit die Verteilung nicht
// vom Zufall gesprengt wird, werden alle anderen (noch nicht
// präsentierten) Sonderkarten vorher aus den Händen in den
// Reststapel verbannt – in den Händen landen nur Lehrplan-Karten
// dieser Runde und schon bekannte Sonderkarten.
function applyTutSpecialDeal(t) {
  const played = new Set(t.tutSpecPlayed || []);
  const queue = TUT_SPECIAL_PLAN.filter(s => !played.has(s));
  const size = t.round >= t.totalRounds ? queue.length
    : Math.min(TUT_SPECIAL_CHUNKS[t.round - 1] || 3, queue.length);
  const chunk = queue.slice(0, size);
  const allowed = new Set([...chunk, ...played]);
  for (const p of t.players) {
    for (let i = 0; i < p.hand.length; i++) {
      const c = CARDS[p.hand[i]];
      if (c.kind === 'special' && !allowed.has(c.special)) {
        const di = t.deck.findIndex(id => CARDS[id].kind !== 'special');
        if (di < 0) break;
        const swapCard = t.deck[di];
        t.deck[di] = p.hand[i];
        p.hand[i] = swapCard;
      }
    }
  }
  if (!chunk.length) return;
  const dealtBefore = new Set(t.tutSpecDealt || []);
  const botSeats = t.players.filter(p => p.isBot).map(p => p.seat);
  const allSeats = t.players.map(p => p.seat);
  let rot = (t.round - 1) % allSeats.length, bi = 0;
  const plainOf = p => p.hand.find(id => CARDS[id].kind === 'suit');
  for (const sp of chunk) {
    const cardId = 'sonder-' + sp;
    const targetSeat = (dealtBefore.has(sp) && botSeats.length)
      ? botSeats[bi++ % botSeats.length]
      : allSeats[rot++ % allSeats.length];
    const target = t.players[targetSeat];
    if (!target.hand.includes(cardId)) {
      const plain = plainOf(target);
      const holder = t.players.find(p => p.seat !== targetSeat && p.hand.includes(cardId));
      if (holder && plain) {
        holder.hand = holder.hand.filter(id => id !== cardId);
        holder.hand.push(plain);
        target.hand = target.hand.filter(id => id !== plain);
        target.hand.push(cardId);
      } else {
        const di = t.deck.indexOf(cardId);
        if (di >= 0 && plain) {
          t.deck[di] = plain;
          target.hand = target.hand.filter(id => id !== plain);
          target.hand.push(cardId);
        }
      }
    }
    dealtBefore.add(sp);
  }
  t.tutSpecDealt = [...dealtBefore];
}
function nextRound(t, rng) { rng = resolveRng(t, rng);
  t.round++; t.dealer = (t.dealer + 1) % t.playerCount;
  t.leader = (t.dealer + 1) % t.playerCount; t.current = t.leader;
  // lastTrick NICHT zurücksetzen: Der letzte Stich der Vorrunde bleibt in
  // der Letzter-Stich-Ansicht sichtbar, bis in dieser Runde einer gespielt ist.
  t.trick = []; t.pot = 0; t.werwolfDone = false; t.pending = null; t.trumpViaFarbwechsel = false; t.farbTrumpBefore = null;
  t.playedCards = []; t.voidSuits = {}; // öffentliche Info: gespielte Karten + abgeleitete Fehlfarben
  // Geseedete Spiele: Das Austeilen zieht aus dem eigenen,
  // fortlaufenden Karten-Strom (dealRng) – unabhängig davon, wie
  // viele Zufallswerte Bots/Simulationen seit der letzten Runde
  // verbraucht haben. Ungeseedete Spiele (auch die Tages-Challenge)
  // bleiben wie bisher zufällig.
  const deck = shuffle(buildDeck(t.specials).map(c=>c.id), t.seed ? dealRng(t) : rng);
  for (const p of t.players) { p.hand = []; p.bid = null; p.tricks = 0; p.newCardId = null; }
  for (let i=0;i<cardsThisRound(t);i++) for (const p of t.players) p.hand.push(deck.pop());
  t.deck = deck;
  // Sonderkarten-Tutorial: Lehrplan-Karten dieser Runde gezielt in die
  // Hände steuern (vor der Trumpfkarte, damit keine Lehrplan-Karte als
  // Trumpfkarte endet, statt gespielt zu werden).
  if (t.tutorialSpecial) applyTutSpecialDeal(t);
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
      emit(t, `Mondbestie! ${holder.name} bestimmt den Trumpf.`, 'sonder-werwolf', true, 6000, 0, true);
      if (t.tutorialSpecial) { // Erklär-Pause beim Tausch, Trumpfwahl erst nach „Verstanden“
        tutSpecMarkPlayed(t, 'werwolf');
        tutInfoPause(t, 'werwolf', 'sonder-werwolf', holder.seat, 'trumpChoice');
        t.current = holder.seat; return;
      }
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
      emit(t, `Mondbestie! ${holder.name} bestimmt den Trumpf.`, 'sonder-werwolf', true, 6000, 0, true);
    } else {
      emit(t, `Mondbestie! ${holder.name} nimmt ${cardLabel(CARDS[taken])} und bestimmt den Trumpf.`, taken, true, 6000, 0, true);
      // Private Info nur für den Besitzer, welche Karte neu auf seiner Hand ist.
      emit(t, `Mondbestie! Du nimmst ${cardLabel(CARDS[taken])} – sie ist auf deiner Hand als NEU markiert.`, taken, false, 5400, 0, false, holder.seat);
    }
    if (t.tutorialSpecial) { // Erklär-Pause beim Tausch, Trumpfwahl erst nach „Verstanden“
      tutSpecMarkPlayed(t, 'werwolf');
      tutInfoPause(t, 'werwolf', 'sonder-werwolf', holder.seat, 'trumpChoice');
      t.current = holder.seat; return;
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
      emit(t, `Kein Trumpf in dieser Runde.`, t.trumpCard, false, 4500, 0, true);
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
      emit(t, 'Ansagen aufgedeckt!', null, true, 6000);
    else if (bidModeOf(t) === 'geheim')
      emit(t, 'Alle haben angesagt – Ansagen bleiben geheim.', null, false, 4500);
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
  const plays = t.trick || [];
  // Dennis-Regel: Eröffnet ein MAGIER den Stich (auch ein Doppelgänger,
  // der als Magier gespielt wird), bleibt der ganze Stich farbfrei –
  // keine danach gespielte Zahlenkarte setzt eine Bedienfarbe und
  // niemand muss bedienen. (Ein Gaukler als erste Karte ist dagegen
  // KEINE Ausnahme: Da bestimmt weiter die nächste Zahlenkarte die
  // Farbe. Ein Magier, der nicht eröffnet, ändert nichts.)
  const first = plays[0];
  if (first) {
    const fc = CARDS[first.cardId];
    if (fc && (fc.kind === 'zauberer'
      || (fc.special === 'gestaltenwandler' && first.choice === 'zauberer')))
      return null;
  }
  for (const play of plays) {
    const c = CARDS[play.cardId];
    // Riss/Nebel sind farblos: Sie setzen keine Farbe und löschen eine
    // schon angespielte Farbe NICHT (Dennis-Regel): Gelb angespielt →
    // Riss → für alle Folgenden muss weiter Gelb bedient werden.
    if (c.special === 'bombe' || c.special === 'nebel') continue;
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
// Effektiver Trumpf einer Stich-Konstellation (für Bot-Bewertungen):
// Ein Farbwechsel setzt den Trumpf nur, wenn KEIN Bannkreis im selben
// Stich liegt – der Bannkreis löscht auch den Farbwechsel aus, sein
// Trumpfwechsel gilt dann nicht (Dennis-Regel, 31.12.2026). prevTrump
// ist der Trumpf von vor dem Farbwechsel dieses Stichs (falls dessen
// Wechsel im echten Spiel schon angewendet wurde).
function farbTrumpForTrick(baseTrump, plays, prevTrump) {
  const fw = plays.find(p => CARDS[p.cardId].special === 'farbwechsel');
  if (!fw) return baseTrump;
  if (plays.some(p => CARDS[p.cardId].special === 'bannkreis'))
    return prevTrump != null ? prevTrump : baseTrump;
  return fw.choice || baseTrump;
}
function playStrength(t, play, idx) {
  const c = CARDS[play.cardId];
  const bann = t.trick.some(p => CARDS[p.cardId].special === 'bannkreis');
  // Bannkreis löscht ALLE anderen Sonderkarten aus – auch den
  // Farbwechsel, keine Ausnahme (Dennis-Regel, 31.12.2026). Und er
  // löscht auch den RISS aus (Dennis, 31.12.2026): Ein Riss im
  // Bannkreis-Stich ist wirkungslos, der Stich wird normal gewertet.
  // Nur OHNE Bannkreis gilt: Im Riss-Stich sind alle anderen
  // Sonderkarten-Effekte erstickt (Dennis, 31.12.2026).
  const destroyed = bann && c.special !== 'bannkreis' &&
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
  return 1; // Farbwechsel (ohne Bannkreis im Stich), Werwolf, Bombe, Nebel (falls nicht ausgelöst)
}
// Höchste Karte nach normaler Wertung (ohne Bombe/Nebel-Auslöser).
// Für den Bombe-Fall: Wer ohne die Bombe gewonnen hätte, spielt als Nächster aus.
function winningPlay(t, plays, rissStich = false) {
  const bann = plays.some(p => CARDS[p.cardId].special === 'bannkreis');
  const has = s => plays.some(p => CARDS[p.cardId].special === s);
  // Riss-Stich (Dennis, 31.12.2026): keine Sonderkarten-Effekte – die
  // Bannkreis-Auslöschung ist unterdrückt (Umkehr-/Irrlicht-Wertung
  // läuft wie ohne Bannkreis), die Fluchweberin verflucht nichts.
  const bannGate = bann && !rissStich;
  if (!bannGate && has('umkehr')) {
    const narr = plays.find(p => { const c=CARDS[p.cardId]; return c.kind==='narr' || (c.special==='gestaltenwandler' && p.choice==='narr'); });
    if (narr) return { play:narr, reason:'umkehr' };
  }
  if (!bannGate && has('drache') && has('fee') && !t.grossmagier) {
    return { play: plays.find(p => CARDS[p.cardId].special === 'fee'), reason:'fee' };
  }
  if (!bannGate && !rissStich && has('fluchweberin')) {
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
  if (has('bombe') && !bann) {
    // Riss: Niemand bekommt den Stich. Ausnahme Bannkreis: Liegt ein
    // Bannkreis im Stich, ist der Riss von ihm AUSGELÖSCHT (Dennis,
    // 31.12.2026) – dann läuft die normale Wertung unten, der Riss
    // zählt wie jede ausgelöschte Sonderkarte nichts. Der ohne
    // Bombe/Nebel höchste Spieler (inkl. Umkehr/Fee-gegen-
    // Drache/Magier/Trumpf) spielt als Nächster aus.
    const wb = winningPlay(t, t.trick.filter(p => !['bombe','nebel'].includes(CARDS[p.cardId].special)), true);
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
  // Sonderkarten-Tutorial: Jede gespielte Sonderkarte löst danach die
  // Erklär-Pause aus (siehe tutInfoPause) – vermerkt wird sie sofort.
  const tutPause = !!(t.tutorialSpecial && c.kind === 'special');
  if (tutPause) tutSpecMarkPlayed(t, c.special);
  // Liegt schon ein Bannkreis im Stich, ist die gerade gespielte
  // Sonderkarte ausgelöscht (Dennis, 31.12.2026): Ihre Wirkungs-
  // Ansagen werden durch den Auslösch-Hinweis ersetzt.
  const bannDown = t.trick.some(x => x.cardId !== cardId && CARDS[x.cardId].special === 'bannkreis');
  // Sofort-Effekte / Ansagen
  if (c.special === 'farbwechsel') {
    // Bannkreis-Regel (Dennis, 31.12.2026): Liegt schon ein Bannkreis
    // im selben Stich, löscht er auch den Farbwechsel aus – der
    // Trumpfwechsel gilt nicht. Kommt der Bannkreis erst später in
    // diesen Stich, nimmt er den Wechsel dort zurück (siehe unten);
    // dafür wird der Trumpf von vor dem Wechsel gemerkt.
    // Dasselbe gilt mit einem Riss im Stich: Im Riss-Stich gelten
    // keine Sonderkarten-Effekte, auch kein Trumpfwechsel.
    if (t.trick.some(x => CARDS[x.cardId].special === 'bannkreis')) {
      emit(t, `Farbwechsel! ${p.name} spielt den Farbwechsel – der Bannkreis löscht ihn aus, der Trumpf bleibt.`, cardId, false, 5400, ACTION_DELAY);
    } else if (t.trick.some(x => CARDS[x.cardId].special === 'bombe')) {
      emit(t, `Farbwechsel! ${p.name} spielt den Farbwechsel – der Riss erstickt seine Wirkung, der Trumpf bleibt.`, cardId, false, 5400, ACTION_DELAY);
    } else {
      if (!t.farbTrumpBefore) t.farbTrumpBefore = { trump: t.trump, via: t.trumpViaFarbwechsel };
      t.trump = choice; t.trumpViaFarbwechsel = true;
      emit(t, `Farbwechsel! ${p.name} macht ${SUIT_LABEL[choice]} zum Trumpf.`, cardId, false, 5400, ACTION_DELAY);
    }
  } else if (c.special === 'bannkreis') {
    // Ein Farbwechsel desselben Stichs wird mit ausgelöscht: Sein
    // bereits angewendeter Trumpfwechsel wird zurückgenommen, der
    // Trumpf ist wieder wie vor dem Farbwechsel.
    if (t.farbTrumpBefore && t.trick.some(x => CARDS[x.cardId].special === 'farbwechsel')) {
      t.trump = t.farbTrumpBefore.trump; t.trumpViaFarbwechsel = t.farbTrumpBefore.via;
    }
    const dead = t.trick.filter(x=>x.cardId!==cardId && (CARDS[x.cardId].kind==='special'||CARDS[x.cardId].kind==='zauberer'))
      .map(x=>CARDS[x.cardId].name);
    const choiceText = choice ? ` Zählt als 3 in ${SUIT_LABEL[choice]}.` : '';
    emit(t, dead.length ? `Bannkreis! ${p.name} zerstört: ${dead.join(', ')}.${choiceText}`
      : choice ? `Bannkreis! ${p.name} wählt ${SUIT_LABEL[choice]}.${choiceText}`
      : `Bannkreis! ${p.name} spielt die ${trumpValueText(t, 3)}.`, cardId, false, 5400, ACTION_DELAY);
  }
  else if (c.special === 'bombe') {
    if (t.trick.some(x => x.cardId !== cardId && CARDS[x.cardId].special === 'bannkreis')) {
      // Bannkreis liegt schon: Er löscht den Riss aus (Dennis,
      // 31.12.2026) – keine Wirkung, keine Riss-Ansage, der Stich
      // wird normal gewertet.
      emit(t, `Riss! ${p.name} spielt den Riss – der Bannkreis löscht ihn aus.`, cardId, false, 5400, ACTION_DELAY);
    } else {
      // Der Riss erstickt auch einen schon gespielten Farbwechsel
      // dieses Stichs: Dessen Trumpfwechsel wird zurückgenommen
      // (Trumpf wie davor – wie beim Bannkreis).
      if (t.farbTrumpBefore && t.trick.some(x => CARDS[x.cardId].special === 'farbwechsel')) {
        t.trump = t.farbTrumpBefore.trump; t.trumpViaFarbwechsel = t.farbTrumpBefore.via;
      }
      emit(t, `Riss! ${p.name} reißt den Stich ins Nichts.`, cardId, false, 5400, ACTION_DELAY);
    }
  }
  else if (c.special === 'nebel') emit(t, bannDown ? `Nebel! ${p.name} spielt den Nebel – der Bannkreis löscht ihn aus.` : `Nebel! Der Stich bleibt liegen.`, cardId, false, 5400, ACTION_DELAY);
  else if (c.special === 'umkehr') emit(t, bannDown ? `Umkehr! ${p.name} spielt die Umkehr – der Bannkreis löscht sie aus.` : `Umkehr! Erster Gaukler sticht alles.`, cardId, false, 5400, ACTION_DELAY);
  else if (c.special === 'gestaltenwandler') emit(t, `Doppelgänger! ${p.name} spielt ihn als ${choice==='zauberer'?'Magier':'Gaukler'}.`, cardId, false, 5400, ACTION_DELAY);
  else if (c.special === 'jongleur') emit(t, `Klingentänzer! ${p.name} spielt 7½ in ${SUIT_LABEL[choice]}.`, cardId, false, 5400, ACTION_DELAY);
  else if (c.special === 'wolke') emit(t, `Sturmwirbel! ${p.name} spielt 9½ in ${SUIT_LABEL[choice]}.`, cardId, false, 5400, ACTION_DELAY);
  else if (c.special === 'fluchweberin') emit(t, bannDown ? `Fluchweberin! ${p.name} spielt die Fluchweberin – der Bannkreis löscht sie aus.` : `Fluchweberin! Niedrigste Zahlenkarte gewinnt.`, cardId, false, 5400, ACTION_DELAY);
  else if (c.special === 'bluttrinker') emit(t, `Bluttrinker! ${p.name} spielt die ${trumpValueText(t, 8)}.`, cardId, false, 5400, ACTION_DELAY);
  else if (c.special === 'dieb') {
    const canSwap = p.hand.length > 0 && t.players.some(x => x.seat !== seat && x.hand.length > 0);
    // Bannkreis liegt schon: Der Dieb ist ausgelöscht – kein Tausch,
    // keine Wirkung (Dennis, 31.12.2026).
    if (t.trick.some(x => CARDS[x.cardId].special === 'bannkreis'))
      emit(t, `Dieb! ${p.name} spielt die ${trumpValueText(t, 7)} – der Bannkreis löscht ihn aus, kein Tausch.`, cardId, false, 5400, ACTION_DELAY);
    // Riss im Stich: keine Sonderkarten-Effekte – auch kein Tausch.
    else if (t.trick.some(x => CARDS[x.cardId].special === 'bombe'))
      emit(t, `Dieb! ${p.name} spielt die ${trumpValueText(t, 7)} – der Riss erstickt den Tausch.`, cardId, false, 5400, ACTION_DELAY);
    else if (!canSwap) emit(t, `Dieb! ${p.name} spielt die ${trumpValueText(t, 7)} – niemand zum Tauschen da.`, cardId, false, 5400, ACTION_DELAY);
    else {
      emit(t, `Dieb! ${p.name} spielt die ${trumpValueText(t, 7)} und tauscht.`, cardId, false, 5400, ACTION_DELAY);
      // Erst erklären, dann tauschen: Die Erklär-Pause kommt VOR der
      // Tausch-Auswahl, der Tausch bleibt dabei verdeckt wie immer.
      if (tutPause) { tutInfoPause(t, 'dieb', cardId, seat, 'dieb'); return; }
      t.phase = 'diebChoice'; t.pending = { type:'dieb', seat }; t.version++; return;
    }
  }
  if (tutPause) { tutInfoPause(t, c.special, cardId, seat, 'advance'); return; }
  advanceAfterPlay(t, rng);
}
function advanceAfterPlay(t, rng) {
  if (t.trick.length >= t.playerCount) {
    // Stich ist voll, aber noch NICHT ausgewertet: erst liegt er eine Pause
    // lang komplett auf dem Tisch (Phase trickPause), dann ruft der Server
    // finishTrick() auf – erst dann Gewinner-Ansage und Einsammeln.
    t.phase = 'trickPause'; t.pending = { type:'trickPause' };
    t.lastTrick = { plays:[...t.trick], winner:null, reason:null, cardId:null, pot:t.pot, round:t.round, trump:t.trump };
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
  // Tausch ist VERDECKT (Dennis): Öffentlich ist nur der Vorgang selbst –
  // kein Kartenname, keine Karten-ID im Event, sonst sähe jeder, welche
  // Karte der Dieb bekommen (= das Ziel abgegeben) hat. Welche Karte die
  // beiden Beteiligten jeweils erhalten haben, erfährt nur jeder selbst
  // (private Ansage wie beim Klingentänzer-Weitergeben).
  const group = 'dieb-' + (t.eventSeq + 1);
  emit(t, `Dieb! ${p.name} tauscht mit ${target.name}.`, null, false, 5400, 0, false, null, group);
  emit(t, `Dieb! Du bekommst ${cardLabel(CARDS[got])} von ${target.name}.`, got, false, 5400, 0, false, seat, group);
  emit(t, `Dieb! ${p.name} gibt dir ${cardLabel(CARDS[giveCardId])}.`, giveCardId, false, 5400, 0, false, targetSeat, group);
  t.phase = 'playing'; t.pending = null;
  advanceAfterPlay(t, rng);
}
// Sonderkarten-Tutorial: Der (menschliche) Spieler bestätigt die
// Erklärung zur gerade gespielten Sonderkarte – erst dann läuft das
// Spiel weiter (Stich, Dieb-Tausch oder Mondbestie-Trumpfwahl).
function tutAck(t, seat) {
  if (!t.tutorialSpecial || t.phase !== 'tutInfo' || !t.pending || t.pending.type !== 'tutInfo')
    throw new Error('Keine Erklärung offen.');
  const actor = t.players[seat];
  if (!actor || actor.isBot) throw new Error('Nur der Spieler bestätigt die Erklärung.');
  const { next, seat: actorSeat } = t.pending;
  t.pending = null;
  if (next === 'dieb') { t.phase = 'diebChoice'; t.pending = { type:'dieb', seat: actorSeat }; }
  else if (next === 'trumpChoice') { t.phase = 'trumpChoice'; t.pending = { type:'trumpChoice', seat: actorSeat, reason:'werwolf' }; t.current = actorSeat; }
  else { t.phase = 'playing'; advanceAfterPlay(t); }
  t.version++;
  return true;
}
function finishTrick(t) {
  if (t.phase !== 'trickPause') throw new Error('Stich ist noch nicht fertig gespielt.');
  const res = trickResult(t);
  t.phase = 'trickEnd'; t.pending = { type:'trickEnd', result:res };
  t.lastTrick = { plays:[...t.trick], winner:res.winner, reason:res.reason, cardId:res.cardId||null, leader:res.leader ?? res.winner, pot:t.pot, round:t.round, trump:t.trump };
  (t.trickHistory || (t.trickHistory = [])).push({ round:t.round, plays:t.trick.map(x=>({...x})), winner:res.winner, trump:t.trump,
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
    const extra = t.pot ? ' samt Nebel-Pott' : '';
    emit(t, `${w.name} holt den Stich${extra}.`, res.cardId, true, 4200);
  } else if (res.reason === 'bombe') emit(t, `Riss! Niemand bekommt den Stich.`, 'sonder-bombe', true, 4200);
  else if (res.reason === 'nebel') emit(t, `Nebel! Der Stich bleibt liegen.`, 'sonder-nebel', true, 4200);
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
    // Bluttrinker-Regel (Dennis, 31.12.2026): Absaugen geht nur,
    // wenn der Gewinner VOR diesem Stich schon mindestens einen
    // Stich hatte – ist der gewonnene Stich sein erster, passiert
    // nichts. Darum den Stand VOR dem Gutschreiben festhalten.
    const winnerHadTrick = t.players[res.winner].tricks > 0;
    t.players[res.winner].tricks += 1 + t.pot; t.pot = 0; t.leader = res.winner;
    const blut = t.trick.find(p=>CARDS[p.cardId].special==='bluttrinker');
    if (blut && !bann && blut.seat !== res.winner && winnerHadTrick) {
      // Bluttrinker saugt einen Stich vom Gewinner ab.
      t.players[res.winner].tricks -= 1;
      t.players[blut.seat].tricks += 1;
      emit(t, `Bluttrinker! ${t.players[blut.seat].name} saugt ${t.players[res.winner].name} einen Stich ab.`, 'sonder-bluttrinker', false, 5400, ACTION_DELAY);
    }
    wolkeDue = (wolke && !bann) || t.potWolke; t.potWolke = false;
  }
  else if (res.reason === 'nebel') { t.pot += 1; if (wolke && !bann) t.potWolke = true; t.leader = res.leader ?? t.leader; } // höchster Spieler ohne Nebel spielt aus
  else { // Riss: höchster Spieler ohne Riss spielt aus. Ein schon
    // liegender Nebel-Pott VERFLIEGT dabei (Dennis, 31.12.2026) –
    // er wird nicht mitgenommen und nicht später vergeben.
    t.pot = 0; t.potWolke = false; t.leader = res.leader ?? t.leader; }
  t.trick = []; t.pending = null; t.farbTrumpBefore = null;
  const cardsLeft = t.players.some(p=>p.hand.length>0);
  if (wolkeDue) {
    t.phase='wolkeChoice'; t.pending={type:'wolke', seat:res.winner};
    t.afterWolke = { jongleur: !!jongleur && !bann, cardsLeft };
    emit(t, `Sturmwirbel-Stich an ${t.players[res.winner].name} – Ansage um 1 ändern!`, 'sonder-wolke', false, 5400, ACTION_DELAY);
    t.version++; return;
  }
  // Riss-Stich: kein Klingentänzer-Weitergeben (keine Sonderkarten-Effekte).
  afterTrickEffects(t, !!jongleur && !bann && res.reason !== 'bombe', cardsLeft, rng);
}
function wolkeAdjust(t, seat, delta, rng) {
  if (t.phase !== 'wolkeChoice' || t.pending.seat !== seat) throw new Error('Kein Sturmwirbel offen.');
  if (![1,-1].includes(delta)) throw new Error('Nur +1 oder −1.');
  const p = t.players[seat];
  if (p.bid + delta < 0 || p.bid + delta > cardsThisRound(t)) throw new Error('Ansage kann nicht weiter in diese Richtung.');
  p.bid += delta;
  if (bidModeOf(t) === 'geheim') {
    // Geheime Ansage nicht über den Sturmwirbel verraten (Dennis):
    // öffentlich nur „passt seine Ansage an“ – keine Zahl, keine
    // Richtung. Neuer Wert nur privat für den Spieler selbst.
    emit(t, `${p.name} passt seine Ansage an.`, 'sonder-wolke');
    emit(t, `Du änderst deine Ansage um ${delta>0?'+1':'−1'} auf ${p.bid}.`, 'sonder-wolke', false, 5400, 0, false, seat);
  } else {
    emit(t, `${p.name} ändert seine Ansage um ${delta>0?'+1':'−1'} auf ${p.bid}.`, 'sonder-wolke');
  }
  const { jongleur, cardsLeft } = t.afterWolke || {};
  t.pending = null;
  afterTrickEffects(t, jongleur, cardsLeft, rng);
}
function afterTrickEffects(t, jongleur, cardsLeft, rng) {
  if (jongleur && cardsLeft) {
    t.phase = 'jongleurPass'; t.pending = { type:'jongleur', choices:{} };
    emit(t, 'Klingentänzer! Alle geben eine Karte nach links.', 'sonder-jongleur', false, 5400, ACTION_DELAY);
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
    return { seat:p.seat, name:p.name, isBot:!!p.isBot, isGuest:!!p.isGuest, aiResident:p.aiResident || null, bid:p.bid, tricks:p.tricks, points:pts, score:p.score };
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
// estimateHandParts liefert zusätzlich die Gewinn-Wahrscheinlichkeit jeder
// einzelnen Karte – daraus baut der Bannkreis-Meister eine echte
// Stich-Verteilung (Poisson-Binomial) statt nur mit dem Mittelwert zu rechnen.
function estimateHandParts(t, hand, trump, seen) {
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
  const probs = [];
  // Kalibrierung (Offline-Simulation, 210 Partien, 4 Spieler, Aufsteiger-
  // Spielweise): echte Stich-Gewinnraten je Karte statt Bauchwerte.
  // Wichtigste Korrekturen: Hohe Trümpfe gewinnen viel seltener als das
  // alte Modell dachte (Trumpf-13: 0,58 statt 0,87 – Magier/Bannkreis/
  // Zwangslagen), mittlere und niedrige Karten öfter (sie gewinnen spät,
  // wenn die hohen raus sind). Doppelgänger 0,62 statt 0,82, Bannkreis
  // 0,63 statt 0,50, Umkehr ~0 (sie krönt den ersten Gaukler eines
  // anderen, gewinnt selbst praktisch nie).
  for (const id of hand) {
    const c = CARDS[id];
    let p = 0;
    if (c.special==='drache') p = t.grossmagier ? 0.75 : (unseenSpecial('fee') ? 0.89 : 0.95);
    else if (c.kind==='zauberer') p = (t.grossmagier ? 0.92 : 0.89) - 0.02*Math.min(3, unseenKind('zauberer'));
    else if (c.special==='gestaltenwandler') p = 0.60;
    else if (c.special==='bannkreis') p = trump ? 0.58 : 0.45;
    else if (c.special==='dieb') p = trump ? 0.47 : 0.42;
    else if (c.special==='bluttrinker') p = trump ? 0.62 : 0.52;
    else if (c.special==='fluchweberin') p = 0.3;
    else if (c.special==='wolke') p = 0.45;
    else if (c.special==='jongleur') p = 0.35;
    else if (c.special==='farbwechsel') {
      // Direkter Stich ~0 (zählt wie Gaukler) – der Wert liegt im
      // Trumpfwechsel für die übrige Hand, grob über die stärkste Farbe.
      const best = Math.max(0, ...SUITS.map(s => hand.filter(h=>{const hc=CARDS[h];return hc.kind==='suit'&&hc.suit===s&&hc.value>=9;}).length));
      p = Math.min(0.45, 0.05 + 0.13*best);
    }
    else if (c.special==='umkehr') p = 0.03;
    else if (c.kind==='suit' && c.suit===trump) {
      const higher = higherUnseen(c.suit, c.value);
      // Empirisch: 0,64 bei keinem höheren Trumpf, flacher Abfall –
      // auch niedrige Trümpfe stechen noch in ~15 % der Fälle ein.
      p = 0.12 + 0.52*Math.exp(-0.28*higher) - 0.02*Math.min(3, unseenKind('zauberer'));
      if (trumpCount >= 3 && c.value >= 6) p += 0.05; // lange Trumpffarbe
    }
    else if (c.kind==='suit') {
      if (t.einfarbig) {
        // Einfarben-Fluch: JEDE höhere Zahlenkarte schlägt, Farbe egal.
        const higherAll = unseen.filter(u => u.kind==='suit' && u.value > c.value).length;
        p = Math.max(0.02, Math.min(0.9, 0.88 - 0.038*higherAll - 0.03*Math.min(3, unseenKind('zauberer'))));
      } else {
        const higher = higherUnseen(c.suit, c.value);
        // Empirisch (4 Spieler): 13 → ~0,44, 10/11 → ~0,27, 7–9 → ~0,14,
        // 1–6 → ~0,05. Exponentialkurve über die Zahl höherer Karten.
        p = 0.46*Math.exp(-0.24*higher);
        // Trumpf-Gefahr relativ zum Referenzpunkt (4 Spieler, ~9 Trümpfe
        // draußen = Faktor 1): mehr Spieler/Trümpfe draußen = gefährlicher.
        const danger = Math.max(0.6, Math.min(1.2,
          (1 - 0.055*(n-1) - 0.008*Math.max(0, trumpUnseen-6)) / 0.811));
        p *= danger;
        if ((suitCount[c.suit]||0) >= 3 && c.value >= 10) p += 0.05; // Farbe lang = Trumpf draußen
        // Farb-Erschöpfung: Sind von der Farbe kaum noch Karten draußen,
        // sind Gegner eher fehlfarbig und stechen mit Trumpf ein.
        const suitLeft = unseen.filter(u => u.kind==='suit' && u.suit===c.suit).length;
        p *= 0.85 + 0.15*Math.min(1, suitLeft/10);
      }
    }
    // narr, fee, bombe, nebel, werwolf: kein eigener Stich (Verteidigung)
    probs.push(Math.max(0, Math.min(0.98, p)));
  }
  // Fehlfarben + Trumpf auf der Hand = zusätzliche Einstech-Chancen
  // (Bonus, wird anteilig auf die Trumpfkarten verteilt, damit die
  // Verteilung stimmt). Nur noch klein: Die kalibrierten Trumpf-Raten
  // enthalten das durchschnittliche Einstechen bereits – ein großer
  // Bonus würde doppelt zählen (gemessen: Gesamt sonst +5 % zu hoch).
  let bonus = 0;
  if (trump && trumpCount) bonus = Math.min(0.3, 0.07*voids*Math.min(3,trumpCount));
  // Kalibrierung nach Spielerzahl (Simulation): bei 3 Spielern gewinnt
  // jede Karte öfter, bei 6 Spielern seltener als die Rohschätzung sagt.
  // Faktor 0,955 = gemessene Restabweichung der kalibrierten Raten.
  const scale = 0.955 * Math.pow(4 / n, 0.38);
  const sum = probs.reduce((s,x)=>s+x,0);
  const total = Math.min(hand.length, (sum + bonus) * scale);
  // Wahrscheinlichkeiten so nachskalieren, dass ihre Summe (plus Bonus-
  // Anteil) genau die kalibrierte Gesamt-Erwartung ergibt.
  const scaled = probs.map(x => x * scale);
  const bonusScaled = bonus * scale;
  if (bonusScaled > 0) {
    const weights = sum > 0 ? probs : hand.map(id => (CARDS[id].kind==='suit' && CARDS[id].suit===trump) ? 1 : 0);
    const wSum = weights.reduce((s,x)=>s+x,0) || 1;
    for (let i = 0; i < scaled.length; i++) scaled[i] += bonusScaled * (weights[i] / wSum);
  }
  return { probs: scaled.map(x => Math.max(0, Math.min(0.98, x))), bonus: bonusScaled, total };
}
function estimateHand(t, hand, trump, seen) {
  return estimateHandParts(t, hand, trump, seen).total;
}
// Poisson-Binomial-Verteilung: Wahrscheinlichkeit für genau k Stiche,
// wenn jede Karte unabhängig mit ihrer eigenen Wahrscheinlichkeit gewinnt.
// (Unabhängigkeit ist eine Näherung – Stiche konkurrieren –, aber deutlich
// besser als die Normal-Näherung um den Mittelwert.)
function poissonBinomial(probs) {
  let dist = [1];
  for (const p of probs) {
    const next = new Array(dist.length + 1).fill(0);
    for (let k = 0; k < dist.length; k++) {
      next[k] += dist[k] * (1 - p);
      next[k + 1] += dist[k] * p;
    }
    dist = next;
  }
  return dist;
}
function roundScore(total, bid) {
  return total === bid ? 20 + 10 * total : -10 * Math.abs(total - bid);
}
// Meister-Verteilung: Wahrscheinlichkeiten von 0,5 weg schärfen
// (sichere Karten sicherer, hoffnungslose hoffnungsloser). Die echte
// Stich-Verteilung einer Hand ist enger als die Unabhängigkeits-
// Näherung – mit der rohen Verteilung überbietet die EV-Maximierung
// systematisch (gemessen: Ansage-Bias −0,13, nur ~50 % exakt).
function sharpenDist(probs, factor) {
  const f = factor || 1.3;
  return poissonBinomial(probs.map(p => Math.max(0.005, Math.min(0.99, 0.5 + (p - 0.5) * f))));
}
// Erwarteter Runden-Punktwert aus einer Stich-Verteilung.
function expectedScoreFromDist(dist, currentTricks, bid) {
  let ev = 0;
  for (let k = 0; k < dist.length; k++) ev += dist[k] * roundScore(currentTricks + k, bid);
  return ev;
}
// Wahrscheinlichkeit, dass ein Gegner mit `draws` unbekannten Karten
// mindestens eine von `good` Schlagkarten aus `total` unbekannten Karten
// auf der Hand hat (hypergeometrisch – berücksichtigt, dass ein Teil des
// Decks gar nicht ausgeteilt ist).
function probAtLeastOne(total, good, draws) {
  if (good <= 0 || draws <= 0) return 0;
  if (good >= total) return 1;
  let pNone = 1;
  const bad = total - good;
  for (let i = 0; i < draws; i++) {
    if (bad - i <= 0) { pNone = 0; break; }
    pNone *= (bad - i) / (total - i);
  }
  return 1 - pNone;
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
      const fwPlay = plays.find(pl => CARDS[pl.cardId].special === 'farbwechsel');
      // Bannkreis im Stich löscht den Farbwechsel aus: Trumpf bleibt.
      if (fwPlay && !plays.some(pl => CARDS[pl.cardId].special === 'bannkreis')) trump = fwPlay.choice;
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
function knownTricks(t, viewerSeat, targetSeat) {
  // Schweigegelübde (Dennis): Auch die bereits gemachten Stiche der
  // ANDEREN bleiben bis zur Runden-Auswertung geheim – nur die eigene
  // Stichzahl sieht man selbst. In allen anderen Modi (und nach der
  // Enthüllung am Rundenende) sind Stichzahlen offen wie bisher.
  if (viewerSeat === targetSeat) return t.players[targetSeat].tricks;
  if (bidModeOf(t) === 'geheim' && !['roundEnd','gameEnd'].includes(t.phase)) return null;
  return t.players[targetSeat].tricks;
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
  if (level === 'erzmagier') {
    // Erzmagier-Ansage: Stich-Verteilung aus echten Rollouts der
    // eigenen Hand (siehe erzSimBid). Nur wenn keine Simulation
    // möglich ist, fällt er auf die Meister-Ansage zurück.
    const simBid = erzSimBid(t, seat, rng);
    if (simBid !== null) return simBid;
  }
  if (level === 'bannkreis' || level === 'erzmagier') {
    // Meister-Ansage: echte Stich-Verteilung statt Mittelwert. Jede Karte
    // trägt ihre Gewinn-Wahrscheinlichkeit bei; die Ansage mit dem besten
    // erwarteten Punktwert gewinnt. Dazu kommen Tisch-Kontext: bekannte
    // Konkurrenz-Ansagen (nur bei offener Ansage lesbar) und die
    // Spielstand-Lage in späten Runden.
    const parts = estimateHandParts(t, p.hand, t.trump, seenCards(t, seat));
    let dist = sharpenDist(parts.probs, 1.3);
    const cards = cardsThisRound(t);
    // Spielstärke-Aufschlag: Die Verteilung ist auf Feld-Spielweise
    // kalibriert – der Meister holt mit seinem Ausspiel (Stichsteuerung
    // + Monte-Carlo-Endspiel) aber mehr aus derselben Hand, im reinen
    // Grunddeck am meisten (gemessen +0,27 Stiche/Runde), mit vielen
    // Sonderkarten verwässert der Effekt. Ein Teil der Masse wandert
    // einen Stich nach oben, sonst sagt er systematisch zu niedrig an.
    const premium = Math.min(0.3,
      cards * (t.specials && t.specials.length ? 0.012 : 0.05));
    if (premium > 0) dist = dist.map((v,k) => (1 - premium) * v + premium * (k > 0 ? dist[k-1] : 0));
    const forbidden = forbiddenBid(t);
    const openBids = bidModeOf(t) === 'offen'
      ? t.players.filter(x => x.seat !== seat && x.bid !== null).map(x => x.bid) : [];
    const bidSum = openBids.reduce((s,x)=>s+x,0);
    const flex = p.hand.filter(id => ['narr','zauberer'].includes(CARDS[id].kind)
      || CARDS[id].special === 'gestaltenwandler').length;
    const scores = t.players.map(x => x.score);
    const late = t.round >= Math.max(3, t.totalRounds - 2);
    const leading = late && p.score >= Math.max(...scores);
    const trailing = late && p.score <= Math.min(...scores) && Math.max(...scores) - p.score >= 40;
    const mean = parts.total;
    let bestN = 0, bestEV = -Infinity;
    for (let n = 0; n <= cards; n++) {
      if (n === forbidden) continue;
      let ev = expectedScoreFromDist(dist, 0, n);
      // Überbotener Tisch: Viele Stiche sind schon versprochen – wer dann
      // noch hoch ansagt, muss sie sich erkämpfen; leicht abschlagen.
      if (openBids.length && bidSum + n > cards) ev -= 1.6 * (bidSum + n - cards);
      // Unterbotener Tisch ohne Flex-Karten: Die übrigen Stiche muss
      // irgendwer nehmen – ohne Gaukler/Magier landet man schnell drüber.
      if (openBids.length && bidSum + n < cards && flex === 0) ev -= 0.7 * (cards - bidSum - n);
      // Spielstand: Führender spielt späte Runden sicher, Rückstand darf
      // über der Erwartung ansagen (Varianz suchen).
      if (leading) ev -= 1.3 * Math.max(0, n - Math.round(mean));
      if (trailing) ev += 0.9 * Math.max(0, n - Math.round(mean));
      ev += rng() * 0.1;
      if (ev > bestEV) { bestEV = ev; bestN = n; }
    }
    return bestN;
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
    est += (rng()-0.5) * (level === 'lehrling' ? 2.2 : level === 'schatten' ? 1.3 : 0.15);
  }
  let best = 0, bestU = -Infinity;
  for (let n = 0; n <= cardsThisRound(t); n++) {
    if (n === forbiddenBid(t)) continue;
    const u = bidUtility(est, n, cardsThisRound(t)) + rng()*(level==='lehrling'?22:level==='schatten'?8:0.4);
    if (u > bestU) { bestU = u; best = n; }
  }
  return best;
}
// Kann diese (unbekannte) Karte unseren Zug schlagen? Für Zahlenkarten
// analytisch, für Sonderkarten/Magier/Gaukler exakt über die Stichwertung
// simuliert (inkl. Großmagier, Irrlicht-gegen-Weltenfresser, Bannkreis-Zerstörung,
// Doppelgänger-Wahl und Fluchweberin-Umkehr). Riss/Nebel gelten als
// „Schlagen“ im Sinne von: Sie verderben uns den Stich.
function couldBeat(t, cand, myPlay, trump) {
  const c = cand;
  const mine = CARDS[myPlay.cardId];
  const plays = [...(t.trick || []), myPlay];
  const bannInTrick = plays.some(p => CARDS[p.cardId].special === 'bannkreis');
  if (c.special==='bombe' || c.special==='nebel') return !bannInTrick; // im Bannkreis zerstört
  // Fluchweberin liegt: niedrigste Zahlenkarte gewinnt, außer Magier/Weltenfresser.
  if (!bannInTrick && plays.some(p => CARDS[p.cardId].special === 'fluchweberin')) {
    const strong = plays.some(p => { const pc = CARDS[p.cardId];
      return pc.kind==='zauberer' || pc.special==='drache' || (pc.special==='gestaltenwandler' && p.choice==='zauberer'); });
    if (!strong) {
      if (c.kind==='zauberer' || c.special==='drache' || c.special==='gestaltenwandler') return true;
      const numbered = plays.filter(p => { const pc = CARDS[p.cardId];
        return pc.kind==='suit' || ['jongleur','wolke','bannkreis','dieb','bluttrinker'].includes(pc.special); });
      const isNum = c.kind==='suit' || ['jongleur','wolke','bannkreis','dieb','bluttrinker'].includes(c.special);
      return isNum && numbered.length > 0 && c.value < Math.min(...numbered.map(p => CARDS[p.cardId].value));
    }
  }
  if (c.kind === 'suit') {
    const ctx = { trump, einfarbig: !!t.einfarbig, trick: plays };
    // Einfarben-Fluch: Jede höhere Zahlenkarte schlägt unsere Zahlenkarte,
    // egal welche Farbe sie hat (gleiche Wertung wie trickResult).
    if (t.einfarbig) {
      const mineNum = mine.kind==='suit' || ['jongleur','wolke','bannkreis','dieb','bluttrinker'].includes(mine.special);
      return mineNum && c.value > (mine.value || 0);
    }
    // Magier (auch als Doppelgänger) und Weltenfresser schlägt keine Zahlenkarte.
    if (mine.kind === 'zauberer' || (mine.special === 'gestaltenwandler' && myPlay.choice === 'zauberer')
        || mine.special === 'drache') return false;
    let mySuit = effectiveSuit(ctx, myPlay);
    const led = ledSuit(ctx) || mySuit;
    if (!mySuit && ['bannkreis','dieb','bluttrinker'].includes(mine.special)) mySuit = led || 'ohne-farbe';
    const myVal = mine.value || 0;
    if (trump && c.suit === trump) {
      if (mine.kind === 'zauberer' || mine.special === 'drache') return false; // Magier/Weltenfresser schlägt Trumpf (Großmagier: nur Magier – der ist hier schon abgefangen, weil ein gegnerischer Magier kein Zahlenkarten-Pfad ist)
      return !(mySuit === trump && myVal > c.value);
    }
    if (led && c.suit === led)
      return mySuit !== trump && !(mySuit === led && myVal > c.value);
    if (mySuit === 'ohne-farbe') return c.value > myVal;
    return false;
  }
  if (c.kind === 'zauberer') {
    // Magier schlägt alles – außer ein früherer Magier/Doppelgänger-Magier
    // liegt schon, oder ein Bannkreis im Stich zerstört ihn.
    if (bannInTrick || c.special === 'bannkreis') return false;
    return !(mine.kind === 'zauberer' || (mine.special === 'gestaltenwandler' && myPlay.choice === 'zauberer'));
  }
  // Rest (Sonderkarten, Gaukler): exakte Simulation mit bester Wahl.
  const ledNow = ledSuit({ trump, einfarbig: !!t.einfarbig, trick: plays });
  const choices = c.special === 'jongleur' || c.special === 'wolke' ? SUITS
    : c.special === 'gestaltenwandler' ? ['zauberer','narr']
    : c.special === 'farbwechsel' ? SUITS.filter(s => s !== trump)
    : (c.special === 'bannkreis' && !trump && !ledNow) ? SUITS
    : [null];
  for (const choice of choices) {
    const simPlays = [...plays, { seat: -99, cardId: c.id, choice }];
    const sim = { ...t, trump: farbTrumpForTrick(trump, simPlays, t.farbTrumpBefore ? t.farbTrumpBefore.trump : null),
      trick: simPlays };
    if (trickResult(sim).winner === -99) return true;
  }
  return false;
}
// Ist die Schlagkarte „billig“ (normale Zahlenkarte / Wert-Sonderkarte)
// oder ein Premium-Einsatz (Magier, Weltenfresser, Doppelgänger)? Wer seine
// Ansage schon erfüllt hat, sticht fast nur noch billig zu.
function isCheapBeater(c) {
  return c.kind === 'suit' || ['jongleur','wolke','dieb','bluttrinker','bannkreis'].includes(c.special);
}
// --- Meister-Endspiel: Monte-Carlo-Rollout ---
// In den letzten Stichen entscheidet sich, ob die Ansage exakt aufgeht.
// Der Meister simuliert den Rundenrest auf zufällig verteilten
// Gegner-Händen, die mit ALLEN öffentlichen Infos verträglich sind
// (gespielte Karten, Trumpfkarte, eigene Hand, bekannte Fehlfarben aus
// voidSuits) – er kennt keine fremde Hand, er rechnet nur die möglichen
// durch. Jeder Kandidaten-Zug wird mit einer schnellen, soliden
// Rollout-Politik zu Ende gespielt und mit dem echten Runden-Punktwert
// bewertet (inkl. Nebel-Pott, Bluttrinker-Absaugen, Sturmwirbel-
// Korrektur und Klingentänzer-Weitergeben als Näherungen).
function rolloutCost(c, trump) {
  return c.kind==='zauberer'||c.special==='drache' ? 6
    : c.special==='gestaltenwandler' ? 4
    : c.kind==='suit' ? c.value*0.22 + (c.suit===trump?1.2:0)
    : c.kind==='narr'||c.special==='fee' ? 0.1 : 1.5;
}
function simMoves(st, seat) {
  const legal = legalCards(st, seat);
  const moves = [];
  for (const id of legal) {
    const c = CARDS[id];
    if (c.special==='jongleur' || c.special==='wolke')
      for (const s of SUITS) moves.push({ cardId:id, choice:s });
    else if (c.special==='farbwechsel')
      for (const s of SUITS.filter(x => x !== st.trump)) moves.push({ cardId:id, choice:s });
    else if (c.special==='bannkreis' && !st.trump && !st.einfarbig && !ledSuit(st))
      for (const s of SUITS) moves.push({ cardId:id, choice:s });
    else if (c.special==='gestaltenwandler') { moves.push({cardId:id,choice:'zauberer'}); moves.push({cardId:id,choice:'narr'}); }
    else moves.push({ cardId:id, choice:null });
  }
  return moves;
}
// Karte zum Abgeben in der Simulation: Wer noch Stiche braucht, gibt
// seine wertloseste; wer durch ist, seine gefährlichste Gewinnkarte.
function rolloutGive(st, seat) {
  const p = st.players[seat];
  const need = p.bid - p.tricks;
  let best = p.hand[0], bestV = need <= 0 ? -Infinity : Infinity;
  for (const id of p.hand) {
    const v = estimateHandParts(st, [id], st.trump, st.seenSample).total;
    if (need <= 0 ? v > bestV : v < bestV) { bestV = v; best = id; }
  }
  return best;
}
function simResolveTrick(st, rng) {
  const res = trickResult(st);
  const jongleur = st.trick.find(x=>CARDS[x.cardId].special==='jongleur');
  const wolke = st.trick.find(x=>CARDS[x.cardId].special==='wolke');
  const bann = st.trick.some(x=>CARDS[x.cardId].special==='bannkreis');
  let wolkeDue = false, winnerSeat = null;
  if (res.winner !== null) {
    const w = st.players[res.winner];
    const winnerHadTrick = w.tricks > 0; // Bluttrinker-Regel wie im echten Spiel (Dennis, 31.12.2026)
    w.tricks += 1 + st.pot; st.pot = 0; winnerSeat = res.winner;
    const blut = st.trick.find(x=>CARDS[x.cardId].special==='bluttrinker');
    if (blut && !bann && blut.seat !== res.winner && winnerHadTrick) {
      w.tricks -= 1; st.players[blut.seat].tricks += 1;
    }
    wolkeDue = (!!wolke && !bann) || st.potWolke; st.potWolke = false;
    st.leader = res.winner;
  } else if (res.reason === 'nebel') {
    st.pot += 1; if (wolke && !bann) st.potWolke = true;
    st.leader = res.leader ?? st.leader;
  } else { st.pot = 0; st.potWolke = false; st.leader = res.leader ?? st.leader; } // Riss: Nebel-Pott verfliegt (wie im echten Spiel)
  st.trick = []; st.farbTrumpBefore = null;
  if (wolkeDue && winnerSeat !== null) {
    // Sturmwirbel: Gewinner korrigiert seine Ansage Richtung Soll-Wert.
    const w = st.players[winnerSeat];
    const future = estimateHand(st, w.hand, st.trump, st.seenSample);
    let bestDelta = 0, bestScore = -Infinity;
    for (const d of [-1, 1]) {
      const nb = w.bid + d;
      if (nb < 0 || nb > st.cardsRound) continue;
      const sc = roundScore(Math.round(w.tricks + future), nb);
      if (sc > bestScore) { bestScore = sc; bestDelta = d; }
    }
    w.bid += bestDelta;
  }
  if (jongleur && !bann && res.reason !== 'bombe' && st.players.some(x=>x.hand.length)) {
    const gives = st.players.map((x,i)=>rolloutGive(st, i));
    st.players.forEach((x,i)=>{ x.hand = x.hand.filter(id=>id!==gives[i]); });
    st.players.forEach((x,i)=>{ x.hand.push(gives[(i - 1 + st.playerCount) % st.playerCount]); });
  }
  st.current = st.leader;
}
function simApply(st, seat, move, rng) {
  const p = st.players[seat];
  const c = CARDS[move.cardId];
  p.hand = p.hand.filter(id => id !== move.cardId);
  st.trick.push({ seat, cardId: move.cardId, choice: move.choice || null });
  if (st.playedCards) st.playedCards.push(move.cardId);
  // Wie im echten Spiel (playCard): Bannkreis löscht auch den
  // Farbwechsel desselben Stichs aus – Trumpfwechsel gilt nicht bzw.
  // wird zurückgenommen. Dasselbe gilt mit einem Riss im Stich
  // (keine Sonderkarten-Effekte): kein Trumpfwechsel, kein Tausch.
  if (c.special === 'farbwechsel'
      && !st.trick.some(x => CARDS[x.cardId].special === 'bannkreis')
      && !st.trick.some(x => CARDS[x.cardId].special === 'bombe')) {
    if (!st.farbTrumpBefore) st.farbTrumpBefore = { trump: st.trump, via: st.trumpViaFarbwechsel };
    st.trump = move.choice;
  }
  if ((c.special === 'bannkreis' || c.special === 'bombe') && st.farbTrumpBefore
      && st.trick.some(x => CARDS[x.cardId].special === 'farbwechsel')) {
    st.trump = st.farbTrumpBefore.trump; st.trumpViaFarbwechsel = st.farbTrumpBefore.via;
  }
  if (c.special === 'dieb' && !st.trick.some(x => CARDS[x.cardId].special === 'bombe')) {
    // Näherung: sofort tauschen (wertloseste eigene gegen Zufallskarte
    // eines zufälligen Gegners mit Karten).
    const targets = st.players.map((x,i)=>i).filter(i => i !== seat && st.players[i].hand.length);
    if (p.hand.length && targets.length) {
      const tgt = targets[Math.floor(rng()*targets.length)];
      const give = rolloutGive(st, seat);
      const th = st.players[tgt].hand;
      const got = th.splice(Math.floor(rng()*th.length), 1)[0];
      p.hand = p.hand.filter(id => id !== give);
      st.players[tgt].hand.push(give);
      p.hand.push(got);
    }
  }
  if (st.trick.length >= st.playerCount) simResolveTrick(st, rng);
  else st.current = (seat + 1) % st.playerCount;
}
// Rollout-Politik: billig gewinnen, wenn Stiche fehlen; sicher
// verlieren und dabei gefährliche Karten loswerden, wenn die Ansage
// steht. Sie bewertet den Stich mit seinem echten Wert (Pott zählt
// pot+1 Stiche – ein Pott-Gewinn kann die Ansage auch sprengen) und
// die Zukunfts-Gefahr jeder Karte (ihre Stich-Wahrscheinlichkeit),
// statt nur mit groben Kartenkosten. Davon profitieren Meister-
// Endspiel und Erzmagier; der Erzmagier nutzt die Politik in jeder
// Entscheidung, der Meister nur in den letzten Stichen.
function rolloutChoose(st, seat, rng) {
  const moves = simMoves(st, seat);
  if (!moves.length) return null;
  const p = st.players[seat];
  const need = p.bid - p.tricks;
  const potValue = st.pot + 1;
  let best = moves[0], bestU = -Infinity;
  for (const m of moves) {
    const c = CARDS[m.cardId];
    const simTrick = [...st.trick, { seat, cardId: m.cardId, choice: m.choice || null }];
    const trumpAfter = farbTrumpForTrick(st.trump, simTrick, st.farbTrumpBefore ? st.farbTrumpBefore.trump : null);
    const bann = simTrick.some(x => CARDS[x.cardId].special === 'bannkreis');
    const dead = !bann && simTrick.some(x => ['bombe','nebel'].includes(CARDS[x.cardId].special));
    let wins = false, winSeat = null;
    if (!dead) {
      const shim = { ...st, trick: simTrick, trump: trumpAfter };
      winSeat = simTrick.length >= st.playerCount
        ? trickResult(shim).winner
        : winningPlay(shim, simTrick).play.seat;
      wins = winSeat === seat;
    }
    // Bluttrinker ohne Stichgewinn saugt dem Gewinner einen Stich ab –
    // aber nur, wenn der Gewinner schon einen Stich hat (Dennis-Regel,
    // 31.12.2026). Für die Bedarfs-Rechnung zählt er wie ein halber Gewinn.
    const drains = !wins && !dead && !bann && c.special === 'bluttrinker' && st.trick.length > 0
      && winSeat !== null && winSeat !== seat && st.players[winSeat].tricks > 0;
    const cost = rolloutCost(c, st.trump);
    // Zukunfts-Gefahr der gespielten Karte: Wie wahrscheinlich würde
    // sie später selbst einen Stich holen? (Wahl-Karten nach Form.)
    let danger;
    if (c.special === 'gestaltenwandler') danger = m.choice === 'zauberer' ? 0.92 : 0.0;
    else if (c.kind === 'narr' || c.special === 'fee' || c.special === 'umkehr' || c.special === 'farbwechsel') danger = 0.02;
    else danger = estimateHandParts(st, [m.cardId], trumpAfter, st.seenSample).total;
    let u;
    if (need > 0) {
      if (wins) u = potValue <= need ? 10 + 2 * (potValue - 1) : -6; // Pott sprengt sonst die Ansage
      else if (drains) u = 6;
      else u = -danger * 1.5; // künftige Gewinner nicht sinnlos wegwerfen
      u -= cost * 0.2;
    } else {
      u = wins ? -10 - 2 * (potValue - 1) : danger * 4; // Gewinner-Karten gezielt loswerden
      u += cost * 0.2;
    }
    if (need === 1 && p.hand.length <= 2) u += wins ? 4 : -2;
    if (dead && need <= 0) u += 2; // Sprengen/Einnebeln ist gut, wenn wir durch sind
    u += rng() * 0.01;
    if (u > bestU) { bestU = u; best = m; }
  }
  return best;
}
// Starke Rollout-Politik (nur für Erzmagier-Welten): bewertet jeden
// Zug mit der Verteilungs-Rechnung des Meisters (erwarteter Runden-
// Punktwert aus Resthand-Verteilung + Stichgewinn/Pott/Absaugen),
// statt mit den groben lokalen Regeln von rolloutChoose. Die einfache
// Politik modelliert die Gegner zu schwach – der Erzmagier würde
// gegen Schattenboxen optimieren. Mit starker Politik für alle Sitze
// spielt die Simulation auf Meister-Niveau weiter, und die Monte-
// Carlo-Wahl setzt auf realistisch erreichbare Verläufe auf.
function rolloutChooseStrong(st, seat, rng) {
  const moves = simMoves(st, seat);
  if (!moves.length) return null;
  const p = st.players[seat];
  const potValue = st.pot + 1;
  let best = moves[0], bestU = -Infinity;
  for (const m of moves) {
    const c = CARDS[m.cardId];
    const simTrick = [...st.trick, { seat, cardId: m.cardId, choice: m.choice || null }];
    const trumpAfter = farbTrumpForTrick(st.trump, simTrick, st.farbTrumpBefore ? st.farbTrumpBefore.trump : null);
    const bann = simTrick.some(x => CARDS[x.cardId].special === 'bannkreis');
    const dead = !bann && simTrick.some(x => ['bombe','nebel'].includes(CARDS[x.cardId].special));
    let wins = false, winSeat = null;
    if (!dead) {
      const shim = { ...st, trick: simTrick, trump: trumpAfter };
      winSeat = simTrick.length >= st.playerCount
        ? trickResult(shim).winner
        : winningPlay(shim, simTrick).play.seat;
      wins = winSeat === seat;
    }
    // Absaugen nur gegen einen Gewinner, der schon einen Stich hat
    // (Dennis-Regel, 31.12.2026) – wie im echten Spiel.
    const drains = !wins && !dead && !bann && c.special === 'bluttrinker' && st.trick.length > 0
      && winSeat !== null && winSeat !== seat && st.players[winSeat].tricks > 0;
    const rest = p.hand.filter(id => id !== m.cardId);
    const dist = sharpenDist(estimateHandParts(st, rest, trumpAfter, st.seenSample).probs, 1.3);
    const gain = wins ? potValue : (drains ? 1 : 0);
    let u = expectedScoreFromDist(dist, p.tricks + gain, p.bid);
    if (dead) u += (p.bid - p.tricks) <= 0 ? 2 : -2; // Sprengen/Einnebeln hilft nur Erfüllten
    u -= rolloutCost(c, st.trump) * 0.15;
    u += rng() * 0.01;
    if (u > bestU) { bestU = u; best = m; }
  }
  return best;
}
function simRollout(st, rng) {
  let guard = 0;
  while (st.players.some(x => x.hand.length) && guard++ < 300) {
    const seat = st.current;
    if (!st.players[seat].hand.length) { st.current = (seat + 1) % st.playerCount; continue; }
    const mv = (st.strongAll || st.strongSeat === seat)
      ? rolloutChooseStrong(st, seat, rng)
      : rolloutChoose(st, seat, rng);
    if (!mv) break;
    simApply(st, seat, mv, rng);
  }
}
// Tiefen-Rollout für die Erzmagier-Endauswahl: Alle Sitze spielen mit
// der echten Meister-Logik (botPlay, per noMc ohne eigene Simulation)
// weiter. Das ist die realistischste Fortsetzung, die es gibt – die
// Kandidaten-Züge werden an dem gemessen, was starke Gegner und die
// eigene starke Weiterführung wirklich daraus machen. Teuer, daher
// nur für die wenigen Finalisten-Züge und mit Zeit-Decke.
function simRolloutPro(st, rng) {
  let guard = 0;
  while (st.players.some(x => x.hand.length) && guard++ < 300) {
    const seat = st.current;
    if (!st.players[seat].hand.length) { st.current = (seat + 1) % st.playerCount; continue; }
    const mv = botPlay(st, seat, rng, 'bannkreis');
    if (!mv) break;
    simApply(st, seat, mv, rng);
  }
}
// Determinisierte Welten für die Monte-Carlo-Bewertung: Die unbekannten
// Karten werden aus dem ungesehenen Pool an die Gegner verteilt – nur
// mit öffentlichen Infos (eigene Hand, gespielte Karten, Trumpfkarte,
// nachgewiesene Fehlfarben werden per Reparatur respektiert).
function dealWorlds(t, seat, rng, count) {
  const p = t.players[seat];
  const seen = seenCards(t, seat);
  const pool = unseenCards(t, seat).map(c => c.id);
  const needCards = t.players.reduce((s,x)=>s+x.hand.length,0) - p.hand.length;
  if (pool.length < needCards) return null;
  const voids = t.voidSuits || {};
  const worlds = [];
  for (let s = 0; s < count; s++) {
    const deck = shuffle(pool.slice(), rng);
    const hands = t.players.map(x => x.seat === seat ? [...p.hand] : []);
    let di = 0;
    t.players.forEach((x,i) => { if (i !== seat) { hands[i] = deck.slice(di, di + x.hand.length); di += x.hand.length; } });
    const undealt = deck.slice(di);
    // Fehlfarben-Reparatur: Wer nachweislich eine Farbe nicht mehr hat,
    // bekommt sie in der Simulation auch nicht auf die Hand.
    const fixOne = () => {
      for (let i = 0; i < t.playerCount; i++) {
        if (i === seat || !voids[i] || !voids[i].length) continue;
        for (let k = 0; k < hands[i].length; k++) {
          const c = CARDS[hands[i][k]];
          if (c.kind !== 'suit' || !voids[i].includes(c.suit)) continue;
          for (let m = 0; m < undealt.length; m++) {
            const cu = CARDS[undealt[m]];
            if (!(cu.kind === 'suit' && cu.suit === c.suit)) {
              [hands[i][k], undealt[m]] = [undealt[m], hands[i][k]]; return true;
            }
          }
          for (let j = 0; j < t.playerCount; j++) {
            if (j === i || j === seat) continue;
            for (let m = 0; m < hands[j].length; m++) {
              const cj = CARDS[hands[j][m]];
              if (cj.kind === 'suit' && cj.suit === c.suit) continue;
              if (cj.kind === 'suit' && (voids[j] || []).includes(cj.suit)) continue;
              if ((voids[j] || []).includes(c.suit)) continue;
              [hands[i][k], hands[j][m]] = [hands[j][m], hands[i][k]]; return true;
            }
          }
          return false; // nicht reparierbar – Näherung akzeptieren
        }
      }
      return false;
    };
    let guardFix = 0;
    while (guardFix++ < 80 && fixOne()) {}
    worlds.push({ hands, seenSample: new Set([...seen, ...hands.flat()]) });
  }
  return worlds;
}
// Bewertet die Kandidaten-Züge per Monte-Carlo und gibt den besten
// zurück (oder null, wenn keine Simulation möglich ist).
function mcBestMove(t, seat, rng, candMoves) {
  const p = t.players[seat];
  if (p.bid === null || !candMoves.length) return null;
  const samples = p.hand.length <= 2 ? 24 : 16;
  const worlds = dealWorlds(t, seat, rng, samples);
  if (!worlds) return null;
  const sums = candMoves.map(() => 0);
  let done = 0;
  for (const w of worlds) {
    for (let mi = 0; mi < candMoves.length; mi++) {
      const st = {
        trump: t.trump, einfarbig: !!t.einfarbig, grossmagier: !!t.grossmagier,
        specials: t.specials, playerCount: t.playerCount, cardsRound: cardsThisRound(t),
        pot: t.pot, potWolke: !!t.potWolke, trick: t.trick.map(x => ({ ...x })), leader: t.leader,
        phase: 'playing', current: seat, seenSample: w.seenSample,
        players: t.players.map((x,i) => ({ hand: [...w.hands[i]], bid: x.bid, tricks: x.tricks })),
      };
      simApply(st, seat, candMoves[mi], rng);
      simRollout(st, rng);
      sums[mi] += roundScore(st.players[seat].tricks, st.players[seat].bid);
    }
    done++;
  }
  let bestI = 0;
  for (let i = 1; i < candMoves.length; i++) if (sums[i] > sums[bestI]) bestI = i;
  // Kandidat 0 ist die analytisch beste Wahl: Die Simulation kippt sie
  // nur bei klarem Vorsprung (>= 2 Punkte im Schnitt) – bei Gleichstand
  // entscheidet die Analytik, nicht das Stichproben-Rauschen.
  if (bestI !== 0 && sums[bestI] - sums[0] < done * 2.0) return null;
  return candMoves[bestI];
}
// --- Erzmagier: durchgehende Monte-Carlo-Bewertung ---
// Der Bannkreis-Meister rechnet analytisch und simuliert nur das
// Endspiel. Der Erzmagier determiniert JEDE Entscheidung: Er verteilt
// die unbekannten Karten in vielen möglichen Welten (nur öffentliche
// Infos: eigene Hand, gespielte Karten, Trumpfkarte, nachgewiesene
// Fehlfarben, Ansagen), spielt die Runde in jeder Welt mit der
// Rollout-Politik zu Ende und wählt den Zug / die Ansage / die
// Trumpffarbe mit dem besten echten Runden-Punktwert. Kein Schummeln:
// Fremde Hände kennt er nie, er rechnet nur Möglichkeiten durch.
// Die Rechenzeit je Entscheidung ist hart gedeckelt, damit Online-
// Spiele auf schwacher Hardware nicht hängen; erreicht das Budget
// seine Grenze, entscheidet die bis dahin gesammelte Stichprobe.
const ERZ_BUDGET_MS = 900;       // Decke je Ausspiel-Entscheidung
const ERZ_BID_BUDGET_MS = 1500;  // Decke für Ansage / Trumpfwahl
function erzWorldsFor(handSize) {
  // Stichproben-Ziel je nach Restkarten: Früh sind die Rollouts lang
  // (weniger Welten), spät kurz und kritisch (mehr Welten). Die starke
  // Rollout-Politik macht jede Welt teurer, dafür aussagekräftiger –
  // die harte Zeit-Decke (ERZ_BUDGET_MS) begrenzt im Zweifel die Zahl
  // der tatsächlich gerechneten Welten.
  if (handSize >= 9) return 24;
  if (handSize >= 6) return 32;
  if (handSize >= 4) return 48;
  return 72;
}
// Simulations-Zustand aus einer determinierten Welt (wie in mcBestMove,
// zusätzlich mit wählbaren Ansagen, Trumpf und Startspieler).
function erzState(t, seat, hands, seenSample, opts = {}) {
  return {
    trump: opts.trump !== undefined ? opts.trump : t.trump,
    einfarbig: !!t.einfarbig, grossmagier: !!t.grossmagier,
    specials: t.specials, playerCount: t.playerCount, cardsRound: cardsThisRound(t),
    pot: t.pot, potWolke: !!t.potWolke,
    trick: (opts.trick !== undefined ? opts.trick : t.trick).map(x => ({ ...x })),
    leader: opts.leader !== undefined ? opts.leader : t.leader,
    phase: 'playing', current: opts.current !== undefined ? opts.current : seat,
    strongAll: !!opts.strongAll, strongSeat: opts.strongSeat !== undefined ? opts.strongSeat : -1,
    seenSample,
    // Vollständiger öffentlicher Kontext, damit in der Tiefen-Stufe
    // die echte Meister-Logik (botPlay) auf der Welt weiterspielen
    // kann: Punktstände, gespielte Karten, Fehlfarben, Ansage-Modus.
    // noMc verhindert, dass die Rollout-Logik selbst wieder simuliert.
    round: t.round, totalRounds: t.totalRounds, tournament: !!t.tournament,
    tournamentStart: t.tournamentStart, bidMode: t.bidMode,
    trumpCard: t.trumpCard, trumpFirstRound: !!t.trumpFirstRound,
    playedCards: [...(t.playedCards || [])], voidSuits: t.voidSuits || {},
    noMc: true,
    players: t.players.map((x,i) => ({ seat: i, hand: [...hands[i]],
      bid: opts.bids ? opts.bids[i] : x.bid, tricks: x.tricks, score: x.score })),
  };
}
// Ansagen für eine Simulations-Welt: Bekannte Ansagen (nach den
// Sichtbarkeits-Regeln des Ansage-Modus) werden übernommen, unbekannte
// aus der Welt-Hand geschätzt. Die eigene Ansage ist der analytisch
// beste Wert unter dem Welt-Trumpf (Rollout-Verhalten braucht ein Ziel).
function erzSimBids(t, seat, hands, seenSample, trump) {
  return t.players.map((x, i) => {
    const known = knownBid(t, seat, i);
    if (i !== seat && known !== null && known !== undefined) return known;
    const seenI = new Set([...seenCards(t, seat), ...hands[i]]);
    const est = estimateHandParts(t, hands[i], trump, seenI);
    const dist = sharpenDist(est.probs, 1.3);
    let bestN = Math.round(est.total), bestEV = -Infinity;
    for (let n = 0; n <= hands[i].length; n++) {
      const ev = expectedScoreFromDist(dist, 0, n);
      if (ev > bestEV) { bestEV = ev; bestN = n; }
    }
    return bestN;
  });
}
// Spielt eine Welt ab dem aktuellen Tischzustand zu Ende und liefert
// die Stich-Verteilung des Sitzes (als Häufigkeiten über Endstände).
function erzRolloutTally(t, seat, rng, worlds, opts = {}) {
  const cards = cardsThisRound(t);
  const tally = new Array(cards + 1).fill(0);
  const start = Date.now();
  let done = 0;
  for (const w of worlds) {
    if (done >= 10 && Date.now() - start > (opts.budget || ERZ_BID_BUDGET_MS)) break;
    const trump = opts.trump !== undefined ? opts.trump : t.trump;
    const bids = opts.bidsFor ? opts.bidsFor(w) : erzSimBids(t, seat, w.hands, w.seenSample, trump);
    const st = erzState(t, seat, w.hands, w.seenSample, {
      trump, bids, strongAll: !!opts.strongAll,
      trick: opts.trick !== undefined ? opts.trick : t.trick,
      leader: opts.leader !== undefined ? opts.leader : t.leader,
      current: opts.current !== undefined ? opts.current : t.leader,
    });
    simRollout(st, rng);
    tally[Math.max(0, Math.min(cards, st.players[seat].tricks))]++;
    done++;
  }
  return done ? tally.map(x => x / done) : null;
}
// Erzmagier-Ansage: Die Stich-Verteilung kommt nicht aus der
// Unabhängigkeits-Näherung, sondern aus echten Rollouts der eigenen
// Hand gegen zufällig verteilte Gegner-Hände. Die EV-Maximierung und
// die Tisch-Kontext-Anpassungen (Über-/Unterbieten, Spielstand)
// entsprechen dem Meister, damit nur die Verteilung den Unterschied
// macht. Rückgabe null = Simulation unmöglich (Meister-Ansage greift).
function erzSimBid(t, seat, rng) {
  const p = t.players[seat];
  const cards = cardsThisRound(t);
  const worlds = dealWorlds(t, seat, rng, 64);
  if (!worlds) return null;
  const dist = erzRolloutTally(t, seat, rng, worlds, { trick: [], current: t.leader });
  if (!dist) return null;
  const forbidden = forbiddenBid(t);
  const openBids = bidModeOf(t) === 'offen'
    ? t.players.filter(x => x.seat !== seat && x.bid !== null).map(x => x.bid) : [];
  const bidSum = openBids.reduce((s,x)=>s+x,0);
  const flex = p.hand.filter(id => ['narr','zauberer'].includes(CARDS[id].kind)
    || CARDS[id].special === 'gestaltenwandler').length;
  const mean = dist.reduce((s,v,k) => s + v*k, 0);
  const scores = t.players.map(x => x.score);
  const late = t.round >= Math.max(3, t.totalRounds - 2);
  const leading = late && p.score >= Math.max(...scores);
  const trailing = late && p.score <= Math.min(...scores) && Math.max(...scores) - p.score >= 40;
  let bestN = 0, bestEV = -Infinity;
  for (let n = 0; n <= cards; n++) {
    if (n === forbidden) continue;
    let ev = expectedScoreFromDist(dist, 0, n);
    if (openBids.length && bidSum + n > cards) ev -= 1.6 * (bidSum + n - cards);
    if (openBids.length && bidSum + n < cards && flex === 0) ev -= 0.7 * (cards - bidSum - n);
    if (leading) ev -= 1.3 * Math.max(0, n - Math.round(mean));
    if (trailing) ev += 0.9 * Math.max(0, n - Math.round(mean));
    ev += rng() * 0.005; // Erzmagier: Ansage ohne Zufalls-Zittern
    if (ev > bestEV) { bestEV = ev; bestN = n; }
  }
  return bestN;
}
// Erzmagier-Ausspiel in zwei Stufen:
// 1) Sichtung: Alle Zugvarianten laufen auf wenigen determinierten
//    Welten mit der starken Rollout-Politik (Verteilungs-Rechnung).
// 2) Tiefe: Die besten Züge (plus die analytische Wahl) werden auf
//    frischen Welten mit der echten Meister-Logik als Fortsetzung
//    für alle Sitze geprüft (simRolloutPro). Erst diese Stufe misst
//    die Züge an realistischem starken Gegenspiel – die Sichtungs-
//    Politik allein hatte sich in der Kalibrierung als zu schwach
//    erwiesen (Monte-Carlo plateauierte auf Meister-Niveau).
// Gewählt wird der beste Tiefen-Mittelwert; liegt die analytisch
// beste Wahl praktisch gleichauf (≤ 0,25 Punkte), bleibt sie es.
// Die harte Zeit-Decke gilt über beide Stufen zusammen.
function erzBestMove(t, seat, rng, moves, analyticBest, gap) {
  const p = t.players[seat];
  if (p.bid === null || !moves.length) return null;
  const start = Date.now();
  const all = moves.map((_, i) => i);
  const ai = moves.indexOf(analyticBest);
  // --- Stufe 1: Sichtung mit starker Rollout-Politik ---
  const screenWorlds = dealWorlds(t, seat, rng, Math.min(erzWorldsFor(p.hand.length), 12));
  if (!screenWorlds) return null;
  const sums = new Array(moves.length).fill(0);
  const counts = new Array(moves.length).fill(0);
  for (const w of screenWorlds) {
    if (Date.now() - start > 320) break;
    for (const mi of all) {
      const st = erzState(t, seat, w.hands, w.seenSample, { strongAll: true });
      simApply(st, seat, moves[mi], rng);
      simRollout(st, rng);
      sums[mi] += roundScore(st.players[seat].tricks, st.players[seat].bid);
      counts[mi]++;
    }
  }
  let finalists = all.slice()
    .sort((a,b) => (sums[b]/Math.max(1,counts[b])) - (sums[a]/Math.max(1,counts[a])))
    .slice(0, 3);
  if (ai >= 0 && !finalists.includes(ai)) finalists.push(ai);
  if (moves.length <= finalists.length) finalists = all;
  // --- Stufe 2: Tiefe mit echter Meister-Fortsetzung ---
  // Endspiel (≤ 3 Karten) und enge Entscheidungen bekommen deutlich
  // mehr Welten: Dort entscheidet sich die exakte Ansage, und die
  // Rollouts sind kurz.
  let deepTarget = p.hand.length >= 6 ? 6 : p.hand.length >= 4 ? 8 : 20;
  if (gap !== undefined && gap <= 2) deepTarget = Math.round(deepTarget * 1.5);
  const deepWorlds = dealWorlds(t, seat, rng, deepTarget);
  const sums2 = new Array(moves.length).fill(0);
  const counts2 = new Array(moves.length).fill(0);
  if (deepWorlds) {
    for (const w of deepWorlds) {
      if (Date.now() - start > ERZ_BUDGET_MS) break;
      for (const mi of finalists) {
        const st = erzState(t, seat, w.hands, w.seenSample, {});
        simApply(st, seat, moves[mi], rng);
        simRolloutPro(st, rng);
        sums2[mi] += roundScore(st.players[seat].tricks, st.players[seat].bid);
        counts2[mi]++;
      }
    }
  }
  const meanOf = mi => counts2[mi] ? sums2[mi] / counts2[mi]
    : counts[mi] ? sums[mi] / counts[mi] : -Infinity;
  let bestI = -1, bestMean = -Infinity;
  for (const mi of finalists) {
    const m = meanOf(mi);
    if (m > bestMean) { bestMean = m; bestI = mi; }
  }
  if (bestI < 0) return null;
  if (ai >= 0 && ai !== bestI && meanOf(ai) >= bestMean - 0.25) return analyticBest;
  return moves[bestI];
}
// Erzmagier-Trumpfwahl: Jede Farbe (bei der Mondbestie auch „kein
// Trumpf“) wird auf eigenen Welten durchgespielt; bewertet wird der
// beste erreichbare Runden-Punktwert aus der Rollout-Verteilung.
function erzTrumpChoice(t, seat, rng) {
  const candidates = [...SUITS];
  if (t.pending && t.pending.reason === 'werwolf') candidates.push(null);
  const start = Date.now();
  let best = undefined, bestVal = -Infinity;
  for (const cand of candidates) {
    if (best !== undefined && Date.now() - start > ERZ_BID_BUDGET_MS) break;
    const worlds = dealWorlds(t, seat, rng, 18);
    if (!worlds) return undefined;
    const dist = erzRolloutTally(t, seat, rng, worlds, { trump: cand, trick: [], current: t.leader, strongAll: true });
    if (!dist) continue;
    let ev = -Infinity;
    for (let n = 0; n < dist.length; n++) ev = Math.max(ev, expectedScoreFromDist(dist, 0, n));
    if (ev > bestVal) { bestVal = ev; best = cand; }
  }
  if (best === undefined) return undefined;
  return best === null ? 'none' : best;
}
// Erzmagier-Sturmwirbel: Die Korrektur-Richtung kommt aus der
// Rollout-Verteilung der Resthand ab dem aktuellen Zustand.
function erzWolkeDelta(t, seat, rng) {
  const p = t.players[seat];
  const cards = cardsThisRound(t);
  const worlds = dealWorlds(t, seat, rng, 30);
  if (!worlds) return null;
  const dist = erzRolloutTally(t, seat, rng, worlds, {
    trick: [], leader: seat, current: seat, strongAll: true,
    bidsFor: w => t.players.map(x => x.bid),
  });
  if (!dist) return null;
  const up = p.bid + 1 <= cards ? expectedScoreFromDist(dist, 0, p.bid + 1) : -Infinity;
  const down = p.bid - 1 >= 0 ? expectedScoreFromDist(dist, 0, p.bid - 1) : -Infinity;
  if (up === -Infinity && down === -Infinity) return null;
  return up >= down ? 1 : -1;
}
function botPlay(t, seat, rng, level) {
  level = level || t.difficulty || 'schatten';
  const erz = level === 'erzmagier';
  // Der Erzmagier nutzt dieselbe analytische Bewertung wie der Meister
  // (als Kandidaten-Ranking und Rückfall), entscheidet aber per
  // Monte-Carlo (siehe unten).
  const profi = level === 'bannkreis' || erz;
  const p = t.players[seat];
  const legal = legalCards(t, seat);
  const need = p.bid - p.tricks;
  const tricksLeft = p.hand.length; // inkl. aktuellem Stich
  const potValue = t.pot + 1;
  const seen = seenCards(t, seat);
  const unseen = unseenCards(t, seat);
  const remainingAfter = t.playerCount - t.trick.length - 1;
  // Wer den Stich bis jetzt (ohne unseren Zug) gewinnen würde – wichtig
  // für Riss/Nebel: Einen Gegner, der den Stich noch braucht, zu
  // sprengen ist stark; einem erfüllten Gegner den Stich wegzunehmen,
  // hilft dagegen ihm.
  const preWinner = t.trick.length ? trickResult(t).winner : null;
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
  // Sonderkarten-Tutorial: Bots spielen ihre Sonderkarten auch wirklich
  // aus (bei legaler Möglichkeit bevorzugt), damit der Spieler jede zu
  // sehen bekommt – mit sinnvoller Farb-/Gestaltwahl.
  if (t.tutorialSpecial) {
    const specIds = legal.filter(id => CARDS[id].kind === 'special');
    if (specIds.length) {
      const counts = {};
      for (const id of p.hand) { const cc = CARDS[id]; if (cc.kind === 'suit') counts[cc.suit] = (counts[cc.suit] || 0) + 1; }
      const strongSuit = SUITS.reduce((b, s) => (counts[s] || 0) > (counts[b] || 0) ? s : b, SUITS[0]);
      const id = specIds[0], sp = CARDS[id].special;
      let choice = null;
      if (sp === 'jongleur' || sp === 'wolke') choice = strongSuit;
      else if (sp === 'farbwechsel') choice = strongSuit !== t.trump ? strongSuit : SUITS.find(s => s !== t.trump);
      else if (sp === 'bannkreis' && !t.trump && !t.einfarbig && !ledSuit(t)) choice = strongSuit;
      else if (sp === 'gestaltenwandler') choice = need > 0 ? 'zauberer' : 'narr';
      return { cardId: id, choice };
    }
  }
  if (level === 'lehrling' && rng() < 0.35) return moves[Math.floor(rng()*moves.length)];
  // Aufsteiger bewusst SEHR leicht (Dennis): komplette Anfänger sollen
  // gegen ihn regelmäßig gewinnen und nicht frustriert werden. Er
  // spielt gut jeden fünften Zug eine zufällige legale Karte (sichtbare
  // Fehlentscheidungen), sagt ungenauer an (größeres Ansage-Rauschen
  // oben in botBid) und wählt auch sonst öfter den zweitbesten Zug
  // (größeres Utility-Zittern unten). Kein Kartenzählen, kein Druckspiel.
  if (level === 'schatten' && rng() < 0.22) return moves[Math.floor(rng()*moves.length)];
  // Gefährlichkeit eines Zuges = Stich-Wahrscheinlichkeit der Karte.
  // Bei Wahl-Karten zählt die gewählte Form: Doppelgänger als Gaukler
  // ist harmlos, als Magier ein Zwangsgewinner.
  const moveDanger = move => {
    const mc = CARDS[move.cardId];
    if (mc.special === 'gestaltenwandler') return move.choice === 'zauberer' ? 0.92 : 0.0;
    if (mc.kind === 'narr' || mc.special === 'fee' || mc.special === 'umkehr' || mc.special === 'farbwechsel') return 0.02;
    const trumpA = mc.special === 'farbwechsel' ? move.choice : t.trump;
    return estimateHandParts(t, [move.cardId], trumpA, seen).total;
  };
  // Ansage erfüllt (auch Ansage 0): Beim AUSSPIEL ist Stich-Vermeidung
  // oberstes Ziel. Meister spielen konsequent ihre
  // ungefährlichste Karte an, statt hohe Karten „abzuwerfen“ und damit
  // ungewollt Stiche zu kassieren (Dennis-Befund: Bot sagt 0 an und
  // spielt zweimal hohe Zahlenkarten aus). Stich-Wert wird immer relativ
  // zur Ansage bewertet: Wer nichts mehr braucht, darf nichts gewinnen.
  if (profi && need <= 0 && !t.trick.length && cardsThisRound(t) > 1) {
    let safe = moves[0], safeD = Infinity;
    for (const m of moves) { const d = moveDanger(m); if (d < safeD - 1e-9) { safeD = d; safe = m; } }
    return safe;
  }
  let best = moves[0], bestU = -Infinity;
  const scored = [];
  for (const move of moves) {
    const c = CARDS[move.cardId];
    const simTrick = [...t.trick, { seat, cardId:move.cardId, choice:move.choice }];
    const trumpAfter = farbTrumpForTrick(t.trump, simTrick, t.farbTrumpBefore ? t.farbTrumpBefore.trump : null);
    const restHand = p.hand.filter(id => id !== move.cardId);
    // Stich simulieren, als wäre er jetzt zu Ende
    const sim = Object.assign({}, t, { trump: trumpAfter, trick: simTrick });
    const res = trickResult(sim);
    const iWinNow = res.winner === seat;
    const nobodyWins = res.winner === null;
    // Gewinnwahrscheinlichkeit unter Berücksichtigung der Spieler hinter
    // uns: hypergeometrisch aus dem unbekannten Kartenpool (gegnerische
    // Hände + nicht ausgeteilte Karten), getrennt nach billigen und
    // Premium-Schlagkarten – wer seine Ansage erfüllt hat, verballert
    // keinen Magier, sticht aber mit einer billigen höheren Karte zu.
    let pWin = 0;
    if (iWinNow) {
      pWin = 1;
      if (remainingAfter > 0 && unseen.length) {
        const beaters = unseen.filter(u => couldBeat(t, u, move, trumpAfter));
        const cheap = beaters.filter(isCheapBeater);
        const U = unseen.length;
        const ledNow = ledSuit(t) || effectiveSuit({ trump: trumpAfter, einfarbig: !!t.einfarbig, trick: [...t.trick, move] }, move);
        for (let i = 1; i <= remainingAfter; i++) {
          const opp = t.players[(seat+i)%t.playerCount];
          const oppNeed = level === 'lehrling' ? 1 : estimatedNeed(t, seat, opp.seat);
          const draws = Math.max(1, opp.hand.length);
          let pool = beaters, poolCheap = cheap;
          if (profi) {
            const voids = (t.voidSuits && t.voidSuits[opp.seat]) || [];
            if (ledNow && SUITS.includes(ledNow) && voids.includes(ledNow)) {
              // Fehlfarbe bekannt: keine Bedien-Karten möglich – nur
              // Trumpf-/Sonder-Schlagkarten zählen.
              pool = beaters.filter(u => !(u.kind === 'suit' && u.suit === ledNow));
              poolCheap = pool.filter(isCheapBeater);
            }
          }
          const pAny = probAtLeastOne(U, pool.length, draws);
          const pCheap = probAtLeastOne(U, poolCheap.length, draws);
          // Braucht der Gegner den Stich, nutzt er fast jede Schlagkarte;
          // ist er erfüllt, fast nur billige – Premium spart er sich.
          let has = oppNeed > 0 ? pAny * 0.94 : pCheap * 0.5 + (pAny - pCheap) * 0.15;
          if (profi && oppNeed <= 0) has *= 0.8; // Meister rechnet erfüllte Gegner noch ruhiger
          pWin *= 1 - has;
        }
      }
    }
    // Zukunft: erwartete Stiche aus der Resthand (Runde 1: keine Hand-Info)
    const parts = cardsThisRound(t)===1 ? { probs: [], bonus: 0, total: 0 }
      : estimateHandParts(t, restHand, trumpAfter, new Set([...seen, move.cardId]));
    const future = parts.total;
    let u;
    if (profi) {
      // Meister rechnet mit der vollen Verteilung: aktueller Stich als
      // Bernoulli (pWin, Pott-Wert), Resthand als Poisson-Binomial.
      // Bluttrinker-Sonderfall: Gewinnt ein anderer den Stich, saugt der
      // Bluttrinker trotzdem einen Stich ab (außer Bannkreis im Stich) –
      // aber nur, wenn der Gewinner schon einen Stich hat (Dennis-Regel,
      // 31.12.2026); als Gewinner zählt hier der aktuelle Stichführer.
      const dist = sharpenDist(parts.probs, 1.3);
      const bannInTrick = [...t.trick, move].some(x => CARDS[x.cardId].special === 'bannkreis');
      const drainGain = (c.special === 'bluttrinker' && !nobodyWins && !bannInTrick
        && res.winner !== null && res.winner !== seat && t.players[res.winner].tricks > 0) ? 1 : 0;
      // Sturmwirbel im Stich: Gewinnen wir ihn, dürfen wir unsere Ansage
      // selbst um 1 korrigieren – das zählt in der Gewinn-Variante mit.
      const wolkeInTrick = [...t.trick, move].some(x => CARDS[x.cardId].special === 'wolke') && !bannInTrick;
      let ev = 0;
      for (let k = 0; k < dist.length; k++) {
        if (!dist[k]) continue;
        const winTotal = p.tricks + potValue + k;
        let winScore = roundScore(winTotal, p.bid);
        if (wolkeInTrick) {
          for (const d of [-1, 1]) {
            const nb = p.bid + d;
            if (nb >= 0 && nb <= cardsThisRound(t)) winScore = Math.max(winScore, roundScore(winTotal, nb));
          }
        }
        ev += dist[k] * (pWin * winScore + (1 - pWin) * roundScore(p.tricks + drainGain + k, p.bid));
      }
      u = ev * 1.6;
      // Muss-alles-gewinnen / darf-nichts-mehr: Verteilung kennt den
      // Punktwert, aber die Richtung zusätzlich schärfen. Bei erfüllter
      // Ansage (need<=0, auch schon drüber) zählt Stich-Vermeidung
      // doppelt: Jeder weitere Stich kostet exakt 10 Punkte.
      if (need === tricksLeft && need > 0) u += pWin * 3;
      if (need <= 0) u -= pWin * 6;
      // Gefährliche Karte loswerden, wenn wir nichts mehr brauchen –
      // aber nur, wenn sie den laufenden Stich NICHT gerade gewinnt:
      // Eine Karte, die vorn liegt, ist kein „Abwurf“, sondern ein
      // genommener Stich mit Hoffen aufs Überstechen.
      // Gewinnkarten sparen, wenn wir noch Stiche brauchen.
      const cardProb = estimateHandParts(t, [move.cardId], trumpAfter, seen).total;
      u += need <= 0 ? (iWinNow ? 0 : cardProb * 0.9) : -cardProb * 0.25;
    } else {
      const projected = p.tricks + pWin*potValue + Math.min(future, Math.max(0,tricksLeft-1));
      u = bidUtility(projected, p.bid, Math.max(1,tricksLeft)) * 1.6;
    }
    // Stich-Gewinner-Identität: Gegner zum Überstechen zwingen ist gut,
    // Gegner seinen benötigten Stich schenken ist schlecht.
    if (!iWinNow && !nobodyWins && res.winner !== null) {
      const w = t.players[res.winner];
      const wNeed = estimatedNeed(t, seat, w.seat);
      // Wer seine Ansage erfüllt hat, lässt einen bedürftigen Gegner
      // den Stich gern nehmen – kein Abzug fürs Abducken (Meister).
      u += wNeed <= 0 ? 2.2 : (profi && need <= 0 ? 0 : -1.6);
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
      // Verweigerung gegen den bisherigen Stichführer: Braucht er den
      // Stich noch (oder führt er im Spiel), ist Sprengen/Einnebeln stark.
      // Ist er schon erfüllt, hilft ihm die Verweigerung eher – Abzug.
      if (preWinner !== null && preWinner !== seat) {
        const pwNeed = estimatedNeed(t, seat, preWinner);
        const pw = t.players[preWinner];
        const scoreLead = Math.max(...t.players.map(x => x.score));
        if (pwNeed > 0) u += profi && pw.score >= scoreLead ? 3.4 : 2.2;
        else u -= 1.4;
        // Nebel: Der bisherige Führer spielt den nächsten Stich aus und
        // der Pott bleibt – gut für uns nur mit starker Resthand.
        if (c.special === 'nebel' && pwNeed > 0 && future < 1) u -= 1.2;
      }
    }
    // Bluttrinker ohne Stichgewinn: Er saugt dem Gewinner einen Stich ab
    // (für Aufsteiger/Lehrling hier pauschal, Meister rechnet es oben in
    // der Verteilung exakt mit) – nur, wenn der Gewinner schon einen
    // Stich hat (Dennis-Regel, 31.12.2026).
    if (!profi && c.special==='bluttrinker' && !iWinNow && !nobodyWins && res.winner !== null && res.winner !== seat
        && t.players[res.winner].tricks > 0
        && ![...t.trick].some(x => CARDS[x.cardId].special === 'bannkreis')) {
      u += need > 0 ? 2.4 : 0.8;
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
        if (need > 0 && wNeed > 0 && w.score >= leaderScore && t.round > 2) u -= 2.5; // Führenden nicht ans Ziel lassen (nur, wenn wir selbst noch Stiche brauchen – sonst ist Abducken wichtiger)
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
      // Endspiel: Magier+Gaukler als Versicherung für den letzten Stich
      // sparen – aber nicht, wenn der Magier als letzter Spieler den
      // laufenden Stich sicher holt: sicherer Stich schlägt Versicherung.
      if (tricksLeft <= 3 && need === 1 && (c.kind === 'zauberer' || c.kind === 'narr')
          && !(iWinNow && remainingAfter === 0)) u -= 1.4;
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
    // Erzmagier: praktisch ohne Zufalls-Zittern (0,01 statt 0,12) –
    // das Zittern kostet an engen Entscheidungen echte Punkte, der
    // Erzmagier nimmt exakt das Modell-Maximum.
    u += rng()*(level==='lehrling' ? 16 : level==='erzmagier' ? 0.01 : profi ? 0.12 : level==='schatten' ? 3.4 : 1.7);
    scored.push({ move, u });
    if (u > bestU) { bestU = u; best = move; }
  }
  // Erzmagier: Jede Entscheidung wird per Monte-Carlo auf
  // determinierten Welten geprüft (alle Zugvarianten, nicht nur das
  // Endspiel). Runde 1 ohne Trumpf-Option ausgenommen: Dort kennt der
  // Bot seine eigene Karte nicht – Simulation wäre Schummeln.
  // Rechenzeit dorthin lenken, wo es eng ist: Ist die analytische
  // Wahl haushoch vorn (Utility-Abstand > 6), steht sie ohne
  // Simulation; bei engen Entscheidungen bekommt die Tiefen-Stufe
  // dafür mehr Welten.
  if (erz && p.bid !== null && (cardsThisRound(t) > 1 || t.trumpFirstRound)) {
    const us = scored.map(x => x.u).sort((a,b) => b - a);
    const gap = us.length > 1 ? us[0] - us[1] : Infinity;
    if (gap <= 6) {
      const mc = erzBestMove(t, seat, rng, moves, best, gap);
      if (mc) return mc;
    }
  }
  // Meister-Endspiel: Die besten analytischen Kandidaten per
  // Monte-Carlo-Rollout gegeneinander prüfen (letzte 3 Stiche).
  // Runde 1 ausgenommen: Dort kennt der Bot seine Karte nicht.
  // noMc: In Erzmagier-Rollouts spielt diese Logik nur analytisch
  // weiter und startet keine eigenen Simulationen.
  if (profi && !erz && !t.noMc && p.hand.length <= 3 && cardsThisRound(t) > 1 && p.bid !== null) {
    const cands = scored.slice().sort((a,b) => b.u - a.u).slice(0, 5).map(x => x.move);
    // Ansage erfüllt: Der ungefährlichste Zug muss immer im
    // Kandidaten-Set sein, sonst prüft die Simulation ihn nie gegen.
    if (need <= 0) {
      let safe = moves[0], safeD = Infinity;
      for (const m of moves) { const d = moveDanger(m); if (d < safeD - 1e-9) { safeD = d; safe = m; } }
      if (!cands.includes(safe)) cands.push(safe);
    }
    const mc = mcBestMove(t, seat, rng, cands);
    if (mc) return mc;
  }
  return best;
}
function botTrumpChoice(t, seat, rng, level) {
  const p = t.players[seat];
  const seen = seenCards(t, seat);
  if (level === 'erzmagier') {
    // Erzmagier: Jede Trumpf-Option wird durchgespielt (erzTrumpChoice).
    // Schlägt die Simulation fehl, greift die Meister-Wahl darunter.
    const simChoice = erzTrumpChoice(t, seat, rng);
    if (simChoice !== undefined) return simChoice;
  }
  if (level === 'bannkreis' || level === 'erzmagier') {
    // Meister: Farbe nach bestem erreichbaren Runden-Ergebnis wählen
    // (Verteilung + optimale Ansage je Farbe), nicht nur nach Mittelwert.
    const bestEvFor = trump => {
      const dist = sharpenDist(estimateHandParts(t, p.hand, trump, seen).probs);
      let ev = -Infinity;
      for (let n = 0; n <= p.hand.length; n++) ev = Math.max(ev, expectedScoreFromDist(dist, 0, n));
      return ev;
    };
    let bestSuit = SUITS[0], bestEV = -Infinity;
    for (const s of SUITS) { const ev = bestEvFor(s); if (ev > bestEV) { bestEV = ev; bestSuit = s; } }
    if (t.pending.reason === 'werwolf' && bestEvFor(null) >= bestEV - 2) return 'none';
    return bestSuit;
  }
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
function botWolkeDelta(t, seat, level) {
  const p = t.players[seat];
  if (level === 'erzmagier') {
    // Erzmagier: Korrektur-Richtung aus der Rollout-Verteilung der
    // Resthand (erzWolkeDelta braucht den Tisch-RNG nicht, nutzt aber
    // denselben Zufallsstrom wie die anderen Entscheidungen).
    const simDelta = erzWolkeDelta(t, seat, tableRng(t));
    if (simDelta !== null) return simDelta;
  }
  if (level === 'bannkreis' || level === 'erzmagier') {
    // Meister: Korrektur-Richtung aus der Stich-Verteilung der Resthand.
    const dist = sharpenDist(estimateHandParts(t, p.hand, t.trump, seenCards(t, seat)).probs);
    const up = p.bid+1 <= cardsThisRound(t) ? expectedScoreFromDist(dist, p.tricks, p.bid+1) : -Infinity;
    const down = p.bid-1 >= 0 ? expectedScoreFromDist(dist, p.tricks, p.bid-1) : -Infinity;
    return up >= down ? 1 : -1;
  }
  const rest = p.hand.length;
  const future = estimateHand(t, p.hand, t.trump, seenCards(t, seat));
  const projected = p.tricks + Math.min(future, rest);
  const up = p.bid+1<=cardsThisRound(t) ? bidUtility(projected, p.bid+1, Math.max(1,rest)) : -Infinity;
  const down = p.bid-1>=0 ? bidUtility(projected, p.bid-1, Math.max(1,rest)) : -Infinity;
  return up >= down ? 1 : -1;
}
// Karte zum Abgeben (Klingentänzer/Dieb): die Karte, deren Verlust uns am
// wenigsten wehtut – NICHT die stärkste. (Die alte Logik wählte faktisch
// die wertvollste Karte und verschenkte Magier/Weltenfresser/13er.)
// Wer nichts mehr braucht (need<=0), wird dagegen gezielt gefährliche
// Gewinnkarten los, auch wenn der Empfänger davon profitiert.
function botGiveCard(t, seat, level) {
  const p = t.players[seat];
  const need = p.bid - p.tricks;
  const seen = seenCards(t, seat);
  let best = p.hand[0], bestScore = -Infinity;
  for (const id of p.hand) {
    const rest = p.hand.filter(x => x !== id);
    // Eigenständiger Wert der Karte = Geschenk-Wert für den Empfänger.
    const giftValue = estimateHandParts(t, [id], t.trump, seen).total;
    let score;
    if (level === 'erzmagier') {
      // Erzmagier: schärfere Verteilung und höherer Geschenk-Abzug –
      // er gibt noch ungern starke Karten an Gegner ab.
      const dist = sharpenDist(estimateHandParts(t, rest, t.trump, seen).probs, 1.45);
      score = expectedScoreFromDist(dist, p.tricks, p.bid) - 6.5 * giftValue;
    } else if (level === 'bannkreis') {
      const dist = sharpenDist(estimateHandParts(t, rest, t.trump, seen).probs);
      score = expectedScoreFromDist(dist, p.tricks, p.bid) - 5.5 * giftValue;
    } else if (need <= 0) {
      // Resthand soll möglichst wenige Zwangsstiche behalten.
      score = -estimateHand(t, rest, t.trump, seen) - 0.3 * giftValue;
    } else {
      score = estimateHand(t, rest, t.trump, seen) - 0.8 * giftValue;
    }
    if (score > bestScore) { bestScore = score; best = id; }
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
    } else chooseTrump(t, seat, botTrumpChoice(t, seat, rng, styleOf(seat)), rng);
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
      // Ziel: wer viel angesagt hat / stark wirkt, hat eher gute Karten.
      // Meister stiehlt zusätzlich bevorzugt beim Spielstand-Führenden.
      const scoreBonus = x => (styleOf(seat) === 'bannkreis' || styleOf(seat) === 'erzmagier') ? x.score * 0.02 : 0;
      target = targets.slice().sort((a,b)=>
        (estimatedNeed(t,seat,b.seat)+b.hand.length*0.15+scoreBonus(b)) - (estimatedNeed(t,seat,a.seat)+a.hand.length*0.15+scoreBonus(a)))[0];
      give = botGiveCard(t, seat, styleOf(seat));
    }
    diebSwap(t,seat,target.seat,give,rng); return true;
  }
  if (t.phase==='wolkeChoice' && t.players[t.pending.seat].isBot) {
    const seat=t.pending.seat, p=t.players[seat];
    const delta = styleOf(seat)==='old'
      ? (p.bid>=cardsThisRound(t)?-1 : p.bid<=0?1 : p.tricks>=p.bid?1:-1)
      : botWolkeDelta(t, seat, styleOf(seat));
    wolkeAdjust(t,seat,delta,rng); return true;
  }
  if (t.phase==='jongleurPass') {
    const bot=t.players.find(p=>p.isBot && !(p.seat in t.pending.choices));
    if (bot) {
      const give = styleOf(bot.seat)==='old'
        ? bot.hand.slice().sort((a,b)=>(CARDS[a].value||0)-(CARDS[b].value||0))[0]
        : (styleOf(bot.seat)==='lehrling' && rng() < 0.45)
          ? bot.hand[Math.floor(rng()*bot.hand.length)] // Lehrling gibt planlos ab
          : botGiveCard(t, bot.seat, styleOf(bot.seat));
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
    tournament:!!t.tournament, einfarbig:!!t.einfarbig, grossmagier:!!t.grossmagier, trumpFirstRound:!!t.trumpFirstRound, difficulty:t.difficulty||'schatten', difficultyLabel:t.difficultyLabel||DIFFICULTIES[t.difficulty||'schatten'].label, tempo:t.tempo||'normal', tempoFactor:t.tempoFactor||1, announce:t.announce||'normal', announceFactor:t.announceFactor||1, tutorial:!!t.tutorial, tutorialSpecial:!!t.tutorialSpecial, cardsThisRound:cardsThisRound(t),
    dealer:t.dealer, leader:t.leader, current:t.current, trump:t.trump, trumpCard:t.trumpCard,
    pot:t.pot, version:t.version, mySeat:seat, hostSeat: t.hostSeat ?? 0, paused:!!t.paused, pausedBy:t.pausedBy ?? null, forbiddenBid: seat===t.current?forbiddenBid(t):null,
    pending: t.pending ? { type:t.pending.type, seat:t.pending.seat ?? null, reason:t.pending.reason || null,
      choices: t.pending.choices ? Object.keys(t.pending.choices).map(Number) : undefined,
      special: t.pending.type === 'tutInfo' ? t.pending.special : undefined,
      infoCard: t.pending.type === 'tutInfo' ? t.pending.cardId : undefined,
      infoSeq: t.pending.type === 'tutInfo' ? t.pending.seq : undefined } : null,
    trick: t.trick, lastTrick:t.lastTrick, emotes:t.emotes || [],
    daily:!!t.daily, dailyDate:t.dailyDate || null, dev:!!t.dev, rematchId:t.rematchId || null, series:t.series || null,
    rankingAward: t.rankingAward || null, achievementAward:t.achievementAward || null, dailyAward:t.dailyAward || null, events:t.events.filter(ev=>ev.seat===null||ev.seat===seat), history:t.history,
    legal: seat!==null ? legalCards(t,seat) : [],
    players: t.players.map(p=>({
      seat:p.seat, name:p.name, isBot:p.isBot, isGuest:!!p.isGuest, claimed:p.claimed, ready:!!p.ready,
      avatar:p.avatar || null, avatarImg:p.avatarImg || '', title:p.title || '', color:p.color || '', cardBack:p.cardBack || 'standard',
      profileId: p.seat===seat ? (p.profileId || null) : null,
      aiResident: p.aiResident || null,
      // Verdeckt: fremde Ansagen erst nach dem Aufdecken. Geheim: erst am
      // Rundenende. Eigene Ansage sieht man immer.
      bid: knownBid(t, seat, p.seat), bidDone: p.bid !== null, tricks:knownTricks(t, seat, p.seat),
      score:p.score, handCount:p.hand.length,
      hand: p.seat===seat ? (forehead?[]:p.hand) : (forehead?p.hand:[]),
      foreheadHidden: p.seat===seat && forehead,
      // Stirn-Runde: NEU-Markierung würde die eigene verdeckte Karte verraten
      newCardId: p.seat===seat && !forehead ? p.newCardId : null,
    })),
  };
}
module.exports = { BOT_PROFILES, BOT_NAMES, pickBotProfiles, AVATARS, PROFILE_TITLES, PROFILE_COLORS, CARD_BACKS, EMOTES, sendEmote, seedFromString, tableRng, dealRng, normalizeProfile, cardsThisRound, SUITS, SUIT_LABEL, SPECIALS, SPECIAL_LABEL, MODES, BID_MODES, DIFFICULTIES, normalizeDifficulty, normalizePaceOptions, TEMPOS, ANNOUNCE_DURATIONS, normalizeBidMode, knownBid, knownTricks, buildDeck, normalizeMode, CARDS, cardLabel, createTable, updateLobbySettings, joinTable, startGame, nextRound,
  DAILY_VARIANTS, dailyVariant,
  chooseTrump, bid, forbiddenBid, legalCards, playCard, diebSwap, tutAck, TUT_SPECIAL_PLAN, TUT_SPECIAL_CHUNKS, finishTrick, collectTrick, wolkeAdjust,
  jongleurPass, botStep, botBid, botPlay, estimateHand, round1WinProb, viewFor, trickResult, ACTION_DELAY, leaveTable };
