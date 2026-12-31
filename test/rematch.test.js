'use strict';
// HTTP-Test: Revanche direkt + Bestätigung, Pause-Regeln, Zug-Uhr.
// - Revanche im reinen Bot-Spiel startet sofort ein neues Spiel mit
//   denselben Einstellungen (kein Menü, keine Lobby).
// - Mit echten Mitspielern läuft eine Abstimmung: Wer bestätigt, ist
//   dabei; Ablehnung/Timeout → Revanche startet ohne ihn (Bot füllt).
// - Pause geht nur gegen Bots und nur der Auslöser darf fortsetzen.
// - Zug-Uhr (hier 600 ms statt 90 s): In Spielen mit Menschen öffnet
//   sich nach Ablauf die Kick-Abstimmung; ohne Mehrheit bleibt der
//   Spieler und der Server spielt EINEN Auto-Zug. In reinen
//   Bot-Spielen gibt es keine Uhr. (Details: test/clock.test.js)
const assert = require('assert');
process.env.PORT = '0';
process.env.SHADOWTRICK_BOT_MS = '120';
process.env.SHADOWTRICK_CARD_PAUSE_MS = '350';
process.env.SHADOWTRICK_TRICK_PAUSE_MS = '650';
process.env.SHADOWTRICK_TURN_MS = '600'; // Zug-Uhr für den Test: 0,6 s
process.env.SHADOWTRICK_KICK_VOTE_MS = '1200'; // Kick-Abstimmung: 1,2 s
process.env.SHADOWTRICK_REMATCH_MS = '1500'; // Abstimmung: 1,5 s
const server = require('../server');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const postRaw = async (p, b) => {
    const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    return { ok: r.ok, data: await r.json() };
  };
  const post = async (p, b) => { const r = await postRaw(p, b); assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
  const get = async p => { const r = await fetch(base + p); assert.ok(r.ok); return r.json(); };
  const tables = server._tables;
  const forceEnd = id => { const t = tables.get(id); assert.ok(t, 'Tisch existiert'); t.phase = 'gameEnd'; t.version++; };

  // ---------- Pause: reines Bot-Spiel ----------
  {
    const host = await post('/api/tables', { name: 'Host', playerCount: 3, rounds: 5, mode: 'basis' });
    await post(`/api/tables/${host.tableId}/action`, { token: host.token, type: 'start' });
    let v = await post(`/api/tables/${host.tableId}/action`, { token: host.token, type: 'pause', paused: true });
    assert.strictEqual(v.paused, true, 'Bot-Spiel pausiert');
    v = await post(`/api/tables/${host.tableId}/action`, { token: host.token, type: 'pause', paused: false });
    assert.strictEqual(v.paused, false, 'Auslöser setzt fort');
    console.log('OK Pause: im Bot-Spiel pausieren und fortsetzen');
  }

  // ---------- Pause: mit echtem Mitspieler verboten; Fortsetzen nur durch Auslöser ----------
  {
    const host = await post('/api/tables', { name: 'Host', playerCount: 3, rounds: 5, mode: 'basis' });
    const guest = await post(`/api/tables/${host.tableId}/join`, { name: 'Gast' });
    await post(`/api/tables/${host.tableId}/action`, { token: guest.token, type: 'ready', ready: true });
    await post(`/api/tables/${host.tableId}/action`, { token: host.token, type: 'start' });
    const r = await postRaw(`/api/tables/${host.tableId}/action`, { token: host.token, type: 'pause', paused: true });
    assert.ok(!r.ok && /nur in Spielen gegen Bots/.test(r.data.error), 'Pause mit Mitspieler abgelehnt: ' + JSON.stringify(r.data));
    // Auslöser-Regel isoliert prüfen: Pause-Zustand direkt setzen
    // (auslösen geht mit Mitspieler ja nicht), Gast darf NICHT fortsetzen.
    const t = tables.get(host.tableId);
    t.paused = true; t.pausedBy = 0; t._pausedAt = Date.now();
    const r2 = await postRaw(`/api/tables/${host.tableId}/action`, { token: guest.token, type: 'pause', paused: false });
    assert.ok(!r2.ok && /kann die Pause beenden/.test(r2.data.error), 'Gast darf Pause nicht beenden: ' + JSON.stringify(r2.data));
    const v = await post(`/api/tables/${host.tableId}/action`, { token: host.token, type: 'pause', paused: false });
    assert.strictEqual(v.paused, false, 'Auslöser setzt fort');
    console.log('OK Pause: mit Mitspieler verboten, Fortsetzen nur durch Auslöser');
  }

  // ---------- Revanche: reines Bot-Spiel startet sofort ----------
  {
    const host = await post('/api/tables', { name: 'Host', playerCount: 4, rounds: 5, mode: 'dennis', difficulty: 'bannkreis' });
    await post(`/api/tables/${host.tableId}/action`, { token: host.token, type: 'start' });
    forceEnd(host.tableId);
    const r = await post(`/api/tables/${host.tableId}/action`, { token: host.token, type: 'rematch' });
    assert.ok(r.rematch && r.rematch.tableId && r.rematch.tableId !== host.tableId, 'Revanche liefert neuen Tisch: ' + JSON.stringify(r).slice(0, 200));
    const nv = await get(`/api/tables/${r.rematch.tableId}?token=${r.rematch.token}`);
    assert.notStrictEqual(nv.phase, 'lobby', 'neues Spiel läuft direkt, Phase: ' + nv.phase);
    assert.notStrictEqual(nv.phase, 'gameEnd', 'neues Spiel läuft direkt, Phase: ' + nv.phase);
    assert.strictEqual(nv.mode, 'dennis', 'gleiches Pack');
    assert.strictEqual(nv.playerCount, 4, 'gleiche Spielerzahl');
    assert.strictEqual(nv.totalRounds, 5, 'gleiche Rundenzahl');
    console.log('OK Revanche: Bot-Spiel startet sofort mit denselben Einstellungen');
  }

  // ---------- Revanche-Abstimmung: Gast lehnt ab → startet ohne ihn ----------
  {
    const host = await post('/api/tables', { name: 'Host', playerCount: 3, rounds: 5, mode: 'basis' });
    const guest = await post(`/api/tables/${host.tableId}/join`, { name: 'Gast' });
    await post(`/api/tables/${host.tableId}/action`, { token: guest.token, type: 'ready', ready: true });
    await post(`/api/tables/${host.tableId}/action`, { token: host.token, type: 'start' });
    forceEnd(host.tableId);
    let v = await post(`/api/tables/${host.tableId}/action`, { token: host.token, type: 'rematch' });
    assert.ok(v.rematchVote, 'Abstimmung läuft');
    assert.deepStrictEqual(v.rematchVote.yes, [0], 'Initiator zählt als Ja');
    assert.deepStrictEqual(v.rematchVote.waiting, [1], 'Gast wird noch erwartet');
    v = await post(`/api/tables/${host.tableId}/action`, { token: guest.token, type: 'rematchVote', accept: false });
    const hv = await get(`/api/tables/${host.tableId}?token=${host.token}`);
    assert.ok(hv.myRematch && hv.myRematch.tableId, 'Host bekommt seine Revanche');
    const gv = await get(`/api/tables/${host.tableId}?token=${guest.token}`);
    assert.strictEqual(gv.myRematch, null, 'Ablehner ist nicht dabei');
    assert.strictEqual(gv.rematchGone, true, 'Ablehner sieht den Hinweis');
    const nv = await get(`/api/tables/${hv.myRematch.tableId}?token=${hv.myRematch.token}`);
    assert.notStrictEqual(nv.phase, 'lobby', 'Revanche läuft ohne den Ablehner, Phase: ' + nv.phase);
    assert.strictEqual(nv.players.filter(p => p.claimed && !p.isBot).length, 1, 'nur der Host sitzt als Mensch am neuen Tisch');
    console.log('OK Revanche-Abstimmung: Ablehnung → Start ohne ihn, Bot füllt auf');
  }

  // ---------- Revanche-Abstimmung: Gast bestätigt → beide am neuen Tisch ----------
  {
    const host = await post('/api/tables', { name: 'Host', playerCount: 3, rounds: 5, mode: 'basis' });
    const guest = await post(`/api/tables/${host.tableId}/join`, { name: 'Gast' });
    await post(`/api/tables/${host.tableId}/action`, { token: guest.token, type: 'ready', ready: true });
    await post(`/api/tables/${host.tableId}/action`, { token: host.token, type: 'start' });
    forceEnd(host.tableId);
    await post(`/api/tables/${host.tableId}/action`, { token: host.token, type: 'rematch' });
    await post(`/api/tables/${host.tableId}/action`, { token: guest.token, type: 'rematchVote', accept: true });
    const hv = await get(`/api/tables/${host.tableId}?token=${host.token}`);
    const gv = await get(`/api/tables/${host.tableId}?token=${guest.token}`);
    assert.ok(hv.myRematch && gv.myRematch, 'beide bekommen die Revanche');
    assert.strictEqual(hv.myRematch.tableId, gv.myRematch.tableId, 'beide am selben neuen Tisch');
    const nv = await get(`/api/tables/${hv.myRematch.tableId}?token=${gv.myRematch.token}`);
    assert.strictEqual(nv.mySeat, gv.myRematch.seat, 'Gast sitzt am neuen Tisch');
    assert.strictEqual(nv.players.filter(p => p.claimed && !p.isBot).length, 2, 'zwei Menschen am neuen Tisch');
    assert.notStrictEqual(nv.phase, 'lobby', 'Revanche läuft direkt, Phase: ' + nv.phase);
    console.log('OK Revanche-Abstimmung: Bestätigung → beide direkt im neuen Spiel');
  }

  // ---------- Revanche-Abstimmung: Timeout → startet mit den Bestätigten ----------
  {
    const host = await post('/api/tables', { name: 'Host', playerCount: 3, rounds: 5, mode: 'basis' });
    const guest = await post(`/api/tables/${host.tableId}/join`, { name: 'Gast' });
    await post(`/api/tables/${host.tableId}/action`, { token: guest.token, type: 'ready', ready: true });
    await post(`/api/tables/${host.tableId}/action`, { token: host.token, type: 'start' });
    forceEnd(host.tableId);
    await post(`/api/tables/${host.tableId}/action`, { token: host.token, type: 'rematch' });
    // Gast meldet sich nicht; Abstimmung läuft nach 1,5 s ab, der
    // 1-s-Wachhund löst sie auf.
    let hv = null;
    for (let i = 0; i < 20; i++) {
      await sleep(400);
      hv = await get(`/api/tables/${host.tableId}?token=${host.token}`);
      if (hv.myRematch) break;
    }
    assert.ok(hv && hv.myRematch, 'Timeout: Revanche startet auch ohne Rückmeldung');
    const gv = await get(`/api/tables/${host.tableId}?token=${guest.token}`);
    assert.strictEqual(gv.rematchGone, true, 'Schweigsamer Gast ist nicht dabei');
    console.log('OK Revanche-Abstimmung: Timeout → Start ohne den Schweigsamen');
  }

  // ---------- Zug-Uhr: nur mit Menschen; Ablauf → Kick-Abstimmung ----------
  {
    // Reines Bot-Spiel: keine Uhr im View.
    const solo = await post('/api/tables', { name: 'Solo', playerCount: 3, rounds: 5, mode: 'basis' });
    await post(`/api/tables/${solo.tableId}/action`, { token: solo.token, type: 'start' });
    const sv = await get(`/api/tables/${solo.tableId}?token=${solo.token}`);
    assert.strictEqual(sv.turnClock, null, 'keine Zug-Uhr im reinen Bot-Spiel');

    // Zwei Menschen: Uhr läuft (90 s sind die Vorgabe, hier per Env
    // verkürzt). Nach Ablauf öffnet sich die Kick-Abstimmung; läuft
    // auch sie ohne Mehrheit ab, bleibt der Spieler, es gibt EINEN
    // Auto-Zug + Vermerk (siehe auch test/clock.test.js).
    const host = await post('/api/tables', { name: 'Host', playerCount: 3, rounds: 5, mode: 'basis' });
    const guest = await post(`/api/tables/${host.tableId}/join`, { name: 'Gast' });
    await post(`/api/tables/${host.tableId}/action`, { token: guest.token, type: 'ready', ready: true });
    await post(`/api/tables/${host.tableId}/action`, { token: host.token, type: 'start' });
    let sawClock = false, sawVote = false, note = null;
    for (let i = 0; i < 40 && !note; i++) {
      // Beide pollen, damit keiner als offline gilt (Uhr friert sonst ein).
      const v = await get(`/api/tables/${host.tableId}?token=${host.token}`);
      await get(`/api/tables/${host.tableId}?token=${guest.token}`);
      if (v.turnClock) {
        sawClock = true;
        assert.ok(v.turnClock.limit >= 1 && v.turnClock.deadline > Date.now() - 5000, 'Uhr zeigt Frist');
      }
      if (v.kickVote) sawVote = true;
      if (v.timeoutNote) note = v.timeoutNote;
      if (!note) await sleep(400);
    }
    assert.ok(sawClock, 'Zug-Uhr wird in Spielen mit Menschen angezeigt');
    assert.ok(sawVote, 'Nach Ablauf öffnet sich die Kick-Abstimmung');
    assert.ok(note && /bleibt im Spiel/.test(note.text || ''), 'Abstimmungs-Vermerk fehlt: ' + JSON.stringify(note));
    console.log('OK Zug-Uhr: nur mit Menschen, Ablauf → Kick-Abstimmung → Auto-Zug mit Vermerk');
  }

  server.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
