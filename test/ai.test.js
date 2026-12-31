'use strict';
// Lebendige Welt: Stamm-KI-Spieler mit Gamer-Tags in wildem Mix
// (DE + EN, kurze Tags, Wort-Kombis, klein geschriebene und gestylte
// Varianten – kein erkennbares System) haben persistente Profile
// (ai: true), sind zeitweise online und spielen untereinander – aber
// nie in der Menschen-Liga/Tages-Rangliste, keine
// Freundschaftsanfragen und keine DMs mit ihnen.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shadowtrick-ai-'));
process.env.PORT = '0';
process.env.SHADOWTRICK_RANKING_FILE = path.join(tmp, 'ranking.json');
process.env.SHADOWTRICK_STATE_FILE = path.join(tmp, 'tables.json');

const R = require('../ranking');
const E = require('../engine');

// Deterministischer Zufall für reproduzierbare Simulation.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// --- Seeden: 27 Bewohner, wilder Gamer-Tag-Mix, ai-Markierung ---
{
  const store = R.emptyStore();
  assert.strictEqual(R.aiProfiles(store).length, 0, 'frischer Store ohne KI');
  const created = R.seedAiResidents(store);
  assert.strictEqual(created, 27, '27 KI-Bewohner angelegt');
  assert.strictEqual(R.seedAiResidents(store), 0, 'Seeden ist idempotent');
  const residents = R.aiProfiles(store);
  assert.strictEqual(residents.length, 27, '27 KI-Profile im Store');
  const fantasyNames = new Set(E.BOT_PROFILES.map(b => b.name));
  // Stil-Regel (Dennis, finale Kalibrierung): WILDER Mix ohne
  // erkennbares System – DE + EN gemischt: kurze Tags, Wort-Kombis
  // (CamelCase), klein geschriebene Tags, gestylte Varianten.
  // Verboten: die alte Einheits-Formel Initialen+Ziffern („le04“,
  // „mi.12“ & Co.), volle/brave Vornamen und Fantasy-Figuren.
  // Einzelne gestylte Zahlen-Tags („1Tap“, „Fehler404“) sind erlaubt.
  const codeFormel = /^[A-Za-z]{2}[._]?\d{2}$/; // alte Einheits-Formel: 2 Buchstaben + 2 Ziffern
  const verboteneNamen = ['Leon', 'Lukas', 'Mia', 'Emma', 'Finn', 'Hanna', 'Jonas', 'Lea',
    'Tim', 'Laura', 'Max', 'Sophie', 'Sophia', 'Elias', 'Marie', 'Lena', 'Paul', 'Felix',
    'Noah', 'Ben', 'Luis', 'Anna', 'Clara', 'David', 'Simon', 'Julia', 'Nico', 'Lisa', 'Lara'];
  const alteTags = ['le04', 'lu07', 'mi.12', 'Emmi', 'Fynn', 'ha03', 'Jo05', 'Leax', 'ti08',
    'Milo', 'Maxx', 'so09', 'el06', 'Mika', 'Nala', 'pa08', 'fe03', 'no04', 'be99', 'Lio',
    'Nia', 'Kira', 'da.07', 'si10', 'Juna', 'ni.06', 'Ivy'];
  const zahlenTagsErlaubt = new Set(['1Tap', 'Fehler404']); // gestylte Ausnahmen mit Zahl
  for (const p of residents) {
    assert.strictEqual(p.ai, true, 'KI-Profil ist als ai markiert: ' + p.id);
    assert.ok(!fantasyNames.has(p.name), 'kein Fantasy-Name aus dem Bot-Pool: ' + p.name);
    assert.ok(p.name.length >= 3 && p.name.length <= 14, 'Tag-Länge im Rahmen (3–14): ' + p.name);
    assert.ok(!codeFormel.test(p.name), 'keine Initialen+Ziffern-Formel mehr: ' + p.name);
    assert.ok(!alteTags.includes(p.name), 'kein Tag der alten Generation mehr: ' + p.name);
    assert.ok(!verboteneNamen.includes(p.name), 'kein voller/braver Vorname mehr: ' + p.name);
    if (/\d/.test(p.name))
      assert.ok(zahlenTagsErlaubt.has(p.name), 'Zahl nur in gestylten Ausnahme-Tags: ' + p.name);
    assert.ok(E.AVATARS.includes(p.avatar), 'normales Profil-Avatar: ' + p.avatar);
    assert.ok(p.id.startsWith('ai-'), 'stabile KI-ID: ' + p.id);
    assert.deepStrictEqual(p.categories, {}, 'KI startet ohne Menschen-Kategorien');
    assert.strictEqual(p.ladder.games, 0, 'KI startet ohne Liga-Spiele');
  }
  const names = residents.map(p => p.name);
  for (const n of ['Nox', 'FrostyVolt', 'miesepeter', 'Vexa', 'TurboSchnecke', 'hxze',
    'QuietStorm', 'Pausenbrot', '1Tap', 'Pesto', 'Starkk', 'SnackScout', 'Onyx', 'Keksdose',
    'Nxva', 'LagMuffin', 'Frostyy', 'Donnerwetter', 'famos', 'PixelPilgrim', 'SofaSurfer',
    'kyro', 'Fehler404', 'Bolt', 'mondlicht', 'Rogue', 'Zimtschnecke'])
    assert.ok(names.includes(n), 'Gamer-Tag vorhanden: ' + n);
  assert.strictEqual(new Set(names).size, names.length, 'keine doppelten Bewohner-Namen');
  assert.strictEqual(new Set(names.map(n => n.toLowerCase())).size, names.length,
    'keine doppelten Bewohner-Namen (auch nicht nur anders geschrieben)');
  // Streuung der Stile: Kein Stil darf den Pool dominieren, und alle
  // Stil-Familien müssen vorkommen – sonst sähe es wieder nach
  // System aus.
  const camelCase = names.filter(n => /[a-zäöü][A-ZÄÖÜ]/.test(n)).length;
  const klein = names.filter(n => n === n.toLowerCase() && /[a-zäöü]/.test(n)).length;
  const kurz = names.filter(n => n.length <= 5 && !/\d/.test(n)).length;
  const mitZahl = names.filter(n => /\d/.test(n));
  assert.ok(camelCase >= 5, 'genug Wort-Kombis (CamelCase) im Mix: ' + camelCase);
  assert.ok(klein >= 4, 'genug klein geschriebene Tags im Mix: ' + klein);
  assert.ok(kurz >= 5, 'genug kurze Tags im Mix: ' + kurz);
  assert.ok(mitZahl.length >= 1 && mitZahl.length <= 3,
    'nur einzelne Zahlen-Tags im Mix: ' + mitZahl.join(', '));
  assert.ok(camelCase <= names.length / 2 && klein <= names.length / 2 && kurz <= names.length / 2,
    'kein Stil dominiert den Pool (CamelCase ' + camelCase + ', klein ' + klein + ', kurz ' + kurz + ')');
  assert.strictEqual(new Set(residents.map(p => p.id)).size, residents.length, 'keine doppelten Bewohner-IDs');
  for (const id of ['ai-leon-k', 'ai-lukas-m', 'ai-mia-s', 'ai-emma-l', 'ai-finn-b', 'ai-hanna-r', 'ai-jonas-w',
    'ai-lea-h', 'ai-tim-g', 'ai-laura-n', 'ai-max-f', 'ai-sophie-a', 'ai-elias-d', 'ai-marie-p'])
    assert.ok(store.players[id] && store.players[id].ai, 'alter Bewohner unverändert vorhanden: ' + id);
  // Nach einem Komplett-Reset (frischer Store) entstehen sie neu.
  const fresh = R.emptyStore();
  R.seedAiResidents(fresh);
  assert.strictEqual(R.aiProfiles(fresh).length, 27, 'nach Reset neu geseedet');
  console.log('OK KI-Welt: Seeden, wilder Gamer-Tag-Mix ohne System, ai-Markierung, Reset-Neuanlage');
}

// --- Umbenennung: Live-Bestand mit den alten Tags wird über die
// stabile KI-ID auf den neuen Mix umbenannt, Stats bleiben ---
{
  const store = R.emptyStore();
  R.seedAiResidents(store);
  // Live-Altbestand simulieren: Namen auf die vorherige Generation
  // (einheitliche Initialen+Ziffern-Tags) zurücksetzen und
  // Fortschritt anlegen.
  const altNamen = { 'ai-leon-k': 'le04', 'ai-lukas-m': 'lu07', 'ai-mia-s': 'mi.12',
    'ai-emma-l': 'Emmi', 'ai-finn-b': 'Fynn', 'ai-hanna-r': 'ha03',
    'ai-jonas-w': 'Jo05', 'ai-lea-h': 'Leax', 'ai-tim-g': 'ti08',
    'ai-laura-n': 'Milo', 'ai-max-f': 'Maxx', 'ai-sophie-a': 'so09',
    'ai-elias-d': 'el06', 'ai-marie-p': 'Mika', 'ai-lena': 'Nala',
    'ai-paul': 'pa08', 'ai-felix': 'fe03', 'ai-noah': 'no04', 'ai-ben': 'be99',
    'ai-luis': 'Lio', 'ai-anna': 'Nia', 'ai-clara': 'Kira', 'ai-david': 'da.07',
    'ai-simon': 'si10', 'ai-julia': 'Juna', 'ai-nico': 'ni.06', 'ai-lisa': 'Ivy' };
  for (const p of R.aiProfiles(store)) if (altNamen[p.id]) p.name = altNamen[p.id];
  const leon = store.players['ai-leon-k'];
  leon.xp = 250;
  leon.aiStats.games = 7; leon.aiStats.wins = 3; leon.aiStats.points = 180;
  const created = R.seedAiResidents(store);
  assert.strictEqual(created, 0, 'Umbenennung legt keine neuen Profile an');
  assert.strictEqual(R.aiProfiles(store).length, 27, 'weiterhin genau 27 KI-Profile (keine Duplikate)');
  const defById = new Map(R.AI_RESIDENTS.map(d => [d.id, d.name]));
  for (const p of R.aiProfiles(store))
    assert.strictEqual(p.name, defById.get(p.id), 'Name entspricht der Definition: ' + p.id);
  assert.strictEqual(store.players['ai-leon-k'].name, 'Nox', 'Bestand wurde umbenannt');
  assert.strictEqual(store.players['ai-leon-k'].xp, 250, 'EP bleibt bei Umbenennung erhalten');
  assert.strictEqual(store.players['ai-leon-k'].aiStats.games, 7, 'KI-Spiele bleiben erhalten');
  assert.strictEqual(store.players['ai-leon-k'].aiStats.wins, 3, 'KI-Siege bleiben erhalten');
  assert.strictEqual(store.players['ai-marie-p'].name, 'Keksdose', 'auch letzter Stamm-Bewohner umbenannt');
  assert.strictEqual(store.players['ai-lara'], undefined, 'ai-lara („Luna“) existiert nach dem Seed NICHT mehr im Pool (Dennis, 31.12.2026: echte Spielerin heißt so)');
  // Die Umbenennung darf die einmalige Reset-Migration NICHT erneut
  // auslösen: Flag bleibt gesetzt, Fortschritt bleibt stehen.
  assert.strictEqual(store.aiProgressResetV1, true, 'Reset-Flag bleibt nach der Umbenennung gesetzt');
  R.ensureStore(store);
  assert.strictEqual(store.players['ai-leon-k'].xp, 250, 'kein erneuter Reset durch die Umbenennung');
  assert.strictEqual(store.players['ai-leon-k'].aiStats.games, 7, 'Statistik auch nach ensureStore intakt');
  console.log('OK KI-Welt: Umbenennung des Bestands über stabile IDs, Statistiken bleiben, Reset-Flag bleibt');
}

// --- Entfernung: Bewohner außerhalb des Pools wird gelöscht
// (Dennis, 31.12.2026: „Luna“/ai-lara raus – eine echte Spielerin
// heißt Luna, Verwechslungsgefahr). Ein menschliches Profil namens
// „Luna“ darf dabei NIE angefasst werden. ---
{
  const store = R.emptyStore();
  R.seedAiResidents(store);
  assert.strictEqual(R.aiProfiles(store).length, 27, 'Ausgangslage: 27 Bewohner');
  assert.strictEqual(store.players['ai-lara'], undefined, 'ai-lara wird gar nicht erst angelegt');
  // Altbestand simulieren: ai-lara liegt noch im Store (mit
  // Fortschritt und Online-Eintrag), wie vor dem Update live.
  store.players['ai-lara'] = { id: 'ai-lara', name: 'Luna', avatar: 'gruen-13', title: '',
    color: '#7a9cc6', categories: {}, ai: true };
  R.ensureStore(store); // normalisiert das Profil (Fortschritts-Felder)
  store.players['ai-lara'].xp = 500;
  store.aiOnline['ai-lara'] = true;
  // Dazu die echte Spielerin Luna (menschliches Profil, kein ai).
  const humanLuna = R.upsertProfile(store, { id: 'mensch-luna', name: 'Luna', avatar: 'rot-zauberer' });
  humanLuna.xp = 321;
  const created = R.seedAiResidents(store);
  assert.strictEqual(created, 0, 'Entfernung legt keine neuen Profile an');
  assert.strictEqual(store.players['ai-lara'], undefined, 'ai-lara-Profil ist gelöscht');
  assert.ok(!('ai-lara' in store.aiOnline), 'ai-lara-Online-Eintrag ist gelöscht');
  assert.strictEqual(R.aiProfiles(store).length, 27, 'weiterhin genau 27 Bewohner');
  assert.ok(!R.aiProfiles(store).some(p => p.name === 'Luna'), 'kein Bewohner heißt mehr „Luna“');
  assert.strictEqual(store.players['mensch-luna'].name, 'Luna', 'echte Spielerin „Luna“ bleibt bestehen');
  assert.strictEqual(store.players['mensch-luna'].xp, 321, 'echte Spielerin „Luna“: Fortschritt unberührt');
  assert.ok(!store.players['mensch-luna'].ai, 'echtes Profil bleibt ohne ai-Markierung');
  // Idempotent: ein zweiter Seed ändert nichts mehr.
  assert.strictEqual(R.seedAiResidents(store), 0, 'Entfernung ist idempotent');
  assert.strictEqual(R.aiProfiles(store).length, 27, 'nach zweitem Seed weiterhin 27 Bewohner');
  assert.strictEqual(store.players['ai-lara'], undefined, 'ai-lara bleibt auch nach zweitem Seed weg');
  console.log('OK KI-Welt: Bewohner außerhalb des Pools gelöscht (ai-lara/„Luna“), echte Spielerin „Luna“ unberührt');
}

// --- Einmaliger Level-Reset aller Bewohner (Dennis) ---
{
  const store = R.emptyStore();
  R.seedAiResidents(store);
  const human = R.upsertProfile(store, { id: 'mensch-reset', name: 'Ka05', avatar: 'rot-zauberer' });
  R.ensureStore(store); // normalisieren, bevor Fortschritt gesetzt wird
  // Fortschritt aufbauen, wie er vor dem Update live stand.
  const leon = store.players['ai-leon-k'];
  leon.xp = 2600; leon.ladder.points = 87; leon.ladder.games = 40; leon.ladder.wins = 18;
  leon.aiStats = { games: 55, wins: 20, points: 900, streak: 2, bestStreak: 6, lossStreak: 0, bestLossStreak: 3 };
  leon.achievements = { 'first-win': 111, 'wins-10': 222 };
  leon.categories = { 'bots-leicht': { points: 10, games: 1, wins: 1, bestStreak: 1, streak: 1 } };
  const lisa = store.players['ai-lisa'];
  lisa.xp = 800; lisa.aiStats.games = 12; lisa.achievements = { 'first-win': 333 };
  human.xp = 1234; human.ladder.points = 64; human.ladder.games = 9; human.ladder.wins = 4;
  human.achievements = { 'first-win': 999 };
  human.categories = { online: { points: 300, games: 9, wins: 4, bestStreak: 2, streak: 1 } };
  // Altes Store-Dokument simulieren: Es kennt das Migrations-Flag
  // nicht (wurde von der alten Version geschrieben).
  delete store.aiProgressResetV1;
  const humanBefore = JSON.stringify(human);
  const identitaet = { name: leon.name, avatar: leon.avatar, color: leon.color };
  R.ensureStore(store); // ← die einmalige Migration läuft
  assert.strictEqual(store.aiProgressResetV1, true, 'Migrations-Flag ist gesetzt');
  for (const p of R.aiProfiles(store)) {
    assert.strictEqual(p.xp, 0, 'Bewohner startet bei 0 EP: ' + p.id);
    assert.strictEqual(R.progressForXp(p.xp).level, 1, 'Bewohner ist Level 1: ' + p.id);
    assert.strictEqual(p.ladder.points, R.LADDER_START, 'Liga-Startwert wie neues Profil: ' + p.id);
    assert.strictEqual(p.ladder.games, 0, 'keine Liga-Spiele nach Reset: ' + p.id);
    assert.strictEqual(p.ladder.wins, 0, 'keine Liga-Siege nach Reset: ' + p.id);
    assert.deepStrictEqual(p.aiStats, R.emptyAiStats(), 'Simulations-Statistik genullt: ' + p.id);
    assert.deepStrictEqual(p.achievements, {}, 'Erfolge genullt: ' + p.id);
    assert.deepStrictEqual(p.categories, {}, 'Kategorien genullt: ' + p.id);
  }
  // Identität der Bewohner bleibt (Name/Avatar/Farbe an der ID).
  assert.strictEqual(leon.name, identitaet.name, 'Name bleibt an der ID');
  assert.strictEqual(leon.avatar, identitaet.avatar, 'Avatar bleibt');
  assert.strictEqual(leon.color, identitaet.color, 'Farbe bleibt');
  // Menschliches Profil ist nachweislich zu 100 % unberührt.
  assert.strictEqual(JSON.stringify(human), humanBefore, 'Menschen-Profil vom Reset unberührt');
  assert.strictEqual(human.xp, 1234, 'Menschen-EP unverändert');
  // Zweiter Start (nächster Deploy) darf NICHT erneut zurücksetzen.
  leon.xp = 300; lisa.aiStats.games = 5;
  R.ensureStore(store);
  assert.strictEqual(leon.xp, 300, 'kein zweiter Reset bei späteren Starts');
  assert.strictEqual(lisa.aiStats.games, 5, 'neuer Bewohner-Fortschritt bleibt erhalten');
  console.log('OK KI-Welt: einmaliger Level-Reset (nur Bewohner), Menschen unberührt, kein Doppel-Reset');
}

// --- Bewohner-Tempo: halbe EP-Rate + eigene, stabile Faktoren ---
{
  assert.strictEqual(R.AI_XP_RATE, 0.5, 'EP-Rate ist die halbe');
  const factors = R.AI_RESIDENTS.map(d => R.aiTempoFactor(d.id));
  for (const f of factors)
    assert.ok(f >= 0.4 && f <= 1.4, 'Tempo-Faktor im Band 0,4–1,4: ' + f);
  assert.ok(Math.max(...factors) - Math.min(...factors) >= 0.5,
    'Tempo-Faktoren streuen sichtbar: ' + Math.min(...factors) + ' bis ' + Math.max(...factors));
  assert.ok(new Set(factors).size >= 10, 'viele unterschiedliche Faktoren: ' + new Set(factors).size);
  for (const d of R.AI_RESIDENTS)
    assert.strictEqual(R.aiTempoFactor(d.id), R.aiTempoFactor(d.id),
      'Faktor ist über Aufrufe/Neustarts stabil: ' + d.id);
  console.log('OK KI-Welt: Tempo-Faktoren 0,4–1,4, pro Bewohner verschieden und stabil');
  // Exakter Alt/Neu-Vergleich der EP-Vergabe: Alle Erfolge vorab
  // freischalten, damit nur die Spiel-EP zählt. Alt gab es pro Partie
  // 20 + 2·Runden + Platz-Bonus; neu muss exakt
  // round(alt · 0,5 · Tempo-Faktor) herauskommen – und weniger sein.
  const store = R.emptyStore();
  R.seedAiResidents(store);
  const unlockIds = ['first-win', 'wins-10', 'wins-25', 'wins-50', 'games-25', 'games-100',
    'streak-3', 'streak-5', 'streak-10', 'loss-3', 'loss-5', 'loss-10'];
  for (const p of R.aiProfiles(store)) {
    p.achievements = {};
    for (const id of unlockIds) p.achievements[id] = 1;
    p.aiStats = { games: 200, wins: 80, points: 5000, streak: 0, bestStreak: 12, lossStreak: 0, bestLossStreak: 12 };
    p.xp = 0;
  }
  const rand = mulberry32(1234);
  for (let m = 0; m < 8; m++) {
    const before = new Map(R.aiProfiles(store).map(p => [p.id, p.xp]));
    const match = R.aiSimulateMatch(store, rand);
    assert.ok(match, 'Partie simuliert');
    for (const r of match.players) {
      const alt = 20 + match.rounds * 2
        + (r.place === 1 ? 50 : r.place === 2 ? 30 : r.place >= match.players.length ? 5 : 15);
      const expected = Math.round(alt * R.AI_XP_RATE * R.aiTempoFactor(r.id));
      const gained = store.players[r.id].xp - before.get(r.id);
      assert.strictEqual(gained, expected,
        `EP halbiert × Faktor (${r.id}): ${gained} = ${expected} (alt: ${alt})`);
      assert.ok(gained < alt, 'neu gibt weniger EP als alt: ' + r.id);
    }
  }
  console.log('OK KI-Welt: EP-Vergabe exakt halbiert × eigenem Tempo-Faktor (Alt/Neu-Vergleich)');
  // Langstrecke: Die Level streuen sichtbar auseinander, und die EP
  // pro Teilnahme liegt im Mittel klar unter der alten Vergabe
  // (alt im Schnitt ~67 EP/Teilnahme inkl. Platz-Bonus).
  const langStore = R.emptyStore();
  R.seedAiResidents(langStore);
  const randL = mulberry32(2024);
  let teilnahmen = 0;
  for (let i = 0; i < 400; i++) {
    const m = R.aiSimulateMatch(langStore, randL);
    if (m) teilnahmen += m.players.length;
  }
  const langRes = R.aiProfiles(langStore);
  const avgXp = langRes.reduce((s, p) => s + p.xp, 0) / teilnahmen;
  assert.ok(avgXp < 50, 'EP/Teilnahme im Mittel deutlich unter alt (~67): ' + avgXp.toFixed(1));
  assert.ok(avgXp > 10, 'EP/Teilnahme bleibt klar positiv: ' + avgXp.toFixed(1));
  const levels = langRes.map(p => R.progressForXp(p.xp).level);
  assert.ok(Math.max(...levels) - Math.min(...levels) >= 2,
    'Level streuen sichtbar auseinander: ' + Math.min(...levels) + ' bis ' + Math.max(...levels));
  console.log('OK KI-Welt: Langstrecke – halbes Tempo, Level streuen ('
    + Math.min(...levels) + '–' + Math.max(...levels) + ', Ø ' + avgXp.toFixed(1) + ' EP/Spiel)');
}

// --- Online-Simulation: Uhrzeit-Bänder (Berlin) + Sitzungen ---
{
  // Ziel-Bänder je Uhrzeit exakt wie vorgegeben (Dennis): 17–22 Uhr
  // Spitze, 23–1 Uhr abnehmend wenige, 2–5 Uhr niemand, 6–8 Uhr nur
  // vereinzelt, ab 9 Uhr Tagesband.
  assert.deepStrictEqual(R.aiTargetBand(0), [0, 2], 'Band 0 Uhr');
  assert.deepStrictEqual(R.aiTargetBand(1), [0, 1], 'Band 1 Uhr');
  assert.deepStrictEqual(R.aiTargetBand(3), [0, 0], 'Band 3 Uhr');
  assert.deepStrictEqual(R.aiTargetBand(5), [0, 0], 'Band 5 Uhr');
  assert.deepStrictEqual(R.aiTargetBand(7), [0, 2], 'Band 7 Uhr');
  assert.deepStrictEqual(R.aiTargetBand(10), [3, 5], 'Band 10 Uhr');
  assert.deepStrictEqual(R.aiTargetBand(14), [4, 7], 'Band 14 Uhr');
  assert.deepStrictEqual(R.aiTargetBand(20), [6, 9], 'Band 20 Uhr');
  assert.deepStrictEqual(R.aiTargetBand(23), [2, 4], 'Band 23 Uhr');
  // Zielwert liegt immer im Band, egal welcher Zufallswert kommt.
  const randB = mulberry32(11);
  for (let i = 0; i < 200; i++) {
    for (const h of [0, 3, 7, 10, 14, 20, 23]) {
      const [lo, hi] = R.aiTargetBand(h);
      const t = R.aiTargetCount(h, randB);
      assert.ok(t >= lo && t <= hi, `Zielwert im Band (${h} Uhr): ${t}`);
    }
  }
  // Tagessimulation mit laufender Uhr (die Sitzungen brauchen echte
  // Zeit): Von leer zur Abend-Spitze, nachts läuft alles aus, früh
  // nur vereinzelt, mittags Tagesband. Pro Takt ändern sich
  // höchstens 2 Plätze (Kommen + Gehen zusammen).
  const store = R.emptyStore();
  R.seedAiResidents(store);
  const rand = mulberry32(42);
  let now = 1700000000000;
  const runTicks = (hour, n, stepMin = 5) => {
    let prev = R.aiOnlineIds(store).length;
    for (let i = 0; i < n; i++) {
      now += stepMin * 60e3;
      R.aiRotateOnline(store, rand, { hour, now });
      const cur = R.aiOnlineIds(store).length;
      assert.ok(Math.abs(cur - prev) <= 2,
        `Schrittweite pro Takt ≤ 2 (${hour} Uhr): ${prev} → ${cur}`);
      prev = cur;
    }
    return prev;
  };
  const evening = runTicks(20, 30); // 2,5 h Abendspitze
  assert.ok(evening >= 6 && evening <= 9, 'Abends im Band 6–9: ' + evening);
  const night = runTicks(3, 36); // 3 h Nacht: Sitzungen laufen aus, niemand kommt neu
  assert.strictEqual(night, 0, 'Nachts (2–5 Uhr) ist niemand online: ' + night);
  const morning = runTicks(7, 24); // 2 h früher Morgen
  assert.ok(morning <= 2, 'Früh morgens nur vereinzelt (0–2): ' + morning);
  const midday = runTicks(14, 30); // 2,5 h Mittag
  assert.ok(midday >= 4 && midday <= 7, 'Mittags im Band 4–7: ' + midday);
  for (const id of R.aiOnlineIds(store)) {
    assert.strictEqual(R.aiIsOnline(store, id), true, 'aiIsOnline stimmt: ' + id);
    assert.strictEqual(R.publicProfile(store, id).online, true, 'Profil zeigt online: ' + id);
  }
  console.log('OK KI-Welt: Uhrzeit-Bänder (nachts 0 … abends 6–9), Übergänge ≤ 2 pro Takt');
  // Individuelle Färbung: Die Schwerpunkte der Bewohner unterscheiden
  // sich; wer spät abends (0 Uhr) neu dazukommt, ist Nacht-/Abend-Typ,
  // wer früh (7 Uhr) kommt, Morgen-/Tag-Typ.
  const types = new Set(R.aiProfiles(store).map(p => R.aiDayType(p.id)));
  assert.ok(types.size >= 3, 'Bewohner haben unterschiedliche Tages-Schwerpunkte: ' + [...types].join(','));
  const lateStore = R.emptyStore();
  R.seedAiResidents(lateStore);
  const randL = mulberry32(3);
  let ln = 1700000000000; const lateSeen = new Set();
  for (let i = 0; i < 6; i++) { ln += 10 * 60e3; R.aiRotateOnline(lateStore, randL, { hour: 0, now: ln }); for (const id of R.aiOnlineIds(lateStore)) lateSeen.add(id); }
  assert.ok(lateSeen.size >= 1, 'um 0 Uhr kommt überhaupt jemand dazu');
  for (const id of lateSeen) {
    const ty = R.aiDayType(id);
    assert.ok(ty === 'nacht' || ty === 'abend', 'Spät nur Nacht-/Abend-Typen online, nicht: ' + ty);
  }
  const mornStore = R.emptyStore();
  R.seedAiResidents(mornStore);
  const randM = mulberry32(4);
  let mn = 1700000000000; const mornSeen = new Set();
  for (let i = 0; i < 6; i++) { mn += 10 * 60e3; R.aiRotateOnline(mornStore, randM, { hour: 7, now: mn }); for (const id of R.aiOnlineIds(mornStore)) mornSeen.add(id); }
  assert.ok(mornSeen.size >= 1, 'um 7 Uhr kommt überhaupt jemand dazu');
  for (const id of mornSeen) {
    const ty = R.aiDayType(id);
    assert.ok(ty === 'morgen' || ty === 'tag', 'Morgens nur Morgen-/Tag-Typen online, nicht: ' + ty);
  }
  console.log('OK KI-Welt: individuelle Tages-Schwerpunkte (nachts andere Gesichter als morgens)');
  // Schutz: Wer in einer Partie/Lobby sitzt (protectedIds), geht
  // auch nach seinem Sitzungsende nicht offline – alle anderen schon.
  const protStore = R.emptyStore();
  R.seedAiResidents(protStore);
  const randP = mulberry32(9);
  let pn = 1700000000000;
  for (let i = 0; i < 6; i++) { pn += 5 * 60e3; R.aiRotateOnline(protStore, randP, { hour: 20, now: pn }); }
  const onlineNow = R.aiOnlineIds(protStore);
  assert.ok(onlineNow.length >= 4, 'Ausgangslage für Schutz-Test: ' + onlineNow.length);
  const keep = onlineNow[0];
  for (let i = 0; i < 12; i++) {
    pn += 10 * 60e3;
    R.aiRotateOnline(protStore, randP, { hour: 3, now: pn, target: 0, protectedIds: new Set([keep]) });
  }
  assert.deepStrictEqual(R.aiOnlineIds(protStore), [keep],
    'Nur der geschützte Bewohner bleibt online');
  console.log('OK KI-Welt: sitzende Bewohner bleiben über ihr Sitzungsende hinaus (Schutz)');
}

// --- Sitzungsdauern statt Takt-Zufall (Dennis) ---
{
  const store = R.emptyStore();
  R.seedAiResidents(store);
  const rand = mulberry32(21);
  const t0 = 1700000000000;
  // Abends kommen Bewohner online – jeder mit geplantem Sitzungsende.
  R.aiRotateOnline(store, rand, { hour: 20, now: t0 });
  const first = R.aiOnlineIds(store);
  assert.ok(first.length >= 1, 'Bewohner kommen abends online');
  for (const id of first) {
    const until = store.aiOnlineUntil[id];
    assert.ok(Number.isFinite(until), 'Sitzungsende ist gespeichert: ' + id);
    const mins = (until - t0) / 60e3;
    assert.ok(mins >= 30 && mins <= 60, 'Sitzungsdauer liegt im Fenster 30–60 Minuten: ' + mins);
  }
  // Knapp vor dem frühesten Sitzungsende ist noch niemand gegangen –
  // kein Hin-und-Her im Minutentakt mehr.
  R.aiRotateOnline(store, rand, { hour: 20, now: t0 + 29 * 60e3 });
  for (const id of first)
    assert.ok(R.aiIsOnline(store, id), 'vor Sitzungsende noch online: ' + id);
  // Nach Ablauf aller Sitzungen (auch der später gestarteten) und
  // Zielwert 0 sind alle wieder offline.
  for (let i = 0; i < 12; i++)
    R.aiRotateOnline(store, rand, { hour: 3, now: t0 + 95 * 60e3 + i * 3 * 60e3 });
  assert.strictEqual(R.aiOnlineIds(store).length, 0,
    'nach Sitzungsende gehen die Bewohner wieder offline');
  console.log('OK KI-Welt: Sitzungsdauer 30–60 Minuten, Offline erst nach dem Sitzungsende');
  // Nachtfenster 3 Uhr ab leerem Stand: Es kommt niemand online.
  const nightStore = R.emptyStore();
  R.seedAiResidents(nightStore);
  const randN = mulberry32(3);
  let nn = t0;
  for (let i = 0; i < 6; i++) { nn += 10 * 60e3; R.aiRotateOnline(nightStore, randN, { hour: 3, now: nn }); }
  assert.strictEqual(R.aiOnlineIds(nightStore).length, 0, 'um 3 Uhr ist niemand online');
  // 7 Uhr: höchstens vereinzelt (0–2), auch über viele Takte.
  const mornStore = R.emptyStore();
  R.seedAiResidents(mornStore);
  const randM = mulberry32(4);
  let mn = t0;
  for (let i = 0; i < 10; i++) { mn += 10 * 60e3; R.aiRotateOnline(mornStore, randM, { hour: 7, now: mn }); }
  assert.ok(R.aiOnlineIds(mornStore).length <= 2,
    'um 7 Uhr höchstens vereinzelt online: ' + R.aiOnlineIds(mornStore).length);
  console.log('OK KI-Welt: Nachtfenster leer (3 Uhr: 0 online), früh nur vereinzelt (7 Uhr: ≤ 2)');
}

// --- Simulierte Spiele: nur KI-Statistiken wachsen ---
{
  const store = R.emptyStore();
  R.seedAiResidents(store);
  const human = R.upsertProfile(store, { id: 'mensch-1', name: 'Dennis', avatar: 'rot-zauberer' });
  human.xp = 500;
  const humanBefore = JSON.stringify({ xp: human.xp, ladder: human.ladder, categories: human.categories });
  const rand = mulberry32(7);
  let totalGames = 0;
  for (let i = 0; i < 12; i++) {
    const m = R.aiSimulateMatch(store, rand);
    assert.ok(m && m.players.length >= 3 && m.players.length <= 6, 'Partie mit 3–6 KI-Spielern');
    totalGames += m.players.length;
  }
  const played = R.aiProfiles(store).reduce((s, p) => s + p.aiStats.games, 0);
  assert.strictEqual(played, totalGames, 'aiStats zählen alle Teilnahmen');
  assert.ok(R.aiProfiles(store).some(p => p.aiStats.wins > 0), 'es gibt KI-Siege');
  assert.ok(R.aiProfiles(store).some(p => p.xp > 0), 'KI sammeln EP/Level');
  for (const p of R.aiProfiles(store)) {
    assert.strictEqual(p.ladder.games, 0, 'KI spielt keine Liga: ' + p.name);
    assert.deepStrictEqual(p.categories, {}, 'KI hat keine Menschen-Kategorien: ' + p.name);
  }
  const humanAfter = JSON.stringify({ xp: human.xp, ladder: human.ladder, categories: human.categories });
  assert.strictEqual(humanAfter, humanBefore, 'echtes Profil bleibt unverändert');
  assert.deepStrictEqual(store.daily, {}, 'keine Tages-Wertung durch KI-Spiele');
  console.log('OK KI-Welt: simulierte Spiele verändern nur KI-Statistiken');
}

// --- Abgrenzung: keine Liga-/Tages-Rangliste, keine Anfragen/DMs ---
{
  const store = R.emptyStore();
  R.seedAiResidents(store);
  const rand = mulberry32(99);
  for (let i = 0; i < 5; i++) R.aiSimulateMatch(store, rand);
  const ai = R.aiProfiles(store)[0];
  // Selbst mit (künstlich) gesetzten Liga-/Kategorie-/Tages-Werten
  // darf kein KI-Profil in den Menschen-Listen auftauchen.
  ai.ladder.games = 3; ai.ladder.points = 90;
  ai.categories.online = { points: 500, games: 3, wins: 3, bestStreak: 3, streak: 3 };
  const today = R.berlinDateKey();
  store.daily[today] = { [ai.id]: { profileId: ai.id, score: 999, games: 1, at: Date.now() } };
  const board = R.leaderboard(store);
  assert.ok(!board.lists.ladder.some(r => r.id === ai.id), 'KI nicht in der Online-Liga');
  for (const cat of Object.keys(R.CATEGORIES))
    assert.ok(!board.lists[cat].some(r => r.id === ai.id), 'KI nicht in Liste ' + cat);
  assert.ok(!R.dailyLeaderboard(store, today).list.some(r => r.id === ai.id),
    'KI nicht in der Tages-Rangliste');

  const human = R.upsertProfile(store, { id: 'mensch-2', name: 'Sophia', avatar: 'blau-zauberer' });
  const out = R.requestFriend(store, human.id, ai.id);
  assert.strictEqual(out.ok, false, 'Anfrage an KI abgelehnt');
  assert.strictEqual(R.requestFriend(store, ai.id, human.id).ok, false, 'Anfrage von KI abgelehnt');
  assert.strictEqual(R.friendState(store, human.id, ai.id), 'none', 'kein Freundschafts-Status mit KI');
  assert.strictEqual((store.friendRequests || []).length, 0, 'keine offene Anfrage gespeichert');
  assert.throws(() => R.sendDm(store, { id: human.id, name: 'Sophia' }, ai.id, 'Hallo'),
    /keine Nachrichten/, 'DM an KI wirft');
  assert.strictEqual(R.dmThread(store, human.id, ai.id).canWrite, false, 'DM-Schreiben an KI gesperrt');
  // In der Spielersuche sind KI-Profile sichtbar (mit ai-Kennzeichen).
  const data = R.friendsData(store, human.id, '');
  const cand = data.candidates.find(c => c.id === ai.id);
  assert.ok(cand && cand.ai === true, 'KI in der Suche sichtbar und markiert');
  // Normale Freundschaft unter Menschen geht weiterhin.
  const human2 = R.upsertProfile(store, { id: 'mensch-3', name: 'Max', avatar: 'gruen-zauberer' });
  assert.strictEqual(R.requestFriend(store, human.id, human2.id).ok, true,
    'Anfrage zwischen Menschen weiterhin möglich');
  console.log('OK KI-Welt: keine Liga/Tages-Liste, keine Anfragen/DMs an KI');
}

// --- Client: keine Freundschafts-Buttons bei KI-Profilen ---
{
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const fn = appJs.slice(appJs.indexOf('function friendButtons'));
  assert.ok(fn.slice(0, 400).includes('p.ai'), 'friendButtons blendet KI-Aktionen aus');
  console.log('OK KI-Welt: Client zeigt bei KI-Profilen keine Anfragen-Buttons');
}

// --- Client: Bewohner ohne BOT-Vermerk, offene Liste zählt besetzt ---
{
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // Jede BOT-Markierung muss für Bewohner (aiResident) ausgenommen sein.
  assert.ok(!appJs.includes("isBot?' <span class=\"chip\">BOT</span>'"),
    'kein ungeschütztes BOT-Badge (playerBox/Punktetabelle)');
  assert.ok(!appJs.includes("isBot ? '<span class=\"chip\">BOT</span>'"),
    'kein ungeschütztes BOT-Badge (badge)');
  assert.ok(!appJs.includes("r.isBot?' <span class=\"chip\">BOT</span>'"),
    'kein ungeschütztes BOT-Badge (Verlauf)');
  assert.ok(appJs.includes("p.isBot && !p.aiResident ? '<span class=\"chip\">BOT</span>'"),
    'badge: BOT nur für Nicht-Bewohner');
  assert.ok(appJs.includes("(p.isBot && !p.aiResident) ? 'Bot'"),
    'Lobby-Unterzeile „Bot“ nur für Nicht-Bewohner');
  assert.ok(appJs.includes('g.occupied ?? (g.playerCount - g.freeSeats)'),
    'offene Liste zeigt die besetzten Plätze inkl. Gastgeber');
  console.log('OK KI-Welt: Client rendert Bewohner ohne BOT-Abzeichen/„Bot“-Zeile, Liste zählt besetzt korrekt');
}

// --- HTTP: Lobby zählt KI-Bewohner als online mit ---
(async () => {
  const server = require('../server');
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const ranking = server._ranking();
    const tick = server._aiWorldTick(mulberry32(5), { hour: 20 }); // feste Stunde → Online-Zahl uhrzeitunabhängig prüfbar
    assert.ok(tick.created >= 27 || R.aiProfiles(ranking).length === 27, 'Server-Takt seedet KI-Bewohner');
    const onlineCount = R.aiOnlineIds(ranking).length;
    assert.ok(onlineCount >= 2, 'nach dem Takt sind KI-Bewohner online');
    const res = await fetch(base + '/api/lobby');
    assert.strictEqual(res.status, 200, 'Lobby antwortet');
    const data = await res.json();
    assert.strictEqual(data.onlinePlayers, onlineCount,
      'Online-Anzeige zählt KI-Bewohner mit: ' + data.onlinePlayers);
    const aiInList = (data.profiles || []).filter(p => p.ai);
    assert.strictEqual(aiInList.length, 27, 'Alle Profile enthält die KI-Bewohner');
    assert.ok(aiInList.filter(p => p.online).length === onlineCount, 'Online-Status in der Liste stimmt');
    assert.ok((data.onlinePeople || []).some(p => p.ai), 'KI-Bewohner in „Gerade online“');
    console.log('OK KI-Welt: Lobby-Online-Anzeige inklusive KI-Bewohner');

    // --- KI-Lobbys: Bewohner als Gastgeber + Beitritte (Dennis) ---
    const post = async (p, b) => { const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, data: await r.json() }; };
    const zero = () => 0; // deterministisch: kleinste Zufallswerte
    const now0 = Date.now();
    // Ein Bewohner eröffnet eine offene Lobby (sichtbar wie eine Menschen-Lobby).
    const step1 = server._aiSocialStep(zero, now0);
    assert.ok(step1.hosted, 'KI-Lobby wurde eröffnet');
    const aiLobby = server._tables.get(step1.hosted);
    assert.ok(aiLobby && aiLobby.aiHost && aiLobby.phase === 'lobby', 'KI-Lobby wartet offen');
    const hostSeat = aiLobby.players[0];
    assert.ok(hostSeat.aiResident && hostSeat.isBot && hostSeat.claimed, 'Bewohner sitzt als Gastgeber');
    assert.strictEqual(hostSeat.name, ranking.players[hostSeat.aiResident].name, 'Gastgeber-Name = Bewohner-Profil');
    assert.ok(server._openGames().some(g => g.tableId === aiLobby.id && g.hostName === hostSeat.name),
      'KI-Lobby steht in der offenen Liste');
    // Sitz-Zählung der offenen Liste: Der Bewohner-Gastgeber besetzt
    // selbst Platz 1 – besetzt + frei muss die Gesamtzahl ergeben.
    const ogAi = server._openGames().find(g => g.tableId === aiLobby.id);
    assert.strictEqual(ogAi.occupied, 1, 'KI-Lobby: Gastgeber-Sitz zählt als besetzt');
    assert.strictEqual(ogAi.freeSeats, ogAi.playerCount - 1, 'KI-Lobby: freie Plätze = gesamt − 1');
    assert.strictEqual(ogAi.occupied + ogAi.freeSeats, ogAi.playerCount,
      'KI-Lobby: besetzt + frei = Plätze gesamt');
    // Immer nur eine KI-Lobby gleichzeitig.
    server._aiSocialStep(zero, now0 + 1000);
    assert.strictEqual([...server._tables.values()].filter(t => t.aiHost && t.phase === 'lobby').length, 1,
      'nur eine KI-Lobby gleichzeitig');
    // Ohne Beitritt löst sie sich nach dem Wartefenster auf (rand 0 → 3 Min).
    const step2 = server._aiSocialStep(zero, now0 + 3 * 60e3 + 1000);
    assert.ok(step2.dissolved.includes(aiLobby.id), 'KI-Lobby löst sich ohne Beitritt auf');
    assert.ok(!server._tables.has(aiLobby.id), 'KI-Lobby ist nach dem Fenster weg');

    // Neue Lobby: Mensch tritt bei → der Bewohner startet selbst.
    const now1 = now0 + 10 * 60e3;
    const step3 = server._aiSocialStep(zero, now1);
    assert.ok(step3.hosted, 'zweite KI-Lobby eröffnet');
    const aiLobby2 = server._tables.get(step3.hosted);
    const humanProf = { id: 'ki-gast-1', name: 'Gastmensch', avatar: 'rot-zauberer', title: 'Schattenwanderer', color: '#e6c877', cardBack: 'standard' };
    await post('/api/profile', { create: true, profile: humanProf });
    const joined = await post(`/api/tables/${aiLobby2.id}/join`, { name: 'Gastmensch', profile: humanProf });
    assert.strictEqual(joined.status, 200, 'Mensch kann der KI-Lobby beitreten');
    // Nach dem Beitritt: 2 besetzt, Rest frei (Summenprobe).
    const ogAi2 = server._openGames().find(g => g.tableId === aiLobby2.id);
    assert.strictEqual(ogAi2.occupied, 2, 'KI-Lobby nach Beitritt: 2 besetzt');
    assert.strictEqual(ogAi2.occupied + ogAi2.freeSeats, ogAi2.playerCount,
      'KI-Lobby nach Beitritt: besetzt + frei = Plätze gesamt');
    // Lobby-Ansicht: Der Bewohner-Sitz trägt seine Profil-Daten
    // (Level/Punkte/Liga) wie ein echtes Profil – Grundlage dafür,
    // dass der Client ihn ohne BOT-Vermerk rendert.
    const lobbyView = await (await fetch(base + `/api/tables/${aiLobby2.id}?token=${joined.data.token}`)).json();
    const resLobbySeat = lobbyView.players.find(p => p.aiResident);
    assert.ok(resLobbySeat, 'Bewohner-Sitz in der Lobby-Ansicht vorhanden');
    assert.ok(Number.isFinite(resLobbySeat.level) && resLobbySeat.level >= 1,
      'Bewohner zeigt Level wie ein Profil: ' + resLobbySeat.level);
    assert.ok(Number.isFinite(resLobbySeat.ladderPoints),
      'Bewohner zeigt Liga-Punkte wie ein Profil');
    assert.ok(resLobbySeat.league && resLobbySeat.league.label,
      'Bewohner zeigt Liga wie ein Profil');
    // Bereit-System (Dennis): Ohne „Bereit“ des Gastes startet der
    // Bewohner NIE – auch nicht nach langer Zeit (kein Zwangs-Start).
    assert.strictEqual(aiLobby2.players.find(p => p.claimed && !p.isBot).ready, false,
      'Gast startet als „nicht bereit“');
    server._aiSocialStep(zero, now1 + 1000);
    assert.strictEqual(aiLobby2.phase, 'lobby', 'kein Start ohne Bereit des Gastes');
    server._aiSocialStep(zero, now1 + 30 * 60e3);
    assert.strictEqual(aiLobby2.phase, 'lobby', 'kein Zwangs-Start nach Zeit');
    // Gast drückt „Bereit“ → der Start-Countdown läuft an; nach
    // seinem Ablauf startet der Bewohner-Gastgeber (hier: beim
    // nächsten Takt nach Fristende).
    const readyRes = await post(`/api/tables/${aiLobby2.id}/action`, { token: joined.data.token, type: 'ready', ready: true });
    assert.strictEqual(readyRes.status, 200, 'Bereit-Aktion des Gastes ok');
    const step4 = server._aiSocialStep(zero, now1 + 30 * 60e3 + 1000);
    assert.ok(step4.started.includes(aiLobby2.id) || aiLobby2.phase !== 'lobby',
      'KI-Gastgeber startet nach dem Bereit des Gastes');
    assert.notStrictEqual(aiLobby2.phase, 'lobby', 'Spiel läuft nach dem KI-Start');
    const resSeat = aiLobby2.players.find(p => p.aiResident);
    assert.ok(resSeat && resSeat.isBot && resSeat.name === ranking.players[resSeat.aiResident].name,
      'Bewohner spielt mit seiner Identität am Tisch');
    // Tisch-Ansicht: Bewohner mit Profil-Zeile (Level/Punkte/Liga),
    // Füll-Bot als Gegenprobe ohne Profil-Daten (bleibt BOT).
    const gameView = await (await fetch(base + `/api/tables/${aiLobby2.id}?token=${joined.data.token}`)).json();
    const resView = gameView.players.find(p => p.aiResident);
    assert.ok(resView && resView.isBot, 'Bewohner bleibt intern Bot (Wertung)');
    assert.ok(Number.isFinite(resView.level) && resView.level >= 1
      && Number.isFinite(resView.ladderPoints) && resView.league && resView.league.label,
      'Bewohner-Sitz am Tisch trägt Profil-Zeile (Level/Punkte/Liga)');
    const fillBot = gameView.players.find(p => p.isBot && !p.aiResident);
    assert.ok(fillBot, 'Füll-Bot am Tisch vorhanden');
    assert.strictEqual(fillBot.level, null, 'Füll-Bot ohne Level (Gegenprobe)');
    assert.strictEqual(fillBot.ladderPoints, null, 'Füll-Bot ohne Liga-Punkte (Gegenprobe)');
    console.log('OK KI-Welt: Bewohner-Sitz ohne BOT-Vermerk-Daten, mit Profil-Zeile; Füll-Bot unverändert');
    const resProf = ranking.players[resSeat.aiResident];
    assert.strictEqual(resProf.ladder.games, 0, 'Bewohner ohne Liga-Spiele');
    assert.deepStrictEqual(resProf.categories, {}, 'Bewohner ohne Menschen-Kategorien');
    assert.ok(!Object.values(ranking.daily || {}).some(d => d[resSeat.aiResident]),
      'kein Tages-Eintrag für den Bewohner');
    assert.ok(R.categoryOf(aiLobby2).startsWith('bots-'),
      'Partie zählt für den Menschen als Bot-Partie: ' + R.categoryOf(aiLobby2));
    console.log('OK KI-Welt: Bewohner-Lobby öffnet, wartet, startet bei Bereit, löst sich sonst auf');

    // --- Bereit-System vertieft: Wachhund, Verlassen, Waise ---
    const allOnline = () => { for (const p of R.aiProfiles(ranking)) ranking.aiOnline[p.id] = true; };
    const mkProfile = async (id, name) => {
      const prof = { id, name, avatar: 'rot-zauberer', title: 'Schattenwanderer', color: '#e6c877', cardBack: 'standard' };
      await post('/api/profile', { create: true, profile: prof });
      return prof;
    };
    // Hilfsfunktion: Frische KI-Lobby eröffnen. Zwischen-Takte können
    // unbemerkt eine leere Ersatz-Lobby eröffnet haben; der erste
    // Takt räumt sie nach ihrem Fenster auf (setzt den Eröffnungs-
    // Cooldown neu), der zweite eröffnet nach dem Cooldown – oder der
    // erste eröffnet direkt, wenn nichts im Weg ist.
    const hostFreshLobby = (t0) => {
      const a = server._aiSocialStep(zero, t0);
      if (a.hosted) return { hosted: a.hosted, at: t0 };
      const b = server._aiSocialStep(zero, t0 + 2 * 60e3 + 5000);
      return { hosted: b.hosted, at: t0 + 2 * 60e3 + 5000 };
    };
    // Wachhund: Zwei Gäste, einer bereit; beim zweiten geht die
    // Bereit-Meldung „verloren“ (Flag steht, aber kein Aktions-Aufruf)
    // → der Sozial-Takt startet die Lobby trotzdem.
    allOnline();
    const now3 = now1 + 60 * 60e3;
    const stepW0 = hostFreshLobby(now3);
    const nowW = stepW0.at;
    assert.ok(stepW0.hosted, 'dritte KI-Lobby eröffnet (Wachhund-Test)');
    const aiLobby3 = server._tables.get(stepW0.hosted);
    const profA = await mkProfile('ki-gast-3', 'WachhundA');
    const profB = await mkProfile('ki-gast-4', 'WachhundB');
    const joinA = await post(`/api/tables/${aiLobby3.id}/join`, { name: 'WachhundA', profile: profA });
    const joinB = await post(`/api/tables/${aiLobby3.id}/join`, { name: 'WachhundB', profile: profB });
    assert.strictEqual(joinA.status, 200, 'Gast A tritt bei');
    assert.strictEqual(joinB.status, 200, 'Gast B tritt bei');
    const readyA = await post(`/api/tables/${aiLobby3.id}/action`, { token: joinA.data.token, type: 'ready', ready: true });
    assert.strictEqual(readyA.status, 200, 'Bereit von Gast A ok');
    assert.strictEqual(aiLobby3.phase, 'lobby', 'ein bereiter Gast allein startet nicht (zweiter fehlt)');
    aiLobby3.players.find(p => p.profileId === 'ki-gast-4').ready = true; // verlorenes Ereignis simulieren
    const stepW = server._aiSocialStep(zero, nowW + 5000);
    assert.ok(aiLobby3.startCountdown, 'Wachhund legt den Start-Countdown an, sobald alle Gäste bereit sind');
    assert.strictEqual(aiLobby3.phase, 'lobby', 'Countdown läuft – noch kein Start');
    const stepW2 = server._aiSocialStep(zero, nowW + 5000 + 6000);
    assert.ok(stepW2.started.includes(aiLobby3.id) || aiLobby3.phase !== 'lobby',
      'Wachhund startet die Lobby nach Countdown-Ablauf');
    assert.notStrictEqual(aiLobby3.phase, 'lobby', 'Wachhund-Partie läuft');
    console.log('OK Bereit-System: Wachhund startet Bewohner-Lobby trotz verlorener Bereit-Meldung');

    // Verlassen löst Neubewertung aus: Der unbereite Gast geht →
    // der Bewohner startet mit dem verbliebenen bereiten Gast.
    allOnline();
    const stepL0 = hostFreshLobby(nowW + 10 * 60e3);
    assert.ok(stepL0.hosted, 'vierte KI-Lobby eröffnet (Verlassen-Test)');
    const aiLobby4 = server._tables.get(stepL0.hosted);
    const profC = await mkProfile('ki-gast-5', 'BleibtDa');
    const profD = await mkProfile('ki-gast-6', 'GehtWieder');
    const joinC = await post(`/api/tables/${aiLobby4.id}/join`, { name: 'BleibtDa', profile: profC });
    const joinD = await post(`/api/tables/${aiLobby4.id}/join`, { name: 'GehtWieder', profile: profD });
    assert.strictEqual(joinC.status, 200, 'Gast C tritt bei');
    assert.strictEqual(joinD.status, 200, 'Gast D tritt bei');
    await post(`/api/tables/${aiLobby4.id}/action`, { token: joinC.data.token, type: 'ready', ready: true });
    assert.strictEqual(aiLobby4.phase, 'lobby', 'kein Start, solange ein Gast unbereit ist');
    const leftD = await post(`/api/tables/${aiLobby4.id}/action`, { token: joinD.data.token, type: 'leave' });
    assert.strictEqual(leftD.status, 200, 'Verlassen ok');
    assert.ok(aiLobby4.startCountdown, 'nach dem Verlassen läuft der Countdown für den bereiten Rest');
    assert.strictEqual(aiLobby4.phase, 'lobby', 'Countdown läuft – Start erst nach Ablauf');
    server._lobbyTick(Date.now() + 6000);
    assert.notStrictEqual(aiLobby4.phase, 'lobby', 'nach Countdown-Ablauf startet der Bewohner mit dem verbliebenen Gast');
    console.log('OK Bereit-System: Verlassen löst Neubewertung aus (Bewohner startet mit dem Rest)');

    // Verwaiste Bewohner-Lobby: Der Gastgeber-Sitz gehört nicht mehr
    // dem Bewohner → der Takt löst die Lobby sauber auf, statt einen
    // Menschen endlos warten zu lassen.
    allOnline();
    const stepO0 = hostFreshLobby(stepL0.at + 10 * 60e3);
    assert.ok(stepO0.hosted, 'fünfte KI-Lobby eröffnet (Waisen-Test)');
    const aiLobby5 = server._tables.get(stepO0.hosted);
    const profE = await mkProfile('ki-gast-7', 'WaiseGast');
    const joinE = await post(`/api/tables/${aiLobby5.id}/join`, { name: 'WaiseGast', profile: profE });
    assert.strictEqual(joinE.status, 200, 'Gast E tritt bei');
    aiLobby5.players[aiLobby5.hostSeat ?? 0].aiResident = null; // Gastgeber „weg“
    const stepO = server._aiSocialStep(zero, stepO0.at + 5000);
    assert.ok(stepO.dissolved.includes(aiLobby5.id), 'verwaiste Bewohner-Lobby wird aufgelöst');
    assert.ok(!server._tables.has(aiLobby5.id), 'verwaiste Lobby ist weg (kein Endlos-Warten)');
    console.log('OK Bereit-System: verwaiste Bewohner-Lobby wird sauber aufgelöst');

    // Beitritte: Bewohner treten echten offenen Lobbys verzögert bei (max. 2).
    const hostProf2 = { id: 'ki-gast-2', name: 'EchterGastgeber', avatar: 'blau-zauberer', title: 'Schattenwanderer', color: '#7a9cc6', cardBack: 'standard' };
    await post('/api/profile', { create: true, profile: hostProf2 });
    const created = await post('/api/tables', { name: 'EchterGastgeber', profile: hostProf2, playerCount: 5, rounds: 5, mode: 'basis' });
    assert.strictEqual(created.status, 200, 'echte Lobby erstellt');
    const humanLobby = server._tables.get(created.data.tableId);
    // Sitz-Zählung auch bei menschen-gehosteter Lobby (gleiche Logik).
    const ogHuman = server._openGames().find(g => g.tableId === humanLobby.id);
    assert.strictEqual(ogHuman.occupied, 1, 'Menschen-Lobby: Gastgeber besetzt Platz 1');
    assert.strictEqual(ogHuman.freeSeats, 4, 'Menschen-Lobby: 4 von 5 frei');
    assert.strictEqual(ogHuman.occupied + ogHuman.freeSeats, ogHuman.playerCount,
      'Menschen-Lobby: besetzt + frei = Plätze gesamt');
    const now2 = Date.now();
    server._aiSocialStep(zero, now2); // plant den Beitritt (rand 0 → +30 s)
    assert.strictEqual(humanLobby.players.filter(p => p.aiResident).length, 0, 'kein sofortiger Beitritt');
    server._aiSocialStep(zero, now2 + 29e3);
    assert.strictEqual(humanLobby.players.filter(p => p.aiResident).length, 0, 'Beitritt erst nach der Verzögerung');
    const stepJ = server._aiSocialStep(zero, now2 + 31e3);
    assert.strictEqual(stepJ.joined.filter(j => j.tableId === humanLobby.id).length, 1, 'Bewohner tritt verzögert bei');
    const joinedSeat = humanLobby.players.find(p => p.aiResident);
    assert.ok(joinedSeat.isBot && joinedSeat.name === ranking.players[joinedSeat.aiResident].name,
      'Bewohner sitzt mit seiner Identität in der echten Lobby');
    server._aiSocialStep(zero, now2 + 31e3 + 31e3);
    assert.strictEqual(humanLobby.players.filter(p => p.aiResident).length, 2, 'zweiter Bewohner tritt später bei');
    // Mit zwei Bewohnern in der Menschen-Lobby: 3 besetzt · 2 frei.
    const ogHuman2 = server._openGames().find(g => g.tableId === humanLobby.id);
    assert.strictEqual(ogHuman2.occupied, 3, 'Menschen-Lobby mit Bewohnern: 3 besetzt');
    assert.strictEqual(ogHuman2.freeSeats, 2, 'Menschen-Lobby mit Bewohnern: 2 frei');
    assert.strictEqual(ogHuman2.occupied + ogHuman2.freeSeats, ogHuman2.playerCount,
      'Menschen-Lobby mit Bewohnern: besetzt + frei = Plätze gesamt');
    console.log('OK KI-Welt: Sitz-Zählung der offenen Liste (besetzt inkl. Gastgeber, Summenprobe)');
    server._aiSocialStep(zero, now2 + 31e3 + 200e3);
    assert.strictEqual(humanLobby.players.filter(p => p.aiResident).length, 2, 'höchstens 2 Bewohner je Lobby');
    const started = await post(`/api/tables/${humanLobby.id}/action`, { token: created.data.token, type: 'start' });
    assert.strictEqual(started.status, 200, 'Gastgeber startet mit Bewohnern am Tisch');
    assert.notStrictEqual(humanLobby.phase, 'lobby', 'Spiel mit Bewohnern läuft');
    assert.ok(R.categoryOf(humanLobby).startsWith('bots-'), 'auch hier Bot-Partie für den Menschen');
    console.log('OK KI-Welt: Bewohner treten echten Lobbys verzögert bei (max. 2), Spielstart funktioniert');

    // --- Wachhund: Verlorener Beitritts-Plan füllt trotzdem auf ---
    // Geht der Plan (_aiJoinAt) zwischendurch verloren (Neustart,
    // State-Wiederherstellung), plant der nächste Takt einfach neu –
    // die Lobby bleibt nicht leer.
    allOnline();
    const hostProf3 = { id: 'ki-gast-8', name: 'WachhundHost', avatar: 'rot-zauberer', title: 'Schattenwanderer', color: '#e6c877', cardBack: 'standard' };
    await post('/api/profile', { create: true, profile: hostProf3 });
    const created2 = await post('/api/tables', { name: 'WachhundHost', profile: hostProf3, playerCount: 4, rounds: 5, mode: 'basis' });
    assert.strictEqual(created2.status, 200, 'zweite echte Lobby erstellt (Wachhund-Test)');
    const lobby2 = server._tables.get(created2.data.tableId);
    const nowA = now2 + 60 * 60e3; // sicher nach allen bisherigen Test-Zeiten
    server._aiSocialStep(zero, nowA); // plant den Beitritt (rand 0 → +30 s)
    assert.ok(lobby2._aiJoinAt, 'Beitritts-Plan wurde angelegt');
    delete lobby2._aiJoinAt; // Plan geht verloren
    server._aiSocialStep(zero, nowA + 5e3); // Wachhund plant neu
    assert.ok(lobby2._aiJoinAt, 'Wachhund plant nach Plan-Verlust neu');
    assert.strictEqual(lobby2.players.filter(p => p.aiResident).length, 0,
      'noch kein Beitritt vor der neuen Frist');
    const stepA = server._aiSocialStep(zero, nowA + 5e3 + 31e3);
    assert.strictEqual(stepA.joined.filter(j => j.tableId === lobby2.id).length, 1,
      'Wachhund füllt die Lobby trotz verlorenem Plan');
    assert.strictEqual(lobby2.players.filter(p => p.aiResident).length, 1,
      'Bewohner sitzt nach Wachhund-Beitritt in der Lobby');
    console.log('OK KI-Welt: Wachhund – verlorener Beitritts-Plan wird neu geplant und füllt auf');

    // --- Wachhund nachts: Niemand online → genau einer wacht auf ---
    // Band 0 simuliert (kein Bewohner online): Zum Plan-Zeitpunkt
    // tritt niemand bei; erst nach der Wach-Frist (2–4 Min.) kommt
    // genau EIN Bewohner extra online und tritt bei.
    const hostProf4 = { id: 'ki-gast-9', name: 'NachtHost', avatar: 'rot-zauberer', title: 'Schattenwanderer', color: '#e6c877', cardBack: 'standard' };
    await post('/api/profile', { create: true, profile: hostProf4 });
    const created3 = await post('/api/tables', { name: 'NachtHost', profile: hostProf4, playerCount: 4, rounds: 5, mode: 'basis' });
    assert.strictEqual(created3.status, 200, 'dritte echte Lobby erstellt (Nacht-Test)');
    const lobby3 = server._tables.get(created3.data.tableId);
    ranking.aiOnline = {}; // Nacht: kein Bewohner online
    const nowB = nowA + 60 * 60e3;
    server._aiSocialStep(zero, nowB); // Lobby entdeckt, Beitritt geplant (+30 s)
    const stepB1 = server._aiSocialStep(zero, nowB + 31e3); // fällig, aber niemand frei online
    assert.strictEqual(lobby3.players.filter(p => p.aiResident).length, 0,
      'ohne online Bewohner kein Beitritt zum Plan-Zeitpunkt');
    assert.strictEqual(stepB1.woke.length, 0, 'kein Aufwecken vor der Wach-Frist');
    const stepB2 = server._aiSocialStep(zero, nowB + 2 * 60e3 + 1e3); // Wach-Frist (rand 0 → 2 Min.) erreicht
    assert.strictEqual(stepB2.woke.filter(w => w.tableId === lobby3.id).length, 1,
      'genau ein Bewohner wird für die wartende Lobby geweckt');
    assert.strictEqual(lobby3.players.filter(p => p.aiResident).length, 1,
      'der geweckte Bewohner sitzt in der Lobby');
    const wokeSeat = lobby3.players.find(p => p.aiResident);
    assert.strictEqual(stepB2.woke.find(w => w.tableId === lobby3.id).residentId, wokeSeat.aiResident,
      'geweckter Bewohner ist der beigetretene');
    assert.ok(R.aiIsOnline(ranking, wokeSeat.aiResident), 'geweckter Bewohner ist online');
    assert.ok(Number.isFinite(ranking.aiOnlineUntil[wokeSeat.aiResident]),
      'geweckter Bewohner hat ein normales Sitzungsende');
    // Für dieselbe Lobby wird kein zweiter Bewohner geweckt, und für
    // den zweiten Platz kommt auch später keiner extra online.
    const stepB3 = server._aiSocialStep(zero, nowB + 10 * 60e3);
    assert.strictEqual(stepB3.woke.length, 0, 'kein zweites Aufwecken für dieselbe Lobby');
    assert.strictEqual(lobby3.players.filter(p => p.aiResident).length, 1,
      'für den zweiten Platz wird niemand geweckt (bleibt bei einem)');
    console.log('OK KI-Welt: Nacht-Wachhund – genau ein Bewohner wacht für die wartende Lobby auf und tritt bei');

    // --- Ohne wartende Lobby bleibt die Nacht leer ---
    // Die wartenden Lobbys der Wachhund-Tests werden entfernt; danach
    // darf kein Sozial-Takt jemanden zusätzlich online holen oder
    // wecken (Uhrzeit-Bänder bleiben außerhalb von Lobbys unangetastet).
    server._tables.delete(lobby2.id);
    server._tables.delete(lobby3.id);
    ranking.aiOnline = {};
    const nowC = nowB + 60 * 60e3;
    server._aiSocialStep(zero, nowC); // Settle: Nur an laufenden Tischen Sitzende zählen als online
    const settledOnline = R.aiOnlineIds(ranking).slice().sort();
    const stepC = server._aiSocialStep(zero, nowC + 5 * 60e3);
    assert.deepStrictEqual(R.aiOnlineIds(ranking).slice().sort(), settledOnline,
      'ohne wartende Lobby kommt niemand zusätzlich online');
    assert.strictEqual(stepC.woke.length, 0, 'ohne wartende Lobby wird niemand geweckt');
    console.log('OK KI-Welt: ohne wartende Lobby bleibt die Nacht leer (kein Aufwecken)');

    // --- Live-Szenario nachgebaut (Dennis-Befund, Prio) ---
    // Bewohner sind online, aber „nicht frei“: Einer hostet seine
    // eigene, noch menschenleere Lobby. Die wartende Menschen-Lobby
    // muss trotzdem ≤ ~90 s ihren ersten Bewohner bekommen – der
    // Hostende löst seine leere Lobby auf und wechselt rüber
    // (Menschen-Lobby hat immer Vorrang).
    allOnline();
    const stepH = hostFreshLobby(nowC + 60 * 60e3);
    assert.ok(stepH.hosted, 'Bewohner-Lobby für das Live-Szenario eröffnet');
    const ownLobby = server._tables.get(stepH.hosted);
    const hostResidentId = ownLobby.aiHost.residentId;
    ranking.aiOnline = { [hostResidentId]: true }; // NUR der hostende Bewohner ist online
    const liveProf = await mkProfile('ki-gast-10', 'LiveHost');
    const createdLive = await post('/api/tables', { name: 'LiveHost', profile: liveProf, playerCount: 4, rounds: 5, mode: 'basis' });
    assert.strictEqual(createdLive.status, 200, 'Menschen-Lobby für das Live-Szenario erstellt');
    const liveLobby = server._tables.get(createdLive.data.tableId);
    const tLive = stepH.at + 1000;
    server._aiSocialStep(zero, tLive); // entdeckt die Lobby, plant den Beitritt (+30 s)
    assert.strictEqual(liveLobby.players.filter(p => p.aiResident).length, 0, 'noch kein Sofort-Beitritt');
    const stepLive = server._aiSocialStep(zero, tLive + 31e3);
    assert.strictEqual(liveLobby.players.filter(p => p.aiResident).length, 1,
      'hostender Bewohner tritt der Menschen-Lobby bei (≤ 90 s)');
    assert.strictEqual(liveLobby.players.find(p => p.aiResident).aiResident, hostResidentId,
      'der bisherige Lobby-Host selbst ist übergewechselt');
    assert.ok(!server._tables.has(ownLobby.id), 'seine leere eigene Lobby wurde dafür aufgelöst');
    assert.ok(stepLive.dissolved.includes(ownLobby.id), 'Auflösung der eigenen Lobby wird gemeldet');
    server._tables.delete(liveLobby.id); // Folge-Tests nicht stören
    console.log('OK KI-Welt: Live-Szenario – leer hostender Bewohner wechselt in die Menschen-Lobby (eigene Lobby aufgelöst)');

    // --- Zeitgarantie als Wachhund: Auch mit festgefahrenem Plan
    // (Beitritt erst in 10 Min. vorgesehen) kommt der erste
    // Beitritt spätestens nach ~90 s, solange ein Bewohner online
    // und verfügbar ist. ---
    const seatedIds2 = new Set();
    for (const t of server._tables.values()) for (const p of (t.players || [])) if (p.aiResident) seatedIds2.add(p.aiResident);
    const freeRes = R.aiProfiles(ranking).find(p => !seatedIds2.has(p.id));
    assert.ok(freeRes, 'freier Bewohner für den Garantie-Test gefunden');
    ranking.aiOnline = { [freeRes.id]: true }; // nur er ist online
    const guarProf = await mkProfile('ki-gast-14', 'GarantieHost');
    const createdGuar = await post('/api/tables', { name: 'GarantieHost', profile: guarProf, playerCount: 4, rounds: 5, mode: 'basis' });
    assert.strictEqual(createdGuar.status, 200, 'Menschen-Lobby für den Garantie-Test erstellt');
    const guarLobby = server._tables.get(createdGuar.data.tableId);
    const tGuar = tLive + 30 * 60e3;
    server._aiSocialStep(zero, tGuar); // entdeckt + plant (+30 s)
    guarLobby._aiJoinAt = tGuar + 10 * 60e3; // Plan fährt fest (würde erst in 10 Min. feuern)
    server._aiSocialStep(zero, tGuar + 91e3);
    assert.strictEqual(guarLobby.players.filter(p => p.aiResident).length, 1,
      'Zeitgarantie: Beitritt nach ~90 s trotz festgefahrenem Plan');
    assert.strictEqual(guarLobby.players.find(p => p.aiResident).aiResident, freeRes.id,
      'der verfügbare Bewohner ist beigetreten');
    server._tables.delete(guarLobby.id);
    console.log('OK KI-Welt: Zeitgarantie – erster Beitritt ≤ ~90 s trotz festgefahrenem Plan');

    // --- Weck-Fall verkürzt: Niemand online → genau einer wacht
    // auf, der Beitritt steht spätestens nach ~2 Minuten. ---
    ranking.aiOnline = {}; // niemand online
    const wakeProf = await mkProfile('ki-gast-11', 'WeckHost');
    const createdWake = await post('/api/tables', { name: 'WeckHost', profile: wakeProf, playerCount: 4, rounds: 5, mode: 'basis' });
    assert.strictEqual(createdWake.status, 200, 'Menschen-Lobby für den Weck-Test erstellt');
    const wakeLobby = server._tables.get(createdWake.data.tableId);
    const tWake = tLive + 60 * 60e3;
    server._aiSocialStep(zero, tWake); // entdeckt, plant (+30 s), Wach-Frist ab hier (rand 0 → +60 s)
    const stepWake = server._aiSocialStep(zero, tWake + 61e3);
    assert.strictEqual(stepWake.woke.filter(w => w.tableId === wakeLobby.id).length, 1,
      'genau ein Bewohner wird geweckt (Beitritt ≤ ~2 Min.)');
    assert.strictEqual(wakeLobby.players.filter(p => p.aiResident).length, 1,
      'geweckter Bewohner sitzt in der Lobby');
    server._tables.delete(wakeLobby.id);
    console.log('OK KI-Welt: Weck-Fall – Beitritt spätestens nach ~2 Minuten, wenn niemand online ist');

    // --- Geschützter Bewohner wird NICHT abgezogen: Er sitzt
    // bereits als Gast in einer wartenden Menschen-Lobby (echter
    // Tisch mit Menschen). Eine zweite Lobby wartet – er bleibt
    // sitzen, jemand anderes (geweckt) kommt stattdessen. ---
    allOnline();
    const protProfA = await mkProfile('ki-gast-12', 'SchutzHostA');
    const createdPA = await post('/api/tables', { name: 'SchutzHostA', profile: protProfA, playerCount: 4, rounds: 5, mode: 'basis' });
    assert.strictEqual(createdPA.status, 200, 'Lobby A (Schutz-Test) erstellt');
    const lobbyPA = server._tables.get(createdPA.data.tableId);
    const tProt = tWake + 60 * 60e3;
    server._aiSocialStep(zero, tProt); // plant den Beitritt zu A
    server._aiSocialStep(zero, tProt + 31e3); // Bewohner tritt A bei
    const protResident = (lobbyPA.players.find(p => p.aiResident) || {}).aiResident;
    assert.ok(protResident, 'Bewohner sitzt in Lobby A');
    ranking.aiOnline = { [protResident]: true }; // nur ER ist online
    const protProfB = await mkProfile('ki-gast-13', 'SchutzHostB');
    const createdPB = await post('/api/tables', { name: 'SchutzHostB', profile: protProfB, playerCount: 4, rounds: 5, mode: 'basis' });
    assert.strictEqual(createdPB.status, 200, 'Lobby B (Schutz-Test) erstellt');
    const lobbyPB = server._tables.get(createdPB.data.tableId);
    server._aiSocialStep(zero, tProt + 40e3); // entdeckt B, plant
    server._aiSocialStep(zero, tProt + 40e3 + 91e3); // Garantie-Fenster vorbei
    assert.ok(lobbyPA.players.some(p => p.aiResident === protResident),
      'geschützter Bewohner bleibt in Lobby A sitzen');
    const bResident = (lobbyPB.players.find(p => p.aiResident) || {}).aiResident;
    assert.ok(bResident && bResident !== protResident,
      'Lobby B bekommt einen anderen (geweckten) Bewohner statt des geschützten');
    console.log('OK KI-Welt: Bewohner an echtem Tisch mit Menschen wird nicht abgezogen');

    // --- Zeitgarantie gilt auch für GAST-Gastgeber (ohne Profil):
    // Jede offene Menschen-Lobby wird bedient, keine Sonder-
    // behandlung einzelner Profile. ---
    allOnline();
    const createdGuest = await post('/api/tables', { name: 'Gastgeber', profile: { guest: true, name: 'Gastgeber' }, playerCount: 4, rounds: 5, mode: 'basis' });
    assert.strictEqual(createdGuest.status, 200, 'Gast-Lobby erstellt');
    const guestLobby = server._tables.get(createdGuest.data.tableId);
    const tGuest = tProt + 60 * 60e3;
    server._aiSocialStep(zero, tGuest); // entdeckt + plant (+30 s)
    assert.strictEqual(guestLobby.players.filter(p => p.aiResident).length, 0, 'kein Sofort-Beitritt (Gast-Lobby)');
    server._aiSocialStep(zero, tGuest + 31e3);
    assert.strictEqual(guestLobby.players.filter(p => p.aiResident).length, 1,
      'Bewohner tritt auch der Lobby eines Gast-Spielers bei (≤ 90 s)');
    console.log('OK KI-Welt: Zeitgarantie gilt auch für Lobbys von Gast-Spielern (ohne Profil)');
  } finally {
    server.close();
  }
})().then(() => console.log('OK KI-Welt: alle Prüfungen bestanden'))
  .catch(e => { console.error(e); process.exit(1); });
