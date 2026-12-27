'use strict';
const $ = s => document.querySelector(s);
const app = $('#app');
let CARDS = {};
const SUIT_LABEL = { rot:'Rot', blau:'Blau', gruen:'Grün', gelb:'Gelb' };
let tableId = new URLSearchParams(location.search).get('t');
let token = tableId ? localStorage.getItem('wiz-token-' + tableId) : null;
let state = null, pollTimer = null, shownEvents = new Set(), toastQueue = [], toastBusy = false;
let lastVersion = -1;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cardImg = id => `/cards/${id}.webp`;
function cardLabel(id) {
  const c = CARDS[id]; if (!c) return id;
  if (c.kind === 'suit') return `${SUIT_LABEL[c.suit]} ${c.value} (${c.name})`;
  if (c.kind === 'narr' || c.kind === 'zauberer') return `${c.name} ${SUIT_LABEL[c.suit]}`;
  return c.name;
}
async function api(path, opts) {
  const r = await fetch(path, opts);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Fehler');
  return d;
}
const post = (path, body) => api(path, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) });
function showErr(e) { const el = $('#err'); if (el) el.textContent = e.message; else alert(e.message); }

// ---------- Startseite ----------
function home() {
  clearInterval(pollTimer);
  app.innerHTML = `
    <h1>Wizard mit Jochen</h1>
    <div class="sub">Dunkles Stichspiel mit Dennis' Sonderkarten</div>
    <img class="card-back-hero" src="/cards/rueckseite.webp" alt="">
    <div class="panel">
      <label>Dein Name</label>
      <input id="name" value="${esc(localStorage.getItem('wiz-name') || 'Dennis')}" maxlength="20">
      <label>Spielerzahl (Bots füllen auf)</label>
      <select id="pcount">${[3,4,5,6].map(n=>`<option ${n===4?'selected':''}>${n}</option>`).join('')}</select>
      <label>Spieldauer</label>
      <select id="rounds">
        <option value="0">Volles Spiel (Runden nach Spielerzahl)</option>
        <option value="8">Kurz: 8 Runden</option>
        <option value="12">Mittel: 12 Runden</option>
      </select>
      <button class="btn" id="create">Tisch decken</button>
      <div class="err" id="err"></div>
    </div>
    <button class="btn secondary" id="rules">Regeln angucken</button>`;
  $('#create').onclick = async () => {
    try {
      const name = $('#name').value.trim() || 'Dennis';
      localStorage.setItem('wiz-name', name);
      const d = await post('/api/tables', { name, playerCount:+$('#pcount').value, rounds:+$('#rounds').value });
      tableId = d.tableId; token = d.token;
      localStorage.setItem('wiz-token-' + tableId, token);
      history.replaceState(null, '', '/?t=' + tableId);
      startPolling();
    } catch (e) { showErr(e); }
  };
  $('#rules').onclick = showRules;
}
function showRules() {
  modal(`<h2>Regeln kurz &amp; knapp</h2>
  <p style="text-align:left">Ansagen, wie viele Stiche du machst. Richtig: 20 Punkte + 10 pro Stich. Falsch: −10 pro Stich daneben.</p>
  <p style="text-align:left"><b>+1/−1-Regel:</b> Die Ansagen dürfen nicht genau aufgehen, der Letzte muss ausweichen. <b>Runde 1:</b> kein Trumpf, Karte an der Stirn – du siehst nur die anderen.</p>
  <p style="text-align:left"><b>Sonderkarten:</b> Drache schlägt alles, Fee verliert gegen alles, Bombe sprengt den Stich, Werwolf tauscht mit der Trumpfkarte, Jongleur 7½ (danach Karte nach links geben), Wolke 9½ (Ansage ±1), Gestaltenwandler als Zauberer oder Narr, Bannkreis ist die 3 in Trumpf und zerstört alle Sonderkarten und Zauberer, Umkehr lässt den ersten Narren alles gewinnen, Farbwechsel ändert den Trumpf, Nebel lässt den Stich liegen (nächster Gewinner bekommt beide), Dieb ist die 7 in Trumpf und tauscht eine Karte mit einem Mitspieler.</p>
  <button class="btn" onclick="closeModal()">Alles klar</button>`);
}
function modal(html) { const m = $('#modal'); m.innerHTML = `<div class="modal-box">${html}</div>`; m.classList.remove('hidden'); }
window.closeModal = () => $('#modal').classList.add('hidden');
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });

// ---------- Polling / Ansagen ----------
function startPolling() {
  clearInterval(pollTimer);
  const tick = async () => {
    try {
      const s = await api(`/api/tables/${tableId}?token=${token || ''}`);
      for (const ev of s.events) if (!shownEvents.has(ev.id)) { shownEvents.add(ev.id); toastQueue.push(ev); }
      if (s.version !== lastVersion) { lastVersion = s.version; state = s; render(); }
      else state = s;
      pumpToast();
    } catch (e) {
      if (/nicht gefunden/.test(e.message)) { clearInterval(pollTimer); tableId = null; home(); }
    }
  };
  tick(); pollTimer = setInterval(tick, 900);
}
function pumpToast() {
  if (toastBusy || !toastQueue.length) return;
  const ev = toastQueue.shift(); toastBusy = true;
  const t = $('#toast');
  t.innerHTML = `${ev.cardId ? `<img src="${cardImg(ev.cardId)}" alt="">` : ''}<div class="ttext">${esc(ev.text)}</div>`;
  t.classList.remove('hidden');
  const done = () => { t.classList.add('hidden'); toastBusy = false; pumpToast(); };
  const timer = setTimeout(done, ev.duration || 5400);
  t.onclick = () => { clearTimeout(timer); done(); };
}
async function act(body) {
  try { state = await post(`/api/tables/${tableId}/action`, { token, ...body }); lastVersion = state.version; render(); }
  catch (e) { showErr(e); }
}

// ---------- Ansichten ----------
function inviteLink() { return location.origin + '/?t=' + tableId; }
function shareBlock() {
  const link = inviteLink();
  const text = encodeURIComponent('Spiel mit mir Wizard! Einfach Link öffnen, Name eingeben, Platz nehmen: ' + link);
  return `<div class="panel"><h3 style="margin:4px 0;color:#d8b96a">Mitspieler einladen</h3>
    <p>Link teilen oder QR-Code scannen lassen – sie treten direkt bei.</p>
    <div class="share-row">
      <button data-share="https://wa.me/?text=${text}">WhatsApp</button>
      <button id="share-native">Instagram / Teilen</button>
      <button data-share="mailto:?subject=${encodeURIComponent('Wizard mit Jochen')}&body=${text}">E-Mail</button>
      <button id="copy-link">Link kopieren</button>
    </div>
    <img id="qr" src="/api/qr?text=${encodeURIComponent(link)}" alt="QR-Code" onerror="this.style.display='none'">
    <div style="word-break:break-all;font-size:14px;color:#b8a888">${esc(link)}</div></div>`;
}
function bindShare() {
  document.querySelectorAll('[data-share]').forEach(b => b.onclick = () => window.open(b.dataset.share, '_blank'));
  const cp = $('#copy-link'); if (cp) cp.onclick = async () => { await navigator.clipboard.writeText(inviteLink()); cp.textContent = 'Kopiert!'; };
  const nat = $('#share-native'); if (nat) nat.onclick = async () => {
    if (navigator.share) await navigator.share({ title:'Wizard mit Jochen', text:'Spiel mit mir Wizard!', url:inviteLink() }).catch(()=>{});
    else { await navigator.clipboard.writeText(inviteLink()); nat.textContent = 'Link kopiert!'; }
  };
}
function dots(p) {
  if (p.bid === null) return '';
  let h = '';
  for (let i = 0; i < p.bid; i++) h += `<span class="dot ${i < p.tricks ? 'made' : ''}"></span>`;
  for (let i = p.bid; i < p.tricks; i++) h += `<span class="dot over"></span>`;
  return `<div class="dots">${h}</div>`;
}
function playerBox(p) {
  const turn = state.current === p.seat && ['bidding','playing'].includes(state.phase);
  return `<div class="player ${turn?'turn':''}">
    <div class="pname">${esc(p.name)} <span class="pscore">${p.score}</span></div>
    <div class="pbid">${p.bid===null?'Ansage –':'Ansage '+p.bid} · Karten ${p.handCount}</div>
    ${dots(p)}
    ${state.dealer===p.seat?'<span class="chip">🂠 GEBER</span>':''}
    ${state.leader===p.seat && state.phase!=='lobby'?'<span class="chip">▶ START</span>':''}
    ${p.isBot?'<span class="chip">BOT</span>':''}
  </div>`;
}
function render() {
  if (!state) return;
  if (state.mySeat === null) return renderJoin();
  if (state.phase === 'lobby') return renderLobby();
  renderGame();
}
function renderJoin() {
  const seats = state.players.map(p => p.name).join(' · ');
  app.innerHTML = `<h1>Der Wizard-Tisch</h1>
    <div class="sub">${state.playerCount} Spieler, ${state.totalRounds} Runden.<br>Am Tisch: ${esc(seats)}</div>
    <img class="card-back-hero" src="/cards/rueckseite.webp" alt="">
    <div class="panel"><label>Dein Name</label>
      <input id="name" value="${esc(localStorage.getItem('wiz-name') || '')}" placeholder="Name eingeben" maxlength="20">
      <button class="btn" id="join">Platz nehmen</button>
      <div class="err" id="err"></div></div>
    <button class="btn secondary" id="rules">Regeln angucken</button>`;
  $('#rules').onclick = showRules;
  $('#join').onclick = async () => {
    try {
      const name = $('#name').value.trim() || 'Spieler';
      localStorage.setItem('wiz-name', name);
      const d = await post(`/api/tables/${tableId}/join`, { name });
      token = d.token; localStorage.setItem('wiz-token-' + tableId, token);
      lastVersion = -1; startPolling();
    } catch (e) { showErr(e); }
  };
}
function renderLobby() {
  const humans = state.players.filter(p=>p.claimed && !p.isBot).length;
  app.innerHTML = `<h1>Der Wizard-Tisch</h1>
    <div class="sub">${humans} von ${state.playerCount} Plätzen mit Menschen besetzt · ${state.totalRounds} Runden</div>
    <div class="players">${state.players.map(playerBox).join('')}</div>
    ${shareBlock()}
    ${state.mySeat===0
      ? `<button class="btn" id="start">Spiel starten (Bots füllen auf)</button>`
      : `<div class="status">Warte, bis der Gastgeber startet …</div>`}
    <div class="err" id="err"></div>`;
  bindShare();
  const st = $('#start'); if (st) st.onclick = () => act({ type:'start' });
}
function statusText() {
  const me = state.mySeat, cur = state.players[state.current];
  switch (state.phase) {
    case 'trumpChoice': return state.pending.seat===me ? 'Du bestimmst den Trumpf!' : `${state.players[state.pending.seat].name} bestimmt den Trumpf …`;
    case 'bidding': return state.current===me ? 'Wie viele Stiche machst du?' : `${cur.name} sagt an …`;
    case 'playing': return state.current===me ? 'Du bist dran – Karte antippen!' : `${cur.name} legt …`;
    case 'diebChoice': return state.pending.seat===me ? 'Dieb! Mit wem tauschst du?' : `${state.players[state.pending.seat].name} tauscht eine Karte …`;
    case 'wolkeChoice': return state.pending.seat===me ? 'Wolke! Ansage ändern?' : `${state.players[state.pending.seat].name} ändert die Ansage …`;
    case 'jongleurPass': return 'Jongleur! Jeder gibt eine Karte nach links.';
    case 'trickEnd': return 'Stich fertig.';
    case 'roundEnd': return `Runde ${state.round} fertig!`;
    case 'gameEnd': return 'Spiel vorbei!';
    default: return '';
  }
}
function renderGame() {
  const me = state.players[state.mySeat];
  const bidsSum = state.players.reduce((s,p)=>s+(p.bid||0),0);
  const forehead = state.round===1 && ['bidding','trumpChoice'].includes(state.phase);
  let html = `<div class="topbar">
    <div class="roundbox">Runde ${state.round}/${state.totalRounds}<br>
      <span class="ansagen ${bidsSum>state.round?'over':''}">Ansagen ${bidsSum} von ${state.round}</span></div>
    <div class="trumpbox">${state.trumpCard?`<img src="${cardImg(state.trumpCard)}" alt="">`:''}
      <span>${state.trump?'Trumpf '+SUIT_LABEL[state.trump]:'Kein Trumpf'}</span></div>
    <button class="iconbtn" id="scores" title="Punkte">🏆</button>
    <button class="iconbtn" id="lasttrick" title="Letzter Stich">🂡</button>
    <button class="iconbtn" id="rules" title="Regeln">📖</button>
  </div>
  <div class="players">${state.players.filter(p=>p.seat!==state.mySeat).map(playerBox).join('')}</div>
  <div class="table">`;
  if (forehead) {
    html += `<div style="color:#e6c877;margin-bottom:8px">Stirn-Karten: Deine Karte klebt an der Stirn – du siehst nur die anderen.</div>
      <div class="forehead">${state.players.filter(p=>p.seat!==state.mySeat).map(p=>
        `<div class="slot">${p.hand.map(id=>`<img src="${cardImg(id)}" alt="">`).join('')}<div class="who">${esc(p.name)}: ${p.hand.map(cardLabel).join(', ')}</div></div>`).join('')}
      </div>`;
  } else if (state.trick.length) {
    html += `<div class="trick">${state.trick.map(play=>`
      <div class="slot ${state.lastTrick && state.phase==='trickEnd' && state.lastTrick.winner===play.seat?'winner':''}">
        <img src="${cardImg(play.cardId)}" alt="">
        <div class="who">${esc(state.players[play.seat].name)}${play.choice&&SUIT_LABEL[play.choice]?' · '+SUIT_LABEL[play.choice]:''}${play.choice==='zauberer'?' · Zauberer':play.choice==='narr'?' · Narr':''}</div>
      </div>`).join('')}</div>`;
  } else {
    html += `<div style="color:#b8a888;padding:30px 0">${state.pot?`🌫 Nebel-Pott: ${state.pot} Stich(e) liegen im Nebel`:'Der Tisch ist leer.'}</div>`;
  }
  html += `</div><div class="status">${esc(statusText())}</div><div class="err" id="err"></div>`;
  // Aktionen
  if (state.phase==='trumpChoice' && state.pending.seat===state.mySeat) {
    html += `<div class="choice-row">${Object.keys(SUIT_LABEL).map(s=>`<button class="suit-${s}" data-trump="${s}">Trumpf ${SUIT_LABEL[s]}</button>`).join('')}</div>`;
  }
  if (state.phase==='bidding' && state.current===state.mySeat) {
    html += `<div class="bidrow">${Array.from({length:state.round+1},(_,n)=>
      `<button class="bidbtn" data-bid="${n}" ${n===state.forbiddenBid?'disabled title="Geht genau auf – verboten"':''}>${n}</button>`).join('')}</div>`;
  }
  if (state.phase==='wolkeChoice' && state.pending.seat===state.mySeat) {
    html += `<div class="choice-row"><button class="suit-gruen" id="wolke-plus">Ansage +1</button>
      <button class="suit-rot" id="wolke-minus">Ansage −1</button></div>`;
  }
  if (state.phase==='diebChoice' && state.pending.seat===state.mySeat) {
    html += `<div class="panel">Erst Mitspieler wählen, dann die Karte antippen, die du abgibst.
      <div class="choice-row">${state.players.filter(p=>p.seat!==state.mySeat&&p.handCount>0).map(p=>
        `<button class="suit-blau" data-dieb-target="${p.seat}">${esc(p.name)}</button>`).join('')}</div></div>`;
  }
  if (state.phase==='trickEnd') html += `<button class="btn secondary" id="collect">Weiter</button>`;
  if (state.phase==='roundEnd') html += scoreTable() + `<button class="btn" id="next">Nächste Runde</button>`;
  if (state.phase==='gameEnd') html += scoreTable() + `<button class="btn" id="again">Neuer Tisch</button>`;
  // Eigene Hand
  html += `<div class="mybar">${esc(me.name)} · Ansage ${me.bid??'–'} · ${me.score} Pkt ${dots(me)}</div>`;
  if (forehead) {
    html += `<div style="text-align:center;margin-top:10px"><img src="/cards/rueckseite.webp" style="width:130px;border-radius:9px;border:2px solid #8a713f">
      <div style="color:#e6c877">Deine Stirn-Karte</div></div>`;
  } else {
    html += `<div class="hand">${me.hand.map(id=>`
      <button class="hcard ${state.legal.includes(id)?'legal':''}" data-card="${id}">
        <img src="${cardImg(id)}" alt="${esc(cardLabel(id))}">
        ${me.newCardId===id?'<span class="newbadge">NEU</span>':''}
      </button>`).join('')}</div>`;
  }
  app.innerHTML = html;
  bindGame();
}
function scoreTable() {
  const rows = [...state.players].sort((a,b)=>b.score-a.score);
  return `<div class="panel"><h3 style="color:#d8b96a;margin:4px 0">Punkte</h3>
    <table class="scores"><tr><th>Spieler</th><th>Ansage</th><th>Stiche</th><th>Punkte</th></tr>
    ${rows.map(p=>`<tr><td>${esc(p.name)}</td><td>${p.bid??'–'}</td><td>${p.tricks}</td><td><b>${p.score}</b></td></tr>`).join('')}
    </table></div>`;
}
let diebTarget = null;
function bindGame() {
  $('#rules').onclick = showRules;
  $('#scores').onclick = () => modal(scoreTable() + '<button class="btn" onclick="closeModal()">Schließen</button>');
  $('#lasttrick').onclick = () => {
    const lt = state.lastTrick;
    if (!lt) return modal('<p>Noch kein Stich gespielt.</p><button class="btn" onclick="closeModal()">Schließen</button>');
    modal(`<h3>Letzter Stich</h3><div class="trick">${lt.plays.map(play=>`
      <div class="slot ${lt.winner===play.seat?'winner':''}"><img src="${cardImg(play.cardId)}" alt="">
      <div class="who">${esc(state.players[play.seat].name)}<br>${esc(cardLabel(play.cardId))}${lt.winner===play.seat?'<br>👑 Gewinner':''}</div></div>`).join('')}</div>
      <button class="btn" onclick="closeModal()">Schließen</button>`);
  };
  document.querySelectorAll('[data-trump]').forEach(b=>b.onclick=()=>act({type:'chooseTrump',suit:b.dataset.trump}));
  document.querySelectorAll('[data-bid]').forEach(b=>b.onclick=()=>act({type:'bid',n:+b.dataset.bid}));
  const wp=$('#wolke-plus'), wm=$('#wolke-minus');
  if (wp) wp.onclick=()=>act({type:'wolke',delta:1});
  if (wm) wm.onclick=()=>act({type:'wolke',delta:-1});
  document.querySelectorAll('[data-dieb-target]').forEach(b=>b.onclick=()=>{
    diebTarget=+b.dataset.diebTarget;
    document.querySelectorAll('[data-dieb-target]').forEach(x=>x.style.outline='');
    b.style.outline='3px solid #f2c531';
  });
  const col=$('#collect'); if (col) col.onclick=()=>act({type:'collect'});
  const nx=$('#next'); if (nx) nx.onclick=()=>act({type:'nextRound'});
  const ag=$('#again'); if (ag) ag.onclick=()=>{ tableId=null; history.replaceState(null,'','/'); home(); };
  document.querySelectorAll('[data-card]').forEach(b=>b.onclick=()=>cardZoom(b.dataset.card));
}
function cardZoom(id) {
  const c = CARDS[id];
  const canPlay = state.phase==='playing' && state.current===state.mySeat && state.legal.includes(id);
  const jongleur = state.phase==='jongleurPass' && !(state.pending.choices||[]).includes(state.mySeat);
  const dieb = state.phase==='diebChoice' && state.pending.seat===state.mySeat;
  let extra = '';
  if (canPlay && (c.special==='jongleur'||c.special==='wolke'||c.special==='farbwechsel')) {
    extra = `<p>Farbe wählen:</p><div class="choice-row">${Object.keys(SUIT_LABEL).map(s=>
      `<button class="suit-${s}" data-play-choice="${s}">${SUIT_LABEL[s]}</button>`).join('')}</div>`;
  } else if (canPlay && c.special==='gestaltenwandler') {
    extra = `<div class="choice-row"><button class="suit-blau" data-play-choice="zauberer">Als Zauberer</button>
      <button class="suit-rot" data-play-choice="narr">Als Narr</button></div>`;
  } else if (canPlay) extra = `<button class="btn" id="play-this">Diese Karte spielen</button>`;
  else if (jongleur) extra = `<button class="btn" id="pass-this">Diese Karte nach links geben</button>`;
  else if (dieb) extra = `<button class="btn" id="dieb-this">${diebTarget===null?'Erst oben Mitspieler wählen':'Diese Karte abgeben & tauschen'}</button>`;
  modal(`<img class="big" src="${cardImg(id)}" alt=""><h3>${esc(cardLabel(id))}</h3>${extra}
    <button class="btn secondary" onclick="closeModal()">Schließen</button>`);
  document.querySelectorAll('[data-play-choice]').forEach(b=>b.onclick=()=>{ closeModal(); act({type:'play',cardId:id,choice:b.dataset.playChoice}); });
  const pt=$('#play-this'); if (pt) pt.onclick=()=>{ closeModal(); act({type:'play',cardId:id}); };
  const ps=$('#pass-this'); if (ps) ps.onclick=()=>{ closeModal(); act({type:'jongleur',cardId:id}); };
  const db=$('#dieb-this'); if (db) db.onclick=()=>{
    if (diebTarget===null) { closeModal(); return; }
    closeModal(); act({type:'dieb',target:diebTarget,giveCardId:id}); diebTarget=null;
  };
}

// ---------- Start ----------
(async () => {
  CARDS = await api('/cards.json').catch(()=>({}));
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(()=>{});
  if (tableId) startPolling(); else home();
})();
