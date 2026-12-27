'use strict';
// HTTP-Test: zwei Menschen treten derselben Lobby bei, Ansagen über die API.
const assert = require('assert');
process.env.PORT = '0';
const server = require('../server');
(async () => {
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (p, b) => {
    const r = await fetch(base + p, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(b) });
    const d = await r.json(); assert.ok(r.ok, JSON.stringify(d)); return d;
  };
  const get = async p => { const r = await fetch(base + p); assert.ok(r.ok); return r.json(); };

  const host = await post('/api/tables', { name:'Dennis', playerCount:4, rounds:8, mode:'custom', specials:['nebel','dieb'] });
  const guest = await post(`/api/tables/${host.tableId}/join`, { name:'Spieler 2' });
  assert.strictEqual(guest.seat, 1);
  let v = await get(`/api/tables/${host.tableId}?token=${host.token}`);
  assert.strictEqual(v.players.filter(p=>p.claimed).length, 2, 'zwei Menschen in der Lobby');
  assert.strictEqual(v.mode, 'custom'); assert.strictEqual(v.deckSize, 62);
  assert.deepStrictEqual(v.specials, ['nebel','dieb']);
  const gv0 = await get(`/api/tables/${host.tableId}?token=${guest.token}`);
  assert.strictEqual(gv0.mySeat, 1, 'Gast hat eigenen Platz');
  assert.strictEqual(gv0.modeLabel, 'Eigene Auswahl', 'Lobby zeigt Modus auch für Gast');
  await post(`/api/tables/${host.tableId}/action`, { token:host.token, type:'start' });
  // Ansagen: wer dran ist und Mensch ist, sagt 0 (bzw. weicht aus); Bots laufen per Timer
  const tokens = { 0:host.token, 1:guest.token }; const humanBids = new Set();
  let guard = 0;
  while (guard++ < 60) {
    v = await get(`/api/tables/${host.tableId}?token=${host.token}`);
    if (v.phase === 'playing') break;
    if (v.phase === 'trumpChoice' && tokens[v.pending.seat])
      await post(`/api/tables/${host.tableId}/action`, { token:tokens[v.pending.seat], type:'chooseTrump', suit:'rot' });
    else if (v.phase === 'bidding' && tokens[v.current]) {
      const gv = await get(`/api/tables/${host.tableId}?token=${tokens[v.current]}`);
      let n = 0; if (n === gv.forbiddenBid) n = 1;
      await post(`/api/tables/${host.tableId}/action`, { token:tokens[v.current], type:'bid', n }); humanBids.add(v.current);
    } else await new Promise(r => setTimeout(r, 400));
  }
  assert.strictEqual(v.phase, 'playing', 'nach Ansagen wird gespielt');
  assert.ok(v.players.every(p=>p.bid!==null), 'alle haben angesagt');
  assert.deepStrictEqual([...humanBids].sort(), [0,1], 'Host UND Gast konnten ansagen');
  const sum = v.players.reduce((s,p)=>s+p.bid,0);
  assert.notStrictEqual(sum, v.round, '+1/-1: Ansagen gehen nicht genau auf');
  // Gast sieht eigene Hand, nicht die des Gastgebers
  const gv = await get(`/api/tables/${host.tableId}?token=${guest.token}`);
  assert.strictEqual(gv.players[1].hand.length, 1);
  assert.strictEqual(gv.players[0].hand.length, 0, 'fremde Hand geheim');
  // Statische Dateien + PWA
  for (const p of ['/', '/manifest.webmanifest', '/sw.js', '/cards/rueckseite.webp', '/cards.json']) {
    const r = await fetch(base + p); assert.ok(r.ok, p);
  }
  console.log('OK HTTP: Lobby, Beitritt 2. Mensch, Start, Ansagen, Hände geheim, PWA-Dateien');
  server.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
