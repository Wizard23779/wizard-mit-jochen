'use strict';
const assert = require('assert');
const E = require('../engine');
// Deterministischer Zufall
function rng(seed) { let s = seed; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648; }

// 1) Komplette Partie: 4 Spieler, 1 Mensch simuliert + 3 Bots, Standard (15 Runden)
{
  const t = E.createTable({ playerCount: 4, hostToken: 'h' });
  const r = rng(42);
  E.startGame(t, r);
  let guard = 0;
  while (t.phase !== 'gameEnd' && guard++ < 20000) {
    if (E.botStep(t, r)) continue;
    // Mensch (Platz 0) handelt wie ein Bot
    if (t.phase === 'trumpChoice') E.chooseTrump(t, t.pending.seat, 'rot', r);
    else if (t.phase === 'bidding') {
      let n = Math.min(t.round, 1);
      if (n === E.forbiddenBid(t)) n = n < t.round ? n + 1 : n - 1;
      E.bid(t, t.current, n);
    } else if (t.phase === 'playing') {
      const legal = E.legalCards(t, t.current);
      const id = legal[0], c = E.CARDS[id];
      const choice = c.special === 'farbwechsel' ? (['rot','gruen','gelb','blau'].find(s => s !== t.trump) || 'rot')
        : ['jongleur','wolke'].includes(c.special) ? 'blau'
        : c.special === 'gestaltenwandler' ? 'zauberer' : null;
      E.playCard(t, t.current, id, choice, r);
    } else if (t.phase === 'diebChoice') {
      const seat = t.pending.seat;
      const target = t.players.find(p => p.seat !== seat && p.hand.length);
      E.diebSwap(t, seat, target.seat, t.players[seat].hand[0], r);
    } else if (t.phase === 'wolkeChoice') E.wolkeAdjust(t, t.pending.seat, 1, r);
    else if (t.phase === 'jongleurPass') {
      const p = t.players.find(p => !(p.seat in t.pending.choices));
      E.jongleurPass(t, p.seat, p.hand[0]);
    } else if (t.phase === 'trickPause') E.finishTrick(t);
    else if (t.phase === 'trickEnd') E.collectTrick(t, r);
    else if (t.phase === 'roundEnd') E.nextRound(t, r);
    else throw new Error('Phase hängt: ' + t.phase);
  }
  assert.strictEqual(t.phase, 'gameEnd', 'Partie muss enden');
  assert.strictEqual(t.history.length, 15, '4 Spieler Standard = 15 Runden (gedeckelt)');
  console.log('OK komplette Partie 4 Spieler, Endstände:', t.players.map(p=>`${p.name} ${p.score}`).join(', '));
}
// 2) Spielerzahlen/Runden + kurze Variante
for (const [n, rounds] of [[3,20],[4,15],[5,12],[6,10]]) {
  const t = E.createTable({ playerCount: n, hostToken: 'h' });
  assert.strictEqual(t.totalRounds, rounds);
}
assert.strictEqual(E.createTable({ playerCount: 4, rounds: 8, hostToken: 'h' }).totalRounds, 8);
assert.strictEqual(E.createTable({ playerCount: 4, rounds: 5, hostToken: 'h' }).totalRounds, 5);
assert.strictEqual(E.createTable({ playerCount: 4, rounds: 20, hostToken: 'h' }).totalRounds, 15, 'unbekannte Länge fällt auf Standard zurück');
assert.strictEqual(E.createTable({ playerCount: 6, mode:'basis', hostToken: 'h' }).totalRounds, 10, 'Basis zu sechst = 10');
console.log('OK Rundenzahlen Standard 20/15/12/10 + Schnell 5/8');
// 3) +1/−1-Regel
{
  const t = E.createTable({ playerCount: 3, hostToken: 'h' });
  E.startGame(t, rng(7));
  if (t.phase === 'trumpChoice') E.chooseTrump(t, t.pending.seat, 'rot', rng(7));
  const order = [t.current, (t.current+1)%3, (t.current+2)%3];
  E.bid(t, order[0], 0); E.bid(t, order[1], 0);
  assert.strictEqual(E.forbiddenBid(t), 1, 'Ansage 1 geht genau auf');
  assert.throws(() => E.bid(t, order[2], 1), /verboten/);
  E.bid(t, order[2], 0);
  console.log('OK +1/-1-Regel');
}
// 4) Gezielte Stich-Szenarien
function scenario(hands, plays, trump='rot') {
  const t = E.createTable({ playerCount: hands.length, hostToken: 'h' });
  t.phase = 'playing'; t.round = hands[0].length; t.trump = trump; t.leader = 0; t.current = 0;
  t.players.forEach((p,i)=>{ p.claimed=true; p.hand=[...hands[i]]; p.bid=0; });
  for (const [seat,id,choice] of plays) { t.current = seat; E.playCard(t, seat, id, choice, rng(3)); }
  if (t.phase === 'trickPause') E.finishTrick(t); // Stichende-Pause überspringen
  return t;
}
{ // Nebel: Stich bleibt liegen, höchster Spieler OHNE Nebel spielt aus,
  // nächster Gewinner bekommt beide. Nebel-Spieler (1) ist nicht der höchste.
  const t = scenario([['rot-02','blau-02'],['sonder-nebel','blau-03'],['rot-13','rot-12']],
    [[0,'rot-02'],[1,'sonder-nebel'],[2,'rot-13']], 'gruen');
  assert.strictEqual(t.phase, 'trickEnd');
  assert.strictEqual(t.lastTrick.winner, null, 'Nebel: kein Gewinner');
  assert.strictEqual(t.lastTrick.leader, 2, 'Rot 13 hätte ohne Nebel gewonnen');
  const ev = t.events[t.events.length-1];
  assert.strictEqual(ev.text, 'Nebel! Der Stich bleibt liegen.');
  E.collectTrick(t, rng(3));
  assert.strictEqual(t.pot, 1);
  assert.strictEqual(t.leader, 2, 'höchster ohne Nebel spielt aus, nicht Nebel-Spieler/alter Ausspieler');
  assert.strictEqual(t.current, 2);
  assert.ok(t.players.every(p => p.tricks === 0), 'Nebel: Stich zählt noch für niemanden');
  E.playCard(t,2,'rot-12'); E.playCard(t,0,'blau-02'); E.playCard(t,1,'blau-03');
  E.finishTrick(t); E.collectTrick(t, rng(3));
  assert.strictEqual(t.players[2].tricks, 2, 'Pott + Stich');
  console.log('OK Nebel-Pott, höchster ohne Nebel spielt aus');
}
{ // Weltenfresser (Dennis): NUR das Irrlicht kann sich ihm entgegen-
  // stellen. Gegen alles andere – auch Magier und Trumpf-13 – gewinnt
  // der Weltenfresser. Großmagier-Modus bleibt die einzige Ausnahme
  // (dort schlägt der Magier auch den Weltenfresser).
  const t1 = scenario([['sonder-drache','blau-02'],['rot-zauberer','blau-03'],['rot-13','rot-12']],
    [[0,'sonder-drache'],[1,'rot-zauberer'],[2,'rot-13']], 'rot');
  assert.strictEqual(t1.lastTrick.winner, 0, 'Weltenfresser muss den Magier schlagen');
  const t2 = scenario([['sonder-drache','blau-02'],['sonder-fee','blau-03'],['rot-13','rot-12']],
    [[0,'sonder-drache'],[1,'sonder-fee'],[2,'rot-13']], 'rot');
  assert.strictEqual(t2.lastTrick.winner, 1, 'Irrlicht muss den Weltenfresser schlagen');
  const t3 = scenario([['rot-13','blau-02'],['sonder-fee','blau-03'],['rot-12','gelb-12']],
    [[0,'rot-13'],[1,'sonder-fee'],[2,'rot-12']], 'rot');
  assert.strictEqual(t3.lastTrick.winner, 0, 'Irrlicht darf ohne Weltenfresser nichts gewinnen');
  const t4 = E.createTable({ playerCount: 3, hostToken: 'h', grossmagier: true });
  t4.phase = 'playing'; t4.round = 2; t4.trump = 'rot'; t4.leader = 0; t4.current = 0;
  t4.players.forEach((p, i) => { p.claimed = true; p.bid = 0;
    p.hand = [['sonder-drache','blau-02'],['rot-zauberer','blau-03'],['rot-13','rot-12']][i]; });
  E.playCard(t4, 0, 'sonder-drache'); E.playCard(t4, 1, 'rot-zauberer'); E.playCard(t4, 2, 'rot-13');
  if (t4.phase === 'trickPause') E.finishTrick(t4);
  assert.strictEqual(t4.lastTrick.winner, 1, 'Großmagier: Magier muss den Weltenfresser schlagen');
  assert.strictEqual(E.CARDS['sonder-drache'].name, 'Weltenfresser', 'Kartenname nicht umbenannt');
  assert.strictEqual(E.CARDS['sonder-bombe'].name, 'Riss', 'Kartenname nicht umbenannt');
  console.log('OK Weltenfresser: schlägt alles außer Irrlicht (Großmagier-Ausnahme bleibt), Riss-Name sitzt');
}
{ // Riss (früher Berstkugel): Effekt unverändert – niemand bekommt
  // den Stich, der eigentliche Gewinner spielt als Nächstes aus.
  const t = scenario([['rot-13','blau-05'],['sonder-bombe','blau-03'],['rot-12','gruen-03']],
    [[0,'rot-13'],[1,'sonder-bombe'],[2,'rot-12']], 'gruen');
  assert.strictEqual(t.lastTrick.winner, null, 'Riss: niemand bekommt den Stich');
  assert.strictEqual(t.lastTrick.reason, 'bombe', 'Riss: Grund bleibt bombe');
  E.collectTrick(t, rng(3));
  assert.strictEqual(t.leader, 0, 'Riss: eigentlicher Gewinner (Rot 13) spielt aus');
  assert.ok(t.players.every(p => p.tricks === 0), 'Riss: kein Stich gutgeschrieben');
  console.log('OK Riss: Effekt unverändert (kein Gewinner, Gewinner ohne Riss spielt aus)');
}
{ // Nebel zweimal hintereinander: Pott wächst, jedes Mal höchster ohne Nebel
  const t = scenario(
    [['rot-02','sonder-nebel','blau-05'],['sonder-nebel','rot-12','blau-03'],['rot-13','rot-03','gelb-03']],
    [[0,'rot-02'],[1,'sonder-nebel'],[2,'rot-13']], 'gruen');
  E.collectTrick(t, rng(3));
  assert.strictEqual(t.pot, 1); assert.strictEqual(t.leader, 2);
  E.playCard(t,2,'rot-03'); E.playCard(t,0,'sonder-nebel'); E.playCard(t,1,'rot-12');
  E.finishTrick(t); E.collectTrick(t, rng(3));
  assert.strictEqual(t.pot, 2, 'Pott wächst');
  assert.strictEqual(t.leader, 1, 'Rot 12 hätte ohne Nebel gewonnen und spielt aus');
  assert.strictEqual(t.current, 1);
  E.playCard(t,1,'blau-03'); E.playCard(t,2,'gelb-03'); E.playCard(t,0,'blau-05');
  E.finishTrick(t); E.collectTrick(t, rng(3));
  assert.strictEqual(t.players[0].tricks, 3, 'beide Pott-Stiche + Stich');
  console.log('OK Nebel zweimal: Pott wächst, höchster ohne Nebel spielt aus');
}
{ // Nebel + Bombe im selben Stich: Bombe sprengt, höchster ohne Bombe/Nebel
  const t = scenario([['rot-13','blau-05'],['sonder-nebel','blau-03'],['sonder-bombe','gruen-03']],
    [[0,'rot-13'],[1,'sonder-nebel'],[2,'sonder-bombe']], 'gruen');
  assert.strictEqual(t.lastTrick.reason, 'bombe');
  E.collectTrick(t, rng(3));
  assert.strictEqual(t.pot, 0, 'kein Pott bei Bombe');
  assert.ok(t.players.every(p => p.tricks === 0));
  assert.strictEqual(t.leader, 0, 'Rot 13 hätte gewonnen und spielt aus');
  console.log('OK Nebel + Bombe: höchster ohne Bombe/Nebel spielt aus');
}
{ // Nebel im letzten Stich: Pott verfällt, Runde endet
  const t = scenario([['rot-02'],['sonder-nebel'],['rot-13']],
    [[0,'rot-02'],[1,'sonder-nebel'],[2,'rot-13']], 'gruen');
  E.collectTrick(t, rng(3));
  assert.strictEqual(t.phase, 'roundEnd');
  assert.strictEqual(t.pot, 0, 'Pott verfällt am Rundenende');
  assert.ok(t.players.every(p => p.tricks === 0), 'letzter Nebel-Stich zählt für niemanden');
  console.log('OK Nebel im letzten Stich: Pott verfällt');
}
{ // Bannkreis zerstört Drache + Magier, zählt 3 Trumpf
  const t = scenario([['sonder-drache'],['rot-zauberer'],['sonder-bannkreis']],
    [[0,'sonder-drache'],[1,'rot-zauberer'],[2,'sonder-bannkreis']]);
  assert.strictEqual(t.lastTrick.winner, 2);
  console.log('OK Bannkreis zerstört Drache/Magier');
}
{ // Bannkreis löscht auch den Farbwechsel aus (Dennis-Regel 31.12.2026):
  // KEINE Ausnahme mehr – der Trumpfwechsel gilt nicht, in beiden
  // Reihenfolgen, der Trumpf bleibt wie vor dem Farbwechsel.
  const setupBW = (hands, trump) => {
    const t = E.createTable({ playerCount: hands.length, hostToken: 'h' });
    t.phase = 'playing'; t.round = hands[0].length; t.trump = trump; t.leader = 0; t.current = 0;
    t.players.forEach((p,i)=>{ p.claimed=true; p.hand=[...hands[i]]; p.bid=0; });
    return t;
  };
  // Reihenfolge 1: Farbwechsel zuerst (setzt Blau), Bannkreis danach
  // nimmt den Wechsel zurück – Blau 13 ist kein Trumpf mehr.
  const t1 = setupBW([['sonder-farbwechsel'],['sonder-bannkreis'],['blau-13']], 'rot');
  E.playCard(t1, 0, 'sonder-farbwechsel', 'blau', rng(3));
  assert.strictEqual(t1.trump, 'blau', 'Farbwechsel setzt zunächst Blau');
  E.playCard(t1, 1, 'sonder-bannkreis', null, rng(3));
  assert.strictEqual(t1.trump, 'rot', 'Bannkreis nimmt den Trumpfwechsel zurück');
  assert.strictEqual(t1.trumpViaFarbwechsel, false, 'Trumpf nicht mehr per Farbwechsel markiert');
  assert.ok(t1.events.some(ev => /zerstört: Farbwechsel/.test(ev.text)), 'Bannkreis-Ansage nennt den Farbwechsel als zerstört');
  E.playCard(t1, 2, 'blau-13', null, rng(3));
  E.finishTrick(t1);
  assert.strictEqual(t1.lastTrick.winner, 1, 'Bannkreis (3 in Rot-Trumpf) gewinnt: Farbwechsel ausgelöscht, Blau kein Trumpf');
  assert.strictEqual(t1.lastTrick.trump, 'rot', 'Stichwertung mit altem Trumpf');
  // Reihenfolge 2: Bannkreis zuerst, Farbwechsel danach gilt gar nicht erst.
  const t2 = setupBW([['sonder-bannkreis'],['sonder-farbwechsel'],['rot-02']], 'gruen');
  E.playCard(t2, 0, 'sonder-bannkreis', null, rng(3));
  E.playCard(t2, 1, 'sonder-farbwechsel', 'rot', rng(3));
  assert.strictEqual(t2.trump, 'gruen', 'Trumpf bleibt Grün – Farbwechsel vom Bannkreis ausgelöscht');
  assert.ok(t2.events.some(ev => /Bannkreis löscht ihn aus/.test(ev.text)), 'Ansage: Farbwechsel wirkungslos');
  E.playCard(t2, 2, 'rot-02', null, rng(3));
  E.finishTrick(t2);
  assert.strictEqual(t2.lastTrick.winner, 0, 'Bannkreis (3 in Grün-Trumpf) schlägt Rot 2 und den ausgelöschten Farbwechsel');
  console.log('OK Bannkreis löscht Farbwechsel aus (beide Reihenfolgen, Trumpf unverändert)');
}
{ // Umkehr: erster Gaukler gewinnt gegen Drache
  const t = scenario([['blau-narr'],['sonder-drache'],['sonder-umkehr']],
    [[0,'blau-narr'],[1,'sonder-drache'],[2,'sonder-umkehr']]);
  assert.strictEqual(t.lastTrick.winner, 0);
  console.log('OK Umkehr');
}
{ // Farbwechsel rückwirkend
  const t = scenario([['rot-05'],['blau-02'],['sonder-farbwechsel']],
    [[0,'rot-05'],[1,'blau-02'],[2,'sonder-farbwechsel','blau']]);
  assert.strictEqual(t.trump, 'blau'); assert.strictEqual(t.lastTrick.winner, 1);
  console.log('OK Farbwechsel rückwirkend');
}
{ // Dieb: 7 Trumpf + Tausch, erhaltene Karte markiert
  const t = scenario([['sonder-dieb','gruen-01'],['blau-09','blau-10'],['gelb-02','gelb-03']],
    [[0,'sonder-dieb']]);
  assert.strictEqual(t.phase, 'diebChoice');
  E.diebSwap(t, 0, 1, 'gruen-01', rng(5));
  assert.strictEqual(t.players[0].hand.length, 1); // Dieb gespielt, 1 abgegeben, 1 bekommen
  assert.ok(t.players[0].newCardId, 'NEU-Markierung');
  assert.ok(t.players[1].hand.includes('gruen-01'));
  console.log('OK Dieb-Tausch');
}
{ // Dieb-Tausch VERDECKT (Dennis): Dritte erfahren an keiner Stelle,
  // welche Karte gegeben/genommen wurde – nicht im Event-Text, nicht in
  // der Karten-ID des Events, nicht in der Ansicht (Hand/NEU/Events).
  // Nur die beiden Beteiligten sehen privat ihre eigene neue Karte.
  const t = scenario([['sonder-dieb','gruen-01'],['blau-09','blau-10'],['gelb-02','gelb-03']],
    [[0,'sonder-dieb']]);
  const evBefore = t.events.length;
  E.diebSwap(t, 0, 1, 'gruen-01', rng(5));
  const got = t.players[0].newCardId; // Karte, die Sitz 0 von Sitz 1 bekam
  assert.ok(got === 'blau-09' || got === 'blau-10', 'Dieb hat eine Karte vom Ziel');
  const newEvents = t.events.slice(evBefore);
  // Öffentliches Event: nur der Vorgang, keine Karte (weder gegeben noch genommen)
  const pub = newEvents.filter(ev => ev.seat === null);
  assert.strictEqual(pub.length, 1, 'genau ein öffentliches Tausch-Event');
  assert.ok(!pub[0].cardId, 'öffentliches Event ohne Karten-ID');
  for (const ev of pub) for (const secret of [got, 'gruen-01'])
    assert.ok(!ev.text.includes(E.cardLabel(E.CARDS[secret])), 'öffentlicher Text verrät keine Karte: ' + ev.text);
  // Private Events: Dieb erfährt seine genommene, Ziel seine gegebene Karte
  const priv0 = newEvents.filter(ev => ev.seat === 0);
  const priv1 = newEvents.filter(ev => ev.seat === 1);
  assert.ok(priv0.some(ev => ev.text.includes(E.cardLabel(E.CARDS[got]))), 'Dieb sieht privat seine neue Karte');
  assert.ok(priv1.some(ev => ev.text.includes(E.cardLabel(E.CARDS['gruen-01']))), 'Ziel sieht privat seine neue Karte');
  // Ansicht des Dritten (Sitz 2): weder Hand noch NEU noch Events verraten Karten
  const v2 = JSON.stringify(E.viewFor(t, 2));
  for (const secret of [got, 'gruen-01']) {
    assert.ok(!v2.includes('"' + secret + '"') || E.viewFor(t, 2).trick.some(x => x.cardId === secret),
      'Dritten-Ansicht enthält keine getauschte Karte');
  }
  const v2obj = E.viewFor(t, 2);
  assert.deepStrictEqual(v2obj.players[0].hand, [], 'fremde Hand bleibt verdeckt');
  assert.deepStrictEqual(v2obj.players[1].hand, [], 'fremde Hand bleibt verdeckt');
  assert.strictEqual(v2obj.players[0].newCardId, null, 'kein NEU-Leak beim Dieb');
  assert.strictEqual(v2obj.players[1].newCardId, null, 'kein NEU-Leak beim Ziel');
  for (const ev of v2obj.events) for (const secret of [got, 'gruen-01'])
    assert.ok(ev.cardId !== secret && !ev.text.includes(E.cardLabel(E.CARDS[secret])),
      'Dritten-Events verraten keine getauschte Karte');
  // Ansichten der Beteiligten: eigene neue Karte sichtbar, fremde nicht
  const v0 = E.viewFor(t, 0), v1 = E.viewFor(t, 1);
  assert.ok(v0.players[0].hand.includes(got), 'Dieb sieht eigene neue Karte');
  assert.ok(v1.players[1].hand.includes('gruen-01'), 'Ziel sieht eigene neue Karte');
  assert.deepStrictEqual(v0.players[1].hand, [], 'Dieb sieht Ziel-Hand nicht');
  assert.deepStrictEqual(v1.players[0].hand, [], 'Ziel sieht Dieb-Hand nicht');
  console.log('OK Dieb-Tausch verdeckt: Dritte sehen keine getauschte Karte');
}
{ // Jongleur 7,5 schlägt 7, verliert gegen 8; Wolke 9,5
  const t = scenario([['rot-07'],['sonder-jongleur'],['rot-08']],
    [[0,'rot-07'],[1,'sonder-jongleur','rot'],[2,'rot-08']]);
  assert.strictEqual(t.lastTrick.winner, 2);
  console.log('OK Jongleur-Wert');
}
{ // Hände anderer geheim, Stirn-Runde 1
  const t = E.createTable({ playerCount: 4, hostToken: 'h' });
  E.startGame(t, rng(11));
  const v = E.viewFor(t, 0);
  assert.strictEqual(v.players[0].hand.length, 0, 'eigene Stirn-Karte verdeckt');
  assert.strictEqual(v.players[1].hand.length, 1, 'fremde Stirn-Karte sichtbar');
  console.log('OK Stirn-Karten Runde 1');
}
{ // Option „Runde 1 mit Trumpf“: Trumpfkarte wird aufgedeckt und bestimmt
  // den Trumpf wie in jeder anderen Runde, eigene Karte ist sichtbar,
  // Bots schätzen ihre Hand normal. Ohne Option bleibt Runde 1 verdeckt;
  // Tutorial und Tages-Challenge erzwingen den Standard.
  assert.strictEqual(E.createTable({ hostToken:'h' }).trumpFirstRound, false, 'Standard: Option aus');
  assert.strictEqual(E.createTable({ tutorial:true, trumpFirstRound:true, hostToken:'h' }).trumpFirstRound, false, 'Tutorial bleibt Standard');
  assert.strictEqual(E.createTable({ daily:true, dailyDate:'2026-12-28', trumpFirstRound:true, hostToken:'h' }).trumpFirstRound, false, 'Daily bleibt Standard');
  const t = E.createTable({ playerCount: 4, rounds: 5, trumpFirstRound: true, hostToken: 'h' });
  assert.strictEqual(t.trumpFirstRound, true);
  E.startGame(t, rng(23));
  assert.strictEqual(t.round, 1);
  assert.ok(t.trumpCard, 'Runde 1: Trumpfkarte aufgedeckt');
  const tc = E.CARDS[t.trumpCard];
  if (tc && tc.kind === 'suit') assert.strictEqual(t.trump, tc.suit, 'Farb-Trumpfkarte bestimmt Trumpf wie sonst');
  const v = E.viewFor(t, 0);
  assert.strictEqual(v.trumpFirstRound, true, 'Ansicht meldet die Option');
  assert.strictEqual(v.players[0].hand.length, 1, 'eigene Karte in Runde 1 sichtbar');
  assert.strictEqual(v.players[0].foreheadHidden, false, 'eigene Karte nicht verdeckt');
  assert.strictEqual(v.players[1].hand.length, 0, 'fremde Hände bleiben geheim');
  // Bot kennt seine Karte: Mit Magier sagt er normal 1 an (keine Stirn-Regel)
  const bt = E.createTable({ playerCount: 3, trumpFirstRound: true, hostToken: 'h' });
  bt.phase = 'bidding'; bt.round = 1; bt.trump = 'rot'; bt.trumpCard = 'rot-05'; bt.leader = 0; bt.current = 0; bt.playedCards = [];
  bt.players.forEach((p,i)=>{ p.claimed = true; p.isBot = true; p.hand = [['rot-zauberer'],['blau-02'],['gelb-03']][i]; p.bid = null; });
  assert.strictEqual(E.botBid(bt, 0, rng(5)), 1, 'Bot mit Magier sagt in Runde 1 mit Trumpf 1 an');
  // Komplette kurze Partie mit Option läuft mit Bots durch (kein Hänger)
  const tg = E.createTable({ playerCount: 4, rounds: 5, trumpFirstRound: true, hostToken: 'h' });
  const rg = rng(31);
  tg.players[0].claimed = false;
  E.startGame(tg, rg);
  tg.players.forEach(p => { p.isBot = true; });
  let guard = 0;
  while (tg.phase !== 'gameEnd' && guard++ < 20000) {
    if (E.botStep(tg, rg)) continue;
    if (tg.phase === 'trickPause') E.finishTrick(tg);
    else if (tg.phase === 'trickEnd') E.collectTrick(tg, rg);
    else if (tg.phase === 'roundEnd') E.nextRound(tg, rg);
    else throw new Error('Partie mit Runde-1-Trumpf hängt: ' + tg.phase);
  }
  assert.strictEqual(tg.phase, 'gameEnd', 'Partie mit Option muss enden');
  assert.strictEqual(tg.history.length, 5);
  console.log('OK Runde 1 mit Trumpf: Trumpfkarte + eigene Karte sichtbar, Bots normal, Partie läuft');
}

// 5) Spielmodi: Basis (60, keine Sonderkarten), Jubiläum (67), eigene Auswahl
{
  const basis = E.createTable({ playerCount:4, mode:'basis', hostToken:'h' });
  assert.strictEqual(basis.deckSize, 60); assert.strictEqual(basis.totalRounds, 15);
  assert.deepStrictEqual(basis.specials, []);
  const deck = E.buildDeck(basis.specials);
  assert.strictEqual(deck.length, 60);
  assert.ok(deck.every(c => c.kind !== 'special'), 'Basis ohne Sonderkarten');
  assert.strictEqual(deck.filter(c=>c.kind==='zauberer').length, 4);
  assert.strictEqual(deck.filter(c=>c.kind==='narr').length, 4);
  const jub = E.createTable({ playerCount:4, mode:'jubilaeum', hostToken:'h' });
  assert.strictEqual(jub.deckSize, 67); assert.strictEqual(jub.totalRounds, 15);
  assert.ok(!jub.specials.includes('bannkreis') && jub.specials.includes('drache'));
  const custom = E.createTable({ playerCount:3, mode:'custom', specials:['nebel','dieb','gibtsnicht'], hostToken:'h' });
  assert.deepStrictEqual(custom.specials, ['nebel','dieb']);
  assert.strictEqual(custom.deckSize, 62); assert.strictEqual(custom.totalRounds, 20, 'zu dritt Standard 20');
  const v = E.viewFor(custom, 0);
  assert.strictEqual(v.mode, 'custom'); assert.strictEqual(v.deckSize, 62);
  console.log('OK Spielmodi Basis/Jubiläum/eigene Auswahl + Rundenzahlen');
}
{ // Komplette Basis-Partie läuft durch (3 Spieler, Standard 20 Runden)
  const t = E.createTable({ playerCount:3, mode:'basis', hostToken:'h' });
  const r = rng(99); E.startGame(t, r);
  let guard = 0;
  while (t.phase !== 'gameEnd' && guard++ < 20000) {
    if (E.botStep(t, r)) continue;
    if (t.phase === 'trumpChoice') E.chooseTrump(t, t.pending.seat, 'blau', r);
    else if (t.phase === 'bidding') {
      let n = 0; if (n === E.forbiddenBid(t)) n = 1;
      E.bid(t, t.current, n);
    } else if (t.phase === 'playing') {
      const id = E.legalCards(t, t.current)[0];
      assert.ok(!id.startsWith('sonder-'), 'keine Sonderkarte im Basis-Spiel');
      E.playCard(t, t.current, id, null, r);
    } else if (t.phase === 'trickPause') E.finishTrick(t);
    else if (t.phase === 'trickEnd') E.collectTrick(t, r);
    else if (t.phase === 'roundEnd') E.nextRound(t, r);
    else throw new Error('Phase hängt: ' + t.phase);
  }
  assert.strictEqual(t.phase, 'gameEnd');
  assert.strictEqual(t.history.length, 20);
  console.log('OK komplette Basis-Partie 3 Spieler, Standard 20 Runden');
}

{ // Keine Extra-Info bei Drache/Fee/Magier/Gaukler; Aktionskarte mit Pause vor Ansage
  const t = scenario([['sonder-drache','rot-02'],['sonder-fee','rot-03'],['blau-zauberer','rot-04'],['gruen-narr','rot-05']],
    [[0,'sonder-drache'],[1,'sonder-fee'],[2,'blau-zauberer']]);
  assert.strictEqual(t.events.length, 0, 'Drache/Fee/Magier ohne Ansage-Toast');
  const w = scenario([['sonder-wolke','rot-02'],['blau-03','blau-04'],['gruen-03','gruen-04']],
    [[0,'sonder-wolke','rot']]);
  assert.strictEqual(w.events.length, 1);
  assert.strictEqual(w.events[0].delay, E.ACTION_DELAY, 'Wolke: Pause vor der Ansage');
  assert.ok(w.events[0].delay >= 1500 && w.events[0].delay <= 2000);
  assert.strictEqual(w.events[0].duration, 5400, 'Ansagedauer bleibt 5,4 s');
  assert.strictEqual(w.events[0].showCard, false, 'gespielte Karte nicht groß im Toast');
  console.log('OK keine Toasts bei Drache/Fee/Magier, Wolke mit Ansage-Pause');
}
{ // Stichende-Pause: voller Stich erst liegen lassen, dann auswerten
  const t = E.createTable({ playerCount: 3, hostToken: 'h' });
  t.phase = 'playing'; t.round = 1; t.trump = 'rot'; t.leader = 0; t.current = 0;
  t.players.forEach((p,i)=>{ p.claimed=true; p.bid=0; });
  t.players[0].hand = ['rot-13']; t.players[1].hand = ['rot-02']; t.players[2].hand = ['blau-03'];
  E.playCard(t,0,'rot-13'); E.playCard(t,1,'rot-02'); E.playCard(t,2,'blau-03');
  assert.strictEqual(t.phase, 'trickPause', 'voller Stich liegt erst (trickPause)');
  assert.strictEqual(t.lastTrick.winner, null, 'noch kein Gewinner markiert');
  assert.strictEqual(t.events.length, 0, 'noch keine Gewinner-Ansage');
  assert.throws(() => E.collectTrick(t), /Einsammeln/, 'Einsammeln in der Pause geht nicht');
  E.finishTrick(t);
  assert.strictEqual(t.phase, 'trickEnd');
  assert.strictEqual(t.lastTrick.winner, 0);
  assert.strictEqual(t.events.length, 1, 'Gewinner-Ansage erst nach der Pause');
  assert.strictEqual(t.events[0].duration, 4200, 'Gewinner-Ansage bleibt 4,2 s (Kommentator-Stil: kurz statt lang)');
  console.log('OK Stichende-Pause: erst liegen, dann Gewinner-Ansage');
}
{ // Bombe: niemand bekommt den Stich, höchster Spieler OHNE Bombe spielt aus
  // Bombe-Spieler (1) ist nicht der höchste – Rot 13 (0) hätte gewonnen
  const t = scenario([['rot-13','blau-02'],['sonder-bombe','blau-03'],['rot-02','blau-04']],
    [[0,'rot-13'],[1,'sonder-bombe'],[2,'rot-02']], 'gruen');
  assert.strictEqual(t.lastTrick.winner, null, 'Bombe: kein Gewinner');
  assert.strictEqual(t.lastTrick.reason, 'bombe');
  E.collectTrick(t, rng(3));
  assert.ok(t.players.every(p => p.tricks === 0), 'Bombe: Stich zählt für niemanden');
  assert.strictEqual(t.leader, 0, 'höchster Spieler ohne Bombe spielt aus, nicht der Bombe-Spieler');
  assert.strictEqual(t.current, 0);
  console.log('OK Bombe: kein Stich, höchster ohne Bombe spielt aus');
}
{ // Bombe + Trumpf/Magier als höchste Karte
  const t = scenario([['blau-13','gelb-02'],['sonder-bombe','gelb-03'],['rot-02','gelb-04']],
    [[0,'blau-13'],[1,'sonder-bombe'],[2,'rot-02']], 'rot');
  E.collectTrick(t, rng(3));
  assert.strictEqual(t.leader, 2, 'Trumpf 2 hätte gewonnen und spielt aus');
  const m = scenario([['blau-13','gelb-02'],['sonder-bombe','gelb-03'],['rot-13','gelb-04'],['gruen-zauberer','gelb-05']],
    [[0,'blau-13'],[1,'sonder-bombe'],[2,'rot-13'],[3,'gruen-zauberer']], 'rot');
  E.collectTrick(m, rng(3));
  assert.strictEqual(m.leader, 3, 'Magier hätte gewonnen und spielt aus');
  assert.ok(m.players.every(p => p.tricks === 0));
  console.log('OK Bombe mit Trumpf/Magier als höchster Karte');
}
{ // Bombe + Fee/Drache und Umkehr: Wertung wie ohne Bombe
  const t = scenario([['sonder-drache','gelb-02'],['sonder-fee','gelb-03'],['sonder-bombe','gelb-04']],
    [[0,'sonder-drache'],[1,'sonder-fee'],[2,'sonder-bombe']]);
  E.collectTrick(t, rng(3));
  assert.strictEqual(t.leader, 1, 'Fee schlägt Drache – Fee-Spieler spielt aus');
  const u = scenario([['blau-narr','gelb-02'],['sonder-drache','gelb-03'],['sonder-bombe','gelb-04'],['sonder-umkehr','gelb-05']],
    [[0,'blau-narr'],[1,'sonder-drache'],[2,'sonder-bombe'],[3,'sonder-umkehr']]);
  E.collectTrick(u, rng(3));
  assert.strictEqual(u.leader, 0, 'Umkehr: erster Gaukler hätte gewonnen und spielt aus');
  console.log('OK Bombe mit Fee/Drache und Umkehr');
}
{ // Nebel-Pott + Bombe: Kommt ein Riss-Stich, VERFLIEGT der liegende
  // Nebel-Pott (Dennis-Korrektur, 31.12.2026) – er wird nicht
  // mitgenommen und auch nicht später vergeben.
  const t = scenario(
    [['sonder-nebel','rot-13','blau-05'],['blau-02','sonder-bombe','blau-03'],['gruen-02','rot-02','gruen-03']],
    [[0,'sonder-nebel'],[1,'blau-02'],[2,'gruen-02']]);
  E.collectTrick(t, rng(3));
  assert.strictEqual(t.pot, 1, 'Nebel-Pott liegt');
  assert.strictEqual(t.leader, 1, 'Blau 2 hätte ohne Nebel gewonnen und spielt aus');
  E.playCard(t,1,'sonder-bombe'); E.playCard(t,2,'rot-02'); E.playCard(t,0,'rot-13');
  E.finishTrick(t); E.collectTrick(t, rng(3));
  assert.strictEqual(t.pot, 0, 'Riss: Nebel-Pott verfliegt');
  assert.ok(t.players.every(p => p.tricks === 0), 'Riss: weder Stich noch Pott für jemanden');
  assert.strictEqual(t.leader, 0, 'Rot 13 hätte gewonnen und spielt aus');
  assert.strictEqual(t.current, 0);
  E.playCard(t,0,'blau-05'); E.playCard(t,1,'blau-03'); E.playCard(t,2,'gruen-03');
  E.finishTrick(t); E.collectTrick(t, rng(3));
  assert.strictEqual(t.players[0].tricks, 1, 'Nächster Stichgewinner (Blau 5) kassiert nur seinen Stich – der Pott ist verflogen');
  assert.strictEqual(t.pot, 0, 'Pott bleibt leer');
  console.log('OK Nebel-Pott + Riss: Pott verfliegt');
}
{ // Riss-Stich: KEINE Sonderkarten-Effekte (Dennis, 31.12.2026)
  // Klingentänzer: kein Weitergeben nach dem Stich.
  const j = scenario([['sonder-jongleur','rot-02'],['sonder-bombe','blau-02'],['rot-13','gruen-02']],
    [[0,'sonder-jongleur','rot'],[1,'sonder-bombe'],[2,'rot-13']], 'gruen');
  assert.strictEqual(j.lastTrick.winner, null, 'Riss: kein Stichgewinner');
  E.collectTrick(j, rng(3));
  assert.notStrictEqual(j.phase, 'jongleurPass', 'Riss-Stich: kein Klingentänzer-Weitergeben');
  assert.deepStrictEqual(j.players.map(p=>p.hand), [['rot-02'],['blau-02'],['gruen-02']], 'Karten bleiben bei ihren Spielern');
  // Dieb nach dem Riss: kein Tausch (der Riss liegt schon im Stich).
  // (Sitz 2 hält kein Grün: Der Dieb setzt mit Trumpf Grün die
  // Bedienfarbe, Rot 13 ist dann als Abwurf legal.)
  const d = scenario([['sonder-bombe','rot-02'],['sonder-dieb','blau-02'],['rot-13','gelb-02']],
    [[0,'sonder-bombe'],[1,'sonder-dieb'],[2,'rot-13']], 'gruen');
  assert.strictEqual(d.lastTrick.winner, null, 'Riss: kein Stichgewinner');
  assert.deepStrictEqual(d.players.map(p=>p.hand), [['rot-02'],['blau-02'],['gelb-02']], 'Dieb tauscht im Riss-Stich nicht');
  // Farbwechsel: kein Trumpfwechsel – Riss zuerst …
  const f1 = scenario([['sonder-bombe'],['sonder-farbwechsel'],['rot-13']],
    [[0,'sonder-bombe'],[1,'sonder-farbwechsel','blau'],[2,'rot-13']], 'gruen');
  assert.strictEqual(f1.trump, 'gruen', 'Riss zuerst: Farbwechsel wechselt den Trumpf nicht');
  assert.strictEqual(f1.lastTrick.winner, null, 'Riss: kein Stichgewinner');
  // … und Farbwechsel zuerst (Wechsel wird vom Riss zurückgenommen).
  const f2 = E.createTable({ playerCount: 3, hostToken: 'h' });
  f2.phase = 'playing'; f2.round = 1; f2.trump = 'gruen'; f2.leader = 0; f2.current = 0;
  f2.players.forEach((p,i)=>{ p.claimed=true; p.hand=[['sonder-farbwechsel'],['sonder-bombe'],['rot-13']][i]; p.bid=0; });
  E.playCard(f2, 0, 'sonder-farbwechsel', 'blau', rng(3));
  assert.strictEqual(f2.trump, 'blau', 'Farbwechsel setzt zunächst Blau');
  E.playCard(f2, 1, 'sonder-bombe', null, rng(3));
  assert.strictEqual(f2.trump, 'gruen', 'Riss nimmt den Trumpfwechsel zurück');
  E.playCard(f2, 2, 'rot-13', null, rng(3));
  E.finishTrick(f2);
  assert.strictEqual(f2.lastTrick.winner, null, 'Riss: kein Stichgewinner');
  // Sturmwirbel: keine Ansage-Anpassung.
  const w = scenario([['sonder-wolke','rot-02'],['sonder-bombe','blau-02'],['rot-13','gruen-02']],
    [[0,'sonder-wolke','rot'],[1,'sonder-bombe'],[2,'rot-13']], 'gruen');
  E.collectTrick(w, rng(3));
  assert.notStrictEqual(w.phase, 'wolkeChoice', 'Riss-Stich: keine Sturmwirbel-Anpassung');
  assert.ok(w.players.every(p => p.bid === 0), 'Ansagen unverändert');
  // Bannkreis zerstört den Riss (Dennis-Korrektur, 31.12.2026):
  // Liegt ein Bannkreis im Stich, ist der Riss AUSGELÖSCHT – der
  // Stich wird normal gewertet, der Bannkreis (3 in Trumpf Rot)
  // gewinnt gegen den ebenfalls ausgelöschten Weltenfresser, und
  // es gibt KEINE Riss-Wirkung (kein nichtiger Stich).
  const b = scenario([['sonder-drache'],['sonder-bannkreis'],['sonder-bombe']],
    [[0,'sonder-drache'],[1,'sonder-bannkreis'],[2,'sonder-bombe']], 'rot');
  assert.strictEqual(b.lastTrick.winner, 1, 'Bannkreis löscht Riss + Weltenfresser aus und gewinnt den Stich normal');
  assert.notStrictEqual(b.lastTrick.reason, 'bombe', 'Ausgelöschter Riss macht den Stich nicht nichtig');
  E.collectTrick(b, rng(3));
  assert.strictEqual(b.leader, 1, 'Bannkreis-Spieler spielt als Nächster aus');
  assert.strictEqual(b.players[1].tricks, 1, 'Bannkreis-Spieler bekommt den Stich gutgeschrieben');
  // Umgekehrte Reihenfolge: Riss zuerst, Bannkreis danach löscht
  // ihn ebenfalls aus – Ansage nennt den Riss als zerstört.
  const b2 = scenario([['sonder-bombe'],['sonder-bannkreis'],['blau-13']],
    [[0,'sonder-bombe'],[1,'sonder-bannkreis'],[2,'blau-13']], 'rot');
  assert.ok(b2.events.some(ev => /zerstört: Riss/.test(ev.text)), 'Bannkreis-Ansage nennt den Riss als zerstört');
  assert.strictEqual(b2.lastTrick.winner, 1, 'Bannkreis (3 in Trumpf) schlägt Blau 13, Riss ausgelöscht');
  // Riss in einen schon liegenden Bannkreis gespielt: Ansage sagt
  // die Auslöschung, der Stich wird normal gewertet.
  const b3 = scenario([['sonder-bannkreis'],['sonder-bombe'],['blau-13']],
    [[0,'sonder-bannkreis'],[1,'sonder-bombe'],[2,'blau-13']], 'rot');
  assert.ok(b3.events.some(ev => /Bannkreis löscht ihn aus/.test(ev.text)), 'Riss-Ansage: vom Bannkreis ausgelöscht');
  assert.strictEqual(b3.lastTrick.winner, 0, 'Bannkreis gewinnt, Riss wirkungslos');
  console.log('OK Riss-Stich: keine Sonderkarten-Effekte (Klingentänzer/Dieb/Farbwechsel/Sturmwirbel); Bannkreis löscht den Riss aus');
}

{ // Wolke: beim Spielen nur Farbe ansagen, Gewinner muss Vorhersage ändern
  const t = scenario([['sonder-wolke','blau-02'],['rot-13','blau-03'],['rot-02','blau-04']],
    [[0,'sonder-wolke','rot'],[1,'rot-13'],[2,'rot-02']], 'gruen');
  const playEv = t.events.find(ev => ev.text.startsWith('Sturmwirbel!'));
  assert.strictEqual(playEv.text, 'Sturmwirbel! Spieler 1 spielt 9½ in Rot.', 'Wolke-Spielansage ohne Änderungs-Info');
  assert.ok(!playEv.text.includes('ändern'));
  assert.strictEqual(playEv.delay, E.ACTION_DELAY); assert.strictEqual(playEv.duration, 5400);
  assert.strictEqual(t.lastTrick.winner, 1, 'Rot 13 gewinnt den Stich mit der Wolke');
  t.players[1].bid = 1;
  E.collectTrick(t, rng(3));
  assert.strictEqual(t.phase, 'wolkeChoice');
  assert.strictEqual(t.pending.seat, 1, 'Stich-Gewinner ändert, nicht der Wolke-Spieler');
  const mussEv = t.events[t.events.length-1];
  assert.strictEqual(mussEv.text, 'Sturmwirbel-Stich an Spieler 2 – Ansage um 1 ändern!');
  assert.strictEqual(mussEv.delay, E.ACTION_DELAY); assert.strictEqual(mussEv.duration, 5400);
  E.wolkeAdjust(t, 1, 1, rng(3));
  assert.strictEqual(t.players[1].bid, 2);
  assert.strictEqual(t.events[t.events.length-1].text, 'Spieler 2 ändert seine Ansage um +1 auf 2.');
  console.log('OK Wolke-Ansagen: Spielen nur Farbe, Gewinner muss ändern, dann +1-Info');
}
{ // Wolke-Anpassung im Schweigegelübde: neuer Ansage-Wert darf in
  // KEINER öffentlichen Meldung auftauchen (Dennis) – nur der Spieler
  // selbst erfährt privat Richtung + neuen Wert.
  const t = scenario([['sonder-wolke','blau-02'],['rot-13','blau-03'],['rot-02','blau-04']],
    [[0,'sonder-wolke','rot'],[1,'rot-13'],[2,'rot-02']], 'gruen');
  t.bidMode = 'geheim';
  t.players[1].bid = 1;
  E.collectTrick(t, rng(3));
  assert.strictEqual(t.phase, 'wolkeChoice');
  const before = t.events.length;
  E.wolkeAdjust(t, 1, 1, rng(3));
  assert.strictEqual(t.players[1].bid, 2);
  const pub = E.viewFor(t, 0).events.filter(ev => ev.id > 0).slice(-4);
  assert.ok(pub.some(ev => ev.text === 'Spieler 2 passt seine Ansage an.'), 'öffentlich nur neutrale Anpassungs-Meldung');
  assert.ok(!pub.some(ev => /auf 2|\+1|−1/.test(ev.text)), 'kein neuer Wert/keine Richtung öffentlich');
  const priv = E.viewFor(t, 1).events;
  assert.ok(priv.some(ev => ev.text === 'Du änderst deine Ansage um +1 auf 2.'), 'privat erfährt der Spieler seinen neuen Wert');
  console.log('OK Wolke im Schweigegelübde: Anpassung ohne Wert/Richtung nach außen');
}
{ // Jongleur/Farbwechsel: beim Spielen nur die Bestimmung ansagen
  const j = scenario([['sonder-jongleur','rot-02'],['blau-03','rot-03'],['blau-04','rot-04']],
    [[0,'sonder-jongleur','blau'],[1,'blau-03'],[2,'blau-04']], 'gruen');
  const jEv = j.events.find(ev => ev.text.startsWith('Klingentänzer!'));
  assert.strictEqual(jEv.text, 'Klingentänzer! Spieler 1 spielt 7½ in Blau.', 'Jongleur-Spielansage ohne Weitergeben-Versprechen');
  E.collectTrick(j, rng(3));
  assert.strictEqual(j.phase, 'jongleurPass', 'Weitergeben erst nach dem Stich');
  assert.strictEqual(j.events[j.events.length-1].text, 'Klingentänzer! Alle geben eine Karte nach links.');
  E.jongleurPass(j, 0, 'rot-02'); E.jongleurPass(j, 1, 'rot-03'); E.jongleurPass(j, 2, 'rot-04');
  for (let seat = 0; seat < 3; seat++) {
    const priv = E.viewFor(j, seat).events.filter(ev => ev.text.includes('Du bekommst'));
    assert.strictEqual(priv.length, 1, 'jeder sieht nur seine eigene neue Karte');
    assert.ok(priv[0].text.startsWith('Klingentänzer! Du bekommst '));
  }
  assert.ok(E.viewFor(j, 0).events.some(ev => ev.text.includes('von Spieler 3')), 'Spieler 1 bekommt von rechts (Spieler 3)');
  const f = scenario([['sonder-farbwechsel','rot-02'],['blau-03','rot-03'],['blau-04','rot-04']],
    [[0,'sonder-farbwechsel','blau']], 'gruen');
  assert.strictEqual(f.trump, 'blau', 'Farbwechsel gilt sofort');
  assert.strictEqual(f.events[0].text, 'Farbwechsel! Spieler 1 macht Blau zum Trumpf.', 'Farbwechsel-Ansage bleibt wie sie war');
  console.log('OK Jongleur/Farbwechsel-Ansagen: erst Bestimmung, Folgen bei Eintreten');
}

{ // Hausregel Trumpf: Geber-Wahl nur Wolke/Jongleur, Werwolf wählt selbst, sonst kein Trumpf
  // Deterministisches Mischen: Deck bleibt unverändert, nur Zielposition
  // (Trumpfkarte, Index 65 bei 3 Spielern/Runde 2) wird getauscht.
  // Deck-Reihenfolge: 0-14 Rot (13=Gaukler,14=Magier), 60 Drache, 63 Werwolf, 64 Jongleur, 65 Wolke.
  function trumpRound(desiredIdx, swapAt = 65) {
    const t = E.createTable({ playerCount: 3, hostToken: 'h' });
    t.players.forEach(p => { p.claimed = true; });
    t.round = 1; t.dealer = 2; // nextRound -> Runde 2, Geber Platz 0
    let i = 71;
    const rng = () => { const j = i === swapAt ? desiredIdx : i; const v = (j + 0.5) / (i + 1); i--; return v; };
    E.nextRound(t, rng);
    return t;
  }
  for (const [idx, name] of [[14,'Magier'],[13,'Gaukler'],[60,'Weltenfresser']]) {
    const t = trumpRound(idx);
    assert.strictEqual(t.phase, 'bidding', name + ' aufgedeckt: keine Wahl');
    assert.strictEqual(t.trump, null, name + ' aufgedeckt: kein Trumpf');
    assert.ok(t.events.some(ev => ev.text === 'Kein Trumpf in dieser Runde.'), name + '-Info-Ansage');
    assert.strictEqual(E.viewFor(t, 1).trump, null);
  }
  for (const [idx, name] of [[65,'Sturmwirbel'],[64,'Klingentänzer']]) {
    const t = trumpRound(idx);
    assert.strictEqual(t.phase, 'trumpChoice', name + ' aufgedeckt: Geber-Wahl');
    assert.strictEqual(t.pending.seat, 0, 'Geber wählt');
    assert.strictEqual(t.pending.reason, 'trumpCard');
    assert.strictEqual(E.viewFor(t, 1).pending.reason, 'trumpCard', 'Grund auch für andere sichtbar');
    assert.throws(() => E.chooseTrump(t, 0, 'none'), /nur bei der Mondbestie/, 'Geber darf nicht kein Trumpf wählen');
    E.chooseTrump(t, 0, 'rot');
    assert.strictEqual(t.trump, 'rot'); assert.strictEqual(t.phase, 'bidding');
  }
  { // Werwolf auf der Hand (Index 71 = erste ausgeteilte Karte, Platz 0):
    // tauscht mit Trumpfkarte (Wolke) und wählt selbst, auch kein Trumpf.
    const t = trumpRound(63, 71);
    assert.strictEqual(t.phase, 'trumpChoice', 'Werwolf-Spieler wählt');
    assert.strictEqual(t.pending.seat, 0); assert.strictEqual(t.pending.reason, 'werwolf');
    assert.ok(t.players[0].hand.includes('sonder-wolke'), 'Trumpfkarte getauscht');
    assert.ok(!t.players[0].hand.includes('sonder-werwolf'), 'Werwolf abgegeben');
    E.chooseTrump(t, 0, 'none');
    assert.strictEqual(t.trump, null, 'Werwolf darf kein Trumpf wählen');
    assert.strictEqual(t.phase, 'bidding');
    assert.ok(t.events.some(ev => ev.text === 'Spieler 1 wählt keinen Trumpf.'));
    // Ereignis-Texte kurz halten (Dennis: lange Ansagen zerhacken die
    // Punkte-Tabelle) – Mondbestie-Ansage nennt die genommene Karte,
    // ohne den alten Zusatz „hat die Mondbestie, tauscht …“.
    assert.ok(t.events.some(ev => ev.text === 'Mondbestie! Spieler 1 nimmt Sturmwirbel und bestimmt den Trumpf.'),
      'Mondbestie-Ansage kurz: ' + t.events.map(ev => ev.text).join(' | '));
    assert.ok(!t.events.some(ev => ev.text.includes('hat die Mondbestie, tauscht')), 'alter Mondbestie-Langtext weg');
  }
  console.log('OK Hausregel Trumpf: Wolke/Jongleur Geber-Wahl, Werwolf eigene Wahl, sonst kein Trumpf + Info');
}

{ // Werwolf: genommene Karte als NEU markiert + private Info nur für Besitzer
  // Wie oben: Index 71 = erste ausgeteilte Karte (Platz 0), Trumpfkarte Index 65 (Wolke)
  function werwolfRound(round) {
    const t = E.createTable({ playerCount: 3, hostToken: 'h' });
    t.players.forEach(p => { p.claimed = true; });
    t.round = round - 1; t.dealer = 2;
    let i = 71;
    const swapAt = 71, desiredIdx = 63; // Werwolf
    const rng = () => { const j = i === swapAt ? desiredIdx : i; const v = (j + 0.5) / (i + 1); i--; return v; };
    E.nextRound(t, rng);
    return t;
  }
  const t = werwolfRound(2);
  assert.strictEqual(t.pending.reason, 'werwolf');
  assert.ok(t.players[0].hand.includes('sonder-wolke'), 'Wolke genommen');
  assert.strictEqual(t.players[0].newCardId, 'sonder-wolke', 'NEU-Markierung auf genommener Karte');
  assert.strictEqual(E.viewFor(t, 0).players[0].newCardId, 'sonder-wolke', 'Besitzer sieht NEU');
  assert.strictEqual(E.viewFor(t, 1).players[0].newCardId, null, 'andere sehen keine Markierung');
  const priv = E.viewFor(t, 0).events.filter(ev => ev.text.includes('Du nimmst'));
  assert.strictEqual(priv.length, 1, 'private Werwolf-Info für Besitzer');
  assert.ok(priv[0].text.includes('Sturmwirbel') && priv[0].text.includes('NEU'), 'Info benennt Karte + NEU');
  assert.ok(!E.viewFor(t, 1).events.some(ev => ev.text.includes('Du nimmst')), 'private Info nicht für andere');
  assert.ok(E.viewFor(t, 1).events.some(ev => ev.text.includes('nimmt Sturmwirbel')), 'andere sehen kurz die genommene Karte');
  // Runde 1 (Stirn-Karte): keine Namens-Info an Besitzer, NEU erst bei offener Hand
  const t1 = werwolfRound(1);
  assert.strictEqual(t1.pending.reason, 'werwolf');
  assert.ok(!E.viewFor(t1, 0).events.some(ev => ev.text.includes('Du nimmst')), 'Runde 1: eigene Karte bleibt geheim');
  assert.strictEqual(E.viewFor(t1, 0).players[0].newCardId, null, 'Runde 1: NEU verdeckt');
  assert.strictEqual(E.viewFor(t1, 0).players[0].hand.length, 0, 'Runde 1: Hand verdeckt');
  console.log('OK Werwolf: NEU-Markierung + private Info, Runde 1 bleibt verdeckt');
}

{ // Bots schlauer: gezielte Entscheidungen
  function botScen(hands, trick, bids, tricks, trump='gruen', pot=0) {
    const t = E.createTable({ playerCount: hands.length, hostToken: 'h' });
    t.phase='playing'; t.round=5; t.trump=trump; t.pot=pot; t.current=hands.length-1; t.leader=0;
    t.players.forEach((p,i)=>{ p.claimed=true; p.hand=[...hands[i]]; p.bid=bids[i]; p.tricks=tricks[i]; });
    t.trick=trick; t.playedCards=trick.map(x=>x.cardId);
    return t;
  }
  const last = hands => hands.length-1;
  // Ansage erfüllt: Magier nicht verballern, klein abwerfen
  let hands=[['blau-02'],['blau-03'],['rot-zauberer','rot-02']];
  let t=botScen(hands,[{seat:0,cardId:'rot-13'},{seat:1,cardId:'rot-03'}],[1,0,1],[0,0,1]);
  assert.strictEqual(E.botPlay(t,last(hands),rng(1)).cardId,'rot-02','Bot duckt mit erfüllter Ansage statt Magier');
  // Stich muss her: billigste Gewinnkarte, Magier sparen
  hands=[['blau-02'],['blau-03'],['rot-11','rot-zauberer']];
  t=botScen(hands,[{seat:0,cardId:'rot-10'},{seat:1,cardId:'rot-03'}],[0,0,2],[0,0,0]);
  assert.strictEqual(E.botPlay(t,last(hands),rng(1)).cardId,'rot-11','Bot gewinnt billig statt mit Magier');
  // Bannkreis gegen Drache, wenn Stich gebraucht wird
  hands=[['blau-02'],['blau-03'],['sonder-bannkreis','rot-02']];
  t=botScen(hands,[{seat:0,cardId:'sonder-drache'},{seat:1,cardId:'rot-03'}],[1,0,1],[0,0,0]);
  assert.strictEqual(E.botPlay(t,last(hands),rng(1)).cardId,'sonder-bannkreis','Bot nutzt Bannkreis gegen Drache');
  // Bombe, um Nebel-Pott zu verweigern, wenn Ansage erfüllt
  hands=[['blau-02'],['blau-03'],['sonder-bombe','rot-zauberer']];
  t=botScen(hands,[{seat:0,cardId:'rot-13'},{seat:1,cardId:'rot-03'}],[1,0,1],[0,0,1],'gruen',1);
  assert.strictEqual(E.botPlay(t,last(hands),rng(1)).cardId,'sonder-bombe','Bot sprengt Pott mit Bombe');
  // Farbwechsel auf eigene starke Farbe
  hands=[['blau-02'],['blau-03'],['sonder-farbwechsel','blau-13','blau-12']];
  t=botScen(hands,[{seat:0,cardId:'rot-13'},{seat:1,cardId:'rot-03'}],[0,0,2],[0,0,0]);
  const fw=E.botPlay(t,last(hands),rng(1));
  assert.strictEqual(fw.cardId,'sonder-farbwechsel'); assert.strictEqual(fw.choice,'blau','Farbwechsel auf eigene Stärke');
  console.log('OK Bot-Entscheidungen: ducken, billig gewinnen, Bannkreis, Bombe, Farbwechsel');
}
{ // Bots verbessert (Deal): Abgabe verschenkt keine Premium-Karten mehr,
  // Bluttrinker-Absaugen und Großmagier-Wertung werden ausgenutzt.
  function passScen(hand, bid, tricks, difficulty) {
    const t = E.createTable({ playerCount: 3, hostToken: 'h', difficulty });
    t.phase='jongleurPass'; t.round=5; t.trump='gruen'; t.pending={type:'jongleur',choices:{}};
    t.players.forEach((p,i)=>{ p.claimed=true; p.isBot=true; p.bid=bid; p.tricks=tricks;
      p.hand = i===0 ? [...hand] : ['rot-02','blau-03','gelb-04']; });
    const before = [...t.players[0].hand];
    for (let k=0;k<3;k++) E.botStep(t, rng(3));
    return before.find(id => !t.players[0].hand.includes(id));
  }
  // Ansage offen: Magier/Weltenfresser/13er bleiben, eine der wertlosen Karten
  // geht raus (welche der beiden fast gleichen, ist egal – der Meister
  // behält mit der kalibrierten Verteilung sogar gezielt die schwächere,
  // weil sie die exakte Ansage weniger gefährdet).
  const wertlos = id => ['blau-02','gelb-03'].includes(id);
  assert.ok(wertlos(passScen(['rot-zauberer','blau-02','gelb-03'], 1, 0, 'bannkreis')), 'Meister verschenkt keinen Magier');
  assert.ok(wertlos(passScen(['sonder-drache','blau-02','gelb-03'], 1, 0, 'bannkreis')), 'Meister verschenkt keinen Weltenfresser');
  assert.ok(wertlos(passScen(['rot-13','blau-02','gelb-03'], 1, 0, 'schatten')), 'Aufsteiger verschenkt keine 13');
  // Ansage 0 schon erfüllt: gefährliche Gewinnkarte gezielt loswerden
  assert.strictEqual(passScen(['rot-zauberer','blau-02','gelb-03'], 0, 0, 'bannkreis'), 'rot-zauberer', 'Meister wird Zwangsgewinner bei Ansage 0 los');
  // Bluttrinker: Stich geht an Gegner, aber der abgesaugte Stich zählt –
  // wer noch einen Stich braucht, spielt ihn statt einer wertlosen Karte.
  function playScen(hands, trick, bids, tricks, trump, opts={}) {
    const t = E.createTable({ playerCount: hands.length, hostToken: 'h', ...opts });
    t.phase='playing'; t.round=5; t.trump=trump; t.current=hands.length-1; t.leader=0;
    t.players.forEach((p,i)=>{ p.claimed=true; p.isBot=true; p.hand=[...hands[i]]; p.bid=bids[i]; p.tricks=tricks[i]; });
    t.trick=trick; t.playedCards=trick.map(x=>x.cardId);
    return t;
  }
  // (Der Stichführer hat hier schon einen Stich – nur dann saugt der
  // Bluttrinker überhaupt ab, Dennis-Regel 31.12.2026.)
  let bt = playScen([['blau-02'],['blau-03'],['sonder-bluttrinker','blau-04']],
    [{seat:0,cardId:'rot-13'},{seat:1,cardId:'gruen-13'}], [1,1,1], [0,1,0], 'gruen', { difficulty:'bannkreis' });
  assert.strictEqual(E.botPlay(bt, 2, rng(1), 'bannkreis').cardId, 'sonder-bluttrinker', 'Bluttrinker saugt Stich ab statt wertlos abzuwerfen');
  // Großmagier: Magier schlägt den Weltenfresser – Meister nutzt das, wenn der
  // Stich gebraucht wird (normal wäre der Magier hier verschwendet).
  // Ansage 2 bei 2 Restkarten: Beide Stiche müssen her, Abducken mit
  // der 2 verliert die Runde sicher. (Bei Ansage 1 wäre Abducken
  // tatsächlich besser – die 2 als letztes Anspiel gewinnt zu oft
  // aus Versehen; das deckt die Monte-Carlo-Prüfung des Meisters auf.)
  let gm = playScen([['blau-02'],['blau-03'],['rot-zauberer','rot-02']],
    [{seat:0,cardId:'sonder-drache'},{seat:1,cardId:'rot-03'}], [1,0,2], [0,0,0], 'gruen', { difficulty:'bannkreis', grossmagier:true });
  assert.strictEqual(E.botPlay(gm, 2, rng(1), 'bannkreis').cardId, 'rot-zauberer', 'Großmagier: Magier gegen Weltenfresser');
  console.log('OK Bot-Verbesserungen: Abgabe, Bluttrinker-Absaugen, Großmagier');
}
{ // Ansage 0 / erfüllte Ansage (Dennis-Befund: Bot sagt 0 an und spielt
  // hohe Zahlenkarten aus): Meister-Bots vermeiden Stiche
  // konsequent – beim Ausspiel die ungefährlichste Karte, im Stich
  // abducken, wann immer ein Abducken möglich ist.
  function zeroScen(hand, bid, tricks, trump, trick, leaderSeat) {
    const hands = [['blau-02'], ['blau-03'], hand];
    const t = E.createTable({ playerCount: 3, hostToken: 'h', difficulty: 'bannkreis' });
    t.phase = 'playing'; t.round = 5; t.trump = trump; t.pot = 0;
    t.leader = leaderSeat; t.current = 2;
    t.players.forEach((p, i) => { p.claimed = true; p.isBot = true; p.hand = [...hands[i]];
      p.bid = [0, 0, bid][i]; p.tricks = [0, 0, tricks][i]; });
    t.trick = trick; t.playedCards = trick.map(x => x.cardId);
    return t;
  }
  for (const lvl of ['bannkreis']) {
    // Ausspiel bei Ansage 0, kein Trumpf: niedrigste/ungefährlichste Karte
    let t = zeroScen(['gelb-10', 'rot-03', 'blau-05'], 0, 0, null, [], 2);
    assert.strictEqual(E.botPlay(t, 2, rng(1), lvl).cardId, 'rot-03', `${lvl}: Ansage 0 spielt niedrigste Karte aus`);
    // Nur hohe Karten auf der Hand: die niedrigere von beiden
    t = zeroScen(['gelb-13', 'gelb-11'], 0, 0, null, [], 2);
    assert.strictEqual(E.botPlay(t, 2, rng(1), lvl).cardId, 'gelb-11', `${lvl}: Ansage 0 spielt von zwei hohen die niedrigere aus`);
    // Erfüllte Ansage (1 von 1): ebenfalls ungefährlichste Karte ausspielen
    t = zeroScen(['gelb-10', 'rot-03', 'blau-05'], 1, 1, null, [], 2);
    assert.strictEqual(E.botPlay(t, 2, rng(1), lvl).cardId, 'rot-03', `${lvl}: erfüllte Ansage spielt niedrigste Karte aus`);
    // Im Stich abducken: Blau 8 liegt, Bot hat Blau 10 (gewinnt) und
    // Blau 5 (duckt) – bei Ansage 0 muss die 5 kommen.
    t = zeroScen(['blau-10', 'blau-05', 'rot-02'], 0, 0, 'gruen', [{ seat: 0, cardId: 'blau-08' }], 0);
    assert.strictEqual(E.botPlay(t, 2, rng(1), lvl).cardId, 'blau-05', `${lvl}: Ansage 0 duckt im Stich ab`);
  }
  console.log('OK Ansage 0/erfüllt: Meister spielen niedrig aus und ducken ab');
}
{ // Bot-Ansage Runde 1 (Stirn-Karten, Hauskonvention Dennis): standardmäßig 1,
  // außer sichtbar gute Karten an anderen Stirnen oder +1/−1 verbietet die 1.
  function bidScen(hands, seat, bids = [null,null,null,null], leader = 0) {
    const t = E.createTable({ playerCount: hands.length, hostToken: 'h' });
    t.phase = 'bidding'; t.round = 1; t.trump = null; t.trumpCard = null;
    t.leader = leader; t.current = seat; t.playedCards = [];
    t.players.forEach((p,i)=>{ p.claimed=true; p.isBot=true; p.hand=[...hands[i]]; p.bid=bids[i]; });
    return t;
  }
  const r = rng(11);
  // Konkrete Lage Dennis: Jochen (0) spielt aus, Kalle Rot 12, Dennis Gaukler.
  // Eigene Karte darf nicht einfließen: mit Magier wie mit Pilz Ansage 1.
  let t = bidScen([['gruen-zauberer'],['rot-12'],['blau-05'],['gelb-narr']], 0);
  assert.strictEqual(E.botBid(t, 0, r), 1, 'Runde 1: Ausspieler sagt standardmäßig 1 an (Rot 12 sichtbar reicht nicht für 0)');
  t = bidScen([['gruen-01'],['rot-12'],['blau-05'],['gelb-narr']], 0);
  assert.strictEqual(E.botBid(t, 0, r), 1, 'Runde 1: eigene verdeckte Karte wird nicht gewusst (kein Cheating)');
  assert.ok(E.round1WinProb(t, 0) > 0.6, 'Ausspieler gewinnt diese Lage in über 60 % der Fälle');
  // Sichtbar gute Karten: Magier / Drache / zwei hohe Karten -> 0
  t = bidScen([['gruen-01'],['blau-zauberer'],['blau-05'],['gelb-narr']], 0);
  assert.strictEqual(E.botBid(t, 0, r), 0, 'Magier an fremder Stirn -> 0');
  assert.ok(E.round1WinProb(t, 0) < 0.1, 'gegen sichtbaren Magier Gewinnchance unter 10 %');
  t = bidScen([['gruen-01'],['sonder-drache'],['blau-05'],['gelb-narr']], 0);
  assert.strictEqual(E.botBid(t, 0, r), 0, 'Drache an fremder Stirn -> 0');
  t = bidScen([['gruen-01'],['rot-13'],['blau-13'],['gelb-narr']], 0);
  assert.strictEqual(E.botBid(t, 0, r), 0, 'zwei 13er an fremden Stirnen -> 0');
  // Nicht-Ausspieler: Ausspieler hat die 13 -> 0; schwache Stirnen -> 1
  t = bidScen([['rot-13'],['gruen-01'],['blau-03'],['gelb-narr']], 1);
  assert.strictEqual(E.botBid(t, 1, r), 0, 'Ausspieler mit 13 sichtbar -> 0');
  t = bidScen([['rot-02'],['gruen-01'],['blau-03'],['gelb-narr']], 1);
  assert.strictEqual(E.botBid(t, 1, r), 1, 'schwache Stirn-Karten -> standardmäßig 1');
  // Dennis-Lage: Kalle (1, eigene Karte Gaukler unbekannt) ist nicht
  // Ausspieler, Ausspieler Jochen (0) hat sichtbar Blau 8 -> 0 statt 1.
  t = bidScen([['blau-08'],['rot-narr'],['gruen-03']], 1, [1,null,null], 0);
  assert.strictEqual(E.botBid(t, 1, r), 0, 'Ausspieler mit sichtbarer 8, Bot nicht Ausspieler -> 0');
  // Ausspieler mit 7 ist noch keine ordentliche Karte -> Standard 1.
  t = bidScen([['blau-07'],['rot-narr'],['gruen-03']], 1, [1,null,null], 0);
  assert.strictEqual(E.botBid(t, 1, r), 1, 'Ausspieler mit sichtbarer 7 -> standardmäßig 1');
  // Starke Sonderkarte beim Ausspieler (Wolke 9½ / Jongleur 7½) -> 0.
  t = bidScen([['sonder-wolke'],['rot-narr'],['gruen-03']], 1, [1,null,null], 0);
  assert.strictEqual(E.botBid(t, 1, r), 0, 'Ausspieler mit sichtbarer Wolke -> 0');
  t = bidScen([['sonder-jongleur'],['rot-narr'],['gruen-03']], 1, [1,null,null], 0);
  assert.strictEqual(E.botBid(t, 1, r), 0, 'Ausspieler mit sichtbarem Jongleur -> 0');
  // Bot ist selbst Ausspieler mit ordentlicher Karte -> Standard 1 bleibt.
  t = bidScen([['blau-08'],['rot-narr'],['gruen-03']], 0, [null,null,null], 0);
  assert.strictEqual(E.botBid(t, 0, r), 1, 'Bot selbst Ausspieler mit 8 -> standardmäßig 1');
  // +1/−1-Regel letzter Ansager: 1 verboten -> 0, 0 verboten -> 1 (auch gegen Magier)
  t = bidScen([['rot-02'],['blau-03'],['gelb-04'],['gruen-01']], 3, [0,0,0,null]);
  assert.strictEqual(E.botBid(t, 3, r), 0, 'letzter Ansager: 1 geht genau auf -> 0');
  t = bidScen([['rot-zauberer'],['blau-03'],['gelb-04'],['gruen-01']], 3, [1,0,0,null]);
  assert.strictEqual(E.botBid(t, 3, r), 1, 'letzter Ansager: 0 geht genau auf -> 1');
  console.log('OK Bot-Ansage Runde 1: Standard 1, Ausnahme gute Stirn-Karten, +1/-1');
}
{ // Bot-Simulation: alle Modi/Spielerzahlen ohne Hänger + neue Bots schlagen alte
  function playBotGame(seed, playerCount, mode, styles) {
    const t=E.createTable({playerCount,mode,hostToken:'h'});
    const r=rng(seed);
    t.players[0].claimed=false;
    E.startGame(t,r);
    t.players.forEach((p,i)=>{ p.isBot=true; p.botStyle=styles[i%styles.length]; });
    let guard=0;
    while (t.phase!=='gameEnd' && guard++<50000) {
      if (E.botStep(t,r)) continue;
      if (t.phase==='trickPause') E.finishTrick(t);
      else if (t.phase==='trickEnd') E.collectTrick(t,r);
      else if (t.phase==='roundEnd') E.nextRound(t,r);
      else throw new Error('Bot-Spiel hängt: '+t.phase);
    }
    assert.strictEqual(t.phase,'gameEnd','Bot-Spiel muss enden');
    return t;
  }
  for (const mode of ['basis','jubilaeum','dennis','custom'])
    for (const n of [3,4,5,6]) playBotGame(1234+n, n, mode, ['new']);
  // Neu gegen alt, Sitzrotation gegen Platzvorteil (deterministisch)
  let newScore=0, oldScore=0, newN=0, oldN=0;
  for (let g=0; g<40; g++) {
    const styles=['new','old','new','old'].map((_,i)=>['new','old','new','old'][(i+g)%4]);
    const t=playBotGame(1000+g*7919, 4, 'dennis', styles);
    t.players.forEach(p=>{ if(p.botStyle==='new'){newScore+=p.score;newN++;} else {oldScore+=p.score;oldN++;} });
  }
  console.log(`OK Bot-Simulation alle Modi/Spielerzahlen; neu Ø ${(newScore/newN).toFixed(1)} vs. alt Ø ${(oldScore/oldN).toFixed(1)} Punkte (40 Spiele)`);
  assert.ok(newScore/newN > oldScore/oldN + 8, 'neue Bots müssen alte deutlich schlagen');
}


// Runden-Optionen + Ansage-Modi (Dennis): Schnell 5/8, Standard max. 15,
// verdeckt (gleichzeitig aufdecken), geheim (bis Rundenende), +1/-1-Schalter
{
  for (const rounds of [5, 8]) {
    const t = E.createTable({ playerCount: 4, rounds, hostToken: 'h' });
    assert.strictEqual(t.totalRounds, rounds);
    assert.strictEqual(E.viewFor(t, 0).totalRounds, rounds, 'Anzeige R x/' + rounds);
  }
  const std = E.createTable({ playerCount: 3, hostToken: 'h' });
  assert.strictEqual(std.totalRounds, 20, 'zu dritt Standard 20');
  assert.strictEqual(std.bidMode, 'offen'); assert.strictEqual(std.plusMinus, true, '+1/-1 Standard an');

  // +1/-1 aus: Summe darf genau aufgehen
  const off = E.createTable({ playerCount: 3, plusMinus: false, hostToken: 'h' });
  assert.strictEqual(off.plusMinus, false);
  E.startGame(off, rng(7));
  if (off.phase === 'trumpChoice') E.chooseTrump(off, off.pending.seat, 'rot', rng(7));
  const order = [off.current, (off.current+1)%3, (off.current+2)%3];
  E.bid(off, order[0], 0); E.bid(off, order[1], 0);
  assert.strictEqual(E.forbiddenBid(off), null, '+1/-1 aus: keine verbotene Ansage');
  E.bid(off, order[2], 1); // geht genau auf – erlaubt
  assert.strictEqual(off.phase, 'playing');

  // Verdeckt: gleichzeitig ansagen, fremde Ansage unsichtbar, dann aufdecken
  const v = E.createTable({ playerCount: 4, rounds: 5, bidMode: 'verdeckt', plusMinus: true, hostToken: 'h' });
  assert.strictEqual(v.plusMinus, false, 'verdeckt: +1/-1 automatisch aus');
  E.startGame(v, rng(21));
  if (v.phase === 'trumpChoice') E.chooseTrump(v, v.pending.seat, 'rot', rng(21));
  assert.strictEqual(v.phase, 'bidding');
  E.bid(v, 2, 1); // Reihenfolge egal
  let view = E.viewFor(v, 0);
  assert.strictEqual(view.players[2].bid, null, 'verdeckt: fremde Ansage unsichtbar');
  assert.strictEqual(view.players[2].bidDone, true, 'verdeckt: nur „abgegeben“ sichtbar');
  assert.strictEqual(E.knownBid(v, 0, 2), null, 'Bot darf verdeckte Ansage nicht kennen');
  assert.throws(() => E.bid(v, 2, 0), /schon angesagt/);
  E.bid(v, 0, 0);
  assert.strictEqual(E.viewFor(v, 0).players[0].bid, 0, 'eigene Ansage sichtbar');
  const r = rng(3); let guard = 0;
  while (v.phase === 'bidding' && guard++ < 20) assert.ok(E.botStep(v, r), 'Bots sagen verdeckt mit');
  assert.strictEqual(v.phase, 'playing', 'nach allen Ansagen wird gespielt');
  view = E.viewFor(v, 0);
  assert.ok(view.players.every(p => p.bid !== null), 'verdeckt: nach Aufdecken alle Ansagen sichtbar');
  assert.ok(v.events.some(ev => ev.text === 'Ansagen aufgedeckt!'), 'Aufdeck-Ansage');

  // Geheim (Schweigegelübde): Ansagen UND fremde Stichzahlen bis zum
  // Rundenende unsichtbar (Dennis) – nur eigene Werte sieht man selbst,
  // der Gesamtpunktestand (score) bleibt offen.
  const g = E.createTable({ playerCount: 4, rounds: 5, bidMode: 'geheim', hostToken: 'h' });
  assert.strictEqual(g.plusMinus, false, 'geheim: +1/-1 automatisch aus');
  E.startGame(g, rng(33));
  if (g.phase === 'trumpChoice') E.chooseTrump(g, g.pending.seat, 'blau', rng(33));
  E.bid(g, 0, 1);
  guard = 0;
  while (g.phase === 'bidding' && guard++ < 20) assert.ok(E.botStep(g, rng(4)), 'Bots sagen geheim mit');
  assert.strictEqual(g.phase, 'playing');
  view = E.viewFor(g, 0);
  assert.strictEqual(view.players[0].bid, 1, 'geheim: eigene Ansage sichtbar');
  assert.ok(view.players.slice(1).every(p => p.bid === null && p.bidDone), 'geheim: fremde Ansagen unsichtbar');
  assert.strictEqual(typeof view.players[0].tricks, 'number', 'geheim: eigene Stichzahl sichtbar');
  assert.ok(view.players.slice(1).every(p => p.tricks === null), 'geheim: fremde Stichzahlen unsichtbar');
  assert.ok(view.players.every(p => typeof p.score === 'number'), 'Punktestand bleibt sichtbar');
  assert.strictEqual(E.knownBid(g, 1, 0), null, 'Bot kennt geheime Ansage nicht');
  assert.strictEqual(E.knownTricks(g, 1, 0), null, 'fremde Stichzahl im Schweigegelübde geheim');
  assert.strictEqual(E.knownTricks(g, 0, 0), g.players[0].tricks, 'eigene Stichzahl bekannt');
  // Kein Karten-Verlauf mehr an Clients: nur Runden-Ergebnisse + letzter Stich
  assert.ok(!('trickHistory' in view), 'API-Zustand ohne Stich-Karten-Historie');
  assert.ok(Array.isArray(view.history) && 'lastTrick' in view, 'Runden-Ergebnisse + letzter Stich bleiben');

  // Komplette Schnell-Partien verdeckt + geheim mit Bots laufen durch
  for (const bidMode of ['verdeckt', 'geheim']) {
    const t = E.createTable({ playerCount: 4, rounds: 5, bidMode, hostToken: 'h' });
    const rr = rng(55);
    t.players[0].claimed = false;
    E.startGame(t, rr);
    t.players.forEach(p => { p.isBot = true; });
    guard = 0;
    while (t.phase !== 'gameEnd' && guard++ < 20000) {
      if (E.botStep(t, rr)) continue;
      if (t.phase === 'trickPause') E.finishTrick(t);
      else if (t.phase === 'trickEnd') E.collectTrick(t, rr);
      else if (t.phase === 'roundEnd') E.nextRound(t, rr);
      else throw new Error('hängt (' + bidMode + '): ' + t.phase);
    }
    assert.strictEqual(t.phase, 'gameEnd', bidMode + '-Partie endet');
    assert.strictEqual(t.history.length, 5, bidMode + ': 5 Runden');
    const endView = E.viewFor(t, 0);
    assert.ok(endView.players.every(p => p.bid !== null), bidMode + ': am Ende Ansagen sichtbar');
  }
  console.log('OK Runden 5/8/Standard, Nebel-Ansage + Schweigegelübde, Kein Gleichstand aus');
}


// Eigene Modi-Namen + Schatten-Turnier/Einfarben-Fluch/Großmagier/neue Sonderkarten
{
  assert.strictEqual(E.createTable({playerCount:4,hostToken:'h'}).bidModeLabel,'Standard – Ansagen nacheinander');
  assert.strictEqual(E.createTable({playerCount:4,bidMode:'verdeckt',hostToken:'h'}).bidModeLabel,'Nebel-Ansage');
  assert.strictEqual(E.createTable({playerCount:4,bidMode:'geheim',hostToken:'h'}).bidModeLabel,'Schweigegelübde');

  // Schatten-Turnier: 10 Runden, 2..11 Karten (Basis zu sechst: 1..10)
  const turn = E.createTable({playerCount:4, rounds:'turnier', hostToken:'h'});
  assert.strictEqual(turn.totalRounds,10); assert.strictEqual(turn.tournament,true);
  E.startGame(turn, rng(8));
  if (turn.phase==='trumpChoice') E.chooseTrump(turn, turn.pending.seat, 'rot', rng(8));
  assert.strictEqual(E.cardsThisRound(turn),2,'Turnier Runde 1 = 2 Karten');
  assert.ok(turn.players.every(p=>p.hand.length===2));
  assert.strictEqual(E.viewFor(turn,0).cardsThisRound,2);
  const turn6 = E.createTable({playerCount:6, mode:'basis', rounds:'turnier', hostToken:'h'});
  assert.strictEqual(turn6.tournamentStart,1,'Basis zu sechst Staffel 1..10');

  // Einfarben-Fluch: alle Zahlen eine Farbe, höchster Wert gewinnt
  const ef = E.createTable({playerCount:3, einfarbig:true, hostToken:'h'});
  ef.phase='playing'; ef.round=1; ef.trump='gruen'; ef.leader=0; ef.current=0;
  ef.players.forEach((p,i)=>{p.claimed=true;p.bid=0;p.hand=[['rot-05'],['blau-09'],['gelb-13']][i];});
  E.playCard(ef,0,'rot-05');
  assert.deepStrictEqual(E.legalCards(ef,1),['blau-09'],'Einfarben-Fluch: Zahlenkarte muss bedienen'); E.playCard(ef,1,'blau-09'); E.playCard(ef,2,'gelb-13');
  E.finishTrick(ef);
  assert.strictEqual(ef.lastTrick.winner,2,'Einfarben-Fluch: 13 schlägt 9 und 5, Farbe egal');

  // Großmagier-Modus: Magier schlägt Drache; ohne Modus gewinnt Drache
  function dragonVsMage(gross) {
    const t=E.createTable({playerCount:3, grossmagier:gross, hostToken:'h'});
    t.phase='playing'; t.round=1; t.trump='rot'; t.leader=0; t.current=0;
    t.players.forEach((p,i)=>{p.claimed=true;p.bid=0;p.hand=[['sonder-drache'],['blau-zauberer'],['rot-02']][i];});
    E.playCard(t,0,'sonder-drache'); E.playCard(t,1,'blau-zauberer'); E.playCard(t,2,'rot-02');
    E.finishTrick(t); return t.lastTrick.winner;
  }
  assert.strictEqual(dragonVsMage(false),0,'normal: Drache gewinnt');
  assert.strictEqual(dragonVsMage(true),1,'Großmagier: Magier schlägt Drache');

  // Fluchweberin: niedrigste Zahlenkarte gewinnt; Magier unberührt
  const fl = E.createTable({playerCount:3, mode:'custom', specials:['fluchweberin','bluttrinker'], hostToken:'h'});
  assert.deepStrictEqual(fl.specials,['fluchweberin','bluttrinker']);
  fl.phase='playing'; fl.round=1; fl.trump='rot'; fl.leader=0; fl.current=0;
  fl.players.forEach((p,i)=>{p.claimed=true;p.bid=0;p.hand=[['rot-13'],['sonder-fluchweberin'],['blau-02']][i];});
  E.playCard(fl,0,'rot-13'); E.playCard(fl,1,'sonder-fluchweberin'); E.playCard(fl,2,'blau-02');
  E.finishTrick(fl);
  assert.strictEqual(fl.lastTrick.winner,2,'Fluchweberin: niedrigste Zahl (2) gewinnt');

  // Bluttrinker: 8 Trumpf, saugt Gewinner einen Stich ab – aber nur,
  // wenn der Gewinner VORHER schon einen Stich hatte (Dennis-Regel,
  // 31.12.2026). Fall 1: Gewinner hatte schon einen Stich → Absaugen.
  const bl = E.createTable({playerCount:3, mode:'custom', specials:['bluttrinker'], hostToken:'h'});
  bl.phase='playing'; bl.round=2; bl.trump='rot'; bl.leader=0; bl.current=0;
  bl.players.forEach((p,i)=>{p.claimed=true;p.bid=0;p.tricks=[1,0,0][i];
    p.hand=[['rot-13','blau-02'],['sonder-bluttrinker','blau-03'],['rot-02','blau-04']][i];});
  E.playCard(bl,0,'rot-13'); E.playCard(bl,1,'sonder-bluttrinker'); E.playCard(bl,2,'rot-02');
  E.finishTrick(bl);
  assert.strictEqual(bl.lastTrick.winner,0,'Rot 13 gewinnt Stich');
  E.collectTrick(bl, rng(2));
  assert.strictEqual(bl.players[0].tricks,1,'Bluttrinker saugt einen Stich ab (1 alter + 1 neuer − 1)');
  assert.strictEqual(bl.players[1].tricks,1,'Bluttrinker-Spieler bekommt den Stich');
  // Fall 2: Der gewonnene Stich ist der ERSTE des Gewinners → der
  // Bluttrinker saugt nichts ab, keine Absaug-Ansage.
  const bl2 = E.createTable({playerCount:3, mode:'custom', specials:['bluttrinker'], hostToken:'h'});
  bl2.phase='playing'; bl2.round=2; bl2.trump='rot'; bl2.leader=0; bl2.current=0;
  bl2.players.forEach((p,i)=>{p.claimed=true;p.bid=0;p.tricks=[0,0,1][i];
    p.hand=[['rot-13','blau-02'],['sonder-bluttrinker','blau-03'],['rot-02','blau-04']][i];});
  E.playCard(bl2,0,'rot-13'); E.playCard(bl2,1,'sonder-bluttrinker'); E.playCard(bl2,2,'rot-02');
  E.finishTrick(bl2);
  assert.strictEqual(bl2.lastTrick.winner,0,'Rot 13 gewinnt auch hier');
  const evBefore = bl2.events.length;
  E.collectTrick(bl2, rng(2));
  assert.strictEqual(bl2.players[0].tricks,1,'Erster Stich des Gewinners bleibt – kein Absaugen');
  assert.strictEqual(bl2.players[1].tricks,0,'Bluttrinker-Spieler bekommt nichts');
  assert.ok(!bl2.events.slice(evBefore).some(ev => /saugt .* einen Stich ab/.test(ev.text)), 'Keine Absaug-Ansage beim ersten Stich');

  // Bots kommen mit Turnier + beiden Toggles + neuen Sonderkarten klar
  const all = E.createTable({playerCount:4, rounds:'turnier', einfarbig:true, grossmagier:true,
    mode:'custom', specials:E.SPECIALS, hostToken:'h'});
  const rr=rng(77); all.players[0].claimed=false; E.startGame(all,rr);
  all.players.forEach(p=>{p.isBot=true;});
  let guard=0;
  while (all.phase!=='gameEnd' && guard++<30000) {
    if (E.botStep(all,rr)) continue;
    if (all.phase==='trickPause') E.finishTrick(all);
    else if (all.phase==='trickEnd') E.collectTrick(all,rr);
    else if (all.phase==='roundEnd') E.nextRound(all,rr);
    else throw new Error('hängt (alle Modi): '+all.phase);
  }
  assert.strictEqual(all.phase,'gameEnd');
  assert.strictEqual(all.history.length,10,'Schatten-Turnier 10 Runden');
  console.log('OK Schatten-Turnier, Einfarben-Fluch, Großmagier, Fluchweberin, Bluttrinker');
}


// Stichwertung Regression (Dennis, 28.12.): Grün aufgespielt, Trumpf Blau,
// Gelb darf den Stich NICHT bekommen. Nur im Einfarben-Fluch zählt der Wert.
{
  function playTrick({ trump = 'blau', einfarbig = false, leader = 0, hands, plays }) {
    const t = E.createTable({ playerCount: 3, einfarbig, hostToken: 'h' });
    t.phase = 'playing'; t.round = 2; t.trump = trump; t.leader = leader; t.current = leader;
    t.players.forEach((p, i) => { p.claimed = true; p.bid = 0; p.hand = [...hands[i]]; });
    for (const [seat, cardId] of plays) E.playCard(t, seat, cardId);
    E.finishTrick(t);
    return t;
  }
  // Genau Dennis' Lage: Kalle (1) Grün 4, Dennis (0) Gelb 8, Jochen (2) Gelb 3.
  const exact = playTrick({ leader: 1,
    hands: [['gelb-08'], ['gruen-04'], ['gelb-03']],
    plays: [[1, 'gruen-04'], [2, 'gelb-03'], [0, 'gelb-08']] });
  assert.strictEqual(exact.einfarbig, false, 'Standard: kein Einfarben-Fluch');
  assert.strictEqual(exact.lastTrick.winner, 1, 'Grün 4 gewinnt: einzige Karte der aufgespielten Farbe, kein Trumpf im Stich');
  // Gleiche Karten mit Einfarben-Fluch: dann (und nur dann) gewinnt Gelb 8.
  const fluch = playTrick({ leader: 1, einfarbig: true,
    hands: [['gelb-08'], ['gruen-04'], ['gelb-03']],
    plays: [[1, 'gruen-04'], [2, 'gelb-03'], [0, 'gelb-08']] });
  assert.strictEqual(fluch.lastTrick.winner, 0, 'Einfarben-Fluch: höchster Zahlenwert gewinnt');

  // Trumpf schlägt aufgespielte Farbe, höchste Trumpfkarte gewinnt.
  const trumpTrick = playTrick({
    hands: [['gruen-13'], ['blau-02'], ['blau-05']],
    plays: [[0, 'gruen-13'], [1, 'blau-02'], [2, 'blau-05']] });
  assert.strictEqual(trumpTrick.lastTrick.winner, 2, 'Blau 5 (höchster Trumpf) schlägt Grün 13');

  // Höchste Karte der aufgespielten Farbe gewinnt unter mehreren.
  const ledTrick = playTrick({
    hands: [['gruen-04'], ['gruen-08'], ['gelb-13']],
    plays: [[0, 'gruen-04'], [1, 'gruen-08'], [2, 'gelb-13']] });
  assert.strictEqual(ledTrick.lastTrick.winner, 1, 'Grün 8 gewinnt, Gelb 13 ist fremde Farbe ohne Trumpf');

  // Gaukler-Anspiel: erste Zahlenkarte bestimmt die Farbe (Farbzwang danach).
  const gaukler = E.createTable({ playerCount: 3, hostToken: 'h' });
  gaukler.phase = 'playing'; gaukler.round = 2; gaukler.trump = 'blau'; gaukler.leader = 0; gaukler.current = 0;
  gaukler.players.forEach((p, i) => { p.claimed = true; p.bid = 0;
    p.hand = [['rot-narr'], ['gelb-08'], ['gruen-13', 'gelb-03']][i]; });
  E.playCard(gaukler, 0, 'rot-narr');
  assert.deepStrictEqual(E.legalCards(gaukler, 1), ['gelb-08'], 'nach Gaukler-Anspiel noch keine Farbe gesetzt');
  E.playCard(gaukler, 1, 'gelb-08');
  assert.deepStrictEqual(E.legalCards(gaukler, 2), ['gelb-03'], 'Gelb ist jetzt die Farbe, muss bedient werden');
  E.playCard(gaukler, 2, 'gelb-03'); E.finishTrick(gaukler);
  assert.strictEqual(gaukler.lastTrick.winner, 1, 'Gelb 8 gewinnt den Gaukler-Stich');

  // Magier-Anspiel: kein Farbzwang, erster Magier gewinnt.
  const magier = E.createTable({ playerCount: 3, hostToken: 'h' });
  magier.phase = 'playing'; magier.round = 2; magier.trump = 'blau'; magier.leader = 0; magier.current = 0;
  magier.players.forEach((p, i) => { p.claimed = true; p.bid = 0;
    p.hand = [['rot-zauberer'], ['gelb-08', 'gruen-13'], ['blau-zauberer']][i]; });
  E.playCard(magier, 0, 'rot-zauberer');
  assert.deepStrictEqual(E.legalCards(magier, 1).sort(), ['gelb-08', 'gruen-13'], 'nach Magier-Anspiel kein Farbzwang');
  E.playCard(magier, 1, 'gelb-08'); E.playCard(magier, 2, 'blau-zauberer'); E.finishTrick(magier);
  assert.strictEqual(magier.lastTrick.winner, 0, 'erster Magier gewinnt');
  console.log('OK Stichwertung: aufgespielte Farbe/Trumpf/Gaukler-/Magier-Anspiel');
}

// Magier-Eröffnung (Dennis, Regel-Fix mit Live-Screenshot): Eröffnet ein
// Magier den Stich, bleibt der GANZE Stich farbfrei – eine danach
// gespielte Zahlenkarte setzt KEINE Bedienfarbe. Bisher setzte die
// erste Zahlenkarte nach dem Magier die Farbe fest und zwang die
// restlichen Spieler zum Bedienen (falsch).
{
  function magierTrick(hands, plays, trump = 'blau') {
    const t = E.createTable({ playerCount: hands.length, hostToken: 'h' });
    t.phase = 'playing'; t.round = 2; t.trump = trump;
    t.leader = plays[0][0]; t.current = plays[0][0];
    t.players.forEach((p, i) => { p.claimed = true; p.bid = 0; p.hand = [...hands[i]]; });
    return t;
  }
  // (i) Magier eröffnet, Rot 8 fällt danach: Spieler mit Rot auf der
  // Hand darf trotzdem eine fremde Farbe spielen (kein Bedienzwang).
  const t1 = magierTrick(
    [['rot-zauberer'], ['rot-08', 'gruen-05'], ['rot-03', 'gelb-13']],
    [[0, 'rot-zauberer']]);
  E.playCard(t1, 0, 'rot-zauberer', null, rng(3));
  E.playCard(t1, 1, 'rot-08', null, rng(3));
  assert.deepStrictEqual(E.legalCards(t1, 2).sort(), ['gelb-13', 'rot-03'],
    'Magier-Eröffnung: Rot im Stich erzeugt keinen Bedienzwang');
  E.playCard(t1, 2, 'gelb-13', null, rng(3)); // fremde Farbe ist legal
  E.finishTrick(t1);
  assert.strictEqual(t1.lastTrick.winner, 0, 'Magier-Eröffnung: erster Magier gewinnt weiterhin');

  // (ii) Doppelgänger als Magier eröffnet: derselbe farbfreie Stich.
  const t2 = magierTrick(
    [['sonder-gestaltenwandler'], ['rot-08', 'gruen-05'], ['rot-03', 'gelb-13']],
    [[0, 'sonder-gestaltenwandler']]);
  E.playCard(t2, 0, 'sonder-gestaltenwandler', 'zauberer', rng(3));
  E.playCard(t2, 1, 'rot-08', null, rng(3));
  assert.deepStrictEqual(E.legalCards(t2, 2).sort(), ['gelb-13', 'rot-03'],
    'Doppelgänger als Magier eröffnet: kein Bedienzwang');
  E.playCard(t2, 2, 'gelb-13', null, rng(3));
  E.finishTrick(t2);
  assert.strictEqual(t2.lastTrick.winner, 0, 'Doppelgänger-Magier gewinnt als erster Magier');

  // (iii) Gegenprobe Gaukler: Eröffnet ein Gaukler (oder Doppelgänger
  // als Gaukler), setzt die nächste Zahlenkarte weiterhin die Farbe.
  const t3 = magierTrick(
    [['sonder-gestaltenwandler'], ['rot-08', 'gruen-05'], ['rot-03', 'gelb-13']],
    [[0, 'sonder-gestaltenwandler']]);
  E.playCard(t3, 0, 'sonder-gestaltenwandler', 'narr', rng(3));
  E.playCard(t3, 1, 'rot-08', null, rng(3));
  assert.deepStrictEqual(E.legalCards(t3, 2), ['rot-03'],
    'Gaukler-Eröffnung: Rot bleibt Bedienfarbe (Gegenprobe)');

  // Magier, der NICHT eröffnet, ändert nichts: Rot angespielt, Magier
  // dazwischen – der Folgespieler muss weiter Rot bedienen.
  const t4 = magierTrick(
    [['rot-08', 'gruen-05'], ['blau-zauberer'], ['rot-03', 'gelb-13']],
    [[0, 'rot-08']]);
  E.playCard(t4, 0, 'rot-08', null, rng(3));
  E.playCard(t4, 1, 'blau-zauberer', null, rng(3));
  assert.deepStrictEqual(E.legalCards(t4, 2), ['rot-03'],
    'Magier im Stich (nicht Eröffnung): Bedienzwang bleibt');

  // (iv) Bots aller Stufen ziehen im Magier-Stich fehlerfrei und
  // dürfen die fremde Farbe auch wirklich spielen (volle legale Liste).
  for (const difficulty of ['lehrling', 'schatten', 'bannkreis', 'erzmagier']) {
    const bt = E.createTable({ playerCount: 3, hostToken: 'h', difficulty });
    bt.phase = 'playing'; bt.round = 2; bt.trump = 'blau'; bt.leader = 0; bt.current = 0;
    bt.players.forEach((p, i) => { p.claimed = true; p.isBot = true; p.bid = 1;
      p.hand = [['rot-zauberer'], ['rot-08', 'gruen-05'], ['rot-03', 'gelb-13', 'blau-02']][i]; });
    E.playCard(bt, 0, 'rot-zauberer', null, rng(11));
    E.playCard(bt, 1, 'rot-08', null, rng(11));
    bt.current = 2;
    assert.ok(E.legalCards(bt, 2).includes('gelb-13'),
      difficulty + ': Bot darf nach Magier-Eröffnung fremde Farbe spielen');
    E.botStep(bt, rng(11));
    assert.strictEqual(bt.players[2].hand.length, 2,
      difficulty + ': Bot zieht im Magier-Stich ohne Fehler');
  }
  console.log('OK Magier-Eröffnung: ganzer Stich farbfrei (auch Doppelgänger), Gaukler-Gegenprobe, Bots');
}


// Letzter Stich bleibt über den Rundenwechsel sichtbar (Dennis: zu Beginn
// der nächsten Runde nicht „Noch kein Stich gespielt“, sondern Vorrunden-Stich).
{
  const t = E.createTable({ playerCount: 3, rounds: 5, hostToken: 'h' });
  E.startGame(t, rng(5));
  assert.strictEqual(t.lastTrick, null, 'ganz am Spielanfang noch kein Stich');
  // Runde 1 gezielt zu Ende spielen: Grün 4 gewinnt (aufgespielte Farbe).
  t.phase = 'playing'; t.trump = 'blau'; t.leader = 0; t.current = 0;
  t.players.forEach((p, i) => { p.bid = 0; p.hand = [['gruen-04'], ['gelb-08'], ['gelb-03']][i]; });
  E.playCard(t, 0, 'gruen-04'); E.playCard(t, 1, 'gelb-08'); E.playCard(t, 2, 'gelb-03');
  E.finishTrick(t);
  assert.strictEqual(t.lastTrick.round, 1);
  assert.strictEqual(t.lastTrick.winner, 0);
  E.collectTrick(t, rng(5));
  assert.strictEqual(t.phase, 'roundEnd');
  E.nextRound(t, rng(6));
  assert.strictEqual(t.round, 2);
  assert.ok(['bidding','trumpChoice'].includes(t.phase), 'neue Runde läuft: ' + t.phase);
  assert.ok(t.lastTrick, 'letzter Stich der Vorrunde bleibt gespeichert');
  assert.strictEqual(t.lastTrick.round, 1, 'Kennzeichnung Runde 1 für die Ansicht');
  assert.strictEqual(t.lastTrick.winner, 0, 'Gewinner-Krone bleibt');
  assert.deepStrictEqual(t.lastTrick.plays.map(x => x.cardId), ['gruen-04','gelb-08','gelb-03']);
  assert.strictEqual(E.viewFor(t, 0).lastTrick.round, 1, 'Ansicht für Spieler enthält Vorrunden-Stich');
  console.log('OK Letzter Stich rundenübergreifend (Runde 1 -> Ansage Runde 2)');
}


// Dieb/Bannkreis/Bluttrinker ohne Trumpf (Dennis, 28.12.): Sie zählen in
// der aufgespielten Farbe, nicht als farbloser Wert unter der Anspielfarbe.
{
  function diebTrick(trump, hands, plays) {
    const t = E.createTable({ playerCount: hands.length, hostToken: 'h' });
    t.phase = 'playing'; t.round = 2; t.trump = trump;
    t.leader = plays[0][0]; t.current = plays[0][0];
    t.players.forEach((pl, i) => { pl.claimed = true; pl.bid = 0; pl.hand = [...hands[i]]; });
    for (const [seat, cardId] of plays) {
      t.current = seat; E.playCard(t, seat, cardId, null, rng(3));
      if (t.phase === 'diebChoice') {
        // Mit dem Ausspieler tauschen (hat schon gespielt, Hand ist bekannt).
        const target = plays[0][0] === seat ? (seat + 1) % hands.length : plays[0][0];
        E.diebSwap(t, seat, target, t.players[seat].hand[0], rng(3));
      }
    }
    if (t.phase === 'trickPause') E.finishTrick(t);
    return t;
  }
  // Genau Dennis' Lage: Kein Trumpf, Jochen Blau 5, Kalle Dieb, Uwe Grün 1,
  // Dennis Rot 4 -> Dieb zählt als Blau 7 und gewinnt.
  const dennis = diebTrick(null,
    [['blau-05','rot-02'], ['sonder-dieb','gelb-02'], ['gruen-01','gelb-03'], ['rot-04','gelb-04']],
    [[0,'blau-05'], [1,'sonder-dieb'], [2,'gruen-01'], [3,'rot-04']]);
  assert.strictEqual(dennis.lastTrick.winner, 1, 'Dieb gewinnt als 7 in der aufgespielten Farbe Blau');
  assert.ok(dennis.events.some(ev => /7 in der aufgespielten Farbe \(Blau\)/.test(ev.text)),
    'Ansage nennt aufgespielte Farbe: ' + dennis.events.map(ev=>ev.text).join(' | '));

  // Bannkreis ohne Trumpf: 3 in aufgespielter Farbe schlägt Blau 2 und
  // fremde hohe Karten, verliert aber gegen Blau 5.
  const bannWin = scenario([['blau-02'],['sonder-bannkreis'],['gruen-13'],['rot-04']],
    [[0,'blau-02'],[1,'sonder-bannkreis'],[2,'gruen-13'],[3,'rot-04']], null);
  assert.strictEqual(bannWin.lastTrick.winner, 1, 'Bannkreis gewinnt als Blau 3');
  assert.ok(bannWin.events.some(ev => /3 in der aufgespielten Farbe \(Blau\)/.test(ev.text)), 'Bannkreis-Ansage');
  const bannLose = scenario([['blau-02'],['sonder-bannkreis'],['blau-05'],['rot-04']],
    [[0,'blau-02'],[1,'sonder-bannkreis'],[2,'blau-05'],[3,'rot-04']], null);
  assert.strictEqual(bannLose.lastTrick.winner, 2, 'Blau 5 schlägt Bannkreis (Blau 3)');

  // Dieb als Ausspieler ohne Trumpf: 7 ohne Farbe, nächste Zahlenkarte
  // bestimmt die Farbe; Dieb gewinnt nur ohne höhere Karte dieser Farbe.
  const diebLead = diebTrick(null,
    [['sonder-dieb','gelb-02'], ['blau-05','rot-02'], ['gruen-01','gelb-03'], ['rot-04','gelb-04']],
    [[0,'sonder-dieb'], [1,'blau-05'], [2,'gruen-01'], [3,'rot-04']]);
  assert.strictEqual(diebLead.lastTrick.winner, 0, 'Dieb-Ausspieler: 7 schlägt Blau 5');
  assert.ok(diebLead.events.some(ev => /7 ohne Farbe/.test(ev.text)), 'Dieb-Ausspieler-Ansage ohne Farbe');
  const diebLeadLose = diebTrick(null,
    [['sonder-dieb','gelb-02'], ['blau-08','rot-02'], ['gruen-01','gelb-03'], ['rot-04','gelb-04']],
    [[0,'sonder-dieb'], [1,'blau-08'], [2,'gruen-01'], [3,'rot-04']]);
  assert.strictEqual(diebLeadLose.lastTrick.winner, 1, 'Blau 8 schlägt Dieb-Ausspieler (7 ohne Farbe)');
  // Farbzwang nach Dieb-Anspiel: erst die nächste Zahlenkarte setzt die Farbe.
  const follow = E.createTable({ playerCount: 3, hostToken: 'h' });
  follow.phase = 'playing'; follow.round = 2; follow.trump = null; follow.leader = 0; follow.current = 0;
  follow.players.forEach((pl, i) => { pl.claimed = true; pl.bid = 0;
    pl.hand = [['sonder-dieb','gelb-02'], ['blau-05','rot-02'], ['gruen-13','blau-03']][i]; });
  E.playCard(follow, 0, 'sonder-dieb', null, rng(3));
  E.diebSwap(follow, 0, 1, 'gelb-02', rng(3));
  assert.deepStrictEqual(E.legalCards(follow, 1).sort(), ['blau-05','rot-02','gelb-02'].filter(id => follow.players[1].hand.includes(id)).sort(),
    'nach Dieb-Anspiel ohne Trumpf noch keine Farbe gesetzt');
  E.playCard(follow, 1, 'blau-05', null, rng(3));
  assert.deepStrictEqual(E.legalCards(follow, 2), ['blau-03'], 'Blau ist jetzt die Farbe, muss bedient werden');

  // Dieb mit Trumpf wie bisher: 7 in Trumpffarbe schlägt Anspielfarbe.
  const diebTrump = diebTrick('gruen',
    [['blau-13','rot-02'], ['sonder-dieb','gelb-02'], ['gruen-02','gelb-03'], ['rot-04','gelb-04']],
    [[0,'blau-13'], [1,'sonder-dieb'], [2,'gruen-02'], [3,'rot-04']]);
  assert.strictEqual(diebTrump.lastTrick.winner, 1, 'Dieb gewinnt als Grün 7 (Trumpf)');
  assert.ok(diebTrump.events.some(ev => /7 in Grün \(Trumpf\)/.test(ev.text)), 'Dieb-Ansage mit Trumpffarbe');

  // Bluttrinker ohne Trumpf analog: 8 in aufgespielter Farbe.
  const blut = scenario([['blau-05'],['sonder-bluttrinker'],['gruen-13'],['rot-04']],
    [[0,'blau-05'],[1,'sonder-bluttrinker'],[2,'gruen-13'],[3,'rot-04']], null);
  assert.strictEqual(blut.lastTrick.winner, 1, 'Bluttrinker gewinnt als Blau 8');
  assert.ok(blut.events.some(ev => /8 in der aufgespielten Farbe \(Blau\)/.test(ev.text)), 'Bluttrinker-Ansage');
  console.log('OK Dieb/Bannkreis/Bluttrinker ohne Trumpf = aufgespielte Farbe');
}

{ // Schwierigkeitsgrade + Tutorial
  const t1 = E.createTable({ difficulty:'bannkreis' });
  assert.strictEqual(t1.difficultyLabel, 'Bannkreis-Meister');
  assert.strictEqual(E.createTable({ difficulty:'erzmagier' }).difficultyLabel, 'Erzmagier');
  assert.strictEqual(E.DIFFICULTIES.erzmagier.label, 'Erzmagier');
  assert.strictEqual(E.createTable({ difficulty:'lehrling' }).difficultyLabel, 'Lehrling');
  assert.strictEqual(E.createTable({ difficulty:'schatten' }).difficultyLabel, 'Aufsteiger');
  assert.strictEqual(E.createTable({ difficulty:'quatsch' }).difficulty, 'schatten');
  const tut = E.createTable({ tutorial:true });
  assert.strictEqual(tut.playerCount, 4); assert.strictEqual(tut.totalRounds, 3);
  assert.strictEqual(tut.difficulty, 'lehrling'); assert.strictEqual(tut.tutorial, true);
  // Tutorial komplett durchspielbar (Mensch = Bot-Logik als Ersatz)
  const rngT = rng(42);
  E.startGame(tut, rngT);
  tut.players[0].isBot = true;
  let guard = 0;
  while (tut.phase !== 'gameEnd' && guard++ < 5000) {
    if (tut.phase === 'trickPause') { E.finishTrick(tut); continue; }
    if (tut.phase === 'trickEnd') { E.collectTrick(tut, rngT); continue; }
    if (tut.phase === 'roundEnd') { E.nextRound(tut, rngT); continue; }
    assert.ok(E.botStep(tut, rngT), 'Tutorial hängt in Phase ' + tut.phase);
  }
  assert.strictEqual(tut.phase, 'gameEnd');
  assert.strictEqual(tut.history.length, 3, 'Tutorial hat 3 Runden');
  assert.strictEqual(E.viewFor(tut, 0).tutorial, true);
  console.log('OK Basis-Tutorial (4 Spieler, 3 Runden, Lehrling)');
  // Sonderkarten-Tutorial (Dennis): 4 Spieler, 3 Runden ab Runde 5
  // (5–7 Karten), Deck mit ALLEN 14 Sonderkarten (Großes Ritual +
  // Fluchweberin/Bluttrinker = 74 Karten) über die Runden verteilt
  // (max. 5 neue je Runde), Erklär-Pause (tutInfo) bei jeder
  // gespielten Sonderkarte + beim Mondbestie-Tausch.
  {
    const cfg = E.createTable({ tutorialSpecial:true, hostToken:'h' });
    assert.strictEqual(cfg.playerCount, 4, 'Sonderkarten-Tutorial: 4 Spieler');
    assert.strictEqual(cfg.totalRounds, 3, 'Sonderkarten-Tutorial: 3 Runden');
    assert.strictEqual(cfg.difficulty, 'lehrling', 'Sonderkarten-Tutorial: Lehrling-Bots');
    assert.strictEqual(cfg.tutorial, true, 'Sonderkarten-Tutorial zählt als Tutorial (keine Wertung)');
    assert.strictEqual(cfg.tutorialSpecial, true);
    assert.strictEqual(cfg.mode, 'dennis', 'Sonderkarten-Tutorial: Großes Ritual');
    assert.deepStrictEqual(cfg.specials, E.SPECIALS, 'Sonderkarten-Tutorial: alle 14 Sonderkarten (inkl. Fluchweberin/Bluttrinker)');
    assert.strictEqual(cfg.deckSize, 74, 'Sonderkarten-Tutorial: 74 Karten im Deck');
    assert.strictEqual(cfg.startRound, 5, 'Sonderkarten-Tutorial startet bei Runde 5');
    assert.deepStrictEqual(E.TUT_SPECIAL_CHUNKS, [5, 5, 4], 'Sonderkarten-Tutorial: Kontingente 5/5/4');
    assert.strictEqual(E.viewFor(cfg, 0).tutorialSpecial, true, 'Ansicht meldet tutorialSpecial');

    const playthrough = (seed) => {
      const r = rng(seed);
      const t = E.createTable({ tutorialSpecial:true, profile:{ id:'p-mensch', name:'Mensch' } });
      E.startGame(t, r);
      assert.strictEqual(t.players[0].hand.length, 5, 'Erste Runde: 5 Karten (Runde 5)');
      const presented = new Map(); // Sonderkarte -> Runde ihrer ersten Präsentation
      let pauses = 0, werwolfMoments = 0;
      const strongSuitOf = (p) => {
        const counts = {};
        for (const id of p.hand) { const cc = E.CARDS[id]; if (cc.kind === 'suit') counts[cc.suit] = (counts[cc.suit] || 0) + 1; }
        return E.SUITS.reduce((b, s) => (counts[s] || 0) > (counts[b] || 0) ? s : b, E.SUITS[0]);
      };
      const humanPlay = () => {
        const legal = E.legalCards(t, 0);
        const spec = legal.find(id => E.CARDS[id].kind === 'special');
        if (spec) { // Mensch spielt seine Sonderkarten wie die Bots bevorzugt aus
          const sp = E.CARDS[spec].special, strong = strongSuitOf(t.players[0]);
          let choice = null;
          if (sp === 'jongleur' || sp === 'wolke' || sp === 'bannkreis') choice = strong;
          else if (sp === 'farbwechsel') choice = strong !== t.trump ? strong : E.SUITS.find(s => s !== t.trump);
          else if (sp === 'gestaltenwandler') choice = 'zauberer';
          E.playCard(t, 0, spec, choice, r);
          return;
        }
        const m = E.botPlay(t, 0, r, 'lehrling');
        E.playCard(t, 0, m.cardId, m.choice, r);
      };
      let guard = 0;
      while (t.phase !== 'gameEnd' && guard++ < 30000) {
        if (t.phase === 'tutInfo') {
          pauses++;
          const sp = t.pending.special;
          assert.ok(E.TUT_SPECIAL_PLAN.includes(sp), 'Pause zeigt eine Lehrplan-Karte: ' + sp);
          if (!presented.has(sp)) presented.set(sp, t.round);
          if (sp === 'werwolf') werwolfMoments++;
          // Das Spiel steht wirklich still, bis der Mensch bestätigt:
          assert.strictEqual(E.botStep(t, r), false, 'Bot läuft während der Erklär-Pause weiter');
          assert.throws(() => E.tutAck(t, 1), /Nur der Spieler/, 'Bot darf die Erklärung nicht bestätigen');
          assert.throws(() => E.playCard(t, 0, t.players[0].hand[0]), /Du bist nicht dran|Keine Erklärung/, 'Spielen während der Pause unmöglich');
          const v = E.viewFor(t, 0);
          assert.strictEqual(v.pending.type, 'tutInfo', 'Ansicht zeigt die Erklär-Pause');
          assert.strictEqual(v.pending.special, sp, 'Ansicht nennt die Sonderkarte');
          assert.strictEqual(v.pending.infoCard, 'sonder-' + sp, 'Ansicht nennt die Karten-ID');
          E.tutAck(t, 0);
          continue;
        }
        if (t.phase === 'trickPause') { E.finishTrick(t); continue; }
        if (t.phase === 'trickEnd') { E.collectTrick(t, r); continue; }
        if (t.phase === 'roundEnd') {
          E.nextRound(t, r);
          assert.strictEqual(t.players[0].hand.length, 4 + t.round, 'Runde ' + t.round + ': ' + (4 + t.round) + ' Karten');
          continue;
        }
        if (t.phase === 'trumpChoice' && t.pending.seat === 0) {
          E.chooseTrump(t, 0, t.pending.reason === 'werwolf' && r() < 0.3 ? 'none' : strongSuitOf(t.players[0]), r); continue;
        }
        if (t.phase === 'bidding' && t.current === 0) { E.bid(t, 0, E.botBid(t, 0, r, 'lehrling')); continue; }
        if (t.phase === 'playing' && t.current === 0) { humanPlay(); continue; }
        if (t.phase === 'diebChoice' && t.pending.seat === 0) {
          const target = t.players.find(p => p.seat !== 0 && p.hand.length);
          E.diebSwap(t, 0, target.seat, t.players[0].hand[0], r); continue;
        }
        if (t.phase === 'wolkeChoice' && t.pending.seat === 0) {
          const me = t.players[0];
          E.wolkeAdjust(t, 0, me.bid < E.cardsThisRound(t) ? 1 : -1, r); continue;
        }
        if (t.phase === 'jongleurPass' && !(0 in t.pending.choices)) { E.jongleurPass(t, 0, t.players[0].hand[0]); continue; }
        assert.ok(E.botStep(t, r), 'Sonderkarten-Tutorial hängt in Phase ' + t.phase);
      }
      assert.strictEqual(t.phase, 'gameEnd', 'Sonderkarten-Tutorial endet (Seed ' + seed + ')');
      assert.strictEqual(t.history.length, 3, 'Sonderkarten-Tutorial hat 3 Runden');
      // Alle 14 Sonderkarten wurden präsentiert (Overlay gesehen) –
      // Fluchweberin und Bluttrinker ausdrücklich mit dabei:
      assert.strictEqual(presented.size, 14, 'Alle 14 Sonderkarten kamen dran, gesehen: ' + [...presented.keys()].join(','));
      for (const sp of E.TUT_SPECIAL_PLAN) assert.ok(presented.has(sp), 'Sonderkarte fehlt: ' + sp);
      assert.ok(presented.has('fluchweberin'), 'Fluchweberin kam im Tutorial dran');
      assert.ok(presented.has('bluttrinker'), 'Bluttrinker kam im Tutorial dran');
      // Verteilung: pro Runde höchstens 5 NEUE Sonderkarten:
      const perRound = {};
      for (const round of presented.values()) perRound[round] = (perRound[round] || 0) + 1;
      for (const [round, n] of Object.entries(perRound))
        assert.ok(n <= 5, 'Runde ' + round + ' bringt ' + n + ' neue Sonderkarten (max. 5 erlaubt)');
      // Genau eine Pause je Präsentation: gespielte Sonderkarten (aus
      // der Stich-Historie) + Mondbestie-Momente (sie wird nie gelegt):
      let specialPlays = 0;
      for (const h of t.trickHistory) for (const play of h.plays)
        if (E.CARDS[play.cardId].kind === 'special') specialPlays++;
      assert.strictEqual(pauses, specialPlays + werwolfMoments,
        'Pausen (' + pauses + ') = gespielte Sonderkarten (' + specialPlays + ') + Mondbestie-Momente (' + werwolfMoments + ')');
      assert.ok(werwolfMoments >= 1, 'Mondbestie-Tausch kam mindestens einmal vor');
      assert.deepStrictEqual([...t.tutSpecPlayed].sort(), [...E.TUT_SPECIAL_PLAN].sort(),
        'Lehrplan am Ende vollständig vermerkt');
    };
    playthrough(42);
    playthrough(7);
    playthrough(2026);
    console.log('OK Sonderkarten-Tutorial (3 Runden ab 5 Karten, 14 Sonderkarten verteilt, Erklär-Pausen)');
  }
  // Simulation: Bannkreis-Meister > Aufsteiger > Lehrling (gemischt, Sitzrotation)
  const mulberry = seed => () => { seed|=0; seed=seed+0x6D2B79F5|0; let x=Math.imul(seed^seed>>>15,1|seed); x=x+Math.imul(x^x>>>7,61|x)^x; return ((x^x>>>14)>>>0)/4294967296; };
  const playSim = (levels, seed) => {
    const r = mulberry(seed);
    const t = E.createTable({ playerCount:4, rounds:8, mode:'dennis' });
    E.startGame(t, r);
    t.players.forEach((pl,i)=>{ pl.isBot=true; pl.botDifficulty=levels[i%levels.length]; });
    let g = 0;
    while (t.phase !== 'gameEnd' && g++ < 20000) {
      if (t.phase==='trickPause') { E.finishTrick(t); continue; }
      if (t.phase==='trickEnd') { E.collectTrick(t,r); continue; }
      if (t.phase==='roundEnd') { E.nextRound(t,r); continue; }
      assert.ok(E.botStep(t,r), 'Sim hängt ' + t.phase);
    }
    return t.players.map(pl=>({ level:pl.botDifficulty, score:pl.score }));
  };
  const compare = (a,b,games) => {
    const agg={}, n={};
    for (let g=0; g<games; g++) {
      // Sitzrotation: Jede Stufe sitzt gleich oft auf jedem Platz – ohne
      // Rotation korreliert die feste Sitzfolge mit dem Seed-Strom und
      // verzerrt den Vergleich (gemessen bis zu ±10 Punkte Schein-Differenz).
      const base = [a,b,a,b];
      const levels = base.map((_,i) => base[(i+g)%4]);
      for (const res of playSim(levels, 1000+g*17)) { agg[res.level]=(agg[res.level]||0)+res.score; n[res.level]=(n[res.level]||0)+1; }
    }
    return [agg[a]/n[a], agg[b]/n[b]];
  };
  const [profi, schatten] = compare('bannkreis','schatten',80);
  const [schatten2, lehrling] = compare('schatten','lehrling',80);
  console.log(`OK Schwierigkeit: Bannkreis-Meister Ø ${profi.toFixed(1)} vs Aufsteiger Ø ${schatten.toFixed(1)}; Aufsteiger Ø ${schatten2.toFixed(1)} vs Lehrling Ø ${lehrling.toFixed(1)} (je 80 Spiele)`);
  // Staffel seit der Neukalibrierung (Dennis: Aufsteiger muss SEHR
  // leicht sein, damit komplette Anfänger nicht frustriert werden):
  // Aufsteiger spielt 22 % Zufallszüge, sagt deutlich ungenauer an und
  // zittert stärker – dadurch wächst der Meister-Abstand und der
  // Lehrling-Abstand schrumpft bewusst. Auf den Test-Seeds (je 80
  // Spiele): Meister +55 vor Aufsteiger, Aufsteiger +24 vor Lehrling.
  // Test-Margen bewusst deutlich darunter.
  assert.ok(profi > schatten + 8, 'Bannkreis-Meister muss deutlich stärker sein');
  assert.ok(schatten2 > lehrling + 8, 'Lehrling muss messbar schwächer sein');
  // Erzmagier > Bannkreis-Meister: durchgehende Monte-Carlo-Bewertung
  // (jeder Zug, Ansagen und Trumpfwahl aus Rollouts, praktisch ohne
  // Zufalls-Zittern). Der Stärkenachweis kommt aus den großen
  // Offline-Läufen (Sitzrotation, 4 Spieler, Großes Ritual, 8 Runden):
  // finaler Code 800 Spiele: +6,7 ± 2,1 Punkte/Spiel (zwei Läufe à
  // 400: +3,9 ± 3,1 und +9,1 ± 2,9), Exakt-Quote 60 % vs. 57–59 %.
  // Hier im Test laufen nur 40 Spiele (jeder Erzmagier-Zug kostet
  // Simulation) – die Streuung auf 40 Spielen ist ±9, deshalb ist die
  // Test-Marge bewusst nur eine Plausibilitäts-Schranke (Erzmagier
  // darf nicht kaputt/deutlich hinten sein), kein Stärkenachweis.
  // Auf den festen Test-Seeds (1000+g*17) misst dieser Lauf je nach
  // Maschinenlast +1 bis +7 (die Erzmagier-Budgets sind Zeitbudgets –
  // schnellere Maschine = mehr Welten = stärker). Der Erzmagier ist in
  // diesem Bau unverändert auf dem v85-Stand; sein weiterer
  // Stärke-Push kommt als eigener Bau.
  const [erz, bann2] = compare('erzmagier','bannkreis',40);
  console.log(`OK Schwierigkeit: Erzmagier Ø ${erz.toFixed(1)} vs Bannkreis-Meister Ø ${bann2.toFixed(1)} (40 Spiele)`);
  assert.ok(erz > bann2 - 6, 'Erzmagier darf nicht deutlich hinter dem Bannkreis-Meister liegen (Streuung auf 40 Spielen ±9)');
  console.log('OK Tutorial + Schwierigkeitsgrade');
}

{ // Optionen: Tempo + Ansagen-Dauer
  const t = E.createTable({ tempo:'gemuetlich', announce:'lang' });
  assert.strictEqual(t.tempoFactor, 1.5); assert.strictEqual(t.announceFactor, 1.5);
  const v = E.viewFor(t, 0);
  assert.strictEqual(v.tempo, 'gemuetlich'); assert.strictEqual(v.announce, 'lang');
  const bad = E.createTable({ tempo:'quatsch', announce:'quatsch' });
  assert.strictEqual(bad.tempo, 'normal'); assert.strictEqual(bad.announceFactor, 1);
  console.log('OK Optionen: Tempo/Ansagen-Dauer normalisiert');
}

{ // Bot-Namen-Pool (Dennis): groß, wechselt je Spiel, keine Dopplung
  // am Tisch, Name bleibt innerhalb eines Spiels stabil.
  assert.ok(E.BOT_PROFILES.length >= 25, `Pool zu klein: ${E.BOT_PROFILES.length}`);
  assert.strictEqual(new Set(E.BOT_NAMES).size, E.BOT_NAMES.length, 'Pool enthält doppelte Namen');
  for (const bp of E.BOT_PROFILES) {
    assert.ok(bp.name && bp.avatar && bp.color, 'Bot-Profil unvollständig: ' + JSON.stringify(bp));
    // Keine Bot-Titel mehr (Dennis): Bots zeigen überall nur ihren
    // reinen Namen – Titel gibt es nur für echte Spieler-Profile.
    assert.ok(!bp.title, 'Bot-Profil hat noch einen Titel: ' + bp.name);
  }
  const seenSets = new Set();
  for (let g = 0; g < 12; g++) {
    const t = E.createTable({ playerCount: 6, hostToken: 'h' });
    E.startGame(t, rng(7000 + g));
    const names = t.players.filter(p => p.isBot).map(p => p.name);
    assert.ok(t.players.filter(p => p.isBot).every(p => !p.title), 'Bot am Tisch trägt einen Titel');
    assert.strictEqual(names.length, 5, '5 Bots an einem 6er-Tisch');
    assert.strictEqual(new Set(names).size, 5, 'doppelte Bot-Namen am Tisch: ' + names.join(','));
    assert.ok(names.every(n => E.BOT_NAMES.includes(n)), 'Bot-Name nicht im Pool');
    seenSets.add(names.join('|'));
    // Name bleibt im Spiel stabil (nächste Runde ändert nichts)
    const before = t.players.map(p => p.name).join('|');
    t.phase = 'roundEnd'; E.nextRound(t, rng(7100 + g));
    assert.strictEqual(t.players.map(p => p.name).join('|'), before, 'Bot-Namen wechseln mitten im Spiel');
  }
  assert.ok(seenSets.size > 1, 'Bot-Besetzung wechselt zwischen Spielen nie');
  console.log(`OK Bot-Namen-Pool: ${E.BOT_PROFILES.length} Profile, Rotation je Spiel, keine Dopplung`);
}

{ // Profil, Fantasy-Bots mit Avataren, Rangliste
  const R = require('../ranking');
  const t = E.createTable({ hostName:'Dennis', difficulty:'bannkreis', rounds:8,
    profile:{ id:'p-dennis', name:'Dennis', avatar:'sonder-drache', title:'Stichjäger', color:'#e0664f' } });
  E.startGame(t, () => 0.5);
  const botNames = t.players.slice(1).map(p=>p.name);
  assert.ok(botNames.every(n => E.BOT_NAMES.includes(n)), 'Bot-Namen kommen aus dem Pool');
  assert.strictEqual(new Set(botNames).size, botNames.length, 'keine doppelten Bot-Namen am Tisch');
  assert.ok(t.players.every(p=>p.avatar), 'alle Spieler mit Avatar');
  assert.strictEqual(t.players[0].title, 'Stichjäger', 'Profil-Titel des Gastgebers fehlt');
  assert.ok(t.players.slice(1).every(p=>!p.title), 'Bots tragen noch Titel (nur reine Namen erlaubt)');
  assert.strictEqual(t.players[0].profileId, 'p-dennis');
  const v = E.viewFor(t, 0);
  assert.strictEqual(v.players[0].avatar, 'sonder-drache');
  assert.strictEqual(v.players[1].profileId, null, 'fremde Profil-ID nicht sichtbar');
  // Bot-Spiel werten: Sieg für Dennis, Bots nicht in Liste, keine Doppelwertung
  t.phase = 'gameEnd';
  t.players[0].score = 200; t.players[1].score = 150; t.players[2].score = 100; t.players[3].score = 50;
  const store = R.emptyStore();
  // Profile entstehen im Erstellen-Ablauf – die Wertung legt keine an.
  R.upsertProfile(store, { id:'p-dennis', name:'Dennis' });
  R.upsertProfile(store, { id:'p-sophia', name:'Sophia' });
  const award = R.recordGame(store, t);
  assert.strictEqual(award.category, 'bots-bannkreis', 'Bot-Spiel in Schwierigkeits-Liste');
  // 100 + 20 (4 Spieler) + 40 (8 Runden) + 100 (Bannkreis) + 50 (Vorsprung gedeckelt)
  assert.strictEqual(award.points, 310, 'Punkteformel');
  assert.strictEqual(R.recordGame(store, t), null, 'keine Doppelwertung');
  let board = R.leaderboard(store);
  assert.strictEqual(board.lists['bots-bannkreis'].length, 1, 'nur Mensch gelistet, keine Bots');
  assert.strictEqual(board.lists['bots-bannkreis'][0].name, 'Dennis');
  assert.strictEqual(board.lists['bots-bannkreis'][0].wins, 1);
  assert.strictEqual(board.lists.online.length, 0);
  // Online-Spiel: 2 Menschen -> Online-Liste, beide zählen Spiele, Sieger Punkte
  const t2 = E.createTable({ hostName:'Dennis', rounds:5,
    profile:{ id:'p-dennis', name:'Dennis', avatar:'sonder-drache', title:'Stichjäger', color:'#e0664f' } });
  E.joinTable(t2, 'Sophia', 'tok2', { id:'p-sophia', name:'Sophia', avatar:'sonder-fee', title:'Nebelkind', color:'#b48ce0' });
  E.startGame(t2, () => 0.5);
  t2.phase = 'gameEnd';
  t2.players[0].score = 80; t2.players[1].score = 120; t2.players[2].score = 0; t2.players[3].score = 0;
  const award2 = R.recordGame(store, t2);
  assert.strictEqual(award2.category, 'online', '2 Menschen = Online-Wertung');
  board = R.leaderboard(store);
  assert.strictEqual(board.lists.online.length, 2);
  assert.strictEqual(board.lists.online[0].name, 'Sophia', 'Siegerin oben');
  assert.ok(board.lists.online[0].points > 0 && board.lists.online[1].points === 0);
  assert.strictEqual(board.lists.online[1].games, 1, 'Verlierer zählt gespieltes Spiel');
  // Tutorial zählt nie
  const t3 = E.createTable({ tutorial:true, profile:{ id:'p-dennis', name:'Dennis' } });
  E.startGame(t3, () => 0.5); t3.phase = 'gameEnd'; t3.players[0].score = 999;
  assert.strictEqual(R.recordGame(store, t3), null, 'Tutorial ohne Wertung');
  console.log('OK Profil/Avatare/Fantasy-Bots/Rangliste (Trennung, Formel, keine Bots, keine Doppelwertung)');
}

// Bannkreis-Farbwahl ohne Trumpf + Farbwechsel-Sperre (Dennis-Regeln)
{
  const setup = (hands, trump = null) => {
    const t = E.createTable({ playerCount:3, mode:'dennis', profile:{id:'pb',name:'Dennis'} });
    E.startGame(t);
    t.phase='playing'; t.round=2; t.trump=trump; t.trick=[]; t.current=0; t.leader=0;
    hands.forEach((h,i)=>{ t.players[i].hand=h; t.players[i].bid=1; t.players[i].tricks=0; });
    return t;
  };
  // 1) Bannkreis zuerst, kein Trumpf: ohne Farbauswahl verboten,
  //    mit Wahl zählt er als 3 in der gewählten Farbe und setzt sie fest.
  let t = setup([['sonder-bannkreis'],['blau-02'],['rot-13']]);
  assert.throws(() => E.playCard(t,0,'sonder-bannkreis'), /Farbe für den Bannkreis wählen/);
  E.playCard(t,0,'sonder-bannkreis','blau');
  assert.strictEqual(t.trick[0].choice, 'blau', 'Gewählte Bannkreis-Farbe wird mitgeführt');
  E.playCard(t,1,'blau-02'); // muss Blau bedienen / spielt Blau
  E.playCard(t,2,'rot-13'); // hat kein Blau -> darf Rot abwerfen
  E.finishTrick(t);
  assert.strictEqual(t.lastTrick.winner, 0, 'Bannkreis als Blau-3 muss Blau-2 schlagen');
  // 2) Farbe schon angespielt: Bannkreis zählt automatisch dort, keine Wahl.
  t = setup([['rot-05'],['sonder-bannkreis'],['blau-02']]);
  E.playCard(t,0,'rot-05');
  E.playCard(t,1,'sonder-bannkreis'); // keine choice nötig/erlaubt
  assert.strictEqual(t.trick[1].choice, null, 'Bannkreis nach angespielter Farbe ohne Wahl');
  E.playCard(t,2,'blau-02');
  E.finishTrick(t);
  assert.strictEqual(t.lastTrick.winner, 0, 'Rot-5 schlägt Bannkreis als Rot-3');
  // 3) Mit Trumpf unverändert: Bannkreis zählt in Trumpf, keine Wahl.
  t = setup([['sonder-bannkreis'],['rot-02'],['blau-13']], 'rot');
  E.playCard(t,0,'sonder-bannkreis');
  E.playCard(t,1,'rot-02'); E.playCard(t,2,'blau-13');
  E.finishTrick(t);
  assert.strictEqual(t.lastTrick.winner, 0, 'Bannkreis als Trumpf-3 schlägt Trumpf-2');
  // 4) Farbwechsel darf die aktuelle Trumpffarbe nicht wählen.
  t = setup([['sonder-farbwechsel'],['rot-02'],['blau-13']], 'rot');
  assert.throws(() => E.playCard(t,0,'sonder-farbwechsel','rot'), /andere Farbe als der aktuelle Trumpf/);
  E.playCard(t,0,'sonder-farbwechsel','blau');
  assert.strictEqual(t.trump, 'blau', 'Farbwechsel setzt andere Farbe als Trumpf');
  // 5) Ohne Trumpf sind alle vier Farben erlaubt.
  t = setup([['sonder-farbwechsel'],['rot-02'],['blau-13']]);
  E.playCard(t,0,'sonder-farbwechsel','rot');
  assert.strictEqual(t.trump, 'rot');
  // 6) Bot wählt beim Farbwechsel nie die aktuelle Trumpffarbe und beim
  //    Bannkreis (zuerst, ohne Trumpf) immer eine gültige Farbe.
  for (let i = 0; i < 40; i++) {
    const bt = setup([['sonder-farbwechsel'],['rot-02'],['blau-13']], 'gruen');
    bt.players[0].isBot = true; bt.current = 0;
    assert.ok(E.botStep(bt), 'Bot spielt Farbwechsel');
    assert.ok(bt.trump && bt.trump !== 'gruen', 'Bot wählt aktuelle Trumpffarbe: ' + bt.trump);
    const bb = setup([['sonder-bannkreis'],['rot-02'],['blau-13']]);
    bb.players[0].isBot = true; bb.current = 0;
    assert.ok(E.botStep(bb), 'Bot spielt Bannkreis');
    assert.ok(['rot','blau','gruen','gelb'].includes(bb.trick[0].choice), 'Bot-Bannkreis ohne gültige Farbwahl');
  }
  console.log('OK Bannkreis-Farbwahl ohne Trumpf + Farbwechsel-Sperre (aktuelle Trumpffarbe)');
}

{ // Verlassen + Lobby-Führung nach Beitrittsreihenfolge (Dennis):
  // Ersteller geht -> Nr. 2 führt, geht der auch -> Nr. 3 führt.
  // In der Lobby wird der Platz komplett frei; im laufenden Spiel
  // übernimmt ein Bot den Platz des Aussteigers.
  const t = E.createTable({ playerCount: 4, hostName: 'Morrigan', hostToken: 'h1',
    profile: { id: 'p-m', name: 'Morrigan' } });
  E.joinTable(t, 'Vargrim', 't2', { id: 'p-v', name: 'Vargrim' });
  E.joinTable(t, 'Thessa', 't3', { id: 'p-t', name: 'Thessa' });
  E.joinTable(t, 'Kael', 't4', { id: 'p-k', name: 'Kael' });
  assert.strictEqual(t.hostSeat, 0, 'Ersteller ist anfangs Gastgeber');
  assert.strictEqual(E.viewFor(t, 0).hostSeat, 0, 'View zeigt den Gastgeber nicht');
  assert.strictEqual(E.leaveTable(t, 0), true, 'Ersteller kann nicht verlassen');
  assert.strictEqual(t.players[0].claimed, false, 'Lobby-Platz wird nicht frei');
  assert.strictEqual(t.players[0].profileId, null, 'Profil hängt noch am freien Platz');
  assert.strictEqual(t.hostSeat, 1, 'Führung geht nicht an Nr. 2');
  assert.strictEqual(E.leaveTable(t, 1), true);
  assert.strictEqual(t.hostSeat, 2, 'Führung geht nicht an Nr. 3');
  // Neuer Spieler am freien Platz bekommt eine spätere Beitrittsnummer
  // und übernimmt NICHT die Führung.
  E.joinTable(t, 'Neu', 't5', { id: 'p-n', name: 'Neu' });
  assert.strictEqual(t.hostSeat, 2, 'Nachrücker klaut die Führung');
  // Laufendes Spiel: Verlassen -> Bot übernimmt, Führung wandert weiter.
  E.startGame(t);
  const hostBefore = t.hostSeat;
  const leaver = t.players[hostBefore];
  assert.strictEqual(E.leaveTable(t, hostBefore), true);
  assert.strictEqual(leaver.isBot, true, 'Im Spiel übernimmt kein Bot');
  assert.strictEqual(leaver.profileId, null, 'Aussteiger behält seine Profil-ID am Bot-Platz');
  assert.notStrictEqual(t.hostSeat, hostBefore, 'Führung bleibt beim Aussteiger');
  assert.strictEqual(E.leaveTable(t, hostBefore), false, 'Bot-Platz kann nicht „verlassen“ werden');
  console.log('OK Verlassen + Host-Nachfolge nach Beitrittsreihenfolge (Lobby frei, Spiel: Bot)');
}

{ // Verlassen OHNE Wiedereinstieg (Dennis-Korrektur zu v129):
  // Wer eine laufende Partie freiwillig verlässt, ist endgültig
  // raus – der Bot übernimmt den Platz, es gibt KEINEN Away-Vermerk
  // und der Zugang ist tot (auch wenn ein Aufrufer noch
  // { away: true } übergibt – die Option existiert nicht mehr).
  const t = E.createTable({ playerCount: 3, hostName: 'Morrigan', hostToken: 'h1',
    profile: { id: 'p-m', name: 'Morrigan' } });
  E.startGame(t);
  const p0 = t.players[0];
  assert.strictEqual(E.leaveTable(t, 0, { away: true }), true);
  assert.strictEqual(p0.isBot, true, 'Bot übernimmt den Platz des Aussteigers');
  assert.strictEqual(p0.away, false, 'Kein Away-Vermerk mehr (kein Wiedereinstieg)');
  assert.strictEqual(p0.awayProfileId, null, 'Keine Away-Profil-ID mehr');
  assert.strictEqual(p0.profileId, null, 'Platz trägt keine aktive Profil-ID (keine Wertung)');
  assert.strictEqual(p0.token, null, 'Zugang des Aussteigers muss tot sein');
  assert.deepStrictEqual(p0.tokens, [], 'Keine gültigen Zugänge mehr am Platz');
  const t2 = E.createTable({ playerCount: 3, hostName: 'Vargrim', hostToken: 'h2',
    profile: { id: 'p-v', name: 'Vargrim' } });
  E.startGame(t2);
  E.leaveTable(t2, 0);
  assert.strictEqual(t2.players[0].away, false, 'Standard-Verlassen setzt keinen Away-Vermerk');
  assert.strictEqual(t2.players[0].token, null, 'Standard-Verlassen legt den Zugang tot');
  console.log('OK Verlassen ohne Wiedereinstieg: Bot übernimmt, kein Away-Vermerk, Zugang tot');
}

// Lobby-Einstellungen nachträglich ändern (Dennis): Der Gastgeber geht
// aus der Lobby ins Erstellen-Menü zurück und passt dort Kartenset,
// Runden, Ansage-Modus und Optionen an – beigetretene Spieler bleiben
// am Tisch, niemand fliegt raus.
{
  const t = E.createTable({ playerCount: 4, rounds: 5, mode: 'basis', hostToken: 'h', hostName: 'Host' });
  const gast = E.joinTable(t, 'Gast', 'gtok', { id: 'p-gast', name: 'Gast' });
  const v0 = t.version;
  E.updateLobbySettings(t, { playerCount: 4, rounds: 8, mode: 'dennis', bidMode: 'geheim', difficulty: 'bannkreis', einfarbig: true });
  assert.strictEqual(t.mode, 'dennis', 'Kartenset wird nicht übernommen');
  assert.strictEqual(t.deckSize, 72, 'Deckgröße folgt dem neuen Kartenset nicht');
  assert.strictEqual(t.totalRounds, 8, 'Rundenzahl wird nicht übernommen');
  assert.strictEqual(t.bidMode, 'geheim', 'Ansage-Modus wird nicht übernommen');
  assert.strictEqual(t.plusMinus, false, 'geheim: +1/-1 muss aus sein');
  assert.strictEqual(t.difficulty, 'bannkreis', 'Schwierigkeit wird nicht übernommen');
  assert.strictEqual(t.einfarbig, true, 'Option wird nicht übernommen');
  assert.ok(t.version > v0, 'Version steigt nicht (Mitspieler sehen nichts)');
  // Gast bleibt mit Token und Platz am Tisch:
  assert.strictEqual(t.players[gast.seat].claimed, true, 'Gast fliegt durch die Änderung raus');
  assert.strictEqual(t.players[gast.seat].token, 'gtok', 'Gast-Token geht verloren');
  assert.strictEqual(t.players[gast.seat].profileId, 'p-gast', 'Gast-Profil geht verloren');
  const gv = E.viewFor(t, gast.seat);
  assert.strictEqual(gv.modeLabel, 'Das Große Ritual', 'Gast sieht das neue Kartenset nicht');
  assert.strictEqual(gv.totalRounds, 8, 'Gast sieht die neue Rundenzahl nicht');
  // Spielerzahl wachsen: neue leere Plätze, Gast behält seinen Platz.
  E.updateLobbySettings(t, { playerCount: 5, rounds: 8, mode: 'dennis' });
  assert.strictEqual(t.players.length, 5, 'Wachsen hängt keine Plätze an');
  assert.strictEqual(t.players[gast.seat].token, 'gtok', 'Gast verliert beim Wachsen seinen Platz');
  // Spielerzahl schrumpfen: Leere Plätze am Ende fallen weg, belegte
  // Plätze (Nummer, Token, Profil) bleiben unangetastet.
  const t2 = E.createTable({ playerCount: 4, rounds: 5, mode: 'basis', hostToken: 'h2', hostName: 'Host' });
  E.joinTable(t2, 'Anna', 'atok', { id: 'p-anna', name: 'Anna' });
  const b = E.joinTable(t2, 'Ben', 'btok', { id: 'p-ben', name: 'Ben' });
  assert.strictEqual(b.seat, 2);
  E.leaveTable(t2, 1); // Anna geht -> Platz 1 frei, Ben sitzt auf 2
  E.updateLobbySettings(t2, { playerCount: 3, rounds: 5, mode: 'basis' });
  assert.strictEqual(t2.players.length, 3, 'Schrumpfen entfernt keine Plätze');
  const benNeu = t2.players.find(p => p.profileId === 'p-ben');
  assert.ok(benNeu, 'Beigetretener Spieler geht beim Schrumpfen verloren');
  assert.strictEqual(benNeu.seat, 2, 'Belegter Platz wird unnötig verschoben');
  assert.strictEqual(benNeu.token, 'btok', 'Token geht beim Schrumpfen verloren');
  assert.strictEqual(t2.hostSeat, 0, 'Gastgeber wechselt durch die Änderung');
  // Sitzt ein Beigetretener jenseits der neuen Spielerzahl, rücken die
  // belegten Plätze in Beitrittsreihenfolge zusammen – Token und
  // Profil bleiben, nur die Sitznummer ändert sich.
  const t2b = E.createTable({ playerCount: 5, rounds: 5, mode: 'basis', hostToken: 'h2b', hostName: 'Host' });
  E.joinTable(t2b, 'A', 'a2b', { id: 'p-a2b', name: 'A' });
  E.joinTable(t2b, 'B', 'b2b', { id: 'p-b2b', name: 'B' });
  E.joinTable(t2b, 'C', 'c2b', { id: 'p-c2b', name: 'C' });
  const d = E.joinTable(t2b, 'Dora', 'dtok', { id: 'p-dora', name: 'Dora' });
  assert.strictEqual(d.seat, 4);
  E.leaveTable(t2b, 1); E.leaveTable(t2b, 2); E.leaveTable(t2b, 3); // nur Host + Dora (Platz 4) bleiben
  E.updateLobbySettings(t2b, { playerCount: 3, rounds: 5, mode: 'basis' });
  assert.strictEqual(t2b.players.length, 3, 'Zusammenrücken baut die Platzliste nicht neu');
  const doraNeu = t2b.players.find(p => p.profileId === 'p-dora');
  assert.ok(doraNeu, 'Spielerin geht beim Zusammenrücken verloren');
  assert.strictEqual(doraNeu.seat, 1, 'Spielerin rückt nicht auf den nächsten freien Platz');
  assert.strictEqual(doraNeu.token, 'dtok', 'Token geht beim Zusammenrücken verloren');
  assert.strictEqual(t2b.hostSeat, 0, 'Gastgeber wechselt durch das Zusammenrücken');
  // Weniger Plätze als beigetretene Spieler: klare Absage.
  const t3 = E.createTable({ playerCount: 4, rounds: 5, mode: 'basis', hostToken: 'h3', hostName: 'Host' });
  E.joinTable(t3, 'A', 'a3', { id: 'p-a3', name: 'A' });
  E.joinTable(t3, 'B', 'b3', { id: 'p-b3', name: 'B' });
  E.joinTable(t3, 'C', 'c3', { id: 'p-c3', name: 'C' });
  assert.throws(() => E.updateLobbySettings(t3, { playerCount: 3, rounds: 5, mode: 'basis' }), /schon 4 Spieler/,
    'Schrumpfen unter die beigetretene Spielerzahl wird nicht abgelehnt');
  assert.strictEqual(t3.players.length, 4, 'Abgelehnte Änderung verändert den Tisch');
  // Laufendes Spiel: nichts mehr ändern.
  E.startGame(t3, rng(5));
  assert.throws(() => E.updateLobbySettings(t3, { playerCount: 4, rounds: 8, mode: 'dennis' }), /nur in der Lobby/,
    'Änderung am laufenden Spiel wird nicht abgelehnt');
  console.log('OK Lobby-Einstellungen nachträglich ändern: Werte übernommen, Mitspieler bleiben, Schrumpfen/Laufzeit abgesichert');
}

console.log('Alle Engine-Tests bestanden.');

{ // Riss ändert die Bedienpflicht NICHT (Dennis): Gelb angespielt,
  // dann Riss → wer Gelb auf der Hand hat, MUSS Gelb legen. Abwurf
  // einer anderen Farbe ist verboten; Sonderkarten/Magier/Gaukler
  // bleiben wie immer spielbar. Der Riss selbst ist farblos und
  // löscht die angespielte Farbe nicht.
  const t = E.createTable({ playerCount: 4, hostToken: 'h' });
  t.phase = 'playing'; t.round = 3; t.trump = 'blau'; t.leader = 0; t.current = 0;
  const hands = [['gelb-05','rot-02','blau-03'], ['sonder-bombe','rot-03','blau-04'],
    ['gelb-09','rot-13','gruen-07'], ['gelb-02','rot-12','sonder-drache']];
  t.players.forEach((p,i)=>{ p.claimed=true; p.hand=[...hands[i]]; p.bid=0; });
  E.playCard(t, 0, 'gelb-05');
  E.playCard(t, 1, 'sonder-bombe');
  const legal2 = E.legalCards(t, 2);
  assert.ok(legal2.includes('gelb-09'), 'Nach Riss: Gelb muss spielbar sein');
  assert.ok(!legal2.includes('rot-13') && !legal2.includes('gruen-07'),
    'Nach Riss: andere Farben sind trotz Riss verboten');
  assert.throws(() => E.playCard(t, 2, 'rot-13'), /Farbe bekennen/,
    'Nach Riss: Rot-Abwurf mit Gelb auf der Hand muss abgelehnt werden');
  E.playCard(t, 2, 'gelb-09');
  const legal3 = E.legalCards(t, 3);
  assert.ok(legal3.includes('gelb-02') && legal3.includes('sonder-drache') && !legal3.includes('rot-12'),
    'Nach Riss: auch der letzte Spieler muss Gelb bedienen, Sonderkarte bleibt erlaubt');
  console.log('OK Riss: angespielte Farbe muss auch nach dem Riss bedient werden');
}
{ // Riss als erste Karte (Dennis): keine Farbe angespielt → freie
  // Wahl bleibt wie bisher. Kommt danach die erste Zahlenkarte, gilt
  // sie als angespielte Farbe und muss von den Folgenden bedient werden.
  const t = E.createTable({ playerCount: 3, hostToken: 'h' });
  t.phase = 'playing'; t.round = 3; t.trump = 'blau'; t.leader = 0; t.current = 0;
  const hands = [['sonder-bombe','rot-02'], ['gelb-05','rot-03'], ['gelb-09','rot-13']];
  t.players.forEach((p,i)=>{ p.claimed=true; p.hand=[...hands[i]]; p.bid=0; });
  E.playCard(t, 0, 'sonder-bombe');
  const legal1 = E.legalCards(t, 1);
  assert.ok(legal1.includes('gelb-05') && legal1.includes('rot-03'),
    'Riss zuerst: noch keine Farbe angespielt, freie Wahl');
  E.playCard(t, 1, 'gelb-05');
  const legal2 = E.legalCards(t, 2);
  assert.ok(legal2.includes('gelb-09') && !legal2.includes('rot-13'),
    'Riss, dann Gelb: Gelb ist jetzt angespielt und muss bedient werden');
  assert.throws(() => E.playCard(t, 2, 'rot-13'), /Farbe bekennen/,
    'Riss, dann Gelb: Rot-Abwurf mit Gelb auf der Hand muss abgelehnt werden');
  console.log('OK Riss zuerst: freie Wahl, erste Zahlenkarte danach legt die Farbe fest');
}
{ // Bots halten die Riss-Bedienpflicht in allen Stilen ein: Nach
  // Gelb + Riss darf kein Bot eine fremde Farbe abwerfen, solange er
  // Gelb auf der Hand hat.
  for (const lvl of ['lehrling','schatten','bannkreis','erzmagier']) {
    const t = E.createTable({ playerCount: 3, hostToken: 'h', difficulty: lvl });
    t.phase = 'playing'; t.round = 3; t.trump = 'blau'; t.leader = 0; t.current = 0;
    const hands = [['gelb-05','rot-02','blau-02'], ['sonder-bombe','rot-03','blau-03'], ['gelb-09','rot-13','sonder-fee']];
    t.players.forEach((p,i)=>{ p.claimed=true; p.hand=[...hands[i]]; p.bid=0;
      if (i===2) { p.isBot = true; p.botDifficulty = lvl; } });
    E.playCard(t, 0, 'gelb-05');
    E.playCard(t, 1, 'sonder-bombe');
    const legal = E.legalCards(t, 2);
    for (let seed = 1; seed <= 4; seed++) {
      const m = E.botPlay(t, 2, rng(seed * 977 + lvl.length), lvl);
      assert.notStrictEqual(m.cardId, 'rot-13',
        `Bot (${lvl}) wirft nach Riss Rot ab, obwohl Gelb auf der Hand ist`);
      assert.ok(legal.includes(m.cardId), `Bot (${lvl}) wählt nach Riss eine illegale Karte`);
    }
  }
  console.log('OK Riss: Bots bedienen die angespielte Farbe nach dem Riss');
}
