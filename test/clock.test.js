'use strict';
// HTTP-Test: Zug-Uhr nach Dennis' Vorgabe (90 s), Kick-Abstimmung und
// Verbindungsabbruch (Fehler Runde 8/8).
// - Standard-Limit ist 90 s (eigener Prozess ohne Env-Verkürzung).
// - Läuft die Zeit ab, stimmen die ANDEREN Menschen ab: Mehrheit →
//   der Inaktive fliegt raus (Bot übernimmt, Zugang tot, „kicked“
//   statt Hänger). Keine Mehrheit → er bleibt, EIN Auto-Zug, frische Uhr.
// - Ist der Spieler am Zug getrennt (kein Polling), friert die Uhr
//   ein: kein Ablauf, keine Abstimmung, kein Auto-Zug. Nach dem
//   Wiederverbinden spielt er normal weiter.
const assert = require('assert');
const { execFileSync } = require('child_process');
process.env.PORT = '0';
process.env.SHADOWTRICK_BOT_MS = '120';
process.env.SHADOWTRICK_CARD_PAUSE_MS = '300';
process.env.SHADOWTRICK_TRICK_PAUSE_MS = '500';
process.env.SHADOWTRICK_TURN_MS = '2500'; // Test-Uhr: 2,5 s statt 90 s
process.env.SHADOWTRICK_KICK_VOTE_MS = '2500'; // Abstimmung: 2,5 s
process.env.SHADOWTRICK_OFFLINE_MS = '1200'; // Offline-Schwelle: 1,2 s (< Test-Uhr)
const server = require('../server');
const sleep = ms => new Promise(r => setTimeout(r, ms));

// --- Standard-Limit 90 s in einem frischen Prozess ohne Env prüfen ---
{
  const script = `
    process.env.PORT = '0';
    const server = require(${JSON.stringify(require('path').join(__dirname, '..', 'server.js'))});
    (async () => {
      await new Promise(r => server.listen(0, r));
      const base = 'http://127.0.0.1:' + server.address().port;
      const post = async (p, b) => (await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).json();
      const get = async p => (await fetch(base + p)).json();
      const host = await post('/api/tables', { name: 'A', playerCount: 3, rounds: 5, mode: 'basis' });
      const gb = await post('/api/tables/' + host.tableId + '/join', { name: 'B' });
      await post('/api/tables/' + host.tableId + '/action', { token: gb.token, type: 'ready', ready: true });
      await post('/api/tables/' + host.tableId + '/action', { token: host.token, type: 'start' });
      for (let i = 0; i < 20; i++) {
        const v = await get('/api/tables/' + host.tableId + '?token=' + host.token);
        if (v.turnClock) { console.log('LIMIT=' + v.turnClock.limit); process.exit(0); }
        await new Promise(r => setTimeout(r, 300));
      }
      console.log('LIMIT=none'); process.exit(0);
    })().catch(e => { console.error(e); process.exit(1); });`;
  const cleanEnv = { ...process.env };
  for (const k of Object.keys(cleanEnv)) if (k.startsWith('SHADOWTRICK_')) delete cleanEnv[k];
  const out = execFileSync(process.execPath, ['-e', script], { encoding: 'utf8', timeout: 60000, env: cleanEnv });
  assert.ok(/LIMIT=90/.test(out), 'Standard-Zug-Uhr ist nicht 90 s: ' + out.trim());
  console.log('OK Zug-Uhr: Standard-Limit 90 Sekunden');
}

(async () => {
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (p, b) => {
    const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    const d = await r.json(); assert.ok(r.ok, JSON.stringify(d)); return d;
  };
  const get = async p => { const r = await fetch(base + p); assert.ok(r.ok); return r.json(); };
  const tables = server._tables;

  async function twoHumanGame() {
    const host = await post('/api/tables', { name: 'Host', playerCount: 3, rounds: 5, mode: 'basis' });
    const guest = await post(`/api/tables/${host.tableId}/join`, { name: 'Gast' });
    await post(`/api/tables/${host.tableId}/action`, { token: guest.token, type: 'ready', ready: true });
    await post(`/api/tables/${host.tableId}/action`, { token: host.token, type: 'start' });
    return { id: host.tableId, tokens: { 0: host.token, 1: guest.token } };
  }
  // Alle pollen, bis die Kick-Abstimmung offen ist; gibt die Views zurück.
  async function waitForVote(g, exceptSeat) {
    for (let i = 0; i < 30; i++) {
      const views = {};
      for (const [seat, tok] of Object.entries(g.tokens)) {
        if (+seat === exceptSeat) continue;
        views[seat] = await get(`/api/tables/${g.id}?token=${tok}`);
      }
      const any = Object.values(views)[0];
      if (any && any.kickVote) return { views, vote: any.kickVote };
      await sleep(350);
    }
    throw new Error('Kick-Abstimmung wurde nicht geöffnet');
  }

  // ---------- Abstimmung geht durch: Inaktiver fliegt raus ----------
  {
    const g = await twoHumanGame();
    // Beide bleiben online (pollen), aber keiner spielt: Uhr läuft ab.
    const { vote } = await waitForVote(g, -1);
    const target = vote.seat;
    const others = Object.keys(g.tokens).map(Number).filter(s => s !== target);
    assert.strictEqual(others.length, 1, 'Bei 2 Menschen stimmt genau einer ab');
    // Der eine übrige Mensch sagt Ja → Mehrheit (1 von 1) → Kick.
    await post(`/api/tables/${g.id}/action`, { token: g.tokens[others[0]], type: 'kickVote', yes: true });
    await sleep(300);
    const t = tables.get(g.id);
    assert.strictEqual(t.players[target].isBot, true, 'Rausgekickter Platz ist nicht botbesetzt');
    assert.strictEqual(t.players[target].profileId, null, 'Rausgekickter hat noch eine Profilbindung (Wertung!)');
    assert.strictEqual(t.players[target].token, null, 'Alter Zugang des Rausgekickten ist noch gültig');
    assert.strictEqual(t.kickVote, null, 'Abstimmung nach dem Kick nicht aufgeräumt');
    // Der Rausgekickte bekommt ein klares „kicked“ statt eines Hängers.
    const kv = await get(`/api/tables/${g.id}?token=${g.tokens[target]}`);
    assert.strictEqual(kv.kicked, true, 'Rausgekickter bekommt kein kicked-Signal');
    // Spiel läuft weiter (Bot spielt den Platz).
    const ov = await get(`/api/tables/${g.id}?token=${g.tokens[others[0]]}`);
    assert.ok(['trumpChoice', 'bidding', 'playing', 'trickPause', 'trickEnd', 'roundEnd'].includes(ov.phase),
      'Spiel nach Kick in unerwarteter Phase: ' + ov.phase);
    console.log('OK Kick-Abstimmung: Mehrheit → Bot übernimmt, Rausgekickter bekommt „kicked“');
  }

  // ---------- Abstimmung scheitert: Spieler bleibt, EIN Auto-Zug ----------
  {
    const g = await twoHumanGame();
    const { vote } = await waitForVote(g, -1);
    const target = vote.seat;
    const other = Object.keys(g.tokens).map(Number).find(s => s !== target);
    await post(`/api/tables/${g.id}/action`, { token: g.tokens[other], type: 'kickVote', yes: false });
    await sleep(300);
    const t = tables.get(g.id);
    assert.strictEqual(t.players[target].isBot, false, 'Spieler trotz Nein rausgeflogen');
    assert.strictEqual(t.players[target].claimed, true, 'Spieler trotz Nein nicht mehr am Platz');
    const ov = await get(`/api/tables/${g.id}?token=${g.tokens[other]}`);
    assert.ok(ov.timeoutNote && /bleibt im Spiel/.test(ov.timeoutNote.text || ''),
      'Vermerk „bleibt im Spiel“ fehlt: ' + JSON.stringify(ov.timeoutNote));
    console.log('OK Kick-Abstimmung: Nein → Spieler bleibt, Auto-Zug + Vermerk');
  }

  // ---------- Verbindungsabbruch: Uhr friert ein, Reconnect geht ----------
  {
    const g = await twoHumanGame();
    // Feststellen, wer dran ist (beide pollen kurz mit).
    let actor = null, other = null;
    for (let i = 0; i < 20 && actor === null; i++) {
      const hv = await get(`/api/tables/${g.id}?token=${g.tokens[0]}`);
      await get(`/api/tables/${g.id}?token=${g.tokens[1]}`);
      if (hv.turnClock) actor = hv.turnClock.seat;
      else await sleep(300);
    }
    assert.ok(actor !== null, 'Kein Zug-Uhr-Akteur gefunden');
    other = actor === 0 ? 1 : 0;
    const t = tables.get(g.id);
    const handBefore = t.players[actor].hand.length;
    const bidBefore = t.players[actor].bid;
    // Akteur geht offline (pollt nicht mehr), der andere pollt weiter.
    let frozenSeen = false;
    for (let i = 0; i < 16; i++) {
      const ov = await get(`/api/tables/${g.id}?token=${g.tokens[other]}`);
      assert.strictEqual(ov.kickVote, null, 'Abstimmung gegen einen Offline-Spieler geöffnet');
      if (ov.turnClock && ov.turnClock.frozen) frozenSeen = true;
      await sleep(350);
    }
    assert.ok(frozenSeen, 'Uhr wurde bei Offline-Spieler nicht angehalten angezeigt');
    assert.strictEqual(t.players[actor].hand.length, handBefore, 'Auto-Zug gegen Offline-Spieler (Hand verändert)');
    assert.strictEqual(t.players[actor].bid, bidBefore, 'Auto-Zug gegen Offline-Spieler (Ansage verändert)');
    assert.strictEqual(t.players[actor].isBot, false, 'Offline-Spieler wurde zum Bot');
    // Reconnect: Der Spieler pollt wieder und kann normal handeln.
    const av = await get(`/api/tables/${g.id}?token=${g.tokens[actor]}`);
    assert.ok(av.mySeat === actor, 'Reconnect: eigener Platz weg');
    if (av.phase === 'bidding' && av.players[actor].bid === null) {
      const forbidden = av.forbiddenBid;
      const n = forbidden === 0 ? 1 : 0;
      await post(`/api/tables/${g.id}/action`, { token: g.tokens[actor], type: 'bid', n });
    } else if (av.phase === 'trumpChoice') {
      await post(`/api/tables/${g.id}/action`, { token: g.tokens[actor], type: 'chooseTrump', suit: 'rot' });
    } else if (av.phase === 'playing' && av.legal && av.legal.length) {
      await post(`/api/tables/${g.id}/action`, { token: g.tokens[actor], type: 'play', cardId: av.legal[0] });
    }
    const after = await get(`/api/tables/${g.id}?token=${g.tokens[other]}`);
    assert.ok(after, 'Nach Reconnect kein Zustand abrufbar');
    console.log('OK Verbindungsabbruch: Uhr eingefroren, kein Auto-Zug/Kick, Reconnect spielt weiter');
  }

  server.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
