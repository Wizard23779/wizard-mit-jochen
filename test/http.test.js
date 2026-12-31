'use strict';
// HTTP-Test: zwei Menschen treten derselben Lobby bei, Ansagen über die API.
const assert = require('assert');
process.env.PORT = '0';
process.env.SHADOWTRICK_BOT_MS = '120'; // Bot-Takt für den Test beschleunigen
process.env.SHADOWTRICK_CARD_PAUSE_MS = '350'; // Karten-Pause (Produktion: 1400)
process.env.SHADOWTRICK_TRICK_PAUSE_MS = '650'; // Stichende-Pause (Produktion: 1900)
const server = require('../server');
(async () => {
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (p, b) => {
    const r = await fetch(base + p, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(b) });
    const d = await r.json(); assert.ok(r.ok, JSON.stringify(d)); return d;
  };
  const get = async p => { const r = await fetch(base + p); assert.ok(r.ok); return r.json(); };

  // APK-Download: Der feste Menü-Eintrag „App herunterladen“ braucht die
  // Datei unter /SHADOWTRICK.apk, bytegleich zur Datei in public/.
  const apkRes = await fetch(base + '/SHADOWTRICK.apk');
  assert.ok(apkRes.ok, 'APK unter /SHADOWTRICK.apk nicht abrufbar');
  assert.ok((apkRes.headers.get('content-type') || '').includes('application/vnd.android.package-archive'),
    'APK-Content-Type falsch: ' + apkRes.headers.get('content-type'));
  const apkBuf = Buffer.from(await apkRes.arrayBuffer());
  const apkFile = require('fs').readFileSync(require('path').join(__dirname, '..', 'public', 'SHADOWTRICK.apk'));
  assert.ok(apkBuf.equals(apkFile), 'Ausgelieferte APK weicht von public/SHADOWTRICK.apk ab');
  console.log('OK HTTP: APK-Download unter /SHADOWTRICK.apk (bytegleich, APK-Content-Type)');

  const host = await post('/api/tables', { name:'Dennis', playerCount:4, rounds:8, mode:'custom', specials:['nebel','dieb'] });
  const guest = await post(`/api/tables/${host.tableId}/join`, { name:'Spieler 2' });
  assert.strictEqual(guest.seat, 1);
  let v = await get(`/api/tables/${host.tableId}?token=${host.token}`);
  assert.strictEqual(v.players.filter(p=>p.claimed).length, 2, 'zwei Menschen in der Lobby');
  assert.strictEqual(v.mode, 'custom'); assert.strictEqual(v.deckSize, 62);
  assert.deepStrictEqual(v.specials, ['nebel','dieb']);
  const gv0 = await get(`/api/tables/${host.tableId}?token=${guest.token}`);
  assert.strictEqual(gv0.mySeat, 1, 'Gast hat eigenen Platz');
  assert.strictEqual(gv0.modeLabel, 'Eigene Mischung', 'Lobby zeigt Modus auch für Gast');
  // Bereit-System: Gast ist anfangs nicht bereit, der Start des
  // Gastgebers wird serverseitig abgelehnt, bis er bereit drückt.
  assert.strictEqual(gv0.players[1].ready, false, 'Neuer Gast startet nicht als „nicht bereit“');
  const blockedStart = await fetch(`${base}/api/tables/${host.tableId}/action`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ token:host.token, type:'start' }) });
  assert.strictEqual(blockedStart.status, 400, 'Gastgeber startet trotz unbereitem Gast');
  await post(`/api/tables/${host.tableId}/action`, { token:guest.token, type:'ready', ready:true });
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
  for (const p of ['/', '/manifest.webmanifest', '/sw.js', '/cards/rueckseite-shadowtrick.webp', '/cards/rot-magier.webp', '/cards/rot-gaukler.webp', '/cards/sonder-gestaltenwandler-v3.webp', '/cards.json']) {
    const r = await fetch(base + p); assert.ok(r.ok, p);
  }
  console.log('OK HTTP: Lobby, Beitritt 2. Mensch, Start, Ansagen, Hände geheim, PWA-Dateien');

  // Regression: Spiel hing in Runde 2, Bot sagte nicht an (abgelaufener
  // Einsammel-Timer blockierte den Bot-Takt). 1 Mensch + 3 Bots, Runde 1
  // komplett spielen, Stich automatisch einsammeln lassen, nächste Runde:
  // der Bot als Starter muss ohne menschliches Zutun ansagen.
  const h2 = await post('/api/tables', { name:'Solo', playerCount:4, rounds:8, mode:'basis' });
  await post(`/api/tables/${h2.tableId}/action`, { token:h2.token, type:'start' });
  const waitFor = async (pred, what, timeout = 20000) => {
    const t0 = Date.now();
    for (;;) {
      const s = await get(`/api/tables/${h2.tableId}?token=${h2.token}`);
      if (pred(s)) return s;
      if (Date.now() - t0 > timeout)
        throw new Error(`Timeout: ${what} (Phase ${s.phase}, Runde ${s.round}, dran ${s.current}, Ansagen ${s.players.map(p=>p.bid)})`);
      await new Promise(r => setTimeout(r, 150));
    }
  };
  // Runde 1: ansagen, wenn der Mensch dran ist (Bots laufen per Timer)
  let s = await waitFor(x => x.phase === 'bidding' && x.current === 0 || x.phase === 'playing', 'Mensch ansagen Runde 1');
  if (s.phase === 'bidding') {
    let n = 0; if (n === s.forbiddenBid) n = 1;
    await post(`/api/tables/${h2.tableId}/action`, { token:h2.token, type:'bid', n });
  }
  // Stich spielen: Mensch legt, wenn dran; NICHT von Hand einsammeln
  for (let i = 0; i < 40; i++) {
    s = await get(`/api/tables/${h2.tableId}?token=${h2.token}`);
    if (s.phase === 'roundEnd') break;
    if (s.phase === 'playing' && s.current === 0) {
      // Karten-Pause kann das Spielen kurz ablehnen -> einfach erneut versuchen
      const r = await fetch(`${base}/api/tables/${h2.tableId}/action`, { method:'POST',
        headers:{'Content-Type':'application/json'}, body:JSON.stringify({ token:h2.token, type:'play', cardId:s.legal[0] }) });
      await r.json();
      await new Promise(r2 => setTimeout(r2, 150));
    }
    else await new Promise(r => setTimeout(r, 150));
  }
  s = await waitFor(x => x.phase === 'roundEnd', 'Runde 1 endet (Auto-Einsammeln)');
  await post(`/api/tables/${h2.tableId}/action`, { token:h2.token, type:'nextRound' });
  // Runde 2: Starter ist ein Bot (Geber wandert) – er muss von selbst ansagen
  s = await waitFor(x => x.round === 2 && x.players.some(p => p.isBot && p.bid !== null),
    'Bot sagt in Runde 2 von selbst an');
  // Und es muss weiterlaufen bis alle angesagt haben / gespielt wird
  for (let i = 0; i < 60; i++) {
    s = await get(`/api/tables/${h2.tableId}?token=${h2.token}`);
    if (s.phase === 'playing') break;
    if (s.phase === 'bidding' && s.current === 0) {
      let n = 0; if (n === s.forbiddenBid) n = 1;
      await post(`/api/tables/${h2.tableId}/action`, { token:h2.token, type:'bid', n });
    } else if (s.phase === 'trumpChoice' && s.pending.seat === 0)
      await post(`/api/tables/${h2.tableId}/action`, { token:h2.token, type:'chooseTrump', suit:'rot' });
    else await new Promise(r => setTimeout(r, 150));
  }
  assert.strictEqual(s.phase, 'playing', 'Runde 2 läuft weiter bis zum Spielen');
  console.log('OK HTTP Regression: Bot sagt nach Rundenwechsel von selbst an, kein Hänger');

  // Pause: Bots frieren ein, Aktionen blockiert, Weiter lässt sie wieder ziehen
  const h3 = await post('/api/tables', { name:'Pause', playerCount:4, rounds:8, mode:'basis' });
  await post(`/api/tables/${h3.tableId}/action`, { token:h3.token, type:'start' });
  let ps = await post(`/api/tables/${h3.tableId}/action`, { token:h3.token, type:'pause', paused:true });
  assert.strictEqual(ps.paused, true, 'Pause aktiv');
  const frozen = JSON.stringify({ phase:ps.phase, current:ps.current, bids:ps.players.map(p=>p.bid), trick:ps.trick });
  await new Promise(r => setTimeout(r, 900)); // mehrere Bot-Takte
  ps = await get(`/api/tables/${h3.tableId}?token=${h3.token}`);
  assert.strictEqual(JSON.stringify({ phase:ps.phase, current:ps.current, bids:ps.players.map(p=>p.bid), trick:ps.trick }),
    frozen, 'in der Pause zieht kein Bot');
  const blocked = await fetch(`${base}/api/tables/${h3.tableId}/action`, { method:'POST',
    headers:{'Content-Type':'application/json'}, body:JSON.stringify({ token:h3.token, type:'bid', n:0 }) });
  assert.ok(!blocked.ok, 'Ansagen in der Pause blockiert');
  ps = await post(`/api/tables/${h3.tableId}/action`, { token:h3.token, type:'pause', paused:false });
  assert.strictEqual(ps.paused, false, 'Pause beendet');
  const t0 = Date.now();
  for (;;) {
    ps = await get(`/api/tables/${h3.tableId}?token=${h3.token}`);
    if (ps.players.some(p=>p.isBot && p.bid!==null) || ps.phase==='playing') break;
    if (ps.phase==='bidding' && ps.current===0) {
      let n=0; if (n===ps.forbiddenBid) n=1;
      await post(`/api/tables/${h3.tableId}/action`, { token:h3.token, type:'bid', n });
    }
    if (Date.now()-t0 > 10000) throw new Error('Bot zieht nach Weiter nicht');
    await new Promise(r => setTimeout(r, 150));
  }
  console.log('OK HTTP Pause: Bots eingefroren, Aktionen blockiert, Weiter läuft');

  // Timing: Pause nach jeder Karte + Stichende-Pause vor der Gewinner-Ansage.
  // 1 Mensch + 3 Bots, Runde 1 (1 Karte): Zeitstempel jeder neuen Tischkarte.
  const h4 = await post('/api/tables', { name:'Tempo', playerCount:4, rounds:8, mode:'basis' });
  await post(`/api/tables/${h4.tableId}/action`, { token:h4.token, type:'start' });
  const rawPlay = async cardId => {
    const r = await fetch(`${base}/api/tables/${h4.tableId}/action`, { method:'POST',
      headers:{'Content-Type':'application/json'}, body:JSON.stringify({ token:h4.token, type:'play', cardId }) });
    return { ok:r.ok, d:await r.json() };
  };
  let ts = await get(`/api/tables/${h4.tableId}?token=${h4.token}`);
  const cardTimes = []; let lastTrickLen = 0, trickPauseAt = null, resumedAt = null, pauseFrozen = false;
  const tStart = Date.now();
  for (;;) {
    ts = await get(`/api/tables/${h4.tableId}?token=${h4.token}`);
    const now = Date.now();
    if (ts.trick.length > lastTrickLen) { cardTimes.push(now); lastTrickLen = ts.trick.length; }
    if (ts.phase === 'trickPause' && trickPauseAt === null) {
      trickPauseAt = now;
      assert.strictEqual(ts.trick.length, 4, 'alle Karten liegen auf dem Tisch');
      assert.strictEqual(ts.lastTrick.winner, null, 'in der Stich-Pause noch kein Gewinner');
      assert.ok(!ts.events.some(e=>/holt den Stich/.test(e.text)), 'noch keine Gewinner-Ansage');
      // Pause-Button friert auch die Stichende-Pause ein
      await post(`/api/tables/${h4.tableId}/action`, { token:h4.token, type:'pause', paused:true });
      await new Promise(r => setTimeout(r, 900)); // länger als die Stich-Pause (650)
      const frozen = await get(`/api/tables/${h4.tableId}?token=${h4.token}`);
      assert.strictEqual(frozen.phase, 'trickPause', 'Pause friert Stichende-Pause ein');
      pauseFrozen = true;
      await post(`/api/tables/${h4.tableId}/action`, { token:h4.token, type:'pause', paused:false });
      resumedAt = Date.now();
    }
    if (ts.phase === 'trickEnd') {
      assert.ok(pauseFrozen && resumedAt, 'Stich-Pause wurde eingefroren und fortgesetzt');
      assert.ok(now - resumedAt >= 400, `nach Weiter liegt der Stich noch (gemessen ${now-resumedAt} ms, Restpause ~650)`);
      assert.ok(ts.events.some(e=>/holt den Stich|Niemand bekommt|bleibt liegen/.test(e.text)),
        'Gewinner-Ansage erst nach der Stich-Pause');
      break;
    }
    if (ts.phase === 'bidding' && ts.current === 0) {
      let n = 0; if (n === ts.forbiddenBid) n = 1;
      await post(`/api/tables/${h4.tableId}/action`, { token:h4.token, type:'bid', n });
    } else if (ts.phase === 'playing' && ts.current === 0) {
      await rawPlay(ts.legal[0]); // kann in der Karten-Pause abgelehnt werden -> nächster Poll
    }
    if (now - tStart > 30000) throw new Error(`Timing-Test Timeout (Phase ${ts.phase})`);
    await new Promise(r => setTimeout(r, 40));
  }
  assert.strictEqual(cardTimes.length, 4, 'vier Karten gespielt');
  for (let i = 1; i < cardTimes.length; i++)
    assert.ok(cardTimes[i] - cardTimes[i-1] >= 280,
      `Pause nach Karte ${i} (gemessen ${cardTimes[i]-cardTimes[i-1]} ms, Karten-Pause 350)`);
  console.log('OK HTTP Timing: Karten-Pause, Stichende-Pause vor Gewinner-Ansage, Pause friert ein');

  // Wiedereinstieg: Gastgeber UND Gast fliegen raus (keine Requests mehr)
  // und kommen nur mit ihrem Token an denselben Platz mit derselben Hand zurück.
  const h5 = await post('/api/tables', { name:'Wieder', playerCount:4, rounds:8, mode:'basis' });
  const g5 = await post(`/api/tables/${h5.tableId}/join`, { name:'Gast' });
  await post(`/api/tables/${h5.tableId}/action`, { token:g5.token, type:'ready', ready:true });
  await post(`/api/tables/${h5.tableId}/action`, { token:h5.token, type:'start' });
  const hostBefore = await get(`/api/tables/${h5.tableId}?token=${h5.token}`);
  const guestBefore = await get(`/api/tables/${h5.tableId}?token=${g5.token}`);
  assert.strictEqual(hostBefore.mySeat, 0);
  assert.strictEqual(guestBefore.mySeat, 1);
  await new Promise(r => setTimeout(r, 1200)); // beide „weg“: kein Polling
  const hostBack = await get(`/api/tables/${h5.tableId}?token=${h5.token}`);
  const guestBack = await get(`/api/tables/${h5.tableId}?token=${g5.token}`);
  assert.strictEqual(hostBack.mySeat, 0, 'Gastgeber wieder auf eigenem Platz');
  assert.strictEqual(guestBack.mySeat, 1, 'Gast wieder auf eigenem Platz');
  assert.deepStrictEqual(hostBack.players[0].hand, hostBefore.players[0].hand, 'Gastgeber-Hand unverändert');
  assert.deepStrictEqual(guestBack.players[1].hand, guestBefore.players[1].hand, 'Gast-Hand unverändert');
  // Falscher Token bekommt keinen Platz, unbekannter Tisch ist 404 (Client räumt dann auf)
  const stranger = await get(`/api/tables/${h5.tableId}?token=falsch`);
  assert.strictEqual(stranger.mySeat, null, 'falscher Token = kein Platz');
  const gone = await fetch(`${base}/api/tables/gibtsnicht?token=${h5.token}`);
  assert.strictEqual(gone.status, 404, 'unbekannter Tisch = 404');
  console.log('OK HTTP Wiedereinstieg: Host+Gast mit Token zurück auf Platz/Hand, 404 bei totem Tisch');

  // Doppel-Beitritt mit gleichem Namen darf das erste Gerät nicht kicken
  const h6 = await post('/api/tables', { name:'Doppel', playerCount:4, rounds:8, mode:'basis' });
  const g6a = await post(`/api/tables/${h6.tableId}/join`, { name:'Gast' });
  const g6b = await post(`/api/tables/${h6.tableId}/join`, { name:'Gast' });
  assert.strictEqual(g6a.seat, g6b.seat, 'gleicher Name = gleicher Platz');
  const first = await get(`/api/tables/${h6.tableId}?token=${g6a.token}`);
  assert.strictEqual(first.mySeat, g6a.seat, 'erster Token gilt weiter (kein Kick)');
  console.log('OK HTTP Doppel-Beitritt: alter Token bleibt gültig');

  // Persistenz: Server-Prozess neu starten, Spiel muss aus Sicherung zurückkommen
  const { spawn } = require('child_process');
  const os = require('os'); const fs = require('fs'); const path = require('path');
  const stateFile = path.join(os.tmpdir(), `shadowtrick-test-${process.pid}.json`);
  const port = 19000 + (process.pid % 500);
  const env = { ...process.env, PORT:String(port), SHADOWTRICK_BOT_MS:'120', SHADOWTRICK_STATE_FILE:stateFile };
  const startChild = () => spawn(process.execPath, [path.join(__dirname,'..','server.js')], { env, stdio:'ignore' });
  const waitUp = async () => { for (let i=0;i<50;i++) { try { const r=await fetch(`http://127.0.0.1:${port}/`); if (r.ok) return; } catch {} await new Promise(r=>setTimeout(r,200)); } throw new Error('Kind-Server startet nicht'); };
  let child = startChild(); await waitUp();
  const cr = await fetch(`http://127.0.0.1:${port}/api/tables`, { method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({ name:'Bleib', playerCount:4, rounds:8, mode:'basis' }) });
  const created = await cr.json(); assert.ok(cr.ok, JSON.stringify(created));
  await fetch(`http://127.0.0.1:${port}/api/tables/${created.tableId}/action`, { method:'POST',
    headers:{'Content-Type':'application/json'}, body:JSON.stringify({ token:created.token, type:'start' }) });
  await new Promise(r=>setTimeout(r,700)); // Sicherung schreiben lassen
  child.kill('SIGTERM'); await new Promise(r=>child.on('exit',r));
  child = startChild(); await waitUp();
  const back = await (await fetch(`http://127.0.0.1:${port}/api/tables/${created.tableId}?token=${created.token}`)).json();
  assert.strictEqual(back.mySeat, 0, 'nach Server-Neustart wieder auf eigenem Platz');
  assert.notStrictEqual(back.phase, 'lobby', 'laufendes Spiel wiederhergestellt, Phase: '+back.phase);
  child.kill('SIGTERM'); await new Promise(r=>child.on('exit',r));
  try { fs.unlinkSync(stateFile); } catch {}
  console.log('OK HTTP Persistenz: Spiel überlebt Server-Neustart (Sicherungsdatei)');

  // Tempo im Sonderkarten-Tutorial (v126, Dennis): Pausen nur in
  // diesem Modus ~35 % kürzer als im Basis-Tutorial; Basis-Tutorial
  // und Normalspiel unverändert. Frischer Prozess ohne Test-Env,
  // damit pace() mit den Produktionswerten rechnet (kein FAST).
  {
    const { execFileSync } = require('child_process');
    const script = `
      delete process.env.SHADOWTRICK_BOT_MS;
      delete process.env.SHADOWTRICK_CARD_PAUSE_MS;
      delete process.env.SHADOWTRICK_TRICK_PAUSE_MS;
      process.env.PORT = '0';
      const server = require(${JSON.stringify(require('path').join(__dirname, '..', 'server.js'))});
      const E = require(${JSON.stringify(require('path').join(__dirname, '..', 'engine.js'))});
      const out = {
        spec: server._pace(E.createTable({ tutorialSpecial: true })),
        basis: server._pace(E.createTable({ tutorial: true })),
        normal: server._pace(E.createTable({ playerCount: 4, mode: 'dennis' })),
      };
      console.log(JSON.stringify(out));
      process.exit(0);
    `;
    const out = JSON.parse(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim().split('\n').pop());
    // Basis-Tutorial + Normalspiel: unveränderte Produktionswerte.
    assert.deepStrictEqual(out.basis, { card: 2400, trick: 3200, collect: 9000, announce: 1.7, delayFactor: 1 },
      'Basis-Tutorial-Tempo unverändert: ' + JSON.stringify(out.basis));
    assert.deepStrictEqual(out.normal, { card: 1400, trick: 1900, collect: 6000, announce: 1, delayFactor: 1 },
      'Normalspiel-Tempo unverändert: ' + JSON.stringify(out.normal));
    // Sonderkarten-Tutorial: jede Pause messbar kürzer (~30–40 %).
    for (const k of ['card', 'trick', 'collect', 'announce']) {
      const ratio = out.spec[k] / out.basis[k];
      assert.ok(ratio >= 0.58 && ratio <= 0.72,
        'Sonderkarten-Tutorial: ' + k + ' nur ~35 % kürzer (Faktor ' + ratio.toFixed(2) + ')');
    }
    assert.ok(Math.abs(out.spec.delayFactor - 0.65) < 1e-9,
      'Sonderkarten-Tutorial: delayFactor 0,65 statt ' + out.spec.delayFactor);
    console.log('OK HTTP Tempo: Sonderkarten-Tutorial ~35 % flotter, andere Modi unverändert');
  }
  server.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
