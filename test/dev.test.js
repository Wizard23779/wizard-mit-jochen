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

  // --- Eingebautes Test-Spiel ist entfernt (Dennis): Das Spiel
  // geht an Verwandte, da darf kein Test-Modus drin sein. Die
  // Start-Route darf es nicht mehr geben, und die Engine darf ein
  // fxTest-Kennzeichen nicht mehr als Solo-Modus verstehen. ---
  {
    const gone = await postRaw('/api/fxtest/start', { name: 'Tester', profile: { id: 'kein-test-profil', name: 'Tester' } });
    assert.strictEqual(gone.ok, false, 'FxTest-Start-Route existiert noch');
    assert.strictEqual(gone.status, 404, `FxTest-Route liefert keinen 404 (Status: ${gone.status})`);
    const t = E.createTable({ fxTest: true, playerCount: 4, hostName: 'T', hostToken: 'x' });
    assert.ok(!t.fxTest, 'Engine kennt noch ein fxTest-Kennzeichen');
    assert.strictEqual(t.playerCount, 4, 'fxTest-Option verändert noch die Spielerzahl (Solo-Modus aktiv)');
    assert.strictEqual(t.players.length, 4, 'fxTest-Tisch hat nicht die normale Spielerzahl');
    // Stichwertung bleibt normal: höchste Karte gewinnt, kein Zwangssieg.
    const tn = E.createTable({ playerCount: 3, hostName: 'T', hostToken: 'x' });
    tn.fxTest = true; // selbst ein von außen gesetztes Flag darf nichts ändern
    tn.trump = 'blau';
    tn.trick = [{ seat: 0, cardId: 'rot-01', choice: null }, { seat: 1, cardId: 'rot-13', choice: null }, { seat: 2, cardId: 'rot-12', choice: null }];
    assert.strictEqual(E.trickResult(tn).winner, 1, 'fxTest-Flag beeinflusst noch die Stichwertung');
    console.log('OK Test-Spiel entfernt: keine Start-Route (404), Engine ohne Solo-/fxTest-Modus, Stichwertung normal');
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
