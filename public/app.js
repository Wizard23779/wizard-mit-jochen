'use strict';
const $ = s => document.querySelector(s);
const app = $('#app');
let CARDS = {};
const SUIT_LABEL = { rot:'Rot', blau:'Blau', gruen:'Grün', gelb:'Gelb' };
const SPECIALS = ['drache','fee','bombe','werwolf','jongleur','wolke','gestaltenwandler','bannkreis','umkehr','farbwechsel','nebel','dieb','fluchweberin','bluttrinker'];
const SPECIAL_LABEL = { drache:'Weltenfresser', fee:'Irrlicht', bombe:'Riss', werwolf:'Mondbestie', jongleur:'Klingentänzer', wolke:'Sturmwirbel', gestaltenwandler:'Doppelgänger', bannkreis:'Bannkreis', umkehr:'Umkehr', farbwechsel:'Farbwechsel', nebel:'Nebel', dieb:'Dieb', fluchweberin:'Fluchweberin', bluttrinker:'Bluttrinker' };
const MODES = {
  basis: { label:'Grunddeck', desc:'60 Karten · nur Magier & Gaukler', specials:[] },
  jubilaeum: { label:'Schattenpakt', desc:'67 Karten · 7 Sonderkarten', specials:SPECIALS.slice(0,7) },
  dennis: { label:'Das Große Ritual', desc:'72 Karten · 12 Sonderkarten', specials:SPECIALS.slice(0,12) },
  custom: { label:'Eigene Mischung', desc:'Sonderkarten selbst an-/abwählen', specials:null },
};
let tableId = new URLSearchParams(location.search).get('t');
let token = tableId ? localStorage.getItem('wiz-token-' + tableId) : null;
// Wiedereinstieg: Platz merken, damit man auch ohne Einladungslink
// (Tab zu, Handy gesperrt, App neu geöffnet, Browser-Zurück) an den
// eigenen Tisch zurückkommt. Früher lag der Token nur unter der Tisch-ID
// und war ohne ?t= in der URL unerreichbar -> man flog raus und kam
// nicht zurück, obwohl der Platz auf dem Server noch da war.
function saveSeat(id, tok) {
  if (!id || !tok) return;
  try {
    localStorage.setItem('wiz-token-' + id, tok);
    localStorage.setItem('wiz-last-table', JSON.stringify({ tableId:id, token:tok, savedAt:Date.now() }));
  } catch {}
  seatGoneClear(id); // Kontakt steht wieder: 404-Neustart-Markierung weg
}
// Erster 404 für einen gespeicherten Platz: Zeitpunkt merken, damit ein
// einzelner 404 im Server-Neustart-Fenster (Render wacht auf, neue
// Instanz lädt den Stand noch) den Platz nicht sofort endgültig löscht.
// Die „weg“-Entscheidung selbst trifft heute die Wiedereinstiegs-Suche
// mit ihrer eigenen absoluten Frist ab Suchbeginn (siehe
// rejoinAttempt/pollGoneDecision weiter unten); die Markierung bleibt
// als Buchhaltung am Platz erhalten (saveSeat räumt sie weg).
function seatGoneMark(id) {
  try {
    const k = 'wiz-seat-404-' + id;
    const v = +localStorage.getItem(k) || 0;
    if (v) return v;
    localStorage.setItem(k, String(Date.now()));
  } catch {}
  return Date.now();
}
function seatGoneClear(id) {
  try { localStorage.removeItem('wiz-seat-404-' + id); } catch {}
}
function clearSeat(id) {
  try {
    if (id) localStorage.removeItem('wiz-token-' + id);
    const last = JSON.parse(localStorage.getItem('wiz-last-table') || 'null');
    if (!id || (last && last.tableId === id)) localStorage.removeItem('wiz-last-table');
  } catch {}
}
function savedSeats() {
  // Kandidaten: letzter Tisch zuerst, danach alte wiz-token-* Einträge
  // (Migration: wer schon einen Platz hat, findet ihn auch ohne Zeiger).
  const out = [], seen = new Set();
  try {
    const last = JSON.parse(localStorage.getItem('wiz-last-table') || 'null');
    if (last && last.tableId && last.token) { out.push(last); seen.add(last.tableId); }
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('wiz-token-')) {
        const id = k.slice('wiz-token-'.length), tok = localStorage.getItem(k);
        if (id && tok && !seen.has(id)) { out.push({ tableId:id, token:tok }); seen.add(id); }
      }
    }
  } catch {}
  return out;
}
let tableGoneHint = false; // Hinweis, wenn das gespeicherte Spiel weg ist
// Server-Neustart/Deploy (Render Free) liefert kurz 404/Fehler, obwohl das
// Spiel gleich wieder da sein kann (Server stellt es aus der Sicherung
// wieder her). Darum erst nach Gnadenfrist aufgeben, nicht beim 1. Fehler.
// Die Frist ist ABSOLUT: Sie läuft ab dem ersten fehlgeschlagenen
// Kontakt (erster 404 im Polling bzw. Start der Menü-Wiedereinstiegs-
// Suche) und wird durch Wiederholungen/Hart-Resets NICHT neu gestartet
// – 90 s decken die Server-Aufwachzeit ab, danach gibt es ein
// eindeutiges Ergebnis (drin oder „Spiel ist nicht mehr da“).
const GONE_GRACE_MS = 90000;
function pollGoneDecision(firstGoneAt, now) {
  return now - firstGoneAt >= GONE_GRACE_MS ? 'gone' : 'wait';
}
let pollGoneSince = null;

let pollInFlight = false; // kein Stapel überlappender Polling-Abrufe
let pollOwner = 0; // Besitzer der Polling-Sperre (Reconnect übernimmt)
let state = null, pollTimer = null, shownEvents = new Set(), toastQueue = [], toastBusy = false, toastTimer = null;
let lastVersion = -1, eventsReady = false, currentToast = null;
// Polling-Antworten können sich überholen (langsames Netz/Server-Start):
// Eine ältere Antwort darf den Bildschirm nie kurz auf einen früheren
// Stand zurückwerfen (sah aus wie „Spiel startet im Menü kurz neu“).
let pollSeq = 0;
function shouldApplyPoll(seq, latestSeq, version, appliedVersion) {
  return seq === latestSeq && version >= appliedVersion;
}
// Server-Neustart/-Wiederherstellung (Render): Der Tisch kommt aus
// einer etwas älteren Sicherung zurück, seine Version ist kleiner als
// die zuletzt gesehene. Früher verwarf der Client dann JEDE Antwort
// für immer – das Spiel fror trotz intakter Verbindung ein. Darum:
// 'resync' = einmal sauber neu synchronisieren (Version zurücksetzen,
// Ansagen nicht nachholen), danach gilt wieder der Server-Stand.
function pollVersionAction(serverVersion, appliedVersion) {
  return serverVersion >= appliedVersion ? 'apply' : 'resync';
}
let modalOpen = false; // für Handy-Zurück: erst Dialog schließen, nicht Spiel verlassen
const CARD_INFO = {
  zauberer:'Magier: gewinnt fast jeden Stich. Nur ein früher gespielter Magier oder der Weltenfresser schlägt ihn.',
  narr:'Gaukler: verliert fast jeden Stich – nur wenn alle Gaukler spielen, gewinnt der erste. Ausnahme Umkehr: Dann sticht der erste Gaukler alles.',
  drache:'Weltenfresser: höchste Karte, schlägt sogar Magier. Nur das Irrlicht schlägt ihn.',
  fee:'Irrlicht: niedrigste Karte, verliert alles – außer gegen den Weltenfresser, den es schlägt.',
  bombe:'Riss: reißt den Stich ins Nichts, niemand bekommt ihn.',
  werwolf:'Mondbestie: tauscht zu Rundenbeginn mit der Trumpfkarte, Besitzer bestimmt den Trumpf.',
  jongleur:'Klingentänzer: Wert 7½, Farbe beim Spielen wählen. Danach gibt jeder eine Karte nach links.',
  wolke:'Sturmwirbel: Wert 9½, Farbe beim Spielen wählen. Wer den Stich mit dem Sturmwirbel gewinnt, muss seine Ansage um 1 ändern.',
  gestaltenwandler:'Doppelgänger: beim Spielen als Magier oder Gaukler ansagen.',
  bannkreis:'Bannkreis: zählt als 3 in Trumpf, ohne Trumpf als 3 in der aufgespielten Farbe; spielst du ihn ohne Trumpf als erste Karte, wählst du selbst die Farbe, in der er als 3 zählt. Zerstört alle Magier und alle anderen Sonderkarten im Stich – auch den Farbwechsel.',
  umkehr:'Umkehr: der erste Gaukler im Stich gewinnt alles.',
  farbwechsel:'Farbwechsel: neue Trumpffarbe bestimmen (nicht die aktuelle Trumpffarbe), gilt sofort und rückwirkend.',
  nebel:'Nebel: der Stich bleibt liegen, wer den nächsten gewinnt, bekommt beide.',
  dieb:'Dieb: zählt als 7 in Trumpf, ohne Trumpf als 7 in der aufgespielten Farbe, dazu eine Handkarte mit einem Mitspieler tauschen.',
  fluchweberin:'Fluchweberin: verflucht den Stich – die niedrigste Zahlenkarte gewinnt (Magier/Weltenfresser bleiben unberührt).',
  bluttrinker:'Bluttrinker: zählt als 8 in Trumpf, ohne Trumpf als 8 in der aufgespielten Farbe. Gewinnt ein anderer den Stich, saugt er ihm einen Stich ab – aber nur, wenn der Gewinner schon einen Stich hat.',
};
function cardInfo(id) {
  const c = CARDS[id]; if (!c) return '';
  if (c.kind === 'suit') return `Zahlenkarte ${SUIT_LABEL[c.suit]} ${c.value}. Trumpf schlägt andere Farben, sonst zählt die höchste Karte der ausgespielten Farbe.`;
  return CARD_INFO[c.special || c.kind] || '';
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Umbenannte Sonderkarten haben neue Bilddateien (neue Namen im Motiv),
// damit der Cache die alten Bilder nicht weiter ausliefert.
const CARD_IMG_RENAMED = { 'sonder-drache':'sonder-drache-v3', 'sonder-fee':'sonder-fee-v2',
  'sonder-bombe':'sonder-bombe-v3', 'sonder-werwolf':'sonder-werwolf-v2',
  'sonder-jongleur':'sonder-jongleur-v2', 'sonder-wolke':'sonder-wolke-v2',
  'sonder-gestaltenwandler':'sonder-gestaltenwandler-v3',
  'sonder-bluttrinker':'sonder-bluttrinker-v2', 'sonder-fluchweberin':'sonder-fluchweberin-v2' };
const cardImg = id => `/cards/${CARD_IMG_RENAMED[id] || id.replace(/-narr$/,'-gaukler').replace(/-zauberer$/,'-magier')}.webp`;
// Einfarben-Fluch: Nur der Zahlenwert zählt – Zahlenkarten werden deshalb
// grau gezeigt (Graustufen-Filter), damit keine Farbe mehr zu sehen ist.
// Magier, Gaukler und Sonderkarten behalten ihre Farben und Wirkung.
const isNumberCard = id => { const c = CARDS[id]; return !!c && c.kind === 'suit'; };
function grayCardCls(id) {
  return (typeof state !== 'undefined' && state && state.einfarbig && isNumberCard(id)) ? ' gray-card' : '';
}
function cardLabel(id) {
  const c = CARDS[id]; if (!c) return id;
  if (c.kind === 'suit') return `${SUIT_LABEL[c.suit]} ${c.value} (${c.name})`;
  // Gaukler/Magier ohne Farbzusatz (Dennis): nur „Gaukler“ bzw. „Magier“
  if (c.kind === 'narr' || c.kind === 'zauberer') return c.name;
  return c.name;
}
function tableLabel(id, play) {
  const c = CARDS[id]; if (!c || c.kind === 'suit') return '';
  let label = c.name; // Gaukler/Magier ohne Farbzusatz
  if (play && play.choice) {
    // Die gewählte Farbe steht NUR im Farb-Badge an der Karte – nicht
    // zusätzlich als Text hinter dem Kartennamen (Dennis: Farbe war
    // doppelt zu sehen, z. B. „Sturmwirbel Rot“ plus „Rot“-Badge).
    // Nur die Form-Wahl des Doppelgängers kommt hierher, dafür gibt
    // es kein Badge.
    if (play.choice==='zauberer') label += ' als Magier';
    else if (play.choice==='narr') label += ' als Gaukler';
  }
  return label;
}
// Hand-Sortierung (Dennis): Zahlenkarten nach Farben gruppiert,
// innerhalb der Farbe aufsteigend; die Trumpffarbe als letzte
// Farbgruppe rechts; danach Gaukler und Sonderkarten; Magier ganz
// rechts außen. Wird bei jedem Rendern frisch angewendet – dadurch
// stimmt die Ordnung nach jedem Kartenwechsel automatisch (neue
// Runde, Klingentänzer-Weitergabe, Dieb-Tausch, Mondbestie).
function sortHand(hand, trump) {
  const suitGroups = Object.keys(SUIT_LABEL).filter(s => s !== trump);
  if (trump && SUIT_LABEL[trump]) suitGroups.push(trump); // Trumpf zuletzt (rechts)
  const groupOf = id => {
    const c = CARDS[id];
    if (!c) return 99;
    if (c.kind === 'suit') return suitGroups.indexOf(c.suit);
    if (c.kind === 'narr') return 5;      // Gaukler nach den Farbgruppen
    if (c.kind === 'zauberer') return 7;  // Magier ganz rechts außen
    return 6;                             // Sonderkarten
  };
  return [...(hand || [])].sort((a, b) => {
    const ga = groupOf(a), gb = groupOf(b);
    if (ga !== gb) return ga - gb;
    const ca = CARDS[a], cb = CARDS[b];
    if (ca && cb && ca.kind === 'suit' && cb.kind === 'suit') return ca.value - cb.value;
    if (ca && cb && ca.kind === 'special' && cb.kind === 'special')
      return SPECIALS.indexOf(ca.special) - SPECIALS.indexOf(cb.special);
    return 0; // sonst stabil (ursprüngliche Reihenfolge bleibt)
  });
}
// Gewählte Farbe direkt an der Karte zeigen (Klingentänzer, Sturmwirbel,
// Farbwechsel, Bannkreis-Farbwahl): kleiner Farbkreis IN der Karte
// (unten rechts) statt eines breiten Banners (Dennis: Badge war zu groß).
function suitChoiceBadge(play) {
  if (!play || !play.choice || !SUIT_LABEL[play.choice]) return '';
  return `<span class="suit-dot suit-${play.choice}" role="img" aria-label="Farbe ${SUIT_LABEL[play.choice]}" title="Farbe: ${SUIT_LABEL[play.choice]}"></span>`;
}
function choiceSuffix(play) {
  return play && play.choice && SUIT_LABEL[play.choice] ? ` · Farbe: ${SUIT_LABEL[play.choice]}` : '';
}
// Abgeleitete Farbe für Dieb/Bluttrinker/Bannkreis ohne eigene Farbwahl:
// Sie zählen als Wert in der Trumpffarbe, ohne Trumpf in der
// aufgespielten Farbe. Liegt der Dieb als erste Karte und es gibt keinen
// Trumpf, ist er noch farblos – die erste Zahlenkarte (oder Klingentänzer/
// Sturmwirbel) danach legt die Farbe fest. Spiegel der Engine-Regeln
// (ledSuit/effectiveSuit), damit am Tisch jederzeit sichtbar ist, als
// welche Farbe die Karte gerade zählt (Dennis-Befund: Dieb ausgespielt,
// keine Farbe erkennbar).
function ledSuitOf(plays, trump, einfarbig) {
  const all = plays || [];
  // Dennis-Regel wie in der Engine: Eröffnet ein Magier den Stich
  // (auch Doppelgänger als Magier), bleibt der Stich farbfrei – keine
  // Zahlenkarte danach setzt eine Bedienfarbe.
  const first = all[0];
  if (first) {
    const fc = CARDS[first.cardId];
    if (fc && (fc.kind === 'zauberer'
      || (fc.special === 'gestaltenwandler' && first.choice === 'zauberer')))
      return null;
  }
  for (const play of all) {
    const c = CARDS[play.cardId];
    if (!c) continue;
    // Riss/Nebel sind farblos (Dennis-Regel wie in der Engine): Eine
    // angespielte Farbe bleibt auch nach einem Riss die Stichfarbe.
    if (c.special === 'bombe' || c.special === 'nebel') continue;
    if (c.kind === 'suit') return einfarbig ? (trump || 'einfarbig') : c.suit;
    if (c.special === 'jongleur' || c.special === 'wolke')
      return einfarbig ? (trump || 'einfarbig') : play.choice;
    if (c.special === 'bannkreis' || c.special === 'dieb' || c.special === 'bluttrinker') {
      if (c.special === 'bannkreis' && play.choice && SUIT_LABEL[play.choice])
        return einfarbig ? (trump || 'einfarbig') : play.choice;
      if (trump) return trump;
      if (einfarbig) return 'einfarbig';
    }
  }
  return null;
}
function derivedSuitInfo(play, plays, trump, einfarbig) {
  const c = play && CARDS[play.cardId];
  if (!c || !['dieb','bluttrinker','bannkreis'].includes(c.special)) return null;
  if (play.choice && SUIT_LABEL[play.choice]) return null; // eigene Wahl zeigt das normale Badge
  if (einfarbig) return { einfarbig:true };
  if (trump) return { suit:trump, trump:true };
  const led = ledSuitOf(plays, trump, einfarbig);
  if (led && SUIT_LABEL[led]) return { suit:led };
  return { suit:null }; // noch farblos – erste Zahlenkarte legt die Farbe fest
}
function derivedSuitBadge(play, plays, trump, einfarbig) {
  const info = derivedSuitInfo(play, plays, trump, einfarbig);
  if (!info || info.einfarbig) return '';
  if (info.suit) return `<span class="suit-dot suit-${info.suit}" role="img" aria-label="Zählt als Farbe ${SUIT_LABEL[info.suit]}${info.trump ? ' (Trumpf)' : ''}" title="Zählt als: ${SUIT_LABEL[info.suit]}${info.trump ? ' · Trumpf' : ''}"></span>`;
  return '<span class="suit-dot suit-none" role="img" aria-label="Noch keine Farbe" title="Noch keine Farbe – erste Zahlenkarte legt sie fest"></span>';
}
function derivedSuitSuffix(play, plays, trump, einfarbig) {
  const info = derivedSuitInfo(play, plays, trump, einfarbig);
  if (!info || info.einfarbig) return '';
  const val = CARDS[play.cardId].value;
  if (info.suit) return ` · zählt als ${val} in ${SUIT_LABEL[info.suit]}${info.trump ? ' (Trumpf)' : ''}`;
  return ' · noch keine Farbe – erste Zahlenkarte legt sie fest';
}
// Zoom-Attribut: abgeleitete Farbe (oder 'none' = noch farblos) für die
// Großansicht von Dieb/Bluttrinker/Bannkreis ohne eigene Farbwahl.
function derivedZoomSuit(play, plays, trump, einfarbig) {
  const info = derivedSuitInfo(play, plays, trump, einfarbig);
  if (!info || info.einfarbig) return '';
  return info.suit || 'none';
}
let pollCtrl = null; // laufender Polling-Abruf (für den aktiven Neuverbindungs-Abbruch)
let lastServerOkAt = 0; // letzte HTTP-Antwort des Servers (irgendeine) –
// Beleg „Server antwortet wieder“ für die Wiedereinstiegs-Suche: Kommt
// irgendeine Anfrage durch (auch Präsenz-/Menüdaten), ist der Server
// wach; bleibt der eigene Tisch danach bis zur Frist ein 404, ist das
// Spiel serverseitig weg.
async function api(path, opts = {}) {
  // Zeitlimit per Abbruch (Dennis-Befund „Spiel hängt“): Ohne Timeout
  // kann ein einzelner hängender Abruf – tote Verbindung ohne Abbruch-
  // Signal, Server-Kaltstart auf Render – das Polling minutenlang
  // blockieren, ohne dass je ein Fehler sichtbar wird. Mit Limit bricht
  // der Abruf ab, das Polling versucht es frisch und die Verbindungs-
  // Leiste mit dem Wiederverbinden-Knopf erscheint.
  const { poll: isPoll, timeoutMs, ...fetchOpts } = opts;
  const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 15000) : null;
  if (isPoll && ctrl) pollCtrl = ctrl;
  try {
    const r = await fetch(path, { ...fetchOpts, signal: ctrl ? ctrl.signal : undefined });
    lastServerOkAt = Date.now(); // Server hat geantwortet (egal welcher Status)
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(d.error || 'Fehler'); e.status = r.status; throw e; }
    return d;
  } catch (e) {
    if (e && e.name === 'AbortError') {
      const te = new Error('Server antwortet nicht (Zeit überschritten).');
      te.timeout = true;
      throw te;
    }
    throw e;
  } finally {
    if (timer) clearTimeout(timer);
    if (isPoll && pollCtrl === ctrl) pollCtrl = null;
  }
}
const post = (path, body) => api(path, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body), timeoutMs: 20000 });
function showErr(e) { const el = $('#err'); if (el) el.textContent = e.message; else alert(e.message); }
function modeText(s) {
  if (!s || !s.mode) return '';
  // Nur der Paketname, keine Aufzählung der enthaltenen Sonderkarten –
  // außer bei der Eigenen Mischung: Da stehen die gewählten Karten dabei.
  const list = s.mode === 'custom'
    ? (s.specials || []).map(x => SPECIAL_LABEL[x]).join(', ')
    : '';
  const bid = s.bidModeLabel ? ` · ${s.bidModeLabel}` : '';
  const pm = s.bidMode === 'offen' ? (s.plusMinus ? ' · Kein Gleichstand an' : ' · Kein Gleichstand aus') : '';
  const extra = [s.daily?'Tägliche Herausforderung':null, s.series?`Turnier Spiel ${s.series.current}/${s.series.games}`:null, s.tutorial?'Tutorial':null, s.difficultyLabel||null, s.tournament?'Schatten-Turnier':null, s.einfarbig?'Einfarben-Fluch':null,
    s.grossmagier?'Großmagier-Modus':null, s.trumpFirstRound?'Runde 1 mit Trumpf':null].filter(Boolean).join(' · ');
  const customPart = s.mode === 'custom' ? (list ? ' · ' + list : ' · keine Sonderkarten') : '';
  return `${s.modeLabel} · ${s.deckSize} Karten${customPart}${bid}${pm}${extra?' · '+extra:''}`;
}

// ---------- App installieren (PWA) ----------
let deferredInstallPrompt = null;
let appInstalled = false;
function isStandaloneApp() {
  // Installierte App erkennen: PWA standalone, iOS Home-Bildschirm oder
  // unsere APK-Hülle (setzt „ShadowtrickApp“ in den User-Agent). Alte APKs
  // ohne Marker erkennen wir am Android-WebView-Zeichen „; wv)“ im
  // User-Agent – das hat ein normaler Chrome-Browser nicht. Wer einmal
  // als installierte App erkannt wurde, bleibt es (localStorage).
  const ua = navigator.userAgent || '';
  let stored = false;
  try { stored = localStorage.getItem('wiz-installed-app') === '1'; } catch {}
  const detected = appInstalled
    || /ShadowtrickApp/.test(ua)
    || /;\s*wv\)/.test(ua) // Android WebView (alte APK ohne Marker)
    || (window.matchMedia && (matchMedia('(display-mode: standalone)').matches
        || matchMedia('(display-mode: fullscreen)').matches
        || matchMedia('(display-mode: minimal-ui)').matches))
    || navigator.standalone === true; // iPhone/iPad, vom Home-Bildschirm gestartet
  if (detected && !stored) { try { localStorage.setItem('wiz-installed-app', '1'); } catch {} }
  return detected || stored;
}
function updateInstallButton() {
  const btn = $('#install-app');
  if (!btn) return;
  // Dennis: In der installierten App gar kein Install-Button mehr,
  // der gehört nur in den Browser.
  if (isStandaloneApp()) btn.remove();
}
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); // eigenen Button im Hauptmenü anbieten statt Browser-Banner
  deferredInstallPrompt = e;
  updateInstallButton();
});
window.addEventListener('appinstalled', () => {
  appInstalled = true;
  deferredInstallPrompt = null;
  updateInstallButton();
});
function showInstallHelp() {
  const ua = navigator.userAgent || '';
  const ios = /iPhone|iPad|iPod/.test(ua);
  const steps = ios
    ? `<p><b>iPhone / iPad (Safari):</b></p>
       <p>1. Unten auf das Teilen-Symbol tippen (Quadrat mit Pfeil nach oben).</p>
       <p>2. „Zum Home-Bildschirm“ wählen.</p>
       <p>3. Oben rechts auf „Hinzufügen“ tippen – fertig, Shadowtrick liegt als App auf dem Home-Bildschirm.</p>`
    : `<p><b>Android (Chrome):</b></p>
       <p>1. Oben rechts auf das Browser-Menü ⋮ tippen.</p>
       <p>2. „App installieren“ oder „Zum Startbildschirm hinzufügen“ wählen.</p>
       <p>3. Bestätigen – fertig, Shadowtrick liegt als App auf dem Startbildschirm.</p>
       <p><b>iPhone / iPad (Safari):</b> Teilen-Symbol → „Zum Home-Bildschirm“ → „Hinzufügen“.</p>`;
  modal(`<h3>📱 App installieren</h3>
    <p>Shadowtrick als App auf den Startbildschirm legen – eigenes Symbol, ohne Browser-Leiste, Updates kommen automatisch.</p>
    <div class="install-steps">${steps}</div>
    <button class="btn" onclick="closeModal()">Alles klar</button>`);
}
async function installApp() {
  if (isStandaloneApp()) return;
  if (deferredInstallPrompt) {
    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null; // Prompt ist nur einmal verwendbar
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice && choice.outcome === 'accepted') appInstalled = true;
    } catch { /* Dialog nicht möglich -> Anleitung zeigen */ 
      showInstallHelp();
    }
    updateInstallButton();
    return;
  }
  showInstallHelp();
}

// ---------- QR-Code-Scanner (Einladungslink scannen) ----------
// Kamera + BarcodeDetector, Fallback jsQR (wird erst beim Öffnen
// nachgeladen). Gescannter Einladungslink (?t=…) führt direkt ins Spiel.
let qrStream = null, qrTimer = null, qrBusy = false;
function stopQrScanner() {
  if (qrTimer) { clearInterval(qrTimer); qrTimer = null; }
  if (qrStream) { qrStream.getTracks().forEach(t => t.stop()); qrStream = null; }
  qrBusy = false;
}
function qrTableIdFromText(text) {
  if (!text) return null;
  const raw = String(text).trim();
  try {
    const u = new URL(raw);
    const t = u.searchParams.get('t');
    if (t && /^[A-Za-z0-9_-]{4,64}$/.test(t)) return t;
  } catch { /* kein Link, evtl. nur die Tisch-ID */ }
  const m = raw.match(/[?&]t=([A-Za-z0-9_-]{4,64})/);
  if (m) return m[1];
  if (/^[A-Za-z0-9_-]{4,64}$/.test(raw)) return raw;
  return null;
}
function loadJsQr() {
  if (window.jsQR) return Promise.resolve(true);
  return new Promise(resolve => {
    const sc = document.createElement('script');
    sc.src = '/jsqr.js';
    sc.onload = () => resolve(!!window.jsQR);
    sc.onerror = () => resolve(false);
    document.head.appendChild(sc);
  });
}
async function openQrScanner() {
  modal(`<h3>📷 QR-Code scannen</h3>
    <p>Halte die Kamera auf den Einladungs-QR-Code – du landest direkt im Spiel.</p>
    <div class="qr-box"><video id="qr-video" playsinline muted></video>
    <div class="qr-frame"></div></div>
    <div class="hint" id="qr-status">Kamera wird gestartet …</div>
    <button class="btn secondary" id="qr-close">Abbrechen</button>`, 'qr-modal');
  const status = msg => { const el = $('#qr-status'); if (el) el.textContent = msg; };
  $('#qr-close').onclick = () => closeModal();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    status('Keine Kamera verfügbar oder Seite nicht sicher (HTTPS nötig). Öffne den Einladungslink direkt oder scanne den Code mit der Kamera-App deines Handys.');
    return;
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } }, audio: false });
  } catch (e) {
    status(e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')
      ? 'Kamera-Berechtigung abgelehnt. Erlaube die Kamera in den Einstellungen (Apps → Shadowtrick → Berechtigungen → Kamera → Zulassen) und versuch es nochmal – oder öffne den Einladungslink direkt.'
      : e && e.name === 'NotFoundError'
        ? 'Keine Kamera gefunden. Öffne den Einladungslink direkt.'
        : 'Kamera konnte nicht gestartet werden. Öffne den Einladungslink direkt.');
    return;
  }
  if (!modalOpen || !$('#qr-video')) { stream.getTracks().forEach(t => t.stop()); return; }
  qrStream = stream;
  const video = $('#qr-video');
  video.srcObject = stream;
  try { await video.play(); } catch { /* Autoplay im Video-Tag, playsinline gesetzt */ }
  status('QR-Code in den Rahmen halten …');
  let detector = null;
  if ('BarcodeDetector' in window) {
    try { detector = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch { detector = null; }
  }
  if (!detector) await loadJsQr();
  const canvas = document.createElement('canvas');
  let lastBadHint = 0;
  const onFound = text => {
    const id = qrTableIdFromText(text);
    if (!id) {
      if (Date.now() - lastBadHint > 2500) {
        lastBadHint = Date.now();
        status('Das ist kein Shadowtrick-Einladungscode. Halte den Einladungs-QR-Code in den Rahmen.');
      }
      return;
    }
    stopQrScanner(); closeModal();
    tableId = id;
    token = localStorage.getItem('wiz-token-' + tableId);
    state = null; lastVersion = -1; eventsReady = false; shownEvents.clear();
    pushBackGuard('/?t=' + tableId);
    startPolling();
  };
  qrTimer = setInterval(async () => {
    if (qrBusy || !qrStream || video.readyState < 2) return;
    qrBusy = true;
    try {
      if (detector) {
        const codes = await detector.detect(video);
        if (codes && codes.length) onFound(codes[0].rawValue);
      } else if (window.jsQR) {
        const w = video.videoWidth, h = video.videoHeight;
        if (w && h) {
          const scale = Math.min(1, 640 / Math.max(w, h));
          canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = window.jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
          if (code) onFound(code.data);
        }
      } else {
        status('QR-Erkennung auf diesem Gerät nicht verfügbar. Öffne den Einladungslink direkt oder scanne den Code mit der Kamera-App deines Handys.');
        stopQrScanner();
      }
    } catch { /* Einzelbild fehlgeschlagen, nächstes versuchen */ }
    qrBusy = false;
  }, 220);
}

// ---------- Hauptmenü / Setup / Optionen ----------
// Ablauf: Intro (nur beim ersten Laden) -> Hauptmenü mit Banner ->
// Spiel einrichten / Tutorial / Regeln / Optionen. Spiel beenden,
// Lobby verlassen und Spielende führen ins Hauptmenü zurück, nicht
// mehr ins Intro. Einladungslink geht weiter direkt in Lobby/Spiel.
function getOptions() {
  const difficulty = localStorage.getItem('wiz-difficulty') || 'schatten';
  const tempo = localStorage.getItem('wiz-tempo') || 'normal';
  const announce = localStorage.getItem('wiz-announce') || 'normal';
  const vol = (key, def) => {
    const v = parseInt(localStorage.getItem(key), 10);
    return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : def;
  };
  return {
    name: localStorage.getItem('wiz-name') || '',
    difficulty: ['lehrling','schatten','bannkreis','erzmagier'].includes(difficulty) ? difficulty : 'schatten',
    tempo: ['gemuetlich','normal','flott'].includes(tempo) ? tempo : 'normal',
    announce: ['kurz','normal','lang'].includes(announce) ? announce : 'normal',
    reduceMotion: localStorage.getItem('wiz-reduce-motion') === '1',
    music: localStorage.getItem('wiz-music') !== '0',
    musicVolume: vol('wiz-music-volume', 30),
    sfx: localStorage.getItem('wiz-sfx') !== '0',
    fxVolume: vol('wiz-fx-volume', 60),
    clickVolume: vol('wiz-click-volume', 60),
  };
}
function applyReduceMotion() {
  document.body.classList.toggle('reduce-motion', getOptions().reduceMotion);
}
// Musik an/aus wird nur in den Optionen geschaltet (kein Schnell-
// schalter in der Leiste/im Hauptmenü). Der Helfer schreibt die
// gespeicherte Einstellung ('wiz-music') und wendet sie sofort an.
function setMusic(on) {
  localStorage.setItem('wiz-music', on ? '1' : '0');
  unlockAudio(); applyAudioOptions();
}

// ---------- Profil (Name, Avatar, Titel, Farbe) ----------
// Lokal gespeichert, Profil-ID wird einmalig generiert (kein Passwort).
// Avatare sind vorhandene Kartenmotive, rund zugeschnitten.
const AVATARS = [
  ['rot-zauberer','Feuermagier'],['blau-zauberer','Meermagier'],['gruen-zauberer','Waldmagier'],['gelb-zauberer','Sonnenmagier'],
  ['rot-narr','Feuergaukler'],['blau-narr','Meergaukler'],['gruen-narr','Waldgaukler'],['gelb-narr','Wüstengaukler'],
  ['sonder-drache','Weltenfresser'],['sonder-fee','Irrlicht'],['sonder-werwolf','Mondbestie'],['sonder-dieb','Dieb'],
  ['sonder-jongleur','Klingentänzer'],['sonder-gestaltenwandler','Doppelgänger'],['sonder-bannkreis','Bannkreis'],
  ['sonder-umkehr','Umkehr'],['sonder-fluchweberin','Fluchweberin'],['sonder-bluttrinker','Bluttrinker'],
  ['rot-13','Phönix'],['blau-13','Leviathan'],['gruen-13','Baumriese'],['gelb-13','Riesenadler'],
];
const PROFILE_TITLES = ['Schattenwanderer','Bannkreis-Novize','Stichjäger','Nebelkind',
  'Trumpfflüsterer','Gauklerfreund','Magierjäger','Nachteule','Kartenhexe','Dunkler Recke'];
const UNLOCK_TITLES = ['Erster Sieger','Präzisionsmagier','Rissmeister','Weltenfressertöter','Bannbrecher','Tagesheld','Turniermeister',
  'Feuerlauf','Unaufhaltsamer','Schattensturm','Pechvogel','Grabwanderer','Untoter','Schattenkönig','Herr der Schatten',
  'Menschenjäger','Duellmeister','Meisterbrecher','Großmagier-Schreck','Ansage-Orakel','Schicksalsleser','Stammgast','Burgherr',
  // Wochen-Challenge-Titel (v129): nur über die Wochen-Challenge freischaltbar.
  'Mondwächter','Sternenläufer','Drachenhüter',
  // Login-Challenge-Titel (v129): 3 Tage in Folge mit Profil eingeloggt.
  'Treuer Schatten'];
const CARD_BACKS = [
  ['standard','Standard','/cards/rueckseite-shadowtrick.webp'],['drache','Weltenfresser','/cards/rueck-urwyrm-v2.webp'],
  ['fee','Irrlicht','/cards/rueck-irrlicht-v2.webp'],['werwolf','Mondbestie','/cards/rueck-mondbestie-v2.webp'],
  ['bannkreis','Bannkreis','/cards/rueck-bannkreis-v2.webp'],['phoenix','Feuerberge','/cards/rueck-feuerberge-v2.webp'],
  ['leviathan','Tiefsee-Krake','/cards/rueck-tiefsee-v2.webp'],['baumriese','Waldgeist','/cards/rueck-waldgeist-v2.webp'],
  ['riesenadler','Wüsten-Sphinx','/cards/rueck-sphinx-v2.webp'],
  // Wochen-Challenge-Rücken (v129): nur über die Wochen-Challenge freischaltbar.
  ['mondphasen','Mondphasen','/cards/rueck-mondphasen.webp'],['sternenrunen','Sternenrunen','/cards/rueck-sternenrunen.webp'],
  ['drachenauge','Drachenauge','/cards/rueck-drachenauge.webp']];
const cardBackImg = id => (CARD_BACKS.find(x=>x[0]===id)||CARD_BACKS[0])[2];
const EMOTES = [['gl','🍀','Viel Glück!'],['stark','💪','Stark!'],['aua','😖','Aua!'],['haha','😂','Haha!'],
  ['denk','🤔','Hmm …'],['wow','😲','Wow!'],['drache','🐉','Weltenfresser!'],['nebel','🌫️','Nebel!'],
  ['prost','🍺','Prost!'],['gg','🤝','Gutes Spiel!'],['knapp','😅','Knapp!'],['rache','😈','Rache!']];
const PROFILE_COLORS = ['#e6c877','#e0664f','#7a9cc6','#8fd0a8','#b48ce0','#e8e3d5'];
function getProfile() {
  let id = localStorage.getItem('wiz-profile-id');
  if (!id) {
    id = 'p-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    try { localStorage.setItem('wiz-profile-id', id); } catch {}
  }
  const avatar = localStorage.getItem('wiz-avatar');
  const title = localStorage.getItem('wiz-title');
  const color = localStorage.getItem('wiz-color');
  const avatarImg = localStorage.getItem('wiz-avatar-img');
  const cardBack = localStorage.getItem('wiz-cardback');
  const cachedLevel = parseInt(localStorage.getItem('wiz-level'), 10);
  const cachedXp = parseInt(localStorage.getItem('wiz-xp'), 10);
  return {
    id,
    name: (localStorage.getItem('wiz-name') || '').trim(),
    avatar: AVATARS.some(a => a[0] === avatar) ? avatar : 'rot-zauberer',
    avatarImg: validAvatarImg(avatarImg) ? avatarImg : '',
    title: (PROFILE_TITLES.includes(title) || UNLOCK_TITLES.includes(title)) ? title : PROFILE_TITLES[0],
    color: PROFILE_COLORS.includes(color) ? color : PROFILE_COLORS[0],
    cardBack: CARD_BACKS.some(x=>x[0]===cardBack) ? cardBack : 'standard',
    level: Number.isFinite(cachedLevel) && cachedLevel > 0 ? cachedLevel : null,
    xp: Number.isFinite(cachedXp) && cachedXp >= 0 ? cachedXp : null,
  };
}
// Selfie-Avatar: kleines JPEG als Data-URL (256x256, max. ~80 KB).
function validAvatarImg(v) {
  return typeof v === 'string' && v.length <= 80000
    && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v);
}
function hasProfile() {
  // Nur ein wirklich angelegtes Profil zählt. Ein bloßer Gastname
  // (wiz-name aus früherer Version / Gastfeld) ist kein Profil.
  try { return localStorage.getItem('wiz-profile-created') === '1'; } catch { return false; }
}
// Eigene Profil-ID fürs Verlassen: Der Server gibt einen Platz auch
// per Profil-ID frei, wenn der gespeicherte Token nicht mehr passt
// (Geister-Tisch nach Wiederherstellung) – Gäste haben keine (ihre
// Plätze löst der Server per Token bzw. Geister-Aufräumer).
function myProfileId() {
  try { return hasProfile() ? (getProfile().id || '') : ''; } catch { return ''; }
}
function getGuestName() {
  try { return (localStorage.getItem('wiz-guest-name') || (!hasProfile() ? localStorage.getItem('wiz-name') : '') || '').trim(); }
  catch { return ''; }
}
// Identität für ein Spiel: Mit Profil ist der Profilname fix (kein
// Namensfeld, ändern nur über Profil bearbeiten). Ohne Profil spielt
// man als Gast mit Namensfeld und GAST-Badge, ohne Ranglisten-Wertung.
function gameIdentity(guestName) {
  if (hasProfile()) {
    const prof = getProfile();
    return { name: prof.name || 'Spieler', profile: { ...prof, guest:false }, guest:false };
  }
  const name = String(guestName || getGuestName() || '').trim().slice(0,20) || 'Spieler';
  try { localStorage.setItem('wiz-guest-name', name); } catch {}
  return { name, guest:true, profile: { guest:true, name, avatar:'rot-narr', avatarImg:'', title:'Gast', color:'#b8a888', cardBack:'standard' } };
}
function identityFieldHtml() {
  if (hasProfile()) {
    const prof = getProfile();
    return `<div class="identity-fixed">${avatarHtml(prof.avatar, prof.color, 'small', prof.avatarImg)}
        <b>${esc(displayName(prof))}</b></div>`;
  }
  return `<input id="name" value="${esc(getGuestName())}" placeholder="Name eingeben" maxlength="20">`;
}
function bindIdentityField() {
  const el = $('#name');
  if (el) el.oninput = e => { try { localStorage.setItem('wiz-guest-name', e.target.value.trim()); } catch {} };
}
function identityFromField() {
  const el = $('#name');
  return gameIdentity(el ? el.value : undefined);
}
function guestChip(p) { return p && p.isGuest && !p.isBot ? '<span class="chip guest-chip">GAST</span>' : ''; }
// Anzeige überall gleich: Titel vor dem Namen, Level hinter dem Namen,
// z. B. „Magierjäger Dennis · Lv. 7“. Gäste nur Name + GAST-Badge,
// Füll-Bots Titel + Name + BOT-Badge, ohne Level. KI-Bewohner rendern
// exakt wie Profil-Spieler (mit Level, ohne BOT-Badge).
function displayName(p, opts = {}) {
  if (!p) return 'Spieler';
  const name = p.name || 'Spieler';
  if (p.isGuest && !p.isBot) return name + (opts.own ? ' (du)' : '');
  const title = p.title && p.title !== 'Gast' ? p.title + ' ' : '';
  const level = Number.isFinite(p.level) && p.level > 0 ? ` · Lv. ${p.level}` : '';
  return `${title}${name}${level}${opts.own ? ' (du)' : ''}`;
}
// Wortfugen zusammengesetzter Wörter (Dennis: „Farb-Wechsler“ –
// erst an der Zusammensetzungs-Grenze trennen, nicht mitten im
// Wortteil). Reihenfolge der Trenn-Logik: 1) Wortgrenzen,
// 2) Wortfugen, 3) Silbengrenzen innerhalb der Teile.
const NAME_FUGEN = {
  farbwechsler: ['Farb', 'wechsler'], schattenwanderer: ['Schatten', 'wanderer'],
  phönixreiterin: ['Phönix', 'reiterin'], phönixreiter: ['Phönix', 'reiter'],
  mondjäger: ['Mond', 'jäger'], mondjägerin: ['Mond', 'jägerin'],
  stichjäger: ['Stich', 'jäger'], magierjäger: ['Magier', 'jäger'],
  menschenjäger: ['Menschen', 'jäger'], trumpfflüsterer: ['Trumpf', 'flüsterer'],
  schicksalsleser: ['Schicksals', 'leser'], schattenkönig: ['Schatten', 'könig'],
  schattensturm: ['Schatten', 'sturm'], grabwanderer: ['Grab', 'wanderer'],
  bannkreis: ['Bann', 'kreis'], gauklerfreund: ['Gaukler', 'freund'],
  rissmeister: ['Riss', 'meister'], duellmeister: ['Duell', 'meister'],
  meisterbrecher: ['Meister', 'brecher'], turniermeister: ['Turnier', 'meister'],
  präzisionsmagier: ['Präzisions', 'magier'], feuerlauf: ['Feuer', 'lauf'],
  tagesheld: ['Tages', 'held'], pechvogel: ['Pech', 'vogel'],
  burgherr: ['Burg', 'herr'], stammgast: ['Stamm', 'gast'],
  nachteule: ['Nacht', 'eule'], dunkler: ['Dunk', 'ler'],
  unaufhaltsamer: ['Un', 'auf', 'halt', 'sa', 'mer'],
};
// Silbengrenzen innerhalb eines Wortteils (deutsche Silben: offene
// Silbe = Vokal evtl. + EIN Konsonant davor, geschlossene Silbe =
// Vokal + Konsonanten danach): Ein Vokal-Block endet eine Silbe.
// Folgt danach GENAU EIN Konsonant und wieder ein Vokal, gehört der
// Konsonant zur nächsten Silbe (offene Silbe: „Jä-ger“, „rei-te-
// rin“); folgen ZWEI oder mehr Konsonanten, bleibt der erste bei
// der Silbe (geschlossene Silbe: „wechs-ler“, „wan-de-rer“) – außer
// st/sp, die beisammen zur nächsten Silbe wandern („Prä-zi-si-ons“).
function nameSyllableParts(part) {
  const out = [];
  let start = 0, i = 0;
  while (i < part.length) {
    if (!/[aeiouäöü]/i.test(part[i])) { i++; continue; }
    while (i < part.length && /[aeiouäöü]/i.test(part[i])) i++; // Vokal-Block
    const rest = part.slice(i);
    if (!rest) break;
    if (/^[aeiouäöü]/i.test(rest)) continue; // Diphthong/Hiatus: weiter
    const cons = (rest.match(/^[^aeiouäöü]+/i) || [''])[0];
    const after = rest.slice(cons.length);
    if (!after) break; // Auslaut: keine weitere Silbe
    // Wortende: Eine offene Schlusssilbe (Vokal + höchstens 1
    // Konsonant + End-Vokal, z. B. „-rer“, „-ger“) bleibt ganz.
    if (/^[aeiouäöü][^aeiouäöü]?$/i.test(after)) {
      if (cons.length <= 1) break;
      out.push(part.slice(start, i + 1)); start = i + 1;
      continue;
    }
    let cut;
    if (/^(st|sp)/i.test(rest)) cut = i; // st/sp beisammen lassen
    else if (cons.length === 1) cut = i; // offener Silbenanfang
    else cut = i + 1; // geschlossene Silbe: 1. Konsonant bleibt
    out.push(part.slice(start, cut)); start = cut; i = cut;
  }
  out.push(part.slice(start));
  return out.filter(Boolean);
}
// Trenn-Vorschläge für ein einzelnes Wort: Fuge vor Silben.
function nameWordParts(word) {
  const fug = NAME_FUGEN[word.toLowerCase()];
  if (fug) return fug.flatMap(nameSyllableParts);
  return nameSyllableParts(word);
}
// Weiche Trennstriche (Soft Hyphens, U+00AD) an allen sinnvollen
// Stellen eines Labels: Der Browser bricht NUR dort um (CSS
// hyphens: manual) – nie mehr willkürlich mitten in einer Silbe
// wie bisher („Farbwechsel / er“). Ersetzt das esc() für
// Namenszeilen; HTML wird weiterhin escaped.
function softHyphenHtml(label) {
  return String(label || '').split(' ')
    .map(w => nameWordParts(w).map(esc).join('&shy;'))
    .join(' ');
}
// Namenszeile für Spieler-Karten/Listen: Lange Titel/Namen (z. B.
// „Schattenwanderer …“) dürfen nie rechts aus der Karte laufen. Die
// Zeile bleibt im Rahmen (CSS .player-name: Umbruch an Wort-/
// Fugen-/Silbengrenzen per Soft Hyphens), lange Namen werden
// zusätzlich kleiner (Klasse long-name).
function nameSpanHtml(label) {
  const s = String(label || '');
  return `<span class="player-name${s.length > 24 ? ' long-name' : ''}"><b>${softHyphenHtml(s)}</b></span>`;
}
function progressFromXp(xp) {
  const clean = Math.max(0, Math.floor(Number(xp) || 0));
  const level = Math.max(1, Math.floor((1 + Math.sqrt(1 + clean / 12.5)) / 2));
  const currentLevelXp = level <= 1 ? 0 : 50 * (level - 1) * level;
  const nextLevelXp = 50 * level * (level + 1);
  return { xp:clean, level, currentLevelXp, nextLevelXp,
    intoLevel:clean - currentLevelXp, neededForNext:nextLevelXp - clean,
    progressPercent:Math.min(100, Math.round(100 * (clean - currentLevelXp) / (nextLevelXp - currentLevelXp))) };
}
// Liga-System (wie Server): Bronze, Silber, Gold, Diamant, Obsidian.
// Je Liga Staffeln 1 (unterste) bis 3 (oberste), danach nächste Liga.
// Entzerrte Stufen: unten kleine Abstände, nach oben größer (Bronze 10,
// Silber 15, Gold 20, Diamant 30, Obsidian 40 Punkte je Staffel).
// Start 20 = Bronze 3, Obsidian 3 ab 305 Punkten.
const LEAGUE_DEFS = [
  { id:'bronze', name:'Bronze', icon:'🥉', color:'#cd7f32' },
  { id:'silber', name:'Silber', icon:'🥈', color:'#c7ccd6' },
  { id:'gold', name:'Gold', icon:'🥇', color:'#f2c230' },
  { id:'diamant', name:'Diamant', icon:'💎', color:'#7fd4ff' },
  { id:'obsidian', name:'Obsidian', icon:'🌑', color:'#9a7bff' },
];
const LEAGUE_WIDTHS = [10, 10, 10, 15, 15, 15, 20, 20, 20, 30, 30, 30, 40, 40, 40];
const LEAGUE_BOUNDS = [0];
for (const w of LEAGUE_WIDTHS) LEAGUE_BOUNDS.push(LEAGUE_BOUNDS[LEAGUE_BOUNDS.length - 1] + w);
function leagueForPoints(points) {
  const p = Math.max(0, Math.round(Number(points) || 0));
  let idx = 0;
  while (idx < 14 && p >= LEAGUE_BOUNDS[idx + 1]) idx++;
  const def = LEAGUE_DEFS[Math.floor(idx / 3)];
  const division = (idx % 3) + 1;
  const nextAt = idx >= 14 ? null : LEAGUE_BOUNDS[idx + 1];
  return { ...def, division, index:idx, label:`${def.name} ${division}`,
    minPoints: LEAGUE_BOUNDS[idx], width: LEAGUE_WIDTHS[idx],
    nextAt, pointsToNext: nextAt === null ? 0 : nextAt - p };
}
// Alle 15 Liga-Stufen aufsteigend (Bronze 1 bis Obsidian 3) mit der
// Punkte-Grenze, ab der die Stufe gilt – für die Liga-Stufenübersicht.
function leagueStages() {
  const out = [];
  LEAGUE_DEFS.forEach((def, li) => {
    for (let d = 1; d <= 3; d++) {
      const idx = li * 3 + d - 1;
      out.push({ ...def, division:d, index:idx, label:`${def.name} ${d}`,
        from: LEAGUE_BOUNDS[idx], width: LEAGUE_WIDTHS[idx] });
    }
  });
  return out;
}
// Eigene Liga-Logos als Inline-SVG (keine fremden Assets): Schild für
// Bronze, Mond-Medaillon für Silber, Krone für Gold, Edelstein für
// Diamant, dunkler Kristall für Obsidian – je in Liga-Farben.
function leagueLogo(id, cls = '') {
  const inner = {
    bronze: '<defs><linearGradient id="lg-bronze" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0a35e"/><stop offset="1" stop-color="#8a4d1c"/></linearGradient></defs><path d="M24 3 L41 9 V24 C41 35 34 41.5 24 45 C14 41.5 7 35 7 24 V9 Z" fill="url(#lg-bronze)" stroke="#5f3310" stroke-width="2"/><path d="M30.5 13 a9.5 9.5 0 1 0 4.5 13.5 a7.8 7.8 0 1 1 -4.5 -13.5 Z" fill="#ffe3ba"/><circle cx="17" cy="17" r="1.8" fill="#fff3da"/>',
    silber: '<defs><linearGradient id="lg-silber" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f7fb"/><stop offset="1" stop-color="#9aa5b5"/></linearGradient></defs><circle cx="24" cy="24" r="20" fill="url(#lg-silber)" stroke="#6d7684" stroke-width="2"/><path d="M31 11 a14.5 14.5 0 1 0 6 20.5 a11.8 11.8 0 1 1 -6 -20.5 Z" fill="#46536a"/><path d="M33 12 l1.4 3.4 3.4 1.4 -3.4 1.4 -1.4 3.4 -1.4 -3.4 -3.4 -1.4 3.4 -1.4 Z" fill="#ffffff"/>',
    gold: '<defs><linearGradient id="lg-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe97a"/><stop offset="1" stop-color="#d99413"/></linearGradient></defs><path d="M8 35 L11 15 L21 25 L24 10 L27 25 L37 15 L40 35 Z" fill="url(#lg-gold)" stroke="#8a5a12" stroke-width="2" stroke-linejoin="round"/><rect x="8" y="35" width="32" height="5" rx="2" fill="url(#lg-gold)" stroke="#8a5a12" stroke-width="1.6"/><circle cx="11" cy="13" r="2.4" fill="#ffedb0"/><circle cx="24" cy="8" r="2.4" fill="#ffedb0"/><circle cx="37" cy="13" r="2.4" fill="#ffedb0"/><circle cx="24" cy="29" r="3" fill="#b3540e"/>',
    diamant: '<defs><linearGradient id="lg-diamant" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c9efff"/><stop offset=".45" stop-color="#6fc4f5"/><stop offset="1" stop-color="#1e6fb8"/></linearGradient></defs><path d="M14 8 H34 L43 20 L24 42 L5 20 Z" fill="url(#lg-diamant)" stroke="#d9f4ff" stroke-width="1.8" stroke-linejoin="round"/><path d="M5 20 H43 M14 8 L19 20 L24 42 M34 8 L29 20 L24 42 M19 20 H29" fill="none" stroke="#eafaff" stroke-width="1.3" opacity=".85"/><path d="M14 8 L19 20 M34 8 L29 20" stroke="#ffffff" stroke-width="1.3"/>',
    obsidian: '<defs><linearGradient id="lg-obsidian" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b3352"/><stop offset="1" stop-color="#0a0812"/></linearGradient></defs><path d="M24 3 L36 16 L32 40 L24 45 L16 40 L12 16 Z" fill="url(#lg-obsidian)" stroke="#9a7bff" stroke-width="2" stroke-linejoin="round"/><path d="M24 8 L24 40 M12 16 L24 22 L36 16 M16 40 L24 22 L32 40" fill="none" stroke="#9a7bff" stroke-width="1.2" opacity=".8"/><circle cx="24" cy="22" r="2.6" fill="#c9b3ff"/>',
  }[id] || '';
  return `<span class="league-logo ${cls}" aria-hidden="true"><svg viewBox="0 0 48 48">${inner}</svg></span>`;
}
function leagueOf(p) {
  if (!p || p.isGuest || (p.isBot && !p.aiResident)) return null;
  if (p.league && p.league.label) return p.league;
  if (Number.isFinite(p.ladderPoints)) return leagueForPoints(p.ladderPoints);
  return null;
}
function leagueBadge(p) {
  const lg = leagueOf(p);
  return lg ? ` <span class="league-badge" style="--league-color:${lg.color}">${lg.icon} ${esc(lg.label)}</span>` : '';
}
function leagueText(p) {
  const lg = leagueOf(p);
  return lg ? `${lg.icon} ${lg.label}` : '';
}
function cacheOwnProgress(progress) {
  if (!progress) return;
  try {
    if (Number.isFinite(progress.level)) localStorage.setItem('wiz-level', String(progress.level));
    if (Number.isFinite(progress.xp)) localStorage.setItem('wiz-xp', String(progress.xp));
  } catch {}
}
// --- Fortschritts-Backup auf dem Gerät ---
// Der Server (Render Free) kann seine Ranglisten-Datei bei einem
// Update verlieren – dann war früher der ganze Fortschritt weg.
// Darum sichert der Client den vom Server gemeldeten Fortschritt
// (EP/Level, Liga-Punkte, Statistiken, Erfolge, Profil) zusätzlich
// lokal und schickt ihn nach einem Server-Verlust per
// /api/profile/restore zurück. Der Server führt zusammen (je Feld
// der höhere Wert) – ein älterer Stand kann nichts zurücksetzen.
// Das Selfie-Bild bleibt außen vor (steckt schon in wiz-avatar-img
// und im Profil), damit die Sicherung schlank bleibt.
const PROGRESS_BACKUP_KEY = 'wiz-progress-backup';
function loadProgressBackup() {
  try {
    const b = JSON.parse(localStorage.getItem(PROGRESS_BACKUP_KEY) || 'null');
    return b && b.id === getProfile().id ? b : null;
  } catch { return null; }
}
function backupTotals(b) {
  if (!b) return { xp: 0, games: 0 };
  const games = Object.values(b.categories || {}).reduce((s, c) => s + (c.games || 0), 0)
    + ((b.ladder && b.ladder.games) || 0);
  return { xp: b.xp || 0, games };
}
function saveProgressBackup(snapshot) {
  if (!snapshot || snapshot.id !== getProfile().id) return;
  try {
    const prev = loadProgressBackup();
    const before = backupTotals(prev), incoming = backupTotals(snapshot);
    // Kein Downgrade: Ein leerer/zurückgesetzter Serverstand darf die
    // gute lokale Sicherung nicht überschreiben.
    if (prev && (before.xp > incoming.xp || (before.xp === incoming.xp && before.games > incoming.games))) return;
    const clean = { ...snapshot, avatarImg: '' };
    clean.savedAt = Date.now();
    localStorage.setItem(PROGRESS_BACKUP_KEY, JSON.stringify(clean));
  } catch {}
}
function backupHasProgress(b) {
  if (!b) return false;
  const t = backupTotals(b);
  return t.xp > 0 || t.games > 0 || Object.keys(b.achievements || {}).length > 0;
}
let progressRestoreDone = false, progressRestoreBusy = false;
async function restoreProgressBackup(force) {
  if (!hasProfile() || progressRestoreBusy) return;
  if (progressRestoreDone && !force) return;
  const backup = loadProgressBackup();
  if (!backupHasProgress(backup)) { progressRestoreDone = true; return; }
  progressRestoreBusy = true;
  try {
    const out = await post('/api/profile/restore', { profile: getProfile(), snapshot: backup });
    if (out) noteStoreEpoch(out.storeEpoch);
    // Reset-Antwort (alter Snapshot): Identität ausdrücklich verwerfen,
    // auch wenn die Generation lokal schon aktuell wirkt.
    if (out && out.reset) wipeLocalProfileIdentity();
    if (out && out.snapshot) saveProgressBackup(out.snapshot);
    if (out && out.progress) cacheOwnProgress(out.progress);
    progressRestoreDone = true;
  } catch {}
  progressRestoreBusy = false;
}
// Lokale Profil-Identität komplett verwerfen (Komplett-Reset):
// Profil-ID, Erstellt-Flag, Name, Avatar, Titel, Farbe, Kartenrücken,
// Level-/EP-Cache und die Freischalt-Warteschlange stammen aus der
// Zeit vor dem Reset. Bleiben sie liegen, meldet der Client die alte
// Identität beim nächsten Server-Kontakt still wieder an (Heartbeat
// legt das Profil serverseitig neu an) und der Spieler wird nie nach
// einem neuen Profil gefragt. Nach dem Verwerfen gilt: kein Profil –
// wer auf „Profil“ tippt, landet in der Profil-Erstellung (Dennis).
const PROFILE_IDENTITY_KEYS = ['wiz-profile-id', 'wiz-profile-created',
  'wiz-name', 'wiz-avatar', 'wiz-avatar-img', 'wiz-title', 'wiz-color',
  'wiz-cardback', 'wiz-level', 'wiz-xp', 'wiz-unlock-seen-pending',
  // Erststart-Merker (Dennis, Reset für den Erststart-Test): Die
  // Tutorial-Frage und die Profil-oder-Gast-Abfrage sollen nach
  // einem Komplett-Reset wie bei einem neuen Spieler wieder kommen.
  'wiz-tutorial-asked', 'wiz-profile-choice-asked'];
function wipeLocalProfileIdentity() {
  try {
    for (const k of PROFILE_IDENTITY_KEYS) localStorage.removeItem(k);
    localStorage.removeItem(PROGRESS_BACKUP_KEY);
  } catch {}
  progressRestoreDone = true;
}
function localStoreEpoch() {
  try {
    const v = parseInt(localStorage.getItem('wiz-store-epoch'), 10);
    return Number.isFinite(v) ? v : null;
  } catch { return null; }
}
// Store-Generation des Servers: Wechselt sie (Komplett-Reset aller
// persönlichen Daten), gehört die lokale Fortschritts-Sicherung zur
// alten Generation und wird verworfen – sonst würde sie den frischen
// Neustart beim nächsten Start still wieder mit altem Fortschritt
// füllen. Der Server meldet seine Generation in Heartbeat- und
// Restore-Antworten.
function noteStoreEpoch(v) {
  if (!Number.isFinite(v)) return;
  try {
    const prev = localStorage.getItem('wiz-store-epoch');
    if (prev !== String(v)) {
      localStorage.removeItem(PROGRESS_BACKUP_KEY);
      // Gab es eine gespeicherte alte Generation, stammt auch die
      // lokale Profil-Identität von vor dem Reset: komplett weg
      // damit, der Spieler erstellt bewusst ein neues Profil.
      if (prev !== null) wipeLocalProfileIdentity();
      localStorage.setItem('wiz-store-epoch', String(v));
      progressRestoreDone = true;
    }
  } catch {}
}
// --- „Profil unbekannt“: erst Geduld, dann Heilung, erst dann Löschen ---
// Meldet der Server im Heartbeat reset + unknownProfile, ist das KEIN
// Beweis für einen Komplett-Reset: Startet der Server gerade neu
// (Deploy), kennt er die Profile erst, wenn die Datenbank geladen ist.
// Genau so ein Fenster hat Dennis' Identität gelöscht – der Client
// wischte sofort, das Server-Profil verwaiste. Der Server fragt zwar
// inzwischen erst die geladene Datenbank, bevor er „unbekannt“ meldet;
// diese Client-Hürde ist die zweite Sicherung:
// 1) GEDULD: Mehrere Heartbeats über ~15 s abwarten – Identität und
//    Fortschritts-Sicherung bleiben in der Zeit unangetastet liegen.
// 2) HEILUNG: Bleibt das Profil unbekannt, der Client besitzt aber
//    eine vollständige lokale Identität (Profil erstellt, Name und
//    Avatar gesetzt) und die Store-Generation stimmt überein,
//    registriert er seine eigene ID mit den lokalen Daten neu
//    (create:true) statt zu löschen. So heilt sich auch ein frisches
//    Level-1-Profil ohne Spiele/EP – für das es gar keinen
//    Fortschritts-Snapshot gibt (backupHasProgress wäre false).
// 3) LÖSCHEN: Nur wenn keine heilbare Identität da ist. Bei einem
//    echten Generationswechsel hat noteStoreEpoch die alte Identität
//    schon verworfen, bevor es hierher kommt.
let unknownStrikes = 0, unknownFirstAt = 0, unknownHealBusy = false;
function localIdentityComplete() {
  if (!hasProfile()) return false;
  const p = getProfile();
  return !!(p.name && (p.avatar || p.avatarImg));
}
async function handleUnknownProfile() {
  const now = Date.now();
  // Erstellungs-Rennen: Das Profil-Formular hat die Erstellung vor
  // wenigen Sekunden erst abgeschickt – „unbekannt“ ist dann nur ein
  // zeitliches Überholen, kein Reset (bestehender 10-s-Schutz).
  if (now - lastProfileSaveAt < 10000) return 'wait';
  if (!unknownFirstAt || now - unknownFirstAt > 60000) { unknownFirstAt = now; unknownStrikes = 0; }
  unknownStrikes++;
  const waited = now - unknownFirstAt;
  if (!((unknownStrikes >= 3 && waited >= 12000) || waited >= 30000)) return 'wait';
  if (unknownHealBusy) return 'wait';
  if (!localIdentityComplete()) { wipeLocalProfileIdentity(); return 'wiped'; }
  unknownHealBusy = true;
  try {
    const out = await post('/api/profile', { profile: getProfile(), storeEpoch: localStoreEpoch(), create: true });
    if (out) noteStoreEpoch(out.storeEpoch);
    unknownStrikes = 0; unknownFirstAt = 0;
    if (out && out.reset) {
      // Echter Generationswechsel: noteStoreEpoch hat die alte
      // Identität bereits verworfen. Steht sie noch (gleiche
      // Generation), war es ein Server-Fenster – Identität behalten,
      // der nächste Heartbeat versucht es erneut.
      return hasProfile() ? 'wait' : 'wiped';
    }
    // Neu registriert: Erstellungs-Rennen-Fenster erneuern (der
    // nächste Heartbeat darf nicht sofort wieder zuschlagen) und den
    // Fortschritts-Abgleich wieder zulassen.
    lastProfileSaveAt = Date.now();
    progressRestoreDone = false;
    return 'healed';
  } catch { return 'wait'; }
  finally { unknownHealBusy = false; }
}
// Server kennt das Profil wieder (normaler Heartbeat): Gedulds-
// Zähler der Unbekannt-Heilung zurücksetzen.
function noteProfileKnown() { unknownStrikes = 0; unknownFirstAt = 0; }
let lastProfileSaveAt = 0; // Rennen Heartbeat-Wipe vs. frische Erstellung abfedern
function saveProfile(prof, isRetry) {
  lastProfileSaveAt = Date.now();
  try {
    localStorage.setItem('wiz-name', (prof.name || '').trim());
    localStorage.setItem('wiz-avatar', prof.avatar);
    if (validAvatarImg(prof.avatarImg)) localStorage.setItem('wiz-avatar-img', prof.avatarImg);
    else localStorage.removeItem('wiz-avatar-img');
    localStorage.setItem('wiz-profile-created', '1');
    localStorage.setItem('wiz-title', prof.title);
    localStorage.setItem('wiz-color', prof.color);
    localStorage.setItem('wiz-cardback', prof.cardBack || 'standard');
  } catch {}
  // Profil serverseitig bekannt machen (für die Rangliste), Fehler egal.
  // create:true ist das ausdrückliche Erstellen-Kennzeichen: Nur dieser
  // Ablauf (Profil-Formular) darf serverseitig ein neues Profil anlegen
  // (Anlage-Regel, Epoche 2). Meldet der Server einen Reset (veraltete
  // Store-Generation), wird die alte Identität verworfen und das gerade
  // eingegebene Profil EINMAL frisch unter der neuen Generation erneut
  // gemeldet – so landet eine bewusste Neu-Erstellung nicht in der
  // Reset-Sperre.
  post('/api/profile', { profile: getProfile(), storeEpoch: localStoreEpoch(), create: true })
    .then(out => {
      if (out && out.reset) {
        noteStoreEpoch(out.storeEpoch);
        if (!isRetry) saveProfile(prof, true);
      }
    })
    .catch(() => {});
}
function avatarHtml(avatar, color, cls, avatarImg) {
  const src = validAvatarImg(avatarImg) ? avatarImg
    : cardImg(AVATARS.some(a => a[0] === avatar) ? avatar : 'rot-zauberer');
  return `<img class="avatar ${cls || ''}" src="${esc(src)}" alt="" style="border-color:${esc(color || '#e6c877')}">`;
}
function playerAvatarHtml(p, cls) { return avatarHtml(p && p.avatar, p && p.color, cls, p && p.avatarImg); }

// ---------- Musik + Geräusche (alles selbst generiert, keine Samples) ----------
// Intro: melodisches, dunkles Streicher-Stück (musik-intro-v2.ogg/mp3,
// 12 s) mit Cello-Melodie, Harfen-Arpeggios, weichem Chor und nur
// dezenten Pauken – bewusst weniger elektronisch. Danach Crossfade in
// den dunklen Ambient-Loop (musik-dunkel.ogg/mp3, 72 s, nahtlos) für
// Hauptmenü und Spiel. Karten-/Sonderkarten-Geräusche werden live mit
// WebAudio synthetisiert. Autoplay wird versucht; blockiert der Browser
// Ton ohne Tap, startet die Intro-Musik beim ersten Tap im Intro und
// der nächste Tap führt mit Crossfade ins Hauptmenü. Musik an/aus und
// Lautstärke in den Optionen gelten für Intro und Menü-Musik.
let musicEl = null, introEl = null, musicUnlocked = false;
let introState = 'idle'; // idle | waiting | playing | crossfading | done
let introVisible = false, introAutoplay = false, introSuppressDismiss = false;
let audioCtx = null, sfxMaster = null, fxBus = null, clickBus = null, noiseBuffer = null;
const audioFadeTimers = new WeakMap();
function ensureMusic() {
  if (musicEl) return musicEl;
  musicEl = new Audio();
  musicEl.loop = true;
  musicEl.preload = 'auto';
  musicEl.src = musicEl.canPlayType('audio/ogg; codecs="vorbis"') ? '/musik-dunkel.ogg' : '/musik-dunkel.mp3';
  musicEl.volume = 0;
  return musicEl;
}
function ensureIntroMusic() {
  if (introEl) return introEl;
  introEl = new Audio();
  introEl.loop = false;
  introEl.preload = 'auto';
  introEl.src = introEl.canPlayType('audio/ogg; codecs="vorbis"') ? '/musik-intro-v2.ogg' : '/musik-intro-v2.mp3';
  introEl.volume = 0;
  introEl.addEventListener('ended', () => {
    if (introState === 'playing') { crossfadeToMenuMusic(); updateIntroMusicPrompt(); }
  });
  return introEl;
}
function fadeAudioTo(el, target, done, duration = 700) {
  clearInterval(audioFadeTimers.get(el));
  const from = el.volume, started = performance.now();
  const step = () => {
    const p = duration > 0 ? Math.min(1, (performance.now() - started) / duration) : 1;
    const eased = p * p * (3 - 2 * p);
    el.volume = Math.max(0, Math.min(1, from + (target - from) * eased));
    if (p >= 1) {
      clearInterval(audioFadeTimers.get(el));
      audioFadeTimers.delete(el);
      if (done) done();
    }
  };
  audioFadeTimers.set(el, setInterval(step, 50));
  step();
}
function fadeMusicTo(target, done) { fadeAudioTo(ensureMusic(), target, done, 700); }
function musicTarget() {
  const o = getOptions();
  return o.music ? o.musicVolume / 100 : 0;
}
function introTarget() { return Math.min(1, musicTarget() * 1.12); }
function updateIntroMusicPrompt() {
  const el = document.querySelector('.intro-skip');
  if (!el) return;
  if (introState === 'playing') el.textContent = introAutoplay ? 'Tippen fürs Hauptmenü' : 'Nochmal tippen fürs Hauptmenü';
  else if (introState === 'crossfading' || introState === 'done') el.textContent = 'Tippen fürs Hauptmenü';
  else el.textContent = 'Tippen zum Starten';
}
function startIntroMusic(autoplay = false) {
  const o = getOptions();
  if (!o.music || o.musicVolume === 0 || document.visibilityState !== 'visible') return false;
  if (introState === 'playing' || introState === 'crossfading' || introState === 'done') return false;
  const el = ensureIntroMusic();
  introState = 'playing';
  introAutoplay = autoplay;
  musicUnlocked = true;
  if (el.currentTime === 0) el.volume = 0;
  const played = el.play();
  if (played && played.catch) played.then(() => {
    musicUnlocked = true;
    if (introState === 'playing') fadeAudioTo(el, introTarget(), null, autoplay ? 900 : 350);
    updateIntroMusicPrompt();
  }).catch(() => {
    // Autoplay blockiert: auf ersten Tap warten, Intro bleibt stehen.
    if (autoplay && introAutoplay) { introState = 'waiting'; musicUnlocked = false; updateIntroMusicPrompt(); }
  });
  return true;
}
function tryIntroAutoplay() {
  if (introState === 'idle') introState = 'waiting';
  if (introState === 'waiting') startIntroMusic(true);
}
function crossfadeToMenuMusic(duration = 2400, force = false) {
  if (!musicUnlocked || introState === 'done') return;
  if (introState === 'crossfading' && !force) return;
  introState = 'crossfading';
  const o = getOptions();
  if (!o.music || o.musicVolume === 0 || document.visibilityState !== 'visible') return;
  const menu = ensureMusic(), intro = ensureIntroMusic();
  if (menu.paused) { if (menu.currentTime === 0) menu.volume = 0; menu.play().catch(() => {}); }
  if (intro.paused && intro.currentTime > 0 && intro.currentTime < intro.duration)
    intro.play().catch(() => {}); // Crossfade nach Pause/Tab-Wechsel fortsetzen
  fadeAudioTo(menu, musicTarget(), null, duration);
  fadeAudioTo(intro, 0, () => {
    intro.pause();
    try { intro.currentTime = 0; } catch {}
    if (introState === 'crossfading') introState = 'done';
  }, duration);
}
function applyAudioOptions() {
  const o = getOptions();
  // Der interne Spiel-Geräusche-Kanal (sfxMaster: Karten-Schlag,
  // Mischen, Einsammeln, Aufdecken) hat keinen eigenen Regler mehr –
  // sein Pegel folgt der Karten-Effekte-Lautstärke (fxVolume).
  if (sfxMaster) sfxMaster.gain.value = o.sfx ? (o.fxVolume / 100) * 0.9 : 0;
  if (fxBus) fxBus.gain.value = o.sfx ? (o.fxVolume / 100) * 0.9 : 0;
  if (clickBus) clickBus.gain.value = o.sfx ? (o.clickVolume / 100) * 0.9 : 0;
  if (!musicUnlocked) return; // erst nach Autoplay-Freigabe oder erstem Tap starten
  const audible = o.music && o.musicVolume > 0 && document.visibilityState === 'visible';
  if (!audible) {
    for (const el of [musicEl, introEl]) {
      if (el && !el.paused) fadeAudioTo(el, 0, () => {
        const now = getOptions();
        if (!now.music || now.musicVolume === 0 || document.visibilityState !== 'visible') el.pause();
      }, 450);
    }
    return;
  }
  if (introState === 'playing') {
    const intro = ensureIntroMusic();
    if (intro.paused) intro.play().catch(() => {});
    fadeAudioTo(intro, introTarget(), null, 500);
    if (musicEl && !musicEl.paused)
      fadeAudioTo(musicEl, 0, () => { if (introState === 'playing') musicEl.pause(); }, 500);
  } else if (introState === 'crossfading') {
    crossfadeToMenuMusic(900, true); // Lautstärke-Änderung mitten im Crossfade
  } else {
    const el = ensureMusic();
    if (el.paused) el.play().catch(() => {});
    fadeMusicTo(musicTarget());
    if (introEl && !introEl.paused)
      fadeAudioTo(introEl, 0, () => introEl.pause(), 500);
  }
}
function unlockAudio(event) {
  const wasUnlocked = musicUnlocked;
  musicUnlocked = true;
  if (introVisible && (introState === 'idle' || introState === 'waiting')) {
    // Erster Tap im Intro startet die Intro-Musik; derselbe Tap darf das
    // Intro noch nicht wegklicken, sonst hört man sie nie im Intro.
    if (startIntroMusic(false) && event && event.type === 'pointerdown') {
      introSuppressDismiss = true;
      setTimeout(() => { introSuppressDismiss = false; }, 900);
    }
  } else if (introVisible && introState === 'playing' && introAutoplay && introEl && introEl.paused) {
    // Autoplay-Versuch lief noch / war blockiert: dieser Tap startet sie.
    introAutoplay = false;
    introEl.play().then(() => fadeAudioTo(introEl, introTarget(), null, 350)).catch(() => {});
    if (event && event.type === 'pointerdown') {
      introSuppressDismiss = true;
      setTimeout(() => { introSuppressDismiss = false; }, 900);
    }
  } else if (!wasUnlocked) {
    ensureMusic();
  }
  if (!audioCtx) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        audioCtx = new AC();
        sfxMaster = audioCtx.createGain();
        fxBus = audioCtx.createGain();
        clickBus = audioCtx.createGain();
        const o = getOptions();
        sfxMaster.gain.value = o.sfx ? (o.fxVolume / 100) * 0.9 : 0;
        fxBus.gain.value = o.sfx ? (o.fxVolume / 100) * 0.9 : 0;
        clickBus.gain.value = o.sfx ? (o.clickVolume / 100) * 0.9 : 0;
        sfxMaster.connect(audioCtx.destination);
        fxBus.connect(audioCtx.destination);
        clickBus.connect(audioCtx.destination);
      }
    } catch {}
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  applyAudioOptions();
}
window.addEventListener('pointerdown', unlockAudio);
window.addEventListener('click', unlockAudio, true);
window.addEventListener('keydown', unlockAudio);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    for (const el of [musicEl, introEl]) {
      if (el && !el.paused) { clearInterval(audioFadeTimers.get(el)); el.pause(); }
    }
    if (audioCtx && audioCtx.state === 'running') audioCtx.suspend().catch(() => {});
  } else {
    if (audioCtx && audioCtx.state === 'suspended' && musicUnlocked) audioCtx.resume().catch(() => {});
    applyAudioOptions(); // Intro, Crossfade oder Menü-Musik fortsetzen
  }
});
// --- Synthese-Bausteine ---
function sfxReady(bus) {
  // Zwei Lautstärke-Regler (Dennis): Karten-Effekt-Töne über den
  // fxBus (wiz-fx-volume, Regler „Karten-Effekte-Lautstärke“) und
  // Tasten-Töne über den clickBus (wiz-click-volume, Regler
  // „Tasten-Töne-Lautstärke“). Die übrigen Spiel-Geräusche
  // (Karten-Schlag, Mischen, Einsammeln, Aufdecken) laufen über den
  // internen sfxMaster-Kanal OHNE eigenen Regler – sein Pegel folgt
  // der Karten-Effekte-Lautstärke. Der Geräusche-Schalter (wiz-sfx)
  // bleibt der Gesamt-Schalter und schaltet alle Kanäle gemeinsam
  // an/aus; die Musik läuft davon getrennt wie bisher.
  const o = getOptions();
  if (!o.sfx || !audioCtx || document.visibilityState !== 'visible') return false;
  if (bus === 'fx') return !!fxBus && o.fxVolume > 0;
  if (bus === 'click') return !!clickBus && o.clickVolume > 0;
  return !!sfxMaster && o.fxVolume > 0;
}
let sfxBusOverride = null;
function sfxBusNode(bus) {
  if (bus === 'fx') return fxBus;
  if (bus === 'click') return clickBus;
  return sfxMaster;
}
// Führt fn mit einem festen Ziel-Kanal aus (für SPECIAL_SFX & Co.,
// deren tone-/noiseHit-Aufrufe synchron durchlaufen).
function withSfxBus(bus, fn) {
  const prev = sfxBusOverride;
  sfxBusOverride = bus;
  try { fn(); } finally { sfxBusOverride = prev; }
}
function getNoise() {
  if (noiseBuffer) return noiseBuffer;
  const len = audioCtx.sampleRate * 2;
  noiseBuffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const d = noiseBuffer.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return noiseBuffer;
}
// Ton mit Frequenzverlauf; opts: type, gain, attack, delay, vibrato, bus
function tone(f0, f1, dur, opts = {}) {
  const bus = opts.bus || sfxBusOverride;
  if (!sfxReady(bus)) return;
  const t0 = audioCtx.currentTime + (opts.delay || 0);
  const osc = audioCtx.createOscillator(), g = audioCtx.createGain();
  osc.type = opts.type || 'sine';
  osc.frequency.setValueAtTime(Math.max(20, f0), t0);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
  if (opts.vibrato) {
    const lfo = audioCtx.createOscillator(), lg = audioCtx.createGain();
    lfo.frequency.value = opts.vibrato; lg.gain.value = f0 * 0.03;
    lfo.connect(lg); lg.connect(osc.frequency); lfo.start(t0); lfo.stop(t0 + dur);
  }
  const peak = opts.gain ?? 0.15, att = opts.attack ?? 0.01;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + att);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g); g.connect(sfxBusNode(bus));
  osc.start(t0); osc.stop(t0 + dur + 0.05);
}
// Gefiltertes Rauschen; opts: type, f0, f1, q, gain, attack, delay, bus
function noiseHit(dur, opts = {}) {
  const bus = opts.bus || sfxBusOverride;
  if (!sfxReady(bus)) return;
  const t0 = audioCtx.currentTime + (opts.delay || 0);
  const src = audioCtx.createBufferSource(); src.buffer = getNoise(); src.loop = true;
  const flt = audioCtx.createBiquadFilter();
  flt.type = opts.type || 'bandpass'; flt.Q.value = opts.q ?? 0.9;
  flt.frequency.setValueAtTime(opts.f0 || 1200, t0);
  flt.frequency.exponentialRampToValueAtTime(Math.max(30, opts.f1 || opts.f0 || 1200), t0 + dur);
  const g = audioCtx.createGain(), peak = opts.gain ?? 0.12, att = opts.attack ?? 0.008;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + att);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(flt); flt.connect(g); g.connect(sfxBusNode(bus));
  src.start(t0, Math.random()); src.stop(t0 + dur + 0.05);
}
function bell(freq, dur = 0.7, gain = 0.08, delay = 0) {
  tone(freq, freq, dur, { gain, delay, attack: 0.004 });
  tone(freq * 2.01, freq * 2.01, dur * 0.6, { gain: gain * 0.4, delay, attack: 0.003 });
  tone(freq * 2.99, freq * 2.99, dur * 0.35, { gain: gain * 0.18, delay, attack: 0.002 });
}
// --- Karten-Geräusche ---
function sfxCard(delay = 0, gain = 0.16) { // Karte schlagen/wischen
  noiseHit(0.13, { f0: 2400, f1: 650, q: 0.7, gain, delay });
  tone(190, 110, 0.09, { gain: gain * 0.35, delay: delay + 0.02 });
}
function sfxFlip(delay = 0) { // Trumpfkarte aufdecken
  noiseHit(0.22, { type: 'highpass', f0: 900, f1: 3200, gain: 0.10, delay });
  bell(587, 0.8, 0.045, delay + 0.10);
}
function sfxShuffle() { // Mischen/Austeilen zu Rundenbeginn
  for (let i = 0; i < 6; i++)
    noiseHit(0.16, { f0: 1400 + Math.random() * 1400, f1: 700, q: 0.6, gain: 0.10, delay: i * 0.11 });
}
function sfxCollect() { // Stich einsammeln
  for (let i = 0; i < 4; i++) sfxCard(i * 0.07, 0.11);
  tone(150, 80, 0.22, { gain: 0.07, delay: 0.24 });
}
// --- Effekt-Geräusche je Sonderkarte (+ Magier/Gaukler) ---
const SPECIAL_SFX = {
  drache() { // Weltenfresser: tiefes Grollen + Blitz-/Donner-Krachen
    // zum kosmischen Effekt (Blitze zucken bei ca. 0,66/1,2/1,8 s).
    tone(56, 34, 1.7, { type: 'sawtooth', gain: 0.15, attack: 0.1, vibrato: 8 });
    noiseHit(1.6, { type: 'lowpass', f0: 300, f1: 95, gain: 0.13, attack: 0.1 });
    for (const d of [0.62, 1.16, 1.72]) {
      noiseHit(0.16, { type: 'highpass', f0: 2600, f1: 4200, gain: 0.10, attack: 0.002, delay: d });
      noiseHit(0.85, { type: 'lowpass', f0: 480, f1: 70, gain: 0.17, attack: 0.01, delay: d + 0.03 });
    }
  },
  fee() { // Irrlicht: ätherisches Fantasy-Schimmern – schwebende
    // Ton-Gleiten statt nur Glöckchen, weiche Glitzer-Töne mit
    // langem Ausklang und ein hauchfeiner Licht-Atem darüber
    // (Dennis: „irgendwas Fantasy mäßigeres“).
    tone(1568, 2093, 1.1, { gain: 0.045, attack: 0.35 });
    tone(2093, 2637, 1.0, { gain: 0.04, attack: 0.4, delay: 0.35 });
    tone(2637, 2093, 0.9, { gain: 0.032, attack: 0.3, delay: 0.8 });
    [3136, 2637, 3520, 2093].forEach((f, i) => bell(f, 0.85, 0.032, 0.12 + i * 0.22));
    noiseHit(1.7, { type: 'highpass', f0: 5200, f1: 6800, gain: 0.018, attack: 0.6 });
  },
  bombe() { // Riss: Sog-Rauschen – Windzug ins Nichts (Frequenz und
    // Lautstärke laufen in den Spalt hinein), dann dumpfer Nachhall.
    noiseHit(1.5, { f0: 380, f1: 3400, q: 1.4, gain: 0.15, attack: 0.5 });
    noiseHit(1.5, { type: 'highpass', f0: 700, f1: 5200, gain: 0.05, attack: 0.45 });
    noiseHit(0.5, { type: 'lowpass', f0: 700, f1: 80, gain: 0.18, attack: 0.01, delay: 1.35 });
  },
  werwolf() { // Mondbestie: düsteres, fernes Wolfsgeheul – dunkler
    // Ton, der langsam aufsteigt, mit Vibrato zittert und abfällt;
    // ein zweites, leiseres Heulen antwortet aus der Ferne, darunter
    // kalter Nachtwind (Dennis: „am besten Wolfs geheul“).
    tone(311, 622, 0.7, { type: 'triangle', gain: 0.10, attack: 0.28, vibrato: 5.5 });
    tone(622, 415, 0.85, { type: 'triangle', gain: 0.095, attack: 0.06, delay: 0.68, vibrato: 5.5 });
    tone(262, 523, 0.6, { type: 'triangle', gain: 0.045, attack: 0.3, delay: 1.05, vibrato: 5 });
    tone(523, 392, 0.7, { type: 'triangle', gain: 0.04, attack: 0.05, delay: 1.62, vibrato: 5 });
    noiseHit(1.9, { type: 'lowpass', f0: 260, f1: 140, gain: 0.05, attack: 0.5 });
  },
  jongleur() { // Klingentänzer: aufblitzende Klingen – helle,
    // metallische Schneide-Zischer, die schnell aufwärts blitzen,
    // dazu kurze Stahl-Pings im Takt der Klingen-Blitze. Bewusst
    // KEIN tiefer Klang (Dennis: „einfach aufblitzende klingen“).
    noiseHit(0.22, { f0: 2800, f1: 7400, q: 5.5, gain: 0.11, attack: 0.002 });
    noiseHit(0.2, { f0: 3400, f1: 8200, q: 6, gain: 0.10, attack: 0.002, delay: 0.3 });
    noiseHit(0.3, { f0: 2400, f1: 6800, q: 5, gain: 0.09, attack: 0.002, delay: 0.58 });
    [3520, 4186, 4699].forEach((f, i) =>
      tone(f, f * 1.01, 0.1, { type: 'triangle', gain: 0.035, attack: 0.001, delay: 0.03 + i * 0.3 }));
    tone(5274, 5274, 0.16, { gain: 0.028, attack: 0.001, delay: 0.62 });
  },
  wolke() { // Sturmwirbel: heulender Wind, der aufzieht und abflaut
    noiseHit(1.8, { f0: 320, f1: 1150, q: 2.6, gain: 0.13, attack: 0.45 });
    noiseHit(1.7, { f0: 1150, f1: 420, q: 3, gain: 0.09, attack: 0.3, delay: 0.5 });
  },
  gestaltenwandler() { // Doppelgänger: ein dunkles Klang-Motiv –
    // und exakt dasselbe antwortet versetzt und einen Hauch tiefer
    // wie ein unheimliches Echo; dazu spiegeln sich zwei Töne
    // gegenläufig (einer steigt, einer fällt) wie zwei Gestalten,
    // die auseinander treten (Dennis: neuer Ton zum Motiv).
    tone(330, 495, 0.4, { type: 'triangle', gain: 0.075, attack: 0.02 });
    bell(660, 0.5, 0.045, 0.05);
    tone(320, 480, 0.4, { type: 'triangle', gain: 0.06, attack: 0.02, delay: 0.42 });
    bell(640, 0.5, 0.036, 0.47);
    tone(220, 440, 1.1, { gain: 0.04, attack: 0.25, delay: 0.15 });
    tone(440, 220, 1.1, { gain: 0.04, attack: 0.25, delay: 0.15 });
  },
  bannkreis() { // Zauberritual: tiefer Glockenschlag, darunter ein
    // dunkles Beschwörungs-Summen (eng gestapelte Töne mit langsamem
    // Anschwellen, eine Stimme leicht verstimmt wie fernes Singen),
    // ein zweiter Schlag als Antwort – magisch und feierlich
    // (Dennis: „etwas magisches wie so'n Zauberritual“).
    bell(73.4, 1.9, 0.16, 0);
    bell(55, 1.7, 0.10, 0.55);
    [73.4, 110, 146.8, 220].forEach((f, i) =>
      tone(f, f, 1.8, { type: 'triangle', gain: 0.055, attack: 0.45, delay: 0.08 + i * 0.09 }));
    tone(110.8, 110.8, 1.6, { type: 'triangle', gain: 0.03, attack: 0.5, delay: 0.2 });
    noiseHit(1.4, { f0: 500, f1: 1500, q: 1.1, gain: 0.035, attack: 0.6 });
    bell(293.7, 1.2, 0.04, 1.05);
  },
  umkehr() { // Mystische Umkehr: Klänge, die wie rückwärts
    // abgespielt anschwellen (langes Einschwingen statt Anschlag)
    // und dabei abwärts gleiten – ein magischer Sog, der am
    // Höhepunkt in einem hellen Schimmer-Glockenton aufgeht
    // (Dennis: „ähnlich auch magisch mystisch“).
    tone(1318.5, 659.3, 0.95, { gain: 0.075, attack: 0.88 });
    tone(1760, 880, 0.8, { gain: 0.05, attack: 0.72, delay: 0.18 });
    noiseHit(1.15, { f0: 4200, f1: 480, q: 2.2, gain: 0.07, attack: 0.95 });
    tone(987.8, 493.9, 0.7, { type: 'triangle', gain: 0.05, attack: 0.6, delay: 0.3 });
    bell(1568, 0.9, 0.055, 1.0);
    tone(659.3, 1318.5, 0.5, { gain: 0.03, attack: 0.05, delay: 1.05 });
  },
  farbwechsel() { // Prisma-Lichtwechsel: ein heller Licht-Wisch
    // fährt aufwärts, darüber bricht sich der Klang wie in einem
    // Prisma in eine aufsteigende Ton-Folge bis ins helle
    // Glitzern, gekrönt von einem kurzen Licht-Blitz (Dennis:
    // neuer Ton, „irgendwas anderes besseres“).
    noiseHit(0.85, { f0: 500, f1: 5400, q: 2.4, gain: 0.075, attack: 0.12 });
    [523.3, 659.3, 784, 1046.5, 1318.5, 1568].forEach((f, i) =>
      tone(f, f * 1.02, 0.42, { type: 'triangle', gain: 0.055, attack: 0.02, delay: i * 0.085 }));
    [2093, 2637, 3136].forEach((f, i) => bell(f, 0.6, 0.035, 0.5 + i * 0.07));
    tone(1568, 3136, 0.5, { gain: 0.03, attack: 0.2, delay: 0.45 });
  },
  nebel() { // dumpfes Rauschen
    noiseHit(1.2, { type: 'lowpass', f0: 650, f1: 180, gain: 0.13, attack: 0.3 });
  },
  dieb() { // Schatten-Griff: ein leiser, schneller Schatten-Zug,
    // ein kurzes Stoff-Rascheln, dann ist die Karte weg – nur ein
    // winziger Gold-Glanz verrät den Griff (Dennis: neuer Ton,
    // passend zum Dieb-Motiv statt Münzen-Geklimper).
    noiseHit(0.24, { f0: 2600, f1: 420, q: 1.8, gain: 0.085, attack: 0.004 });
    noiseHit(0.1, { type: 'highpass', f0: 3000, f1: 4600, gain: 0.03, attack: 0.003, delay: 0.05 });
    noiseHit(0.16, { f0: 1500, f1: 300, q: 1.6, gain: 0.06, attack: 0.004, delay: 0.16 });
    bell(2637, 0.35, 0.03, 0.3);
    tone(120, 70, 0.14, { gain: 0.05, delay: 0.3 });
  },
  fluchweberin() { // dunkles Flüstern, fallende Glocken
    [880, 698.5, 587.3].forEach((f, i) => bell(f, 0.8, 0.05, i * 0.16));
    noiseHit(0.7, { f0: 1800, f1: 900, q: 4, gain: 0.03, attack: 0.15 });
  },
  bluttrinker() { // Herzschlag + dunkler Ton
    tone(72, 44, 0.28, { gain: 0.20, attack: 0.01 });
    tone(72, 44, 0.28, { gain: 0.15, attack: 0.01, delay: 0.34 });
    tone(146.8, 138.6, 0.9, { type: 'triangle', gain: 0.06, attack: 0.15 });
  },
  zauberer() { // Magier (Fallback ohne Farbe): dunkler Zauber-Klang
    fxSfxZauberer(null);
  },
  narr() { // Gaukler: düstere Schellen
    [1975.5, 1568, 2093, 1318.5].forEach((f, i) => bell(f, 0.32, 0.042, i * 0.085));
    tone(220, 207.7, 0.4, { type: 'triangle', gain: 0.04, attack: 0.03, delay: 0.05 });
  },
};
// Knistern/Lodern aus vielen kurzen, zufälligen Rausch-Stößen.
function sfxCrackle(n, dur, opts = {}) {
  if (!sfxReady(sfxBusOverride)) return;
  for (let i = 0; i < n; i++)
    noiseHit(0.03 + Math.random() * 0.05, {
      type: opts.type || 'bandpass', f0: (opts.f0 || 2400) * (0.7 + Math.random() * 0.8),
      f1: opts.f0 || 2400, q: 1.6, gain: (opts.gain ?? 0.05) * (0.6 + Math.random() * 0.7),
      attack: 0.002, delay: Math.random() * dur,
    });
}
// Magier-Sounds je Kartenfarbe (Dennis: Effekt-Sounds passend zur
// Stimmung): Rot = dunkles Flammen-Knistern/Lodern, Blau = Wasser/
// Brodeln, Grün = Blätter-Rascheln/Wind, Gelb = gleißendes Licht mit
// Sand-Wind. Läuft über tone/noiseHit → Sound-An/Aus + Lautstärke
// der Optionen gelten automatisch; Dauer an die Effekte (~2 s).
function fxSfxZauberer(suit) {
  if (suit === 'rot') { // dunkles Flammen-Lodern: tiefes Fauchen + Knistern
    noiseHit(1.8, { type: 'lowpass', f0: 500, f1: 240, gain: 0.13, attack: 0.18 });
    noiseHit(1.5, { f0: 900, f1: 1500, q: 0.8, gain: 0.05, attack: 0.25, delay: 0.1 });
    sfxCrackle(16, 1.5, { f0: 2600, gain: 0.055 });
    tone(65, 48, 1.5, { type: 'triangle', gain: 0.07, attack: 0.2 });
  } else if (suit === 'blau') { // Tiefsee-Magie: dunkles, mystisches
    // Wasser – ein tiefer Sog abwärts, ein dumpfer Unterwasser-Gong
    // und langsames, schweres Brodeln ganz unten; dazu ein ferner,
    // feiner Zauber-Schimmer. Kein helles Plätschern (Dennis).
    tone(196, 98, 1.6, { type: 'triangle', gain: 0.10, attack: 0.35 });
    bell(146.8, 1.7, 0.075, 0.15);
    tone(98, 147, 1.1, { gain: 0.06, attack: 0.5, delay: 0.3 });
    tone(82.4, 123.5, 0.9, { gain: 0.05, attack: 0.45, delay: 0.85 });
    noiseHit(1.8, { type: 'lowpass', f0: 420, f1: 130, gain: 0.085, attack: 0.5 });
    tone(2349.3, 2349.3, 1.2, { gain: 0.014, attack: 0.6, delay: 0.5 });
  } else if (suit === 'gruen') { // Wald: Blätter-Rascheln + sanfter Wind
    sfxCrackle(13, 1.5, { type: 'highpass', f0: 3400, gain: 0.028 });
    noiseHit(1.8, { f0: 500, f1: 900, q: 1.2, gain: 0.055, attack: 0.5 });
  } else if (suit === 'gelb') { // gleißendes Licht: heller Schimmer + Sand-Wind
    tone(1568, 1568, 1.5, { gain: 0.028, attack: 0.35 });
    tone(2093, 2093, 1.3, { gain: 0.02, attack: 0.4, delay: 0.12 });
    noiseHit(1.8, { type: 'highpass', f0: 2600, f1: 4200, gain: 0.045, attack: 0.3 });
  } else { // Fallback: dunkler Zauber-Klang
    [146.8, 220, 293.7, 349.2].forEach((f, i) =>
      tone(f, f, 0.95, { type: 'triangle', gain: 0.055, attack: 0.22, delay: i * 0.05 }));
    tone(1174.7, 587.3, 0.55, { gain: 0.03, attack: 0.06, delay: 0.1 });
  }
}
function sfxForCard(cardId) {
  const c = CARDS[cardId];
  const key = c ? (c.special || c.kind) : null;
  sfxCard(0, key && SPECIAL_SFX[key] ? 0.10 : 0.16);
  if (!key || !SPECIAL_SFX[key]) return;
  setTimeout(() => {
    // Magier bekommen ihren Farb-Sound; bei „Animationen
    // reduzieren“ bleiben auch die Effekt-Sounds stumm.
    // Alle Effekt-Töne laufen über den eigenen Karten-Effekte-Kanal
    // (Regler „Karten-Effekte“ in den Optionen).
    if (motionReduced()) return;
    withSfxBus('fx', () => {
      if (key === 'zauberer') fxSfxZauberer(c.suit);
      else SPECIAL_SFX[key]();
    });
  }, 55);
}
// Spielstand beobachten: neue Karten, Rundenbeginn, Trumpf, Einsammeln.
// Erster gesehener Stand (Wiedereinstieg) macht keine Geräusche für Altes.
let audioPrev = null;
const audioPlayedKeys = new Set();
// Ausgelöschte Sonderkarte (v129, Dennis-Bug): Liegt ein Bannkreis
// FRÜHER im Stich als diese Karte, hat der Bannkreis sie zerstört –
// sie darf KEINERLEI Wirkung zeigen: keine Effekt-Animation, kein
// Sound, keine Meldung (die Engine wertet sie auch nicht). Der
// gemeldete Fall: Ein vom Bannkreis zerstörter Riss spielte trotzdem
// seine Einsaug-Animation samt „in den Riss gerissen“-Meldung.
function destroyedOnEntry(s, play) {
  const c = CARDS[play.cardId] || {};
  if (!(c.kind === 'special' || c.kind === 'zauberer' || c.special === 'gestaltenwandler')) return false;
  if (c.special === 'bannkreis') return false;
  const trick = s.trick || [];
  const idx = trick.indexOf(play);
  return trick.slice(0, idx < 0 ? trick.length : idx)
    .some(x => (CARDS[x.cardId] || {}).special === 'bannkreis');
}
function observeAudioState(s) {
  if (!s || s.mySeat === null || s.mySeat === undefined) { audioPrev = null; return; }
  const plays = (s.trick || []).map(p => `${s.round}:${p.cardId}`);
  if (!audioPrev || audioPrev.id !== s.id) {
    audioPrev = { id: s.id, round: s.round, phase: s.phase, trumpCard: s.trumpCard };
    plays.forEach(k => audioPlayedKeys.add(k));
    return;
  }
  if (s.round > audioPrev.round && s.phase !== 'lobby') {
    sfxShuffle();
    if (s.trumpCard) sfxFlip(0.55);
    if (s.phase === 'trumpChoice' && s.pending && s.pending.reason === 'werwolf')
      setTimeout(() => withSfxBus('fx', () => SPECIAL_SFX.werwolf()), 700);
  } else if (s.trumpCard && s.trumpCard !== audioPrev.trumpCard && s.phase === 'trumpChoice') {
    sfxFlip(0);
    if (s.pending && s.pending.reason === 'werwolf') setTimeout(() => withSfxBus('fx', () => SPECIAL_SFX.werwolf()), 250);
  }
  for (const p of (s.trick || [])) {
    const key = `${s.round}:${p.cardId}`;
    if (!audioPlayedKeys.has(key)) {
      audioPlayedKeys.add(key);
      if (!destroyedOnEntry(s, p)) sfxForCard(p.cardId); // ausgelöscht = stumm (v129)
    }
  }
  if (audioPrev.phase === 'trickEnd' && s.phase !== 'trickEnd') sfxCollect();
  audioPrev = { id: s.id, round: s.round, phase: s.phase, trumpCard: s.trumpCard };
}
function sfxOwnCard(cardId) { // eigene Karte sofort, State-Abgleich deduppt danach
  if (state) audioPlayedKeys.add(`${state.round}:${cardId}`);
  sfxForCard(cardId);
}
// ---------- Effekt-Animationen (Sonderkarten + Magier) ----------
// Dennis (Präzisierung): Die Effekte sollen KRASS und KINOREIF wirken
// und zur dunklen Kartenkunst passen – düster, realistisch,
// atmosphärisch: Licht, Schatten, Partikel, Sog, echte Flammen. Keine
// bunten Comic-Partikel, keine fliegenden Feuerbälle, keine
// Spielzeug-Ästhetik. Weltenfresser = kosmische Endzeit: Weltraum-
// Schwarz, ein gleißender Lichtbruch wie ein berstender Stern,
// dunkle Blitzwolken und ein Schwarm fliegender Gesteinsbrocken/
// Asteroiden über dem Tisch; Riss = gleißender
// Realitätsriss, der Luft-Partikel einsaugt; Roter Magier = dunkle,
// realistische Flammen, die auflodern. Darstellung (Dennis,
// Richtungswechsel): Die Effekte laufen wieder DIREKT AM TISCH an
// der normal großen gespielten Karte (wie v98) – die kurz
// eingeführte Groß-Karten-Darstellung ist wieder entfernt. Die Effekt-Wucht bleibt: Partikel nehmen ordentlich
// Raum um die Tisch-Karte ein (fxSpread). Technik: eine Canvas-
// Partikel-Engine (Sog, Glut, Flammen, Nebel, Blätter, Sand, Tropfen,
// Funken, Gesteinsbrocken) plus wenige DOM-Elemente für die Kino-
// Momente (Blitzwolken/Gleißlicht, Riss, Mond, Lichtstrahlen).
// Dauer ca. 1,5–2 s, blockiert nichts (pointer-events: none), per
// Tippen sofort überspringbar, und bei „Animationen reduzieren“
// (Option oder System) bleibt alles aus.
let fxLayer = null, fxTimers = [];
function ensureFxLayer() {
  if (fxLayer && fxLayer.isConnected) return fxLayer;
  fxLayer = document.createElement('div');
  fxLayer.id = 'fx-layer';
  document.body.appendChild(fxLayer);
  return fxLayer;
}
function clearCardFx() {
  fxTimers.forEach(clearTimeout); fxTimers = [];
  fxSpread = 1;
  fxParts.length = 0; fxWisps.length = 0;
  if (fxCtx && fxCanvas) fxCtx.clearRect(0, 0, innerWidth, innerHeight);
  if (fxLayer) fxLayer.querySelectorAll('.fx').forEach(el => el.remove());
  document.querySelectorAll('.fx-sucked,.fx-flip').forEach(el => {
    el.classList.remove('fx-flip');
    // Eingesaugte Stich-Karten bleiben abgeräumt (siehe
    // fxSuckedTrickKey) – sonst poppen sie beim Antippen zurück.
    if (!fxSuckedTrickKey) el.classList.remove('fx-sucked');
  });
  const tb = document.querySelector('.trumpbox.fx-trump-pulse');
  if (tb) tb.classList.remove('fx-trump-pulse');
}
document.addEventListener('pointerdown', () => {
  if (fxLayer && (fxParts.length || fxWisps.length || fxLayer.querySelector('.fx'))) clearCardFx();
}, true);
function fxLater(fn, ms) { const t = setTimeout(fn, ms); fxTimers.push(t); return t; }
function fxAnchor(cardId) {
  // Anker: gespielte Karte auf dem Tisch, sonst Tischmitte.
  if (cardId) {
    const el = document.querySelector(`.trick-layer .seat-card[data-zoom-card="${cardId}"]`);
    if (el) { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  }
  const t = document.querySelector('.table');
  if (t) { const r = t.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  return { x: innerWidth / 2, y: innerHeight / 2 };
}
function fxEl(cls, x, y, vars) {
  const el = document.createElement('div');
  el.className = 'fx ' + cls;
  el.style.left = x + 'px'; el.style.top = y + 'px';
  if (vars) for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v);
  ensureFxLayer().appendChild(el);
  return el;
}
function fxGlow(x, y, color, big) {
  // Weiches, dunkles Licht (Screen-Blend) – kein bunter Blitz.
  const g = fxEl('fx-glow' + (big ? ' big' : ''), x, y, { '--c': color });
  fxLater(() => g.remove(), 2100);
}
// Streu-Faktor der Effekt-Rezepte um die Tisch-Karte (wird in
// playCardFx auf 2.0 gesetzt und danach auf 1 zurückgestellt).
// WICHTIG: Diese Deklaration darf NICHT wieder verloren gehen –
// app.js läuft im Strict Mode, und ohne sie wirft jede Zuweisung
// einen ReferenceError, der ALLE Karten-Effekte lautlos killt
// (genau so in v102 passiert: Deklaration fiel dem Spotlight-
// Rauswurf zum Opfer, Effekte + Effekt-Sounds waren tot).
let fxSpread = 1;
// ----- Karten-Rahmen direkt am Tisch -----
// Die Show-Effekte, die früher die große Spotlight-Karte selbst
// betrafen (Abdunkeln, Gleiß-Rahmen, Kalt-Rahmen, Geister-Fade,
// Kippen, Gewinner-Rahmen), laufen jetzt an der gespielten Karte
// auf dem Tisch: fxTableClass liefert dafür die passende Klasse
// (CSS: .seat-card.fx-t-*).
function fxTableClass(c) {
  if (c.kind === 'zauberer') return 'fx-t-winner';
  switch (c.special) {
    case 'drache': return 'fx-t-dim';
    case 'fee': return 'fx-t-cold';
    case 'bombe': case 'werwolf': case 'fluchweberin': return 'fx-t-gleam';
    case 'nebel': return 'fx-t-ghost';
    case 'umkehr': return 'fx-t-tilt';
    case 'farbwechsel': return 'fx-t-shift';
    case 'jongleur': return 'fx-t-winner';
    default: return '';
  }
}
function fxFit(el, w, h) {
  // DOM-Effekt auf die Größe der großen Karte ziehen.
  el.style.width = Math.round(w) + 'px';
  if (h) el.style.height = Math.round(h) + 'px';
  return el;
}
function fxRgb(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}
// ----- Canvas-Partikel-Engine -----
// Ein einziges Canvas über dem Tisch, weiche Licht-Sprites (radiale
// Verläufe), einfache Physik je Partikeltyp. Partikelzahl gedeckelt,
// DPR auf 1,5 begrenzt (Handy-Performance), rAF läuft nur, solange
// Partikel leben.
let fxCanvas = null, fxCtx = null, fxParts = [], fxWisps = [], fxRaf = 0, fxLastTs = 0;
const FX_MAX_PARTS = 320;
function ensureFxCanvas() {
  const layer = ensureFxLayer();
  if (fxCanvas && fxCanvas.isConnected) return fxCanvas;
  fxCanvas = document.createElement('canvas');
  fxCanvas.id = 'fx-canvas';
  layer.appendChild(fxCanvas);
  fxCtx = fxCanvas.getContext('2d');
  fxSizeCanvas();
  return fxCanvas;
}
function fxSizeCanvas() {
  if (!fxCanvas || !fxCtx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  fxCanvas.width = Math.round(innerWidth * dpr);
  fxCanvas.height = Math.round(innerHeight * dpr);
  fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', () => { if (fxCanvas && fxCanvas.isConnected) fxSizeCanvas(); });
const fxSprites = {};
function fxSprite(rgb) {
  if (fxSprites[rgb]) return fxSprites[rgb];
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${rgb},1)`);
  gr.addColorStop(0.28, `rgba(${rgb},.5)`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return (fxSprites[rgb] = c);
}
function fxRun() {
  if (fxRaf || !fxCtx) return;
  fxLastTs = 0;
  const step = ts => {
    fxRaf = requestAnimationFrame(step);
    const dt = Math.min(0.05, fxLastTs ? (ts - fxLastTs) / 1000 : 0.016);
    fxLastTs = ts;
    fxTick(dt);
    if (!fxParts.length && !fxWisps.length) {
      cancelAnimationFrame(fxRaf); fxRaf = 0;
      fxCtx.clearRect(0, 0, innerWidth, innerHeight);
    }
  };
  fxRaf = requestAnimationFrame(step);
}
function fxAdd(p) {
  ensureFxCanvas();
  if (fxParts.length < FX_MAX_PARTS) fxParts.push(p);
  fxRun();
}
const fxRnd = Math.random;
function fxP(type, x, y, o) {
  return Object.assign({
    type, x, y, vx: 0, vy: 0, age: 0, delay: 0, life: 1.4, size: 8,
    c: '230,200,119', a: 0.2, seed: fxRnd() * 100, rot: 0, vr: 0,
    tx: 0, ty: 0, cx: 0, cy: 0, ang: 0, rad: 0,
  }, o || {});
}
function fxTick(dt) {
  const g = fxCtx; if (!g) return;
  g.clearRect(0, 0, innerWidth, innerHeight);
  // Irrlicht: eine schwebende, flackernde Lichtkugel mit Schweif.
  for (let i = fxWisps.length - 1; i >= 0; i--) {
    const w = fxWisps[i];
    w.age += dt;
    if (w.age >= w.life) { fxWisps.splice(i, 1); continue; }
    const t = w.age / w.life;
    const x = w.cx + Math.sin(w.age * 2.2 + w.seed) * 38;
    const y = w.cy + Math.sin(w.age * 3.1 + w.seed * 2) * 18 - w.age * 12;
    const flick = 0.55 + 0.45 * Math.sin(w.age * 23 + w.seed) * Math.sin(w.age * 7.3);
    const fade = Math.min(1, t * 5) * Math.min(1, (1 - t) * 4);
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = Math.max(0, 0.5 * flick * fade);
    g.drawImage(fxSprite('159,232,255'), x - 30, y - 30, 60, 60);
    g.globalAlpha = Math.max(0, 0.85 * flick * fade);
    g.drawImage(fxSprite('245,254,255'), x - 9, y - 9, 18, 18);
    g.globalAlpha = 1;
    w.acc = (w.acc || 0) + dt;
    if (w.acc > 0.04 && fxParts.length < FX_MAX_PARTS) {
      w.acc = 0;
      fxParts.push(fxP('mote', x, y, { vx: (fxRnd() - .5) * 8, vy: 6 + fxRnd() * 10, life: .8, size: 12, c: '170,235,255' }));
    }
  }
  for (let i = fxParts.length - 1; i >= 0; i--) {
    const p = fxParts[i];
    if (p.delay > 0) { p.delay -= dt; continue; }
    p.age += dt;
    const t = p.age / p.life;
    if (t >= 1 || fxStepPart(g, p, dt, t) === false) fxParts.splice(i, 1);
  }
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
}
// Ein Partikel einen Schritt bewegen + zeichnen. false = sofort tot
// (z. B. vom Riss verschluckt).
function fxStepPart(g, p, dt, t) {
  switch (p.type) {
    case 'flame': { // dunkle Flamme: lodert auf, flackert, frisst sich hoch
      p.vy -= 26 * dt;
      p.x += (p.vx + Math.sin(p.age * 9 + p.seed) * 16) * dt;
      p.y += p.vy * dt;
      const fl = 0.6 + 0.4 * Math.sin(p.age * 27 + p.seed * 3);
      const s = p.size * (1 - t * 0.55);
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = Math.max(0, Math.sin(Math.PI * Math.min(1, t * 1.25)) * 0.5 * fl);
      g.drawImage(fxSprite(p.c), p.x - s / 2, p.y - s / 2, s, s);
      return true;
    }
    case 'ember': { // Glut: steigt langsam, glimmt flackernd
      p.x += (p.vx + Math.sin(p.age * 3 + p.seed) * 10) * dt;
      p.y += p.vy * dt;
      const tw = 0.3 + 0.7 * Math.abs(Math.sin(p.age * 6 + p.seed));
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = (1 - t) * tw * 0.9;
      g.drawImage(fxSprite(p.c), p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      return true;
    }
    case 'smoke': case 'mist': { // Rauch/Nebel: wächst, treibt, verweht
      p.x += p.vx * dt; p.y += p.vy * dt;
      const s = p.size * (0.55 + t * 1.5);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = Math.max(0, p.a * Math.sin(Math.PI * Math.min(1, t * 1.15)));
      g.drawImage(fxSprite(p.c), p.x - s / 2, p.y - s / 2, s, s);
      return true;
    }
    case 'suck': { // Sog: Partikel beschleunigt in den Zielpunkt, als Lichtstreifen
      const dx = p.tx - p.x, dy = p.ty - p.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < 14) return false;
      p.vx += (dx / d) * 640 * dt; p.vy += (dy / d) * 640 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = `rgba(${p.c},${0.2 + 0.7 * (1 - Math.min(1, d / 230))})`;
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
      g.lineTo(p.x, p.y);
      g.stroke();
      g.globalAlpha = 0.5;
      g.drawImage(fxSprite(p.c), p.x - 4, p.y - 4, 8, 8);
      g.globalAlpha = 1;
      return true;
    }
    case 'mote': { // Staub/Lichtpunkt in der Luft: treibt und glimmt
      p.x += (p.vx + Math.sin(p.age * 1.7 + p.seed) * 6) * dt;
      p.y += p.vy * dt;
      const tw = 0.25 + 0.75 * Math.abs(Math.sin(p.age * 4 + p.seed));
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = (1 - t * 0.7) * tw * 0.55;
      g.drawImage(fxSprite(p.c), p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      return true;
    }
    case 'leaf': { // dunkles Blatt: segelt schaukelnd zu Boden
      p.vy = Math.min(p.vy + 6 * dt, 44);
      p.x += (p.vx + Math.sin(p.age * 2.4 + p.seed) * 22) * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      g.globalCompositeOperation = 'source-over';
      g.save();
      g.translate(p.x, p.y); g.rotate(p.rot);
      g.globalAlpha = 0.85 * Math.min(1, t * 6) * Math.min(1, (1 - t) * 3);
      g.fillStyle = `rgb(${p.c})`;
      g.beginPath(); g.ellipse(0, 0, p.size, p.size * 0.42, 0, 0, Math.PI * 2); g.fill();
      g.restore();
      g.globalAlpha = 1;
      return true;
    }
    case 'sand': { // Sandflug: lange, feine Streifen waagerecht durchs Licht
      p.x += p.vx * dt; p.y += (p.vy + Math.sin(p.age * 2.6 + p.seed) * 7) * dt;
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.55 * Math.min(1, t * 7) * (1 - t * 0.55);
      g.fillStyle = `rgb(${p.c})`;
      g.fillRect(p.x - p.size * 3.2, p.y, p.size * 6.4, Math.max(1.1, p.size * 0.55));
      return true;
    }
    case 'drop': { // Wassertropfen: fällt als feiner Strich
      p.vy += 620 * dt;
      p.y += p.vy * dt;
      g.globalCompositeOperation = 'source-over';
      g.strokeStyle = `rgba(${p.c},${0.5 * (1 - t * 0.5)})`;
      g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(p.x, p.y - p.vy * 0.03); g.lineTo(p.x, p.y); g.stroke();
      return true;
    }
    case 'bubble': { // Luftblase im Tiefwasser: steigt schaukelnd auf
      p.vy = Math.max(p.vy - 30 * dt, -52);
      p.x += (p.vx + Math.sin(p.age * 3.2 + p.seed) * 9) * dt;
      p.y += p.vy * dt;
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 0.5 * Math.min(1, t * 6) * Math.min(1, (1 - t) * 3);
      g.strokeStyle = `rgba(${p.c},.75)`;
      g.lineWidth = 1;
      g.beginPath(); g.arc(p.x, p.y, p.size * 0.32, 0, Math.PI * 2); g.stroke();
      g.globalAlpha = 0.65 * Math.min(1, (1 - t) * 3);
      g.fillStyle = `rgba(235,248,255,.8)`;
      g.beginPath(); g.arc(p.x - p.size * 0.1, p.y - p.size * 0.12, p.size * 0.09, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
      return true;
    }
    case 'spark': { // kalter Stahlfunke (Klingentänzer)
      p.vy += 340 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = `rgba(${p.c},${0.85 * (1 - t)})`;
      g.lineWidth = 1.3;
      g.beginPath(); g.moveTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03); g.lineTo(p.x, p.y); g.stroke();
      return true;
    }
    case 'spiral': { // Sturm-Trümmer: spiralförmig nach innen gerissen
      p.ang += 5.2 * dt; p.rad -= 60 * dt;
      if (p.rad < 10) return false;
      p.x = p.cx + Math.cos(p.ang) * p.rad;
      p.y = p.cy + Math.sin(p.ang) * p.rad * 0.82;
      g.globalCompositeOperation = 'source-over';
      g.save();
      g.translate(p.x, p.y); g.rotate(p.ang);
      g.globalAlpha = 0.75 * Math.min(1, t * 5);
      g.fillStyle = `rgb(${p.c})`;
      g.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      g.restore();
      g.globalAlpha = 1;
      return true;
    }
    case 'rock': { // Gesteinsbrocken/Asteroid: taumelt rotierend
      // durchs Bild, leichtes Driften; dunkles, fast schwarzes
      // Gestein mit kühler Lichtkante (feste Lichtrichtung von
      // rechts oben – Richtung des Lichtbruchs).
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += Math.sin(p.age * 1.3 + p.seed) * 5 * dt;
      p.rot += p.vr * dt;
      g.globalCompositeOperation = 'source-over';
      g.save();
      g.translate(p.x, p.y); g.rotate(p.rot);
      g.globalAlpha = (0.45 + 0.55 * (p.d || 0.7)) * Math.min(1, t * 6) * Math.min(1, (1 - t) * 3.2);
      const r = p.size;
      g.fillStyle = `rgb(${p.c})`;
      g.beginPath();
      g.moveTo(-r, -r * 0.35);
      g.lineTo(-r * 0.3, -r * 0.9);
      g.lineTo(r * 0.55, -r * 0.62);
      g.lineTo(r * 0.95, r * 0.1);
      g.lineTo(r * 0.35, r * 0.8);
      g.lineTo(-r * 0.6, r * 0.72);
      g.closePath(); g.fill();
      g.strokeStyle = 'rgba(196,208,238,.5)';
      g.lineWidth = Math.max(1, r * 0.09);
      g.beginPath();
      g.moveTo(-r * 0.3, -r * 0.9);
      g.lineTo(r * 0.55, -r * 0.62);
      g.lineTo(r * 0.95, r * 0.1);
      g.stroke();
      g.restore();
      g.globalAlpha = 1;
      return true;
    }
    case 'blood': { // zäher Sog zum Bluttrinker: dunkles Rot, schwer
      const dx = p.tx - p.x, dy = p.ty - p.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < 12) return false;
      p.vx += (dx / d) * 210 * dt;
      p.vy += (dy / d) * 210 * dt + 26 * dt;
      p.vx *= Math.max(0, 1 - 1.6 * dt); p.vy *= Math.max(0, 1 - 1.2 * dt);
      p.x += p.vx * dt; p.y += p.vy * dt;
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.42 * Math.min(1, t * 4);
      g.drawImage(fxSprite(p.c), p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      g.globalAlpha = 1;
      return true;
    }
  }
  return true;
}
// ----- Partikel-Rezepte je Effekt -----
function fxFlames(x, y) {
  // Dunkle, realistische Flammen: lodern von der Karte auf, dazu
  // Rauch und Glut – keine Feuerbälle.
  const cols = ['255,96,22', '255,140,40', '190,34,8', '255,176,58'];
  const fs = 0.85 + 0.4 * fxSpread;
  for (let i = 0; i < 18; i++)
    fxAdd(fxP('flame', x + (fxRnd() - .5) * 54 * fxSpread, y + 16 + fxRnd() * 10, {
      vx: (fxRnd() - .5) * 12, vy: -(46 + fxRnd() * 66), life: 1 + fxRnd() * 0.7,
      size: (44 + fxRnd() * 46) * fs, c: cols[i % cols.length], delay: fxRnd() * 0.22,
    }));
  for (let i = 0; i < 6; i++)
    fxAdd(fxP('smoke', x + (fxRnd() - .5) * 40, y - 6, {
      vx: (fxRnd() - .5) * 10, vy: -(20 + fxRnd() * 18), life: 1.6 + fxRnd() * 0.5,
      size: 60 + fxRnd() * 50, c: '12,10,12', a: 0.32, delay: 0.25 + fxRnd() * 0.3,
    }));
  fxEmbers(x, y, 9);
}
function fxEmbers(x, y, n, spread) {
  const sp = Math.min((spread || 70) * fxSpread, Math.min(innerWidth, innerHeight) * 0.7);
  for (let i = 0; i < (n || 12); i++)
    fxAdd(fxP('ember', x + (fxRnd() - .5) * sp, y + (fxRnd() - .5) * 30, {
      vx: (fxRnd() - .5) * 16, vy: -(14 + fxRnd() * 34), life: 1.3 + fxRnd() * 0.8,
      size: 5 + fxRnd() * 6, c: fxRnd() < .6 ? '255,110,30' : '200,50,16', delay: fxRnd() * 0.35,
    }));
}
function fxSuction(x, y, rgb, n) {
  // Luft-Partikel werden sichtbar in den Punkt gesaugt (Riss, Dieb) –
  // aus weitem Radius, deutlich über die große Karte hinaus.
  for (let i = 0; i < (n || 30); i++) {
    const ang = fxRnd() * Math.PI * 2, rad = Math.min((80 + fxRnd() * 130) * fxSpread, 460);
    fxAdd(fxP('suck', x + Math.cos(ang) * rad, y + Math.sin(ang) * rad * 0.8, {
      life: 1.5 + fxRnd() * 0.4, size: 8, c: rgb, tx: x, ty: y, delay: fxRnd() * 0.3,
    }));
  }
}
function fxMistAt(x, y, rgb, n, dark) {
  const ms = 0.8 + 0.25 * fxSpread;
  for (let i = 0; i < (n || 6); i++)
    fxAdd(fxP('mist', x + (fxRnd() - .5) * 120 * fxSpread, y + (fxRnd() - .5) * 36, {
      vx: (fxRnd() - .5) * 22, vy: -(2 + fxRnd() * 6), life: 1.7 + fxRnd() * 0.5,
      size: (110 + fxRnd() * 90) * ms, c: rgb, a: dark ? 0.3 : 0.15, delay: fxRnd() * 0.25,
    }));
}
function fxColdWater(x, y) {
  // Tiefwasser wie in der Show: Blasen steigen auf, kalter Nebel am
  // Boden, wenige kalte Lichtpunkte – kein Regen von oben.
  for (let i = 0; i < 16; i++)
    fxAdd(fxP('bubble', x + (fxRnd() - .5) * 95 * fxSpread, y + 40 + fxRnd() * 45, {
      vx: (fxRnd() - .5) * 8, vy: -(8 + fxRnd() * 22), life: 1.5 + fxRnd() * 0.6, size: 7 + fxRnd() * 11, c: '170,215,245', delay: fxRnd() * 0.45,
    }));
  fxMistAt(x, y + 14 * fxSpread, '86,110,134', 6);
  fxMotes(x, y, '150,190,225', 7);
}
function fxForest(x, y) {
  // Wald: dunkle Blätter segeln herab, grüner Nebel, Sporen im Licht.
  const greens = ['46,74,32', '62,94,42', '34,54,24'];
  for (let i = 0; i < 13; i++)
    fxAdd(fxP('leaf', x + (fxRnd() - .5) * 110 * fxSpread, y - 40 - fxRnd() * 40, {
      vx: (fxRnd() - .5) * 14, vy: 12 + fxRnd() * 16, life: 1.6 + fxRnd() * 0.5,
      size: 5 + fxRnd() * 5, c: greens[i % greens.length],
      rot: fxRnd() * 6.3, vr: (fxRnd() - .5) * 5, delay: fxRnd() * 0.35,
    }));
  fxMistAt(x, y + 10 * fxSpread, '52,74,44', 5);
  fxMotes(x, y, '140,170,105', 6);
}
function fxSand(x, y) {
  // Sandflug wie in der Show: Streifen peitschen waagerecht durchs
  // gleißende Licht, von links nach rechts über die große Karte.
  for (let i = 0; i < 26; i++)
    fxAdd(fxP('sand', x - 120 * fxSpread + fxRnd() * 50 * fxSpread, y + (fxRnd() - .5) * 105 * fxSpread, {
      vx: 130 + fxRnd() * 120, vy: (fxRnd() - .5) * 14, life: 1 + fxRnd() * 0.6,
      size: 1.5 + fxRnd() * 1.6, c: '232,201,110', delay: fxRnd() * 0.45,
    }));
}
function fxMotes(x, y, rgb, n) {
  for (let i = 0; i < (n || 10); i++)
    fxAdd(fxP('mote', x + (fxRnd() - .5) * 130 * fxSpread, y + (fxRnd() - .5) * 70 * fxSpread, {
      vx: (fxRnd() - .5) * 10, vy: (fxRnd() - .5) * 8, life: 1.4 + fxRnd() * 0.6,
      size: 8 + fxRnd() * 8, c: rgb, delay: fxRnd() * 0.3,
    }));
}
function fxSparks(x, y) {
  for (let i = 0; i < 14; i++) {
    const ang = fxRnd() * Math.PI * 2, sp = (90 + fxRnd() * 170) * (0.8 + 0.3 * fxSpread);
    fxAdd(fxP('spark', x, y, {
      vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 40, life: .5 + fxRnd() * .45,
      size: 8, c: '205,228,245', delay: fxRnd() * 0.12,
    }));
  }
}
function fxSpiralDebris(x, y) {
  for (let i = 0; i < 22; i++)
    fxAdd(fxP('spiral', x, y, {
      life: 1.3 + fxRnd() * 0.5, size: 3 + fxRnd() * 4,
      c: fxRnd() < .5 ? '16,20,27' : '110,126,148',
      ang: fxRnd() * Math.PI * 2, rad: (55 + fxRnd() * 75) * fxSpread, cx: x, cy: y, delay: fxRnd() * 0.25,
    }));
}
function fxStars(x, y) {
  // Kosmische Endzeit (Weltenfresser): ferner Sternenstaub und ein
  // paar kalte Sterne im tiefen Schwarz – dezent düster, kein
  // funkelndes Sternenmeer. Nutzt den vorhandenen 'mote'-Typ
  // (treibt und glimmt langsam).
  for (let i = 0; i < 22; i++)
    fxAdd(fxP('mote', x + (fxRnd() - .5) * 190 * fxSpread, y + (fxRnd() - .5) * 120 * fxSpread, {
      vx: (fxRnd() - .5) * 4, vy: (fxRnd() - .5) * 3, life: 1.8 + fxRnd() * 0.5,
      size: 3 + fxRnd() * 5, c: fxRnd() < .25 ? '168,178,214' : '196,204,226', delay: fxRnd() * 0.3,
    }));
}
function fxBloodDrain(x, y) {
  // Dunkles Rot wird aus dem Stich zum Bluttrinker gezogen.
  for (let i = 0; i < 16; i++) {
    const ang = fxRnd() * Math.PI * 2, rad = (60 + fxRnd() * 70) * fxSpread;
    fxAdd(fxP('blood', x + Math.cos(ang) * rad, y + Math.sin(ang) * rad * 0.7, {
      life: 1.3 + fxRnd() * 0.4, size: 12 + fxRnd() * 12, c: '150,16,22', tx: x, ty: y, delay: fxRnd() * 0.3,
    }));
  }
}
// Gesteinsbrocken/Asteroiden (Weltenfresser): dunkle, eckige
// Brocken taumeln rotierend durchs Bild – nahe groß und schnell,
// ferne klein und langsam (Tiefenwirkung über das Tiefen-Feld d:
// vx/Größe/Drehzahl skalieren mit d, Alpha mit 0.45 + 0.55·d).
// Dazu dichte Partikelströme: Staub/Splitter und kalte Licht-
// teilchen, die in dieselbe Richtung mitgerissen werden – es muss
// nach zerberstender Welt aussehen.
function fxDebrisStorm(x, y) {
  for (let i = 0; i < 26; i++) {
    const d = 0.35 + fxRnd() * 0.65; // Tiefe: 0.35 fern … 1 nah
    const fromLeft = fxRnd() < 0.7;
    const dir = fromLeft ? 1 : -1;
    const sp = (60 + fxRnd() * 120) * d;
    fxAdd(fxP('rock', x - dir * (170 + fxRnd() * 150) * fxSpread, y + (fxRnd() - .5) * 190 * fxSpread, {
      vx: dir * sp, vy: (fxRnd() - .5) * 44 * d,
      life: 2.4 + fxRnd() * 0.8, size: (7 + fxRnd() * 15) * d, c: '26,24,30',
      rot: fxRnd() * 6.3, vr: (fxRnd() - .5) * 3.4 * d, d, dir, delay: fxRnd() * 0.85,
    }));
  }
  for (let i = 0; i < 44; i++) { // Staub-/Splitter-Strom
    const fromLeft = fxRnd() < 0.7;
    const dir = fromLeft ? 1 : -1;
    fxAdd(fxP('mote', x - dir * (150 + fxRnd() * 170) * fxSpread, y + (fxRnd() - .5) * 170 * fxSpread, {
      vx: dir * (55 + fxRnd() * 105), vy: (fxRnd() - .5) * 26,
      life: 1.9 + fxRnd() * 0.7, size: 4 + fxRnd() * 7,
      c: fxRnd() < .5 ? '148,140,132' : '120,116,124', delay: fxRnd() * 0.8,
    }));
  }
  for (let i = 0; i < 22; i++) { // kalte Lichtteilchen im Strom
    const fromLeft = fxRnd() < 0.7;
    const dir = fromLeft ? 1 : -1;
    fxAdd(fxP('mote', x - dir * (140 + fxRnd() * 150) * fxSpread, y + (fxRnd() - .5) * 150 * fxSpread, {
      vx: dir * (65 + fxRnd() * 115), vy: (fxRnd() - .5) * 22,
      life: 1.8 + fxRnd() * 0.6, size: 5 + fxRnd() * 8,
      c: fxRnd() < .5 ? '206,216,255' : '168,178,214', delay: fxRnd() * 0.7,
    }));
  }
}
function fxWispAt(x, y) {
  ensureFxCanvas();
  fxWisps.push({ cx: x, cy: y, age: 0, life: 1.9, seed: fxRnd() * 100, acc: 0 });
  fxRun();
}
const SUIT_FX_COLORS = {
  // Dunkle, entsättigte Töne passend zur Kartenkunst (kein Comic-Bunt).
  // [0] Licht, [1] Tiefe, [2] hell, [3] Trumpf-Rahmen.
  rot: ['#ff7a33', '#a32c0d', '#ffb03a', '#e0483e'],
  blau: ['#7fb0d6', '#33566e', '#b9d6ea', '#4a7a99'],
  gruen: ['#8aa864', '#3c5a2a', '#c9e2a4', '#55763c'],
  gelb: ['#e3c169', '#a8802f', '#f7ecc0', '#c9a227'],
};
function playCardFx(cardId, play, s, prevTrump) {
  if (motionReduced() || !cardId) return;
  const c = CARDS[cardId]; if (!c) return;
  // Nach dem Rendern ausführen, damit die Karte auf dem Tisch liegt.
  fxLater(() => {
    if (!state || state.id !== (s && s.id)) return;
    // Tisch-Darstellung (Dennis, Richtungswechsel – wieder wie
    // v98): Die Effekte laufen DIREKT AM TISCH an der normal großen
    // gespielten Karte; die Groß-Karten-Darstellung (Spotlight) ist
    // entfernt. Anker ist die Tisch-Position der gespielten Karte
    // (fxAnchor), die Effekt-Wucht bleibt großzügig (fxSpread 2.0):
    // Partikel/Effekt-Elemente nehmen ordentlich Raum um die
    // Tisch-Karte ein, an die Tisch-Darstellung angepasst. Die
    // Effekt-Designs sind die kinoreifen Fassungen inkl. Show-
    // Angleichung (v100). Die Karte selbst spielt über ihre Tisch-
    // Klasse mit (fxTableClass: Abdunkeln/Gleißen/Rahmen/Kippen).
    // Die Ebene fängt keine Tipps ab, das Spiel läuft dahinter
    // weiter; bei „Animationen reduzieren“ passiert gar nichts
    // (Guard oben in playCardFx).
    fxSpread = 2.0;
    const a = fxAnchor(cardId);
    const x = a.x, y = a.y;
    const cardEl = document.querySelector(`.trick-layer .seat-card[data-zoom-card="${cardId}"]`);
    const cw = cardEl ? cardEl.getBoundingClientRect().width : 84;
    const ch = cw / 0.719;
    const bc = { w: cw, h: ch };
    const tCls = fxTableClass(c);
    if (cardEl && tCls) {
      cardEl.classList.add(tCls);
      fxLater(() => cardEl.classList.remove(tCls), 2100);
    }
    if (c.kind === 'zauberer') {
      // Magier in Kartenfarbe – düster und atmosphärisch statt bunt.
      const suit = c.suit;
      if (suit === 'rot') { // dunkle, realistische Flammen lodern an
        // der Tisch-Karte auf, dazu flackerndes Feuerlicht (Show)
        const fl = fxEl('fx-firelight', x, y); fxLater(() => fl.remove(), 2100);
        fxGlow(x, y, 'rgba(255,92,20,.42)', true);
        fxFlames(x, y + bc.h * 0.30);
      } else if (suit === 'blau') { // Tiefwasser wie in der Show:
        // Lichtschacht von oben, Wellen am unteren Rand, Blasen
        const sh = fxEl('fx-shaft', x + bc.w * 0.2, y - bc.h * 0.3); fxFit(sh, bc.w * 0.55, bc.h * 1.1); fxLater(() => sh.remove(), 2100);
        for (const cls of ['fx-wave a', 'fx-wave b']) {
          const wv = fxEl(cls, x, y + bc.h * 0.52);
          wv.innerHTML = `<svg viewBox="0 0 720 80" preserveAspectRatio="none" aria-hidden="true"><path d="M0 34 C60 14 120 54 180 34 C240 14 300 54 360 34 C420 14 480 54 540 34 C600 14 660 54 720 34 L720 80 L0 80 Z" fill="${cls.endsWith(' b') ? '#123a63' : '#0d2c4d'}"/></svg>`;
          fxFit(wv, bc.w * 2.2); wv.style.height = '54px';
          fxLater(() => wv.remove(), 2100);
        }
        fxGlow(x, y, 'rgba(110,160,205,.4)', true);
        fxColdWater(x, y);
      } else if (suit === 'gruen') { // Wald wie in der Show: Ranken
        // zeichnen sich an den Seiten herab, Glühwürmchen treiben,
        // Blätter segeln, dunkler Nebel
        for (const cls of ['fx-vine l', 'fx-vine r']) {
          const vn = fxEl(cls, x + (cls.endsWith(' r') ? bc.w * 0.62 : -bc.w * 0.62), y - bc.h * 0.1);
          vn.innerHTML = `<svg viewBox="0 0 60 220" aria-hidden="true"><path d="M8 0 C34 36 6 66 28 104 C42 130 32 158 48 190" fill="none" stroke="#3e7d3a" stroke-width="3.5" stroke-linecap="round"/></svg>`;
          fxFit(vn, 54, bc.h * 0.85);
          fxLater(() => vn.remove(), 2100);
        }
        fxGlow(x, y, 'rgba(110,150,80,.36)', true);
        fxForest(x, y);
        fxMotes(x, y, '190,240,150', 8); // Glühwürmchen
      } else { // gelb: gleißende Sonne über der Karte und Sandflug
        // quer durchs Licht – wie in der Show (keine Strahlen-Fächer)
        const gl = fxEl('fx-glare', x, y - bc.h * 0.52); fxLater(() => gl.remove(), 2100);
        fxGlow(x, y, 'rgba(240,214,140,.45)', true);
        fxSand(x, y);
      }
      fxSpread = 1;
      return;
    }
    if (c.kind !== 'special') { fxSpread = 1; return; }
    switch (c.special) {
      case 'drache': { // Weltenfresser: kosmische Endzeit mit Wucht
        // (Dennis: „mehr nach Weltraum, gleißendes Licht, dunkle
        // Blitzwolken – nach Ende der Welt“ + „fliegende Partikel,
        // Gesteinsbrocken, Asteroiden“). Tiefes Weltraum-Schwarz um
        // den Tisch (fx-cine), schwere Blitzwolken über der Tisch-
        // Karte, ein gleißender Lichtbruch wie ein berstender Stern
        // – und ein Schwarm Gesteinsbrocken/Asteroiden taumelt durch
        // die Szene, mitgerissen von dichten Staub-/Lichtströmen:
        // eine zerberstende Welt. Der Drachen-Schatten bleibt nur
        // noch als schwacher, einmaliger Vorbeizug.
        // fx-cine deckt per CSS (inset: 0) den GANZEN Bildschirm ab –
        // die Verankerung muss 0,0 sein: Eine Inline-Position in der
        // Bildmitte würde das inset schlagen und die Abdunklung nur
        // ins untere rechte Viertel legen (schwarzer Kasten, v130).
        const cine = fxEl('fx-cine', 0, 0);
        fxLater(() => cine.remove(), 2100);
        const d = fxEl('fx-shadow-dragon', 0, 0);
        d.innerHTML = `<img src="${cardImg('sonder-drache')}" alt="">`;
        fxLater(() => d.remove(), 2100);
        for (const [cls, dy, wMul] of [['a', -0.34, 1.35], ['b', -0.26, 1.1], ['c', -0.42, 1.55]]) {
          const cb = fxEl('fx-stormcloud ' + cls, x, y + bc.h * dy);
          cb.innerHTML = '<i class="fx-bolt"></i>';
          fxFit(cb, bc.w * wMul); fxLater(() => cb.remove(), 2100);
        }
        const fl = fxEl('fx-flare', x, y - bc.h * 0.16); fxLater(() => fl.remove(), 2100);
        const br = fxEl('fx-starbreak', x, y - bc.h * 0.16); fxLater(() => br.remove(), 2100);
        fxGlow(x, y - bc.h * 0.16, 'rgba(214,224,255,.55)', true);
        fxStars(x, y);
        fxDebrisStorm(x, y);
        fxMistAt(x, y + bc.h * 0.30, '10,11,16', 3, true);
        break;
      }
      case 'bombe': { // Riss: gleißender Realitätsriss an der Tisch-
        // Karte, rotierende Lichtstrahlen dahinter, Partikel werden
        // sichtbar in den Riss gesaugt – wie in der Effekt-Show.
        const rays = fxEl('fx-rays', x, y); fxLater(() => rays.remove(), 2100);
        const glow = fxEl('fx-rift-glow', x, y); fxLater(() => glow.remove(), 2100);
        const r = fxEl('fx-rift', x, y); fxLater(() => r.remove(), 2000);
        fxSuction(x, y, '206,182,255', 34);
        fxMotes(x, y, '190,170,235', 8);
        break;
      }
      case 'farbwechsel': { // Wie in der Show: Die alte Trumpffarbe
        // wäscht zur Seite heraus, die neue flutet herein, Prisma-
        // Lichtbänder fegen über die Karte, der Trumpf-Rahmen glüht
        // in der neuen Farbe nach.
        const suit = play && play.choice;
        const col = SUIT_FX_COLORS[suit] || SUIT_FX_COLORS.gelb;
        const oldSuit = SUIT_FX_COLORS[prevTrump] ? prevTrump : 'blau';
        const wo = fxEl('fx-washout', x, y, { '--c': (SUIT_FX_COLORS[oldSuit] || SUIT_FX_COLORS.blau)[0] });
        fxLater(() => wo.remove(), 2000);
        const wi = fxEl('fx-washin', x, y, { '--c': col[0] });
        fxLater(() => wi.remove(), 2000);
        for (let i = 0; i < 3; i++) {
          const pr = fxEl('fx-prism p' + (i + 1), x, y - bc.h * (0.22 - i * 0.13));
          fxFit(pr, bc.w * 1.25); fxLater(() => pr.remove(), 2100);
        }
        fxGlow(x, y, col[0], true);
        fxMotes(x, y, fxRgb(col[0]), 10);
        const tb = document.querySelector('.trumpbox');
        if (tb && suit) {
          tb.style.setProperty('--fx-trump', (SUIT_FX_COLORS[suit] || [])[3] || '#e6c877');
          tb.classList.add('fx-trump-pulse');
          fxLater(() => tb.classList.remove('fx-trump-pulse'), 2000);
        }
        break;
      }
      case 'nebel': { // schwere, dunkle Nebelbänke um die Tisch-Karte
        // (drei Bänke in verschiedenen Höhen wie in der Show), die
        // Karte selbst versinkt geisterhaft im Grau (fx-t-ghost).
        for (const cls of ['fx-fog a', 'fx-fog b', 'fx-fog c']) { const f = fxFit(fxEl(cls, x, y), bc.w * 1.15); fxLater(() => f.remove(), 2300); }
        fxMistAt(x, y, '120,130,145', 7);
        break;
      }
      case 'umkehr': { // Wie in der Show: Die Welt kippt (fx-t-tilt an
        // der Tisch-Karte), eine goldene Krone sinkt auf den ersten
        // Gaukler herab, der Stich dreht sich um.
        const cr = fxEl('fx-crown', x, y - bc.h * 0.62);
        cr.textContent = '♛';
        fxLater(() => cr.remove(), 2100);
        fxGlow(x, y, 'rgba(196,164,90,.35)');
        fxMotes(x, y, '196,164,90', 8);
        document.querySelectorAll('.trick-layer .seat-card').forEach(el => el.classList.add('fx-flip'));
        fxLater(() => document.querySelectorAll('.fx-flip').forEach(el => el.classList.remove('fx-flip')), 1300);
        break;
      }
      case 'bannkreis': { // Wie in der Show: Ein goldener Runenkreis
        // fährt um die Tisch-Karte hoch, ein Lichtstoß geht durch
        // den Stich, ein schmaler Lichtstrahl fällt von oben.
        const beam = fxEl('fx-beam', x, y); fxFit(beam, bc.w * 0.8, bc.h * 1.5); fxLater(() => beam.remove(), 2100);
        const rc = fxEl('fx-runecircle', x, y);
        rc.innerHTML = `<svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="90" fill="none" stroke="#c9a35c" stroke-width="2.5"/><circle cx="100" cy="100" r="68" fill="none" stroke="#8a713f" stroke-width="1.5"/><g fill="#eed493" font-size="17" font-family="serif" text-anchor="middle"><text x="100" y="24">ᚦ</text><text x="184" y="107">ᚱ</text><text x="100" y="193">ᛟ</text><text x="16" y="107">ᛗ</text></g></svg>`;
        fxFit(rc, bc.w * 1.35, bc.w * 1.35);
        fxLater(() => rc.remove(), 2100);
        const sh = fxEl('fx-shock', x, y); fxLater(() => sh.remove(), 2100);
        fxGlow(x, y, 'rgba(196,164,90,.32)');
        fxMotes(x, y, '196,164,90', 12);
        break;
      }
      case 'dieb': { // Wie in der Show, aber deutlich GRÖSSER
        // (Dennis: „so klein, sieht man kaum hinter der Karte“):
        // Eine fast gleich große Geister-/Zweitkarte gleitet weit
        // sichtbar an der Dieb-Karte vorbei und wechselt den
        // Besitzer (mit Geister-Spur), ein großer goldener Glanz-
        // Blitz verrät die neu gelandete Karte, dazu ein Schatten-
        // Sog: Dunkelheit und Staub ziehen sichtbar zum Dieb.
        const dk = fxEl('fx-darkpull', x, y); fxLater(() => dk.remove(), 2100);
        const mini = fxEl('fx-mini-card trail big', x + bc.w * 0.55, y - bc.h * 0.30);
        mini.innerHTML = `<img src="${cardImg('rot-zauberer')}" alt="">`;
        fxFit(mini, bc.w * 0.92);
        fxLater(() => mini.remove(), 2100);
        const gl = fxEl('fx-glint big', x + bc.w * 0.40, y - bc.h * 0.22);
        fxLater(() => gl.remove(), 2100);
        fxSuction(x, y, '120,110,130', 14);
        fxMotes(x, y, '216,178,92', 9);
        break;
      }
      case 'jongleur': { // Klingentänzer: genau zwei Stahlblitze wie
        // in der Show – einer von links oben (−21°), einer von rechts
        // (+17°), dazwischen sprühen kalte Funken um die Tisch-Karte
        // (goldener Gewinner-Rahmen per fx-t-winner).
        const s1 = fxFit(fxEl('fx-slash big', x, y - bc.h * 0.17, { '--rot': '-21deg' }), bc.w * 1.8);
        fxLater(() => s1.remove(), 1500);
        const s2 = fxFit(fxEl('fx-slash big', x, y + bc.h * 0.05, { '--rot': '17deg' }), bc.w * 1.8);
        s2.style.animationDelay = '0.3s';
        fxLater(() => s2.remove(), 1800);
        fxGlow(x, y, 'rgba(180,205,228,.42)', true);
        fxSparks(x, y);
        fxSparks(x, y);
        break;
      }
      case 'wolke': { // Sturmwirbel: zwei gegenläufige dunkle
        // Sturm-Scheiben wie in der Show, Trümmer kreisen im Sog.
        const v = fxFit(fxEl('fx-storm', x, y), bc.w * 1.08, bc.w * 1.08); fxLater(() => v.remove(), 2100);
        const v2 = fxFit(fxEl('fx-storm b', x, y), bc.w * 0.72, bc.w * 0.72); fxLater(() => v2.remove(), 2100);
        fxSpiralDebris(x, y);
        fxMistAt(x, y, '96,112,134', 4);
        break;
      }
      case 'fee': { // Irrlicht: fast völlige Dunkelheit, eine einzige
        // kalte Lichtkugel mit expandierendem Halo-Ring über der
        // Tisch-Karte (kalter Rahmen per fx-t-cold) – wie in der Show.
        const halo = fxEl('fx-halo', x, y - bc.h * 0.12);
        fxLater(() => halo.remove(), 2100);
        fxGlow(x, y, 'rgba(150,220,255,.3)');
        fxWispAt(x, y - bc.h * 0.12);
        fxMotes(x, y, '170,235,255', 6);
        break;
      }
      case 'werwolf': { // Mondbestie wie in der Show: Der Mond geht
        // über der Karte auf, dunkle Wolkenbänder ziehen vorbei,
        // unten die Baumlinie mit zwei glühenden, blinzelnden Augen
        // und eine Nebelbank am Boden.
        const m = fxFit(fxEl('fx-moon', x + bc.w * 0.34, y - bc.h * 0.34), bc.w * 0.42, bc.w * 0.42); fxLater(() => m.remove(), 2100);
        for (const cls of ['fx-cloudband a', 'fx-cloudband b']) { const cb = fxFit(fxEl(cls, x + bc.w * 0.34, y - bc.h * 0.34), bc.w * 0.95); fxLater(() => cb.remove(), 2100); }
        const tl = fxEl('fx-treeline', x, y + bc.h * 0.52);
        tl.innerHTML = `<svg viewBox="0 0 600 70" preserveAspectRatio="none" aria-hidden="true"><path d="M0 70 L0 44 L28 44 L40 22 L52 44 L86 44 L98 14 L112 44 L150 44 L162 28 L176 44 L214 44 L228 18 L242 44 L282 44 L294 30 L308 44 L348 44 L360 12 L374 44 L412 44 L424 26 L438 44 L478 44 L490 20 L504 44 L540 44 L552 32 L566 44 L600 44 L600 70 Z" fill="#04070a"/></svg>`;
        fxFit(tl, bc.w * 2.3); tl.style.height = '52px';
        fxLater(() => tl.remove(), 2100);
        const ey = fxEl('fx-eyes', x - bc.w * 0.52, y + bc.h * 0.40);
        ey.innerHTML = '<span></span><span></span>';
        fxLater(() => ey.remove(), 2100);
        const f = fxFit(fxEl('fx-fog a', x, y + bc.h * 0.44), bc.w * 1.15); fxLater(() => f.remove(), 2300);
        fxGlow(x, y, 'rgba(170,195,220,.3)', true);
        fxMistAt(x, y + bc.h * 0.30, '110,128,150', 5);
        break;
      }
      case 'gestaltenwandler': { // Doppelgänger wie in der Show: Die
        // Karte teilt sich in zwei schimmernde Gestalten – eine
        // gleitet nach links, eine nach rechts –, dazwischen eine
        // pulsierende Lichtnaht.
        const seam = fxEl('fx-seam big', x, y); fxFit(seam, 4, bc.h * 1.3); fxLater(() => seam.remove(), 2000);
        for (const dir of ['l', 'r']) {
          const gh = fxFit(fxEl('fx-ghost big ' + dir, x, y), bc.w * 1.18);
          gh.innerHTML = `<img src="${cardImg(cardId)}" alt="">`;
          fxLater(() => gh.remove(), 2000);
        }
        fxGlow(x, y, 'rgba(140,120,175,.4)', true);
        fxMotes(x, y, '150,130,180', 10);
        break;
      }
      case 'fluchweberin': { // Wie in der Show: Ein Netz zieht sich
        // über die Szene, die Weberin lässt sich an ihrem Faden
        // herab und schaukelt, Gift-Lichtpunkte treiben.
        fxGlow(x, y, 'rgba(110,70,160,.35)');
        const web = fxEl('fx-web', x, y);
        web.innerHTML = `<svg viewBox="0 0 300 220" preserveAspectRatio="none" aria-hidden="true"><g stroke="rgba(200,160,255,.4)" stroke-width="1" fill="none"><line x1="150" y1="110" x2="150" y2="5"/><line x1="150" y1="110" x2="224" y2="36"/><line x1="150" y1="110" x2="255" y2="110"/><line x1="150" y1="110" x2="224" y2="184"/><line x1="150" y1="110" x2="150" y2="215"/><line x1="150" y1="110" x2="76" y2="184"/><line x1="150" y1="110" x2="45" y2="110"/><line x1="150" y1="110" x2="76" y2="36"/><polygon points="150,70 178,82 190,110 178,138 150,150 122,138 110,110 122,82"/><polygon points="150,35 203,57 225,110 203,163 150,185 97,163 75,110 97,57"/><polygon points="150,5 224,36 255,110 224,184 150,215 76,184 45,110 76,36"/></g></svg>`;
        fxFit(web, bc.w * 1.7, bc.h * 1.15);
        fxLater(() => web.remove(), 2100);
        const sp = fxEl('fx-spider', x - bc.w * 0.52, y - bc.h * 0.5);
        sp.innerHTML = `<svg viewBox="0 0 40 64" aria-hidden="true"><line x1="20" y1="0" x2="20" y2="17" stroke="rgba(220,200,255,.5)" stroke-width="1"/><g stroke="#0d0817" stroke-width="2" fill="none"><path d="M14 27 L4 19"/><path d="M14 31 L3 31"/><path d="M14 35 L5 43"/><path d="M26 27 L36 19"/><path d="M26 31 L37 31"/><path d="M26 35 L35 43"/></g><ellipse cx="20" cy="31" rx="6" ry="8" fill="#0a0612"/><circle cx="20" cy="21" r="3.5" fill="#0a0612"/></svg>`;
        fxLater(() => sp.remove(), 2100);
        fxMotes(x, y, '170,120,235', 10);
        fxMistAt(x, y, '18,12,26', 3, true);
        break;
      }
      case 'bluttrinker': { // Wie in der Show: Die Szene pulsiert
        // dunkelrot wie ein Herzschlag, ein roter Faden spannt sich
        // über die Karte, dunkles Rot wird aus dem Stich gesogen.
        const bv = fxEl('fx-bloodvig', innerWidth / 2, innerHeight / 2); fxLater(() => bv.remove(), 2100);
        const th = fxFit(fxEl('fx-bthread', x, y), bc.w * 1.35); fxLater(() => th.remove(), 2100);
        fxGlow(x, y, 'rgba(150,16,22,.4)');
        fxBloodDrain(x, y);
        fxMistAt(x, y, '20,6,8', 3, true);
        break;
      }
      default: fxMotes(x, y, '196,164,90', 8);
    }
    fxSpread = 1;
  }, 45);
}
// --- Eingesaugter Stich bleibt abgeräumt (Dennis-Befund) ---
// Nach der Riss-Einzieh-Animation poppten die Stich-Karten wieder
// in voller Größe auf den Tisch, weil die Klasse nach 1,4 s entfernt
// wurde (die Einsammel-Phase dauert länger) und weil Re-Renders den
// noch im Server-State stehenden Stich neu aufbauten. Deshalb wird
// der eingesaugte Stich hier per Schlüssel (Runde + gespielte
// Karten) als „abgeräumt“ markiert: render() zeichnet genau diesen
// Stich nicht mehr als Tisch-Karten, bis der nächste Stich beginnt.
// Die Animation selbst (Klasse fx-sucked, Timing, Sog-Partikel)
// bleibt unverändert; die separate „Letzter Stich“-Ansicht läuft
// über state.lastTrick und ist davon unberührt.
let fxSuckedTrickKey = null;
function trickRenderKey(s) {
  if (!s || !(s.trick || []).length) return null;
  return s.round + '|' + s.trick.map(p => p.seat + ':' + p.cardId).join(',');
}
function suckTrickCards(s) {
  // Riss: alle Karten im Stich ziehen zur Tischmitte zusammen.
  fxSuckedTrickKey = trickRenderKey(s); // Stich als abgeräumt markieren
  const layer = document.querySelector('.trick-layer');
  if (!layer) return;
  const lr = layer.getBoundingClientRect();
  const cx = lr.left + lr.width / 2, cy = lr.top + lr.height / 2;
  layer.querySelectorAll('.seat-card').forEach(el => {
    const r = el.getBoundingClientRect();
    el.style.setProperty('--sx', (cx - (r.left + r.width / 2)).toFixed(0) + 'px');
    el.style.setProperty('--sy', (cy - (r.top + r.height / 2)).toFixed(0) + 'px');
    el.classList.add('fx-sucked');
  });
  // Kein Entfernen der Klasse nach der Animation mehr: Die Karten
  // bleiben eingezogen (Fill-Modus hält den Endzustand), bis der
  // nächste Render den Tisch ohnehin neu aufbaut – dann greift die
  // Abräum-Markierung oben und der Stich taucht nicht wieder auf.
}
// Wie observeAudioState, nur für Effekte: neue Stich-Karten und das
// Stich-Ende beobachten (Riss-Einsauen läuft über das Stich-Ende).
let fxPrev = null;
const fxPlayedKeys = new Set();
function observeFxState(s) {
  if (!s || s.mySeat === null || s.mySeat === undefined) { fxPrev = null; return; }
  if (!fxPrev || fxPrev.id !== s.id) {
    fxPrev = { id: s.id, round: s.round, phase: s.phase, trump: s.trump };
    fxSuckedTrickKey = null; // neuer Tisch: keine alte Abräum-Markierung
    (s.trick || []).forEach(p => fxPlayedKeys.add(`${s.round}:${p.cardId}`));
    return;
  }
  for (const p of (s.trick || [])) {
    const key = `${s.round}:${p.cardId}`;
    if (!fxPlayedKeys.has(key)) {
      fxPlayedKeys.add(key);
      if (!destroyedOnEntry(s, p)) playCardFx(p.cardId, p, s, fxPrev.trump); // ausgelöscht = kein Effekt (v129)
    }
  }
  if (s.phase === 'trickEnd' && fxPrev.phase !== 'trickEnd'
      && s.lastTrick && s.lastTrick.reason === 'bombe') {
    // Der Riss hat den Stich geholt: Karten werden eingesaugt, dazu
    // reißt der Sog Luft-Partikel zur Tischmitte.
    if (!motionReduced()) fxLater(() => {
      suckTrickCards(s);
      const ctr = fxAnchor(null);
      fxSuction(ctr.x, ctr.y, '206,182,255', 16);
    }, 45);
  }
  fxPrev = { id: s.id, round: s.round, phase: s.phase, trump: s.trump };
}
// Tasten-/Klick-Töne: signifikanter Holz-/Stein-Anschlag mit dezenter
// Metall-/Glocken-Note, damit man den Tap klar hört. Menü (heller
// Holzklang), Zurück (tiefer Stein, fallend), Ansage (zwei helle
// Bestätigungs-Töne) und Haupt-Button (satter Klang) sind unterscheidbar.
// Karten haben ihr eigenes Geräusch.
function sfxClick(kind = 'normal') { // läuft über den Tasten-Töne-Kanal
  withSfxBus('click', () => sfxClickTone(kind));
}
function sfxClickTone(kind = 'normal') {
  if (kind === 'back') { // tiefer Stein-Anschlag, Ton fällt
    noiseHit(0.07, { type: 'lowpass', f0: 1100, f1: 320, gain: 0.22 });
    tone(210, 118, 0.14, { type: 'triangle', gain: 0.17, attack: 0.002 });
    bell(784, 0.22, 0.035, 0.01);
    tone(156, 104, 0.16, { type: 'triangle', gain: 0.10, attack: 0.002, delay: 0.07 });
  } else if (kind === 'bid') { // Ansage: heller Doppel-Ton aufwärts
    noiseHit(0.05, { f0: 1900, f1: 800, q: 0.8, gain: 0.16 });
    tone(392, 392, 0.12, { type: 'triangle', gain: 0.14, attack: 0.002 });
    bell(587.3, 0.34, 0.085, 0.055);
    bell(880, 0.3, 0.05, 0.11);
  } else if (kind === 'primary') { // Spiel starten: satter Holz + Glocke
    noiseHit(0.08, { f0: 1500, f1: 480, q: 0.8, gain: 0.24 });
    tone(294, 196, 0.18, { type: 'triangle', gain: 0.18, attack: 0.002 });
    bell(1174.7, 0.5, 0.06, 0.02);
  } else { // Menü: klarer Holz-Anschlag + dezente Metall-Note
    noiseHit(0.06, { f0: 1700, f1: 620, q: 0.8, gain: 0.20 });
    tone(330, 220, 0.11, { type: 'triangle', gain: 0.15, attack: 0.002 });
    bell(1318.5, 0.26, 0.04, 0.01);
  }
}
document.addEventListener('pointerdown', e => {
  const btn = e.target.closest && e.target.closest('button');
  if (!btn || btn.disabled) return;
  if (btn.classList.contains('hcard') || btn.classList.contains('seat-card')
      || btn.classList.contains('zoomable')) return; // Karten: eigenes Geräusch
  if (btn.dataset && btn.dataset.bid !== undefined) return sfxClick('bid');
  if (btn.id === 'back-main' || btn.id === 'quit' || btn.id === 'quit-home'
      || btn.classList.contains('menu-back')) return sfxClick('back');
  if (btn.classList.contains('primary')) return sfxClick('primary');
  sfxClick('normal');
});
document.addEventListener('change', e => {
  if (e.target.matches && e.target.matches('select, input[type="checkbox"]')) sfxClick('normal');
});
// ---------- Animations-Übergänge zwischen den Bildschirmen ----------
// Deutliches Fade + Gleiten (ca. 520 ms, Buttons gestaffelt), Richtung nach Menü-Tiefe:
// vorwärts (Hauptmenü -> Setup/Optionen -> Lobby -> Spiel) gleitet von
// rechts rein, zurück (Beenden/Zurück-Buttons) von links. Animiert
// werden nur die gerade gerenderten Kind-Elemente von #app – neue
// Kinder aus dem Polling im Spiel bekommen keine Klasse und animieren
// nicht erneut. Eingaben bleiben die ganze Zeit möglich (kein Overlay,
// kein pointer-events-Block), Spielen selbst wird nicht verzögert.
let currentScreen = null;
let skipNextScreenAnimation = false;
const SCREEN_DEPTH = { main:1, setup:2, options:2, profile:2, ranking:2, achievements:2, daily:2, friends:2, join:2, lobby:3, game:4 };
function motionReduced() {
  return getOptions().reduceMotion
    || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
}
function animateScreen(direction) {
  if (motionReduced()) return;
  const cls = 'screen-enter-' + direction;
  // Banner + Menü-Buttons/Panel-Zeilen einzeln gestaffelt animieren,
  // sonst sieht man nur zwei Container kurz wackeln. Im Spiel nur Container.
  const nested = app.querySelectorAll('.main-menu > *:not(.lobby-strip), .menu-panel > *, .lobby-panel > *');
  const targets = nested.length ? [...new Set([app.querySelector('.menu-banner'), ...nested].filter(Boolean))] : [...app.children];
  targets.forEach((el, i) => {
    el.classList.remove('screen-enter-forward', 'screen-enter-back', 'screen-enter-fade');
    void el.offsetWidth; // Animation sauber neu starten
    el.style.animationDelay = Math.min(i * 55, 330) + 'ms';
    el.classList.add(cls);
    const cleanup = () => { el.classList.remove(cls); el.style.animationDelay = ''; };
    el.addEventListener('animationend', cleanup, { once:true });
    setTimeout(cleanup, 1100); // falls animationend ausbleibt (z. B. versteckt)
  });
}
function enterScreen(name) {
  const prev = currentScreen;
  currentScreen = name;
  if (skipNextScreenAnimation) { skipNextScreenAnimation = false; return; }
  if (!prev || prev === name) return; // erster Bildschirm / Re-Render: keine Animation
  const diff = (SCREEN_DEPTH[name] || 1) - (SCREEN_DEPTH[prev] || 1);
  animateScreen(diff > 0 ? 'forward' : diff < 0 ? 'back' : 'fade');
}

// ---------- Handy-Zurück-Taste abfangen ----------
// Dennis: Zurück darf das Spiel nicht beenden. Dafür liegen immer
// mehrere Wächter-Einträge in der Browser-Historie: Zurück löst
// popstate aus, wir behandeln es je nach Bildschirm und füllen den
// Stapel sofort wieder auf. So wirft auch schnelles zweimaliges
// Zurück nie aus Spiel/App (pushState löst kein popstate aus).
// Beenden geht nur über „✕ Beenden“ oben rechts bzw. „Spiel beenden“
// in der Pause und die Bestätigung. Einladungslink (?t=) und
// Wiedereinstieg bleiben: Die URL wird in den Wächter-Einträgen
// mitgeführt, der gespeicherte Platz wird beim Zurück aus
// Lobby/Beitritt nicht gelöscht.
function desiredBackGuardUrl() {
  if (tableId && !['main','setup','options','profile','ranking','achievements','daily','friends'].includes(currentScreen))
    return '/?t=' + tableId;
  return '/';
}
const BACK_GUARD_DEPTH = 8;
let backGuardDepth = 0;
let quitDialogAt = 0; // Zeitpunkt der Beenden-Bestätigung (Doppel-Zurück-Schutz)
function pushBackGuard(url) {
  try {
    history.pushState({ shadowtrickGuard:true }, '', url || desiredBackGuardUrl());
    backGuardDepth++;
  } catch {}
}
function replenishBackGuard() {
  // Stapel sofort wieder auffüllen, damit auch ein zweites schnelles
  // Zurück noch einen Wächter trifft statt die Seite zu verlassen.
  while (backGuardDepth < BACK_GUARD_DEPTH) {
    const before = backGuardDepth;
    pushBackGuard();
    if (backGuardDepth === before) break; // pushState nicht möglich
  }
  // Sicherheitshalber gleich noch einmal: falls mehrere Zurücks
  // schneller kamen, als der erste popstate verarbeitet wurde.
  setTimeout(replenishBackGuardSoon, 0);
  setTimeout(replenishBackGuardSoon, 60);
}
function replenishBackGuardSoon() {
  while (backGuardDepth < BACK_GUARD_DEPTH) {
    const before = backGuardDepth;
    pushBackGuard();
    if (backGuardDepth === before) break;
  }
}
function armBackGuard() {
  // Aktuellen Eintrag (auch Einladungslink) markieren und einen
  // ganzen Stapel Wächter darüberlegen, den die Zurück-Taste trifft.
  try { history.replaceState({ shadowtrickGuard:true }, '', desiredBackGuardUrl()); } catch {}
  backGuardDepth = 0;
  replenishBackGuard();
}
function detachToMainPreservingSeat() {
  // Aus Lobby/Beitritt eine Ebene zurück ins Hauptmenü, ohne den
  // gespeicherten Platz zu löschen: „Zurück ins Spiel“ bleibt möglich.
  clearInterval(pollTimer); pollTimer = null;
  tableId = null; token = null; state = null; lastVersion = -1; eventsReady = false;
  shownEvents.clear(); toastQueue = []; toastBusy = false; clearTimeout(toastTimer);
  $('#toast').classList.add('hidden'); closeModal();
  home();
}
function handleBackButton() {
  backGuardDepth = Math.max(0, backGuardDepth - 1);
  // 1. Offener Dialog (Regeln, Karten-Großansicht, Bestätigung …):
  //    Zurück schließt nur den Dialog. Ausnahme: Die gerade erst
  //    durch Zurück geöffnete Beenden-Bestätigung bleibt bei einem
  //    schnellen zweiten Zurück offen (Doppel-Tipp = ein Wille).
  if (modalOpen && document.querySelector('#quit-yes')
      && Date.now() - quitDialogAt < 900) { /* Dialog bleibt */ }
  else if (modalOpen) closeModal();
  // 2. Intro: stehen bleiben, nicht rauswerfen.
  else if (introVisible) { /* Intro bleibt */ }
  // 3. Laufendes Spiel: Bestätigung statt Rauswurf. Nur
  //    „Spiel beenden“ im Dialog beendet wirklich.
  else if (tableId && state && state.mySeat !== null && state.mySeat !== undefined
      && state.phase !== 'lobby') leaveGame(true);
  // 4. Lobby / Beitritt: eine Ebene zurück ins Hauptmenü, Platz bleibt.
  else if (tableId) detachToMainPreservingSeat();
  // 5. Untermenüs: eine Ebene zurück ins Hauptmenü.
  else if (['setup','options','profile','ranking','achievements','daily','friends'].includes(currentScreen)) mainMenu();
  // 6. Hauptmenü: einfach hier bleiben, kein Dialog.
  else { /* Hauptmenü bleibt */ }
  // Wächter-Stapel wieder auffüllen, damit auch das nächste
  // (und übernächste) Zurück hier landet.
  replenishBackGuard();
}
function bannerHtml(small, sub) {
  return `<div class="menu-banner ${small ? 'small' : ''}">
    <img class="banner-card" src="${cardBackImg(getProfile().cardBack)}" alt="">
    <div class="banner-text"><h1>SHADOWTRICK</h1>
    <div class="game-subtitle">Das dunkle Stichspiel</div>
    ${sub ? `<div class="sub">${sub}</div>` : ''}</div>
  </div>`;
}
// Allerster Start nach dem Installieren (frischer lokaler Stand):
// Einmalig fragen, ob das Tutorial gespielt werden soll. Die Abfrage
// wird sofort im localStorage vermerkt (wiz-tutorial-asked) – sie
// kommt nie wieder, egal ob Ja oder Nein gewählt (oder weggetippt) wird.
function maybeAskTutorialFirstStart() {
  if (localStorage.getItem('wiz-tutorial-asked')) return;
  localStorage.setItem('wiz-tutorial-asked', '1');
  setTimeout(() => {
    if (tableId || modalOpen) return; // inzwischen im Spiel/Dialog: nicht stören
    modal(`<h3>🎓 Neu bei Shadowtrick?</h3>
      <p>Willst du zuerst das Tutorial spielen? In 3 kurzen Runden lernst du Ansagen, Trumpf und Punkte – die Bots lassen sich Zeit und kleine Einblendungen erklären, was passiert. Später findest du das Tutorial jederzeit unter „Spiel erstellen“.</p>
      <button class="btn" id="first-tutorial-yes">🎓 Ja, Tutorial spielen</button>
      <button class="btn secondary" id="first-tutorial-no">Nein, direkt ins Hauptmenü</button>`, 'first-start-modal');
    $('#first-tutorial-yes').onclick = () => { closeModal(); startTutorial(); };
    $('#first-tutorial-no').onclick = () => closeModal();
  }, 650);
}
async function startTutorial() {
  try {
    const opts = getOptions();
    const ident = gameIdentity();
    const d = await post('/api/tables', { name: ident.name, profile: ident.profile, tutorial: true, tempo: opts.tempo, announce: opts.announce });
    tableId = d.tableId; token = d.token;
    saveSeat(tableId, token);
    tutorialSeen.clear(); tutorialTableId = tableId;
    pushBackGuard('/?t=' + tableId);
    await post(`/api/tables/${tableId}/action`, { token, type:'start' });
    reportFunnel('tutorial-started'); // Statistik-Trichter: Tutorial gestartet
    startPolling();
  } catch (e) { showErr(e); }
}
// Zweites Tutorial (Dennis): alle 12 Sonderkarten über 3 Runden ab
// Runde 5 – der Server steuert die Austeilung und hält bei jeder
// gespielten Sonderkarte für die Erklärung an (Phase „tutInfo“).
async function startSpecialTutorial() {
  try {
    const opts = getOptions();
    const ident = gameIdentity();
    const d = await post('/api/tables', { name: ident.name, profile: ident.profile, tutorialSpecial: true, tempo: opts.tempo, announce: opts.announce });
    tableId = d.tableId; token = d.token;
    saveSeat(tableId, token);
    tutorialSeen.clear(); tutorialTableId = tableId;
    pushBackGuard('/?t=' + tableId);
    await post(`/api/tables/${tableId}/action`, { token, type:'start' });
    reportFunnel('tutorial-special-started'); // Statistik-Trichter: Sonderkarten-Tutorial gestartet
    startPolling();
  } catch (e) { showErr(e); }
}
function closeGameFromMenu() {
  modal(`<h3>Spiel schließen?</h3>
    <p>Shadowtrick wird geschlossen.</p>
    <button class="btn" id="menu-close-confirm">✕ Spiel schließen</button>
    <button class="btn secondary" onclick="closeModal()">Abbrechen</button>`, 'close-game-modal');
  $('#menu-close-confirm').onclick = doCloseGame;
}
function nativeAppInfo() {
  // Installierte APK zuverlässig erkennen – drei unabhängige Zeichen:
  // 1) JS-Brücke ShadowtrickNative (ab APK 1.4, closeApp ab 1.5),
  // 2) User-Agent-Marker „ShadowtrickApp/<Version>“,
  // 3) von der APK in die Seite gesetztes Flag __shadowtrickNativeApp.
  // Nur wenn KEINS davon da ist, läuft die Seite im echten Browser.
  const bridge = window.ShadowtrickNative || null;
  const ua = navigator.userAgent || '';
  const m = ua.match(/ShadowtrickApp\/(\d+(?:\.\d+)?)/);
  const version = (m && m[1]) || window.__shadowtrickNativeApp || null;
  const native = !!(bridge || m || window.__shadowtrickNativeApp);
  const canClose = !!(bridge && typeof bridge.closeApp === 'function');
  return { native, canClose, version };
}
function doCloseGame() {
  closeModal();
  leavePresence();
  clearInterval(presenceTimer); presenceTimer = null;
  clearInterval(lobbyTimer); lobbyTimer = null;
  for (const el of [musicEl, introEl]) {
    if (el) { try { el.pause(); } catch {} }
  }
  const info = nativeAppInfo();
  // Installierte APK: echte Android-Brücke schließt die App/Task –
  // keine Browser-Fehlermeldung in der App.
  if (info.canClose) {
    try { window.ShadowtrickNative.closeApp(); return; } catch {}
  }
  if (info.native) {
    // App erkannt, aber ihre Brücke kann (noch) nicht schließen:
    // Das ist eine zu alte installierte APK (vor 1.5/1.6), kein Browser.
    // Ehrlicher Update-Hinweis statt der falschen Browser-Meldung.
    modal(`<h3>App-Version zu alt</h3>
      <p>Deine installierte Shadowtrick-App ist zu alt zum Schließen per Knopf. Bitte einmal die neue App-Version installieren, dann geht das X hier direkt. Bis dahin schließt du die App über die App-Übersicht deines Handys.</p>
      <button class="btn" id="close-keep-playing">Weiter spielen</button>`, 'close-game-modal');
    $('#close-keep-playing').onclick = () => { closeModal(); startPresence(); startLobbyPolling(); };
    return;
  }
  // Nur im echten Browser: Tabs darf ein Skript oft nicht selbst schließen.
  try { window.close(); } catch {}
  setTimeout(() => {
    if (document.visibilityState === 'hidden') return;
    modal(`<h3>Fast geschlossen</h3>
      <p>Dein Browser darf diesen Tab nicht selbst schließen. Schließe bitte den Tab oder die App über das X deines Browsers beziehungsweise die App-Übersicht.</p>
      <button class="btn" id="close-keep-playing">Weiter spielen</button>`, 'close-game-modal');
    $('#close-keep-playing').onclick = () => { closeModal(); startPresence(); startLobbyPolling(); };
  }, 350);
}
let presenceTimer = null, pendingInvites = [], presenceListenersBound = false;
let fallbackPresenceSessionId = '';
function guestPresenceId() {
  // Geräte-ID (localStorage): mehrere Tabs desselben Geräts sind ein Gast.
  let id = null;
  try {
    id = localStorage.getItem('wiz-guest-presence-id');
    if (!id) {
      id = 'g-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
      localStorage.setItem('wiz-guest-presence-id', id);
    }
  } catch { id = 'g-session'; }
  return id;
}
function presenceSessionId() {
  // Session-ID pro Tab (sessionStorage): App + Browser + mehrere Tabs
  // melden sich getrennt, der Server zählt daraus eindeutige Menschen.
  try {
    let id = sessionStorage.getItem('wiz-presence-session-id');
    if (!id) {
      id = 's-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
      sessionStorage.setItem('wiz-presence-session-id', id);
    }
    return id;
  } catch {
    if (!fallbackPresenceSessionId)
      fallbackPresenceSessionId = 's-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
    return fallbackPresenceSessionId;
  }
}
function presenceScreen() {
  if (introVisible) return 'intro';
  return currentScreen || (tableId ? 'game' : 'intro');
}
function presenceIsActive() {
  return document.visibilityState === 'visible' && !introVisible
    && ['main','setup','profile','ranking','friends','achievements','daily','options','join','lobby','game'].includes(presenceScreen());
}
function presencePayload(extra = {}) {
  const deviceId = guestPresenceId();
  const payload = { sessionId:presenceSessionId(), deviceId, guestId:deviceId,
    presenceVersion:2, active:presenceIsActive(), screen:presenceScreen(),
    storeEpoch:localStoreEpoch(), ...extra };
  if (hasProfile()) payload.profile = getProfile();
  return payload;
}
function leavePresence() {
  // Beim Schließen/Verlassen sofort abmelden, damit kein Geister-Spieler
  // bis zum Heartbeat-Verfall stehen bleibt.
  try {
    const body = JSON.stringify(presencePayload({ leave:true }));
    if (navigator.sendBeacon
      && navigator.sendBeacon('/api/presence', new Blob([body], { type:'application/json' })))
      return;
    fetch('/api/presence', { method:'POST', headers:{'Content-Type':'application/json'},
      body, keepalive:true }).catch(() => {});
  } catch {}
}
// Anonyme Besuche (Seitenaufruf/Start OHNE Profil) einmal pro
// Tab-Sitzung an den Server melden – für Dennis' Besuchs-Protokoll.
// Gespeichert werden dort nur Zeitpunkt + Region, keine IP. Wer ein
// Profil hat, wird stattdessen über den Presence-Heartbeat gezählt.
let anonVisitNoted = false;
function noteAnonVisit() {
  if (anonVisitNoted) return;
  try {
    if (sessionStorage.getItem('wiz-visit-noted')) { anonVisitNoted = true; return; }
  } catch {}
  if (hasProfile()) return;
  anonVisitNoted = true;
  try { sessionStorage.setItem('wiz-visit-noted', '1'); } catch {}
  post('/api/visit', {}).catch(() => {});
}
async function heartbeat() {
  // Intro/reiner Seitenaufruf zählt nicht als Spieler online. Erst nach
  // dem Tippen ins Hauptmenü oder direkt in Lobby/Spiel wird gemeldet.
  if (!presenceIsActive()) return;
  try {
    if (!hasProfile()) {
      // Gäste zählen als online mit, bekommen aber kein Profil.
      const gout = await post('/api/presence', presencePayload());
      if (gout) noteStoreEpoch(gout.storeEpoch);
      if (currentScreen === 'main') updateLobbyBox();
      return;
    }
    const out = await post('/api/presence', presencePayload());
    noteStoreEpoch(out.storeEpoch);
    // Server meldet einen Komplett-Reset oder ein unbekanntes Profil.
    // Unbekannt-Signal (gleiche Generation): NICHT sofort verwerfen –
    // erst Geduld (Server-Neustart-Fenster), dann Selbst-Heilung per
    // Neu-Registrierung der eigenen ID; gelöscht wird nur ohne
    // heilbare Identität (siehe handleUnknownProfile). Ein Reset
    // OHNE Unbekannt-Kennzeichen ist ein echter Generationswechsel:
    // Identität ausdrücklich verwerfen (noteStoreEpoch oben hat bei
    // geänderter Generation bereits gewischt; der Wipe hier bleibt
    // die ausdrückliche Sicherung) – unter „Profil“ erscheint dann
    // die Erstellung.
    if (out.reset) {
      if (out.unknownProfile) { await handleUnknownProfile(); return; }
      wipeLocalProfileIdentity();
      return;
    }
    noteProfileKnown();
    cacheOwnProgress(out.progress);
    if (out.snapshot) saveProgressBackup(out.snapshot);
    // Serverstand niedriger als die lokale Sicherung (z. B. nach
    // Update/Deploy)? Dann Fortschritt aus der Sicherung zurückspielen.
    const bk = loadProgressBackup();
    if (bk && out.progress && (bk.xp || 0) > (out.progress.xp || 0)) restoreProgressBackup(true);
    else if (!progressRestoreDone) restoreProgressBackup();
    pendingInvites = out.invites || [];
    if (out.unreadDm) updateDmNotice(out.unreadDm);
    noteFriendRequests(out.friendRequestsIn || 0);
    const box = $('#invite-box');
    if (box) {
      box.innerHTML = pendingInvites.map(inv=>`<div class="invite-row">📩 <b>${esc(displayName({ name:inv.fromName, title:inv.fromTitle, level:inv.fromLevel }))}</b> lädt dich ein!
        <button class="btn slim" data-join-invite="${esc(inv.tableId)}">Beitreten</button></div>`).join('');
      box.classList.toggle('hidden', !pendingInvites.length);
      box.querySelectorAll('[data-join-invite]').forEach(b=>b.onclick=()=>joinTableById(b.dataset.joinInvite));
    }
    if (currentScreen === 'main') updateLobbyBox();
  } catch {}
}
// Ungelesene private Nachrichten: Badge am Freunde-Symbol in der Leiste
// plus Hinweis-Overlay „Neue Nachricht von X“, auch wenn das DM-Fenster
// zu ist. Gelesen wird serverseitig beim Öffnen des Verlaufs markiert.
let lastDmToastId = 0;
function setStripBadge(btn, n, label) {
  if (!btn) return;
  let badge = btn.querySelector('.dm-badge');
  if (n > 0) {
    if (!badge) { badge = document.createElement('span'); badge.className = 'dm-badge'; btn.appendChild(badge); }
    badge.textContent = n;
    if (label) btn.title = label;
  } else if (badge) badge.remove();
}
function updateDmNotice(unread) {
  lastUnreadDm = unread || { total:0, byFriend:{} };
  setStripBadge($('#menu-friends-online'), lastUnreadDm.total || 0,
    `${lastUnreadDm.total} ungelesene private Nachricht(en)`);
  const latest = lastUnreadDm.latest;
  if (!latest) return;
  // Toast nur unterdrücken, wenn das DM-Fenster mit genau diesem Freund
  // wirklich offen ist. Früher reichte das gesetzte dmFriendId – das
  // blieb nach dem Schließen stehen und schluckte danach JEDEN weiteren
  // Hinweis (nur die ersten Nachrichten poppten auf, Dennis/Sophia).
  const dmOpenWithSender = dmFriendId && dmFriendId === latest.fromId && $('#dm-list');
  if (dmOpenWithSender) { lastDmToastId = Math.max(lastDmToastId, latest.id); return; }
  if (latest.id > lastDmToastId) {
    lastDmToastId = latest.id;
    showDmToast(latest);
  }
}
function showDmToast(latest) {
  const old = $('#dm-toast'); if (old) old.remove();
  const el = document.createElement('button');
  el.type = 'button'; el.className = 'dm-toast'; el.id = 'dm-toast';
  el.innerHTML = `✉ <span><b>Neue Nachricht von ${esc(latest.fromName)}</b><br>${esc(String(latest.text || '').slice(0, 60))}</span>`;
  el.onclick = () => { el.remove(); stopLobbyChat(); openDm(latest.fromId, latest.fromName); };
  document.body.appendChild(el);
  setTimeout(() => { if (el.parentNode) el.remove(); }, 7000);
}
function clearDmUnreadLocal(friendId) {
  if (!lastUnreadDm.byFriend || !(friendId in lastUnreadDm.byFriend)) return;
  delete lastUnreadDm.byFriend[friendId];
  lastUnreadDm.total = Object.values(lastUnreadDm.byFriend).reduce((a, b) => a + b, 0);
  if (!lastUnreadDm.total) lastUnreadDm.latest = null;
  setStripBadge($('#menu-friends-online'), lastUnreadDm.total || 0, '');
}
// Offene Freundschaftsanfragen: eigene rote Zahl oben LINKS am
// Freunde-Symbol (Dennis) – getrennt vom DM-Badge oben rechts am selben
// Symbol, damit sich nichts überlagert und nichts doppelt zählt:
// links = offene Anfragen, rechts = ungelesene private Nachrichten.
// Beide Zahlen kommen aus dem Heartbeat (alle 3 s aktuell).
function setReqBadge(btn, n, label) {
  if (!btn) return;
  let badge = btn.querySelector('.req-badge');
  if (n > 0) {
    if (!badge) { badge = document.createElement('span'); badge.className = 'req-badge'; btn.appendChild(badge); }
    badge.textContent = n;
    if (label) btn.title = label;
  } else if (badge) badge.remove();
}
function updateFriendRequestBadge(n) {
  setReqBadge($('#menu-friends-online'), n || 0, n ? `${n} Freundschaftsanfrage(n) offen` : '');
}
// Neue Freundschaftsanfrage: nicht nur das Badge zählen, sondern sofort
// ein Hinweis-Overlay zeigen (wie bei privaten Nachrichten), damit der
// Empfänger sie zeitnah sieht. Der erste Heartbeat nach dem Öffnen legt
// nur den Ausgangswert fest, damit alte Anfragen nicht als neu aufpoppen.
let lastFriendReqCount = null, friendReqToastBusy = false;
function noteFriendRequests(n) {
  updateFriendRequestBadge(n);
  const prev = lastFriendReqCount;
  lastFriendReqCount = n;
  if (prev === null || n <= prev || friendReqToastBusy || !hasProfile()) return;
  friendReqToastBusy = true;
  (async () => {
    let who = '';
    try {
      const data = await api('/api/friends?profileId=' + encodeURIComponent(getProfile().id));
      const reqs = (data && data.requestsIn) || [];
      if (reqs.length) who = displayName(reqs[reqs.length - 1]);
    } catch {}
    friendReqToastBusy = false;
    if (lastFriendReqCount > 0) showFriendRequestToast(who);
  })();
}
function showFriendRequestToast(who) {
  const old = $('#friend-toast'); if (old) old.remove();
  const el = document.createElement('button');
  el.type = 'button'; el.className = 'dm-toast'; el.id = 'friend-toast';
  el.innerHTML = `📩 <span><b>Neue Freundschaftsanfrage</b>${who ? `<br>von ${esc(who)}` : ''}</span>`;
  el.onclick = () => { el.remove(); stopLobbyChat(); openLobby('friends'); };
  document.body.appendChild(el);
  setTimeout(() => { if (el.parentNode) el.remove(); }, 7000);
}
function startPresence() {
  reportFunnel('app-opened', 'app-opened'); // Statistik-Trichter: Spiel geöffnet (einmal pro Seitenaufruf)
  heartbeat();
  clearInterval(presenceTimer);
  // 3 s statt 5 s: private Nachrichten, Einladungen und
  // Freundschaftsanfragen kommen am Empfänger-Handy spürbar früher an.
  // Mehr Requests entstehen nur, solange die App sichtbar offen ist.
  presenceTimer = setInterval(heartbeat, 3000);
  if (!presenceListenersBound) {
    presenceListenersBound = true;
    window.addEventListener('pagehide', leavePresence);
    window.addEventListener('focus', () => heartbeat());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') heartbeat();
      else leavePresence();
    });
  }
}
// ---------- Hauptmenü-Lobby: Online-Zähler, Chat, alle Profile ----------
let lobbyTimer = null, lobbyChatTimer = null, lobbyCache = null;
// Sozialmenü-Reiter: 'chat', 'online', 'all' oder 'friends' – immer nur eine Ansicht.
let lobbyTab = 'chat';
function lobbyProfileQuery() {
  return hasProfile() ? '?profileId=' + encodeURIComponent(getProfile().id) : '';
}
async function fetchLobby() {
  const data = await api('/api/lobby' + lobbyProfileQuery());
  lobbyCache = data;
  return data;
}
async function fetchLobbySummary() {
  const q = lobbyProfileQuery();
  return api('/api/lobby' + (q ? q + '&summary=1' : '?summary=1'));
}
async function fetchLobbyChat() {
  const data = await api('/api/chat' + lobbyProfileQuery());
  // Profil-Liste (mit Selfie-Avataren) aus dem Cache behalten.
  lobbyCache = { ...(lobbyCache || {}), ...data, profiles:(lobbyCache && lobbyCache.profiles) || [] };
  return lobbyCache;
}
function renderLobbyCounts(data) {
  updateFriendsIndicator(data);
  // Ganz links in der Leiste: Gesamtzahl der Online-Spieler, klein und
  // ruhig (grüner Punkt + „N online“), ohne dass sich die Leiste verzieht.
  const totalCount = $('#lobby-online-count');
  if (totalCount && data.onlinePlayers !== undefined)
    totalCount.textContent = `${data.onlinePlayers} online`;
  const totalBox = $('#lobby-online-total');
  if (totalBox && data.onlinePlayers !== undefined) {
    totalBox.classList.toggle('has-online', data.onlinePlayers > 0);
    totalBox.classList.toggle('none-online', !data.onlinePlayers);
    totalBox.setAttribute('aria-label', `${data.onlinePlayers} Spieler online`);
  }
  const stats = $('#lobby-modal-stats');
  if (stats) stats.textContent = `${data.onlinePlayers} Spieler online · ${data.onlineGames} Spiele online`
    + ` (${data.runningGames} laufen, ${data.waitingGames} warten) · ${data.profileCount} Profile`;
  refreshDailyBadge(); // Tageszahl/Badge aktuell halten (auch nach Mitternacht)
}
// Freunde-Anzeige in der oberen Leiste: grüner Punkt + Anzahl, wenn
// Freunde online sind; graues, entsättigtes Symbol, wenn keiner da ist.
function friendsOnlineCount(data) {
  return data.friendsOnline !== undefined
    ? data.friendsOnline
    : (data.profiles || []).filter(p => p.friend && p.online).length;
}
function updateFriendsIndicator(data) {
  const btn = $('#menu-friends-online');
  if (!btn || !data) return;
  const on = friendsOnlineCount(data);
  btn.classList.toggle('has-online', on > 0);
  btn.classList.toggle('none-online', on === 0);
  btn.setAttribute('aria-label', on > 0 ? `${on} Freunde online – antippen zeigt, wer da ist` : 'Keine Freunde online');
  btn.title = on > 0 ? `${on} Freunde online` : 'Keine Freunde online';
  const badge = $('#friends-online-count');
  if (badge) {
    badge.textContent = on > 0 ? String(on) : '';
    badge.classList.toggle('hidden', on === 0);
  }
}
async function updateLobbyBox() {
  if (currentScreen !== 'main' || !$('#lobby-box')) return;
  try { renderLobbyCounts(await fetchLobbySummary()); } catch { /* Zähler bleiben stehen */ }
}
function startLobbyPolling() {
  updateLobbyBox();
  clearInterval(lobbyTimer);
  lobbyTimer = setInterval(updateLobbyBox, 5000);
}
function stopLobbyChat() {
  if (lobbyChatTimer) { clearInterval(lobbyChatTimer); lobbyChatTimer = null; }
}
function chatTime(at) {
  const d = new Date(at), today = new Date();
  const time = d.toLocaleTimeString('de-DE', { hour:'2-digit', minute:'2-digit' });
  return d.toDateString() === today.toDateString()
    ? time
    : d.toLocaleDateString('de-DE', { day:'2-digit', month:'2-digit' }) + ' ' + time;
}
// Spieler-Status (v129, Dennis): genau drei kurze Zustände –
// „Spiel offen“ (sitzt an einem Tisch in der Lobby-Phase), „Im
// Spiel“ (sitzt in einer laufenden Partie), „Online“ (online ohne
// Tisch). Offline → „Offline“ (in Listen, die nur Online-Spieler
// zeigen, kommt das nicht vor). Der Server liefert p.activity.
// ACHTUNG Name: NICHT „statusText“ nennen – so heißt weiter unten
// schon die Kommentator-Zeile des Spiels (ohne Argument). Die
// Doppelbelegung in v129 hat diese Funktion hier verdrängt und
// alle Spieler-Listen im Sozialmenü/Freunde-Bereich mit einer
// Ausnahme auf dem Lade-Platzhalter eingefroren (Fix in v129).
function playerStatusText(p) {
  if (p && p.activity === 'lobby') return 'Spiel offen';
  if (p && p.activity === 'playing') return 'Im Spiel';
  return p && p.online ? 'Online' : 'Offline';
}
function renderLobbyModal(data) {
  renderLobbyCounts(data);
  document.querySelectorAll('[data-lobby-tab]').forEach(b =>
    b.classList.toggle('sel', b.dataset.lobbyTab === lobbyTab));
  const chatPane = $('#lobby-chat-pane'), profilesPane = $('#lobby-profiles-pane'),
    friendsPane = $('#lobby-friends-pane');
  if (chatPane) chatPane.classList.toggle('hidden', lobbyTab !== 'chat');
  if (profilesPane) profilesPane.classList.toggle('hidden', lobbyTab !== 'online' && lobbyTab !== 'all');
  if (friendsPane) friendsPane.classList.toggle('hidden', lobbyTab !== 'friends');
  const chatList = $('#lobby-chat-list');
  if (chatList) {
    const nearBottom = chatList.scrollHeight - chatList.scrollTop - chatList.clientHeight < 90;
    const profileById = new Map((data.profiles || []).map(p => [p.id, p]));
    chatList.innerHTML = data.chat.length ? data.chat.map(m => `
      <div class="chat-row ${m.own ? 'own' : ''}">
        ${avatarHtml(m.avatar, m.color, 'chat-avatar', (profileById.get(m.profileId) || {}).avatarImg)}
        <div class="chat-main">
          <div class="chat-meta"><b>${esc(displayName(m, { own:m.own }))}</b>
            <time>${esc(chatTime(m.at))}</time></div>
          <div class="chat-text">${esc(m.text)}</div>
        </div>
      </div>`).join('')
      : '<div class="hint lobby-empty">Noch keine Nachrichten. Schreib den Leuten, die gerade online sind.</div>';
    if (nearBottom || !chatList.dataset.ready) chatList.scrollTop = chatList.scrollHeight;
    chatList.dataset.ready = '1';
  }
  const profileList = $('#lobby-profile-list');
  if (profileList && lobbyTab === 'online') {
    // Nur eine Liste: wer gerade online ist (inkl. Gäste).
    const onlinePeople = data.onlinePeople || [];
    profileList.innerHTML = `<h3 class="menu-subheading">Gerade online (${onlinePeople.length})</h3>`
      + (onlinePeople.length ? onlinePeople.map(p => `
      <div class="friend-row lobby-profile-row">${p.guest ? '<span class="avatar small">👤</span>' : avatarHtml(p.avatar,p.color,'small',p.avatarImg)}
        <span class="friend-name"><span class="online-dot on"></span>${nameSpanHtml(p.guest ? 'Gast (ohne Profil)' : displayName(p, { own:p.own }))}
        <small>${playerStatusText(p)}</small></span>${p.own ? '<span class="chip">DU</span>' : ''}</div>`).join('')
        : '<div class="hint lobby-empty">Gerade ist niemand online.</div>');
  } else if (profileList && lobbyTab === 'all') {
    // Nur eine Liste: alle angelegten Profile.
    knownOpenGames = data.openGames || knownOpenGames;
    profileList.innerHTML = '<h3 class="menu-subheading">Alle Profile</h3>' + (data.profiles.length ? data.profiles.map(p => `
      <div class="friend-row lobby-profile-row">${avatarHtml(p.avatar,p.color,'small',p.avatarImg)}
        <span class="friend-name"><span class="online-dot ${p.online?'on':''}"></span>${nameSpanHtml(displayName(p, { own:p.own }))}${leagueBadge(p)}
        <small>${playerStatusText(p)} · ${p.ladderPoints ?? 20} Punkte</small></span>
        ${p.own ? '<span class="chip">DU</span>' : !hasProfile() ? '' : friendButtons(p, { list:true })}
      </div>`).join('')
      : '<div class="hint lobby-empty">Noch keine Profile angelegt.</div>')
      + '<div class="hint">Alle angelegten Profile im Spiel. Grün heißt: gerade online.</div>';
    bindLobbyProfileActions();
  }
}
function bindLobbyProfileActions() {
  if (!hasProfile()) return;
  bindFriendButtons(async () => { try { renderLobbyModal(await fetchLobby()); } catch {} });
}
// Einladung an einen Freund: neues Spiel anlegen, Einladung schicken
// und selbst in die Lobby des neuen Spiels gehen.
async function inviteFriendFlow(friendId) {
  const ident = gameIdentity();
  const d = await post('/api/tables', { name:ident.name, profile:ident.profile, playerCount:4, rounds:8,
    mode:'dennis', difficulty:getOptions().difficulty, tempo:getOptions().tempo, announce:getOptions().announce });
  reportFunnel('lobby-created'); // Statistik-Trichter: Lobby erstellt (Einladungs-Ablauf)
  await post('/api/friends', { profile:ident.profile, friendId, action:'invite', tableId:d.tableId });
  closeModal();
  tableId = d.tableId; token = d.token; saveSeat(tableId, token);
  pushBackGuard('/?t=' + tableId); startPolling();
}
// Overlay aus der Leiste: zeigt, welche Freunde gerade online sind.
function openFriendsOnline() {
  if (!hasProfile()) {
    modal(`<div id="friends-online-content">
      <h3>${ICONS.friends} Freunde online</h3>
      <div class="hint lobby-empty">Als Gast siehst du keine Freunde. Leg dir ein Profil an, dann zeigt die Leiste, wer von deinen Freunden online ist.</div>
      <button type="button" class="btn" id="friends-online-create">👤 Profil anlegen</button>
      <button type="button" class="btn secondary" onclick="closeModal()">Schließen</button>
    </div>`, 'lobby-modal');
    $('#friends-online-create').onclick = () => { closeModal(); profileMenu(); };
    return;
  }
  modal(`<div id="friends-online-content">
    <h3>${ICONS.friends} Freunde online</h3>
    <div id="friends-online-list"><div class="hint">Lade …</div></div>
    <button type="button" class="btn" id="friends-online-social">${ICONS.friends} Alle Freunde & Spieler ansehen</button>
    <button type="button" class="btn secondary" onclick="closeModal()">Schließen</button>
  </div>`, 'lobby-modal');
  $('#friends-online-social').onclick = () => openLobby('friends');
  (async () => {
    try { renderFriendsOnlineList(await fetchLobby()); }
    catch { const l = $('#friends-online-list'); if (l) l.innerHTML = '<div class="err">Gerade nicht erreichbar.</div>'; }
  })();
}
function renderFriendsOnlineList(data) {
  const list = $('#friends-online-list');
  if (!list) return;
  knownOpenGames = data.openGames || knownOpenGames;
  const on = (data.profiles || []).filter(p => p.friend && p.online && !p.own);
  list.innerHTML = on.length ? on.map(p => { const og = openGameFor(p.id); return `
    <div class="friend-row lobby-profile-row">${avatarHtml(p.avatar,p.color,'small',p.avatarImg)}
      <span class="friend-name"><span class="online-dot on"></span>${nameSpanHtml(displayName(p, { own:p.own }))}
      <small>${playerStatusText(p)}</small></span>
      <button class="btn slim" data-fo-dm="${esc(p.id)}">✉ Nachricht${dmBadgeFor(p.id)}</button>
      ${og ? `<button class="btn slim" data-fo-join="${esc(og.tableId)}">🎮 Beitreten</button>` : ''}
      <button class="btn slim" data-fo-invite="${esc(p.id)}">Einladen</button>
    </div>`; }).join('')
    : '<div class="hint lobby-empty">Gerade ist keiner deiner Freunde online.</div>';
  document.querySelectorAll('[data-fo-join]').forEach(b => b.onclick = () => joinTableById(b.dataset.foJoin));
  document.querySelectorAll('[data-fo-dm]').forEach(b => b.onclick = () => {
    const p = on.find(x => x.id === b.dataset.foDm);
    openDm(b.dataset.foDm, p ? p.name : 'Freund');
  });
  document.querySelectorAll('[data-fo-invite]').forEach(b => b.onclick = async () => {
    try { await inviteFriendFlow(b.dataset.foInvite); }
    catch (e) { const l = $('#friends-online-list'); if (l) l.innerHTML = `<div class="err">${esc(e.message || 'Einladen hat nicht geklappt.')}</div>`; }
  });
}
// --- Freunde: Zustände und Buttons (überall gleich) ---
// Freundschaft entsteht nur per Anfrage + Annahme. Zustände:
// friends / outgoing (Anfrage gesendet) / incoming (Anfrage erhalten,
// Annehmen/Ablehnen) / none (Anfrage schicken).
// In Spieler-Listen (opts.list) zeigt eine eingehende Anfrage nur den
// Status „Anfrage erhalten“ – die Annehmen/Ablehnen-Buttons stehen
// ausschließlich in der Anfragen-Box, sonst sieht man dieselbe Anfrage
// zweimal mit denselben Buttons (von Dennis/Sophia gemeldet).
let knownOpenGames = [], lastUnreadDm = { total:0, byFriend:{} };
function openGameFor(profileId) {
  return (knownOpenGames || []).find(g => g.hostProfileId === profileId) || null;
}
function dmBadgeFor(profileId) {
  const n = (lastUnreadDm.byFriend || {})[profileId] || 0;
  return n ? ` <span class="dm-badge" style="position:static;display:inline-block">${n}</span>` : '';
}
function friendButtons(p, opts = {}) {
  if (!p || p.own) return '<span class="chip">DU</span>';
  // KI-Bewohner (lebendige Welt): sichtbar in den Listen, aber keine
  // Freundschaftsanfrage und keine Nachrichten möglich.
  if (p.ai) return '';
  const st = p.friendState || (p.friend ? 'friends' : 'none');
  const nm = esc(p.name || 'Freund');
  if (st === 'friends') {
    const og = openGameFor(p.id);
    return `<button class="btn slim" data-friend-dm="${esc(p.id)}" data-friend-name="${nm}">✉ Nachricht${dmBadgeFor(p.id)}</button>
      <button class="btn slim" data-friend-invite="${esc(p.id)}">Einladen</button>
      ${og ? `<button class="btn slim" data-friend-join="${esc(og.tableId)}">🎮 Beitreten</button>` : ''}
      <button class="btn slim secondary" data-friend-remove="${esc(p.id)}">Entfernen</button>`;
  }
  if (st === 'outgoing') return '<span class="chip">🕐 Anfrage gesendet</span>';
  if (st === 'incoming') {
    if (opts.list) return '<span class="chip">📩 Anfrage erhalten</span>';
    return `<button class="btn slim" data-friend-accept="${esc(p.id)}">✓ Annehmen</button>
    <button class="btn slim secondary" data-friend-decline="${esc(p.id)}">✕ Ablehnen</button>`;
  }
  return `<button class="btn slim" data-friend-add="${esc(p.id)}">➕ Freundschaft anfragen</button>`;
}
function friendRequestsHtml(data) {
  const reqs = (data && data.requestsIn) || [];
  if (!reqs.length) return '';
  return `<div class="friend-request-box"><h3 class="menu-subheading">📩 Freundschaftsanfragen (${reqs.length})</h3>`
    + reqs.map(p => `<div class="friend-row">${avatarHtml(p.avatar,p.color,'small',p.avatarImg)}
      <span class="friend-name">${nameSpanHtml(displayName(p))}<small>${playerStatusText(p)} · möchte dein Freund sein</small></span>
      ${friendButtons({ ...p, friendState:'incoming' })}</div>`).join('') + '</div>';
}
function bindFriendButtons(refresh) {
  if (!hasProfile()) return;
  const prof = getProfile();
  const act = async (b, action, friendId) => {
    try { await post('/api/friends', { profile:prof, friendId, action }); if (refresh) refresh(); }
    catch (e) { if ($('#lobby-error')) showLobbyError(e); else showErr(e); }
  };
  document.querySelectorAll('[data-friend-add]').forEach(b => b.onclick = () => act(b, 'add', b.dataset.friendAdd));
  document.querySelectorAll('[data-friend-accept]').forEach(b => b.onclick = () => act(b, 'accept', b.dataset.friendAccept));
  document.querySelectorAll('[data-friend-decline]').forEach(b => b.onclick = () => act(b, 'decline', b.dataset.friendDecline));
  document.querySelectorAll('[data-friend-remove]').forEach(b => b.onclick = () => act(b, 'remove', b.dataset.friendRemove));
  document.querySelectorAll('[data-friend-dm]').forEach(b => b.onclick = () => {
    stopLobbyChat(); stopDmPolling();
    openDm(b.dataset.friendDm, b.dataset.friendName || 'Freund');
  });
  document.querySelectorAll('[data-friend-invite]').forEach(b => b.onclick = async () => {
    try { await inviteFriendFlow(b.dataset.friendInvite); } catch (e) { showErr(e); }
  });
  document.querySelectorAll('[data-friend-join]').forEach(b => b.onclick = () => joinTableById(b.dataset.friendJoin));
}
// Freunde-Reiter im Sozialmenü: nur meine Freunde + Freundschafts-
// anfragen – mit Einladen, Beitreten und privater Nachricht. Die
// Spieler-Liste steht nur noch im Tab „Alle Profile“ (Dennis).
let lobbyFriendsData = null;
function socialFriendRow(p) {
  return `<div class="friend-row">${avatarHtml(p.avatar,p.color,'small',p.avatarImg)}
    <span class="friend-name"><span class="online-dot ${p.online?'on':''}"></span>${nameSpanHtml(displayName(p))}${leagueBadge(p)}
    <small>${playerStatusText(p)} · ${p.ladderPoints ?? 20} Punkte</small></span>
    ${friendButtons(p, { list:true })}</div>`;
}
async function loadLobbyFriends() {
  // Freunde-Ansicht zeigt NUR Freunde + Freundschaftsanfragen (Dennis) –
  // keine Spieler-Liste mehr. Spieler suchen und Anfragen schicken geht
  // über den Tab „Alle Profile“.
  const fl = $('#lobby-friend-list');
  if (!fl) return;
  if (!hasProfile()) {
    fl.innerHTML = '<div class="hint lobby-empty">Als Gast gibt es keine Freundesliste. Leg dir ein Profil an, dann kannst du Freunde adden, ihnen schreiben und sie einladen.</div>'
      + '<button type="button" class="btn slim" id="lobby-create-profile-friends">👤 Profil anlegen</button>';
    const cp = $('#lobby-create-profile-friends');
    if (cp) cp.onclick = () => { closeModal(); profileMenu(); };
    return;
  }
  const prof = getProfile();
  try {
    const data = await api('/api/friends?profileId=' + encodeURIComponent(prof.id));
    if (!$('#lobby-friend-list')) return;
    lobbyFriendsData = data;
    knownOpenGames = data.openGames || [];
    fl.innerHTML = friendRequestsHtml(data) + (data.friends.length ? data.friends.map(socialFriendRow).join('')
      : '<div class="hint">Noch keine Freunde. Spieler findest du im Tab „Alle Profile“ – dort kannst du Freundschaftsanfragen schicken.</div>');
    bindFriendButtons(loadLobbyFriends);
  } catch { fl.innerHTML = '<div class="err">Freundesliste nicht erreichbar.</div>'; }
}
function showLobbyError(e) {
  const el = $('#lobby-error');
  if (el) el.textContent = e.message || 'Das hat nicht geklappt.';
}
async function refreshLobbyModal() {
  if (!$('#lobby-modal-content')) { stopLobbyChat(); return; }
  if (lobbyTab === 'friends') {
    // Freunde-Ansicht live nachladen (neue Anfragen/Nachrichten sofort
    // sehen). Kein Eingabefeld mehr in dieser Ansicht – nichts kann
    // unter dem Tippen wegaktualisiert werden.
    loadLobbyFriends();
    return;
  }
  try {
    const data = (lobbyTab !== 'chat' || !lobbyCache || !lobbyCache.profiles)
      ? await fetchLobby()
      : await fetchLobbyChat();
    if ($('#lobby-modal-content')) renderLobbyModal(data);
  } catch { /* alter Stand bleibt sichtbar */ }
}
// --- Private Nachrichten an Freunde ---
// Privater Chat pro Freund: aus „Alle Profile“ (Lobby) und aus dem
// Freunde-Menü per „✉ Nachricht“ zu öffnen. Sieht nur ihr beide.
// Verlauf lädt alle 3 s nach, solange das Fenster offen ist.
let dmTimer = null, dmFriendId = null;
function stopDmPolling() { clearInterval(dmTimer); dmTimer = null; }
function renderDmMessages(data) {
  const list = $('#dm-list');
  if (!list || !data) return;
  const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 90;
  list.innerHTML = (data.messages || []).length ? data.messages.map(m => `
    <div class="chat-row ${m.own ? 'own' : ''}">
      <div class="chat-main">
        <div class="chat-meta"><b>${esc(displayName(m, { own:m.own }))}</b>
          <time>${esc(chatTime(m.at))}</time></div>
        <div class="chat-text">${esc(m.text)}</div>
      </div>
    </div>`).join('')
    : '<div class="hint lobby-empty">Noch keine Nachrichten. Schreib einfach los.</div>';
  if (nearBottom || !list.dataset.ready) list.scrollTop = list.scrollHeight;
  list.dataset.ready = '1';
  const input = $('#dm-input');
  if (input && data.canWrite === false) { input.disabled = true; input.placeholder = 'Füge die Person zuerst als Freund hinzu.'; }
}
async function loadDm() {
  if (!dmFriendId || !$('#dm-list')) { stopDmPolling(); return; }
  try {
    const data = await api('/api/dm?profileId=' + encodeURIComponent(getProfile().id)
      + '&friendId=' + encodeURIComponent(dmFriendId));
    if ($('#dm-list')) { renderDmMessages(data); clearDmUnreadLocal(dmFriendId); }
  } catch { /* alter Stand bleibt sichtbar */ }
}
function openDm(friendId, friendLabel) {
  if (!hasProfile()) return;
  dmFriendId = friendId;
  modal(`<div id="dm-modal-content">
    <h3>✉ Nachricht an ${esc(friendLabel || 'Freund')}</h3>
    <div class="lobby-chat-list dm-list" id="dm-list"><div class="hint">Lade Nachrichten …</div></div>
    <div class="lobby-chat-form">
      <input id="dm-input" maxlength="240" placeholder="Private Nachricht …" autocomplete="off">
      <button type="button" class="btn slim" id="dm-send">Senden</button>
    </div>
    <div class="hint">Privat – das seht nur ihr beide. Höchstens 240 Zeichen, kurz warten zwischen zwei Nachrichten.</div>
    <div class="err" id="dm-error"></div>
    <button type="button" class="btn secondary" onclick="closeModal()">Schließen</button>
  </div>`, 'lobby-modal');
  const input = $('#dm-input'), send = $('#dm-send');
  const sendDm = async () => {
    const text = input.value.trim();
    if (!text) return;
    send.disabled = true;
    try {
      const out = await post('/api/dm', { profile: getProfile(), friendId: dmFriendId, text });
      input.value = '';
      const err = $('#dm-error'); if (err) err.textContent = '';
      if (out.thread) renderDmMessages(out.thread);
      const list = $('#dm-list'); if (list) list.scrollTop = list.scrollHeight;
    } catch (e) { const err = $('#dm-error'); if (err) err.textContent = e.message || 'Das hat nicht geklappt.'; }
    finally { if (document.body.contains(send)) send.disabled = false; }
  };
  if (send && input) {
    send.onclick = sendDm;
    input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); sendDm(); } };
  }
  loadDm();
  stopDmPolling();
  dmTimer = setInterval(loadDm, 3000);
}
function openLobby(tab = 'chat') {
  lobbyTab = ['chat', 'online', 'all', 'friends'].includes(tab) ? tab : 'chat';
  const canChat = hasProfile();
  modal(`<div id="lobby-modal-content">
    <h3>${ICONS.friends} Sozialmenü</h3>
    <div class="lobby-modal-stats" id="lobby-modal-stats">Lade Lobby …</div>
    <div class="lobby-tabs">
      <button type="button" class="ranking-tab" data-lobby-tab="chat">${ICONS.chat} Chat</button>
      <button type="button" class="ranking-tab" data-lobby-tab="online">${ICONS.person} Gerade online</button>
      <button type="button" class="ranking-tab" data-lobby-tab="all">${ICONS.friends} Alle Profile</button>
      <button type="button" class="ranking-tab" data-lobby-tab="friends">${ICONS.friends} Freunde</button>
    </div>
    <div id="lobby-chat-pane">
      <div class="lobby-chat-list" id="lobby-chat-list"><div class="hint">Lade Chat …</div></div>
      ${canChat ? `<div class="lobby-chat-form">
          <input id="lobby-chat-input" maxlength="240" placeholder="Nachricht an alle online …" autocomplete="off">
          <button type="button" class="btn slim" id="lobby-chat-send">Senden</button>
        </div>
        <div class="hint">Höchstens 240 Zeichen. Kurz warten zwischen zwei Nachrichten.</div>`
        : `<div class="hint lobby-guest-hint">Als Gast kannst du mitlesen. Zum Schreiben leg dir ein Profil an.</div>
           <button type="button" class="btn slim" id="lobby-create-profile">👤 Profil anlegen</button>`}
    </div>
    <div id="lobby-profiles-pane" class="hidden">
      <div class="lobby-profile-list" id="lobby-profile-list"><div class="hint">Lade Spieler …</div></div>
    </div>
    <div id="lobby-friends-pane" class="hidden">
      <h3 class="menu-subheading">Meine Freunde</h3><div id="lobby-friend-list"><div class="hint">Lade …</div></div>
    </div>
    <div class="err" id="lobby-error"></div>
    <button type="button" class="btn secondary" onclick="closeModal()">Schließen</button>
  </div>`, 'lobby-modal');
  document.querySelectorAll('[data-lobby-tab]').forEach(b => b.onclick = () => {
    lobbyTab = b.dataset.lobbyTab;
    if (lobbyCache) renderLobbyModal(lobbyCache);
    if (lobbyTab === 'friends') loadLobbyFriends();
    refreshLobbyModal();
  });
  const createProfile = $('#lobby-create-profile');
  if (createProfile) createProfile.onclick = () => { closeModal(); profileMenu(); };
  const input = $('#lobby-chat-input'), send = $('#lobby-chat-send');
  const sendChat = async () => {
    const text = input.value.trim();
    if (!text) return;
    send.disabled = true;
    try {
      const out = await post('/api/chat', { ...presencePayload(), profile:getProfile(), text });
      input.value = '';
      showLobbyError({ message:'' });
      lobbyCache = { ...(lobbyCache || {}), ...out.lobby, profiles:(lobbyCache && lobbyCache.profiles) || [] };
      renderLobbyModal(lobbyCache);
      const list = $('#lobby-chat-list');
      if (list) list.scrollTop = list.scrollHeight;
    } catch (e) { showLobbyError(e); }
    finally { if (document.body.contains(send)) send.disabled = false; }
  };
  if (send && input) {
    send.onclick = sendChat;
    input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); sendChat(); } };
  }
  if (lobbyCache) renderLobbyModal(lobbyCache);
  refreshLobbyModal();
  stopLobbyChat();
  lobbyChatTimer = setInterval(refreshLobbyModal, 3000);
}
function joinTableById(id) {
  tableId = id; token = localStorage.getItem('wiz-token-' + id);
  state = null; lastVersion = -1; eventsReady = false; shownEvents.clear();
  pushBackGuard('/?t=' + tableId); startPolling();
}
function menuShell(title, inner) {
  clearInterval(pollTimer); pollTimer = null;
  app.className = 'home'; document.body.className = 'menu-bg'; applyReduceMotion();
  app.innerHTML = `${bannerHtml(true)}<div class="panel menu-panel"><h2 class="menu-heading">${title}</h2>${inner}</div>
    <button class="btn secondary menu-back" id="back-main">← Zurück zum Hauptmenü</button>`;
  $('#back-main').onclick = mainMenu;
}
async function achievementsMenu() {
  if (!hasProfile()) {
    menuShell('✨ Erfolge', '<div class="hint">Als Gast gibt es keine Erfolge, EP oder Punkte. Leg dir im Profil eins an, dann zählen Siege, Titel, Kartenrücken und Level.</div>');
    enterScreen('achievements'); return;
  }
  menuShell('✨ Erfolge', '<div id="ach-list"><div class="hint">Lade Erfolge …</div></div>');
  enterScreen('achievements');
  try {
    const data = await api('/api/achievements?profileId=' + encodeURIComponent(getProfile().id));
    const el = $('#ach-list'); if (!el) return;
    const done = data.achievements.filter(a=>a.unlocked).length;
    cacheOwnProgress(data.progress);
    const progress = data.progress || progressFromXp(getProfile().xp || 0);
    el.innerHTML = `<div class="level-box"><div class="level-head"><b>⭐ Level ${progress.level}</b><span>${progress.xp} EP</span></div>
      <div class="level-bar"><span style="width:${progress.progressPercent}%"></span></div>
      <div class="level-sub">Noch ${progress.neededForNext} EP bis Level ${progress.level + 1} · jeder Erfolg gibt +${data.achievementXp || 50} EP${data.league ? ` · Liga: ${data.league.icon} ${data.league.label}` : ''}</div></div>
      <div class="hint">${done} von ${data.achievements.length} Erfolgen freigeschaltet. Belohnungen wählst du im Profil (Titel/Kartenrücken).</div>` +
      data.achievements.map(a=>`<div class="achievement ${a.unlocked?'unlocked':'locked'}">
        <div class="ach-icon">${a.unlocked?a.icon:'🔒'}</div><div><b>${esc(a.name)}</b>
        <div>${esc(a.desc)}</div><small>Belohnung: ${esc(a.reward)} · +${data.achievementXp || 50} EP${a.unlocked?' · ✓ freigeschaltet':''}</small></div></div>`).join('');
  } catch { const el=$('#ach-list'); if(el) el.innerHTML='<div class="err">Erfolge gerade nicht erreichbar.</div>'; }
}
// „Schnelles Spiel“ (Dennis, v129): Ein Tipp im Hauptmenü startet
// sofort eine Bot-Partie mit Zufalls-Einstellungen – Zufalls-Pack
// (Grunddeck/Schattenpakt/Das Große Ritual), Zufalls-Spielerzahl
// 3–6, Runden zufällig (Schnell 5 / Schnell 8 / Standard), Zufalls-
// Schwierigkeit (alle vier Stufen), Ansage-Modus immer Standard,
// keine Twists. Läuft über den normalen Bot-Spiel-Startweg
// (Tisch erstellen → starten → Polling), wie bei der Tages-Challenge.
async function quickPlay() {
  try {
    const ident = gameIdentity();
    const pick = arr => arr[Math.floor(Math.random() * arr.length)];
    const mode = pick(['basis', 'jubilaeum', 'dennis']);
    const playerCount = 3 + Math.floor(Math.random() * 4); // 3–6
    const rounds = pick([5, 8, 0]); // 0 = Standard-Rundenzahl
    const difficulty = pick(['lehrling', 'schatten', 'bannkreis', 'erzmagier']);
    const opts = getOptions();
    const d = await post('/api/tables', {
      name: ident.name, profile: ident.profile, playerCount, rounds, mode, bidMode: 'offen',
      plusMinus: localStorage.getItem('wiz-plusminus') !== '0',
      difficulty, tempo: opts.tempo, announce: opts.announce });
    // Wie bei jedem anderen Einstieg (Tutorial/Tages-Challenge/Setup):
    // Die globalen Tisch-Variablen MÜSSEN aus der Antwort gesetzt und
    // der Poll-Zustand zurückgesetzt werden, bevor startPolling()
    // läuft – sonst pollt der Client den alten (oder gar keinen)
    // Tisch und die eben gestartete Partie erscheint nie (Bug v129:
    // quickPlay setzte tableId/token nicht, die Partie lief
    // serverseitig unsichtbar weiter).
    tableId = d.tableId; token = d.token;
    state = null; lastVersion = -1; eventsReady = false; shownEvents.clear();
    saveSeat(tableId, token);
    pushBackGuard('/?t=' + tableId);
    await post(`/api/tables/${tableId}/action`, { token, type: 'start' });
    startPolling();
  } catch (e) { showErr(e); }
}

async function dailyMenu() {
  const prof = getProfile();
  menuShell('📅 Tägliche Herausforderung', `
    <p>Jeden Tag eine andere Herausforderung für alle: Paket, Spielerzahl, Runden und Bot-Stärke wechseln täglich – von Lehrling über Aufsteiger-Bots bis zu Bannkreis-Meister und Erzmagier –, manchmal kommt ein Twist dazu. Dein bestes Ergebnis zählt in der Tages-Rangliste (nur mit Profil, als Gast spielst du ohne Wertung). Es gibt jeden Tag genau eine neue Herausforderung – die vom Vortag verfällt, Nachholen geht nicht.</p>
    <p class="daily-variant" id="daily-variant">Heutige Challenge: <span class="hint">Lade …</span></p>
    <button class="btn primary" id="daily-start">▶ Tages-Challenge spielen</button>
    <div id="weekly-box"><div class="hint">Lade Wochen-Challenge …</div></div>
    <div id="login-box"></div>
    <h3 class="menu-subheading">🏆 Tages-Rangliste</h3><div id="daily-list"><div class="hint">Lade …</div></div>
    <div class="err" id="err"></div>`);
  enterScreen('daily');
  $('#daily-start').onclick = async () => {
    try {
      const ident = gameIdentity();
      const d = await post('/api/tables', { name: ident.name, profile: ident.profile, daily:true, tempo:getOptions().tempo, announce:getOptions().announce });
      tableId=d.tableId; token=d.token; saveSeat(tableId,token); pushBackGuard('/?t='+tableId);
      await post(`/api/tables/${tableId}/action`, { token, type:'start' }); startPolling();
      reportFunnel('daily-started'); // Statistik-Trichter: Tages-Challenge gestartet
    } catch(e) { showErr(e); }
  };
  try {
    const data = await api('/api/daily' + (prof.id ? '?profileId=' + encodeURIComponent(prof.id) : ''));
    const vel=$('#daily-variant');
    if (vel && data.variant)
      vel.innerHTML = `Heute: <b>${esc(data.variant.title)}</b> – ${esc(data.variant.description)}`;
    // Wochen-Challenge (v129): Diese Woche zu holen + eigener
    // Fortschritt + Wochen-Rangliste der laufenden Woche.
    const wbox = $('#weekly-box');
    if (wbox && data.weekly) {
      const w = data.weekly;
      wbox.innerHTML = `
        <h3 class="menu-subheading">🎁 Wochen-Challenge</h3>
        <p class="weekly-reward-line"><img class="weekly-back-preview" src="${cardBackImg(w.reward.back)}" alt=""><span>Diese Woche zu holen: <b>${esc(w.reward.backLabel)}</b> (Kartenrücken) + Titel <b>„${esc(w.reward.title)}“</b> – schaffst du alle 7 Tages-Challenges dieser Woche (Freitag bis Donnerstag), gehört beides dir, für immer.</span></p>
        <p>${w.unlocked ? '✅ Diese Woche schon geschafft – Belohnung ist in deinem Profil!' : `Du hast <b>${w.daysDone} von 7</b> Tagen dieser Woche geschafft.`}</p>
        <div id="weekly-list">${w.list.length ? `<table class="scores ranking-table"><tr><th>#</th><th>Spieler</th><th>Punkte</th><th>Tage</th></tr>
          ${w.list.map((r,i)=>`<tr class="${r.id===prof.id?'own-row':''}"><td>${i+1}</td>
          <td class="ranking-player">${avatarHtml(r.avatar,r.color,'small',r.avatarImg)}<span>${esc(displayName(r, { own:r.id===prof.id }))}${leagueBadge(r)}</span></td>
          <td><b>${r.points}</b></td><td>${r.days} / 7</td></tr>`).join('')}</table>`
          : '<div class="hint">Diese Woche noch keine Punkte. Die Wochen-Rangliste startet jeden Freitag neu.</div>'}</div>`;
    }
    // Login-Challenge (v129): kompakter Block unter der Wochen-
    // Challenge. Gäste sehen nur den Profil-Hinweis (gezählt wird
    // ausschließlich mit Profil über den täglichen Login).
    const lbox = $('#login-box');
    if (lbox) {
      if (!hasProfile()) {
        lbox.innerHTML = `
        <h3 class="menu-subheading">🔑 Login-Challenge</h3>
        <p class="hint">Die Login-Challenge braucht ein Profil – als Gast zählen deine Login-Tage nicht. Belohnung: Titel „Treuer Schatten“ für 3 Tage in Folge.</p>`;
      } else if (data.loginChallenge) {
        const lc = data.loginChallenge;
        lbox.innerHTML = `
        <h3 class="menu-subheading">🔑 Login-Challenge</h3>
        <p>${lc.done
          ? 'Geschafft ✓ – der Titel „Treuer Schatten“ ist in deinem Profil freigeschaltet!'
          : `Fortschritt: <b>${lc.daysDone} von 3 Tagen</b> in Folge eingeloggt. Belohnung: Titel <b>„Treuer Schatten“</b> – ein ausgelassener Tag setzt die Serie zurück.`}</p>`;
      }
    }
    const el=$('#daily-list'); if(!el) return;
    el.innerHTML = data.list.length ? `<table class="scores ranking-table"><tr><th>#</th><th>Spieler</th><th>Punkte</th><th>Versuche</th></tr>
      ${data.list.map((r,i)=>`<tr class="${r.id===prof.id?'own-row':''}"><td>${i+1}</td>
      <td class="ranking-player">${avatarHtml(r.avatar,r.color,'small',r.avatarImg)}<span>${esc(displayName(r, { own:r.id===prof.id }))}</span></td>
      <td><b>${r.score}</b></td><td>${r.games}</td></tr>`).join('')}</table>`
      : '<div class="hint">Heute noch kein Ergebnis. Sei der Erste!</div>';
    // Server-Status schlägt die lokale Liste: erledigt ist erledigt.
    if (data.doneToday || data.list.some(r => r.id === prof.id)) markDailyDone(berlinToday().key);
  } catch { const el=$('#daily-list'); if(el) el.innerHTML='<div class="err">Tages-Rangliste nicht erreichbar.</div>'; }
}
// Freunde-Bildschirm: alle 4 s leise nachladen, damit neue Anfragen,
// Nachrichten-Badges und Online-Änderungen nicht erst beim erneuten
// Öffnen auftauchen (von Dennis/Sophia als „sehr spät“ gemeldet).
// Der Timer räumt sich selbst weg, sobald der Bildschirm verlassen wird.
// Inhalt: NUR Freunde + Freundschaftsanfragen (Dennis) – die Spieler-
// Liste gibt es nur noch im Sozialmenü-Tab „Alle Profile“.
let friendsScreenTimer = null;
function stopFriendsScreenRefresh() {
  if (friendsScreenTimer) { clearInterval(friendsScreenTimer); friendsScreenTimer = null; }
}
async function friendsMenu() {
  if (!hasProfile()) {
    menuShell('Freunde', '<div class="hint">Als Gast gibt es keine Freundesliste. Leg dir im Profil eins an, dann siehst du, wer online ist, und kannst Freunde einladen.</div>');
    enterScreen('friends'); return;
  }
  const prof = getProfile();
  menuShell('Freunde', `
    <div id="invite-box" class="hidden"></div>
    <h3 class="menu-subheading">Meine Freunde</h3><div id="friend-list"><div class="hint">Lade …</div></div>
    <div class="err" id="err"></div>`);
  enterScreen('friends'); heartbeat();
  const row = p => `<div class="friend-row">${avatarHtml(p.avatar,p.color,'small',p.avatarImg)}
    <span class="friend-name"><span class="online-dot ${p.online?'on':''}"></span>${nameSpanHtml(displayName(p))}${leagueBadge(p)}
    <small>${playerStatusText(p)} · ${p.ladderPoints ?? 20} Punkte</small></span>
    ${friendButtons(p, { list:true })}</div>`;
  const load = async () => {
    try {
      const data = await api('/api/friends?profileId='+encodeURIComponent(prof.id));
      const fl=$('#friend-list'); if(!fl) return;
      knownOpenGames = data.openGames || [];
      fl.innerHTML = friendRequestsHtml(data) + (data.friends.length ? data.friends.map(row).join('') : '<div class="hint">Noch keine Freunde. Spieler findest du im Sozialmenü im Tab „Alle Profile“ – dort kannst du Freundschaftsanfragen schicken.</div>');
      bindFriendButtons(() => friendsMenu());
    } catch { const fl=$('#friend-list'); if(fl) fl.innerHTML='<div class="err">Freundesliste nicht erreichbar.</div>'; }
  };
  load();
  stopFriendsScreenRefresh();
  friendsScreenTimer = setInterval(() => {
    if (currentScreen !== 'friends' || !$('#friend-list')) { stopFriendsScreenRefresh(); return; }
    load();
  }, 4000);
}
// Kurzer Übergang nur in den Portal-Buttons (Spiel starten und
// Spiel beitreten, optisch identisch): Der Button geht in echten
// Flammen auf (CSS transform/opacity), dann folgt die Aktion.
// Kein Vollbild-Overlay und keine zusätzliche Setup-Animation.
let portalTransitionBusy = false;
function portalBurn(btn, next) {
  if (portalTransitionBusy) return;
  if (motionReduced() || !btn) { next(); return; }
  portalTransitionBusy = true;
  // Nicht disabled setzen: .btn:disabled macht den ganzen Button inkl.
  // Flammen auf 45 % blass – das Feuer war dadurch kaum zu sehen.
  btn.setAttribute('aria-busy', 'true');
  btn.setAttribute('aria-disabled', 'true');
  btn.classList.remove('burning');
  void btn.offsetWidth; // Animation sicher neu starten
  btn.classList.add('burning');
  setTimeout(() => {
    // Animation sauber auslaufen lassen und den Button exakt auf den
    // Normalzustand zurücksetzen (Dennis): Klasse + Aria-Attribute weg,
    // sonst bleibt der rote Flammen-Glow (Fill-Mode der Keyframes)
    // z. B. unter der Beitreten-Liste stehen, wenn es zurück ins
    // Hauptmenü geht oder kein offenes Spiel da ist.
    btn.classList.remove('burning');
    btn.removeAttribute('aria-busy');
    btn.removeAttribute('aria-disabled');
    skipNextScreenAnimation = true;
    try { next(); }
    finally { portalTransitionBusy = false; }
  }, 900);
}
// Erststart-Abfrage (Dennis): Wer OHNE Profil zum ersten Mal auf
// „Spiel erstellen“ geht, wird einmal gefragt: Profil erstellen
// oder als Gast fortfahren? Profil → direkt ins Profil-Erstellen-
// Menü; Gast → normal ins Spiel-erstellen-Menü (dort gibt er seinen
// Gast-Namen ein). Die Wahl wird gemerkt (wiz-profile-choice-asked)
// – wer als Gast weitergemacht hat, wird nicht bei jedem Erstellen
// erneut gefragt (Profil geht jederzeit über „Profil“). Wer bereits
// ein Profil hat, sieht die Abfrage nie.
function portalToSetup(btn) {
  if (!hasProfile()) {
    let asked = null;
    try { asked = localStorage.getItem('wiz-profile-choice-asked'); } catch {}
    if (!asked) {
      try { localStorage.setItem('wiz-profile-choice-asked', '1'); } catch {}
      modal(`<h3>👤 Profil oder Gast?</h3>
        <p>Willst du ein Profil erstellen (mit Level, Liga und Erfolgen) – oder erst mal ohne Profil als Gast spielen? Als Gast kannst du im nächsten Schritt einfach einen Namen eingeben.</p>
        <button class="btn" id="first-create-profile">👤 Profil erstellen</button>
        <button class="btn secondary" id="first-create-guest">Als Gast fortfahren</button>`, 'first-start-modal');
      $('#first-create-profile').onclick = () => { closeModal(); profileEditMenu(true); };
      $('#first-create-guest').onclick = () => { closeModal(); portalBurn(btn, setupMenu); };
      return;
    }
  }
  portalBurn(btn, setupMenu);
}
function portalToJoin(btn) { portalBurn(btn, openGamesMenu); }
// „Spiel beitreten“: Liste offener, wartender Lobbys (Server-Endpunkt
// /api/open-games). Beitreten führt direkt in die Lobby des Spiels.
// ---------- Dunkle Menü-Symbole (Dennis) ----------
// Einheitliche, düstere Bildsprache statt bunter Standard-Emojis:
// feine Gold-Glyphen (SVG, currentColor) auf dunklem Grund – in der
// oberen Leiste und im Hauptmenü dieselben Symbole.
const svgIcon = inner => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const ICONS = {
  chat: svgIcon('<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>'),
  person: svgIcon('<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>'),
  friends: svgIcon('<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>'),
  trophy: svgIcon('<path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M7 5H4a2 2 0 0 0-2 2c0 2 1.8 3.6 5 3.6"/><path d="M17 5h3a2 2 0 0 1 2 2c0 2-1.8 3.6-5 3.6"/>'),
  book: svgIcon('<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>'),
  gear: svgIcon('<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>'),
  key: svgIcon('<circle cx="8" cy="16" r="5"/><path d="M11.6 12.4L21 3"/><path d="M16.5 7.5l3 3"/>'),
  install: svgIcon('<path d="M12 3v11"/><path d="M6.5 10.5L12 16l5.5-5.5"/><path d="M4 20h16"/>'),
  news: svgIcon('<path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M10.3 21a2 2 0 0 1 3.4 0"/>'),
};
// Tages-Challenge-Symbol: Kalenderblatt mit der HEUTIGEN Tageszahl
// (Europe/Berlin), Wochentags-Kürzel klein darüber (Dennis).
function berlinToday() {
  const now = new Date();
  return {
    day: new Intl.DateTimeFormat('de-DE', { timeZone:'Europe/Berlin', day:'numeric' }).format(now),
    dow: new Intl.DateTimeFormat('de-DE', { timeZone:'Europe/Berlin', weekday:'short' }).format(now).replace(/\./g, ''),
    key: new Intl.DateTimeFormat('en-CA', { timeZone:'Europe/Berlin', year:'numeric', month:'2-digit', day:'2-digit' }).format(now),
  };
}
function dailyIconHtml() {
  const t = berlinToday();
  return `<span class="cal-glyph" aria-hidden="true"><span class="cal-dow" id="cal-dow">${t.dow}</span><span class="cal-day" id="cal-day">${t.day}</span></span><span class="daily-badge hidden" id="daily-open-badge"></span>`;
}
// Offene Tages-Challenge (Dennis): Es gibt jeden Tag genau EINE neue
// Herausforderung. Die vom Vortag verfällt – kein Nachholen, kein
// Aufsammeln. Die Badge zählt deshalb nur die heutige Challenge:
// 1, solange sie heute noch ungespielt ist, sonst gar keine Badge.
function dailyOpenList() { try { return JSON.parse(localStorage.getItem('wiz-daily-open') || '[]'); } catch { return []; } }
function dailyDoneList() { try { return JSON.parse(localStorage.getItem('wiz-daily-done') || '[]'); } catch { return []; } }
function dailyOpenCount() {
  return dailyDoneList().includes(berlinToday().key) ? 0 : 1;
}
function markDailySeen() {
  const { key } = berlinToday();
  // Alte Tage verfallen: Die Offen-Liste kennt nur noch heute.
  localStorage.setItem('wiz-daily-open', JSON.stringify(dailyDoneList().includes(key) ? [] : [key]));
}
function markDailyDone(dateKey) {
  if (!dateKey) return;
  const done = dailyDoneList();
  if (!done.includes(dateKey)) { done.push(dateKey); localStorage.setItem('wiz-daily-done', JSON.stringify(done.slice(-30))); }
  localStorage.setItem('wiz-daily-open', JSON.stringify(dailyOpenList().filter(d => d !== dateKey)));
  refreshDailyBadge();
}
// ---------- Freischalt-Overlays (Dennis) ----------
// Neuer Erfolg direkt am Spielende einmal groß zeigen; beim nächsten
// Hauptmenü-Besuch zusätzlich alles Neue (Erfolge, Titel,
// Kartenrücken) gesammelt zeigen – zusammen exakt EIN einziges Mal:
// Was auf einem der beiden Wege schon gezeigt wurde, taucht auf dem
// anderen nie wieder als „neu“ auf. Der Gesehen-Status wird im Moment
// des Anzeigens serverseitig im Profil gespeichert (unlockSeen) und
// zusätzlich lokal vorgemerkt, damit auch ein fehlgeschlagener
// Server-POST, ein Hintergrund-Tipp zum Schließen, ein App-Neustart
// oder ein Deploy nichts doppelt zeigt.
let unlockOverlayTimer = null, unlockShownGameKey = '', unlockNewsChecked = false;
const unlockShownIds = new Set();
function unlockSeenPending() {
  try { const v = JSON.parse(localStorage.getItem('wiz-unlock-seen-pending') || '[]'); return Array.isArray(v) ? v.map(String) : []; }
  catch { return []; }
}
function queueUnlockSeen(ids) {
  const pending = new Set(unlockSeenPending());
  for (const id of ids || []) pending.add(String(id));
  try { localStorage.setItem('wiz-unlock-seen-pending', JSON.stringify([...pending].slice(0, 100))); } catch { /* nur lokale Absicherung */ }
}
function showUnlockOverlay(items, title) {
  if (!items || !items.length) return;
  let el = $('#unlock-overlay');
  if (!el) { el = document.createElement('div'); el.id = 'unlock-overlay'; document.body.appendChild(el); }
  el.innerHTML = `<div class="unlock-card"><div class="unlock-title">${esc(title || '🏆 Neue Erfolge freigeschaltet!')}</div>`
    + items.map(a => `<div class="unlock-row"><span class="unlock-icon">${esc(a.icon || '✨')}</span><span class="unlock-main"><b>${esc(a.name)}</b>${a.reward ? `<small>${esc(a.reward)}</small>` : ''}</span></div>`).join('')
    + `<button type="button" class="btn unlock-close">Alles klar!</button></div>`;
  el.classList.remove('hidden');
  el.querySelector('.unlock-close').onclick = hideUnlockOverlay;
  el.onclick = e => { if (e.target === el) hideUnlockOverlay(); };
  clearTimeout(unlockOverlayTimer);
  unlockOverlayTimer = setTimeout(hideUnlockOverlay, 8000);
}
function hideUnlockOverlay() {
  const el = $('#unlock-overlay');
  if (el) el.classList.add('hidden');
  clearTimeout(unlockOverlayTimer);
}
async function markUnlocksSeen(ids) {
  // IDs lokal vormerken und an den Server melden; was der Server noch
  // nicht bestätigt hat, bleibt in der lokalen Warteschlange und wird
  // beim nächsten Kontakt nachgereicht – bis dahin sperrt die lokale
  // Vormerkung jede erneute „Neu“-Anzeige auf diesem Gerät.
  queueUnlockSeen(ids);
  const pending = unlockSeenPending();
  if (!pending.length || !hasProfile()) return;
  try {
    await post('/api/profile/unlock-seen', { profile: getProfile(), ids: pending });
    const rest = unlockSeenPending().filter(id => !pending.includes(id));
    try { localStorage.setItem('wiz-unlock-seen-pending', JSON.stringify(rest)); } catch { /* egal */ }
  } catch { /* Warteschlange bleibt bestehen und wird später nachgereicht */ }
}
// EIN zentraler Weg für beide Overlays (Spielende + Hauptmenü):
// Nur zeigen, was in dieser Sitzung noch nicht gezeigt wurde und
// nicht schon als gesehen vorgemerkt ist – und im selben Moment als
// gesehen speichern, nicht erst beim Schließen.
function presentUnlockItems(items, title) {
  const pending = new Set(unlockSeenPending());
  const fresh = (items || []).filter(a => a && a.id && !unlockShownIds.has(a.id) && !pending.has(a.id));
  if (!fresh.length) return false;
  for (const a of fresh) unlockShownIds.add(a.id);
  markUnlocksSeen(fresh.map(a => a.id));
  showUnlockOverlay(fresh, title);
  return true;
}
async function checkUnlockNews() {
  if (unlockNewsChecked || !hasProfile()) return;
  unlockNewsChecked = true;
  try {
    await markUnlocksSeen([]); // offene Gesehen-Meldungen zuerst nachreichen
    const data = await api('/api/achievements?profileId=' + encodeURIComponent(getProfile().id));
    const items = data.newUnlocks || [];
    if (!items.length) return;
    if (currentScreen !== 'main') { unlockNewsChecked = false; return; } // später im Hauptmenü zeigen
    presentUnlockItems(items, '🏆 Neue Erfolge freigeschaltet!');
  } catch { unlockNewsChecked = false; }
}
// ---------- Update-Infos (Dennis) ----------
// Nach jedem Update zeigt das Hauptmenü, was sich geändert hat –
// kurz und knackig in Spielersprache, ohne Technik-Jargon. Gezeigt
// wird immer nur der Eintrag der NEUESTEN Version („Neues vom
// <Datum>“) – ältere Einträge tauchen in der Anzeige NICHT auf,
// auch keine vom selben Tag (Dennis, 31.12.2026: keine
// Tages-Zusammenführung mehr). Die Stichpunkte stehen in
// UPDATE_NOTES; künftige Builds tragen ihre Punkte NUR dort ein
// (eine Stelle, pro Version ein Eintrag mit Veröffentlichungs-
// Datum). Automatisches Aufpoppen beim ersten Start gibt es NUR,
// wenn der neueste Eintrag von HEUTE ist (Kalendertag
// Europe/Berlin) und seine Version noch ungesehen ist; bei älteren
// Neuigkeiten ploppt nichts auf – dann weist nur der rote Punkt am
// Update-Symbol in der Kopfleiste darauf hin, und die Infos lassen
// sich dort jederzeit nachlesen. Der Gesehen-Stand (localStorage
// „wiz-news-seen“) wird erst beim Wegklicken gespeichert. Die
// eigene Version kommt aus der Asset-Version der Seite (app.js?v=…)
// – dieselbe Versionsführung wie SW-Cache und Cache-Busting, keine
// zweite Versions-Wahrheit.
const UPDATE_NOTES = {
  131: { date: '2027-01-01', title: 'Neujahrs-Update 1.1', items: [
    'Neu: „Schnelles Spiel“ im Hauptmenü – ein Tipp und die Partie startet mit zufälligen Einstellungen.',
    'Neu: Wochen-Challenge – schaffst du alle 7 Tages-Challenges einer Woche, schaltest du einen exklusiven Kartenrücken und einen Titel frei. Was diese Woche zu holen ist, steht bei der Tages-Challenge – dazu gibt es eine Wochen-Rangliste.',
    'Rangliste neu sortiert: alle Spieler mit Punkten und Liga-Symbol in einer Liste. Die Bot-Statistiken findest du jetzt in deinem Profil.',
    'Neu: Bei Freunden und allen Spielern steht jetzt kurz dabei: „Spiel offen“, „Online“ oder „Im Spiel“.',
    'Wer eine laufende Partie verlässt, wird durch einen Bot ersetzt – die Partie läuft für die anderen weiter.',
    'Bluttrinker wirkt jetzt nur, wenn der Stich-Gewinner schon einen Stich hat.',
    'Fehler behoben: Ausgelöschte Sonderkarten zeigen keine Wirkung mehr.',
    'Die Turnierserie ist raus – jedes Spiel zählt jetzt für sich als Einzelspiel.',
    'Optionen aufgeräumt: Die eigene Spielernamen-Zeile ist dort entfernt.',
  ] },
  121: { date: '2026-12-31', items: [
    'Tisch bei 6 Spielern komplett neu angeordnet: alle Namen gut lesbar, jede Karte klar an ihrem Platz',
    'Keine schwarze Leerfläche mehr unter dem Tisch',
  ] },
  122: { date: '2026-12-31', items: [
    'Neu: Nach jedem Update zeigen wir dir hier kurz, was sich geändert hat',
  ] },
  123: { date: '2026-12-31', items: [
    'Tisch bei 6 Spielern neu angeordnet: oben und unten je drei Spieler, die Karten liegen direkt an den Kästen – sofort klar, wer was gespielt hat',
  ] },
  124: { date: '2026-12-31', items: [
    'Neues Sonderkarten-Tutorial: Alle Sonderkarten über 3 Runden kennenlernen – mit Erklärung, sobald eine gespielt wird',
  ] },
  125: { date: '2026-12-31', items: [
    'Update-Infos jetzt oben in der Leiste: Tages-Zusammenfassung jederzeit nachlesen, roter Punkt bei Neuigkeiten',
  ] },
  127: { date: '2026-12-31', items: [
    'Fehler bei Sonderkarte Bannkreis wurde behoben',
  ] },
  130: { date: '2027-01-01', items: [
    'Die Turnierserie ist raus – jedes Spiel zählt jetzt für sich als Einzelspiel.',
    'Optionen aufgeräumt: Die eigene Spielernamen-Zeile ist dort entfernt.',
  ] },
  129: { date: '2026-12-31', title: 'Neujahrs-Update 1.1', items: [
    'Neu: „Schnelles Spiel“ im Hauptmenü – ein Tipp und die Partie startet mit zufälligen Einstellungen.',
    'Neu: Wochen-Challenge – schaffst du alle 7 Tages-Challenges einer Woche, schaltest du einen exklusiven Kartenrücken und einen Titel frei. Was diese Woche zu holen ist, steht bei der Tages-Challenge – dazu gibt es eine Wochen-Rangliste.',
    'Rangliste neu sortiert: alle Spieler mit Punkten und Liga-Symbol in einer Liste. Die Bot-Statistiken findest du jetzt in deinem Profil.',
    'Neu: Bei Freunden und allen Spielern steht jetzt kurz dabei: „Spiel offen“, „Online“ oder „Im Spiel“.',
    'Wer eine laufende Partie verlässt, wird durch einen Bot ersetzt – die Partie läuft für die anderen weiter.',
    'Bluttrinker wirkt jetzt nur, wenn der Stich-Gewinner schon einen Stich hat.',
    'Fehler behoben: Ausgelöschte Sonderkarten zeigen keine Wirkung mehr.',
  ] },
};
// Reine Logik (testbar): Gezeigt wird NUR der Eintrag der neuesten
// Version (bis zur eigenen Version) – keine Zusammenführung, auch
// nicht von Versionen desselben Tages; ältere Einträge erscheinen
// in der Anzeige nicht. (`notes` nur für Tests.)
function latestUpdateEntry(currentVersion, notes) {
  const src = notes || UPDATE_NOTES;
  const versions = Object.keys(src).map(Number)
    .filter(v => v <= currentVersion && src[v] && src[v].date && Array.isArray(src[v].items))
    .sort((a, b) => b - a);
  if (!versions.length) return null;
  const entry = src[versions[0]];
  return { version: versions[0], date: entry.date, title: entry.title || null, items: entry.items.slice() };
}
// Datumsschlüssel '2026-12-31' → '31.12.2026' (reine Zeichenarbeit,
// keine Zeitzonen-Fallen).
function formatUpdateDate(dateKey) {
  const p = String(dateKey || '').split('-');
  return p.length === 3 ? `${p[2]}.${p[1]}.${p[0]}` : String(dateKey || '');
}
// Ungesehen = es gibt eine Version, die neuer ist als der
// Gesehen-Stand (steuert den roten Punkt am Update-Symbol –
// unabhängig vom Alter der Updates).
function hasUnseenUpdateNews(seenVersion, currentVersion) {
  return Object.keys(UPDATE_NOTES).map(Number)
    .some(v => v > (seenVersion || 0) && v <= currentVersion);
}
// Automatisches Aufpoppen NUR, wenn der neueste Eintrag von heute
// ist und seine Version noch ungesehen ist.
function shouldAutoShowUpdateNews(seenVersion, currentVersion, todayKey, notes) {
  const entry = latestUpdateEntry(currentVersion, notes);
  if (!entry || entry.date !== todayKey) return false;
  return entry.version > (seenVersion || 0);
}
function updateNewsSeenVersion() {
  try { return parseInt(localStorage.getItem('wiz-news-seen'), 10) || 0; } catch { return 0; }
}
function markUpdateNewsSeen(version) {
  try { localStorage.setItem('wiz-news-seen', String(version)); } catch { /* nur lokal */ }
}
// Ende der reinen Update-News-Logik (darüber keine DOM-Zugriffe).
function detectAppBuild() {
  try {
    const src = (document.currentScript && document.currentScript.src)
      || (document.querySelector('script[src*="app.js?v="]') || {}).src || '';
    const m = /[?&]v=(\d+)/.exec(src);
    if (m) return parseInt(m[1], 10);
  } catch { /* ohne erkennbare Asset-Version kein Overlay */ }
  return 0;
}
const APP_BUILD = detectAppBuild();
let updateNewsState = 'idle'; // idle | waiting | shown
function maybeShowUpdateNews() {
  if (updateNewsState !== 'idle') return;
  refreshNewsDot();
  // Aufpoppen nur bei Updates von HEUTE (Europe/Berlin) und nur
  // einmal pro Version – Älteres meldet allein der rote Punkt.
  if (!shouldAutoShowUpdateNews(updateNewsSeenVersion(), APP_BUILD, berlinToday().key)) return;
  if (currentScreen !== 'main') return; // nur im Hauptmenü, nie im Spiel
  updateNewsState = 'waiting';
  let tries = 0;
  const attempt = () => {
    if (currentScreen !== 'main') { updateNewsState = 'idle'; return; } // später im Hauptmenü zeigen
    // Nicht über ein offenes Freischalt-Overlay legen: erst anzeigen,
    // wenn es weg ist – beide kommen nacheinander, nie übereinander.
    const u = $('#unlock-overlay');
    if (u && !u.classList.contains('hidden')) {
      if (++tries > 40) { updateNewsState = 'idle'; return; } // nicht ewig warten, nächster Menü-Besuch versucht es erneut
      setTimeout(attempt, 750);
      return;
    }
    updateNewsState = 'shown';
    showUpdateNewsOverlay(latestUpdateEntry(APP_BUILD));
  };
  setTimeout(attempt, 400); // dem Freischalt-Check einen Moment Vorsprung geben
}
// Manuelles Öffnen über das Update-Symbol in der Kopfleiste: zeigt
// jederzeit dieselbe Ansicht (nur der Eintrag der neuesten
// Version) – auch wenn das Update nicht von heute ist.
// Öffnen zählt als gesehen wie das Wegklicken des Overlays.
function openUpdateNews() {
  const el = $('#news-overlay');
  if (el && !el.classList.contains('hidden')) return; // schon offen
  const entry = latestUpdateEntry(APP_BUILD);
  if (!entry) return;
  updateNewsState = 'shown';
  showUpdateNewsOverlay(entry);
}
function showUpdateNewsOverlay(entry) {
  if (!entry) return;
  let el = $('#news-overlay');
  if (!el) { el = document.createElement('div'); el.id = 'news-overlay'; document.body.appendChild(el); }
  el.innerHTML = `<div class="news-card"><div class="news-title">SHADOWTRICK Alpha</div>`
    + `<div class="news-date">Neues vom ${esc(formatUpdateDate(entry.date))}</div>`
    + (entry.title ? `<div class="news-edition">${esc(entry.title)}</div>` : '')
    + `<ul class="news-list">`
    + entry.items.map(t => `<li>${esc(t)}</li>`).join('') + `</ul>`
    + `<button type="button" class="btn news-close">Alles klar</button></div>`;
  el.classList.remove('hidden');
  el.querySelector('.news-close').onclick = hideUpdateNewsOverlay;
  el.onclick = e => { if (e.target === el) hideUpdateNewsOverlay(); };
}
function hideUpdateNewsOverlay() {
  const el = $('#news-overlay');
  if (el) el.classList.add('hidden');
  markUpdateNewsSeen(APP_BUILD); // Gesehen-Stand erst beim Wegklicken speichern
  updateNewsState = 'idle';
  refreshNewsDot(); // roter Punkt verschwindet mit dem Gesehen-Stand
}
// Roter Punkt am Update-Symbol in der Kopfleiste: sichtbar, solange
// es ungelesene Update-Infos gibt – egal, von welchem Tag sie sind.
function refreshNewsDot() {
  const dot = $('#news-dot');
  if (!dot) return;
  dot.classList.toggle('hidden', !hasUnseenUpdateNews(updateNewsSeenVersion(), APP_BUILD));
}
function refreshDailyBadge() {
  const t = berlinToday();
  const dayEl = $('#cal-day'), dowEl = $('#cal-dow');
  if (dayEl) dayEl.textContent = t.day;
  if (dowEl) dowEl.textContent = t.dow;
  const badge = $('#daily-open-badge');
  if (!badge) return;
  const n = dailyOpenCount();
  badge.textContent = n > 9 ? '9+' : String(n);
  badge.classList.toggle('hidden', n === 0);
}
async function openGamesMenu() {
  modal(`<div id="open-games-content">
    <h3>Offene Spiele</h3>
    <div id="open-games-list"><div class="hint">Lade offene Spiele …</div></div>
    <button type="button" class="btn secondary" onclick="closeModal()">Schließen</button>
  </div>`, 'lobby-modal');
  try {
    const data = await api('/api/open-games');
    const list = $('#open-games-list');
    if (!list) return;
    const games = data.games || [];
    knownOpenGames = games;
    list.innerHTML = games.length ? games.map(g => `
      <div class="open-game-row">
        <span class="friend-name">${nameSpanHtml((g.hostTitle ? g.hostTitle + ' ' : '') + (g.hostName || ''))}
        <small>${esc(modeText(g))} · ${g.occupied ?? (g.playerCount - g.freeSeats)} von ${g.playerCount} Plätzen besetzt · ${g.freeSeats} frei</small></span>
        <button class="btn slim" data-open-join="${esc(g.tableId)}">Beitreten</button>
      </div>`).join('')
      : '<div class="hint lobby-empty">Gerade wartet kein offenes Spiel. Starte selbst eins oder lade Freunde ein.</div>';
    list.querySelectorAll('[data-open-join]').forEach(b => b.onclick = () => {
      closeModal(); joinTableById(b.dataset.openJoin);
    });
  } catch {
    const list = $('#open-games-list');
    if (list) list.innerHTML = '<div class="err">Offene Spiele gerade nicht erreichbar.</div>';
  }
}
function mainMenu() {
  clearInterval(pollTimer); pollTimer = null;
  setConnLost(false); // im Menü keine Verbindungs-Leiste zurücklassen
  app.className = 'home menu-top'; document.body.className = 'menu-bg';
  applyReduceMotion();
  app.innerHTML = `
    <div class="main-menu">
      <div class="lobby-box lobby-strip" id="lobby-box" aria-live="polite">
        <div class="strip-online-total none-online" id="lobby-online-total" title="Spieler online" aria-label="Spieler online"><span class="online-total-dot" aria-hidden="true"></span><span id="lobby-online-count">… online</span></div>
        <div class="strip-spacer"></div>
        <div class="strip-actions">
          <button type="button" class="strip-icon" id="menu-news" title="Update-Infos" aria-label="Update-Infos öffnen">${ICONS.news}<span class="news-dot hidden" id="news-dot" aria-hidden="true"></span></button>
          <button type="button" class="strip-icon" id="menu-daily" title="Tages-Challenge" aria-label="Tages-Challenge öffnen">${dailyIconHtml()}</button>
          <button type="button" class="strip-icon" id="menu-ranking" title="Rangliste & Liga" aria-label="Rangliste und Liga öffnen">${ICONS.trophy}</button>
          <button type="button" class="strip-icon" id="menu-chat" title="Chat" aria-label="Chat öffnen">${ICONS.chat}</button>
          <button type="button" class="strip-icon" id="menu-players" title="Sozialmenü" aria-label="Sozialmenü öffnen">${ICONS.person}</button>
          <button type="button" class="strip-icon friends-indicator none-online" id="menu-friends-online" title="Keine Freunde online" aria-label="Keine Freunde online"><span class="strip-emoji" aria-hidden="true">${ICONS.friends}</span><span class="friends-dot" aria-hidden="true"></span><span class="friends-count hidden" id="friends-online-count"></span></button>
          <button type="button" class="strip-icon menu-close" id="menu-close" title="Spiel schließen" aria-label="Spiel schließen">✕</button>
        </div>
      </div>
      ${bannerHtml(false)}
      <div class="menu-bottom">
      <div id="invite-box" class="hidden"></div>
      <div class="rejoin-row rejoin-bar hidden" id="rejoin-row">
        <button class="btn rejoin" id="rejoin">↩ Zurück ins Spiel</button>
        <button type="button" class="rejoin-x" id="rejoin-leave" title="Dieses Spiel verlassen" aria-label="Dieses Spiel verlassen">✕</button>
      </div>
      <div class="hint hidden" id="rejoin-hint"></div>
      <button class="btn main-btn primary portal-play menu-trio" id="menu-quick"><span class="portal-play-label">⚡ Schnelles Spiel</span></button>
      <button class="btn main-btn primary portal-play menu-trio" id="menu-play"><span class="portal-play-label">▶ Spiel erstellen</span></button>
      <button class="btn main-btn primary portal-play menu-trio" id="menu-join"><span class="portal-play-label">${ICONS.key} Spiel beitreten</span></button>
      <div class="menu-grid">
        <button class="btn main-btn" id="menu-profile">${ICONS.person} Profil</button>
        <button class="btn main-btn" id="menu-options">${ICONS.gear} Optionen</button>
      </div>
      ${isStandaloneApp() ? '' : `<button class="btn main-btn menu-install" id="install-app">${ICONS.install} App installieren</button>`}
      ${/* Fester APK-Download im Browser: hängt NICHT an PWA-Status oder
           localStorage (der „App installieren“-Button verschwand darüber,
           z. B. nach Domainwechsel oder gesetztem Installiert-Merker),
           sondern steht immer da – außer in der APK-Hülle selbst
           (nativeAppInfo: ShadowtrickApp-UA/NativeBridge).
           WICHTIG: Bei jedem APK-Update die Datei public/SHADOWTRICK.apk
           durch die neue APK ersetzen! */
        nativeAppInfo().native ? '' : `<a class="btn main-btn menu-download" id="download-app" href="/SHADOWTRICK.apk" download>📱 App herunterladen</a>`}
      <div class="err" id="err"></div>
      </div>
    </div>`;
  $('#menu-quick').onclick = e => portalBurn(e.currentTarget, () => quickPlay());
  $('#menu-play').onclick = e => portalToSetup(e.currentTarget);
  $('#menu-join').onclick = e => portalToJoin(e.currentTarget);
  $('#menu-news').onclick = openUpdateNews;
  $('#menu-daily').onclick = dailyMenu;
  $('#menu-chat').onclick = () => openLobby('chat');
  $('#menu-players').onclick = () => openLobby('online');
  $('#menu-friends-online').onclick = () => openFriendsOnline();
  $('#menu-profile').onclick = profileMenu;
  $('#menu-ranking').onclick = () => rankingMenu('ladder');
  $('#menu-options').onclick = optionsMenu;
  const installBtn = $('#install-app');
  if (installBtn) installBtn.onclick = installApp;
  $('#menu-close').onclick = closeGameFromMenu;
  updateInstallButton();
  enterScreen('main');
  markDailySeen();
  refreshDailyBadge();
  refreshNewsDot();
  checkUnlockNews();
  maybeShowUpdateNews();
  startPresence();
  startLobbyPolling();
  savedTableHook = null; // Setup-Hook gilt nur in der Setup-Ansicht
  checkSavedTable();
}
function profileMenu() {
  // Erst Profil ansehen (mit Statistiken), Bearbeiten per Button.
  // Wer noch kein Profil hat, legt beim ersten Klick eins an.
  if (!hasProfile()) return profileEditMenu(true);
  clearInterval(pollTimer); pollTimer = null;
  app.className = 'home'; document.body.className = 'menu-bg';
  applyReduceMotion();
  const prof = getProfile();
  app.innerHTML = `
    ${bannerHtml(true)}
    <div class="panel menu-panel">
      <h2 class="menu-heading">${ICONS.person} Profil</h2>
      <div class="profile-head profile-view-head">${avatarHtml(prof.avatar, prof.color, 'big', prof.avatarImg)}
        <div class="profile-head-main">
          <div class="profile-name" id="profile-display-name">${esc(displayName(prof))}</div>
          <div class="profile-level-line" id="profile-level-line">${prof.level ? '⭐ Level ' + prof.level : 'Level wird geladen …'}</div>
          <div class="level-bar profile-ep-bar"><span id="profile-ep-fill" style="width:0%"></span></div>
          <div class="profile-ep-sub" id="profile-ep-sub"></div>
        </div></div>
      <div id="profile-stats"><div class="hint">Lade Statistiken …</div></div>
      <button class="btn primary" id="prof-edit">✏️ Profil bearbeiten</button>
      <button class="btn" id="prof-achievements">✨ Erfolge</button>
    </div>
    <button class="btn secondary menu-back" id="back-main">← Zurück zum Hauptmenü</button>`;
  $('#prof-edit').onclick = () => profileEditMenu(false);
  $('#prof-achievements').onclick = achievementsMenu;
  $('#back-main').onclick = mainMenu;
  enterScreen('profile');
  loadProfileStats(prof);
}
async function loadProfileStats(prof) {
  const el = $('#profile-stats');
  let cats = {}, serverProfile = null;
  try {
    const data = await api('/api/ranking?profileId=' + encodeURIComponent(prof.id));
    serverProfile = data.profile || null;
    if (serverProfile && serverProfile.snapshot) saveProgressBackup(serverProfile.snapshot);
    for (const [key] of PROFILE_CAT_TABS) {
      const list = (data.lists && data.lists[key]) || [];
      const idx = list.findIndex(r => r.id === prof.id);
      cats[key] = idx >= 0 ? { ...list[idx], place: idx + 1 } : null;
    }
  } catch { /* offline: Cache/Nullen zeigen */ }
  if (!el || !document.body.contains(el)) return;
  const progress = (serverProfile && serverProfile.progress)
    || progressFromXp(prof.xp || 0);
  cacheOwnProgress(progress);
  const ladder = (serverProfile && serverProfile.ladder)
    || { points:50, games:0, wins:0, seconds:0, lasts:0, bestPlace:null };
  const headName = $('#profile-display-name');
  if (headName) headName.textContent = displayName({ ...prof, level:progress.level });
  const headLevel = $('#profile-level-line');
  const myLeague = (serverProfile && serverProfile.league) || leagueForPoints(ladder.points);
  // Kopf-Karte: nur Level + EP-Fortschritt (Liga/Punkte stehen in der Liga-Karte).
  if (headLevel) headLevel.textContent = `⭐ Level ${progress.level} · ${progress.xp} EP`;
  const epFill = $('#profile-ep-fill');
  if (epFill) epFill.style.width = progress.progressPercent + '%';
  const epSub = $('#profile-ep-sub');
  if (epSub) epSub.textContent = `${progress.intoLevel} / ${progress.nextLevelXp - progress.currentLevelXp} EP in diesem Level · noch ${progress.neededForNext} EP bis Level ${progress.level + 1}`;
  const tot = { games:0, wins:0, bestPlace:null, bestStreak:0 };
  for (const key of Object.keys(cats)) {
    const c = cats[key]; if (!c) continue;
    tot.games += c.games; tot.wins += c.wins;
    tot.bestStreak = Math.max(tot.bestStreak, c.bestStreak || 0);
    if (tot.bestPlace === null || c.place < tot.bestPlace) tot.bestPlace = c.place;
  }
  const losses = tot.games - tot.wins;
  const quote = tot.games ? Math.round(100 * tot.wins / tot.games) : 0;
  const stat = (v, label) => `<div class="profile-stat"><b>${v}</b><span>${label}</span></div>`;
  el.innerHTML = `
    <div class="level-box league-box profile-league-box">
      <div class="league-status-head">${leagueLogo(myLeague.id)}
        <div class="league-status-text">
          <div class="level-head"><b>Liga ${myLeague.label}</b><span>${ladder.points} Punkte</span></div>
          <div class="level-sub">${myLeague.nextAt ? `Noch ${myLeague.pointsToNext} Punkte bis ${leagueForPoints(ladder.points + myLeague.pointsToNext).label}` : 'Oberste Staffel erreicht – Obsidian 3, stärker geht nicht!'}</div>
        </div></div>
      <button class="btn slim secondary league-open-btn" id="profile-leagues">🏆 Rangliste & Liga: alle Stufen & Punkte</button>
    </div>
    <div class="profile-stats">
      ${stat(tot.games, 'Spiele')}
      ${stat(tot.wins, 'Siege')}${stat(losses, 'Niederlagen')}
      ${stat(quote + '%', 'Siegquote')}
      ${stat(tot.bestStreak || '–', 'Beste Siegesserie')}
      ${stat(tot.bestPlace ? '#' + tot.bestPlace : '–', 'Bester Ranglistenplatz')}
    </div>
    <table class="scores profile-cat-table"><tr><th>Wertung</th><th>Punkte</th><th>Siege</th><th>Spiele</th><th>Quote</th><th>Platz</th></tr>
    ${PROFILE_CAT_TABS.map(([key,label]) => { const c = cats[key];
      const points = key === 'ladder' ? ladder.points : (c ? c.points : 0);
      const catLabel = key === 'ladder' ? '⚔️ Online gegen Spieler' : label;
      const quote = c && c.games ? Math.round(100 * c.wins / c.games) : 0;
      return `<tr><td>${catLabel}</td><td><b>${points}</b></td><td>${c ? c.wins : 0}</td><td>${c ? c.games : 0}</td><td>${c ? quote + '%' : '–'}</td><td>${c ? '#' + c.place : '–'}</td></tr>`; }).join('')}
    </table>
    <div class="hint">EP gibt es pro Spiel für Teilnahme, Platzierung und genaue Ansagen, Erfolge geben je 50 EP. Punkte gibt es nur gegen andere Spieler nach Platzierung – alle Ligen und Grenzen stehen im Menü „Rangliste & Liga“ im Reiter „Liga-Stufen“.</div>
    ${tot.games ? '' : '<div class="hint">Noch keine gewerteten Spiele. Gewinne ein Spiel, dann füllt sich deine Statistik!</div>'}`;
  const leagueBtn = $('#profile-leagues');
  if (leagueBtn) leagueBtn.onclick = () => rankingMenu('leagues');
}
function profileEditMenu(isNew) {
  clearInterval(pollTimer); pollTimer = null;
  app.className = 'home'; document.body.className = 'menu-bg';
  applyReduceMotion();
  const draft = { ...getProfile() };
  app.innerHTML = `
    ${bannerHtml(true)}
    <div class="panel menu-panel">
      <h2 class="menu-heading">👤 ${isNew ? 'Profil anlegen' : 'Profil bearbeiten'}</h2>
      ${isNew ? '<div class="hint">Leg dir ein Profil an: Name wählen, Avatar aussuchen oder Selfie machen – fertig.</div>' : ''}
      <div class="profile-head" id="profile-head"></div>
      <label>Dein Name</label>
      <input id="prof-name" value="${esc(draft.name)}" placeholder="Dein Name" maxlength="20">
      <label>Avatar</label>
      <div class="profile-selfie-row">
        <button type="button" class="btn secondary" id="prof-selfie">📸 Selfie machen</button>
        <button type="button" class="btn secondary" id="prof-gallery">🖼️ Bild wählen</button>
        <input type="file" id="prof-file" accept="image/*" class="hidden">
      </div>
      <div class="hint" id="prof-selfie-hint">${draft.avatarImg ? 'Selfie-Avatar aktiv. Kartenmotiv antippen, um zu wechseln.' : 'Oder ein Kartenmotiv als Avatar wählen:'}</div>
      <div class="avatar-grid">${AVATARS.map(([id,label])=>`
        <button type="button" class="avatar-btn" data-avatar="${id}" title="${esc(label)}" aria-label="Avatar ${esc(label)}">${avatarHtml(id, draft.color)}</button>`).join('')}
      </div>
      <label>Titel (besondere Titel durch Erfolge freischalten)</label>
      <select id="prof-title">${PROFILE_TITLES.map(t=>`<option ${t===draft.title?'selected':''}>${t}</option>`).join('')}</select>
      <div class="hint" id="prof-title-hint">Freigeschaltete Titel erscheinen hier zur Auswahl, gesperrte mit Bedingung.</div>
      <label>Kartenrücken (durch Erfolge freischalten)</label>
      <div class="cardback-grid" id="cardback-grid"></div>
      <label>Farbe</label>
      <div class="color-row">${PROFILE_COLORS.map(c=>`
        <button type="button" class="color-btn" data-color="${c}" style="background:${c}" aria-label="Farbe ${c}"></button>`).join('')}
      </div>
      <div class="err" id="prof-err"></div>
      <button class="btn primary" id="prof-save">💾 Profil speichern</button>
      <button class="btn secondary" id="prof-cancel">${isNew ? '← Zurück zum Hauptmenü' : 'Abbrechen'}</button>
    </div>`;
  let unlockedBacks = ['standard', draft.cardBack];
  const renderBacks = () => {
    const grid = $('#cardback-grid'); if (!grid) return;
    grid.innerHTML = CARD_BACKS.map(([id,label,img])=>{
      const locked = !unlockedBacks.includes(id);
      return `<button type="button" class="cardback-btn ${draft.cardBack===id?'sel':''}" data-cardback="${id}" ${locked?'disabled':''} title="${esc(label)}${locked?' (gesperrt)':''}">
        <img src="${img}" alt=""><span>${locked?'🔒 ':''}${esc(label)}</span></button>`; }).join('');
    grid.querySelectorAll('[data-cardback]').forEach(b=>b.onclick=()=>{ draft.cardBack=b.dataset.cardback; renderBacks(); });
  };
  renderBacks();
  api('/api/achievements?profileId='+encodeURIComponent(draft.id)).then(d=>{
    unlockedBacks = d.unlockedCardBacks || unlockedBacks; renderBacks();
    const sel = $('#prof-title'); if (!sel) return;
    const titles = d.titles || [];
    sel.innerHTML = PROFILE_TITLES.map(t=>`<option ${t===draft.title?'selected':''}>${t}</option>`).join('')
      + titles.map(x=>`<option value="${esc(x.title)}" ${x.title===draft.title?'selected':''} ${x.unlocked?'':'disabled'}>${x.unlocked?'✨':'🔒'} ${esc(x.title)}${x.unlocked?'':' – '+esc(x.desc)}</option>`).join('');
    const hint = $('#prof-title-hint');
    if (hint) hint.textContent = titles.filter(x=>x.unlocked).length + ' von ' + titles.length + ' besonderen Titeln freigeschaltet.';
  }).catch(()=>{});
  const refresh = () => {
    $('#profile-head').innerHTML = `${avatarHtml(draft.avatar, draft.color, 'big', draft.avatarImg)}
      <div><div class="profile-name">${esc(displayName(draft))}</div>
      <div class="profile-title">${draft.level ? 'Level ' + draft.level : ''}</div></div>`;
    document.querySelectorAll('[data-avatar]').forEach(x =>
      x.classList.toggle('sel', !draft.avatarImg && x.dataset.avatar === draft.avatar));
    document.querySelectorAll('[data-color]').forEach(x =>
      x.classList.toggle('sel', x.dataset.color === draft.color));
    document.querySelectorAll('.avatar-btn .avatar').forEach(img => img.style.borderColor = draft.color);
  };
  refresh();
  $('#prof-name').oninput = e => { draft.name = e.target.value.trim(); refresh(); };
  document.querySelectorAll('[data-avatar]').forEach(b => b.onclick = () => {
    draft.avatar = b.dataset.avatar; draft.avatarImg = '';
    $('#prof-selfie-hint').textContent = 'Kartenmotiv als Avatar gewählt.';
    refresh();
  });
  $('#prof-title').onchange = e => { draft.title = e.target.value; refresh(); };
  document.querySelectorAll('[data-color]').forEach(b => b.onclick = () => { draft.color = b.dataset.color; refresh(); });
  $('#prof-selfie').onclick = () => openSelfieCamera(img => {
    draft.avatarImg = img;
    $('#prof-selfie-hint').textContent = '✓ Selfie-Avatar übernommen – automatisch im Shadowtrick-Look.';
    refresh();
  });
  $('#prof-gallery').onclick = () => { const i = $('#prof-file'); i.value = ''; i.click(); };
  $('#prof-file').onchange = async e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      draft.avatarImg = await imageFileToAvatar(f);
      $('#prof-selfie-hint').textContent = '✓ Bild als Avatar übernommen – Original, ohne Filter.';
      $('#prof-err').textContent = '';
      refresh();
    } catch { $('#prof-err').textContent = 'Bild konnte nicht gelesen werden. Versuch ein anderes Bild oder ein Selfie.'; }
  };
  $('#prof-save').onclick = () => {
    if (!draft.name) { $('#prof-err').textContent = 'Bitte einen Namen eingeben.'; $('#prof-name').focus(); return; }
    saveProfile(draft);
    if (isNew) reportFunnel('profile-created', 'profile-created'); // Statistik-Trichter: neues Profil
    profileMenu();
  };
  $('#prof-cancel').onclick = () => isNew ? mainMenu() : profileMenu();
  enterScreen('profile');
}
// Selfie: Frontkamera, Foto aufnehmen, quadratisch zuschneiden, klein speichern.
let selfieStream = null;
function stopSelfieCamera() {
  if (selfieStream) { selfieStream.getTracks().forEach(t => t.stop()); selfieStream = null; }
}
// Automatischer SHADOWTRICK-Filter NUR für Selfies: dunkler, mehr Kontrast,
// warm-golden, fester düsterer Hintergrund, Gesicht per weicher
// Ellipsen-Maske freigestellt. Hochgeladene Bilder laufen NICHT hier durch,
// sie werden per cropUploadToAvatar() im Original übernommen.
let avatarBgPromise = null;
function loadAvatarBg() {
  if (!avatarBgPromise) avatarBgPromise = new Promise(res => {
    const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null);
    i.src = '/avatar-bg-feuerberge.webp';
  });
  return avatarBgPromise;
}
async function cropToAvatar(source, w, h) {
  const size = Math.min(w, h), c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const x = c.getContext('2d');
  // Fester düsterer Hintergrund: dunkle Feuerberge.
  x.fillStyle = '#0a0806'; x.fillRect(0, 0, 256, 256);
  const bg = await loadAvatarBg();
  if (bg) {
    x.save(); x.filter = 'brightness(0.92) saturate(1.05) contrast(1.08)';
    const bs = Math.min(bg.naturalWidth, bg.naturalHeight);
    x.drawImage(bg, (bg.naturalWidth - bs) / 2, (bg.naturalHeight - bs) / 2, bs, bs, 0, 0, 256, 256);
    x.restore();
  }
  // Foto gefiltert auf eigene Ebene, Ränder weich in den Hintergrund auslaufen.
  const p = document.createElement('canvas'); p.width = 256; p.height = 256;
  const px = p.getContext('2d');
  px.filter = 'brightness(0.92) contrast(1.22) saturate(0.78) sepia(0.28)';
  px.drawImage(source, (w - size) / 2, (h - size) / 2, size, size, 0, 0, 256, 256);
  px.filter = 'none';
  // Hintergrund stärker entfernen: Pixel, die der Eckfarbe ähneln
  // (Wand/Himmel hinter der Person), werden transparent; das
  // Gesicht in der Mitte bleibt geschützt.
  try {
    const id = px.getImageData(0, 0, 256, 256), dt = id.data;
    const corner = [0, 0, 0]; let cn = 0;
    for (const [cx, cy] of [[4,4],[251,4],[4,60],[251,60]]) {
      const i = (cy * 256 + cx) * 4;
      corner[0] += dt[i]; corner[1] += dt[i+1]; corner[2] += dt[i+2]; cn++;
    }
    corner[0] /= cn; corner[1] /= cn; corner[2] /= cn;
    for (let y = 0; y < 256; y++) for (let xx = 0; xx < 256; xx++) {
      const i = (y * 256 + xx) * 4;
      const dx = (xx - 128) / 92, dy = (y - 116) / 112;
      const r = Math.sqrt(dx * dx + dy * dy);
      if (r < 0.62) continue; // Gesichtszentrum nie anfassen
      const dist = Math.sqrt((dt[i]-corner[0])**2 + (dt[i+1]-corner[1])**2 + (dt[i+2]-corner[2])**2);
      const key = Math.max(0, Math.min(1, (dist - 30) / 60));
      const edge = Math.max(0, Math.min(1, (1.08 - r) / 0.34));
      dt[i+3] = Math.round(dt[i+3] * Math.min(key, edge));
    }
    px.putImageData(id, 0, 0);
  } catch { /* Ellipsen-Maske unten bleibt als Fallback */ }
  // Weiche, engere Ellipsen-Maske ums Gesicht.
  px.globalCompositeOperation = 'destination-in';
  const mask = px.createRadialGradient(128, 116, 34, 128, 122, 126);
  mask.addColorStop(0, 'rgba(0,0,0,1)');
  mask.addColorStop(0.62, 'rgba(0,0,0,1)');
  mask.addColorStop(1, 'rgba(0,0,0,0)');
  px.fillStyle = mask;
  px.save(); px.translate(128, 122); px.scale(0.8, 1.02); px.translate(-128, -122);
  px.fillRect(-40, -40, 336, 336); px.restore();
  x.drawImage(p, 0, 0);
  // Vignette + goldener Ring.
  const vig = x.createRadialGradient(128, 128, 90, 128, 128, 182);
  vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,0.55)');
  x.fillStyle = vig; x.fillRect(0, 0, 256, 256);
  x.strokeStyle = 'rgba(201,162,75,0.95)'; x.lineWidth = 7;
  x.beginPath(); x.arc(128, 128, 123, 0, Math.PI * 2); x.stroke();
  x.strokeStyle = 'rgba(80,60,25,0.9)'; x.lineWidth = 2;
  x.beginPath(); x.arc(128, 128, 117, 0, Math.PI * 2); x.stroke();
  let q = 0.82, url = c.toDataURL('image/jpeg', q);
  while (url.length > 80000 && q > 0.3) { q -= 0.15; url = c.toDataURL('image/jpeg', q); }
  return url;
}
// Hochgeladenes Bild („Bild wählen“): Original übernehmen – KEIN Filter,
// KEIN Hintergrund ersetzen/entfernen. Nur quadratisch zuschneiden und
// auf 256x256 bringen; rund angezeigt wird es per CSS wie jeder Avatar.
function cropUploadToAvatar(source, w, h) {
  const size = Math.min(w, h), c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const x = c.getContext('2d');
  x.drawImage(source, (w - size) / 2, (h - size) / 2, size, size, 0, 0, 256, 256);
  let q = 0.82, url = c.toDataURL('image/jpeg', q);
  while (url.length > 80000 && q > 0.3) { q -= 0.15; url = c.toDataURL('image/jpeg', q); }
  return url;
}
async function imageFileToAvatar(file) {
  try {
    const bmp = await createImageBitmap(file);
    return cropUploadToAvatar(bmp, bmp.width, bmp.height);
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => {
        const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url;
      });
      return cropUploadToAvatar(img, img.naturalWidth, img.naturalHeight);
    } finally { URL.revokeObjectURL(url); }
  }
}
function openNativeAppSettings() {
  try {
    if (window.ShadowtrickNative && window.ShadowtrickNative.openAppSettings) {
      window.ShadowtrickNative.openAppSettings(); return true;
    }
  } catch { /* Browser kann Systemeinstellungen nicht öffnen */ }
  return false;
}
async function openSelfieCamera(onDone) {
  modal(`<h3>📸 Selfie für deinen Avatar</h3>
    <p>Gesicht in den Kreis halten und auslösen.</p>
    <div class="qr-box selfie-box"><video id="selfie-video" playsinline muted></video>
    <div class="selfie-frame"></div></div>
    <div class="hint" id="selfie-status">Kamera wird gestartet …</div>
    <button class="btn primary" id="selfie-shot" disabled>📸 Foto aufnehmen</button>
    <button class="btn secondary hidden" id="selfie-retry">🔄 Nochmal versuchen</button>
    <button class="btn secondary hidden" id="selfie-settings">⚙️ Einstellungen öffnen</button>
    <button class="btn secondary" id="selfie-close">Abbrechen</button>`, 'qr-modal');
  const status = msg => { const el = $('#selfie-status'); if (el) el.textContent = msg; };
  $('#selfie-close').onclick = () => closeModal();
  $('#selfie-retry').onclick = () => openSelfieCamera(onDone);
  $('#selfie-settings').onclick = () => {
    if (!openNativeAppSettings())
      status('Im Browser geht das nicht direkt: Tippe auf das Schloss-Symbol in der Adresszeile → Berechtigungen → Kamera → Zulassen. In der App: Einstellungen → Apps → Shadowtrick → Berechtigungen → Kamera → Zulassen. Danach hier „Nochmal versuchen“ tippen.');
  };
  const showRetry = () => {
    const r = $('#selfie-retry'), st = $('#selfie-settings');
    if (r) r.classList.remove('hidden');
    if (st) st.classList.remove('hidden');
  };
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    status('Keine Kamera verfügbar oder Seite nicht sicher (HTTPS nötig). Wähle stattdessen ein Bild aus der Galerie.');
    showRetry();
    return;
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'user' } }, audio: false });
  } catch (e) {
    status(e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')
      ? 'Kamera-Berechtigung abgelehnt. Tippe auf „Einstellungen öffnen“, erlaube dort die Kamera (Berechtigungen → Kamera → Zulassen), komm zurück und tippe „Nochmal versuchen“. Oder wähle ein Bild aus der Galerie.'
      : e && e.name === 'NotFoundError'
        ? 'Keine Kamera gefunden. Wähle ein Bild aus der Galerie.'
        : 'Kamera konnte nicht gestartet werden. Tippe „Nochmal versuchen“ oder wähle ein Bild aus der Galerie.');
    showRetry();
    return;
  }
  if (!modalOpen || !$('#selfie-video')) { stream.getTracks().forEach(t => t.stop()); return; }
  selfieStream = stream;
  const video = $('#selfie-video');
  video.srcObject = stream;
  try { await video.play(); } catch { /* playsinline gesetzt */ }
  status('Bereit – lächeln!');
  const shot = $('#selfie-shot');
  shot.disabled = false;
  shot.onclick = async () => {
    if (!video.videoWidth) return;
    const img = await cropToAvatar(video, video.videoWidth, video.videoHeight);
    stopSelfieCamera(); closeModal();
    onDone(img);
  };
}
// Gemeinsames Menü „Rangliste & Liga“: oben der eigene Liga-Stand
// (Logo, Stufe, Punkte, Fortschritt, Aufstiegs-Abstand, Abstiegs-Puffer),
// darunter Reiter für Ladder, Bot-Listen, Tages-Rangliste und die
// Liga-Stufenübersicht – wie in großen Spielen alles an einem Ort.
// Kompakter eigener Liga-Stand (großes Logo, Stufe, Punkte, Balken).
function leagueStatusHtml(points) {
  const stages = leagueStages();
  const mine = Number.isFinite(points) ? leagueForPoints(points) : null;
  let status;
  if (mine) {
    const buffer = points - mine.minPoints;
    const nextStage = mine.nextAt !== null ? leagueForPoints(mine.nextAt) : null;
    const prevStage = mine.index > 0 ? stages[mine.index - 1] : null;
    status = `<div class="level-box league-box league-status">
      <div class="league-status-head">${leagueLogo(mine.id, 'big')}<div class="league-status-text">
        <div class="level-head"><b>${esc(mine.label)}</b><span>${points} Punkte</span></div>
        <div class="level-sub">Das ist deine aktuelle Liga-Stufe.</div></div></div>
      <div class="level-bar"><span style="width:${Math.min(100, Math.round(100 * buffer / 25))}%"></span></div>
      <div class="level-sub">${nextStage
        ? `⬆️ Noch <b>${mine.pointsToNext} Punkte</b> bis zum Aufstieg auf <b>${esc(nextStage.label)}</b> (ab ${mine.nextAt} Punkten).`
        : '⬆️ Oberste Stufe erreicht – Obsidian 3, stärker geht nicht!'}
      <br>${prevStage
        ? `⬇️ Puffer: <b>${buffer} Punkte</b> über der Grenze. Fällst du unter <b>${mine.minPoints} Punkte</b>, rutschst du auf <b>${esc(prevStage.label)}</b> ab.`
        : '⬇️ Tiefer geht es nicht: Bronze 1 ist die unterste Stufe, Punkte fallen nie unter 0.'}</div>
    </div>`;
  } else {
    status = '<div class="hint">Als Gast sammelst du keine Punkte. Leg dir ein Profil an, dann startest du mit <b>20 Punkten</b> in <b>Bronze 3</b> und steigst von dort auf.</div>';
  }
  return status;
}
// Alle 15 Liga-Stufen mit eigenen Logos und Punkte-Grenzen,
// eigene Stufe markiert – Reiter im gemeinsamen Menü.
function leagueStagesHtml(points) {
  const stages = leagueStages();
  const mine = Number.isFinite(points) ? leagueForPoints(points) : null;
  const groups = [...LEAGUE_DEFS].reverse().map(def => {
    const rows = [3, 2, 1].map(d => {
      const st = stages.find(x => x.id === def.id && x.division === d);
      const isMine = !!mine && st.index === mine.index;
      const done = !!mine && st.index < mine.index;
      return `<div class="league-row ${isMine ? 'current' : ''} ${done ? 'done' : ''}"${isMine ? ` style="--league-color:${def.color}"` : ''}>
        <span class="league-row-name"><b>${esc(st.label)}</b>${done ? ' <span class="league-done">✓ geschafft</span>' : ''}</span>
        <span class="league-row-points">ab ${st.from} Punkten</span>
        ${isMine ? '<span class="chip league-here">DU BIST HIER</span>' : ''}</div>`;
    }).join('');
    return `<div class="league-group"><div class="league-group-head">${leagueLogo(def.id)}<b style="color:${def.color}">${esc(def.name)}</b></div>${rows}</div>`;
  }).join('');
  return groups
    + '<div class="hint">Punkte gibt es nur in Spielen gegen andere Spieler: Sieg +6 bis +10, 2. Platz 0 bis +4, Vorletzter 0 bis −4, Letzter −6 bis −10 (je nach Spielerzahl, bei Gleichstand gemittelt). Die Stufen sind unten schmal und werden nach oben breiter (Bronze 10, Silber 15, Gold 20, Diamant 30, Obsidian 40 Punkte je Staffel): Staffel 1 ist die unterste, Staffel 3 die oberste einer Liga.</div>';
}
function leagueMenuHtml(points) {
  return leagueStatusHtml(points) + leagueStagesHtml(points);
}
// Reiter des gemeinsamen Menüs „Rangliste & Liga“: Ladder online,
// Bot-Listen je Schwierigkeit, Tages-Rangliste und Liga-Stufen.
// Ranglisten-Menü (v129, Dennis): nur noch die Gesamt-Rangliste
// aller Spieler, die Tages-Rangliste und die Liga-Stufen. Die
// Bot-Kategorien sind Einzelspieler-Statistik und stehen im Profil
// (PROFILE_CAT_TABS) – nichts geht verloren.
const RANKING_TABS = [
  ['ladder','⚔️ Alle Spieler'],
  ['daily','📅 Tages-Rangliste'],
  ['leagues','💎 Liga-Stufen'],
];
// Kategorie-Reiter für die Statistik im Profil: Online-Wertung plus
// die vier Bot-Stufen (früher Reiter im Ranglisten-Menü).
const PROFILE_CAT_TABS = [
  ['ladder','⚔️ Online gegen Spieler'],
  ['bots-lehrling','🤖 Bots · Lehrling'],
  ['bots-schatten','🤖 Bots · Aufsteiger'],
  ['bots-bannkreis','🤖 Bots · Bannkreis-Meister'],
  ['bots-erzmagier','🤖 Bots · Erzmagier'],
];
function rankingHint(tab) {
  if (tab === 'ladder') return 'Alle Spieler in einer Liste, sortiert nach Liga-Punkten – das kleine Symbol zeigt die Liga-Stufe. Die Punktewertung startet bei 20 Punkten in Bronze 3 und zählt nur gegen andere Spieler: Sieg +6 bis +10, 2. Platz 0 bis +4, Vorletzter 0 bis −4, Letzter −6 bis −10 (je nach Spielerzahl, Gleichstand gemittelt). Ligen aufsteigend: 🥉 Bronze, 🥈 Silber, 🥇 Gold, 💎 Diamant, 🌑 Obsidian – je Liga Staffel 1 (unterste) bis 3 (oberste). Die Stufen sind entzerrt: unten kleine Abstände, nach oben größer (Bronze 10, Silber 15, Gold 20, Diamant 30, Obsidian 40 Punkte je Staffel), unten geht ein Aufstieg also schnell, oben wird es anspruchsvoll. Obsidian 3 gibt es ab 305 Punkten. Alle Stufen und Grenzen stehen im Reiter „💎 Liga-Stufen“. EP und Level stehen hinter dem Namen. Das Tutorial zählt nicht. Deine Bot-Statistiken stehen in deinem Profil.';
  if (tab === 'daily') return 'Jeden Tag gibt es genau eine neue Herausforderung, dasselbe Spiel für alle – dein bestes Ergebnis des Tages zählt. Die Challenge vom Vortag verfällt, Nachholen geht nicht. Als Gast spielst du ohne Wertung. Bots und Gäste stehen nicht in der Liste.';
  if (tab === 'leagues') return 'Deine aktuelle Stufe ist oben an deinem Stand und in der Liste markiert. Aufstieg und Abstieg werden am Spielende in der Punkte-Tabelle angezeigt.';
  return 'Bot-Punkte gibt es für gewonnene Spiele (Platz 1): 100 Basis + 20 je Spieler über 3 + 5 je Runde + Bonus (Lehrling 0, Aufsteiger 50, Bannkreis-Meister 100, Erzmagier 150) + Vorsprung-Bonus bis 50. Bots und Gäste stehen nicht in der Liste, das Tutorial zählt nicht.';
}
// Gemeinsames Menü „Rangliste & Liga“ (früher zwei getrennte Menüs):
// oben der eigene Liga-Stand, darunter die Reiter mit allen Listen
// und der Liga-Stufenübersicht.
async function rankingMenu(tab) {
  reportFunnelSoft('ranking-viewed'); // Statistik-Trichter: Rangliste angesehen
  clearInterval(pollTimer); pollTimer = null;
  app.className = 'home'; document.body.className = 'menu-bg';
  applyReduceMotion();
  const me = getProfile();
  if (!RANKING_TABS.some(([k]) => k === tab)) tab = 'ladder';
  app.innerHTML = `
    ${bannerHtml(true)}
    <div class="panel menu-panel">
      <h2 class="menu-heading">🏆 Rangliste & Liga</h2>
      <div id="league-status"><div class="hint">Lade deinen Liga-Stand …</div></div>
      <div class="ranking-tabs">${RANKING_TABS.map(([k,label])=>`
        <button type="button" class="ranking-tab ${k===tab?'sel':''}" data-ranking-tab="${k}">${label}</button>`).join('')}
      </div>
      <div id="ranking-list" class="ranking-scroll"><div class="hint">Lade …</div></div>
      <div class="hint">${rankingHint(tab)}</div>
    </div>
    <button class="btn secondary menu-back" id="back-main">← Zurück zum Hauptmenü</button>`;
  document.querySelectorAll('[data-ranking-tab]').forEach(b => b.onclick = () => rankingMenu(b.dataset.rankingTab));
  $('#back-main').onclick = mainMenu;
  enterScreen('ranking');
  // Eigener Liga-Stand + Ranglisten in einem Rutsch laden.
  let data = null, myPoints = null;
  try {
    data = await api('/api/ranking?profileId=' + encodeURIComponent(me.id));
    if (data.profile) {
      cacheOwnProgress(data.profile.progress);
      if (data.profile.snapshot) saveProgressBackup(data.profile.snapshot);
      if (data.profile.ladder) myPoints = data.profile.ladder.points;
    }
  } catch { /* offline: Status mit Startwert schätzen, Liste meldet Fehler */ }
  if (hasProfile() && !Number.isFinite(myPoints)) myPoints = 50;
  const statusEl = $('#league-status');
  if (statusEl) statusEl.innerHTML = leagueStatusHtml(myPoints);
  const el = $('#ranking-list');
  if (!el) return;
  if (tab === 'leagues') {
    el.innerHTML = leagueStagesHtml(myPoints);
    return;
  }
  if (tab === 'daily') {
    try {
      const daily = await api('/api/daily' + (me.id ? '?profileId=' + encodeURIComponent(me.id) : ''));
      if (!document.body.contains(el)) return;
      if (daily.doneToday) markDailyDone(berlinToday().key);
      el.innerHTML = daily.list.length ? `<table class="scores ranking-table"><tr><th>#</th><th>Spieler</th><th>Punkte</th><th>Versuche</th></tr>
        ${daily.list.map((r,i)=>`<tr class="${r.id===me.id?'own-row':''}"><td>${i+1}</td>
        <td class="ranking-player">${avatarHtml(r.avatar, r.color, 'small', r.avatarImg)}<span>${esc(displayName(r, { own:r.id===me.id }))}${leagueBadge(r)}</span></td>
        <td><b>${r.score}</b></td><td>${r.games}</td></tr>`).join('')}</table>`
        : '<div class="hint">Heute noch kein Ergebnis in der Tages-Rangliste. Sei der Erste!</div>';
    } catch {
      if (document.body.contains(el)) el.innerHTML = '<div class="err">Tages-Rangliste gerade nicht erreichbar. Später nochmal versuchen.</div>';
    }
    return;
  }
  if (!data) {
    el.innerHTML = '<div class="err">Rangliste gerade nicht erreichbar. Später nochmal versuchen.</div>';
    return;
  }
  // Gesamt-Rangliste (v129): ALLE Spieler in einer Liste, sortiert
  // nach Liga-Punkten, Punkte am rechten Zeilenende, dazu ein
  // kleines Liga-Symbol in der Liga-Farbe des Spielers.
  const list = (data.lists && data.lists.allPlayers) || [];
  if (!list.length) {
    el.innerHTML = `<div class="hint">Noch keine Spieler in der Rangliste${me.name ? ', ' + esc(displayName(me)) : ''} – erstelle ein Profil, dann stehst du hier!</div>`;
    return;
  }
  el.innerHTML = `<table class="scores ranking-table"><tr><th>#</th><th>Spieler</th><th style="text-align:right">Punkte</th></tr>
    ${list.map((r,i)=>`<tr class="${r.id===me.id?'own-row':''}">
      <td>${i+1}</td>
      <td class="ranking-player">${avatarHtml(r.avatar, r.color, 'small', r.avatarImg)}<span>${leagueLogo(r.league ? r.league.id : 'bronze', 'small')} ${esc(displayName(r, { own:r.id===me.id }))}${leagueBadge(r)}<br><small>Lv. ${r.level || 1} · ${r.xp || 0} EP</small></span></td>
      <td style="text-align:right"><b>${r.points}</b></td></tr>`).join('')}
    </table>`;
}
function optionsMenu() {
  clearInterval(pollTimer); pollTimer = null;
  app.className = 'home'; document.body.className = 'menu-bg';
  applyReduceMotion();
  const o = getOptions();
  app.innerHTML = `
    ${bannerHtml(true)}
    <div class="panel menu-panel">
      <h2 class="menu-heading">⚙ Optionen</h2>
      <button class="btn" id="opt-rules">${ICONS.book} Regeln & Anleitung</button>
      <label>Standard-Schwierigkeit der Bots</label>
      <select id="opt-difficulty">
        <option value="lehrling" ${o.difficulty==='lehrling'?'selected':''}>Lehrling</option>
        <option value="schatten" ${o.difficulty==='schatten'?'selected':''}>Aufsteiger</option>
        <option value="bannkreis" ${o.difficulty==='bannkreis'?'selected':''}>Bannkreis-Meister</option>
        <option value="erzmagier" ${o.difficulty==='erzmagier'?'selected':''}>Erzmagier</option>
      </select>
      <label>Tempo (Pausen zwischen den Karten)</label>
      <select id="opt-tempo">
        <option value="gemuetlich" ${o.tempo==='gemuetlich'?'selected':''}>Gemütlich – viel Zeit zum Gucken</option>
        <option value="normal" ${o.tempo==='normal'?'selected':''}>Normal</option>
        <option value="flott" ${o.tempo==='flott'?'selected':''}>Flott – kürzere Pausen</option>
      </select>
      <label>Ansagen-Dauer (wie lange Hinweise stehen bleiben)</label>
      <select id="opt-announce">
        <option value="kurz" ${o.announce==='kurz'?'selected':''}>Kurz</option>
        <option value="normal" ${o.announce==='normal'?'selected':''}>Normal</option>
        <option value="lang" ${o.announce==='lang'?'selected':''}>Lang – in Ruhe lesen</option>
      </select>
      <label class="chk plusminus-row music-option ${o.music?'':'music-off'}"><input type="checkbox" id="opt-music" ${o.music?'checked':''}>
        <span id="opt-music-state">${o.music ? '🔊 Musik: An' : '🔇 Musik: Aus'}</span></label>
      <label>Musik-Lautstärke <span id="opt-music-vol-label">${o.musicVolume}%</span></label>
      <input type="range" id="opt-music-volume" min="0" max="100" step="5" value="${o.musicVolume}">
      <label class="chk plusminus-row"><input type="checkbox" id="opt-sfx" ${o.sfx?'checked':''}>
        🃏 Karten- und Effekt-Geräusche</label>
      <label>Karten-Effekte-Lautstärke <span id="opt-fx-vol-label">${o.fxVolume}%</span></label>
      <input type="range" id="opt-fx-volume" min="0" max="100" step="5" value="${o.fxVolume}">
      <label>Tasten-Töne-Lautstärke <span id="opt-click-vol-label">${o.clickVolume}%</span></label>
      <input type="range" id="opt-click-volume" min="0" max="100" step="5" value="${o.clickVolume}">
      <label class="chk plusminus-row"><input type="checkbox" id="opt-motion" ${o.reduceMotion?'checked':''}>
        Animationen reduzieren (ruhiger Hintergrund, keine Funken)</label>
      <div class="hint" id="opt-saved">Wird automatisch gespeichert und im Spiel-Setup als Standard übernommen.</div>
    </div>
    <button class="btn secondary menu-back" id="back-main">← Zurück zum Hauptmenü</button>`;
  const saved = () => { const el = $('#opt-saved'); if (el) el.textContent = '✓ Gespeichert.'; };
  // Keine eigene Spielernamen-Zeile mehr in den Optionen (Dennis,
  // v130): Name/Level stehen im Profil – hier kein identityFieldHtml.
  $('#opt-rules').onclick = showRules; // Regeln wohnen jetzt in den Optionen (Dennis)
  $('#opt-difficulty').onchange = e => { localStorage.setItem('wiz-difficulty', e.target.value); saved(); };
  $('#opt-tempo').onchange = e => { localStorage.setItem('wiz-tempo', e.target.value); saved(); };
  $('#opt-announce').onchange = e => { localStorage.setItem('wiz-announce', e.target.value); saved(); };
  $('#opt-music').onchange = e => {
    setMusic(e.target.checked);
    const st = $('#opt-music-state');
    if (st) st.textContent = e.target.checked ? '🔊 Musik: An' : '🔇 Musik: Aus';
    const row = e.target.closest('.music-option');
    if (row) row.classList.toggle('music-off', !e.target.checked);
    saved();
  };
  $('#opt-music-volume').oninput = e => {
    localStorage.setItem('wiz-music-volume', e.target.value);
    $('#opt-music-vol-label').textContent = e.target.value + '%';
    unlockAudio(); saved();
  };
  $('#opt-sfx').onchange = e => {
    localStorage.setItem('wiz-sfx', e.target.checked ? '1' : '0');
    unlockAudio(); if (e.target.checked) sfxCard(); saved();
  };
  $('#opt-fx-volume').oninput = e => {
    localStorage.setItem('wiz-fx-volume', e.target.value);
    $('#opt-fx-vol-label').textContent = e.target.value + '%';
    unlockAudio(); saved();
  };
  $('#opt-fx-volume').onchange = () => { // Probehören: Irrlicht-Schimmer
    if (getOptions().sfx && !motionReduced()) withSfxBus('fx', () => SPECIAL_SFX.fee());
  };
  $('#opt-click-volume').oninput = e => {
    localStorage.setItem('wiz-click-volume', e.target.value);
    $('#opt-click-vol-label').textContent = e.target.value + '%';
    unlockAudio(); saved();
  };
  $('#opt-click-volume').onchange = () => sfxClick('normal'); // Probehören beim Loslassen
  $('#opt-motion').onchange = e => {
    localStorage.setItem('wiz-reduce-motion', e.target.checked ? '1' : '0');
    applyReduceMotion(); saved();
  };
  $('#back-main').onclick = mainMenu;
  enterScreen('options');
}
// home() bleibt als Alias: alle Rückwege landen im Hauptmenü.
function home() { mainMenu(); }

function setupMenu() {
  clearInterval(pollTimer); pollTimer = null;
  setConnLost(false); // im Menü keine Verbindungs-Leiste zurücklassen
  app.className = 'home'; document.body.className = 'menu-bg';
  applyReduceMotion();
  let mode = localStorage.getItem('wiz-mode') || 'dennis';
  if (!MODES[mode]) mode = 'dennis';
  let custom = [];
  try { custom = JSON.parse(localStorage.getItem('wiz-custom') || 'null') || [...SPECIALS]; } catch { custom = [...SPECIALS]; }
  let bidMode = localStorage.getItem('wiz-bidmode') || 'offen';
  if (!['offen','verdeckt','geheim'].includes(bidMode)) bidMode = 'offen';
  let plusMinus = localStorage.getItem('wiz-plusminus') !== '0';
  let difficulty = localStorage.getItem('wiz-difficulty') || 'schatten';
  if (!['lehrling','schatten','bannkreis','erzmagier'].includes(difficulty)) difficulty = 'schatten';
  app.innerHTML = `
    ${bannerHtml(true)}
    <div class="panel menu-panel">
      <h2 class="menu-heading">Spiel einrichten</h2>
      <button class="btn secondary" id="setup-tutorial">🎓 Tutorial spielen</button>
      <div class="hint">Neu hier? Das Tutorial erklärt das Spiel in 3 kurzen Runden mit Einblendungen.</div>
      <button class="btn secondary" id="setup-tutorial-special">✨ Sonderkarten-Tutorial</button>
      <div class="hint">Alle 12 Sonderkarten in 3 Runden kennenlernen – es geht mit 5 Karten los, und bei jeder Sonderkarte erklärt eine Einblendung, was sie tut.</div>
      ${identityFieldHtml()}
      <div class="row2">
        <div><label>Spielerzahl</label>
          <select id="pcount">${[3,4,5,6].map(n=>`<option ${n===4?'selected':''}>${n}</option>`).join('')}</select></div>
        <div><label>Runden</label><select id="rounds"></select></div>
      </div>
      <label>Schwierigkeit der Bots</label>
      <select id="difficulty">
        <option value="lehrling" ${difficulty==='lehrling'?'selected':''}>Lehrling</option>
        <option value="schatten" ${difficulty==='schatten'?'selected':''}>Aufsteiger</option>
        <option value="bannkreis" ${difficulty==='bannkreis'?'selected':''}>Bannkreis-Meister</option>
        <option value="erzmagier" ${difficulty==='erzmagier'?'selected':''}>Erzmagier</option>
      </select>
      <label>Ansage-Modus</label>
      <select id="bidmode">
        <option value="offen" ${bidMode==='offen'?'selected':''}>Standard – Ansagen nacheinander</option>
        <option value="verdeckt" ${bidMode==='verdeckt'?'selected':''}>Nebel-Ansage – gleichzeitig verdeckt, dann aufdecken</option>
        <option value="geheim" ${bidMode==='geheim'?'selected':''}>Schweigegelübde – Ansagen erst am Rundenende</option>
      </select>
      <label class="chk plusminus-row"><input type="checkbox" id="plusminus" ${plusMinus?'checked':''}>
        Kein Gleichstand (Ansagen dürfen nicht genau aufgehen)</label>
      <div class="hint" id="bidmode-hint"></div>
      <label class="chk plusminus-row"><input type="checkbox" id="einfarbig" ${localStorage.getItem('wiz-einfarbig')==='1'?'checked':''}>
        Einfarben-Fluch (nur der Zahlenwert einer Karte zählt)</label>
      <label class="chk plusminus-row"><input type="checkbox" id="grossmagier" ${localStorage.getItem('wiz-grossmagier')==='1'?'checked':''}>
        Großmagier-Modus (Magier schlägt sogar den Weltenfresser)</label>
      <label class="chk plusminus-row"><input type="checkbox" id="trump-r1" ${localStorage.getItem('wiz-trump-r1')==='1'?'checked':''}>
        Runde 1 mit Trumpf (Trumpfkarte wird aufgedeckt, eigene Karte sichtbar)</label>
      <label>Kartenset / Spielmodus</label>
      <div class="mode-grid">${Object.entries(MODES).map(([k,m])=>`
        <button type="button" class="mode-btn ${k===mode?'sel':''}" data-mode="${k}">
          <b>${m.label}</b><span>${m.desc}</span></button>`).join('')}
      </div>
      <div id="custom-box" class="${mode==='custom'?'':'hidden'}">
        <div class="custom-grid">${SPECIALS.map(s=>`
          <label class="chk"><input type="checkbox" data-special="${s}" ${custom.includes(s)?'checked':''}> ${SPECIAL_LABEL[s]}</label>`).join('')}
        </div>
        <div class="hint" id="custom-info"></div>
      </div>
      <div class="hint hidden" id="own-table-note"></div>
      <button class="btn" id="create">▶ Spiel erstellen</button>
      <div class="err" id="err"></div>
    </div>
    <button class="btn secondary menu-back" id="back-main">← Zurück zum Hauptmenü</button>`;
  const deckSize = () => mode === 'custom'
    ? 60 + document.querySelectorAll('[data-special]:checked').length
    : 60 + MODES[mode].specials.length;
  const refreshRounds = () => {
    const pc = +$('#pcount').value, full = Math.floor(deckSize() / pc);
    const standard = Math.min({3:20,4:15,5:12,6:10}[pc], full);
    const tStart = Math.max(1, Math.min(2, full - 9));
    const cur = localStorage.getItem('wiz-rounds') || '0';
    $('#rounds').innerHTML =
      `<option value="5">Schnell: 5 Runden</option>` +
      `<option value="8">Schnell: 8 Runden</option>` +
      `<option value="0">Standard: ${standard} Runden</option>` +
      `<option value="turnier">Schatten-Turnier: 10 Runden, ${tStart}–${tStart+9} Karten</option>`;
    $('#rounds').value = ['5','8','0','turnier'].includes(cur) ? cur : '0';
    const ci = $('#custom-info');
    if (ci) ci.textContent = `${deckSize()} Karten im Deck · Standard: ${standard} Runden bei ${pc} Spielern`;
  };
  const refreshBidMode = () => {
    bidMode = $('#bidmode').value;
    localStorage.setItem('wiz-bidmode', bidMode);
    const pm = $('#plusminus');
    pm.disabled = bidMode !== 'offen';
    if (bidMode !== 'offen') pm.checked = false;
    else pm.checked = plusMinus;
    $('#bidmode-hint').textContent = bidMode === 'offen'
      ? 'Alle sagen reihum an – jeder hört die Ansagen der anderen.'
      : 'Kein Gleichstand geht nur bei Standard (Ansagen nacheinander) und ist hier aus.';
  };
  document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
    mode = b.dataset.mode; localStorage.setItem('wiz-mode', mode);
    document.querySelectorAll('[data-mode]').forEach(x => x.classList.toggle('sel', x.dataset.mode === mode));
    $('#custom-box').classList.toggle('hidden', mode !== 'custom');
    refreshRounds();
  });
  document.querySelectorAll('[data-special]').forEach(c => c.onchange = () => {
    custom = [...document.querySelectorAll('[data-special]:checked')].map(x => x.dataset.special);
    localStorage.setItem('wiz-custom', JSON.stringify(custom));
    refreshRounds();
  });
  $('#pcount').onchange = refreshRounds;
  $('#rounds').onchange = () => localStorage.setItem('wiz-rounds', $('#rounds').value);
  $('#bidmode').onchange = refreshBidMode;
  $('#plusminus').onchange = () => {
    plusMinus = $('#plusminus').checked;
    localStorage.setItem('wiz-plusminus', plusMinus ? '1' : '0');
  };
  $('#difficulty').onchange = () => { difficulty = $('#difficulty').value; localStorage.setItem('wiz-difficulty', difficulty); };
  $('#einfarbig').onchange = e => localStorage.setItem('wiz-einfarbig', e.target.checked ? '1' : '0');
  $('#grossmagier').onchange = e => localStorage.setItem('wiz-grossmagier', e.target.checked ? '1' : '0');
  $('#trump-r1').onchange = e => localStorage.setItem('wiz-trump-r1', e.target.checked ? '1' : '0');
  refreshRounds();
  refreshBidMode();
  // Eigenes offenes Spiel (füllt checkSavedTable unten per
  // savedTableHook): Hat der Spieler schon eine Lobby/ein Spiel, darf
  // der große Button NICHT „Spiel erstellen“ heißen (Dennis) – das
  // Spiel ist ja schon offen. Als Gastgeber in der Wartephase
  // übernimmt er stattdessen die hier geänderten Einstellungen in die
  // bestehende Lobby; bei laufendem Spiel führt er nur zurück hinein.
  let ownTable = null; // { cand, s } – gespeicherter Tisch + Server-Ansicht
  const enterOwnTable = cand => {
    tableId = cand.tableId; token = cand.token;
    state = null; lastVersion = -1; eventsReady = false; shownEvents.clear();
    pushBackGuard('/?t=' + tableId);
    startPolling();
  };
  const settingsPayload = () => {
    const specials = mode === 'custom'
      ? [...document.querySelectorAll('[data-special]:checked')].map(x => x.dataset.special) : undefined;
    return { playerCount:+$('#pcount').value, rounds: $('#rounds').value === 'turnier' ? 'turnier' : +$('#rounds').value, mode, specials, bidMode, plusMinus: bidMode === 'offen' && $('#plusminus').checked,
      einfarbig: $('#einfarbig').checked, grossmagier: $('#grossmagier').checked, trumpFirstRound: $('#trump-r1').checked, difficulty, tempo: getOptions().tempo, announce: getOptions().announce };
  };
  // Formular auf die Einstellungen der BESTEHENDEN Lobby stellen
  // (nicht auf alte lokale Werte), damit der Gastgeber genau das
  // ändert, was aktuell am Tisch gilt.
  const prefillFromTable = s => {
    if (MODES[s.mode]) { mode = s.mode; localStorage.setItem('wiz-mode', mode); }
    document.querySelectorAll('[data-mode]').forEach(x => x.classList.toggle('sel', x.dataset.mode === mode));
    $('#custom-box').classList.toggle('hidden', mode !== 'custom');
    if (mode === 'custom' && Array.isArray(s.specials)) {
      custom = [...s.specials];
      localStorage.setItem('wiz-custom', JSON.stringify(custom));
      document.querySelectorAll('[data-special]').forEach(c => { c.checked = custom.includes(c.dataset.special); });
    }
    $('#pcount').value = String(s.playerCount);
    const full = Math.floor((s.deckSize || 60) / s.playerCount);
    const standard = Math.min({3:20,4:15,5:12,6:10}[s.playerCount], full);
    localStorage.setItem('wiz-rounds', s.tournament ? 'turnier'
      : (s.totalRounds === standard ? '0' : ([5,8].includes(s.totalRounds) ? String(s.totalRounds) : '0')));
    if (s.difficulty) { difficulty = s.difficulty; $('#difficulty').value = difficulty; localStorage.setItem('wiz-difficulty', difficulty); }
    plusMinus = !!s.plusMinus; localStorage.setItem('wiz-plusminus', plusMinus ? '1' : '0');
    $('#einfarbig').checked = !!s.einfarbig; localStorage.setItem('wiz-einfarbig', s.einfarbig ? '1' : '0');
    $('#grossmagier').checked = !!s.grossmagier; localStorage.setItem('wiz-grossmagier', s.grossmagier ? '1' : '0');
    $('#trump-r1').checked = !!s.trumpFirstRound; localStorage.setItem('wiz-trump-r1', s.trumpFirstRound ? '1' : '0');
    $('#bidmode').value = s.bidMode || 'offen';
    refreshBidMode(); // übernimmt bidMode + Kein-Gleichstand-Zustand + Hinweis
    refreshRounds();  // Runden-Optionen passend zu Deck/Spielerzahl aufbauen
  };
  $('#create').onclick = async () => {
    try {
      // Eigenes Spiel ist schon offen: kein neues erstellen.
      if (ownTable && ownTable.s.phase !== 'gameEnd') {
        const s = ownTable.s;
        const canEdit = s.phase === 'lobby' && s.mySeat === (s.hostSeat ?? 0) && !s.daily && !s.tutorial && !s.dev;
        if (canEdit) {
          // „Änderungen übernehmen“: Einstellungen in die bestehende
          // Lobby schreiben – Mitspieler bleiben am Tisch und sehen
          // die neuen Werte in ihrer Lobby-Anzeige.
          await post(`/api/tables/${ownTable.cand.tableId}/settings`, { token: ownTable.cand.token, ...settingsPayload() });
        }
        // Laufendes Spiel oder fremde Lobby: nur zurück hinein,
        // Einstellungen werden nicht angefasst.
        enterOwnTable(ownTable.cand);
        return;
      }
      const ident = identityFromField();
      const d = await post('/api/tables', { name: ident.name, profile: ident.profile, ...settingsPayload(), rejoinLobby: true });
      if (d.existing) {
        // Die eigene Lobby wartet noch: „Spiel erstellen“ führt direkt
        // wieder hinein (Platz-Token ist lokal gespeichert), statt eine
        // Fehlermeldung zu zeigen.
        const cand = savedSeats().find(c => c.tableId === d.tableId);
        if (!cand) throw new Error('Deine Lobby wartet noch auf dich, aber dein Platz ist auf diesem Gerät nicht gespeichert. Spiele dort weiter, wo du sie erstellt hast – oder verlasse sie dort über das rote ✕.');
        tableId = cand.tableId; token = cand.token;
        state = null; lastVersion = -1; eventsReady = false; shownEvents.clear();
        pushBackGuard('/?t=' + tableId);
        startPolling();
        return;
      }
      tableId = d.tableId; token = d.token;
      saveSeat(tableId, token);
      reportFunnel('lobby-created'); // Statistik-Trichter: Lobby erstellt
      pushBackGuard('/?t=' + tableId);
      startPolling();
    } catch (e) { showErr(e); }
  };
  bindIdentityField();
  $('#setup-tutorial').onclick = startTutorial;
  $('#setup-tutorial-special').onclick = startSpecialTutorial;
  $('#back-main').onclick = mainMenu;
  enterScreen('setup');
  // Eigenes Spiel/Lobby auch hier anbieten: Wer aus der Lobby per
  // „← Zurück“ hier landet, sieht direkt „Zurück ins Spiel“ (+ rotes ✕)
  // und muss nicht erst übers Hauptmenü zurück.
  // Zusätzlich den großen Button umstellen, sobald der eigene Tisch
  // bekannt ist: Gastgeber + Lobby → „Änderungen übernehmen“ (Formular
  // zeigt die Lobby-Einstellungen), sonst „Zurück ins Spiel“.
  savedTableHook = (s, cand) => {
    const btn = $('#create');
    if (!btn || !document.body.contains(btn)) return; // Setup schon verlassen
    ownTable = { cand, s };
    const note = $('#own-table-note');
    const isHost = s.mySeat === (s.hostSeat ?? 0);
    const canEdit = s.phase === 'lobby' && isHost && !s.daily && !s.tutorial && !s.dev;
    if (canEdit) {
      btn.textContent = '✓ Änderungen übernehmen';
      btn.classList.add('compact'); // kleiner als der riesige Erstellen-Button
      if (note) { note.textContent = 'Deine Lobby läuft schon – was du hier änderst, gilt sofort für alle am Tisch. Niemand fliegt raus.'; note.classList.remove('hidden'); }
      prefillFromTable(s);
    } else if (s.phase !== 'gameEnd') {
      btn.textContent = '↩ Zurück ins Spiel';
      btn.classList.add('compact');
      if (note) { note.textContent = s.phase === 'lobby'
        ? (isHost ? 'Bei diesem Spiel sind die Einstellungen fest vorgegeben.'
                  : 'Du bist in einer Lobby – die Einstellungen ändert nur der Gastgeber.')
        : 'Dein Spiel läuft schon – Einstellungen lassen sich nur in der Lobby ändern.';
        note.classList.remove('hidden'); }
    } else {
      // Altes Spiel ist vorbei: normaler großer Erstellen-Button.
      btn.textContent = '▶ Spiel erstellen';
      btn.classList.remove('compact');
    }
  };
  checkSavedTable();
}
// --- Wiedereinstieg: klare Zustandsmaschine mit absoluter Frist ---
// Dennis-Befund: „Zurück ins Spiel“ hing endlos auf „wird noch
// gesucht“, dazu zwei überlagerte Verbindungs-Banner im Menü. Die
// alte Prüfung lief genau EINMAL beim Menü-Aufbau: War der Server da
// noch im Aufwachen (404/Netzfehler innerhalb der Gnadenfrist),
// passierte danach nie wieder etwas – kein erneuter Versuch, kein
// Ergebnis. Jetzt gilt: Die Suche startet beim ersten Menü-Aufbau
// mit gespeicherten Plätzen, merkt sich ihren Startzeitpunkt EINMAL
// (Wiederholungen, Neu-Rendern und Hart-Resets setzen ihn NICHT
// zurück) und prüft alle paar Sekunden erneut, bis es ein eindeutiges
// Ergebnis gibt:
//  - gefunden → „Zurück ins Spiel“ anbieten (wie bisher),
//  - gekickt / Platz ungültig → Platz löschen + klare Meldung,
//  - Server antwortet wieder (irgendeine Anfrage kommt durch, z. B.
//    Präsenz/Menüdaten), aber der Tisch bleibt bis zur absoluten
//    Frist (GONE_GRACE_MS = 90 s, Aufwachzeit eingerechnet) ein 404
//    → „weg“: Platz löschen, Button + Such-Hinweis verschwinden,
//    EINMAL die Meldung „Das Spiel ist nicht mehr da“, keine Banner.
//  - Server antwortet bis zur Frist gar nicht → die Suche endet
//    ebenfalls (kein Endlos-Zustand); der Platz bleibt gespeichert
//    und der Button bleibt als neuer Versuch (Antippen prüft per
//    Spiel-Polling erneut).
//  - bekannt vorhanden → der Tisch wurde in DIESER Sitzung schon
//    erfolgreich geladen (laufendes Polling/Action oder ein Fund
//    der Suche): Dann ist nichts „ungeklärt“ – der Eintrag zeigt
//    sofort den ruhigen „Zurück ins Spiel“-Zustand OHNE Such-/
//    Server-Hinweis und OHNE neue Suche. Das ist der Fall „per
//    ← Zurück aus der eigenen Lobby in die Erstellung gegangen“
//    (Dennis-Befund: Dort stand fälschlich „wird noch gesucht –
//    der Server startet evtl. gerade neu“, obwohl das Spiel die
//    ganze Zeit da war).
let rejoinCand = null; // aktuell angebotener gespeicherter Tisch (fürs ✕ daneben)
// Optionaler Hook: Die Setup-Ansicht meldet hier eine Funktion an, die
// den gefundenen eigenen Tisch (Server-Ansicht + Platz) bekommt – sie
// stellt damit den „Spiel erstellen“-Button auf „Änderungen
// übernehmen“ bzw. „Zurück ins Spiel“ um. Andere Ansichten (Hauptmenü)
// setzen den Hook auf null zurück.
let savedTableHook = null;
let rejoinSearch = null; // { startedAt, answered, cand, timer, attempting } | { done:'found', cand, s } | { done:'unreachable', cand }
let rejoinNotice = null; // einmalige Klartext-Meldung: 'gone' | 'kicked'
const REJOIN_RETRY_MS = 4000;
// --- „Bekannt vorhanden“: In dieser Sitzung bestätigter Tisch ---
// Jedes erfolgreiche Laden eines Tisch-States (Polling-Takt, Aktion,
// Such-Fund) vermerkt hier Tisch + Server-Ansicht. Solange ein
// gespeicherter Platz zu diesem Tisch gehört, ist der Wiedereinstieg
// „bekannt vorhanden“: checkSavedTable bietet ihn sofort an – ohne
// Suche, ohne Such-/Server-Hinweis. Veraltete Einträge sind harmlos,
// weil der Abgleich über die gespeicherten Plätze läuft: Aufgegebene
// oder gelöschte Plätze (clearSeat) tauchen dort nicht mehr auf.
let sessionTable = null; // { tableId, s } | null
function noteSessionTable(id, s) {
  if (!id || !s || !s.players) return;
  // Ein BEENDETES Spiel ist kein Wiedereinstieg: Wer das Ergebnis
  // ansieht, bekommt danach im Menü kein „Zurück ins Spiel“ für die
  // Leiche angeboten (Geister-Befund).
  if (s.phase === 'gameEnd') return;
  const me = s.players[s.mySeat];
  if (!me || !me.claimed || s.kicked) return;
  sessionTable = { tableId: id, s };
}
function confirmedRejoinCandidate() {
  // Laufender Tisch dieser Sitzung zählt sofort als Bestätigung.
  if (tableId && state) noteSessionTable(tableId, state);
  if (!sessionTable) return null;
  const cand = savedSeats().find(c => c.tableId === sessionTable.tableId);
  return cand ? { cand, s: sessionTable.s } : null;
}
function rejoinServerAnswered(search) {
  // Beleg „Server ist wach“: Innerhalb dieser Suche kam eine HTTP-
  // Antwort zurück (auch ein 404 zählt – der Server hat geantwortet)
  // oder irgendeine parallele Anfrage (Präsenz/Menüdaten) kam seit
  // Suchbeginn durch (lastServerOkAt wird in api() gesetzt).
  return !!(search && (search.answered || lastServerOkAt >= search.startedAt));
}
function endRejoinTimer() {
  if (rejoinSearch && rejoinSearch.timer) {
    clearInterval(rejoinSearch.timer); rejoinSearch.timer = null;
  }
}
function startRejoinSearch() {
  const cands = savedSeats();
  if (!cands.length || rejoinSearch) return;
  rejoinSearch = { startedAt: Date.now(), answered: false, cand: cands[0], timer: null, attempting: false };
  rejoinSearch.timer = setInterval(() => { rejoinAttempt(); }, REJOIN_RETRY_MS);
  renderRejoinUi();
  rejoinAttempt(); // erste Prüfung sofort, nicht erst nach einem Intervall
}
async function rejoinAttempt() {
  const search = rejoinSearch;
  if (!search || search.done || search.attempting) return;
  if (tableId) {
    // Inzwischen im Spiel (z. B. per „← Zurück“ aus der Lobby in der
    // Erstellung): Der Tisch ist damit „bekannt vorhanden“ – die
    // Anzeige auf den ruhigen Fund-Zustand bringen statt den
    // Such-Hinweis stehen zu lassen.
    const known = confirmedRejoinCandidate();
    endRejoinTimer();
    if (known) {
      rejoinSearch = { done: 'found', cand: known.cand, s: known.s };
      offerRejoin(known.cand, known.s);
    } else rejoinSearch = null;
    return;
  }
  if (!savedSeats().length) { endRejoinTimer(); rejoinSearch = null; return; } // Platz z. B. per ✕ aufgegeben
  search.attempting = true;
  let found = null; // erster WIRKLICH betretbarer Tisch dieses Durchlaufs
  const unknown404 = []; // Kandidaten, die der Server (noch) nicht kennt
  try {
    // ALLE Kandidaten abarbeiten, nicht beim ersten Fund stoppen:
    // Token-Leichen (ungültiger Platz, beendetes Spiel, 404 bei
    // nachweislich wachem Server) werden im selben Durchlauf
    // weggeräumt, sonst taucht nach jedem Löschen die nächste Leiche
    // als „neuer“ Geist wieder auf (Whack-a-Mole, Dennis-Befund).
    for (const cand of savedSeats()) {
      let s = null;
      try { s = await api(`/api/tables/${cand.tableId}?token=${encodeURIComponent(cand.token)}&probe=1`); }
      catch (e) {
        if (e && e.status) { search.answered = true; unknown404.push(cand); } // Server hat geantwortet (z. B. 404)
        continue; // noch nicht da: bis zur Frist weiter suchen
      }
      if (rejoinSearch !== search) return; // Suche wurde abgelöst (Einstieg per Tipp o. Ä.)
      if (s && s.kicked) {
        clearSeat(cand.tableId);
        rejoinNotice = 'kicked';
        continue;
      }
      if (!s || s.mySeat === null || s.mySeat === undefined) { clearSeat(cand.tableId); continue; }
      if (s.phase === 'gameEnd') {
        // Beendetes Spiel gilt als weg: Kein Wiedereinstieg in die
        // Ergebnis-Leiche; der Platz wird lokal verworfen (server-
        // seitig räumt der Geister-Aufräumer den Tisch weg).
        clearSeat(cand.tableId);
        continue;
      }
      if (!found) found = { cand, s };
    }
  } finally { search.attempting = false; }
  if (rejoinSearch !== search) return; // abgelöst (Einstieg per Tipp o. Ä.)
  if (found) {
    // Der Server ist nachweislich wach und kennt einen echten Tisch:
    // 404-Kandidaten desselben Durchlaufs sind dann endgültige
    // Leichen (kein Aufwach-Fall mehr) – gleich mit wegräumen.
    for (const cand of unknown404) clearSeat(cand.tableId);
    endRejoinTimer();
    rejoinSearch = { done: 'found', cand: found.cand, s: found.s };
    offerRejoin(found.cand, found.s);
    return;
  }
  if (rejoinSearch !== search || tableId) return; // abgelöst / inzwischen im Spiel
  if (!savedSeats().length) {
    // Alle Plätze unterwegs aufgelöst (gekickt/ungültig): Suche aus,
    // die gemerkte Meldung wird angezeigt.
    endRejoinTimer(); rejoinSearch = null;
    renderRejoinUi();
    return;
  }
  search.cand = savedSeats()[0];
  // Absolute Frist ab Suchbeginn – Wiederholungen starten sie nicht neu.
  if (pollGoneDecision(search.startedAt, Date.now()) === 'gone') {
    if (rejoinServerAnswered(search)) {
      // Server ist wach, der Tisch bleibt unbekannt → das Spiel ist
      // serverseitig weg. Endgültig aufräumen und klar Bescheid sagen.
      for (const cand of savedSeats()) clearSeat(cand.tableId);
      rejoinNotice = 'gone';
      endRejoinTimer(); rejoinSearch = null;
      setConnLost(false); // keine Verbindungs-Banner im Menü zurücklassen
    } else {
      // Server bis zur Frist überhaupt nicht erreicht: Suche beenden
      // (kein Endlos-„wird gesucht“), Platz + Button bleiben für
      // einen neuen Versuch per Antippen.
      endRejoinTimer();
      rejoinSearch = { done: 'unreachable', cand: search.cand };
    }
  }
  renderRejoinUi();
}
// Anzeige des Wiedereinstiegs in der gerade sichtbaren Ansicht
// (Hauptmenü/Setup teilen sich die Element-IDs). Wird von der Suche
// nach jeder Runde und von checkSavedTable bei jedem Menü-Aufbau
// aufgerufen; Meldungen (rejoinNotice/tableGoneHint) werden genau
// einmal angezeigt und dann verbraucht.
function renderRejoinUi() {
  const btn = $('#rejoin'), row = $('#rejoin-row'), hint = $('#rejoin-hint');
  if (!btn || !row) return;
  const say = txt => { if (hint) { hint.textContent = txt; hint.classList.remove('hidden'); } };
  if (tableGoneHint) {
    tableGoneHint = false;
    row.classList.add('hidden');
    say('Dein Spiel ist nicht mehr da – starte einfach ein neues.');
    return;
  }
  if (rejoinNotice) {
    const notice = rejoinNotice; rejoinNotice = null;
    row.classList.add('hidden');
    say(notice === 'kicked'
      ? 'Du wurdest aus diesem Spiel per Abstimmung rausgekickt.'
      : 'Dein Spiel ist nicht mehr da – starte einfach ein neues.');
    return;
  }
  const search = rejoinSearch;
  if (search && search.done === 'found') { offerRejoin(search.cand, search.s); return; }
  if (search && search.done === 'unreachable') {
    wireRejoinButton(search.cand, null);
    row.classList.remove('hidden');
    say('Der Server antwortet gerade nicht – tippe auf „Zurück ins Spiel“, um es erneut zu versuchen.');
    return;
  }
  if (search) { // Suche läuft
    wireRejoinButton(search.cand, null);
    row.classList.remove('hidden');
    say('Dein Spiel wird noch gesucht – der Server startet evtl. gerade neu.');
    return;
  }
  row.classList.add('hidden');
  if (hint) hint.classList.add('hidden');
}
// Gespeicherten Tisch beim Server prüfen (Einstieg aus Hauptmenü und
// Setup): Startet die Wiedereinstiegs-Suche bzw. frischt ihre Anzeige
// auf. Der Such-Startzeitpunkt bleibt über alle Aufrufe hinweg
// derselbe – Neu-Rendern verlängert die Frist nicht.
async function checkSavedTable() {
  // Läuft auch in der Einrichten-Ansicht (v129): Dort gibt es keinen
  // Wiedereinstieg-Eintrag mehr, aber die Suche muss trotzdem laufen –
  // der Setup-Hook (savedTableHook) verdrahtet darüber den
  // „Änderungen übernehmen“-Weg für eine bestehende eigene Lobby.
  if (tableGoneHint || rejoinNotice || rejoinSearch) { renderRejoinUi(); return; }
  if (!savedSeats().length) return;
  // „Bekannt vorhanden“: Der Tisch wurde in dieser Sitzung schon
  // erfolgreich geladen (z. B. per „← Zurück“ aus der eigenen Lobby
  // hierher) – sofort ruhig anbieten, KEINE Suche und KEIN Such-/
  // Server-Hinweis.
  const known = confirmedRejoinCandidate();
  if (known) {
    endRejoinTimer();
    rejoinSearch = { done: 'found', cand: known.cand, s: known.s };
    offerRejoin(known.cand, known.s);
    return;
  }
  startRejoinSearch();
}
// Gefundenen Tisch anbieten: Platz frisch merken, Hook der Setup-
// Ansicht informieren, Button + Verlassen-✕ verdrahten, Zeile zeigen.
function offerRejoin(cand, s) {
  const btn = $('#rejoin'), row = $('#rejoin-row'), hint = $('#rejoin-hint');
  noteSessionTable(cand.tableId, s); // Fund = „bekannt vorhanden“ für diese Sitzung
  saveSeat(cand.tableId, cand.token);
  rejoinCand = cand;
  // Setup-Hook VOR der Anzeige-Prüfung (v129): In der Einrichten-
  // Ansicht gibt es den Wiedereinstieg-Eintrag nicht mehr, aber der
  // Hook muss trotzdem feuern – er verdrahtet dort den
  // „Änderungen übernehmen“-Weg für eine bestehende eigene Lobby.
  if (savedTableHook) { try { savedTableHook(s, cand); } catch {} }
  if (!btn || !row) return; // keine Anzeige-Elemente (z. B. Einrichten-Ansicht) – Fund bleibt in rejoinSearch liegen
  wireRejoinButton(cand, s);
  row.classList.remove('hidden');
  if (hint) hint.classList.add('hidden');
}
// „Zurück ins Spiel“-Button (+ rotes ✕ daneben) auf einen Kandidaten
// verdrahten. Antippen beendet die Menü-Suche und steigt per Spiel-
// Polling ein (das hat seine eigene absolute 404-Frist).
function wireRejoinButton(cand, s) {
  const btn = $('#rejoin');
  if (!btn || !cand) return;
  const me = s && s.players && s.players[s.mySeat];
  btn.textContent = `↩ Zurück ins Spiel${me ? ' (' + displayName(me) + ')' : ''}`;
  btn.onclick = () => {
    endRejoinTimer(); rejoinSearch = null; rejoinCand = null;
    tableId = cand.tableId; token = cand.token;
    state = null; lastVersion = -1; eventsReady = false; shownEvents.clear();
    pushBackGuard('/?t=' + tableId);
    startPolling();
  };
  const leaveBtn = $('#rejoin-leave');
  if (leaveBtn) leaveBtn.onclick = () => confirmLeaveSavedGame(cand);
}
// Per Kick-Abstimmung rausgeflogen: Polling stoppen, gespeicherten
// Platz wegwerfen, klar Bescheid sagen – kein Hängen an einem toten
// Zugang (der Server meldet „kicked“ statt 403).
function handleKicked() {
  clearInterval(pollTimer); pollTimer = null;
  clearSeat(tableId);
  tableId = null; token = null; state = null; lastVersion = -1; eventsReady = false;
  history.replaceState({ shadowtrickGuard:true }, '', '/');
  home();
  modal(`<h3>🗳️ Du wurdest rausgekickt</h3>
    <p>Die anderen Spieler haben abgestimmt, weil deine Zug-Zeit abgelaufen war. Ein Bot hat deinen Platz übernommen – das Spiel läuft ohne dich weiter.</p>
    <button class="btn" onclick="closeModal()">Alles klar</button>`);
}
// Spiel direkt vom Hauptmenü verlassen (rotes ✕ neben „Zurück ins
// Spiel“): erst Rückfrage, dann Platz beim Server wirklich freigeben
// (Lobby: Platz wird frei und die Führung rutscht nach; laufendes
// Spiel: ein Bot übernimmt). Danach ist der Eintrag weg.
function confirmLeaveSavedGame(cand) {
  modal(`<h3>Spiel verlassen?</h3>
    <p>Du gibst deinen Platz in diesem Spiel auf. In der Lobby wird der Nächste in der Reihenfolge zum Gastgeber, in einem laufenden Spiel übernimmt ein Bot deinen Platz.</p>
    <button class="btn danger" id="rejoin-leave-yes">Ja, Spiel verlassen</button>
    <button class="btn secondary" onclick="closeModal()">Doch bleiben</button>`);
  $('#rejoin-leave-yes').onclick = async () => {
    // Ein Leave-Rumpf für alle Plätze: Token + Profil-ID (der Server
    // gibt den Platz frei, sobald eines von beiden passt – so bleibt
    // auch ein wiederhergestellter Geister-Platz nicht kleben).
    const pid = myProfileId();
    const sendLeave = c => post(`/api/tables/${c.tableId}/action`,
      { token: c.token, type: 'leave', profileId: pid }).catch(() => {});
    await sendLeave(cand);
    clearSeat(cand.tableId);
    // Altlasten gleich mit wegräumen (Ein-Spiel-Regel: Mehrere
    // gespeicherte Plätze sind per Definition Überreste): Die übrigen
    // Kandidaten werden serverseitig verlassen und lokal gelöscht,
    // sonst taucht nach diesem Löschen die nächste Leiche als
    // „Zurück ins Spiel“ wieder auf.
    for (const other of savedSeats()) {
      await sendLeave(other);
      clearSeat(other.tableId);
    }
    rejoinCand = null;
    closeModal();
    const row = $('#rejoin-row'), hint = $('#rejoin-hint');
    if (row) row.classList.add('hidden');
    if (hint) { hint.textContent = 'Spiel verlassen. Du kannst ein neues starten.'; hint.classList.remove('hidden'); }
  };
}
let rulesHtml = null;
async function showRules() {
  reportFunnelSoft('rules-opened'); // Statistik-Trichter: Regeln geöffnet
  if (!rulesHtml) {
    try { rulesHtml = await (await fetch('/anleitung.html')).text(); }
    catch { rulesHtml = '<p>Anleitung konnte nicht geladen werden.</p>'; }
  }
  modal(`<div class="rules">${rulesHtml}</div>
    <button class="btn rules-close" onclick="closeModal()">Alles klar</button>`, 'rules-modal');
  wireRulesTabs();
}
// Anleitung: Reiter oben zeigen immer nur einen Abschnitt (Spielprinzip,
// Karten, Modi, Menü & App, Liga & Profil) statt endlosem Scrollen.
function wireRulesTabs() {
  const tabs = [...document.querySelectorAll('.rules-tab')];
  const sections = [...document.querySelectorAll('.rules-section')];
  if (!tabs.length || !sections.length) return;
  const show = key => {
    tabs.forEach(b => b.classList.toggle('sel', b.dataset.rulesTab === key));
    sections.forEach(s => s.classList.toggle('hidden', s.dataset.rulesSection !== key));
    const box = document.querySelector('.rules');
    if (box) box.scrollTop = 0;
  };
  tabs.forEach(b => b.onclick = () => show(b.dataset.rulesTab));
  show(tabs[0].dataset.rulesTab);
}
function modal(html, cls) { const m = $('#modal'); m.innerHTML = `<div class="modal-box ${cls||''}">${html}</div>`; m.classList.remove('hidden'); modalOpen = true; }
window.closeModal = () => { stopQrScanner(); stopLobbyChat(); stopDmPolling(); dmFriendId = null; if (typeof stopSelfieCamera === 'function') stopSelfieCamera(); $('#modal').classList.add('hidden'); modalOpen = false; };
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });

// ---------- Polling / Ansagen ----------
// Revanche ist bestätigt und schon gestartet: automatisch an den
// neuen Tisch wechseln (der eigene neue Zugang steht in der Ansicht).
function followRematch(s) {
  if (!s || !s.myRematch || !s.myRematch.tableId || s.myRematch.tableId === tableId) return false;
  tableId = s.myRematch.tableId; token = s.myRematch.token; saveSeat(tableId, token);
  state = null; lastVersion = -1; eventsReady = false; shownEvents.clear();
  pushBackGuard('/?t=' + tableId); startPolling();
  return true;
}
// Kick-Abstimmung (Zug-Uhr abgelaufen): Die ANDEREN menschlichen
// Spieler sehen Ja/Nein; der Betroffene sieht nur, dass über ihn
// abgestimmt wird. Mehrheit der Übrigen → Bot übernimmt seinen Platz.
function kickVoteHtml() {
  const kv = state.kickVote;
  if (!kv) return '';
  const nameOf = s => { const p = state.players[s]; return p ? esc(displayName(p)) : 'Spieler'; };
  const mine = state.mySeat === kv.seat;
  const myVote = kv.yes.includes(state.mySeat) ? 'yes' : kv.no.includes(state.mySeat) ? 'no' : null;
  return `<div class="vote-box kick-box">
    <div class="vote-title">⏱ Zeit von ${esc(kv.name)} ist um – inaktiven Spieler rauskicken?</div>
    ${kv.yes.length ? `<div class="vote-line">✔ Raus: ${kv.yes.map(nameOf).join(', ')}</div>` : ''}
    ${kv.no.length ? `<div class="vote-line">✖ Bleibt: ${kv.no.map(nameOf).join(', ')}</div>` : ''}
    ${kv.waiting.length ? `<div class="vote-line">⏳ Warte auf: ${kv.waiting.map(nameOf).join(', ')} · <span id="vote-clock" data-deadline="${kv.deadline}"></span></div>` : ''}
    ${mine ? '<div class="vote-line">Über dich wird abgestimmt …</div>'
      : myVote === null
        ? '<div class="choice-row"><button class="btn slim danger" id="kick-yes">✔ Ja, rauskicken</button><button class="btn slim secondary" id="kick-no">✖ Nein, bleibt</button></div>'
        : `<div class="vote-line">Deine Antwort: ${myVote === 'yes' ? '✔ Raus' : '✖ Bleibt'}</div>`}
  </div>`;
}
// Countdown-Anzeigen (Zug-Uhr + Revanche-Frist) lokal herunterzählen,
// ohne auf das nächste Polling zu warten.
setInterval(() => {
  const tc = document.getElementById('turn-clock');
  if (tc) {
    if (tc.dataset.frozen === '1') {
      // Uhr serverseitig angehalten (Spieler am Zug offline): kein
      // Countdown gegen einen Getrennten anzeigen.
      tc.textContent = '⏸ Uhr angehalten – Spieler gerade offline';
      tc.classList.remove('urgent');
    } else {
      const left = Math.max(0, Math.ceil((+tc.dataset.deadline - Date.now()) / 1000));
      tc.textContent = tc.dataset.mine === '1' ? `⏱ Noch ${left} s für deinen Zug` : `⏱ ${tc.dataset.name} · noch ${left} s`;
      tc.classList.toggle('urgent', left <= 10);
    }
  }
  const vc = document.getElementById('vote-clock');
  if (vc) vc.textContent = `noch ${Math.max(0, Math.ceil((+vc.dataset.deadline - Date.now()) / 1000))} s`;
  const sc = document.getElementById('start-countdown');
  if (sc) {
    const left = Math.max(0, Math.ceil((+sc.dataset.deadline - Date.now()) / 1000));
    sc.textContent = left > 0 ? `🎮 Spiel startet in ${left} s …` : '🎮 Spiel startet …';
  }
}, 250);
// Verbindungs-Leiste (festes Element außerhalb der Spielansicht):
// Erscheint, sobald das Polling gestört ist – mit einem Knopf, der die
// Verbindung AKTIV neu aufbaut, statt nur passiv weiter zu warten.
let connLost = false;
// Verbindungs-Ereignisse für Dennis' Spiel-Statistik melden
// (Verbindungsbalken gezeigt / „Wiederverbinden“-Knopf gedrückt) –
// zählt serverseitig auf die laufende Sitzung. Balken-Meldungen sind
// auf eine pro Minute gedeckelt, damit ein Flackern nicht zählt wie
// zwanzig Probleme.
let lastConnBarReport = 0;
function reportConnEvent(kind) {
  try {
    if (kind === 'connbar') {
      const now = Date.now();
      if (now - lastConnBarReport < 60e3) return;
      lastConnBarReport = now;
    }
    post('/api/conn-event', presencePayload({ kind })).catch(() => {});
  } catch {}
}
// Trichter-Ereignisse für Dennis' Spiel-Statistik (Funnel): Schlüssel-
// Schritte des Besucher-Wegs – Spiel geöffnet, Profil erstellt, Lobby
// erstellt/beigetreten, Spiel gestartet/beendet, Tages-Challenge,
// Tutorial, Regeln, Rangliste. Der Client meldet sparsam an
// /api/event; serverseitig landen die Ereignisse auf der laufenden
// Sitzung und in den Tages-Zählern. Einmal-Ereignisse laufen über
// einen Schlüssel (einmal pro Seitenaufruf bzw. pro Tisch), wieder-
// holbare über eine weiche 60-s-Drossel wie beim Verbindungsbalken.
const funnelOnceKeys = new Set();
function reportFunnel(kind, onceKey) {
  try {
    if (onceKey) {
      if (funnelOnceKeys.has(onceKey)) return;
      funnelOnceKeys.add(onceKey);
    }
    post('/api/event', presencePayload({ kind })).catch(() => {});
  } catch {}
}
const funnelSoftAt = {};
function reportFunnelSoft(kind) {
  try {
    const now = Date.now();
    if (now - (funnelSoftAt[kind] || 0) < 60e3) return;
    funnelSoftAt[kind] = now;
    reportFunnel(kind);
  } catch {}
}
// Spielstart/-ende des eigenen Tischs aus dem Polling ableiten:
// „game-started“, sobald der Tisch die Lobby-Phase verlässt (einmal
// pro Tisch), „game-finished“ bzw. „tutorial-finished“ beim
// Spielende. Tages-Challenge zählt als normales Spiel mit; ihr Start
// wird zusätzlich am Challenge-Knopf als „daily-started“ gemeldet.
const funnelStartedTables = new Set();
const funnelEndedTables = new Set();
function observeFunnelState(s) {
  try {
    if (!s || !s.id || s.dev) return;
    if (!s.tutorial && s.phase !== 'lobby' && !funnelStartedTables.has(s.id)) {
      funnelStartedTables.add(s.id);
      reportFunnel('game-started');
    }
    if (s.phase === 'gameEnd' && !funnelEndedTables.has(s.id)) {
      funnelEndedTables.add(s.id);
      reportFunnel(s.tutorialSpecial ? 'tutorial-special-finished' : s.tutorial ? 'tutorial-finished' : 'game-finished');
    }
  } catch {}
}
function setConnLost(lost, msg) {
  const wasLost = connLost;
  connLost = !!lost;
  if (lost && !wasLost) reportConnEvent('connbar');
  const bar = $('#connbar');
  if (!bar) return;
  // Die Leiste ist die EINZIGE Anzeige für Verbindungsprobleme und
  // gehört zum laufenden Spiel-Polling: Im Menü (Polling gestoppt)
  // darf sie nie erscheinen – dort meldet der Wiedereinstieg seinen
  // Zustand über seine eigene Hinweiszeile. Anzeigen ist idempotent:
  // Es gibt genau dieses eine Element in index.html, erneutes
  // Anzeigen aktualisiert nur Text/Zustand, statt ein zweites
  // Banner zu erzeugen.
  if (lost && tableId && pollTimer) {
    const t = $('#connbar-text');
    if (t && msg) t.textContent = msg;
    updateReloadBtn(); // nach mehreren Fehl-Resets: Reload-Ausweg zeigen
    bar.classList.remove('hidden');
  } else bar.classList.add('hidden');
}
// --- Verbindungs-Rettung (Dennis-Befund 30.12., Rückkehr aus dem
// Hintergrund): Geht die App kurz in den Hintergrund (WhatsApp & Co.),
// friert Android die WebView ein – die laufende Poll-Anfrage und ihr
// Abbruch-Timer bleiben hängen, die Poll-Sperre löst sich nie. Nach
// dem Zurückkommen stand die rote Leiste da und selbst der
// Wiederverbinden-Knopf griff ins Leere (Statistik: alle
// Verbindungsprobleme des Tages nur in der App, Server war sauber).
// Deshalb: Bei Rückkehr (sichtbar/Fokus) wird die Verbindung HART
// zurückgesetzt statt auf den eingefrorenen Abruf zu warten, ein
// Wachhund löst denselben Reset bei Bedarf von selbst aus, und nach
// mehreren Fehlschlägen bietet die Leiste als letzten Ausweg einen
// echten Seiten-Reload an (der Sitz wird danach aus dem Speicher neu
// gebunden – der in v106 verifizierte Weg).
let lastPollOkAt = 0;      // Zeitpunkt des letzten erfolgreichen Polls
let lastHardResetAt = 0;   // Zeitpunkt des letzten Hart-Resets
let hardResetFails = 0;    // Hart-Resets in Folge ohne Erfolg danach
let resetPending = false;  // ein Hart-Reset wartet auf sein Ergebnis
let lastResumeAt = 0;      // letzte Rückkehr in den Vordergrund
let connWatchTimer = null; // Wachhund-Intervall (wird einmalig gestartet)
function connRecoveryDecision(now, lastOkAt, lastResetAt, fails, visible, hasTable) {
  // Reine Wachhund-Entscheidung (für Tests ausgelagert): 'reset', wenn
  // die Seite sichtbar an einem Tisch hängt, der letzte erfolgreiche
  // Poll über 6 s her ist und der letzte Reset mit wachsendem Abstand
  // (8 s, 16 s, 32 s, max. 60 s) zurückliegt – sonst 'wait'/'none'.
  if (!hasTable || !visible || !lastOkAt) return 'none';
  if (now - lastOkAt <= 6000) return 'none';
  const gap = Math.min(8000 * Math.pow(2, fails), 60000);
  return now - lastResetAt >= gap ? 'reset' : 'wait';
}
function setReconnectBusy(busy) {
  const rb = $('#reconnect-btn');
  if (!rb) return;
  rb.disabled = !!busy;
  rb.textContent = busy ? 'Verbinde …' : '↻ Wiederverbinden';
}
function updateReloadBtn() {
  const rb = $('#reload-btn');
  if (rb) rb.classList.toggle('hidden', hardResetFails < 3);
}
function hardResetConnection() {
  // Hart-Reset: hängende Anfrage abbrechen, Poll-Sperre lösen, Sitz
  // aus dem Gerätespeicher neu binden und SOFORT einen frischen
  // Spielstand holen – nicht auf den Timeout der eingefrorenen
  // Anfrage warten. WICHTIG: Die 404-Gnadenfrist (pollGoneSince)
  // bleibt dabei stehen – sie ist absolut ab dem ersten 404, sonst
  // setzt jeder Reset die Frist zurück und „Spiel ist weg“ wird nie
  // festgestellt (Endlos-Suche, Dennis-Befund).
  if (pollCtrl) { try { pollCtrl.abort(); } catch {} pollCtrl = null; }
  pollOwner++; // abgebrochener Abruf darf die neue Sperre nicht lösen
  pollInFlight = false;
  lastHardResetAt = Date.now();
  resetPending = true;
  setReconnectBusy(true);
  if (tableId && token) saveSeat(tableId, token);
  if (tableId) startPolling();
}
function resumeConnection() {
  // Rückkehr in den Vordergrund: Hintergrund-Zeit zählt NICHT als
  // Fehler – die Leiste wird erst einmal versteckt und erscheint nur
  // wieder, wenn auch der frische Rückkehr-Abruf scheitert (Gnaden-
  // Anfrage). Doppelte Signale (Sichtbar + Fokus fast gleichzeitig)
  // werden zusammengefasst.
  if (document.visibilityState !== 'visible') return;
  const now = Date.now();
  if (now - lastResumeAt < 1000) return;
  lastResumeAt = now;
  if (!tableId) return;
  setConnLost(false);
  hardResetConnection();
}
function reconnectNow() {
  // Aktiv neu verbinden (Dennis): derselbe Hart-Reset wie bei der
  // automatischen Rettung, nur von Hand per Knopf ausgelöst.
  reportConnEvent('reconnect');
  hardResetConnection();
}
function watchConnection() {
  // Selbstheilung: Läuft die Seite sichtbar und gelingt über 6 s kein
  // Poll, löst der Wachhund einen Hart-Reset von selbst aus – der
  // Spieler soll gar nicht erst klicken müssen.
  if (connRecoveryDecision(Date.now(), lastPollOkAt, lastHardResetAt,
    hardResetFails, document.visibilityState === 'visible', !!tableId) === 'reset')
    hardResetConnection();
}
function startPolling() {
  clearInterval(pollTimer);
  if (!connWatchTimer) connWatchTimer = setInterval(watchConnection, 1000);
  const tick = async () => {
    if (pollInFlight) return; // kein Stapel hängender Abrufe aufbauen
    pollInFlight = true;
    const owner = ++pollOwner; // nur der Besitzer gibt die Sperre frei
    const seq = ++pollSeq;
    const tickTable = tableId;
    try {
      const s = await api(`/api/tables/${tickTable}?token=${encodeURIComponent(token || '')}`, { poll: true, timeoutMs: 12000 });
      if (tickTable !== tableId) return; // Tisch inzwischen gewechselt/verlassen
      if (seq !== pollSeq) return; // überholte Antwort (Aktion/Reconnect war schneller)
      if (s.kicked) { handleKicked(); return; } // per Abstimmung rausgeflogen
      if (followRematch(s)) return; // Revanche startet – an den neuen Tisch wechseln
      if (pollVersionAction(s.version, lastVersion) === 'resync') {
        // Server hat den Tisch aus einer älteren Sicherung
        // wiederhergestellt (Version zurückgesprungen): einmal sauber
        // neu synchronisieren statt jede Antwort für immer zu
        // verwerfen – sonst friert das Spiel trotz Verbindung ein.
        lastVersion = -1; eventsReady = false; shownEvents.clear();
      }
      if (!shouldApplyPoll(seq, pollSeq, s.version, lastVersion)) return; // veraltet
      pollGoneSince = null;
      // Verbindung steht: Rettungs-Buchhaltung zurücksetzen (Wachhund
      // ruhig, Fehl-Reset-Zähler null, Knopf-Beschriftung normal,
      // Reload-Ausweg wieder verstecken).
      lastPollOkAt = Date.now();
      hardResetFails = 0; resetPending = false;
      setReconnectBusy(false); updateReloadBtn();
      setConnLost(false);
      if (s.mySeat !== null && s.mySeat !== undefined) saveSeat(tableId, token);
      noteSessionTable(tickTable, s); // Tisch in dieser Sitzung bestätigt („bekannt vorhanden“)
      // Beim (Wieder-)Einstieg alte Ansagen nicht wiederholen
      if (!eventsReady) { eventsReady = true; for (const ev of s.events) shownEvents.add(ev.id); }
      else queueEvents(s);
      if (s.version !== lastVersion) { lastVersion = s.version; state = s; observeAudioState(s); observeFxState(s); observeFunnelState(s); if (s.paused) freezeToast(); render(); }
      else state = s;
      pumpToast();
    } catch (e) {
      if (tickTable !== tableId || seq !== pollSeq) return; // veralteter Tick
      // Im Hintergrund zählt ein Fehlschlag NICHT als Fehler: keine
      // Leiste, keine Weg-Entscheidung, keine Gnadenfrist-Verbrennung.
      // Die Rückkehr in den Vordergrund setzt hart zurück und holt
      // einen frischen Stand – erst dessen Ergebnis zählt.
      if (document.visibilityState !== 'visible') return;
      // Ergebnis eines Hart-Resets verbuchen: Erfolg setzt den Zähler
      // im Erfolgszweig zurück, Fehlschlag zählt hoch – ab drei
      // Fehlschlägen in Folge bietet die Leiste den Seiten-Reload an.
      if (resetPending) { resetPending = false; hardResetFails++; updateReloadBtn(); }
      setReconnectBusy(false);
      if (e.status === 404 || /nicht gefunden/.test(e.message)) {
        // Erst Gnadenfrist: Server startet evtl. gerade neu und stellt das
        // Spiel wieder her. Solange im Spiel bleiben und weiter versuchen.
        if (!pollGoneSince) pollGoneSince = Date.now();
        if (pollGoneDecision(pollGoneSince, Date.now()) === 'wait') {
          // Nur die Verbindungs-Leiste zeigt das an – NICHT zusätzlich
          // in die #err-Zeile der Ansicht schreiben (das war das
          // zweite, überlagerte Banner im Menü, Dennis-Befund).
          setConnLost(true, 'Verbindung zum Spiel weg – Server startet evtl. neu.');
          return;
        }
        // Spiel ist wirklich weg: Daten weg, klarer Hinweis im Menü
        pollGoneSince = null;
        setConnLost(false);
        clearInterval(pollTimer); pollTimer = null;
        clearSeat(tableId);
        tableId = null; token = null; state = null; lastVersion = -1; eventsReady = false;
        tableGoneHint = true;
        history.replaceState({ shadowtrickGuard:true }, '', '/');
        home();
      } else {
        // Verbindungsabbruch/Zeitlimit: Platz bleibt, Polling läuft
        // weiter – und die Leiste bietet den aktiven Neuaufbau an.
        // Anzeige nur über die Leiste (kein zweiter Text in #err).
        setConnLost(true, e.timeout ? 'Server antwortet nicht.' : 'Verbindung weg.');
      }
    } finally {
      // Nur der Besitzer gibt die Sperre frei (ein abgebrochener alter
      // Abruf darf einem frischen Poll nicht dazwischenfunken).
      if (owner === pollOwner) pollInFlight = false;
    }
  };
  tick(); pollTimer = setInterval(tick, 900);
}
let toastFinish = null; // Abschluss der gerade gezeigten Pille (für Ablösung)
function queueEvents(s) {
  let fresh = 0;
  for (const ev of (s.events || [])) if (!shownEvents.has(ev.id)) { shownEvents.add(ev.id); toastQueue.push(ev); fresh++; }
  if (!fresh) return;
  // Kommentator-Prinzip (Dennis): Eine neuere Meldung löst die alte
  // sofort ab – die laufende Pille wird stark verkürzt, statt dass sich
  // veraltete Ansagen in einer langen Schlange abarbeiten.
  if (toastBusy && toastFinish) { clearTimeout(toastTimer); toastTimer = setTimeout(toastFinish, 650); }
  // Schlange deckeln: älteste öffentliche Meldungen fallen raus, private
  // (seat) und gruppierte (Dieb/Klingentänzer) bleiben immer erhalten.
  while (toastQueue.length > 3) {
    const idx = toastQueue.findIndex(ev => ev.seat === null || ev.seat === undefined);
    if (idx < 0) break;
    toastQueue.splice(idx, 1);
  }
}
function freezeToast() {
  // Pause: laufende Ansage einfrieren und später von vorn zeigen
  if (currentToast) { toastQueue.unshift(currentToast); currentToast = null; }
  clearTimeout(toastTimer); toastBusy = false; toastFinish = null;
  $('#toast').classList.add('hidden');
}
function pumpToast() {
  if (toastBusy || !toastQueue.length) return;
  if (state && state.paused) return; // Ansagen laufen in der Pause nicht weiter
  const ev = toastQueue.shift(); toastBusy = true; currentToast = ev;
  const t = $('#toast');
  // Gespielte Karten werden nicht groß gezeigt – nur Text-Ansage.
  // Ausnahme Werwolf: die genommene Karte wird gezeigt (wird nicht ausgespielt).
  const show = () => {
    t.innerHTML = `${ev.showCard && ev.cardId ? `<img src="${cardImg(ev.cardId)}" alt="">` : ''}<div class="ttext">${esc(ev.text)}</div>`;
    t.classList.remove('hidden');
    toastTimer = setTimeout(done, (ev.duration || 5400) * ((state && state.announceFactor) || 1));
  };
  const done = () => { clearTimeout(toastTimer); t.classList.add('hidden'); toastBusy = false; currentToast = null; toastFinish = null; pumpToast(); };
  toastFinish = done;
  t.onclick = done;
  // Aktionskarte erst auf dem Tisch sehen lassen, dann kommt die Ansage.
  if (ev.delay) toastTimer = setTimeout(show, ev.delay * ((state && state.tempoFactor) || 1)); else show();
}
async function act(body) {
  const seq = ++pollSeq; // ältere Polling-Antworten danach verwerfen
  const actTable = tableId;
  try {
    const s = await post(`/api/tables/${actTable}/action`, { token, ...body });
    if (actTable !== tableId) return;
    // Server-Neustart: Version zurückgesprungen (s.version < lastVersion)
    // → der Server-Stand gilt, neu synchronisieren statt zu verwerfen.
    // Ansagen dabei nicht nachholen: gezeigte Ereignisse aus der
    // Antwort neu als bekannt markieren.
    if (s.version < lastVersion) { lastVersion = s.version; shownEvents = new Set((s.events || []).map(ev => ev.id)); }
    setConnLost(false);
    if (followRematch(s)) return; // Revanche startet – an den neuen Tisch wechseln
    noteSessionTable(actTable, s); // Tisch in dieser Sitzung bestätigt („bekannt vorhanden“)
    state = s; lastVersion = state.version; queueEvents(state);
    observeAudioState(state); observeFxState(state); observeFunnelState(state); if (state.paused) freezeToast(); render(); pumpToast();
  } catch (e) {
    if (actTable === tableId) {
      // Verbindungsfehler zeigt nur die Leiste (kein Doppel-Banner
      // über #err); echte Server-Fehler (mit Status) als Fehlertext.
      if (!e.status) setConnLost(true, e.timeout ? 'Server antwortet nicht.' : 'Verbindung weg.');
      else showErr(e);
    }
  }
}
// Spiel verlassen: Der Platz wird auch beim Server freigegeben
// (Lobby: Platz frei + Führungs-Nachfolge; laufendes Spiel: Bot
// übernimmt den Platz, der Aussteiger ist endgültig raus – kein
// Wiedereinstieg nach bewusstem Verlassen) – nicht nur lokal
// vergessen. Nur ein bewusstes Beenden löst das aus; App
// schließen/Handy sperren oder Verbindungsverlust behält den
// Platz (Wiedereinstieg über „Zurück ins Spiel“ bleibt dafür).
function leaveGame(ask = true) {
  const go = async () => {
    const lt = tableId, lk = token;
    if (lt && lk) {
      try { await post(`/api/tables/${lt}/action`, { token: lk, type: 'leave', profileId: myProfileId() }); } catch {}
    }
    clearInterval(pollTimer); pollTimer = null;
    clearSeat(tableId);
    tableId = null; token = null; state = null; lastVersion = -1; eventsReady = false;
    shownEvents.clear(); toastQueue = []; toastBusy = false; clearTimeout(toastTimer);
    audioPrev = null; audioPlayedKeys.clear(); fxPrev = null; fxPlayedKeys.clear(); fxSuckedTrickKey = null; clearCardFx();
    $('#toast').classList.add('hidden'); closeModal();
    history.replaceState({ shadowtrickGuard:true }, '', '/');
    home(); // Beenden führt ins Hauptmenü zurück (Intro nur beim ersten Laden)
  };
  if (!ask) return go();
  quitDialogAt = Date.now();
  modal(`<h3>Spiel wirklich beenden?</h3>
    <p>Du verlässt das Spiel. Läuft die Partie noch, übernimmt ein Bot deinen Platz – über „Zurück ins Spiel“ im Hauptmenü kannst du wieder einsteigen.</p>
    <button class="btn danger" id="quit-yes">Spiel beenden</button>
    <button class="btn secondary" onclick="closeModal()">Weiter spielen</button>`);
  $('#quit-yes').onclick = go;
}
function bindQuit() {
  const q = $('#quit'); if (q) q.onclick = () => leaveGame(true);
  const qh = $('#quit-home'); if (qh) qh.onclick = () => leaveGame(false);
}

// ---------- Ansichten ----------
function inviteLink() { return location.origin + '/?t=' + tableId; }
let qrShown = false; // QR erst auf Knopfdruck, sonst füllt er das ganze Bild
function shareBlock() {
  // Schlankes Einladen-Menü (Dennis): nur noch Link teilen, Link
  // kopieren und QR-Code – keine externen Kanal-Buttons mehr.
  const link = inviteLink();
  return `<div class="panel invite-panel"><h3 style="margin:2px 0;color:#d8b96a;font-size:16px">Mitspieler einladen</h3>
    <div class="share-row">
      <button id="share-native">Link teilen</button>
      <button id="copy-link">Link kopieren</button>
      <button id="qr-toggle" class="qr-toggle">${qrShown ? 'QR ausblenden' : 'QR-Code anzeigen'}</button>
    </div>
    <img id="qr" class="${qrShown ? '' : 'hidden'}" ${qrShown ? `src="/api/qr?text=${encodeURIComponent(link)}"` : ''} data-src="/api/qr?text=${encodeURIComponent(link)}" alt="QR-Code" onerror="this.style.display='none'">
    <div class="invite-link">${esc(link)}</div></div>`;
}
function bindShare() {
  const qt = $('#qr-toggle'), qr = $('#qr');
  if (qt && qr) qt.onclick = () => {
    qrShown = !qrShown;
    if (qrShown && !qr.src) qr.src = qr.dataset.src;
    qr.classList.toggle('hidden', !qrShown);
    qt.textContent = qrShown ? 'QR-Code ausblenden' : 'QR-Code anzeigen';
  };
  const cp = $('#copy-link'); if (cp) cp.onclick = async () => { await navigator.clipboard.writeText(inviteLink()); cp.textContent = 'Kopiert!'; };
  const nat = $('#share-native'); if (nat) nat.onclick = async () => {
    if (navigator.share) await navigator.share({ title:'Shadowtrick – Das dunkle Stichspiel', text:'Spiel mit mir Shadowtrick!', url:inviteLink() }).catch(()=>{});
    else { await navigator.clipboard.writeText(inviteLink()); nat.textContent = 'Link kopiert!'; }
  };
}
function trickFraction(p) {
  if (!p || p.bid === null || p.bid === undefined || p.tricks === null || p.tricks === undefined) {
    // Noch keine Ansage (oder Ansage/Stichzahl geheim): keine Anzeige.
    // Im Schweigegelübde bleiben auch fremde Stichzahlen geheim
    // (Dennis) – der Server liefert sie für Mitspieler gar nicht erst
    // aus (tricks: null), die eigene Stichzahl läuft normal unten.
    return '';
  }
  // Kompakte Bruch-Anzeige statt Punkte-Reihe (Dennis): gemachte /
  // angesagte Stiche, z. B. „0/2“. Gelb, solange die Ansage noch
  // nicht voll ist; Grün bei genau voller Ansage; Rot bei zu vielen.
  const cls = p.tricks < p.bid ? 'under' : p.tricks === p.bid ? 'exact' : 'over';
  return `<span class="trick-fraction ${cls}" title="Stiche: ${p.tricks} von ${p.bid} angesagt">${p.tricks}/${p.bid}</span>`;
}
function isLeaderSeat(seat) {
  // Ausspieler des aktuellen Stichs; in Trumpfwahl/Ansage ist das zugleich
  // der Rundenstarter. Am Runden-/Spielende gibt es noch keinen nächsten
  // Ausspieler, deshalb dort kein Symbol (Krone zeigt den Stich-Gewinner).
  return state.leader === seat && !['lobby','roundEnd','gameEnd'].includes(state.phase);
}
// Titel + Name + Level vollständig zeigen: Schrift wird stufenweise
// kleiner und darf umbrechen, statt mit „...“ abzuschneiden. Die
// Namensfläche in der Box hat eine FESTE Höhe von zwei Zeilen – die
// Stufen (bis name-xxlong für Titel + langer Name) sind so gewählt,
// dass auch „Schattenwanderer Dennis · Lv. 1“ sauber in zwei Zeilen
// passt und die Box nie höher wird als die anderen (Dennis-Befund:
// eigene Box durch dreizeiligen Namen gesprengt).
function badgeNameClass(name) {
  const len = String(name || '').length;
  return len <= 14 ? 'name-short' : len <= 21 ? 'name-medium'
    : len <= 29 ? 'name-long' : len <= 44 ? 'name-xlong' : 'name-xxlong';
}
function badge(p) {
  const latestEmote = [...(state.emotes||[])].reverse().find(e=>e.seat===p.seat && Date.now()-e.at<6000);
  const turn = state.current === p.seat && ['bidding','playing'].includes(state.phase);
  const leader = isLeaderSeat(p.seat);
  // BOT/GAST steht in der Ansage-Zeile, damit das Badge kompakt bleibt;
  // SPIELT AUS/GEBER bekommen ihre eigene, gut sichtbare Zeile.
  const chips = [
    leader ? `<span class="chip leader-chip" title="${p.seat===state.mySeat ? 'Du spielst aus' : esc(displayName(p)) + ' spielt aus'}">▶ SPIELT AUS</span>` : '',
    state.dealer===p.seat ? '<span class="chip">🂠 GEBER</span>' : '',
  ].join('');
  const identityChip = p.isBot && !p.aiResident ? '<span class="chip">BOT</span>' : guestChip(p);
  return `<div class="badge ${turn?'turn':''} ${leader?'leader':''} ${leader && p.seat===state.mySeat?'own-leader':''}">
    ${playerAvatarHtml(p,'small')}
    <div class="bname ${badgeNameClass(displayName(p))}"><span class="bname-text" title="${esc(displayName(p))}">${softHyphenHtml(displayName(p))}</span></div>
    <div class="bbid"><span class="bbid-text">${p.bid!==null ? 'Ansage '+p.bid
      : p.bidDone ? (state.bidMode==='geheim' ? 'Ansage geheim' : 'Ansage ✓')
      : 'Ansage –'}</span>${trickFraction(p)}${identityChip}<span class="bscore" title="Punkte">${p.score} Pkt</span></div>
    <div class="bchips">${chips}</div>
    ${latestEmote ? `<div class="emote-bubble">${latestEmote.icon} ${esc(latestEmote.text)}</div>` : ''}
  </div>`;
}
function playerBox(p) { // Lobby-Kacheln
  return `<div class="player">${p.claimed ? playerAvatarHtml(p,'lobby') : ''}
    <div class="pname ${badgeNameClass(displayName(p))}">${nameSpanHtml(displayName(p))}${p.isBot && !p.aiResident?' <span class="chip">BOT</span>':(guestChip(p)?' '+guestChip(p):'')}${state && state.phase==='lobby' && p.claimed && (!p.isBot || p.aiResident) && p.seat===(state.hostSeat ?? 0)?' <span class="chip">⭐ Gastgeber</span>':''}${state && state.phase==='lobby' && p.claimed && p.seat!==(state.hostSeat ?? 0) ? ((p.isBot || p.ready) ? ' <span class="chip ready-chip">✓ Bereit</span>' : ' <span class="chip notready-chip">Nicht bereit</span>') : ''}</div>
    <div class="pbid">${p.claimed ? (p.isGuest ? 'Gast · ohne EP/Punkte' : (p.isBot && !p.aiResident) ? 'Bot' : (p.ladderPoints ?? 20) + ' Punkte' + (p.league ? ' · ' + p.league.icon + ' ' + p.league.label : '')) : 'frei – Bot füllt auf'}</div></div>`;
}
// ---------- Tutorial-Einblendungen ----------
// Kleine Erklärungen, jede einmal pro Tutorial, wegklickbar.
const tutorialSeen = new Set();
let tutorialTableId = null;
function tutorialTip() {
  if (!state || !state.tutorial) return null;
  if (tutorialTableId !== state.id) { tutorialSeen.clear(); tutorialTableId = state.id; }
  if (state.tutorialSpecial) {
    // Im Sonderkarten-Tutorial erklären die Erklär-Pausen (tutInfo) die
    // Karten – hier nur Willkommen und Abschluss als kleine Einblendung.
    const specTips = [
      ['spec-welcome', state.round === 1 && state.phase === 'bidding',
        '🎓 Willkommen im Sonderkarten-Tutorial! 3 Runden – es geht mit 5 Karten los, dann 6 und 7. Über die Runden kommen alle 12 Sonderkarten dran, und immer wenn eine gespielt wird, stoppt das Spiel kurz und erklärt sie dir.'],
      ['spec-done', state.phase === 'gameEnd',
        '🎓 Sonderkarten-Tutorial geschafft! Du hast alle 12 Sonderkarten in Aktion gesehen. Im Großen Ritual kommen sie alle vor – viel Spaß im echten Spiel!'],
    ];
    for (const [key, cond, text] of specTips) if (cond && !tutorialSeen.has(key)) return { key, text };
    return null;
  }
  const me = state.players[state.mySeat];
  const trickCards = (state.trick || []).map(x => CARDS[x.cardId]);
  const tips = [
    ['welcome', state.round === 1 && state.phase === 'bidding',
      '🎓 Willkommen im Tutorial! 4 Spieler, 3 Runden, die Bots spielen auf der Stufe Lehrling und lassen sich Zeit. In Runde 1 ist deine Karte verdeckt – du siehst nur die Karten der anderen.'],
    ['bid', state.phase === 'bidding' && !me.bidDone,
      '🎓 Ansage: Wie viele Stiche machst du diese Runde? Genau richtig gibt 20 Punkte plus 10 pro Stich, daneben kostet 10 pro Stich Abweichung.'],
    ['plusminus', state.phase === 'bidding' && state.forbiddenBid !== null && state.forbiddenBid !== undefined,
      '🎓 Kein Gleichstand: Die Ansagen dürfen nicht genau auf die Stichzahl aufgehen – die ausgegraute Zahl ist für dich verboten.'],
    ['trump', state.round >= 2 && state.phase === 'bidding',
      state.trump ? `🎓 Trumpf ist ${SUIT_LABEL[state.trump]} (Karte oben). Trumpf schlägt jede andere Farbe.`
        : '🎓 Diese Runde gibt es keinen Trumpf – die höchste Karte der aufgespielten Farbe gewinnt.'],
    ['follow', state.phase === 'playing' && state.current === state.mySeat && state.trick.length > 0,
      '🎓 Farbzwang: Du musst die aufgespielte Farbe bedienen, wenn du sie hast. Magier, Gaukler und Sonderkarten darfst du immer spielen.'],
    ['magier', trickCards.some(c => c && (c.kind === 'zauberer' || c.kind === 'narr')),
      '🎓 Magier schlägt fast alles (erster Magier gewinnt), Gaukler verliert fast immer – außer alle spielen Gaukler, dann gewinnt der erste.'],
    ['winner', state.phase === 'trickEnd',
      '🎓 Stich fertig: Die Krone zeigt den Gewinner – er spielt den nächsten Stich aus (goldenes „SPIELT AUS“-Badge).'],
    ['score', state.phase === 'roundEnd',
      '🎓 Rundenende: Punkte gibt es für die exakte Ansage. Grün ist plus, rot ist minus. Weiter geht es mit einer Karte mehr.'],
    ['done', state.phase === 'gameEnd',
      '🎓 Tutorial geschafft! Jetzt kennst du Ansagen, Trumpf, Farbzwang und Punkte. Im Hauptmenü wartet das echte Spiel – viel Spaß!'],
  ];
  for (const [key, cond, text] of tips) {
    if (cond && !tutorialSeen.has(key)) return { key, text };
  }
  return null;
}
function showTutorialTip() {
  const old = $('#tutorial-tip');
  if (old) old.remove();
  const tip = tutorialTip();
  if (!tip) return;
  const el = document.createElement('div');
  el.id = 'tutorial-tip';
  el.innerHTML = `<div class="tutorial-text">${esc(tip.text)}</div>
    <button type="button" class="btn slim" id="tutorial-ok">Verstanden</button>`;
  document.body.appendChild(el);
  $('#tutorial-ok').onclick = () => { tutorialSeen.add(tip.key); el.remove(); showTutorialTip(); };
}
// ---------- Sonderkarten-Tutorial: Erklär-Overlay ----------
// Der Server hält das Spiel in der Phase „tutInfo“ an, sobald irgendwer
// eine Sonderkarte spielt (Mondbestie: beim Tausch vor der Ansage).
// Dieses Overlay erklärt die Karte kurz in Spielersprache; erst der
// „Verstanden“-Knopf (Aktion tutAck) lässt das Spiel weiterlaufen.
// Ein Text je Sonderkarte, an den Formulierungen der Anleitung
// orientiert; dynamische Zusätze (ausgerufene Farbe, gewählte Gestalt,
// ausgelöschte Karten) kommen aus dem aktuellen Stich dazu.
const SPECIAL_TUT_INFO = {
  drache: 'Die stärkste Karte im Spiel: Der Weltenfresser schlägt Magier und alles andere. Seine einzige Schwachstelle ist das Irrlicht – liegt es im selben Stich, gewinnt ausgerechnet das Irrlicht.',
  fee: 'Die schwächste Karte im Spiel, noch unter dem Gaukler: Das Irrlicht verliert gegen alles – außer gegen den Weltenfresser. Treffen beide aufeinander, gewinnt das Irrlicht den Stich.',
  bombe: 'Der Riss reißt den Stich ins Nichts: Niemand bekommt ihn gutgeschrieben. Ausspielen darf danach der Spieler, der den Stich ohne den Riss gewonnen hätte. Im Stich mit dem Riss gelten keine Sonderkarten-Effekte.',
  werwolf: 'Die Mondbestie wirkt, bevor angesagt wird: Ihr Besitzer tauscht sie gegen die aufgedeckte Trumpfkarte ein und nimmt sie auf die Hand. Dafür bestimmt er die Trumpffarbe dieser Runde – „kein Trumpf“ geht auch.',
  jongleur: 'Der Klingentänzer ist eine Zahlenkarte mit gebrochenem Wert: 7½ schlägt die 7 und verliert gegen die 8. Beim Ausspielen wird seine Farbe ausgerufen. Nach diesem Stich gibt jeder Spieler eine Karte verdeckt an den linken Nachbarn weiter.',
  wolke: 'Der Sturmwirbel ist eine gebrochene Zahlenkarte: 9½ in der Farbe, die beim Ausspielen ausgerufen wird. Wer diesen Stich gewinnt, muss danach seine Ansage um 1 verschieben – rauf oder runter entscheidet der Gewinner selbst.',
  gestaltenwandler: 'Zwei Gestalten, eine Karte: Beim Ausspielen wird entschieden, ob der Doppelgänger als Magier oder als Gaukler zählt – und genau so spielt er dann auch.',
  bannkreis: 'Der Bannkreis zählt als 3 in Trumpf – und löscht alle anderen Sonderkarten in diesem Stich aus – auch Magier, Umkehr und Farbwechsel. Deren Wirkungen entfallen.',
  umkehr: 'Die Umkehr stellt die Rangfolge auf den Kopf: Der erste Gaukler im Stich gewinnt alles – Weltenfresser, Magier, einfach alles. Liegt gar kein Gaukler im Stich, verliert die Umkehr gegen alles.',
  farbwechsel: 'Der Farbwechsel ernennt eine neue Trumpffarbe – nur die gerade gültige ist gesperrt. Der Wechsel gilt sofort, auch für Karten, die schon im Stich liegen, und bleibt für den Rest der Runde. Der Farbwechsel selbst kämpft wie ein Gaukler.',
  nebel: 'Der Stich bleibt im Nebel liegen – vorerst bekommt ihn niemand. Wer den nächsten Stich gewinnt, nimmt den Nebel-Stich gleich mit. Endet die Runde vorher, verfällt er.',
  dieb: 'Der Dieb zählt als 7 in Trumpf. Jetzt tauscht sein Spieler verdeckt eine eigene Karte gegen eine Karte eines Mitspielers: Er wählt, wen er bestiehlt und was er abgibt – was er bekommt, bleibt Zufall. Die anderen sehen nur, dass getauscht wird.',
  fluchweberin: 'Die Fluchweberin verflucht ihren Stich: Die niedrigste Zahlenkarte gewinnt ihn. Klingentänzer, Sturmwirbel, Bannkreis, Dieb und Bluttrinker zählen dabei mit ihrem Wert als Zahlenkarten. Magier und Weltenfresser lässt der Fluch kalt – sie gewinnen wie immer. Liegt gar keine Zahlenkarte im Stich, kassiert die Fluchweberin selbst.',
  bluttrinker: 'Der Bluttrinker zählt als 8 in Trumpf – ohne Trumpf als 8 in der aufgespielten Farbe. Gewinnt jemand anderes den Stich, saugt er ihm einen Stich ab und bekommt ihn selbst gutgeschrieben – aber nur, wenn der Gewinner schon einen Stich hat. Ist der gewonnene Stich sein erster, passiert nichts.',
};
function specialInfoText(p) {
  let text = SPECIAL_TUT_INFO[p.special] || '';
  const play = (state.trick || []).find(x => x.seat === p.seat && CARDS[x.cardId] && CARDS[x.cardId].special === p.special);
  if (play && (p.special === 'jongleur' || p.special === 'wolke') && play.choice)
    text += ` Ausgerufen wurde ${SUIT_LABEL[play.choice]}.`;
  if (play && p.special === 'gestaltenwandler')
    text += play.choice === 'zauberer' ? ' Er wurde als Magier gespielt.' : ' Er wurde als Gaukler gespielt.';
  if (p.special === 'farbwechsel' && state.trump)
    text += ` Neue Trumpffarbe ist jetzt ${SUIT_LABEL[state.trump]}.`;
  if (play && p.special === 'bannkreis') {
    const dead = (state.trick || []).filter(x => x !== play
      && (CARDS[x.cardId].kind === 'special' || CARDS[x.cardId].kind === 'zauberer')).map(x => CARDS[x.cardId].name);
    if (dead.length) text += ` In diesem Stich löscht er aus: ${dead.join(', ')}.`;
  }
  return text;
}
let specialInfoSeq = null;
function showSpecialInfoOverlay() {
  const p = state && state.tutorialSpecial && state.phase === 'tutInfo' ? state.pending : null;
  const old = $('#special-info');
  if (!p || !p.special) { if (old) old.remove(); specialInfoSeq = null; return; }
  if (old && specialInfoSeq === p.infoSeq) return; // schon offen – nicht bei jedem Poll neu aufbauen
  if (old) old.remove();
  specialInfoSeq = p.infoSeq;
  const el = document.createElement('div');
  el.id = 'special-info';
  const who = p.seat === state.mySeat ? 'Du spielst diese Karte:' : `${displayName(state.players[p.seat])} spielt diese Karte:`;
  el.innerHTML = `<div class="special-info-card">
    <img src="${cardImg(p.infoCard)}" alt="">
    <div class="special-info-title">${esc(SPECIAL_LABEL[p.special] || 'Sonderkarte')}</div>
    <div class="special-info-who">${esc(who)}</div>
    <div class="tutorial-text">${esc(specialInfoText(p))}</div>
    <button type="button" class="btn slim" id="special-info-ok">Verstanden</button></div>`;
  document.body.appendChild(el);
  $('#special-info-ok').onclick = () => { specialInfoSeq = null; el.remove(); act({ type:'tutAck' }); };
}
function render() {
  if (!state) return;
  if (state.mySeat === null) return renderJoin();
  if (state.phase === 'lobby') return renderLobby();
  renderGame();
}
function renderJoin() {
  app.className = 'home'; document.body.className = 'menu-bg';
  applyReduceMotion();
  const seats = state.players.map(p => displayName(p)).join(' · ');
  app.innerHTML = `${bannerHtml(true, `${state.playerCount} Spieler, ${state.totalRounds} Runden<br>${esc(modeText(state))}<br>Im Spiel: ${esc(seats)}`)}
    <div class="panel menu-panel">${identityFieldHtml()}
      <button class="btn" id="join">Spiel beitreten</button>
      <div class="err" id="err"></div></div>
    <button class="btn secondary menu-rules" id="rules">📖 Regeln</button>
    <button class="btn secondary quit-btn" id="quit-home">✕ Zurück zum Hauptmenü</button>`;
  $('#rules').onclick = showRules; bindQuit(); bindIdentityField();
  $('#join').onclick = async () => {
    try {
      const ident = identityFromField();
      const d = await post(`/api/tables/${tableId}/join`, { name: ident.name, profile: ident.profile });
      token = d.token; saveSeat(tableId, token);
      reportFunnel('lobby-joined'); // Statistik-Trichter: Lobby beigetreten
      lastVersion = -1; eventsReady = false; startPolling();
    } catch (e) { showErr(e); }
  };
  enterScreen('join');
}
function renderLobby() {
  app.className = 'home'; document.body.className = 'menu-bg';
  applyReduceMotion();
  const humans = state.players.filter(p=>p.claimed && !p.isBot).length;
  // Bereit-System (Dennis): Der Gastgeber startet per Knopf, sobald
  // alle menschlichen Gäste bereit sind (Knopf bis dahin gesperrt +
  // Hinweis, auf wen gewartet wird). Gäste haben einen Bereit-
  // Umschalter. Sobald alle Gäste bereit sind, läuft zusätzlich der
  // serverseitige Start-Countdown (für alle sichtbar) und die
  // Partie startet nach Ablauf von selbst – auch beim Bewohner-
  // Gastgeber.
  const hostSeat = state.hostSeat ?? 0;
  const isHost = state.mySeat === hostSeat;
  const meP = state.players[state.mySeat];
  const notReadyGuests = state.players.filter(p => p.claimed && !p.isBot && p.seat !== hostSeat && !p.ready);
  const allGuestsReady = notReadyGuests.length === 0;
  const hostIsResident = !!(state.players[hostSeat] && state.players[hostSeat].aiResident);
  const waitingNames = notReadyGuests.map(p => esc(displayName(p))).join(', ');
  app.innerHTML = `${bannerHtml(true, `${humans} von ${state.playerCount} Plätzen mit Menschen besetzt · ${state.totalRounds} Runden<br>${esc(modeText(state))}`)}
    <div class="players">${state.players.map(playerBox).join('')}</div>
    ${shareBlock()}
    ${state.startCountdown ? `<div class="start-countdown" id="start-countdown" data-deadline="${state.startCountdown.endsAt}">🎮 Spiel startet in ${state.startCountdown.seconds} s …</div>` : ''}
    ${hasProfile() ? `<div class="panel lobby-invite-panel">
      <h3 class="menu-subheading">${ICONS.friends} Freunde einladen</h3>
      <div id="lobby-invite-list"><div class="hint">Lade Freunde …</div></div>
    </div>` : ''}
    ${isHost
      ? `<button class="btn" id="start" ${allGuestsReady ? '' : 'disabled'}>Spiel starten (Bots füllen auf)</button>
         ${allGuestsReady ? '' : `<div class="status">Warte auf Bereit von: ${waitingNames}</div>`}`
      : `${meP && !meP.isBot ? `<button class="btn ${meP.ready ? '' : 'secondary'}" id="ready">${meP.ready ? '✓ Bereit' : 'Bereit'}</button>` : ''}
         <div class="status">${allGuestsReady
           ? (hostIsResident ? 'Alle bereit – der Gastgeber startet gleich …' : 'Alle bereit – warte, bis der Gastgeber startet …')
           : `Warte auf Bereit von: ${waitingNames}`}</div>`}
    <button class="btn secondary" id="lobby-back">← Zurück</button>
    <button class="btn secondary quit-btn" id="quit">✕ Spiel verlassen</button>
    <div class="err" id="err"></div>`;
  bindShare(); bindQuit();
  // „← Zurück“ geht nur EINEN Schritt zurück in die Setup-Ansicht
  // (Dennis) – OHNE Beenden-Dialog und OHNE den Tisch zu verlassen:
  // Die Lobby bleibt serverseitig bestehen, der Platz bleibt besetzt
  // und ist über „Zurück ins Spiel“ wieder erreichbar. Richtiges
  // Verlassen läuft nur über „✕ Spiel verlassen“ hier am Tisch.
  // setupMenu stoppt das Tisch-Polling, damit die Lobby-Ansicht die
  // Setup-Ansicht nicht wieder übermalt.
  const lb = $('#lobby-back'); if (lb) lb.onclick = () => setupMenu();
  if (hasProfile()) loadLobbyInviteFriends();
  const st = $('#start'); if (st) st.onclick = () => act({ type:'start' });
  const rd = $('#ready'); if (rd) rd.onclick = () => act({ type:'ready', ready: !(meP && meP.ready) });
  enterScreen('lobby');
}
// Freunde direkt in der Spiel-Lobby einladen (nicht nur übers
// Freunde-Menü): Liste meiner Freunde, Einladung geht an DIESEN Tisch.
async function loadLobbyInviteFriends() {
  const box = $('#lobby-invite-list');
  if (!box || !hasProfile()) return;
  try {
    const prof = getProfile();
    const data = await api('/api/friends?profileId=' + encodeURIComponent(prof.id));
    if (!$('#lobby-invite-list')) return;
    const friends = data.friends || [];
    box.innerHTML = friends.length ? friends.map(p => `
      <div class="friend-row">${avatarHtml(p.avatar,p.color,'small',p.avatarImg)}
        <span class="friend-name"><span class="online-dot ${p.online?'on':''}"></span><b>${esc(displayName(p))}</b>
        <br><small>${playerStatusText(p)}</small></span>
        <button class="btn slim" data-lobby2-invite="${esc(p.id)}">Einladen</button>
      </div>`).join('')
      : '<div class="hint">Noch keine Freunde – im Sozialmenü kannst du Freundschaftsanfragen schicken.</div>';
    box.querySelectorAll('[data-lobby2-invite]').forEach(b => b.onclick = async () => {
      try {
        await post('/api/friends', { profile:prof, friendId:b.dataset.lobby2Invite, action:'invite', tableId });
        b.textContent = '✓ Eingeladen'; b.disabled = true;
      } catch (e) { showErr(e); }
    });
  } catch { if (box) box.innerHTML = '<div class="err">Freunde gerade nicht erreichbar.</div>'; }
}
// Trumpfwahl: Grund anzeigen, damit klar ist, WARUM jemand die Farbe
// bestimmen darf (Dennis fragte genau das bei aufgedecktem Magier).
// Hausregel: Geber-Wahl nur bei Wolke/Jongleur, Werwolf-Spieler wählt
// selbst (auch kein Trumpf), sonst gibt es gar keine Wahl.
function trumpChoiceCardId() {
  if (state.phase !== 'trumpChoice') return state.trumpCard;
  if (state.pending && state.pending.reason === 'werwolf') return 'sonder-werwolf';
  return state.trumpCard;
}
function trumpChoiceText() {
  const seat = state.pending.seat, me = state.mySeat;
  const name = displayName(state.players[seat]);
  if (state.pending.reason === 'werwolf')
    return seat === me ? 'Du hast die Mondbestie – du bestimmst den Trumpf.'
      : `${name} hat die Mondbestie – Trumpfwahl läuft.`;
  return seat === me ? 'Du bestimmst den Trumpf.' : `${name} bestimmt den Trumpf.`;
}
function statusText() {
  // Kommentator-Stil (Dennis): Die Zeile zeigt immer nur kurz und
  // knackig, was GERADE geschieht – ein einziges aktuelles Ereignis,
  // keine Verkettung veralteter Meldungen mit „·“ mehr.
  if (state.paused) return state.pausedBy === state.mySeat
    ? '⏸ Pause. Nur du kannst fortsetzen.'
    : `⏸ Pause. Nur ${state.pausedBy !== null && state.players[state.pausedBy] ? displayName(state.players[state.pausedBy]) : 'der Pausierer'} kann fortsetzen.`;
  const me = state.mySeat, cur = state.players[state.current];
  switch (state.phase) {
    case 'trumpChoice': return trumpChoiceText();
    case 'bidding': {
      if (state.bidMode && state.bidMode !== 'offen') {
        const mine = state.players[me];
        if (!mine.bidDone) return state.bidMode === 'geheim' ? 'Du sagst geheim an.' : 'Du sagst verdeckt an.';
        const waiting = state.players.filter(p=>!p.bidDone).map(p=>displayName(p));
        return waiting.length ? `${waiting.join(', ')} sagt noch an.` : 'Alle haben angesagt.';
      }
      return state.current===me ? 'Du sagst an.' : `${displayName(cur)} sagt an.`;
    }
    case 'playing': {
      if (state.current===me)
        return state.leader===me ? 'Du spielst aus.' : 'Du bist dran.';
      return state.current===state.leader ? `${displayName(cur)} spielt aus.` : `${displayName(cur)} legt.`;
    }
    case 'tutInfo': return 'Sonderkarte! Kurze Erklärung – mit „Verstanden“ geht es weiter.';
    case 'diebChoice': return state.pending.seat===me ? 'Dieb! Mit wem tauschst du?' : `${displayName(state.players[state.pending.seat])} tauscht eine Karte.`;
    case 'wolkeChoice': return state.pending.seat===me ? 'Sturmwirbel! Du musst deine Ansage um 1 ändern.' : `${displayName(state.players[state.pending.seat])} ändert die Ansage um 1.`;
    case 'jongleurPass': return 'Klingentänzer! Alle geben eine Karte nach links.';
    case 'trickPause': return 'Stich ist durch.';
    case 'trickEnd': {
      const w = state.lastTrick && state.players[state.lastTrick.winner];
      if (!w) return 'Stich ist durch.';
      return state.lastTrick.winner===me ? 'Du holst den Stich.' : `${displayName(w)} holt den Stich.`;
    }
    case 'roundEnd': return `Runde ${state.round} ist durch.`;
    case 'gameEnd': return 'Spiel vorbei!';
    default: return '';
  }
}
// Sitzpositionen der Spieler-BOXEN relativ zum eigenen Platz
// (0 = ich, unten). [x%, y%, Seite] – nur noch die Boxen (Name, Ansage,
// Punkte): Sie sitzen an der Tischkante und bleiben immer vollständig
// sichtbar. Die gespielten Karten liegen getrennt davon auf einem
// eigenen Ring um die Tischmitte (RING unten), damit sich Karten und
// Boxen nie mehr überdecken (Dennis: „alles ragt ineinander rein“).
const SEATS = {
  // Gerades Raster (Dennis): Die Boxen stehen in festen Spalten und
  // Reihen – Spalten vertikal bündig, Reihen horizontal auf einer
  // Ebene, kein Versatz: 3 Spieler: oben Mitte + unten zwei Ecken;
  // 4 Spieler: 2×2 (oben zwei, unten zwei); 5 Spieler: oben zwei,
  // Mitte zwei (links/rechts exakt gleich hoch), unten eigene Box
  // in der Mitte; 6 Spieler: zwei Reihen à drei Boxen (oben drei am
  // Rand, unten drei, eigene Box unten Mitte – nach Dennis'
  // freigegebenem Mockup). Alle Boxen einer Spielerzahl sind
  // gleich groß (CSS). Die Seiten-Sitze der Mittelreihe (5 Spieler)
  // sind im Anker so versetzt, dass ihre Box-Kanten trotz der
  // seitlichen Verankerung (translate) exakt in der Spalte der
  // Eck-Boxen liegen. Geometrie per Layout-Test geprüft
  // (test/layout.test.js).
  3: { 0:[22,100,'bottom'], 1:[50,0,'top'], 2:[78,100,'bottom'] },
  4: { 0:[20,100,'bottom'], 1:[20,0,'top'], 2:[80,0,'top'], 3:[80,100,'bottom'] },
  5: { 0:[50,100,'bottom'], 1:[16.6,50,'left'], 2:[22,0,'top'], 3:[78,0,'top'], 4:[83.4,50,'right'] },
  // 6 Spieler: NEUE Anordnung nach Dennis' freigegebenem Mockup
  // (31.12.): oben am Rand EINE Reihe mit drei Boxen nebeneinander,
  // unten eine Reihe mit drei Boxen (die eigene Box unten in der
  // Mitte) – keine Mittel-Sitze mehr. Die Boxen sind kleiner als
  // die alten 140-px-Boxen (min(120px,32.8%), siehe CSS), alle exakt
  // gleich groß, die Spalten-Anker (17/50/83) teilen den Tisch in
  // drei gleich breite Spalten. Sitzfolge wie bisher im Uhrzeigersinn
  // um den Tisch: ich (unten Mitte) → unten links → oben links →
  // oben Mitte → oben rechts → unten rechts. Geometrie per
  // Layout-Test geprüft (test/layout.test.js).
  6: { 0:[50,100,'bottom'], 1:[17,100,'bottom'], 2:[17,0,'top'], 3:[50,0,'top'], 4:[83,0,'top'], 5:[83,100,'bottom'] },
};
// Ring-Positionen der Karten auf dem Tisch (Mittelpunkte, % der
// Tischfläche) – gespielte Karten und in Runde 1 die verdeckten
// Karten. Für jede Spielerzahl so gelegt, dass sich Karten weder
// untereinander noch mit den Boxen überlappen – geprüft per
// Layout-Test (test/layout.test.js) für schmale + normale Tische.
const RING = {
  // Karten-Raster passend zu den Boxen (Dennis): zwei gerade
  // Karten-Reihen – die obere Reihe (y=30/31) für die Boxen der
  // oberen Tischreihe, die untere Reihe (y=69/70) für alle übrigen
  // Boxen. Jede Karte liegt auf der zur Tischmitte zeigenden Seite
  // ihrer Box im immer gleichen Verhältnis: obere Box → Karte
  // darunter, Mittel-Box → Karte darunter, untere Box → Karte
  // darüber; innerhalb einer Reihe sind die Karten links/rechts
  // gespiegelt. Geometrie per Layout-Test geprüft
  // (test/layout.test.js).
  3: { 0:[30,69], 1:[50,31], 2:[70,69] },
  4: { 0:[30,69], 1:[30,31], 2:[70,31], 3:[70,69] },
  // 5 Spieler: Karten der oberen Boxen stehen jetzt in deren Spalte
  // (29/71 statt 33/67) und die untere Reihe liegt einen Tick tiefer
  // (71), damit die Mittel-Boxen trotz fester Boxhöhe (62 px) frei
  // bleiben – Zuordnung Box ↔ Karte ist damit eindeutig.
  5: { 0:[50,71], 1:[16,71], 2:[29,29], 3:[71,29], 4:[84,71] },
  // 6 Spieler (Mockup-Anordnung): Jede Karte steht exakt in der
  // Spalte ihrer Box (x = Box-Anker 17/50/83) – die Karten der
  // oberen Reihe (rel2/3/4) direkt UNTER ihren Boxen (obere
  // Karten-Reihe, y=29), die Karten der unteren Reihe (rel0/1/5)
  // direkt ÜBER ihren Boxen (untere Karten-Reihe, y=71). Zwei
  // saubere Reihen in der Tischmitte, Zuordnung auf einen Blick.
  6: { 0:[50,71], 1:[17,71], 2:[17,29], 3:[50,29], 4:[83,29], 5:[83,71] },
};
function renderGame() {
  app.className = 'game'; document.body.className = '';
  applyReduceMotion();
  // Tages-Challenge abgeschlossen → offene-Challenge-Badge abbauen.
  if (state.daily && state.phase === 'gameEnd' && state.dailyAward) markDailyDone(state.dailyDate);
  // Neue Erfolge direkt einmal als Overlay zeigen (Dennis) – gezeigt
  // wird nur, was der Server noch als ungesehen führt (Schnittmenge
  // mit newUnlocks): Was das Hauptmenü-Overlay schon gezeigt hat oder
  // was nach einem Neustart auf diesem Spielende-Bildschirm erneut
  // ankäme, taucht hier nicht noch einmal auf.
  if (state.phase === 'gameEnd' && state.achievementAward && hasProfile()) {
    const ids = [...new Set((state.achievementAward || []).filter(a => a.seat === state.mySeat).flatMap(a => a.unlocked || []))];
    const key = tableId + ':' + ids.join(',');
    if (ids.length && unlockShownGameKey !== key) {
      unlockShownGameKey = key;
      api('/api/achievements?profileId=' + encodeURIComponent(getProfile().id)).then(data => {
        const items = (data.newUnlocks || []).filter(a => ids.includes(a.id));
        presentUnlockItems(items, '✨ Neuer Erfolg freigeschaltet!');
      }).catch(() => {});
    }
  }
  // Weitergabe-Auswahl nur in den Auswahl-Phasen behalten.
  if (state.phase !== 'jongleurPass' && state.phase !== 'diebChoice') giveSelection = null;
  if (state.phase !== 'diebChoice') diebTarget = null;
  const me = state.players[state.mySeat];
  const n = state.playerCount;
  const bidsSum = state.players.reduce((s,p)=>s+(p.bid||0),0);
  const bidsDone = state.players.filter(p=>p.bidDone).length;
  // Obere Leiste: Runde + Ansagen-Summe groß und klar. Summe nur zeigen,
  // wenn die Regeln sie hergeben (verdeckt erst nach dem Aufdecken, geheim
  // erst am Rundenende – vorher nur eigene Ansage bzw. Abgabe-Zähler).
  const tricksThisRound = state.cardsThisRound || state.round;
  const allBid = bidsDone >= state.playerCount;
  const bidsRevealed = ['roundEnd','gameEnd'].includes(state.phase);
  const bidDiff = bidsSum - tricksThisRound;
  let ansagenMain, ansagenSub, ansagenClass = '';
  if (state.bidMode === 'geheim' && !bidsRevealed) {
    ansagenMain = 'geheim';
    ansagenSub = me.bidDone ? `Deine Ansage: ${me.bid}` : 'noch nicht angesagt';
  } else if (state.bidMode === 'verdeckt' && state.phase === 'bidding') {
    ansagenMain = `${bidsDone} von ${state.playerCount}`;
    ansagenSub = 'verdeckt abgegeben';
  } else {
    ansagenMain = bidsDone ? `${bidsSum} von ${tricksThisRound}` : `– von ${tricksThisRound}`;
    if (allBid && bidDiff > 0) { ansagenClass = 'over'; ansagenSub = `▲ ${bidDiff} zu viel`; }
    else if (allBid && bidDiff < 0) { ansagenClass = 'under'; ansagenSub = `▼ ${-bidDiff} zu wenig`; }
    else if (allBid) { ansagenClass = 'exact'; ansagenSub = 'genau aufgegangen'; }
    else if (bidDiff > 0) { ansagenClass = 'over'; ansagenSub = `▲ schon ${bidDiff} zu viel`; }
    else ansagenSub = `${bidsDone} von ${state.playerCount} angesagt`;
  }
  const forehead = (state.cardsThisRound || state.round)===1 && !state.trumpFirstRound && ['bidding','trumpChoice'].includes(state.phase);
  const playOf = seat => state.trick.find(x => x.seat === seat);
  // Eingesaugter Stich (Riss) bleibt abgeräumt: Genau der als
  // abgeräumt markierte Stich wird nicht mehr als Tisch-Karten
  // gezeichnet – auch wenn der Server-State ihn noch enthält. Ein
  // neuer Stich (anderer Schlüssel) hebt die Markierung auf und
  // rendert normal.
  const curTrickKey = trickRenderKey(state);
  if (curTrickKey && fxSuckedTrickKey && curTrickKey !== fxSuckedTrickKey) fxSuckedTrickKey = null;
  const trickSucked = !!(curTrickKey && fxSuckedTrickKey && curTrickKey === fxSuckedTrickKey);
  // Bei der Trumpfwahl die auslösende Karte größer + mit Namen zeigen,
  // statt nur „Kein Trumpf“ neben einem Mini-Bild.
  const choosing = state.phase === 'trumpChoice';
  const trumpDisplayId = trumpChoiceCardId();
  const trumpDisplayCard = trumpDisplayId ? CARDS[trumpDisplayId] : null;
  const trumpLabel = choosing && trumpDisplayCard
    ? (trumpDisplayCard.kind === 'zauberer' ? 'Magier' : trumpDisplayCard.name)
    : (state.trump ? SUIT_LABEL[state.trump] : 'Kein Trumpf');
  let html = `<div class="topbar">
    <div class="game-info">
      <div class="info-box round-info"><span class="info-label">Runde</span><strong>${state.round}<small>/${state.totalRounds}</small></strong></div>
      <div class="info-box bid-info ${ansagenClass}"><span class="info-label">Ansagen</span><strong>${ansagenMain}</strong><span class="bid-sub">${ansagenSub}</span></div>
      ${trumpDisplayId
        ? `<button type="button" class="trumpbox zoomable ${choosing?'choice':''}" data-zoom-card="${trumpDisplayId}" data-zoom-owner="Trumpfkarte" aria-label="Trumpfkarte groß ansehen"><span class="info-label">Trumpf</span><span class="trump-main"><img class="${grayCardCls(trumpDisplayId)}" src="${cardImg(trumpDisplayId)}" alt="${esc(trumpLabel)}"><span>${esc(trumpLabel)}</span></span></button>`
        : `<div class="trumpbox"><span class="info-label">Trumpf</span><span class="trump-main"><span>${esc(trumpLabel)}</span></span></div>`}
    </div>
    <div class="top-actions">
    <button class="iconbtn" id="scores" title="Punkte">🏆</button>
    <button class="iconbtn" id="lasttrick" title="Letzter Stich" aria-label="Letzter Stich"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="3" width="11" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="1.8" transform="rotate(8 13.5 10.5)"/><rect x="4" y="6" width="11" height="15" rx="2" fill="#241b0d" stroke="currentColor" stroke-width="1.8"/><path d="M12.5 10.2a3.4 3.4 0 1 1-3 4.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M6.2 11.2l3.2 3.6 3.4-1.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" transform="translate(-.6 -.4)"/></svg></button>
    <button class="iconbtn" id="history" title="Spielverlauf" aria-label="Spielverlauf">📜</button>
    <button class="iconbtn" id="emotes" title="Emotes" aria-label="Emotes">💬</button>
    <button class="iconbtn" id="rules" title="Regeln">📖</button>
    ${state.players.filter(p=>p.claimed && !p.isBot).length <= 1 ? `<button class="iconbtn pause" id="pause" title="${state.paused?'Weiter':'Pause'}" aria-label="${state.paused?'Weiter':'Pause'}">${state.paused?'▶':'⏸'}</button>` : ''}
    <button class="iconbtn quit" id="quit" title="Spiel beenden" aria-label="Spiel beenden">✕ Beenden</button>
    </div>
  </div>
  ${(state.einfarbig || state.grossmagier) ? `<div class="mode-strip">${[
      state.einfarbig ? '⚠ Einfarben-Fluch aktiv – nur der Zahlenwert zählt' : null,
      state.grossmagier ? 'Großmagier-Modus aktiv' : null].filter(Boolean).join(' · ')}</div>` : ''}
  <div class="table players-${n} ${['roundEnd','gameEnd'].includes(state.phase)?'score-stage':''}">`;
  if (state.pot && !['roundEnd','gameEnd'].includes(state.phase)) html += `<div class="pot" title="Stich liegt im Nebel" aria-label="Stich liegt im Nebel"><span class="pot-stack"><img src="${cardImg('sonder-nebel')}" alt="">${state.pot > 1 ? `<span class="pot-count">${state.pot}</span>` : ''}</span></div>`;
  if (state.paused) html += `<div class="pause-overlay"><div class="pause-box">
    <div class="pause-title">⏸ Pause</div>
    <div class="pause-sub">${state.pausedBy!==null && state.players[state.pausedBy] ? esc(displayName(state.players[state.pausedBy])) + ' hat pausiert.' : 'Das Spiel ist angehalten.'}</div>
    ${state.pausedBy===state.mySeat
      ? '<button class="btn" id="resume">▶ Weiter spielen</button>'
      : `<div class="pause-sub">Nur ${state.pausedBy!==null && state.players[state.pausedBy] ? esc(displayName(state.players[state.pausedBy])) : 'der Spieler, der pausiert hat'} kann die Pause beenden.</div>`}
    <button class="btn danger" id="pause-quit">✕ Spiel beenden</button></div></div>`;
  // Boxen an der Tischkante (nur Name/Ansage/Punkte + in Runde 1 die
  // verdeckte Karte am Platz). Gespielte Karten kommen in die eigene
  // Ring-Ebene darunter – so überdeckt nichts mehr die Boxen.
  let ringHtml = '';
  for (const p of ['roundEnd','gameEnd'].includes(state.phase) ? [] : state.players) {
    const rel = (p.seat - state.mySeat + n) % n;
    const [x, y, side] = SEATS[n][rel];
    const play = trickSucked ? null : playOf(p.seat); // abgeräumter Stich bleibt vom Tisch
    // Karten-Label-Position für ALLE Spielerzahlen und ALLE Karten
    // (Sonderkarten, Magier, Gaukler, Doppelgänger-Ansage – alles
    // läuft über dasselbe choice-tag in diesem Render-Pfad):
    // Regel (Dennis, 01.01.2027, v130): Karten der oberen Reihe →
    // Label UNTER der Karte, Karten der unteren Reihe → Label ÜBER
    // der Karte (zur Tischmitte hin). Maßgeblich ist die Ring-Reihe
    // der Karte (RING-y > 50 = untere Reihe), nicht die Spielerzahl
    // – die alte Fassung galt nur für 6 Spieler, dadurch stand z. B.
    // ein Doppelgänger als Magier am unteren Sitz bei 3–5 Spielern
    // falsch UNTER der Karte. Die eigene Karte (rel 0) trägt schon
    // per own-card dieselbe Über-der-Karte-Regel.
    const lowerCls = RING[n][rel][1] > 50 && rel!==0 ? ' lower-card' : '';
    html += `<div class="seat side-${side}" style="left:${x}%;top:${y}%">${badge(p)}</div>`;
    if (!play && forehead && p.seat !== state.mySeat && p.hand.length) {
      // Verdeckte Karte (Runde 1) liegt wie eine gespielte Karte auf
      // dem Ring-Platz des Spielers – nicht mehr in der Box-Spalte.
      const tag = tableLabel(p.hand[0]);
      const [rx, ry] = RING[n][rel];
      ringHtml += `<button type="button" class="seat-card table-card zoomable ${rel===0?'own-card':''}${lowerCls}" style="left:${rx}%;top:${ry}%" data-zoom-card="${p.hand[0]}" data-zoom-owner="Verdeckte Karte von ${esc(displayName(p))}" aria-label="Verdeckte Karte von ${esc(displayName(p))} groß ansehen"><img class="${grayCardCls(p.hand[0])}" src="${cardImg(p.hand[0])}" alt="">
        ${tag?`<span class="choice-tag">${esc(tag)}</span>`:''}</button>`;
    }
    if (play) {
      const winner = state.phase==='trickEnd' && state.lastTrick && state.lastTrick.winner===p.seat;
      const justPlayed = state.trick.length && state.trick[state.trick.length-1].seat===p.seat && ['playing','trickPause'].includes(state.phase);
      const tag = tableLabel(play.cardId, play);
      const [rx, ry] = RING[n][rel];
      ringHtml += `<button type="button" class="seat-card table-card zoomable ${rel===0?'own-card':''}${lowerCls} ${winner?'winner':''} ${justPlayed?'just-played':''}" style="left:${rx}%;top:${ry}%" data-zoom-card="${play.cardId}" data-zoom-owner="${esc(displayName(p))} hat gespielt" data-zoom-choice="${play.choice && SUIT_LABEL[play.choice] ? play.choice : ''}" data-zoom-dsuit="${derivedZoomSuit(play, state.trick, state.trump, state.einfarbig)}" aria-label="${esc(cardLabel(play.cardId))} von ${esc(displayName(p))} groß ansehen"><span class="card-wrap"><img class="${grayCardCls(play.cardId)}" src="${cardImg(play.cardId)}" alt="">${suitChoiceBadge(play)}${derivedSuitBadge(play, state.trick, state.trump, state.einfarbig)}</span>
        ${tag?`<span class="choice-tag">${esc(tag)}</span>`:''}${winner?'<span class="crown">👑</span>':''}</button>`;
    }
  }
  if (ringHtml) html += `<div class="trick-layer">${ringHtml}</div>`;
  if (state.phase==='roundEnd' || state.phase==='gameEnd')
    html += `<div class="score-overlay" role="region" aria-label="Punkte-Tabelle">${scoreTable()}</div>`;
  html += `</div>
  <div class="status ${state.phase==='trumpChoice'?'trump-choice':''}">${esc(statusText())}<span class="err" id="err"></span>${state.turnClock ? `<span class="turn-clock" id="turn-clock" data-deadline="${state.turnClock.deadline}" data-mine="${state.turnClock.seat===state.mySeat?1:0}" data-frozen="${state.turnClock.frozen?1:0}" data-name="${esc(displayName(state.players[state.turnClock.seat]))}">${state.turnClock.frozen ? '⏸ Uhr angehalten – Spieler gerade offline' : ''}</span>` : ''}${state.timeoutNote ? `<div class="timeout-note">${state.timeoutNote.text ? esc(state.timeoutNote.text) : `⏱ Zeit um – Zug von ${esc(state.timeoutNote.name)} wurde automatisch gespielt.`}</div>` : ''}${state.kickVote ? kickVoteHtml() : ''}</div>
  <div class="actions">`;
  // Aktionen – fester Bereich, immer sichtbar
  if (state.phase==='trumpChoice' && state.pending.seat===state.mySeat) {
    html += `<div class="choice-row">${Object.keys(SUIT_LABEL).map(s=>`<button class="suit-${s}" data-trump="${s}">Trumpf ${SUIT_LABEL[s]}</button>`).join('')}${
      state.pending.reason==='werwolf' ? '<button class="suit-none" data-trump="none">Kein Trumpf</button>' : ''}</div>`;
  } else if (state.phase==='bidding' && !state.players[state.mySeat].bidDone
      && (state.bidMode !== 'offen' || state.current===state.mySeat)) {
    html += `<div class="bidrow">${Array.from({length:(state.cardsThisRound || state.round)+1},(_,v)=>
      `<button class="bidbtn" data-bid="${v}" ${v===state.forbiddenBid?'disabled title="Geht genau auf – verboten"':''}>${v}</button>`).join('')}</div>`;
  } else if (state.phase==='wolkeChoice' && state.pending.seat===state.mySeat) {
    const myBid = state.players[state.mySeat].bid;
    html += `<div class="choice-row"><button class="suit-gruen" id="wolke-plus" ${myBid>=(state.cardsThisRound || state.round)?'disabled':''}>Ansage +1</button>
      <button class="suit-rot" id="wolke-minus" ${myBid<=0?'disabled':''}>Ansage −1</button></div>`;
  } else if (state.phase==='jongleurPass' && !(state.pending.choices||[]).includes(state.mySeat)) {
    // Kein großer Bestätigungs-Button mehr (Dennis): Die kleine
    // „✓ Weitergeben“-Markierung an der gewählten Karte IST das
    // Tippziel – markierte Karte einfach nochmal antippen.
    html += `<div class="dieb-row"><span>Karte antippen = gold markieren. Markierte Karte nochmal antippen = weitergeben.</span></div>`;
  } else if (state.phase==='diebChoice' && state.pending.seat===state.mySeat) {
    // Wie beim Klingentänzer (Dennis): KEIN großer Bestätigungs-Button
    // mehr – Ziel antippen, Karte antippen = gold markieren, markierte
    // Karte nochmal antippen = tauschen. Nur EIN Ausführungsweg.
    html += `<div class="dieb-row"><span>Mit wem tauschen? Ziel antippen:</span><div class="choice-row">${
      state.players.filter(p=>p.seat!==state.mySeat&&p.handCount>0).map(p=>
        `<button class="suit-blau" data-dieb-target="${p.seat}" ${diebTarget===p.seat?'style="outline:3px solid #f2c531"':''}>${esc(displayName(p))}</button>`).join('')}</div>
      <span>Karte antippen = gold markieren. Markierte Karte nochmal antippen = tauschen.</span></div>`;
  } else if (state.phase==='trickEnd') {
    html += `<button class="btn secondary slim" id="collect">Weiter</button>`;
  } else if (state.phase==='roundEnd') {
    html += `<button class="btn slim" id="next">Nächste Runde</button>`;
  } else if (state.phase==='gameEnd') {
    const vote = state.rematchVote;
    if (vote) {
      // Revanche-Abstimmung läuft: Stand für alle sichtbar, wer noch
      // nicht geantwortet hat, bekommt die Buttons. Bots zählen als dabei.
      const nameOf = s => { const p = state.players[s]; return p ? esc(displayName(p)) : 'Spieler'; };
      const myVote = vote.yes.includes(state.mySeat) ? 'yes' : vote.no.includes(state.mySeat) ? 'no' : null;
      html += `<div class="end-actions vote-box">
        <div class="vote-title">🔁 ${nameOf(vote.by)} möchte eine Revanche – gleiche Einstellungen, startet sofort.</div>
        <div class="vote-line">✔ Dabei: ${vote.yes.map(nameOf).join(', ') || '–'}</div>
        ${vote.no.length ? `<div class="vote-line">✖ Nicht dabei: ${vote.no.map(nameOf).join(', ')}</div>` : ''}
        ${vote.waiting.length ? `<div class="vote-line">⏳ Warte auf: ${vote.waiting.map(nameOf).join(', ')} · <span id="vote-clock" data-deadline="${vote.deadline}"></span></div>` : ''}
        ${myVote === null
          ? '<div class="choice-row"><button class="btn slim primary" id="vote-yes">✔ Ja, dabei</button><button class="btn slim secondary" id="vote-no">✖ Nein</button></div>'
          : `<div class="vote-line">Deine Antwort: ${myVote === 'yes' ? '✔ Dabei' : '✖ Nicht dabei'}</div>`}
        <button class="btn slim secondary" id="again">Neues Spiel</button></div>`;
    } else if (state.rematchGone) {
      html += `<div class="end-actions"><div class="hint">Die Revanche startet ohne dich – ein Bot füllt deinen Platz.</div>
        <button class="btn slim secondary" id="again">Neues Spiel</button></div>`;
    } else {
      html += `<div class="end-actions">
        ${state.rematchId ? '<button class="btn slim primary" id="join-rematch">🔁 Revanche beitreten</button>'
          : '<button class="btn slim primary" id="rematch">🔁 Revanche</button>'}
        <button class="btn slim secondary" id="again">Neues Spiel</button></div>`;
    }
  }
  html += `</div>`;
  // Eigene Hand (Fächer, überlappt bei vielen Karten). Am Runden-/Spielende
  // keine Handkarten zeigen, damit die Punkte-Tabelle frei steht.
  if (['roundEnd','gameEnd'].includes(state.phase)) {
    // bewusst leer
  } else if (forehead) {
    html += `<div class="hand forehead-own"><div class="hcard static"><img src="${cardBackImg(me.cardBack)}" alt=""></div></div>`;
  } else {
    const handSorted = sortHand(me.hand, state.trump);
    const count = handSorted.length;
    const cardW = innerHeight <= 760 ? 78 : 86;
    const step = count > 1 ? Math.min(cardW, (Math.min(innerWidth, 560) - cardW - 8) / (count - 1)) : cardW;
    // In Ansage-/Trumpfwahl-Phase Handkarten hell und klar zeigen –
    // abgedunkelt wird nur, wer im Spielzug nicht legen darf.
    html += `<div class="hand ${state.phase==='playing' ? '' : 'hand-bright'}">${handSorted.map((id,i)=>`
      <button class="hcard ${state.legal.includes(id)?'legal':''} ${giveSelection===id?'give-selected':''}" data-card="${id}" style="${i?`margin-left:${(step-cardW).toFixed(1)}px`:''}">
        <img class="${grayCardCls(id)}" src="${cardImg(id)}" alt="${esc(cardLabel(id))}">
        ${me.newCardId===id?'<span class="newbadge">NEU</span>':''}
        ${giveSelection===id?`<span class="newbadge give-badge">${state.phase==='diebChoice'?'✓ Tauschen':'✓ Weitergeben'}</span>`:''}
      </button>`).join('')}</div>`;
  }
  app.innerHTML = html;
  bindGame();
  showTutorialTip();
  showSpecialInfoOverlay();
  enterScreen('game'); // nur beim Wechsel Lobby/Setup -> Spiel, nicht bei jedem Polling-Render
}
function scoreTable() {
  const rows = [...state.players].sort((a,b)=>b.score-a.score);
  const last = state.history && state.history.length ? state.history[state.history.length-1] : null;
  const roundPts = {};
  if (last) for (const r of last.rows) roundPts[r.seat] = r.points;
  const cls = v => v > 0 ? 'pos' : v < 0 ? 'neg' : 'zero';
  const fmt = v => v > 0 ? '+' + v : String(v);
  const progressAwards = state.phase === 'gameEnd' && state.rankingAward
    ? (state.rankingAward.awards || []) : [];
  const achBySeat = {};
  for (const a of state.achievementAward || []) {
    achBySeat[a.seat] = achBySeat[a.seat] || { xpGain:0, xpAfter:0, levelBefore:null, levelAfter:null, levelUp:false, names:[] };
    achBySeat[a.seat].xpGain += a.xpGain || 0; achBySeat[a.seat].xpAfter = Math.max(achBySeat[a.seat].xpAfter, a.xpAfter || 0);
    if (achBySeat[a.seat].levelBefore === null) achBySeat[a.seat].levelBefore = a.levelBefore;
    achBySeat[a.seat].levelAfter = a.levelAfter;
    achBySeat[a.seat].levelUp = achBySeat[a.seat].levelUp || !!a.levelUp;
    achBySeat[a.seat].names.push(...(a.unlockedNames || a.unlocked || []));
  }
  const award = state.phase === 'gameEnd' && state.rankingAward
    && state.rankingAward.category.startsWith('bots-')
    ? `<div class="hint">🏆 Rangliste (${esc(state.rankingAward.categoryLabel)}): ${state.rankingAward.awards.filter(a=>a.won).map(a=>`${esc(displayName(state.players[a.seat]))} +${a.points} Punkte`).join(', ') || 'kein Sieger'}</div>` : '';
  const xpAward = progressAwards.length
    ? `<div class="hint award-box">⭐ EP: ${progressAwards.map(a => {
        const ach = achBySeat[a.seat] || { xpGain:0 };
        const totalXp = (a.xpGain || 0) + ach.xpGain;
        const levelAfter = Math.max(a.levelAfter || 1, ach.levelAfter || 1);
        const levelBefore = Math.min(a.levelBefore || levelAfter,
          ach.levelBefore === null || ach.levelBefore === undefined ? levelAfter : ach.levelBefore);
        if (a.seat === state.mySeat) cacheOwnProgress({ xp:Math.max(a.xpAfter || 0, ach.xpAfter || 0), level:levelAfter });
        return `${esc(displayName({ ...state.players[a.seat], level:levelAfter }))} +${totalXp} EP (Platz ${a.place})`
          + (levelAfter > levelBefore ? ` · 🎉 Levelaufstieg Lv. ${levelBefore} → Lv. ${levelAfter}` : '');
      }).join('<br>')}</div>` : '';
  const ladderAwards = progressAwards.filter(a => a.ladder);
  const ladderAward = ladderAwards.length
    ? `<div class="hint award-box">⚔️ Punkte: ${ladderAwards.map(a =>
        `${esc(displayName(state.players[a.seat]))} ${a.ladder.delta > 0 ? '+' : ''}${a.ladder.delta} → ${a.ladder.pointsAfter} Punkte (${a.ladder.leagueAfter || ''})`
        + (a.ladder.leagueChange > 0 ? ` · ⬆️ Liga-Aufstieg: ${a.ladder.leagueAfter}!` : '')
        + (a.ladder.leagueChange < 0 ? ` · ⬇️ Liga-Abstieg: ${a.ladder.leagueAfter}` : '')).join(' · ')}</div>` : '';
  const dailyAward = state.phase === 'gameEnd' && state.dailyAward
    ? `<div class="hint">📅 Tages-Challenge: ${state.dailyAward.awards.map(a=>`${esc(displayName(state.players[a.seat]))} ${a.score} Punkte (bestes Ergebnis ${a.best})`).join(', ')}</div>` : '';
  // Wochen-Challenge geschafft (v129): Hat ein Award die Wochen-
  // Belohnung freigeschaltet, steht das als eigene Zeile dabei.
  const weeklyAward = state.phase === 'gameEnd' && state.dailyAward
    ? state.dailyAward.awards.filter(a => a.weeklyUnlock).map(a =>
        `<div class="hint">🎁 Wochen-Challenge geschafft! Neuer Kartenrücken „${esc(a.weeklyUnlock.backLabel)}“ + Titel „${esc(a.weeklyUnlock.title)}“ freigeschaltet.</div>`).join('') : '';
  const achAward = state.phase === 'gameEnd' && state.achievementAward && state.achievementAward.length
    ? `<div class="hint award-box">✨ Neuer Erfolg: ${state.achievementAward.map(a=>`${esc(displayName(state.players[a.seat]))}: ${esc((a.unlockedNames || a.unlocked).join(', '))} (+${a.xpGain || 0} EP)`).join(' · ')}</div>` : '';
  const title = state.phase === 'gameEnd' ? 'Spiel vorbei – Punkte' : `Runde ${state.round} fertig – Punkte`;
  return `<div class="panel score-panel"><h3>${title}</h3>${award}${xpAward}${ladderAward}${dailyAward}${weeklyAward}${achAward}
    <div class="score-scroll"><table class="scores score-table">
    <colgroup><col class="col-player"><col class="col-num"><col class="col-num"><col class="col-num"><col class="col-total"></colgroup>
    <thead><tr><th>Spieler</th><th>Ansage</th><th>Stiche</th><th>Runde</th><th>Gesamt</th></tr></thead>
    <tbody>${rows.map(p=>`<tr><td class="score-player"><span class="score-player-inner">${playerAvatarHtml(p,'small')}<span class="score-name">${esc(displayName(p))}</span>${p.isBot && !p.aiResident?' <span class="chip">BOT</span>':(guestChip(p)?' '+guestChip(p):'')}</span></td><td>${p.bid??'–'}</td><td>${p.tricks??'–'}</td><td class="${cls(roundPts[p.seat] ?? 0)}">${last?fmt(roundPts[p.seat] ?? 0):'–'}</td><td class="${cls(p.score)}"><b>${p.score}</b></td></tr>`).join('')}</tbody>
    </table></div></div>`;
}
let diebTarget = null;
function bindGame() {
  bindQuit();
  $('#rules').onclick = showRules;
  $('#scores').onclick = () => modal(scoreTable() + '<button class="btn" onclick="closeModal()">Schließen</button>');
  $('#lasttrick').onclick = () => {
    const lt = state.lastTrick;
    if (!lt) return modal('<p>Noch kein Stich gespielt.</p><button class="btn" onclick="closeModal()">Schließen</button>');
    const ltTitle = lt.round && lt.round !== state.round ? `Letzter Stich (Runde ${lt.round})` : 'Letzter Stich';
    modal(`<h3>${ltTitle}</h3><div class="trick">${lt.plays.map(play=>`
      <button type="button" class="slot zoomable ${lt.winner===play.seat?'winner':''}" data-zoom-card="${play.cardId}" data-zoom-owner="${esc(displayName(state.players[play.seat]))} hat gespielt" data-zoom-choice="${play.choice && SUIT_LABEL[play.choice] ? play.choice : ''}" data-zoom-dsuit="${derivedZoomSuit(play, lt.plays, lt.trump !== undefined ? lt.trump : state.trump, state.einfarbig)}" aria-label="${esc(cardLabel(play.cardId))} groß ansehen"><span class="card-wrap"><img class="${grayCardCls(play.cardId)}" src="${cardImg(play.cardId)}" alt="">${suitChoiceBadge(play)}${derivedSuitBadge(play, lt.plays, lt.trump !== undefined ? lt.trump : state.trump, state.einfarbig)}</span>
      <span class="who">${esc(displayName(state.players[play.seat]))}<br>${esc(cardLabel(play.cardId))}${lt.winner===play.seat?'<br>👑 Gewinner':''}</span></button>`).join('')}</div>
      <button class="btn" onclick="closeModal()">Schließen</button>`);
    bindZoomCards();
  };
  document.querySelectorAll('[data-trump]').forEach(b=>b.onclick=()=>act({type:'chooseTrump',suit:b.dataset.trump}));
  document.querySelectorAll('[data-bid]').forEach(b=>b.onclick=()=>act({type:'bid',n:+b.dataset.bid}));
  const wp=$('#wolke-plus'), wm=$('#wolke-minus');
  if (wp) wp.onclick=()=>act({type:'wolke',delta:1});
  if (wm) wm.onclick=()=>act({type:'wolke',delta:-1});
  document.querySelectorAll('[data-dieb-target]').forEach(b=>b.onclick=()=>{
    diebTarget=+b.dataset.diebTarget;
    render();
  });
  const col=$('#collect'); if (col) col.onclick=()=>act({type:'collect'});
  const nx=$('#next'); if (nx) nx.onclick=()=>act({type:'nextRound'});
  const ag=$('#again'); if (ag) ag.onclick=()=>leaveGame(false);
  const histBtn=$('#history'); if(histBtn) histBtn.onclick=showHistory;
  const emBtn=$('#emotes'); if(emBtn) emBtn.onclick=showEmotes;
  const rem=$('#rematch'); if(rem) rem.onclick=()=>requestRematch('rematch');
  const jr=$('#join-rematch'); if(jr) jr.onclick=()=>joinTableById(state.rematchId);
  const vy=$('#vote-yes'); if(vy) vy.onclick=()=>act({type:'rematchVote',accept:true});
  const vn=$('#vote-no'); if(vn) vn.onclick=()=>act({type:'rematchVote',accept:false});
  const ky=$('#kick-yes'); if(ky) ky.onclick=()=>act({type:'kickVote',yes:true});
  const kn=$('#kick-no'); if(kn) kn.onclick=()=>act({type:'kickVote',yes:false});
  document.querySelectorAll('[data-card]').forEach(b=>b.onclick=()=>handTap(b.dataset.card));
  bindZoomCards();
  const pb=$('#pause'); if (pb) pb.onclick=()=>act({type:'pause',paused:!state.paused});
  const rb=$('#resume'); if (rb) rb.onclick=()=>act({type:'pause',paused:false});
  const pq=$('#pause-quit'); if (pq) pq.onclick=()=>leaveGame(true);
}
async function requestRematch(type) {
  try {
    const d = await post(`/api/tables/${tableId}/action`, { token, type });
    if (d.rematch) { tableId=d.rematch.tableId; token=d.rematch.token; saveSeat(tableId,token);
      state=null; lastVersion=-1; eventsReady=false; shownEvents.clear(); pushBackGuard('/?t='+tableId); startPolling(); }
    else { state=d; lastVersion=d.version; render(); }
  } catch(e) { showErr(e); }
}
function showEmotes() {
  modal(`<h3>💬 Emote schicken</h3><div class="emote-grid">${EMOTES.map(([id,icon,text])=>
    `<button type="button" class="emote-btn" data-emote="${id}">${icon}<span>${esc(text)}</span></button>`).join('')}</div>
    <div class="hint">Alle Mitspieler sehen es kurz an deinem Platz. Spam-Schutz: 3 Sekunden Pause.</div>
    <button class="btn secondary" onclick="closeModal()">Schließen</button>`);
  document.querySelectorAll('[data-emote]').forEach(b=>b.onclick=async()=>{
    closeModal(); await act({type:'emote', emoteId:b.dataset.emote});
    setTimeout(()=>{ if(state && tableId) render(); }, 6200);
  });
}
function showHistory() {
  // Spielverlauf OHNE Karten-Historie (Dennis): Einzelne Karten
  // vergangener Stiche werden nicht mehr gezeigt und auch nicht mehr
  // an Clients ausgeliefert – nur die Runden-Ergebnisse (Ansage,
  // Stiche, Punkte). Genau einen Stich zurück gibt es über „Letzter
  // Stich“. Tabelle kompakt, damit auf Handy-Breite nichts seitlich
  // wischt: kurze Spaltenköpfe, Namen umbrechend statt sprengend.
  const rounds = state.history || [];
  const roundHtml = rounds.length ? rounds.map(h=>`<h4>Runde ${h.round}</h4>
    <table class="scores history-table"><tr><th class="h-name">Spieler</th><th>Ans.</th><th>St.</th><th>Pkt.</th><th>Ges.</th></tr>
    ${h.rows.map(r=>`<tr><td class="h-name">${esc(displayName(state.players[r.seat] || r))}${r.isBot && !r.aiResident?' <span class="chip">BOT</span>':(guestChip(r)?' '+guestChip(r):'')}</td><td>${r.bid}</td><td>${r.tricks}</td><td>${r.points>0?'+':''}${r.points}</td><td><b>${r.score}</b></td></tr>`).join('')}</table>`).join('')
    : '<div class="hint">Noch keine Runde fertig gespielt.</div>';
  modal(`<h3>📜 Spielverlauf</h3><div class="history-box">${roundHtml}</div>
    <button class="btn" onclick="closeModal()">Schließen</button>`, 'history-modal');
}
// Auswahl zum Weitergeben/Tauschen: Antippen markiert die Karte nur
// (goldener Rahmen + Zeichen, KEINE Großansicht). Beim Klingentänzer
// gibt der zweite Tipp auf die markierte Karte sie ab – die kleine
// „✓ Weitergeben“-Markierung an der Karte ist das Tippziel, einen
// großen Bestätigungs-Button gibt es nicht mehr (Dennis). Beim Dieb
// gilt exakt dasselbe Muster (kleine „✓ Tauschen“-Markierung, zweiter
// Tipp führt aus) – auch dort KEIN großer Bestätigungs-Button mehr.
let giveSelection = null;
function clientLedSuit() {
  for (const play of (state.trick || [])) {
    const c = CARDS[play.cardId];
    if (!c) continue;
    if (c.kind === 'suit') return c.suit;
    if (c.special === 'jongleur' || c.special === 'wolke') return play.choice;
    if (c.special === 'bannkreis' && play.choice) return play.choice;
    if ((c.special === 'bannkreis' || c.special === 'dieb' || c.special === 'bluttrinker') && state.trump) return state.trump;
  }
  return null;
}
function bannkreisNeedsChoice(c) {
  return c && c.special === 'bannkreis' && !state.trump && !state.einfarbig && !clientLedSuit();
}
function handTap(id) {
  const c = CARDS[id];
  if (state.paused) return cardZoom(id, 'Pause – erst auf Weiter tippen, dann geht es weiter.');
  // Klingentänzer-Weitergabe: erster Tipp markiert die Karte (gold +
  // „✓ Weitergeben“-Markierung), zweiter Tipp auf DIESELBE Karte gibt
  // sie ab. Kein Zoom, kein Extra-Button.
  if (state.phase==='jongleurPass' && !(state.pending.choices||[]).includes(state.mySeat)) {
    if (giveSelection === id) {
      giveSelection = null; sfxCard(); act({type:'jongleur', cardId:id});
    } else {
      giveSelection = id; sfxCard(); render();
    }
    return;
  }
  // Dieb-Tausch: exakt das Klingentänzer-Muster (Dennis) – Ziel
  // gewählt, erster Tipp markiert die Tauschkarte (gold + „✓ Tauschen“-
  // Markierung), zweiter Tipp auf DIESELBE Karte führt den Tausch aus.
  // Kein Zoom, kein Extra-Button – nur dieser eine Ausführungsweg.
  if (state.phase==='diebChoice' && state.pending.seat===state.mySeat) {
    if (diebTarget===null) { cardZoom(id, 'Erst oben den Mitspieler wählen, mit dem du tauschst – dann Karte antippen.'); return; }
    if (giveSelection === id) {
      const target = diebTarget, giveId = id;
      diebTarget = null; giveSelection = null; sfxCard();
      act({type:'dieb', target, giveCardId: giveId});
    } else {
      giveSelection = id; sfxCard(); render();
    }
    return;
  }
  const myTurn = state.phase==='playing' && state.current===state.mySeat;
  // Karten-Pause: letzte Karte erst kurz liegen lassen, dann spielen
  if (myTurn && state.legal.includes(id) && (state.paceWaitMs || 0) > 250) {
    showErr(new Error('Einen Moment – die letzte Karte liegt noch.')); return;
  }
  if (myTurn && state.legal.includes(id)) {
    // Direkt spielen; nur Auswahl-Karten öffnen direkt ihre Auswahl (ohne Großansicht)
    if (c.special==='jongleur'||c.special==='wolke') return choiceModal(id, 'Farbe wählen:');
    if (c.special==='farbwechsel') return choiceModal(id, 'Farbe wählen:', { excludeSuit: state.trump || null });
    if (bannkreisNeedsChoice(c)) return choiceModal(id, 'Keine Trumpffarbe und noch keine Farbe angespielt – in welcher Farbe zählt dein Bannkreis als 3?');
    if (c.special==='gestaltenwandler') return choiceModal(id, 'Als was spielst du ihn?');
    sfxOwnCard(id); act({type:'play', cardId:id}); return;
  }
  // Nicht dran / nicht spielbar: groß angucken mit Erklärung
  let why = '';
  if (myTurn) why = 'Diese Karte geht gerade nicht – du musst die ausgespielte Farbe bedienen.';
  else if (state.phase==='playing') why = `Du bist nicht dran, ${displayName(state.players[state.current])} legt gerade.`;
  else if (state.phase==='bidding') why = 'Erst ansagen, dann wird gespielt.';
  cardZoom(id, why);
}
function choiceModal(id, title, opts2 = {}) {
  const c = CARDS[id];
  const exclude = opts2.excludeSuit || null;
  const opts = c.special==='gestaltenwandler'
    ? `<button class="suit-blau" data-play-choice="zauberer">Als Magier</button>
       <button class="suit-rot" data-play-choice="narr">Als Gaukler</button>`
    : Object.keys(SUIT_LABEL).filter(su => su !== exclude)
        .map(su=>`<button class="suit-${su}" data-play-choice="${su}">${SUIT_LABEL[su]}</button>`).join('');
  modal(`<h3>${esc(cardLabel(id))}</h3><p>${esc(title)}</p>
    ${exclude ? `<p class="hint">Aktueller Trumpf ist ${esc(SUIT_LABEL[exclude])} – der Farbwechsel muss eine andere Farbe nehmen.</p>` : ''}
    <div class="choice-row">${opts}</div>
    <button class="btn secondary" onclick="closeModal()">Abbrechen</button>`);
  document.querySelectorAll('[data-play-choice]').forEach(b=>b.onclick=()=>{
    closeModal(); sfxOwnCard(id); act({type:'play',cardId:id,choice:b.dataset.playChoice});
  });
}
// Großansicht für Hand-, Tisch-, verdeckte und Trumpfkarten. Das Modal liegt
// über dem Spiel; Polling/Ansagen laufen dahinter weiter, Schließen per
// ✕, Schließen-Button oder Antippen daneben.
function cardZoom(id, why, owner, choiceSuit, derivedSuit) {
  const c = CARDS[id];
  const special = c && c.kind !== 'suit'; // Magier, Gaukler, alle Sonderkarten
  modal(`<button type="button" class="modal-x" onclick="closeModal()" aria-label="Schließen">✕</button>
    <img class="big${grayCardCls(id)}" src="${cardImg(id)}" alt=""><h3>${esc(cardLabel(id))}</h3>
    ${choiceSuit && SUIT_LABEL[choiceSuit] ? `<p class="card-owner">Gewählte Farbe: ${SUIT_LABEL[choiceSuit]}</p>` : ''}
    ${derivedSuit && SUIT_LABEL[derivedSuit] ? `<p class="card-owner">Zählt als ${c.value} in: ${SUIT_LABEL[derivedSuit]}</p>` : ''}
    ${derivedSuit === 'none' ? '<p class="card-owner">Noch keine Farbe – die erste Zahlenkarte legt fest, als welche Farbe diese Karte zählt.</p>' : ''}
    ${owner?`<p class="card-owner">${softHyphenHtml(owner)}</p>`:''}
    ${why?`<p class="card-why">${esc(why)}</p>`:''}
    ${special
      ? `<button type="button" class="btn secondary" id="special-rule-btn">Spezialregel</button>
         <p class="card-info hidden" id="special-rule">${esc(cardInfo(id))}</p>`
      : `<p class="card-info">${esc(cardInfo(id))}</p>`}
    <button class="btn secondary" onclick="closeModal()">Schließen</button>`, 'card-zoom');
  const btn = $('#special-rule-btn');
  if (btn) btn.onclick = () => {
    const rule = $('#special-rule');
    const show = rule.classList.toggle('hidden') === false;
    btn.textContent = show ? 'Spezialregel ausblenden' : 'Spezialregel';
  };
}
function bindZoomCards() {
  document.querySelectorAll('[data-zoom-card]').forEach(b => b.onclick = () =>
    cardZoom(b.dataset.zoomCard, '', b.dataset.zoomOwner || '', b.dataset.zoomChoice || '', b.dataset.zoomDsuit || ''));
}

// ---------- Intro (nur Startseite, nicht bei Einladungslink) ----------
function showIntro() {
  const el = $('#intro');
  if (!el) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches || getOptions().reduceMotion;
  let sparks = '';
  if (!reduced) for (let i = 0; i < 42; i++) {
    const x = Math.random()*100, d = 3.2 + Math.random()*4.2, delay = -Math.random()*6, s = 2 + Math.random()*3.5;
    sparks += `<span class="spark" style="left:${x}%;width:${s}px;height:${s}px;animation-duration:${d}s;animation-delay:${delay}s"></span>`;
  }
  el.innerHTML = `<div class="intro-bg"></div><div class="intro-shade"></div>
    <div class="intro-fog fog-a"></div><div class="intro-fog fog-b"></div>${sparks}
    <div class="intro-center">
      <div class="intro-ring"><img class="intro-logo" src="${cardBackImg(getProfile().cardBack)}" alt=""></div>
      <div class="intro-title">SHADOWTRICK</div>
      <div class="intro-sub">Das dunkle Stichspiel</div>
    </div>
    <div class="intro-skip">Tippen zum Starten</div>`;
  el.classList.remove('hidden');
  introVisible = true;
  tryIntroAutoplay(); // wenn erlaubt schon im Intro, sonst erster Tap
  updateIntroMusicPrompt();
  let gone = false;
  const dismiss = () => {
    if (gone) return;
    if (introSuppressDismiss) { // erster Tap: nur Intro-Musik starten
      introSuppressDismiss = false;
      updateIntroMusicPrompt();
      return;
    }
    gone = true;
    introVisible = false;
    heartbeat(); updateLobbyBox();
    maybeAskTutorialFirstStart(); // nur beim allerersten Start (Flag)
    if (introState === 'playing') crossfadeToMenuMusic(); // sanft in Menü-Musik
    el.classList.add('intro-out');
    // Hauptmenü steht schon darunter und bleibt ruhig stehen –
    // keine erneute Einblend-Animation (wirkte wie ein kurzer Neustart).
    setTimeout(() => { el.classList.add('hidden'); el.innerHTML = ''; }, 550);
  };
  el.onclick = dismiss; // bleibt stehen, bis getippt wird
}

// ---------- Start ----------
(async () => {
  // Zurück-Wächter sofort scharf machen, noch vor dem Laden der Karten,
  // damit auch ein frühes Zurück nicht aus Spiel/App wirft.
  armBackGuard();
  window.addEventListener('popstate', handleBackButton);
  CARDS = await api('/cards.json', { timeoutMs: 45000 }).catch(()=>({}));
  const rb = $('#reconnect-btn'); // Wiederverbinden-Knopf der Verbindungs-Leiste
  if (rb) rb.onclick = () => reconnectNow();
  const lb = $('#reload-btn'); // letzter Ausweg der Leiste: echter Reload
  if (lb) lb.onclick = () => location.reload();
  if ('serviceWorker' in navigator) {
    // Neuer Service Worker wird aktiv, aber die Seite lädt NIE von selbst
    // neu: Das sah im Menü wie ein kurzer Neustart aus. HTML/JS/CSS sind
    // network-first, die frische Version kommt beim nächsten App-Start.
    navigator.serviceWorker.register('/sw.js')
      .then(reg => reg.update()) // aktiv nach neuer Version schauen
      .catch(()=>{});
  }
  // Handy gesperrt / App gewechselt / Verbindung zurück: Die WebView
  // kann im Hintergrund eingefroren sein (hängende Anfrage, Sperre
  // löst sich nie) – deshalb bei jeder Rückkehr die Verbindung HART
  // zurücksetzen (resumeConnection) statt nur das Polling neu zu
  // starten, das an der alten Sperre abprallen würde.
  const resync = () => { resumeConnection(); };
  document.addEventListener('visibilitychange', resync);
  window.addEventListener('pageshow', resync);
  window.addEventListener('online', resync);
  window.addEventListener('focus', resync);
  applyReduceMotion();
  startPresence(); // auch per Einladungslink als online zählen
  noteAnonVisit(); // Seitenaufruf ohne Profil fürs Besuchs-Protokoll melden
  if (tableId) startPolling(); else { home(); showIntro(); } // Intro nur beim ersten Laden
})();
