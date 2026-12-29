'use strict';
// Dev-Test-Werkzeug: eigene Seite /dev-test.html (kein Einstieg in der
// normalen App), gesteuertes Austeilen über die echte Engine (gewählte
// Karte sicher bei Dennis, Trumpf vorgebbar) und KEINE Wertung aus
// Dev-Spielen (keine Rangliste/Liga/EP/Erfolge).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
process.env.PORT = '0';
process.env.SHADOWTRICK_BOT_MS = '120'; // Bot-Takt für den Test beschleunigen
process.env.SHADOWTRICK_CARD_PAUSE_MS = '100';
process.env.SHADOWTRICK_TRICK_PAUSE_MS = '150';
const E = require('../engine');
const server = require('../server');

const sleep = ms => new Promise(r => setTimeout(r, ms));

// 1) Dev-Seite existiert und wird von der normalen App NICHT verlinkt.
const devHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'dev-test.html'), 'utf8');
assert.ok(devHtml.includes('Dev-Test'), 'Dev-Seite ohne Dev-Test-Kennzeichnung');
assert.ok(devHtml.includes('keine Rangliste'), 'Dev-Seite ohne Hinweis auf fehlende Wertung');
for (const f of ['index.html', 'app.js', 'anleitung.html', 'sw.js', 'style.css']) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
  assert.ok(!src.includes('dev-test'), `${f} verlinkt das Dev-Tool – es darf keinen Einstieg in der App geben`);
}
console.log('OK Dev: Seite existiert, kein Einstieg/Link in der normalen App');

(async () => {
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const postRaw = async (p, b) => {
    const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) };
  };
  const post = async (p, b) => { const x = await postRaw(p, b); assert.ok(x.ok, JSON.stringify(x.data)); return x.data; };
  const get = async p => { const r = await fetch(base + p); assert.ok(r.ok, p); return r.json(); };
  const stateOf = g => get('/api/tables/' + g.tableId + '?token=' + g.token);

  // Seite wird über die direkte Adresse ausgeliefert
  const page = await fetch(base + '/dev-test.html');
  assert.ok(page.ok, '/dev-test.html nicht erreichbar');
  assert.ok((await page.text()).includes('Dev-Test'));

  // Kartenliste: alle 14 Sonderkarten + 4 Magier + 4 Gaukler
  const list = await get('/api/dev/cards');
  assert.strictEqual(list.cards.length, 22, 'nicht alle Testkarten da');
  for (const id of ['sonder-drache', 'sonder-fee', 'sonder-bombe', 'sonder-werwolf', 'sonder-jongleur',
    'sonder-wolke', 'sonder-gestaltenwandler', 'sonder-bannkreis', 'sonder-umkehr', 'sonder-farbwechsel',
    'sonder-nebel', 'sonder-dieb', 'sonder-fluchweberin', 'sonder-bluttrinker',
    'rot-zauberer', 'blau-zauberer', 'gruen-zauberer', 'gelb-zauberer',
    'rot-narr', 'blau-narr', 'gruen-narr', 'gelb-narr'])
    assert.ok(list.cards.some(c => c.id === id), `Testkarte fehlt: ${id}`);

  // Jede Zielkarte landet sicher auf der Hand von Sitz 0, Trumpf-Vorgabe sitzt.
  // Ausnahme Mondbestie: Sie wird nach dem Austeilen sofort gegen die
  // Trumpfkarte getauscht (echter Ablauf) – dann wählt Dennis den Trumpf.
  for (const c of list.cards) {
    const g = await post('/api/dev/start', { cardId: c.id, trump: 'blau', cards: 6, playerCount: 4 });
    const v = await stateOf(g);
    assert.strictEqual(v.dev, true, 'Dev-Kennzeichen fehlt in der Ansicht');
    assert.strictEqual(v.players[0].hand.length, 6, 'Handgröße falsch');
    if (c.id === 'sonder-werwolf') {
      assert.strictEqual(v.phase, 'trumpChoice', 'Mondbestie muss in die Trumpfwahl gehen');
      assert.strictEqual(v.pending.seat, 0, 'Mondbestie: Trumpfwahl muss bei Dennis liegen');
      assert.ok(v.players[0].hand.includes('blau-01'), 'Mondbestie: genommene Trumpfkarte nicht auf der Hand');
    } else {
      assert.ok(v.players[0].hand.includes(c.id), `${c.id} wurde nicht an Dennis ausgeteilt`);
      assert.strictEqual(v.trump, 'blau', `Trumpf-Vorgabe bei ${c.id} nicht gesetzt`);
    }
    // Kein Bot darf die Mondbestie bekommen (sonst wäre der Test unkontrolliert),
    // solange sie nicht selbst die Zielkarte ist.
    if (c.id !== 'sonder-werwolf')
      assert.ok(!v.players.some(p => p.seat !== 0 && p.hand.includes('sonder-werwolf')),
        'Mondbestie bei einem Bot gelandet');
  }
  console.log('OK Dev: alle 22 Karten gezielt an Dennis ausgeteilt, Trumpf-Vorgabe sitzt');

  // „Kein Trumpf“ vorgeben
  const gNone = await post('/api/dev/start', { cardId: 'sonder-fee', trump: 'keiner', cards: 5 });
  const vNone = await stateOf(gNone);
  assert.strictEqual(vNone.trump, null, 'Kein-Trumpf-Vorgabe nicht umgesetzt');
  assert.ok(vNone.trumpCard && vNone.trumpCard.startsWith('sonder-'), 'farblose Trumpfkarte erwartet');
  assert.ok(vNone.players[0].hand.includes('sonder-fee'));

  // Zahlenkarte als Ziel wird abgelehnt (nur Sonderkarten/Magier/Gaukler)
  const bad = await postRaw('/api/dev/start', { cardId: 'rot-05' });
  assert.strictEqual(bad.status, 400, 'Zahlenkarte als Dev-Ziel nicht abgelehnt');

  // Dev-Spiel taucht nicht in den offenen Spielen der Lobby auf
  const open = await get('/api/open-games');
  assert.ok(!open.games.some(x => x.tableId === gNone.tableId), 'Dev-Spiel in offenen Spielen sichtbar');

  // Komplettes Dev-Spiel über die API durchspielen (Dennis = Sitz 0)
  const g = await post('/api/dev/start', { cardId: 'sonder-nebel', trump: 'rot', cards: 3, playerCount: 4 });
  const act = async (type, extra = {}) => {
    const r = await postRaw(`/api/tables/${g.tableId}/action`, { token: g.token, type, ...extra });
    // Karten-Pause des Servers: Wie der echte Client kurz warten und im
    // nächsten Durchlauf mit frischem Stand erneut versuchen.
    if (!r.ok && String(r.data.error || '').includes('Einen Moment')) { await sleep(220); return; }
    assert.ok(r.ok, JSON.stringify(r.data));
  };
  let v = await stateOf(g);
  assert.ok(v.players[0].hand.includes('sonder-nebel'), 'Nebel nicht auf der Hand');
  let guard = 0;
  while (v.phase !== 'gameEnd' && guard++ < 500) {
    const pend = v.pending || {};
    if (v.phase === 'trumpChoice' && pend.seat === 0) {
      await act('chooseTrump', { suit: pend.reason === 'werwolf' ? 'none' : 'rot' });
    } else if (v.phase === 'bidding' && v.current === 0 && v.players[0].bid === null) {
      let n = 1; if (v.forbiddenBid === n) n = 0;
      await act('bid', { n });
    } else if (v.phase === 'diebChoice' && pend.seat === 0) {
      const target = v.players.find(p => p.seat !== 0 && p.handCount > 0).seat;
      await act('dieb', { target, giveCardId: v.players[0].hand[0] });
    } else if (v.phase === 'wolkeChoice' && pend.seat === 0) {
      const r = await postRaw(`/api/tables/${g.tableId}/action`, { token: g.token, type: 'wolke', delta: 1 });
      if (!r.ok) await act('wolke', { delta: -1 });
    } else if (v.phase === 'jongleurPass' && !(pend.choices || []).includes(0)) {
      await act('jongleur', { cardId: v.players[0].hand[0] });
    } else if (v.phase === 'playing' && v.current === 0) {
      const cardId = v.legal[0];
      const card = E.CARDS[cardId];
      const extra = {};
      if (card.special === 'jongleur' || card.special === 'wolke') extra.choice = 'rot';
      else if (card.special === 'farbwechsel') extra.choice = v.trump === 'rot' ? 'blau' : 'rot';
      else if (card.special === 'gestaltenwandler') extra.choice = 'zauberer';
      else if (card.special === 'bannkreis' && !v.trump) extra.choice = 'rot';
      await act('play', { cardId, ...extra });
    } else if (v.phase === 'trickEnd') {
      await postRaw(`/api/tables/${g.tableId}/action`, { token: g.token, type: 'collect' });
      await sleep(120);
    } else await sleep(120);
    v = await stateOf(g);
  }
  assert.strictEqual(v.phase, 'gameEnd', `Dev-Spiel endete nicht (Phase: ${v.phase})`);
  console.log('OK Dev: komplettes Testspiel läuft über die echte Engine bis zum Ende');

  // --- Effekt-Test-Spiel (Dennis): Button in der App, alle
  // Sonderkarten + Magier auf der Hand, jeder Stich an den
  // Testspieler, keine Ansage-Runde, keine Wertung. ---
  {
    // Engine: fxTest-Stichgewinn + kein Mondbestie-Tausch + kein Ansagen
    const tt = E.createTable({ fxTest: true, playerCount: 3, totalRounds: 18, mode: 'custom', specials: E.SPECIALS, hostName: 'T', hostToken: 'x' });
    tt.trump = 'blau';
    tt.trick = [{ seat: 0, cardId: 'rot-01', choice: null }, { seat: 1, cardId: 'rot-13', choice: null }, { seat: 2, cardId: 'rot-12', choice: null }];
    assert.strictEqual(E.trickResult(tt).winner, 0, 'fxTest: Testspieler muss jeden Stich bekommen');
    const tn = E.createTable({ playerCount: 3, totalRounds: 18, mode: 'custom', specials: E.SPECIALS, hostName: 'T', hostToken: 'x' });
    tn.trump = 'blau'; tn.trick = tt.trick;
    assert.strictEqual(E.trickResult(tn).winner, 1, 'Kontrolle: ohne fxTest gewinnt die höchste Karte');
    let fxFound = false;
    for (let tries = 0; tries < 80 && !fxFound; tries++) {
      const t2 = E.createTable({ fxTest: true, playerCount: 3, totalRounds: 18, mode: 'custom', specials: E.SPECIALS, hostName: 'T', hostToken: 'x' });
      t2.round = 17; t2.dealer = 1;
      E.nextRound(t2);
      const holder = t2.players.find(p => p.hand.includes('sonder-werwolf'));
      if (holder && t2.trumpCard && E.CARDS[t2.trumpCard].kind === 'suit') {
        assert.strictEqual(t2.phase, 'playing', 'fxTest hängt in Ansage-/Trumpfwahl-Phase');
        assert.strictEqual(t2.current, 0, 'fxTest: Testspieler muss ausspielen');
        assert.ok(holder.hand.includes('sonder-werwolf'), 'fxTest: Mondbestie darf nicht vorab getauscht werden');
        assert.strictEqual(t2.players[0].bid, 9, 'fxTest: Platzhalter-Ansage (halbe Karten) fehlt');
        fxFound = true;
      }
    }
    assert.ok(fxFound, 'fxTest: kein Austeil-Fall mit Mondbestie + Farb-Trumpfkarte gefunden');
    console.log('OK FxTest (Engine): Stichgewinn erzwungen, Mondbestie bleibt spielbar, kein Ansagen');

    // Ein-Spiel-Regel: Wer in einer echten Lobby sitzt, startet keinen Test.
    const blockProf = { id: 'fx-block-profil', name: 'Blocker' };
    await post('/api/tables', { name: 'Blocker', profile: blockProf, playerCount: 3, rounds: 5, mode: 'basis' });
    const blocked = await postRaw('/api/fxtest/start', { name: 'Blocker', profile: blockProf });
    assert.strictEqual(blocked.ok, false, 'FxTest trotz laufender Lobby gestartet');
    console.log('OK FxTest: Start wird bei laufendem echten Spiel verweigert');

    // Profil regulär anlegen (für die Wertungs-Prüfung unten).
    await post('/api/profile', { profile: { id: 'fx-test-profil', name: 'FxTester' }, create: true });
    const rankBefore = JSON.stringify({ p: server._ranking().players['fx-test-profil'], n: server._ranking().countedGames });

    const g = await post('/api/fxtest/start', { name: 'FxTester', profile: { id: 'fx-test-profil', name: 'FxTester' } });
    assert.strictEqual(g.seat, 0);
    let v = await stateOf(g);
    assert.strictEqual(v.fxTest, true, 'fxTest-Kennzeichen fehlt in der Ansicht');
    assert.strictEqual(v.dev, true, 'Test-Tisch muss als Dev laufen (keine Wertung)');
    assert.strictEqual(v.phase, 'playing', 'FxTest muss ohne Lobby/Ansagen direkt spielen');
    assert.strictEqual(v.current, 0, 'FxTest: Testspieler spielt aus');
    assert.strictEqual(v.trump, 'rot'); assert.strictEqual(v.trumpCard, 'rot-10');
    const hand0 = v.players[0].hand;
    assert.strictEqual(hand0.length, 18, 'Testspieler braucht 18 Karten');
    for (const id of ['sonder-drache', 'sonder-fee', 'sonder-bombe', 'sonder-werwolf', 'sonder-jongleur',
      'sonder-wolke', 'sonder-gestaltenwandler', 'sonder-bannkreis', 'sonder-umkehr', 'sonder-farbwechsel',
      'sonder-nebel', 'sonder-dieb', 'sonder-fluchweberin', 'sonder-bluttrinker',
      'rot-zauberer', 'blau-zauberer', 'gruen-zauberer', 'gelb-zauberer'])
      assert.ok(hand0.includes(id), `Testkarte fehlt auf der Hand: ${id}`);
    for (const seat of [1, 2])
      assert.strictEqual(v.players[seat].handCount, 18, 'Platzhalter-Bot braucht 18 Karten');
    // Fremde Hände zeigt die API nicht – Bot-Karten direkt am Tisch prüfen.
    const tFx = server._tables.get(g.tableId);
    for (const seat of [1, 2]) {
      assert.strictEqual(tFx.players[seat].hand.length, 18, 'Platzhalter-Bot braucht 18 Karten');
      for (const id of tFx.players[seat].hand) {
        const m = id.match(/^(rot|blau|gruen|gelb)-(\d+)$/);
        assert.ok(m && +m[2] <= 9, `Bot hält keine harmlose Zahlenkarte: ${id}`);
      }
    }
    console.log('OK FxTest: Hand = alle 14 Sonderkarten + 4 Magier, Bots nur niedrige Zahlen, Trumpf Rot');

    // Komplett durchspielen: Karte legen → Stich kassieren → nächste.
    // Sonderfälle (Dieb-Tausch, Sturmwirbel-Anpassung, Klingentänzer-
    // Weitergeben) werden wie im echten Spiel beantwortet.
    const actFx = (type, extra) => postRaw(`/api/tables/${g.tableId}/action`, { token: g.token, type, ...(extra || {}) });
    let guard = 0, sawNebelPot = false, sawDieb = false, sawWolke = false, sawJongleur = false;
    while (v.phase !== 'gameEnd' && guard++ < 500) {
      if (v.phase === 'playing' && v.current === 0) {
        const hand = v.players[0].hand;
        const plainOf = h => h.find(id => !['sonder-jongleur', 'sonder-wolke', 'sonder-farbwechsel', 'sonder-gestaltenwandler', 'sonder-dieb'].includes(id));
        // Wahl-Karten zuerst (Dieb, Sturmwirbel, Klingentänzer), damit
        // sie nicht vorher per Tausch/Weitergeben verloren gehen.
        const cardId = ['sonder-dieb', 'sonder-wolke', 'sonder-jongleur', 'sonder-farbwechsel', 'sonder-gestaltenwandler']
          .find(id => hand.includes(id)) || plainOf(hand) || hand[0];
        const sp = (E.CARDS[cardId] || {}).special;
        const extra = {};
        if (sp === 'jongleur' || sp === 'wolke') extra.choice = 'rot';
        else if (sp === 'farbwechsel') extra.choice = v.trump === 'rot' ? 'blau' : 'rot';
        else if (sp === 'gestaltenwandler') extra.choice = 'zauberer';
        await actFx('play', { cardId, ...extra });
      } else if (v.phase === 'diebChoice' && v.pending.seat === 0) {
        sawDieb = true;
        const hand = v.players[0].hand;
        const give = hand.find(id => !['sonder-wolke', 'sonder-jongleur'].includes(id)) || hand[0];
        await actFx('dieb', { target: 1, giveCardId: give });
      } else if (v.phase === 'wolkeChoice' && v.pending.seat === 0) {
        sawWolke = true;
        await actFx('wolke', { delta: v.players[0].bid >= v.cardsThisRound ? -1 : 1 });
      } else if (v.phase === 'jongleurPass') {
        sawJongleur = true;
        if (!(v.pending.choices || []).includes(0)) {
          const hand = v.players[0].hand;
          const give = hand.find(id => !['sonder-farbwechsel', 'sonder-gestaltenwandler'].includes(id)) || hand[0];
          await actFx('jongleur', { cardId: give });
        }
        else await sleep(100);
      } else if (v.phase === 'trickEnd') {
        if (v.lastTrick && v.lastTrick.reason === 'nebel') sawNebelPot = true;
        if (v.lastTrick && v.lastTrick.winner !== null)
          assert.strictEqual(v.lastTrick.winner, 0, 'FxTest: Stich ging nicht an den Testspieler');
        await actFx('collect'); await sleep(100);
      } else await sleep(100);
      v = await stateOf(g);
    }
    assert.strictEqual(v.phase, 'gameEnd', `FxTest-Spiel endete nicht (Phase: ${v.phase})`);
    assert.ok(sawDieb && sawWolke && sawJongleur, 'FxTest: Dieb/Sturmwirbel/Klingentänzer-Ablauf nicht durchlaufen');
    console.log('OK FxTest: komplettes Testspiel läuft bis zum sauberen Ende, jeder Stich an den Testspieler');

    // Keine Revanche am Test-Tisch.
    const rem = await postRaw(`/api/tables/${g.tableId}/action`, { token: g.token, type: 'rematch' });
    assert.strictEqual(rem.ok, false, 'FxTest: Revanche muss verweigert werden');

    // Keine Wertung: Profil + Zähler unverändert.
    const rankAfter = JSON.stringify({ p: server._ranking().players['fx-test-profil'], n: server._ranking().countedGames });
    assert.strictEqual(rankAfter, rankBefore, 'FxTest hat Rangliste/EP verändert');
    assert.strictEqual(server._ranking().players['fx-test-profil'].xp, 0, 'FxTest hat EP geschrieben');
    console.log('OK FxTest: keine Rangliste/Liga/EP/Erfolge aus dem Test-Spiel');

    // Neuer Test ersetzt den alten Tisch desselben Spielers.
    const g2 = await post('/api/fxtest/start', { name: 'FxTester', profile: { id: 'fx-test-profil', name: 'FxTester' } });
    assert.notStrictEqual(g2.tableId, g.tableId);
    const oldGone = await fetch(base + '/api/tables/' + g.tableId + '?token=' + g.token);
    assert.strictEqual(oldGone.status, 404, 'alter FxTest-Tisch wurde nicht ersetzt');
    console.log('OK FxTest: Neustart ersetzt den alten Test-Tisch');
  }

  // Wertungs-Sperre: Selbst wenn an einem Dev-Tisch ein Profil säße,
  // darf nichts in Rangliste/Liga/EP/Erfolge geschrieben werden.
  // Das Profil wird vorher regulär angelegt (Erstellen-Ablauf) – die
  // Wertung selbst legt seit Epoche 2 keine Profile mehr an.
  const ranking = server._ranking();
  require('../ranking').upsertProfile(ranking, { id: 'dev-test-profil', name: 'Dev' });
  const before = JSON.stringify({ players: ranking.players, counted: ranking.countedGames });
  const dt = E.createTable({ dev: true, playerCount: 3, totalRounds: 1, mode: 'basis' });
  dt.phase = 'gameEnd';
  dt.players[0].profileId = 'dev-test-profil'; dt.players[0].claimed = true; dt.players[0].score = 30;
  assert.strictEqual(server._maybeRecordRanking(dt), null, 'Dev-Spiel wurde gewertet');
  assert.strictEqual(JSON.stringify({ players: ranking.players, counted: ranking.countedGames }), before,
    'Dev-Spiel hat den Ranglisten-Store verändert');
  assert.strictEqual(ranking.players['dev-test-profil'].xp, 0, 'Dev-Spiel hat EP geschrieben');
  // Kontrolle: Derselbe Tisch OHNE Dev-Kennzeichen wird ganz normal gewertet.
  const nt = E.createTable({ playerCount: 3, totalRounds: 1, mode: 'basis' });
  nt.phase = 'gameEnd';
  nt.players[0].profileId = 'dev-test-profil'; nt.players[0].claimed = true; nt.players[0].score = 30;
  server._maybeRecordRanking(nt);
  assert.ok(ranking.players['dev-test-profil'].xp > 0, 'Kontrolle fehlgeschlagen: normales Spiel muss werten');
  console.log('OK Dev: keine Rangliste/Liga/EP/Erfolge aus Dev-Spielen (Kontrolle wertet normal)');

  server.close();
  console.log('OK Dev-Tests komplett');
})().catch(e => { console.error(e); process.exit(1); });
