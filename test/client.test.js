'use strict';
// Client-Tests ohne Browser: Wortwahl + Gnadenfrist-Logik aus app.js.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const serverJs = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

// Wortwahl: keine „Tisch“-Begriffe mehr in der Oberfläche
for (const bad of ['Tisch decken', 'Neuer Tisch', 'Tisch verlassen', 'Zurück an den Tisch', 'Dein Tisch ist nicht mehr da'])
  assert.ok(!appJs.includes(bad) && !serverJs.includes(bad), `alter Begriff noch da: ${bad}`);
for (const good of ['Spiel erstellen', 'Spiel starten', 'Zurück ins Spiel', 'Spiel verlassen', 'Neues Spiel',
  'Dein Spiel ist nicht mehr da – starte einfach ein neues.'])
  assert.ok(appJs.includes(good), `neuer Begriff fehlt: ${good}`);

// Gnadenfrist: vorübergehender 404 wirft den Client nicht aus dem Spiel
const m = appJs.match(/const GONE_GRACE_MS[\s\S]*?function pollGoneDecision[\s\S]*?\n\}/);
assert.ok(m, 'pollGoneDecision in app.js gefunden');
const ctx = {};
vm.runInNewContext(m[0] + '; this.decide = pollGoneDecision; this.grace = GONE_GRACE_MS;', ctx);
const t0 = 1000000;
assert.strictEqual(ctx.decide(t0, t0), 'wait', 'erster 404: im Spiel bleiben');
assert.strictEqual(ctx.decide(t0, t0 + 30000), 'wait', 'nach 30 s immer noch versuchen');
assert.strictEqual(ctx.decide(t0, t0 + ctx.grace), 'gone', 'erst nach Gnadenfrist aufgeben');
assert.ok(appJs.includes("Verbindung zum Spiel weg"), 'Hinweis während der Gnadenfrist');
console.log('OK Client: Wortwahl ohne Tisch-Begriffe, 404-Gnadenfrist hält im Spiel');

// Eigene Modus-Namen, keine fremden Marken in der Oberfläche
for (const name of ['Schnell: 5 Runden','Schnell: 8 Runden','Schatten-Turnier','Nebel-Ansage',
  'Schweigegelübde','Kein Gleichstand','Einfarben-Fluch','Großmagier-Modus','Fluchweberin','Bluttrinker'])
  assert.ok(appJs.includes(name), `Modus-Name fehlt im Menü: ${name}`);
for (const brand of ['Amigo','Board Game Arena','Wizard Maximus'])
  assert.ok(!appJs.includes(brand) && !serverJs.includes(brand), `fremde Marke in Oberfläche: ${brand}`);
console.log('OK Client: eigene Modus-Namen, keine fremden Marken');

// Ansage-Modus heißt „Standard – Ansagen nacheinander“, nicht mehr „Offen“
assert.ok(appJs.includes('Standard – Ansagen nacheinander'), 'Standard-Ansage-Modus fehlt im Setup');
assert.ok(!appJs.includes('Offen – nacheinander, alle hören mit'), 'alter Offen-Modusname noch im Setup');
assert.ok(!appJs.includes('Offene Ansage'), 'altes Label „Offene Ansage“ noch im Client');
const anleitungHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'anleitung.html'), 'utf8');
assert.ok(anleitungHtml.includes('<strong>Standard – Ansagen nacheinander:</strong>'), 'Anleitung: Standard-Modus fehlt');
assert.ok(!anleitungHtml.includes('<strong>Offen</strong>'), 'Anleitung: alter Offen-Modusname noch da');
console.log('OK Client: Ansage-Modus „Standard – Ansagen nacheinander“');

// Runde 1: keine Hellsehen-/Stirn-Formulierungen mehr in Hinweisen und
// Anleitung (die Karte ist einfach verdeckt); neue Option „Runde 1 mit
// Trumpf“ im Setup, wird an den Server durchgereicht.
assert.ok(!appJs.includes('Hellsehen'), 'Hellsehen noch im Client');
assert.ok(!appJs.includes('Stirn'), 'Stirn-Formulierung noch im Client');
assert.ok(!anleitungHtml.includes('Hellsehen'), 'Hellsehen noch in der Anleitung');
assert.ok(!anleitungHtml.includes('Stirn'), 'Stirn-Formulierung noch in der Anleitung');
for (const marker of ['id="trump-r1"', 'Runde 1 mit Trumpf', 'wiz-trump-r1', 'trumpFirstRound'])
  assert.ok(appJs.includes(marker), `Runde-1-Trumpf-Marker fehlt: ${marker}`);
assert.ok(anleitungHtml.includes('Runde 1 mit Trumpf'), 'Anleitung: Option „Runde 1 mit Trumpf“ fehlt');
assert.ok(serverJs.includes('trumpFirstRound'), 'Server reicht trumpFirstRound nicht durch');
console.log('OK Client: Runde 1 ohne Hellsehen/Stirn, Option „Runde 1 mit Trumpf“ im Setup');

// Anleitung neu strukturiert: Reiter oben, Spielprinzip zuerst, Menü-/App-
// Inhalte ans Ende, alter Eigenwerbungs-Absatz gelöscht, kein Wizard-Name.
{
  const html = anleitungHtml;
  for (const gone of ['Diese Anleitung ist in eigenen Worten', 'eigene Schöpfungen für dieses Spiel',
    'So startet ein Spiel (App-Menü erklärt)', 'Wizard'])
    assert.ok(!html.includes(gone), `Anleitung: alter Inhalt noch da: ${gone}`);
  for (const tab of ['spielprinzip', 'karten', 'modi', 'app', 'liga']) {
    assert.ok(html.includes(`data-rules-tab="${tab}"`), `Anleitung: Reiter fehlt: ${tab}`);
    assert.ok(html.includes(`data-rules-section="${tab}"`), `Anleitung: Abschnitt fehlt: ${tab}`);
  }
  for (const marker of ['class="rules-nav"', 'class="rules-tab sel"'])
    assert.ok(html.includes(marker), `Anleitung: Nav-Marker fehlt: ${marker}`);
  // Reihenfolge: Spielprinzip (Ziel/Ablauf) vor Karten, Modi erst danach,
  // Menü & App und Liga & Profil ganz hinten.
  const iPrinzip = html.indexOf('data-rules-section="spielprinzip"');
  const iKarten = html.indexOf('data-rules-section="karten"');
  const iModi = html.indexOf('data-rules-section="modi"');
  const iApp = html.indexOf('data-rules-section="app"');
  const iLiga = html.indexOf('data-rules-section="liga"');
  assert.ok(iPrinzip > -1 && iPrinzip < iKarten && iKarten < iModi && iModi < iApp && iApp < iLiga,
    'Anleitung: Abschnitte in falscher Reihenfolge');
  assert.ok(html.indexOf('Erst die Punkte, dann der Rest') < iKarten, 'Anleitung: Spielprinzip nicht zuerst');
  assert.ok(appJs.includes('wireRulesTabs'), 'Anleitung: Reiter-Logik fehlt in app.js');
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
  assert.ok(css.includes('.rules-nav') && css.includes('.rules-tab'), 'Anleitung: Reiter-Stil fehlt');
  console.log('OK Client: Anleitung mit Reitern, Spielprinzip zuerst, Absatz gelöscht');
}

// Tischkarten antippbar: Großansicht mit Besitzer + Spezialregel-Button
for (const marker of ['data-zoom-card', 'hat gespielt', 'Verdeckte Karte von', 'Trumpfkarte',
  'Spezialregel', 'special-rule-btn', 'bindZoomCards', 'Fluchweberin:', 'Bluttrinker:'])
  assert.ok(appJs.includes(marker), `Zoom-Marker fehlt: ${marker}`);
console.log('OK Client: Tischkarten-Großansicht mit Spezialregel');

// Gaukler/Magier ohne Farbzusatz in Labels/Ansagen
assert.ok(!appJs.includes('${c.name} ${SUIT_LABEL[c.suit]}'), 'Gaukler/Magier noch mit Farbe betitelt');
console.log('OK Client: Gaukler/Magier ohne Farbzusatz');

// Aktiver Einfarben-Fluch muss im Spiel sichtbar sein (sonst wirkt die
// Wertung wie ein Fehler: Gelb 8 schlägt Grün 4 nur in diesem Modus).
assert.ok(appJs.includes('Einfarben-Fluch aktiv – nur der Zahlenwert zählt'), 'Modus-Hinweis im Spiel fehlt');
assert.ok(appJs.includes('mode-strip'), 'Modus-Leiste im Spiel fehlt');
console.log('OK Client: aktiver Einfarben-Fluch im Spiel sichtbar');

// Ausspieler-Symbol: deutliches Badge + Status, auch in der Ansage-Phase.
// Statuszeile im Kommentator-Stil (Dennis): nur das aktuelle Ereignis,
// keine Verkettung veralteter Meldungen, kein „Stich liegt – kurz gucken“.
for (const marker of ['▶ SPIELT AUS', 'leader-chip', 'isLeaderSeat', 'Du spielst aus',
  'spielt aus.', 'holt den Stich.', 'Stich ist durch.', 'own-leader'])
  assert.ok(appJs.includes(marker), `Ausspieler-/Kommentator-Marker fehlt: ${marker}`);
for (const gone of ['Stich liegt – kurz gucken', 'startet die Runde', 'spielt als Nächster aus',
  'legt … ·', 'leaderStatusText'])
  assert.ok(!appJs.includes(gone), `Verkettete Alt-Meldung noch im Client: ${gone}`);
assert.ok(!appJs.includes('▶ START'), 'altes START-Badge noch da');
const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
assert.ok(css.includes('.chip.leader-chip') && css.includes('.badge.leader'), 'Ausspieler-Stil fehlt');
console.log('OK Client: Ausspieler-Symbol am Badge und im Status');

// Hauptmenü mit Banner + Untermenüs (Setup/Optionen), Intro nur beim Laden
for (const marker of ['menu-banner', 'banner-card', 'function mainMenu', 'function setupMenu',
  'function optionsMenu', '▶ Spiel erstellen', '🎓 Tutorial spielen', 'ICONS.book} Regeln', 'ICONS.gear} Optionen',
  'ICONS.install} App installieren', 'Zurück zum Hauptmenü', 'Spiel einrichten', 'Standard-Schwierigkeit',
  'Tempo (Pausen', 'Ansagen-Dauer', 'Animationen reduzieren', 'wiz-tempo', 'wiz-announce',
  'wiz-reduce-motion', 'reduce-motion', 'getOptions'])
  assert.ok(appJs.includes(marker), `Hauptmenü-Marker fehlt: ${marker}`);
assert.strictEqual((appJs.match(/showIntro\(\)/g) || []).length, 2,
  'showIntro nur Definition + erster Ladevorgang, nicht beim Beenden');
assert.ok(!appJs.includes('home(); showIntro()') || appJs.includes('Intro nur beim ersten Laden'),
  'Beenden darf nicht ins Intro führen');
assert.ok(css.includes('.menu-banner') && css.includes('.main-btn') && css.includes('body.reduce-motion'),
  'Hauptmenü-Stil fehlt');
console.log('OK Client: Hauptmenü mit Banner, Setup/Optionen, Intro nur beim Laden');

// Animations-Übergänge: Richtung nach Menü-Tiefe, Reduced-Motion respektiert
for (const marker of ['function enterScreen', 'function animateScreen', 'SCREEN_DEPTH',
  'screen-enter-forward', 'screen-enter-back', 'screen-enter-fade', 'motionReduced',
  "enterScreen('main')", "enterScreen('setup')", "enterScreen('options')",
  "enterScreen('join')", "enterScreen('lobby')", "enterScreen('game')",
  'prefers-reduced-motion: reduce'])
  assert.ok(appJs.includes(marker), `Übergangs-Marker fehlt: ${marker}`);
for (const marker of ['@keyframes screenForward', '@keyframes screenBack', '@keyframes screenFade',
  '@keyframes modalIn', 'translateX(72px)', 'screenForward .52s', 'body.reduce-motion .screen-enter-forward',
  '@media (prefers-reduced-motion:reduce)'])
  assert.ok(css.includes(marker), `Übergangs-Stil fehlt: ${marker}`);
// Übergänge dürfen Eingaben nicht blockieren
assert.ok(!css.includes('.screen-enter-forward{animation:screenForward .52s cubic-bezier(.22,.8,.3,1) both;pointer-events'),
  'Übergang blockiert Eingaben');
console.log('OK Client: Animations-Übergänge mit Richtung + Reduced-Motion');

// Musik + Geräusche: dunkler Loop, Karten-/Sonderkarten-/Klick-Töne, Optionen
for (const marker of ['musik-dunkel.ogg', 'musik-dunkel.mp3', 'function unlockAudio',
  'function applyAudioOptions', 'function observeAudioState', 'function sfxCard',
  'function sfxFlip', 'function sfxShuffle', 'function sfxCollect', 'function sfxClick',
  'SPECIAL_SFX', 'Karten- und Effekt-Geräusche',
  'Musik-Lautstärke', 'opt-music', 'opt-music-volume',
  'opt-sfx', 'wiz-music', 'wiz-music-volume', 'wiz-sfx',
  "musicVolume: vol('wiz-music-volume', 30)",
  'musicEl.loop = true',
  "window.addEventListener('pointerdown', unlockAudio)", 'visibilitychange'])
  assert.ok(appJs.includes(marker), `Audio-Marker fehlt: ${marker}`);
// Kombinierter „Geräusche-Lautstärke“-Regler ist entfernt (Dennis):
// Übrig bleiben die getrennten Regler für Karten-Effekte und
// Tasten-Töne plus Musik; der Geräusche-An/Aus-Schalter (opt-sfx)
// bleibt als Gesamt-Schalter bestehen. Die Spiel-Geräusche
// (Karten-Schlag/Mischen/Einsammeln/Aufdecken) hängen pegelmäßig
// am Karten-Effekte-Kanal (sfxMaster folgt fxVolume).
for (const banned of ['Geräusche-Lautstärke', 'opt-sfx-volume', 'opt-sfx-vol-label',
  'wiz-sfx-volume', 'sfxVolume'])
  assert.ok(!appJs.includes(banned), `Geräusche-Regler noch vorhanden: ${banned}`);
assert.ok(appJs.includes('if (sfxMaster) sfxMaster.gain.value = o.sfx ? (o.fxVolume / 100) * 0.9 : 0'),
  'Spiel-Geräusche-Kanal folgt nicht der Karten-Effekte-Lautstärke');
console.log('OK Client: Geräusche-Lautstärke-Regler entfernt, Spiel-Geräusche am Karten-Effekte-Kanal');
// Effekt-Geräusch für jede Sonderkarte plus Magier (zauberer) und Gaukler (narr)
for (const key of ['drache','fee','bombe','werwolf','jongleur','wolke','gestaltenwandler',
  'bannkreis','umkehr','farbwechsel','nebel','dieb','fluchweberin','bluttrinker','zauberer','narr'])
  assert.ok(new RegExp(`^  ${key}\\(\\)`, 'm').test(appJs), `Effekt-Geräusch fehlt: ${key}`);
// Klick-Töne: Menü/Zurück/Ansage, aber nicht auf Karten (eigenes Geräusch)
for (const marker of ["sfxClick('bid')", "sfxClick('back')", "sfxClick('normal')",
  "btn.classList.contains('hcard')", 'data-bid'])
  assert.ok(appJs.includes(marker) || marker === 'data-bid', `Klick-Marker fehlt: ${marker}`);
const ogg = fs.statSync(path.join(__dirname, '..', 'public', 'musik-dunkel.ogg'));
const mp3 = fs.statSync(path.join(__dirname, '..', 'public', 'musik-dunkel.mp3'));
assert.ok(ogg.size > 100000 && ogg.size < 3 * 1024 * 1024, 'Musik-OGG Größe unplausibel');
assert.ok(mp3.size > 100000 && mp3.size < 3 * 1024 * 1024, 'Musik-MP3 Größe unplausibel');
const swJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'sw.js'), 'utf8');
assert.ok(swJs.includes('/musik-dunkel.ogg'), 'Musik nicht im SW-Cache');
console.log('OK Client: Musik-Loop, Karten-/Sonderkarten-/Klick-Geräusche, Audio-Optionen');
// Musik-Zusatztext unter dem Musik-Schalter ist entfernt (Dennis) –
// Schalter + Lautstärke-Regler bleiben.
assert.ok(!appJs.includes('komplett Stille, auch im Intro'), 'Musik-Zusatztext ist noch vorhanden');
assert.ok(!appJs.includes('Dunkle Hintergrundmusik (Intro + Menü)'), 'Musik-Zusatztext ist noch vorhanden');
console.log('OK Client: Musik-Zusatztext entfernt, Schalter + Regler bleiben');

// Getrennte Lautstärke-Kanäle (Dennis): eigener Regler
// „Karten-Effekte“ nur für die Effekt-Töne der gespielten Karten
// und ein eigener Regler für die Tasten-Töne; die übrigen
// Spiel-Geräusche (Schlag/Mischen/Einsammeln/Aufdecken) hängen
// ohne eigenen Regler am Karten-Effekte-Kanal mit dran.
for (const marker of ['wiz-fx-volume', 'wiz-click-volume', 'opt-fx-volume', 'opt-click-volume',
  'opt-fx-vol-label', 'opt-click-vol-label', 'Karten-Effekte-Lautstärke', 'Tasten-Töne-Lautstärke',
  "fxVolume: vol('wiz-fx-volume', 60)", "clickVolume: vol('wiz-click-volume', 60)",
  'function withSfxBus', "withSfxBus('fx'", "withSfxBus('click'", 'function sfxBusNode',
  'fxBus.gain.value', 'clickBus.gain.value'])
  assert.ok(appJs.includes(marker), `Audio-Kanal-Marker fehlt: ${marker}`);
console.log('OK Client: getrennte Lautstärke-Kanäle (Karten-Effekte + Tasten-Töne)');

// Neue Effekt-Sounds für 9 Karten (Dennis): je Karte eine
// unverwechselbare Signatur im Code (die Klang-Probe selbst läuft
// im fx.test.js über die echte Sound-Kette).
for (const marker of ['f0: 2800, f1: 7400', // Klingentänzer: Klingen-Aufblitzen
  'tone(311, 622', // Mondbestie: dunkles Wolfsgeheul
  'bell(73.4, 1.9', // Bannkreis: tiefer Ritual-Glockenschlag
  'f0: 4200, f1: 480', // Umkehr: abwärts saugender Mystik-Klang
  'tone(1568, 2093, 1.1', // Irrlicht: schwebendes Fantasy-Gleiten
  'f0: 500, f1: 5400', // Farbwechsel: Prisma-Lichtwisch
  'tone(196, 98, 1.6', // Blauer Magier: tiefer Wasser-Sog
  'f0: 2600, f1: 420', // Dieb: schneller Schatten-Zug
  'tone(220, 440, 1.1', 'tone(440, 220, 1.1']) // Doppelgänger: Spiegel-Töne
  assert.ok(appJs.includes(marker), `Sound-Signatur fehlt: ${marker}`);
console.log('OK Client: 9 neue Effekt-Sound-Signaturen vorhanden');

// Intro-Musik: eigenes Stück, erster Tap startet sie im Intro, nächster
// Tap crossfadet in die Menü-Musik; Optionen gelten für beide.
for (const marker of ['musik-intro-v2.ogg', 'musik-intro-v2.mp3', 'function ensureIntroMusic',
  'function startIntroMusic', 'function tryIntroAutoplay', 'function crossfadeToMenuMusic',
  'introState', 'introSuppressDismiss', 'Nochmal tippen fürs Hauptmenü',
  "introEl.loop = false"])
  assert.ok(appJs.includes(marker), `Intro-Musik-Marker fehlt: ${marker}`);
for (const f of ['musik-intro-v2.ogg', 'musik-intro-v2.mp3']) {
  const st = fs.statSync(path.join(__dirname, '..', 'public', f));
  assert.ok(st.size > 50000 && st.size < 1024 * 1024, `${f} Größe unplausibel: ${st.size}`);
}
assert.ok(swJs.includes('/musik-intro-v2.ogg'), 'Intro-Musik nicht im SW-Cache');
assert.ok(swJs.includes('shadowtrick-v131'), 'SW-Cache-Version nicht erhöht');
assert.ok(swJs.includes('/app.js?v=131') && swJs.includes('/style.css?v=131'), 'Asset-Cache-Busting nicht erhöht');
for (const marker of ["center 74%/auto 118%", 'brightness(1.28) contrast(1.08)',
  'rgba(5,3,1,.10) 0%', 'rgba(5,3,1,.02) 30%'])
  assert.ok(css.includes(marker), `Hauptmenü-Hintergrund nicht nach oben/heller: ${marker}`);
assert.ok(!css.includes("url('/menu-bg.webp') center top/cover"),
  'Hauptmenü-Hintergrund zeigt noch die dunkle Bildoberkante');
for (const marker of ['Musik: An', 'Musik: Aus', 'opt-music-state', "sfxClick('primary')"])
  assert.ok(appJs.includes(marker), `Musik-Optionen/Klick-Marker fehlt: ${marker}`);
assert.ok(!appJs.includes('musicToggleHtml') && !appJs.includes('id="music-toggle"')
  && !appJs.includes('id="menu-music"') && !appJs.includes("$('#menu-music')"),
  'Musik-Schalter steht noch im Hauptmenü/in der Leiste');
assert.ok(!appJs.includes('Schnellschalter gibt es oben im Hauptmenü'),
  'Optionen behaupten noch einen Musik-Schnellschalter im Hauptmenü');
assert.ok(!css.includes('.music-toggle') && !css.includes('.strip-icon.music-off'),
  'Alter Musik-Schalter/Leisten-Symbol noch gestylt');
console.log('OK Client: Intro-Musik mit Crossfade ins Hauptmenü');

// Obere Leiste im Spiel: Runde + Ansagen-Summe groß, Über-/Unteransage
// farblich, verdeckte/geheime Ansagen nicht vorzeitig verraten.
for (const marker of ['game-info', 'round-info', 'bid-info', 'top-actions',
  'zu viel', 'zu wenig', 'genau aufgegangen', 'verdeckt abgegeben',
  'Deine Ansage:', 'ansagenClass'])
  assert.ok(appJs.includes(marker), `Topbar-Marker fehlt: ${marker}`);
for (const marker of ['.bid-info.over', '.bid-info.under', '.bid-info.exact', '.top-actions'])
  assert.ok(css.includes(marker), `Topbar-CSS fehlt: ${marker}`);
console.log('OK Client: obere Leiste mit Runde/Ansagen/Trumpf');

// Handy-Zurück: Wächter-Stapel in der Historie, Dialog im Spiel,
// eine Ebene zurück in Untermenüs, Hauptmenü ohne Dialog, kein Rauswurf
// auch bei schnellem Doppel-Zurück. Beenden-Button klar beschriftet.
for (const marker of ['function armBackGuard', 'function pushBackGuard',
  'function replenishBackGuard', 'BACK_GUARD_DEPTH = 8', 'backGuardDepth', 'quitDialogAt',
  'function handleBackButton', 'function detachToMainPreservingSeat',
  'shadowtrickGuard',
  "window.addEventListener('popstate', handleBackButton)",
  'Spiel wirklich beenden?', 'Weiter spielen', 'id="quit-yes">Spiel beenden',
  'id="pause-quit">✕ Spiel beenden', 'aria-label="Spiel beenden"',
  '>✕ Beenden</button>',
  'modalOpen = true', 'modalOpen = false'])
  assert.ok(appJs.includes(marker), `Zurück-Wächter-Marker fehlt: ${marker}`);
// Alter popstate-Rauswurf (Zurück ohne ?t= -> Hauptmenü/Spiel weg) ist raus
assert.ok(!appJs.includes("const t = new URLSearchParams(location.search).get('t');\n    if (t)"),
  'alter popstate-Handler wirft noch aus dem Spiel');
// Wächter wird nach jedem Zurück wieder obendrauf gelegt (keine Schleife,
// pushState löst kein popstate aus)
const hb = appJs.match(/function handleBackButton\(\) \{[\s\S]*?\n\}/);
assert.ok(hb && hb[0].trimEnd().endsWith('replenishBackGuard();\n}'),
  'handleBackButton füllt den Wächter-Stapel nicht wieder auf');
assert.ok(!appJs.includes('Du bist im Hauptmenü') && !appJs.includes('showMainBackHint'),
  'Hauptmenü-Zurück darf keinen Dialog mehr zeigen');
assert.ok(css.includes('.iconbtn.quit'), 'Beenden-Button-Stil fehlt');
console.log('OK Client: Handy-Zurück abgefangen (Stapel/Dialog/Ebene, kein Hauptmenü-Dialog)');

// QR-Scanner im Hauptmenü + Install-Button nur im Browser
for (const marker of ['function openQrScanner', 'id="menu-friends-online"', 'friends-online',
  'function stopQrScanner', 'function qrTableIdFromText', 'BarcodeDetector',
  'getUserMedia', 'facingMode', '/jsqr.js', 'window.jsQR',
  'Kamera-Berechtigung abgelehnt', 'kein Shadowtrick-Einladungscode',
  'ShadowtrickApp', "matchMedia('(display-mode: standalone)')",
  'navigator.standalone', 'btn.remove()',
  "isStandaloneApp() ? '' : `<button class=\"btn main-btn menu-install\" id=\"install-app\">"])
  assert.ok(appJs.includes(marker), `Scanner/Install-Marker fehlt: ${marker}`);
assert.ok(!appJs.includes('✓ App ist installiert'),
  'Install-Button darf in der App nicht mehr als „installiert“ stehen');
assert.ok(swJs.includes('/jsqr.js'), 'jsQR nicht im SW-Cache');
assert.ok(css.includes('.qr-box') && css.includes('.qr-frame'), 'Scanner-Stil fehlt');
console.log('OK Client: QR-Scanner, Install-Button nur im Browser');

// Fester APK-Download im Hauptmenü: immer im Browser sichtbar, nie in der
// APK-Hülle – und anders als der PWA-Install-Button NICHT an PWA-Status
// oder localStorage-Merker geknüpft (darüber war er bei Dennis weg).
for (const marker of ['id="download-app"', 'href="/SHADOWTRICK.apk"', '📱 App herunterladen',
  'menu-download', 'nativeAppInfo().native'])
  assert.ok(appJs.includes(marker), `APK-Download-Marker fehlt: ${marker}`);
assert.ok(css.includes('.menu-download'), 'Download-Eintrag-Stil fehlt');
// APK-Datei liegt in public/ und ist eine echte APK (ZIP-Magic „PK“)
const apkStat = fs.statSync(path.join(__dirname, '..', 'public', 'SHADOWTRICK.apk'));
assert.ok(apkStat.size > 100000, `public/SHADOWTRICK.apk zu klein: ${apkStat.size}`);
const apkHead = Buffer.alloc(2);
const apkFd = fs.openSync(path.join(__dirname, '..', 'public', 'SHADOWTRICK.apk'), 'r');
fs.readSync(apkFd, apkHead, 0, 2, 0); fs.closeSync(apkFd);
assert.strictEqual(apkHead.toString('latin1'), 'PK', 'public/SHADOWTRICK.apk ist keine APK/ZIP-Datei');
// Service Worker darf die APK nicht cachen (sonst droht veralteter Download)
assert.ok(swJs.includes("url.pathname === '/SHADOWTRICK.apk'"), 'SW-APK-Bypass fehlt');
const swCoreMatch = swJs.match(/const CORE = \[[\s\S]*?\];/);
assert.ok(swCoreMatch && !swCoreMatch[0].includes('SHADOWTRICK.apk'), 'APK darf nicht im SW-Kern-Cache liegen');
console.log('OK Client: APK-Download fest im Hauptmenü (nur Browser), APK-Datei + SW-Bypass');

// Profil + Rangliste im Hauptmenü (Buttons, Menüs, Avatare, Tabs)
for (const marker of ['ICONS.person} Profil', 'strip-icon" id="menu-ranking"', 'id="menu-profile"', 'id="menu-ranking"',
  'function profileMenu', 'function rankingMenu', 'function getProfile', 'function saveProfile',
  'function avatarHtml', 'avatar-grid', 'data-avatar', 'prof-name', 'prof-title', 'data-color',
  'ranking-tabs', 'data-ranking-tab', 'Online gegen Spieler', 'Bots · Lehrling',
  'Bots · Aufsteiger', 'Bots · Bannkreis-Meister', 'own-row', 'menu-grid',
  "enterScreen('profile')", "enterScreen('ranking')", '/api/ranking', '/api/profile',
  'profile: ident.profile', 'wiz-profile-id', 'wiz-avatar', 'Rangliste ('])
  assert.ok(appJs.includes(marker), `Profil/Rangliste-Marker fehlt: ${marker}`);
for (const marker of ['.avatar{', '.avatar.big', '.avatar.small', '.avatar-grid', '.ranking-tabs', '.menu-grid', 'tr.own-row'])
  assert.ok(css.includes(marker), `Profil/Rangliste-Stil fehlt: ${marker}`);
console.log('OK Client: Profil + Rangliste im Hauptmenü mit Avataren');

// Schwierigkeitsstufen heißen Lehrling, Aufsteiger,
// Bannkreis-Meister und Erzmagier – in Setup, Optionen,
// Lobby/Rangliste und Anleitung. Interne Keys:
// lehrling/schatten/bannkreis/erzmagier.
{
  const engineJs = fs.readFileSync(path.join(__dirname, '..', 'engine.js'), 'utf8');
  const rankingJs = fs.readFileSync(path.join(__dirname, '..', 'ranking.js'), 'utf8');
  const anleitungHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'anleitung.html'), 'utf8');
  for (const marker of ['>Lehrling</option>', '>Aufsteiger</option>', '>Bannkreis-Meister</option>',
    '>Erzmagier</option>',
    '🤖 Bots · Lehrling', '🤖 Bots · Aufsteiger', '🤖 Bots · Bannkreis-Meister', '🤖 Bots · Erzmagier',
    'Aufsteiger-Bots', 'Bonus (Lehrling 0, Aufsteiger 50, Bannkreis-Meister 100, Erzmagier 150)',
    'die Bots spielen auf der Stufe Lehrling'])
    assert.ok(appJs.includes(marker), `Schwierigkeits-Name fehlt in app.js: ${marker}`);
  for (const marker of ["label:'Lehrling'", "label:'Aufsteiger'", "label:'Bannkreis-Meister'",
    "label:'Erzmagier'",
    "lehrling: { label:'Lehrling'", "schatten: { label:'Aufsteiger'", "bannkreis: { label:'Bannkreis-Meister'",
    "erzmagier: { label:'Erzmagier'"])
    assert.ok(engineJs.includes(marker), `Schwierigkeits-Name fehlt in engine.js: ${marker}`);
  for (const marker of ['Gegen Bots · Lehrling', 'Gegen Bots · Aufsteiger', 'Gegen Bots · Bannkreis-Meister',
    'Gegen Bots · Erzmagier'])
    assert.ok(rankingJs.includes(marker), `Schwierigkeits-Name fehlt in ranking.js: ${marker}`);
  for (const marker of ['<strong>Lehrling</strong>',
    '<strong>Aufsteiger</strong>', '<strong>Bannkreis-Meister</strong>', '<strong>Erzmagier</strong>',
    'Klassen-Bonus (Lehrling 0, Aufsteiger 50, Bannkreis-Meister 100, Erzmagier 150)'])
    assert.ok(anleitungHtml.includes(marker), `Schwierigkeits-Name fehlt in der Anleitung: ${marker}`);
  const displaySources = appJs + serverJs + engineJs + rankingJs + anleitungHtml;
  for (const gone of ['Gaukler-Lehrling', 'Schatten-Spieler', 'Gaukler-Lehrlinge',
    'Gaukler-Lehrling – Einsteiger', 'Schatten-Spieler – Aufsteiger', 'Bannkreis-Meister – Profi',
    'Einsteiger: Bots machen Fehler', 'Aufsteiger: solide Bots', 'Profi: Bots zählen',
    '(Einsteiger – Bots machen Fehler', '(Aufsteiger – solide Bots', '(Profi – Bots zählen',
    'Schatten 50', 'Bannkreis 100)'])
    assert.ok(!displaySources.includes(gone), `alte/unerwünschte Schwierigkeits-Anzeige noch da: ${gone}`);
  for (const key of ['value="lehrling"', 'value="schatten"', 'value="bannkreis"', 'value="erzmagier"'])
    assert.ok(appJs.includes(key), `interner Schwierigkeits-Key fehlt: ${key}`);
  console.log('OK Client: Schwierigkeitsstufen Lehrling, Aufsteiger, Bannkreis-Meister, Erzmagier');
}

// Profil-Ansicht, Selfie, Install-Erkennung alter APKs
for (const marker of ['function profileEditMenu', 'function loadProfileStats', 'Profil bearbeiten',
  'Profil anlegen', 'Selfie machen', 'Bild wählen', 'function openSelfieCamera', 'wiz-avatar-img',
  'wiz-profile-created', 'wiz-installed-app', 'Niederlagen', 'Beste Siegesserie', 'facingMode'])
  assert.ok(appJs.includes(marker), `Profil/Selfie-Marker fehlt: ${marker}`);
assert.ok(appJs.includes('wv'), 'Android-WebView-Erkennung für alte APK fehlt');

// Selfie/Bildauswahl: Rechte erst auf Anfrage, Einstellungen-Button, Retry
for (const marker of ['selfie-retry', 'selfie-settings', 'Einstellungen öffnen',
  'Nochmal versuchen', 'function openNativeAppSettings', 'ShadowtrickNative',
  'Berechtigungen → Kamera → Zulassen'])
  assert.ok(appJs.includes(marker), `Selfie-Rechte-Marker fehlt: ${marker}`);
console.log('OK Client: Selfie-Rechte mit Einstellungen-Button und Retry');

// Profil-Ansicht aufgeräumt: Level+EP kompakt in der Kopf-Karte, EINE
// Liga-Karte, Statistik-Raster ohne Dubletten, Wertung „Online gegen
// Spieler“ statt „Ladder · …“, kein Staffel-Erklärsatz im Profil.
{
  const menuSrc = appJs.slice(appJs.indexOf('function profileMenu()'),
    appJs.indexOf('function loadProfileStats'));
  const headAt = menuSrc.indexOf('profile-view-head');
  assert.ok(headAt >= 0 && menuSrc.indexOf('profile-level-line') > headAt
    && menuSrc.indexOf('profile-ep-fill') > headAt,
    'Profil-Kopf: Level-Zeile und EP-Balken müssen in der Kopf-Karte stehen');
  const statsSrc = appJs.slice(appJs.indexOf('function loadProfileStats'),
    appJs.indexOf('function profileEditMenu'));
  assert.ok(!statsSrc.includes('<div class="level-box">'),
    'Profil: separate Level-Box ist noch da');
  assert.strictEqual((statsSrc.match(/<div class="level-box league-box/g) || []).length, 1,
    'Profil: genau eine Liga-Karte erwartet');
  for (const marker of ['profile-league-box', 'leagueLogo(myLeague.id)',
    'Liga ${myLeague.label}', 'Noch ${myLeague.pointsToNext} Punkte bis',
    "key === 'ladder' ? '⚔️ Online gegen Spieler'"])
    assert.ok(statsSrc.includes(marker), `Profil-Liga/Wertung-Marker fehlt: ${marker}`);
  for (const gone of ['EP gesamt', "stat(progress.level,", "stat(progress.xp,",
    "stat(ladder.points,", 'stat(myLeague.icon', 'Ladder · Online',
    'Staffel 1 ist die unterste'])
    assert.ok(!statsSrc.includes(gone), `Profil-Dublette/Altlast noch da: ${gone}`);
  for (const tile of ["stat(tot.games, 'Spiele')", "stat(tot.wins, 'Siege')",
    "stat(losses, 'Niederlagen')", "stat(quote + '%', 'Siegquote')",
    "'Beste Siegesserie'", "'Bester Ranglistenplatz'"])
    assert.ok(statsSrc.includes(tile), `Profil-Statistik-Kachel fehlt: ${tile}`);
  for (const marker of ['.profile-head-main{', '.profile-level-line{', '.profile-ep-bar{',
    '.profile-ep-sub{', '.profile-league-box .league-open-btn{'])
    assert.ok(css.includes(marker), `Profil-Kopf-Stil fehlt: ${marker}`);
  console.log('OK Client: Profil-Ansicht aufgeräumt, keine Dubletten');
}

// Automatischer Selfie-Filter: düsterer Hintergrund, Kontrast, Goldring.
for (const marker of ['loadAvatarBg', 'avatar-bg-feuerberge.webp', 'contrast(1.22)', 'destination-in', 'getImageData',
  'automatisch im Shadowtrick-Look'])
  assert.ok(appJs.includes(marker), `Selfie-Filter-Marker fehlt: ${marker}`);
console.log('OK Client: Automatischer Selfie-Filter');

// Getrennte Verarbeitung: Upload = Original ohne Filter/Hintergrund,
// Selfie = Filter + Feuerberge-Hintergrund.
for (const marker of ['function cropUploadToAvatar', 'cropUploadToAvatar(bmp', 'cropUploadToAvatar(img',
  '✓ Bild als Avatar übernommen – Original, ohne Filter.'])
  assert.ok(appJs.includes(marker), `Upload-Original-Marker fehlt: ${marker}`);
assert.ok(!appJs.includes('Bild als Avatar übernommen – automatisch im Shadowtrick-Look'),
  'Upload-Hinweis darf keinen Shadowtrick-Look mehr versprechen');
assert.ok(appJs.includes('✓ Selfie-Avatar übernommen – automatisch im Shadowtrick-Look.'),
  'Selfie-Hinweis mit Shadowtrick-Look fehlt');
{ // Upload-Funktion darf keinerlei Filter-/Hintergrund-Verarbeitung enthalten
  const start = appJs.indexOf('function cropUploadToAvatar');
  const end = appJs.indexOf('async function imageFileToAvatar');
  const uploadFn = appJs.slice(start, end);
  for (const banned of ['filter', 'loadAvatarBg', 'getImageData', 'destination-in', 'avatar-bg-feuerberge'])
    assert.ok(!uploadFn.includes(banned), `Upload-Funktion enthält verbotene Verarbeitung: ${banned}`);
  // Selfie-Pfad nutzt weiter die gestylte Verarbeitung
  assert.ok(appJs.includes('cropToAvatar(video'), 'Selfie nutzt nicht mehr cropToAvatar (mit Filter)');
}
console.log('OK Client: Upload ohne Filter, Selfie mit Filter getrennt');

// Neue Kartenrücken: echte Dark-Fantasy-Bildmotive (Weltenfresser, Irrlicht,
// Mondbestie, Bannkreis, Feuerberge, Tiefsee-Krake, Waldgeist,
// Wüsten-Sphinx) mit neuen Dateinamen statt der alten Farbflächen.
// Die Rücken-IDs bleiben gleich – Freischaltungen und Auswahl der
// Spieler migrieren dadurch von selbst.
for (const marker of ['rueck-urwyrm-v2.webp','rueck-bannkreis-v2.webp','rueck-feuerberge-v2.webp',
  'rueck-tiefsee-v2.webp','rueck-waldgeist-v2.webp','rueck-sphinx-v2.webp',
  "'standard','Standard'", "'phoenix','Feuerberge'", "'leviathan','Tiefsee-Krake'",
  "'baumriese','Waldgeist'", "'riesenadler','Wüsten-Sphinx'"])
  assert.ok(appJs.includes(marker), `Kartenrücken-Marker fehlt: ${marker}`);
for (const f of ['rueck-urwyrm-v2.webp','rueck-irrlicht-v2.webp','rueck-mondbestie-v2.webp',
  'rueck-bannkreis-v2.webp','rueck-feuerberge-v2.webp','rueck-tiefsee-v2.webp',
  'rueck-waldgeist-v2.webp','rueck-sphinx-v2.webp']) {
  const st = fs.statSync(path.join(__dirname, '..', 'public', 'cards', f));
  assert.ok(st.size > 5000, `${f} zu klein: ${st.size}`);
}
// Alte Farbflächen-Rücken sind ersetzt und gelöscht.
for (const f of ['rueck-drachen-schwarz.webp','rueck-fee-silber.webp','rueck-werwolf-mond.webp',
  'rueck-bannkreis-gold.webp','rueck-glut.webp','rueck-tiefsee.webp','rueck-wald.webp','rueck-wueste.webp']) {
  assert.ok(!fs.existsSync(path.join(__dirname, '..', 'public', 'cards', f)),
    `Alter Kartenrücken noch da: ${f}`);
  assert.ok(!appJs.includes(f) && !swJs.includes(f), `Alter Kartenrücken noch verdrahtet: ${f}`);
}
for (const f of ['rueck-urwyrm-v2.webp','rueck-irrlicht-v2.webp','rueck-mondbestie-v2.webp',
  'rueck-bannkreis-v2.webp','rueck-feuerberge-v2.webp','rueck-tiefsee-v2.webp',
  'rueck-waldgeist-v2.webp','rueck-sphinx-v2.webp'])
  assert.ok(swJs.includes('/cards/' + f), `Neuer Kartenrücken fehlt im SW-Cache: ${f}`);
// Kein abgeschnittenes/überlappendes Label mehr: Standard-Rücken heißt
// kurz „Standard“, Rücken-Buttons haben Umbruch-Regeln im CSS.
assert.ok(!appJs.includes("'standard','Shadowtrick'"), 'Standard-Rücken heißt noch „Shadowtrick“');
for (const marker of ['.cardback-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr))',
  '.cardback-btn span{display:block', 'overflow-wrap:anywhere', 'min-width:0;overflow:hidden'])
  assert.ok(css.includes(marker) || appJs.includes(marker), `Kartenrücken-Anzeige-Marker fehlt: ${marker}`);
console.log('OK Client: Neue Kartenrücken-Motive, alte ersetzt, Label-Anzeige repariert');
// Wochen-Challenge-Rücken (v129): drei neue Rücken (Mondphasen,
// Sternenrunen, Drachenauge) mit eigenen IDs/Dateien, in der
// Client-Liste, im SW-Cache und als echte Bilddateien vorhanden.
for (const marker of ["'mondphasen','Mondphasen','/cards/rueck-mondphasen.webp'",
  "'sternenrunen','Sternenrunen','/cards/rueck-sternenrunen.webp'",
  "'drachenauge','Drachenauge','/cards/rueck-drachenauge.webp'",
  "'Mondwächter','Sternenläufer','Drachenhüter'"])
  assert.ok(appJs.includes(marker), `Wochen-Rücken-Marker fehlt: ${marker}`);
for (const f of ['rueck-mondphasen.webp','rueck-sternenrunen.webp','rueck-drachenauge.webp']) {
  const st = fs.statSync(path.join(__dirname, '..', 'public', 'cards', f));
  assert.ok(st.size > 5000, `${f} zu klein: ${st.size}`);
  assert.ok(swJs.includes('/cards/' + f), `Wochen-Rücken fehlt im SW-Cache: ${f}`);
}
console.log('OK Client: Wochen-Challenge-Rücken verdrahtet (Liste, Dateien, SW-Cache)');
// Hauptmenü v129: Reihenfolge Schnelles Spiel → Spiel erstellen →
// Spiel beitreten, alle drei mit der flacheren Trio-Klasse im
// bestehenden Portal-Stil; Quick-Play-Funktion vorhanden.
{
  const iQ = appJs.indexOf('id="menu-quick"'), iP = appJs.indexOf('id="menu-play"'), iJ = appJs.indexOf('id="menu-join"');
  assert.ok(iQ > -1 && iQ < iP && iP < iJ, 'Hauptmenü-Reihenfolge falsch (Schnelles Spiel zuerst)');
  assert.strictEqual((appJs.match(/portal-play menu-trio/g) || []).length, 3, 'Alle drei Hauptknöpfe brauchen die Trio-Klasse');
  assert.ok(appJs.includes('async function quickPlay('), 'quickPlay fehlt');
  assert.ok(appJs.includes("pick(['basis', 'jubilaeum', 'dennis'])"), 'Quick-Play: Zufalls-Pack fehlt');
  assert.ok(appJs.includes("pick(['lehrling', 'schatten', 'bannkreis', 'erzmagier'])"), 'Quick-Play: Zufalls-Schwierigkeit fehlt');
  assert.ok(css.includes('.btn.main-btn.primary.menu-trio{padding:12px 14px;font-size:21px}'), 'Trio-CSS (flacher) fehlt');
  console.log('OK Client: Hauptmenü-Trio mit Schnellem Spiel, flacher, Portal-Stil');
}
// Ausgelöschte Sonderkarten (v129): Client unterdrückt Effekt +
// Sound per destroyedOnEntry, und die Riss-Einsaug-Animation hängt
// am echten Stich-Ergebnis (reason === 'bombe'), nicht an der
// bloßen Anwesenheit eines Riss im letzten Stich.
assert.ok(appJs.includes('function destroyedOnEntry('), 'destroyedOnEntry fehlt');
assert.ok(appJs.includes("s.lastTrick.reason === 'bombe'"), 'Riss-Einsaug-Animation nicht ans Stich-Ergebnis gebunden');
console.log('OK Client: Ausgelöschte Sonderkarten ohne Effekt/Sound verdrahtet');
assert.ok(!appJs.includes('id="menu-scan"'), 'QR-Scanner-Button noch im Hauptmenü');
console.log('OK Client: Freunde statt QR-Scanner im Hauptmenü');

// Profil fix / Gast mit GAST-Badge: mit Profil kein Namensfeld im
// Setup/Beitritt/Optionen, ohne Profil Gastfeld + Badge wie BOT.
for (const marker of ['function gameIdentity', 'function identityFieldHtml',
  'function identityFromField', 'function guestChip', 'guest-chip', '>GAST</span>',
  'wiz-guest-name',
  "localStorage.getItem('wiz-profile-created') === '1'"])
  assert.ok(appJs.includes(marker), `Profil/Gast-Marker fehlt: ${marker}`);
assert.ok(!appJs.includes('id="opt-name"'), 'Namensfeld noch in Optionen');
for (const gone of ['Du spielst als</label>', 'Profil ist fix', 'Dein Gastname',
  'Ohne Profil spielst du als Gast'])
  assert.ok(!appJs.includes(gone), `Anmerkungstext noch da: ${gone}`);
assert.ok(fs.statSync(path.join(__dirname, '..', 'public', 'avatar-bg-feuerberge.webp')).size > 5000,
  'Feuerberge-Hintergrund fehlt/zu klein');
assert.strictEqual((appJs.match(/id="name"/g) || []).length, 1,
  'Namensfeld nur noch im Gast-Zweig von identityFieldHtml');
assert.ok(css.includes('.chip.guest-chip') && css.includes('.identity-fixed'),
  'GAST-Badge/Profil-Anzeige nicht gestylt');
console.log('OK Client: Profil fix, Gast mit GAST-Badge');


// Spielernamen am Tisch vollständig lesbar: breites Badge, Schrift wird
// bei langen Namen kleiner und darf umbrechen – kein „...“ mehr.
for (const marker of ['function badgeNameClass', 'name-short', 'name-medium',
  'name-long', 'name-xlong', 'badgeNameClass(displayName(p))'])
  assert.ok(appJs.includes(marker), `Namens-Badge-Marker fehlt: ${marker}`);
for (const marker of ['width:min(148px,44vw)', '.seat.side-left{transform:translate(-36%,-50%)}',
  '.seat.side-right{transform:translate(-64%,-50%)}', 'grid-template-columns:22px minmax(0,1fr)',
  '.bname.name-xlong{font-size:11px}', 'overflow-wrap:anywhere'])
  assert.ok(css.includes(marker), `Namens-Badge-CSS fehlt: ${marker}`);
assert.ok(!css.includes('text-overflow:ellipsis'),
  'Spielernamen werden noch mit „...“ abgeschnitten');
// Bot-Namen und lange Profilnamen (bis 20 Zeichen) landen in lesbaren Stufen
const bnc = appJs.match(/function badgeNameClass[\s\S]*?\n\}/);
assert.ok(bnc, 'badgeNameClass gefunden');
const bctx = {};
vm.runInNewContext(bnc[0] + '; this.cls = badgeNameClass;', bctx);
for (const n of ['Nebelfee Morgana','Mondjäger Tharok','Höllenhund Fenris','Fluchweberin Lilith','Schattenhand Kael'])
  assert.ok(['name-short','name-medium'].includes(bctx.cls(n)), `${n} nicht lesbar gestuft`);
assert.strictEqual(bctx.cls('Magierjäger Spielername123456789 · Lv. 10'), 'name-xlong',
  'Titel + 20-Zeichen-Name + Level nicht in kleinster Stufe');
console.log('OK Client: Spielernamen am Tisch vollständig lesbar');

// Stich-Anzeige in den Spieler-Boxen: kompakte Bruch-Zahl
// gemacht/angesagt statt der Punkte-Reihe (Dennis) – Gelb unter der
// Ansage, Grün bei genau voller Ansage, Rot bei zu vielen Stichen.
// Ohne Ansage (bid null) und bei geheimer Stichzahl keine Anzeige.
{
  const tf = appJs.match(/function trickFraction[\s\S]*?\n\}/);
  assert.ok(tf, 'trickFraction in app.js gefunden');
  const tctx = {};
  vm.runInNewContext(tf[0] + '; this.frac = trickFraction;', tctx);
  const under = tctx.frac({ bid: 2, tricks: 0 });
  assert.ok(under.includes('>0/2<'), 'Bruch-Text drunter fehlt: ' + under);
  assert.ok(under.includes('trick-fraction under'), 'Farbklasse Gelb (under) fehlt: ' + under);
  const exact = tctx.frac({ bid: 2, tricks: 2 });
  assert.ok(exact.includes('>2/2<'), 'Bruch-Text genau fehlt: ' + exact);
  assert.ok(exact.includes('trick-fraction exact'), 'Farbklasse Grün (exact) fehlt: ' + exact);
  const over = tctx.frac({ bid: 2, tricks: 3 });
  assert.ok(over.includes('>3/2<'), 'Bruch-Text drüber fehlt: ' + over);
  assert.ok(over.includes('trick-fraction over'), 'Farbklasse Rot (over) fehlt: ' + over);
  assert.strictEqual(tctx.frac({ bid: null, tricks: 0 }), '', 'ohne Ansage keine Bruch-Anzeige');
  assert.strictEqual(tctx.frac({ bid: 2, tricks: null }), '', 'bei geheimer Stichzahl keine Bruch-Anzeige');
  assert.ok(appJs.includes('${trickFraction(p)}'), 'Badge nutzt die Bruch-Anzeige nicht');
  assert.ok(!appJs.includes('function dots(p)'), 'alte Punkte-Reihe (dots) noch im Client');
  assert.ok(!appJs.includes('class="dots"'), 'alte Punkte-Reihe wird noch gerendert');
  for (const marker of ['.trick-fraction.under{color:#f2c531}', '.trick-fraction.exact{color:#62d06f}', '.trick-fraction.over{color:#ff6a55}'])
    assert.ok(css.includes(marker), `Bruch-Farbe fehlt im CSS: ${marker}`);
  console.log('OK Client: Stich-Bruch-Anzeige 0/2 mit Gelb/Grün/Rot, keine Punkte-Reihe mehr');
}

// Login-Challenge (v129): kompakter Block im Tages-Challenge-Bereich,
// Fortschritt + Belohnung, Geschafft-Zeile, Gast-Hinweis, Titel in der
// UNLOCK_TITLES-Liste (im Profil wählbar).
for (const marker of ['id="login-box"', 'Login-Challenge', 'von 3 Tagen', 'Treuer Schatten',
  'Geschafft ✓', 'Die Login-Challenge braucht ein Profil', 'data.loginChallenge'])
  assert.ok(appJs.includes(marker), `Login-Challenge-Marker fehlt: ${marker}`);
assert.ok(appJs.includes("'Treuer Schatten'"), 'Login-Titel fehlt in UNLOCK_TITLES');
assert.ok(serverJs.includes('loginChallenge'), 'Server liefert den Login-Status nicht aus');
assert.ok(serverJs.includes('recordLoginChallenge'), 'Server verbucht den Tages-Login nicht');
console.log('OK Client: Login-Challenge-Block + Gast-Hinweis + Titel');

// Kein kurzer Neustart beim Spielstart: kein Auto-Reload bei neuem
// Service Worker, keine Menü-Reanimation nach dem Intro, veraltete
// Polling-Antworten werfen den Bildschirm nicht zurück. Einzige
// erlaubte Reload-Stelle ist der bewusste Klick auf „Seite neu laden“
// in der Verbindungs-Leiste (letzter Ausweg nach Fehl-Resets, v114) –
// automatisch darf die Seite sich weiterhin NIE neu laden.
const reloadUses = appJs.match(/location\.reload/g) || [];
assert.strictEqual(reloadUses.length, 1, 'genau eine Reload-Stelle erlaubt (nur der Leisten-Knopf)');
assert.ok(appJs.includes('lb.onclick = () => location.reload()'),
  'die einzige Reload-Stelle muss der bewusste Leisten-Knopf sein');
assert.ok(!appJs.includes('controllerchange'), 'controllerchange-Reload noch da');
assert.ok(!appJs.includes("animateScreen('fade'); // Hauptmenü"),
  'Menü wird nach Intro erneut animiert');
for (const marker of ['function shouldApplyPoll', 'let pollSeq = 0', 'const seq = ++pollSeq',
  'tickTable !== tableId', 's.version < lastVersion'])
  assert.ok(appJs.includes(marker), `Polling-Stale-Guard fehlt: ${marker}`);
const sap = appJs.match(/function shouldApplyPoll[\s\S]*?\n\}/);
assert.ok(sap, 'shouldApplyPoll gefunden');
const sctx = {};
vm.runInNewContext(sap[0] + '; this.apply = shouldApplyPoll;', sctx);
assert.strictEqual(sctx.apply(3, 3, 10, 9), true, 'frische Antwort muss gelten');
assert.strictEqual(sctx.apply(2, 3, 10, 9), false, 'überholte Antwort muss verworfen werden');
assert.strictEqual(sctx.apply(3, 3, 8, 9), false, 'ältere Version muss verworfen werden');
console.log('OK Client: kein kurzer Neustart beim Spielstart');


// Handkarten in der Vorhersage hell: Abdunkelung nur im Spielzug.
assert.ok(appJs.includes("state.phase==='playing' ? '' : 'hand-bright'"),
  'Handkarten werden in der Ansagephase noch abgedunkelt');
assert.ok(css.includes('.hand.hand-bright .hcard:not(.legal):not(.static){opacity:1}'),
  'Helle Handkarten in der Ansagephase fehlen im CSS');
console.log('OK Client: Handkarten in der Vorhersage hell und lesbar');

// Punkte-/Rundenende: zentriert im Tischbereich, keine Sitze/Handkarten
// darunter, alle Spalten sichtbar, Namen vollständig, Buttons erreichbar.
for (const marker of ['score-stage', 'score-overlay', 'score-panel', 'score-table',
  'score-player-inner', '<th>Spieler</th><th>Ansage</th><th>Stiche</th><th>Runde</th><th>Gesamt</th>',
  "['roundEnd','gameEnd'].includes(state.phase) ? [] : state.players",
  'id="next">Nächste Runde', 'id="rematch"', 'id="again">Neues Spiel'])
  assert.ok(appJs.includes(marker), `Punkte-Menü-Marker fehlt: ${marker}`);
assert.ok(!appJs.includes('class="table-overlay"'),
  'Punkte-Tabelle liegt noch als Overlay über dem Spielfeld');
for (const marker of ['.table.score-stage{display:flex;align-items:center;justify-content:center',
  '.score-overlay{position:relative', 'width:min(100%,520px)', 'max-height:100%',
  'table-layout:fixed', 'col.col-player{width:42%}', '.score-name{',
  'overflow-wrap:anywhere', '.end-actions .btn{flex:1 1 132px'])
  assert.ok(css.includes(marker), `Punkte-Menü-CSS fehlt: ${marker}`);
console.log('OK Client: Punkte-/Rundenende zentriert, vollständig, ohne Überlagerung');

// Hauptmenü-Lobby: Symbol-Leiste, Sozialmenü, alle Profile, Gäste lesen.
for (const marker of ['id="lobby-box"', 'Spieler online', 'Spiele online',
  'id="menu-chat"', 'id="menu-players"', 'function openLobby', 'Sozialmenü',
  'data-lobby-tab="chat"', 'data-lobby-tab="online"', 'data-lobby-tab="all"', 'Alle Profile',
  'id="lobby-chat-list"', 'id="lobby-chat-input"', 'id="lobby-chat-send"',
  'id="lobby-profile-list"', 'Als Gast kannst du mitlesen', 'function stopLobbyChat',
  'function startLobbyPolling', '/api/lobby', '/api/chat', 'guestPresenceId',
  'data-friend-add', 'data-friend-invite', 'data-friend-accept', 'data-friend-decline', 'presenceSessionId',
  'wiz-presence-session-id', 'deviceId', 'leavePresence', "window.addEventListener('pagehide', leavePresence)",
  'setInterval(heartbeat, 3000)', 'presenceVersion:2', 'presenceIsActive', "screen:presenceScreen()", 'Gerade online', 'Gast (ohne Profil)'])
  assert.ok(appJs.includes(marker), `Lobby-Marker fehlt: ${marker}`);
for (const marker of ['.lobby-box{', '.strip-icon{', '.modal-box.lobby-modal',
  '.lobby-chat-list', '.chat-row.own', '.lobby-profile-row'])
  assert.ok(css.includes(marker), `Lobby-CSS fehlt: ${marker}`);
console.log('OK Client: Hauptmenü-Lobby mit Symbol-Leiste, Sozialmenü und Profil-Liste');

// Sozialmenü: vier gleichrangige Reiter (Chat / Gerade online /
// Alle Profile / Freunde), kein verschachtelter Listen-Umschalter.
// Jeder Reiter zeigt direkt seine Ansicht, immer nur eine Liste.
{
  for (const marker of ['data-lobby-tab="chat">${ICONS.chat} Chat</button>',
    'data-lobby-tab="online">${ICONS.person} Gerade online</button>',
    'data-lobby-tab="all">${ICONS.friends} Alle Profile</button>',
    'data-lobby-tab="friends">${ICONS.friends} Freunde</button>',
    "['chat', 'online', 'all', 'friends'].includes(tab)",
    "lobbyTab === 'online'", "lobbyTab === 'all'", "lobbyTab === 'friends'",
    'id="lobby-friends-pane"', 'function loadLobbyFriends', 'function socialFriendRow',
    'data-friend-add', 'data-friend-remove', 'data-friend-invite', 'data-friend-dm', 'data-friend-join',
    "$('#menu-players').onclick = () => openLobby('online')",
    "$('#menu-chat').onclick = () => openLobby('chat')"])
    assert.ok(appJs.includes(marker), `Lobby-Reiter-Marker fehlt: ${marker}`);
  for (const gone of ['lobbyListTab', 'data-lobby-list', 'lobby-list-tabs',
    'data-lobby-tab="profiles"', "openLobby('profiles')"])
    assert.ok(!appJs.includes(gone), `Alter Lobby-Umschalter noch vorhanden: ${gone}`);
  const renderAt = appJs.indexOf('function renderLobbyModal(data)');
  const renderSrc = appJs.slice(renderAt, appJs.indexOf('function bindLobbyProfileActions()', renderAt));
  assert.ok(renderSrc.includes("Gerade online (${onlinePeople.length})")
    && renderSrc.includes("'<h3 class=\"menu-subheading\">Alle Profile</h3>'"),
    'Beide Listen-Überschriften fehlen im Render-Code');
  assert.ok(!renderSrc.includes("onlineHtml"),
    'Online- und Profil-Liste werden noch gestapelt gerendert');
  console.log('OK Client: Sozialmenü mit vier Reitern, nur eine Liste sichtbar');
}

// Kein doppelter „Alle Profile“-Button: Nur der gleichrangige Reiter im
// Lobby-Fenster heißt so – kein toter Doppel-Button.
{
  const labelCount = (appJs.match(/Alle Profile<\/button>/g) || []).length;
  assert.strictEqual(labelCount, 1, '„Alle Profile“ kommt als Button mehrfach vor');
  assert.ok(appJs.includes('data-lobby-tab="all">${ICONS.friends} Alle Profile</button>'),
    'Funktionierender Alle-Profile-Reiter fehlt');
  console.log('OK Client: Genau ein Alle-Profile-Button, kein Doppel-Button');
}

// Hauptmenü: Statusleiste fest am oberen Bildschirmrand, volle Breite
// ohne Rechts-Überstand; Startbutton brennt nur in sich selbst.
{
  const menuAt = appJs.indexOf('function mainMenu()');
  const stripAt = appJs.indexOf('lobby-box lobby-strip', menuAt);
  const bannerAt = appJs.indexOf('bannerHtml(false)', menuAt);
  const playAt = appJs.indexOf('portal-play', menuAt);
  assert.ok(stripAt > menuAt && stripAt < bannerAt && bannerAt < playAt,
    'Leiste steht nicht ganz oben vor Banner und Startbutton');
  for (const marker of ['function portalToSetup(btn)', "btn.classList.add('burning')",
    "btn.classList.remove('burning')", 'void btn.offsetWidth',
    "btn.setAttribute('aria-disabled', 'true')",
    'skipNextScreenAnimation = true', '}, 900);',
    'motionReduced() || !btn', "$('#menu-play').onclick = e => portalToSetup(e.currentTarget)",
    'portal-play-label', 'id="menu-close"', 'function closeGameFromMenu',
    'function doCloseGame', 'ShadowtrickNative.closeApp', 'window.close()',
    'function nativeAppInfo', '__shadowtrickNativeApp', 'ShadowtrickApp\\/',
    'info.canClose', 'info.native', 'App-Version zu alt',
    'zu alt zum Schließen per Knopf',
    '.main-menu > *:not(.lobby-strip)', "$('#menu-close').onclick = closeGameFromMenu"])
    assert.ok(appJs.includes(marker), `Button-Flammen-Marker fehlt: ${marker}`);
  for (const gone of ['portal-transition', 'portal-zoom', 'portal-fog',
    'portal-embers', 'portal-ring'])
    assert.ok(!appJs.includes(gone) && !css.includes(gone),
      `Schwerer Vollbild-Übergang noch vorhanden: ${gone}`);
  // Schließen-Reihenfolge in doCloseGame: erst APK-Brücke, dann
  // „App zu alt“ (erkannte App ohne Schließ-Brücke), erst danach der
  // Browser-Fallback „Fast geschlossen“ – der darf in der App nie kommen.
  {
    const at = appJs.indexOf('function doCloseGame()');
    const src = appJs.slice(at, appJs.indexOf('let presenceTimer', at));
    const iBridge = src.indexOf('ShadowtrickNative.closeApp()');
    const iOld = src.indexOf('App-Version zu alt');
    const iBrowser = src.indexOf('Fast geschlossen');
    assert.ok(iBridge > 0 && iOld > iBridge && iBrowser > iOld,
      'Schließen-Wege in falscher Reihenfolge (Brücke → alte App → Browser)');
    assert.ok(src.indexOf('window.close()') > iOld,
      'window.close() darf erst nach der App-Erkennung kommen');
    console.log('OK Client: X-Schließen – APK-Brücke vor Browser-Fallback');
  }
  for (const marker of ['.lobby-box.lobby-strip{position:fixed;top:0;left:0;right:0',
    'width:100%;max-width:100vw;min-width:0;margin:0;overflow:hidden',
    'env(safe-area-inset-top,0px)', 'env(safe-area-inset-right,0px)',
    'env(safe-area-inset-left,0px)', 'border-radius:0',
    '.main-menu{width:100%;max-width:100%;min-width:0;overflow-x:clip',
    '.portal-play{', "url('/portal-start.webp')",
    '.portal-play.burning{opacity:1!important;pointer-events:none;animation:portalButtonBurn .9s',
    '.portal-play.burning::before{animation:shadowFlames .9s',
    '.portal-play.burning::after{animation:shadowFlamesInner .9s',
    'mix-blend-mode:screen',
    '@keyframes shadowFlames', '@keyframes shadowFlamesInner',
    'body.reduce-motion .portal-play.burning', '.strip-icon.menu-close{'])
    assert.ok(css.includes(marker), `Statusleisten-/Flammen-CSS fehlt: ${marker}`);
  // Echtes Feuer statt buntem Zauberfeuer: Flammen/Glow nur in
  // Rot/Orange/Gelb/Gold, kein Violett, Grün oder Blau im Button-CSS.
  const flameCss = css.slice(css.indexOf('.portal-play::before'),
    css.indexOf('@keyframes portalLabelBurn'));
  for (const bunt of ['126,58,237', '76,29,149', '196,141,255', '167,139,250',
    '110,70,200', '150,110,255'])
    assert.ok(!css.includes(bunt), `Bunte Zauberfarbe noch im Button-CSS: ${bunt}`);
  for (const feuer of ['rgba(255,90,10', 'rgba(198,38,4', 'rgba(255,214,102',
    'rgba(255,232,150', 'rgba(255,120,25'])
    assert.ok(flameCss.includes(feuer) || css.includes(feuer),
      `Echte Feuerfarbe fehlt: ${feuer}`);
  const portalFn = appJs.slice(appJs.indexOf('function portalToSetup(btn)'),
    appJs.indexOf('function mainMenu()'));
  assert.ok(!portalFn.includes('btn.disabled'),
    'Startbutton wird disabled und Flammen dadurch abgedunkelt');
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', 'portal-start.webp')),
    'Portal-Bild fehlt in public/');
  console.log('OK Client: Statusleiste bündig oben, Zauberer-Feuer nur im Startbutton');
}

// Hauptmenü testweise: Banner direkt unter der fixierten Leiste als
// erstes Element – das Hauptmenü dockt oben an statt am Bildschirmende.
{
  const menuAt = appJs.indexOf('function mainMenu()');
  const menuEnd = appJs.indexOf('function profileMenu()', menuAt);
  const menuSrc = appJs.slice(menuAt, menuEnd);
  assert.ok(menuSrc.includes("app.className = 'home menu-top'"),
    'Hauptmenü setzt die Oben-Klasse nicht');
  const stripAt = menuSrc.indexOf('lobby-box lobby-strip');
  const bannerAt = menuSrc.indexOf('${bannerHtml(false)}');
  assert.ok(stripAt >= 0 && bannerAt > stripAt,
    'Banner ist im Hauptmenü nicht das erste Element nach der Leiste');
  assert.ok(menuSrc.indexOf('id="invite-box"') > bannerAt
    && menuSrc.indexOf('id="menu-play"') > bannerAt,
    'Banner steht nicht vor Einladungs-Box und Startbutton');
  assert.ok(css.includes('#app.home.menu-top{justify-content:flex-start}'),
    'CSS für oben angedocktes Hauptmenü fehlt');
  assert.ok(css.includes('.main-menu .menu-banner{margin:4px 0 10px;'),
    'Banner-Abstand im Hauptmenü fehlt');
  console.log('OK Client: Banner direkt unter der Spieler-online-Leiste');
}


// Titel vor Name, Level hinter Name, EP/Ladder-Anzeige.
for (const marker of ['function displayName', 'Magierjäger Dennis · Lv. 7',
  'displayName(m, { own:m.own })', 'displayName(p, { own:p.own })',
  'displayName(r, { own:r.id===me.id })', 'displayName(state.players[a.seat])',
  "['ladder','⚔️ Online gegen Spieler']", "rankingMenu('ladder')",
  'level-box', 'level-bar', '${ladder.points} Punkte', 'Levelaufstieg',
  '⭐ EP:', '⚔️ Punkte:', 'cacheOwnProgress', 'progressFromXp',
  'Gast · ohne EP/Punkte', 'jeder Erfolg gibt +'])
  assert.ok(appJs.includes(marker), `Titel/Level/Ladder-Marker fehlt: ${marker}`);
for (const marker of ['.level-box{', '.level-bar{', '.level-bar span{', '.award-box'])
  assert.ok(css.includes(marker), `Titel/Level/Ladder-Stil fehlt: ${marker}`);
const dn = appJs.match(/function displayName[\s\S]*?\n\}/);
assert.ok(dn, 'displayName gefunden');
const dctx = {};
vm.runInNewContext(dn[0] + '; this.fmt = displayName;', dctx);
assert.strictEqual(dctx.fmt({ title:'Magierjäger', name:'Dennis', level:7 }),
  'Magierjäger Dennis · Lv. 7');
assert.strictEqual(dctx.fmt({ title:'Gast', name:'Kalle', isGuest:true, level:7 }), 'Kalle');
assert.strictEqual(dctx.fmt({ title:'Nebelfee', name:'Morgana', isBot:true }), 'Nebelfee Morgana');
console.log('OK Client: Titel vor Name, Level hinter Name, EP/Ladder');

// Fortschritts-Backup: Client sichert den Fortschritt lokal und stellt
// ihn nach einem Server-Verlust wieder her (kein Downgrade der lokalen
// Sicherung durch einen leeren Serverstand).
for (const marker of ['wiz-progress-backup', 'function loadProgressBackup',
  'function saveProgressBackup', 'function restoreProgressBackup',
  '/api/profile/restore', 'Kein Downgrade', 'out.snapshot) saveProgressBackup'])
  assert.ok(appJs.includes(marker), `Fortschritts-Backup-Marker fehlt: ${marker}`);
console.log('OK Client: Fortschritts-Backup lokal + Restore');

// Private Nachrichten an Freunde: Button in „Alle Profile“ und im
// Freunde-Menü, eigenes Chat-Fenster mit Verlauf und Senden.
for (const marker of ['data-friend-dm', 'data-fo-dm', 'function openDm',
  'function loadDm', '/api/dm', '✉ Nachricht', 'Privat – das seht nur ihr beide'])
  assert.ok(appJs.includes(marker), `DM-Marker fehlt: ${marker}`);
console.log('OK Client: Private Nachrichten an Freunde');

// Freunde-Ansichten ohne Spieler-Liste (Dennis): Im Sozialmenü-Tab
// „Freunde“ und im Freunde-Bildschirm stehen nur Freunde + Anfragen.
// Spieler suchen/schicken geht über „Alle Profile“. Dazu das rote
// Anfragen-Badge oben links am Freunde-Symbol (DM-Badge bleibt rechts).
{
  for (const gone of ['id="friend-candidates"', 'id="lobby-friend-candidates"',
    '<label>Spieler suchen</label>', 'id="lobby-friend-q"', 'id="friend-q"'])
    assert.ok(!appJs.includes(gone), `Spieler-Liste/Suche noch in Freunde-Ansicht: ${gone}`);
  for (const marker of ['Spieler findest du im Tab „Alle Profile“',
    'Spieler findest du im Sozialmenü im Tab „Alle Profile“',
    'data-lobby-tab="all">${ICONS.friends} Alle Profile</button>'])
    assert.ok(appJs.includes(marker), `Freunde-Hinweis/Alle-Profile-Tab fehlt: ${marker}`);
  // Badge-Logik: eigene rote Zahl für Anfragen, per Heartbeat aktuell
  for (const marker of ['function setReqBadge', "querySelector('.req-badge')",
    "setReqBadge($('#menu-friends-online')", 'noteFriendRequests(out.friendRequestsIn || 0)'])
    assert.ok(appJs.includes(marker), `Anfragen-Badge-Marker fehlt: ${marker}`);
  assert.ok(css.includes('.req-badge{'), 'Anfragen-Badge-Stil fehlt');
  assert.ok(css.includes('.dm-badge{'), 'DM-Badge-Stil muss bleiben');
  // DM-Badge weiter am selben Symbol (oben rechts), Anfragen oben links
  assert.ok(appJs.includes("setStripBadge($('#menu-friends-online'), lastUnreadDm.total || 0"),
    'DM-Badge muss am Freunde-Symbol bleiben');
  console.log('OK Client: Freunde-Ansicht ohne Spieler-Liste, Anfragen-Badge am Freunde-Symbol');
}

// DM-Benachrichtigung muss bei JEDER neuen Nachricht feuern, nicht nur
// bei der ersten (Dennis/Sophia: „die ersten kamen super schnell mit
// Zeichen, danach nicht mehr“). Ursache war das nie zurückgesetzte
// dmFriendId nach dem Schließen des DM-Fensters. Hier wird die echte
// updateDmNotice-Logik mit einer Nachrichten-Folge durchgespielt.
{
  const dmSrc = appJs.match(/function updateDmNotice\(unread\) \{[\s\S]*?\n\}/);
  assert.ok(dmSrc, 'updateDmNotice in app.js gefunden');
  const toasts = [], badges = [];
  let dmListOpen = false;
  const dctx = {
    lastUnreadDm: { total: 0, byFriend: {} }, lastDmToastId: 0, dmFriendId: null,
    setStripBadge: (btn, n) => badges.push(n),
    showDmToast: latest => toasts.push(latest.id),
    $: sel => (sel === '#dm-list' && dmListOpen) ? {} : null,
  };
  vm.runInNewContext(dmSrc[0] + '; this.notice = updateDmNotice;', dctx);
  const msg = (id, fromId) => ({ total: 1, byFriend: { [fromId]: 1 },
    latest: { id, fromId, fromName: 'Freund', text: 'hi', at: id } });
  dctx.notice(msg(5, 'A'));
  assert.deepStrictEqual(toasts, [5], 'erste Nachricht: Toast');
  // DM-Fenster mit A offen -> kein Toast, Zählerstand wandert mit
  dctx.dmFriendId = 'A'; dmListOpen = true;
  dctx.notice(msg(6, 'A'));
  assert.deepStrictEqual(toasts, [5], 'offenes DM-Fenster mit dem Absender: kein Toast');
  // Fenster geschlossen (closeModal setzt dmFriendId zurück) -> Toast wieder
  dctx.dmFriendId = null; dmListOpen = false;
  dctx.notice(msg(7, 'A'));
  assert.deepStrictEqual(toasts, [5, 7], 'nach Schließen: nächste Nachricht toastet wieder');
  dctx.notice(msg(8, 'A'));
  assert.deepStrictEqual(toasts, [5, 7, 8], 'auch die Nachricht danach toastet');
  // Anderer Absender, während DM mit A offen ist -> Toast
  dctx.dmFriendId = 'A'; dmListOpen = true;
  dctx.notice(msg(9, 'B'));
  assert.deepStrictEqual(toasts, [5, 7, 8, 9], 'Nachricht von B trotz offenem DM mit A: Toast');
  dctx.dmFriendId = null; dmListOpen = false;
  dctx.notice(msg(10, 'B'));
  assert.deepStrictEqual(toasts, [5, 7, 8, 9, 10], 'Folge-Nachricht von B toastet auch');
  assert.ok(badges.length >= 6 && badges.every(n => n === 1), 'Badge wird bei jeder Nachricht gesetzt');
  // closeModal räumt den DM-Zustand wirklich auf
  assert.ok(appJs.includes('stopDmPolling(); dmFriendId = null;'),
    'closeModal muss DM-Polling stoppen und dmFriendId zurücksetzen');
  console.log('OK Client: DM-Benachrichtigung feuert bei jeder neuen Nachricht');
}

// Dieb-Farbanzeige (Dennis: „kein Trumpf, er spielt Dieb – auf welche
// Farbe ist das? Da steht nix“): Die abgeleitete Farbe (Trumpf oder
// aufgespielte Farbe) steht direkt an der Tischkarte, auch in
// Großansicht und letztem Stich. Solange der Dieb als Ausspiel ohne
// Trumpf noch farblos ist, steht das ausdrücklich dabei – und sobald
// die erste Zahlenkarte fällt, zieht die Anzeige auf diese Farbe um.
// Hier läuft die echte Client-Logik (ledSuitOf/derivedSuit*) durch.
{
  const cardsJson = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'cards.json'), 'utf8'));
  const parts = [];
  for (const fn of ['ledSuitOf', 'derivedSuitInfo', 'derivedSuitBadge', 'derivedSuitSuffix', 'derivedZoomSuit']) {
    const m = appJs.match(new RegExp(`function ${fn}\\([\\s\\S]*?\\n\\}`));
    assert.ok(m, `${fn} in app.js gefunden`);
    parts.push(m[0]);
  }
  const dctx = { CARDS: cardsJson, SUIT_LABEL: { rot: 'Rot', blau: 'Blau', gruen: 'Grün', gelb: 'Gelb' } };
  vm.runInNewContext(parts.join('\n') + '; this.info = derivedSuitInfo; this.badge = derivedSuitBadge; this.suffix = derivedSuitSuffix; this.zoom = derivedZoomSuit;', dctx);
  const dieb = { seat: 0, cardId: 'sonder-dieb', choice: null };
  // (VM-Objekte: Felder einzeln vergleichen statt deepStrictEqual)
  // 1) Dieb als Ausspiel, kein Trumpf: noch farblos
  let info = dctx.info(dieb, [dieb], null, false);
  assert.ok(info && info.suit === null && !info.trump, 'Dieb allein ohne Trumpf ist farblos');
  assert.ok(dctx.badge(dieb, [dieb], null, false).includes('Noch keine Farbe'), 'Farblos-Badge am Tisch');
  assert.ok(dctx.suffix(dieb, [dieb], null, false).includes('noch keine Farbe'), 'Farblos-Text im letzten Stich');
  assert.strictEqual(dctx.zoom(dieb, [dieb], null, false), 'none', 'Zoom zeigt Farblos-Hinweis');
  // 2) Erste Zahlenkarte (Rot 5) fällt: Dieb zählt ab jetzt als 7 in Rot
  const trick2 = [dieb, { seat: 1, cardId: 'rot-05', choice: null }];
  info = dctx.info(dieb, trick2, null, false);
  assert.ok(info && info.suit === 'rot' && !info.trump, 'Erste Zahlenkarte setzt die Dieb-Farbe');
  assert.ok(dctx.badge(dieb, trick2, null, false).includes('Rot'), 'Badge zeigt jetzt Rot');
  assert.ok(dctx.suffix(dieb, trick2, null, false).includes('zählt als 7 in Rot'), 'Text: zählt als 7 in Rot');
  assert.strictEqual(dctx.zoom(dieb, trick2, null, false), 'rot', 'Zoom zeigt Rot');
  // 3) Klingentänzer-Farbwahl setzt die Farbe ebenfalls
  const trick3 = [dieb, { seat: 1, cardId: 'sonder-jongleur', choice: 'gruen' }];
  info = dctx.info(dieb, trick3, null, false);
  assert.ok(info && info.suit === 'gruen', 'Klingentänzer-Wahl setzt Dieb-Farbe');
  // 4) Mit Trumpf zählt der Dieb immer in Trumpffarbe
  info = dctx.info(dieb, [dieb], 'blau', false);
  assert.ok(info && info.suit === 'blau' && info.trump === true, 'Dieb zählt in Trumpffarbe');
  assert.ok(dctx.suffix(dieb, [dieb], 'blau', false).includes('zählt als 7 in Blau (Trumpf)'), 'Trumpf-Text');
  // 5) Dieb nicht als Ausspiel: Farbe der angespielten Karte
  const trick5 = [{ seat: 0, cardId: 'gelb-03', choice: null }, { seat: 1, cardId: 'sonder-dieb', choice: null }];
  info = dctx.info(trick5[1], trick5, null, false);
  assert.ok(info && info.suit === 'gelb', 'Dieb folgt der angespielten Farbe');
  // 6) Bannkreis mit eigener Farbwahl und normale Karten: keine Ableitung
  assert.strictEqual(dctx.info({ seat: 0, cardId: 'sonder-bannkreis', choice: 'rot' }, [], null, false), null, 'Bannkreis-Wahl bleibt eigenes Badge');
  assert.strictEqual(dctx.info({ seat: 0, cardId: 'rot-05', choice: null }, [], null, false), null, 'Zahlenkarte ohne Ableitung');
  // 7) Magier eröffnet (Dennis-Regel, Engine-Spiegelung): Der Stich ist
  // farbfrei – ein Dieb danach bleibt farblos, auch wenn schon eine
  // Zahlenkarte im Stich liegt (sie setzt KEINE Bedienfarbe).
  const trick7 = [{ seat: 0, cardId: 'rot-zauberer', choice: null },
    { seat: 1, cardId: 'rot-05', choice: null }, { seat: 2, cardId: 'sonder-dieb', choice: null }];
  info = dctx.info(trick7[2], trick7, null, false);
  assert.ok(info && info.suit === null, 'Magier-Eröffnung: Dieb bleibt farblos trotz Zahlenkarte im Stich');
  const trick8 = [{ seat: 0, cardId: 'sonder-gestaltenwandler', choice: 'zauberer' },
    { seat: 1, cardId: 'rot-05', choice: null }, { seat: 2, cardId: 'sonder-dieb', choice: null }];
  info = dctx.info(trick8[2], trick8, null, false);
  assert.ok(info && info.suit === null, 'Doppelgänger als Magier eröffnet: Stich bleibt farbfrei');
  // Verdrahtung in Tischkarte, letztem Stich und Zoom (der Verlauf zeigt
  // seit Dennis' Korrektur keine Stich-Karten mehr – keine Verdrahtung dort).
  for (const marker of ['derivedSuitBadge(play, state.trick, state.trump, state.einfarbig)',
    'derivedSuitBadge(play, lt.plays', 'data-zoom-dsuit', "dataset.zoomDsuit"])
    assert.ok(appJs.includes(marker), `Dieb-Anzeige nicht verdrahtet: ${marker}`);
  assert.ok(!appJs.includes('derivedSuitSuffix(pl, tr.plays'), 'Verlauf zeigt noch Stich-Karten mit Farb-Zusatz');
  assert.ok(css.includes('.suit-dot.suit-none'), 'Farblos-Punkt-Stil fehlt');
  assert.ok(dctx.badge(dieb, [dieb], null, false).includes('suit-dot suit-none'), 'Farblos zeigt den kleinen Punkt statt Banner');
  assert.ok(dctx.badge(dieb, trick2, null, false).includes('suit-dot suit-rot'), 'Farb-Punkt in Rot an der Karte');
  console.log('OK Client: Dieb-Farbe steht an der Karte (farblos → erste Zahlenkarte setzt sie)');
}

// Hand-Sortierung (Dennis): Zahlenkarten nach Farben gruppiert,
// innerhalb der Farbe aufsteigend; Trumpffarbe als letzte Farbgruppe
// rechts; danach Gaukler und Sonderkarten; Magier ganz rechts außen.
// Hier läuft die echte sortHand-Logik aus app.js durch.
{
  const cardsJson3 = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'cards.json'), 'utf8'));
  const m = appJs.match(/function sortHand\([\s\S]*?\n\}/);
  assert.ok(m, 'sortHand in app.js gefunden');
  const sctx = { CARDS: cardsJson3, SUIT_LABEL: { rot: 'Rot', blau: 'Blau', gruen: 'Grün', gelb: 'Gelb' },
    SPECIALS: ['drache','fee','bombe','werwolf','jongleur','wolke','gestaltenwandler','bannkreis','umkehr','farbwechsel','nebel','dieb','fluchweberin','bluttrinker'] };
  vm.runInNewContext(m[0] + '; this.sortHand = sortHand;', sctx);
  const hand = ['blau-zauberer', 'gruen-13', 'rot-09', 'sonder-dieb', 'blau-03', 'rot-02', 'gelb-narr', 'gruen-02', 'sonder-fee', 'blau-11'];
  // Trumpf Grün: Farbgruppen Rot, Blau, Gelb, dann Grün (Trumpf) rechts;
  // Gaukler vor Sonderkarten (Irrlicht vor Dieb nach SPECIALS-Reihenfolge),
  // Magier ganz rechts außen.
  // (VM-Arrays: per JSON vergleichen statt deepStrictEqual – Prototypen!)
  const eq = (a, b) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b));
  eq(sctx.sortHand(hand, 'gruen'),
    ['rot-02', 'rot-09', 'blau-03', 'blau-11', 'gruen-02', 'gruen-13', 'gelb-narr', 'sonder-fee', 'sonder-dieb', 'blau-zauberer'],
    'Sortierung mit Trumpf Grün');
  // Ohne Trumpf: feste Farbfolge Rot, Blau, Grün, Gelb (Gelb jetzt letzte Gruppe)
  eq(sctx.sortHand(['gelb-05', 'rot-01', 'blau-02'], null),
    ['rot-01', 'blau-02', 'gelb-05'], 'Sortierung ohne Trumpf');
  // Stabilität: gleiche Gruppe behält Reihenfolge; Original wird nicht verändert
  const orig = ['sonder-dieb', 'sonder-nebel'];
  eq(sctx.sortHand(orig, null), ['sonder-nebel', 'sonder-dieb'], 'Sonderkarten nach SPECIALS-Reihenfolge');
  eq(orig, ['sonder-dieb', 'sonder-nebel'], 'Original-Hand bleibt unverändert');
  console.log('OK Client: Hand sortiert (Farben gruppiert, Trumpf rechts, Magier außen)');
}

// Nur EINE Farbanzeige pro Karte (Dennis: „Sturmwirbel Rot“ als Text
// UND darunter ein „Rot“-Badge ist doppelt) + Ereignis-Ansagen als
// kleine Einblendung statt Vollbild über der Punkte-Tabelle.
// Die gewählte/abgeleitete Farbe steht ausschließlich im Farb-Badge
// an der Karte (Tischkarte, letzter Stich, Großansicht); der
// Kartenname bekommt keinen Farb-Text mehr angehängt. Im reinen
// Text-Verlauf (ohne Badges) bleibt der Farb-Zusatz als einzige Anzeige.
{
  const cardsJson2 = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'cards.json'), 'utf8'));
  const m = appJs.match(/function tableLabel\([\s\S]*?\n\}/);
  assert.ok(m, 'tableLabel in app.js gefunden');
  const tctx = { CARDS: cardsJson2, SUIT_LABEL: { rot: 'Rot', blau: 'Blau', gruen: 'Grün', gelb: 'Gelb' } };
  vm.runInNewContext(m[0] + '; this.tableLabel = tableLabel;', tctx);
  assert.strictEqual(tctx.tableLabel('sonder-wolke', { choice: 'rot' }), 'Sturmwirbel', 'Sturmwirbel ohne Farb-Text (Badge zeigt die Farbe)');
  assert.strictEqual(tctx.tableLabel('sonder-jongleur', { choice: 'blau' }), 'Klingentänzer', 'Klingentänzer ohne Farb-Text');
  assert.strictEqual(tctx.tableLabel('sonder-farbwechsel', { choice: 'gelb' }), 'Farbwechsel', 'Farbwechsel ohne Farb-Text');
  assert.strictEqual(tctx.tableLabel('sonder-bannkreis', { choice: 'rot' }), 'Bannkreis', 'Bannkreis-Wahl ohne Farb-Text');
  assert.strictEqual(tctx.tableLabel('sonder-gestaltenwandler', { choice: 'zauberer' }), 'Doppelgänger als Magier', 'Doppelgänger-Form bleibt Text (kein Badge dafür)');
  assert.strictEqual(tctx.tableLabel('sonder-gestaltenwandler', { choice: 'narr' }), 'Doppelgänger als Gaukler', 'Doppelgänger-Form bleibt Text');
  // Tischkarte + letzter Stich: Badge ist verdrahtet, Text-Zusatz ist raus
  assert.ok(appJs.includes('${suitChoiceBadge(play)}${derivedSuitBadge(play, state.trick'), 'Tischkarte zeigt Farb-Badges');
  assert.ok(!appJs.includes('${esc(choiceSuffix(play))}'), 'Letzter Stich: kein Farb-Text zusätzlich zum Badge');
  assert.ok(!appJs.includes('${esc(derivedSuitSuffix(play, lt.plays'), 'Letzter Stich: kein Zählt-als-Text zusätzlich zum Badge');
  assert.ok(!appJs.includes('derivedSuitSuffix(pl, tr.plays'), 'Verlauf zeigt keine Stich-Karten mehr (Dennis: keine Karten-Historie)');
  // Großansicht: Farbe als reine Textzeile (kein Badge nötig)
  assert.ok(appJs.includes('Gewählte Farbe: ${SUIT_LABEL[choiceSuit]}'), 'Zoom: gewählte Farbe als Textzeile');
  assert.ok(appJs.includes('Zählt als ${c.value} in: ${SUIT_LABEL[derivedSuit]}'), 'Zoom: abgeleitete Farbe als Textzeile');
  // Tischkarten: Farb-Badge ist jetzt ein kleiner Kreis IN der Karte
  assert.ok(css.includes('.suit-dot{position:absolute;right:5px;bottom:5px'), 'Farb-Punkt sitzt in der Karte (unten rechts)');
  assert.ok(!css.includes('.suit-choice-badge{'), 'Altes Banner-Badge ist weg');
  assert.ok(appJs.includes('<span class="card-wrap"><img'), 'Kartenbild trägt den Farb-Punkt im Wrapper');
  // Ereignis-Ansagen: kompakte Pille oben statt Vollbild-Overlay
  assert.ok(css.includes('#toast{position:fixed;top:calc(54px'), 'Toast ist kompakte Pille unter der Leiste');
  assert.ok(!css.includes('#toast{position:fixed;inset:0'), 'Toast ist kein Vollbild-Overlay mehr');
  assert.ok(css.includes('#toast .ttext{font-size:18px'), 'Toast-Text klein (18 px statt 25 px)');
  assert.ok(css.includes('#toast img{height:52px'), 'Toast-Kartenbild nur noch klein');
  console.log('OK Client: nur eine Farbanzeige pro Karte + Ereignis-Ansagen als kleine Einblendung');
}

// Revanche direkt + Bestätigung, Pause-Regeln, Zug-Uhr (Dennis):
// Client-Marker für Abstimmungs-Box, Auto-Wechsel an den neuen Tisch,
// Countdown-Anzeige und Timeout-Vermerk; Server-Marker für die Regeln.
{
  const serverJs = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  for (const marker of ['id="vote-yes"', 'id="vote-no"', 'vote-box', 'rematchVote',
    'function followRematch', 'myRematch', 'rematchGone', 'id="turn-clock"', 'turn-clock',
    'wurde automatisch gespielt', 'Nur ${', 'kann die Pause beenden'])
    assert.ok(appJs.includes(marker), `Revanche/Pause/Uhr-Marker fehlt in app.js: ${marker}`);
  for (const marker of ['Pausieren geht nur in Spielen gegen Bots', 'kann die Pause beenden',
    'TURN_MS', 'autoMove', 'turnClockTick', 'startRematchVote', 'resolveRematch', 'createRematchTableMulti'])
    assert.ok(serverJs.includes(marker), `Revanche/Pause/Uhr-Marker fehlt in server.js: ${marker}`);
  // Pause-Button wird in Spielen mit echten Mitspielern gar nicht gerendert
  assert.ok(appJs.includes("state.players.filter(p=>p.claimed && !p.isBot).length <= 1 ? `<button class=\"iconbtn pause\""),
    'Pause-Button muss bei echten Mitspielern fehlen');
  console.log('OK Client: Revanche-Abstimmung, Pause nur gegen Bots, Zug-Uhr-Anzeige verdrahtet');
}

// Portal-Animation läuft sauber aus (Dennis): Nach dem Flammen-Übergang
// wird die Klasse „burning“ wieder entfernt und der Button ist exakt
// normal – kein hängender roter Glow (Keyframes enden jetzt bei
// Deckkraft 0, Button-Endzustand = Standard-Schatten).
{
  const burnSrc = appJs.match(/function portalBurn\(btn, next\) \{[\s\S]*?\n\}/);
  assert.ok(burnSrc, 'portalBurn in app.js gefunden');
  const classes = new Set(), attrs = new Set();
  let nextCalls = 0, timeoutFn = null;
  const bctx = {
    portalTransitionBusy: false, skipNextScreenAnimation: false,
    motionReduced: () => false,
    setTimeout: fn => { timeoutFn = fn; },
  };
  vm.runInNewContext(burnSrc[0] + '; this.burn = portalBurn;', bctx);
  const btn = {
    classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) },
    setAttribute: a => attrs.add(a), removeAttribute: a => attrs.delete(a), offsetWidth: 0,
  };
  bctx.burn(btn, () => { nextCalls++; });
  assert.ok(classes.has('burning'), 'Animation startet mit Klasse burning');
  assert.ok(timeoutFn, 'Animations-Timer gesetzt');
  timeoutFn(); // Animation zu Ende
  assert.strictEqual(nextCalls, 1, 'Weiter-Aktion läuft nach der Animation');
  assert.ok(!classes.has('burning'), 'Klasse burning wird nach der Animation entfernt');
  assert.ok(!attrs.has('aria-busy') && !attrs.has('aria-disabled'), 'Aria-Attribute werden zurückgesetzt');
  assert.strictEqual(bctx.portalTransitionBusy, false, 'Übergang wieder frei');
  for (const marker of ['100%{opacity:0;transform:translateY(-18%) scaleY(1.34)',
    '100%{opacity:0;transform:translateY(-15%) scaleY(1.32)'])
    assert.ok(css.includes(marker), `Flammen müssen am Ende ausblenden: ${marker}`);
  console.log('OK Client: Portal-Animation setzt den Button sauber zurück');
}

// Liga-System: Anzeige mit Symbol/Farbe, Aufstieg/Abstieg am Spielende.
for (const marker of ['LEAGUE_DEFS', 'function leagueForPoints', 'function leagueBadge',
  'league-box', 'Liga-Aufstieg', 'Liga-Abstieg', 'leagueAfter',
  'Bronze', 'Silber', 'Gold', 'Diamant', 'Obsidian', 'Bronze 3'])
  assert.ok(appJs.includes(marker), `Liga-Marker fehlt: ${marker}`);
assert.ok(css.includes('.league-badge{'), 'Liga-Badge-Stil fehlt');
const lgSrc = appJs.match(/const LEAGUE_DEFS[\s\S]*?function leagueBadge/);
assert.ok(lgSrc, 'Liga-Helfer gefunden');
const lctx = { esc:s => String(s) };
vm.runInNewContext(lgSrc[0].replace(/function leagueBadge[\s\S]*$/, '')
  + '; this.lfp = leagueForPoints;', lctx);
assert.strictEqual(lctx.lfp(0).label, 'Bronze 1');
assert.strictEqual(lctx.lfp(10).label, 'Bronze 2');
assert.strictEqual(lctx.lfp(20).label, 'Bronze 3');
assert.strictEqual(lctx.lfp(30).label, 'Silber 1');
assert.strictEqual(lctx.lfp(75).label, 'Gold 1');
assert.strictEqual(lctx.lfp(135).label, 'Diamant 1');
assert.strictEqual(lctx.lfp(305).label, 'Obsidian 3');
assert.strictEqual(lctx.lfp(305).icon, '🌑');
console.log('OK Client: Liga-System Bronze bis Obsidian, Staffeln 1-3');

// Hauptmenü-Layout: Nur Banner oben unter der Online-Leiste, alles ab
// „Spiel starten“ samt Buttons unten verankert (.menu-bottom).
assert.ok(appJs.includes('class="menu-bottom"'), 'Hauptmenü: .menu-bottom fehlt');
const menuHtml = appJs.slice(appJs.indexOf('function mainMenu()'), appJs.indexOf('function profileMenu()'));
assert.ok(menuHtml.indexOf('bannerHtml(false)') < menuHtml.indexOf('class="menu-bottom"'),
  'Hauptmenü: Banner muss vor dem unteren Button-Block stehen');
assert.ok(menuHtml.indexOf('class="menu-bottom"') < menuHtml.indexOf('id="menu-play"'),
  'Hauptmenü: Spiel-starten-Button muss im unteren Block stehen');
assert.ok(css.includes('.main-menu .menu-bottom{margin-top:auto}'),
  'Hauptmenü: Buttons nicht unten verankert (margin-top:auto fehlt)');
console.log('OK Client: Hauptmenü Banner oben, Buttons unten');

// Liga-Anzeige: nirgends „Ladder <Zahl>“, nur „<Zahl> Punkte“ + Liga-Badge.
for (const bad of ['Ladder ${', "'Ladder ' +", '· Ladder ', 'Ladder-Punkte', 'Ladderpunkte', '⚔️ Ladder:',
  'Ladder · Online', 'Online gegen Menschen'])
  assert.ok(!appJs.includes(bad), `alte Ladder-Anzeige noch da: ${bad}`);
for (const good of ['${p.ladderPoints ?? 20} Punkte', '${ladder.points} Punkte',
  "(p.ladderPoints ?? 20) + ' Punkte'", '${a.ladder.pointsAfter} Punkte'])
  assert.ok(appJs.includes(good), `Punkte-Anzeige fehlt: ${good}`);
console.log('OK Client: Punkte-Anzeige statt Ladder-Zahl');

// Gemeinsames Menü „Rangliste & Liga“: EIN Symbol in der Leiste oben
// (statt getrennter Rangliste/Ligen und statt großem Menü-Button),
// eigener Stand oben, Reiter für Ladder, Bot-Listen, Tages-Rangliste
// und Liga-Stufen (alle 15 Stufen mit Grenzen, Aufstiegs-Abstand,
// Abstiegs-Puffer und eigenen Logos).
for (const marker of ['id="menu-ranking"', 'id="menu-ranking" title="Rangliste & Liga"',
  "$('#menu-ranking').onclick = () => rankingMenu('ladder')",
  'function rankingMenu', "enterScreen('ranking')",
  'function leagueMenuHtml', 'function leagueStatusHtml', 'function leagueStagesHtml',
  'id="league-status"', 'function leagueStages', 'function leagueLogo', 'DU BIST HIER',
  'Punkte</b> bis zum Aufstieg', 'rutschst du auf', 'Puffer:',
  "'daily','📅 Tages-Rangliste'", "'leagues','💎 Liga-Stufen'",
  'id="profile-leagues"', '🏆 Rangliste & Liga: alle Stufen & Punkte',
  "() => rankingMenu('leagues')", 'function rankingHint', "'ranking','achievements'"])
  assert.ok(appJs.includes(marker), `Rangliste&Liga-Marker fehlt: ${marker}`);
// Keine getrennten Menüs/Buttons mehr für Rangliste und Ligen.
for (const gone of ['id="menu-leagues"', 'function leaguesMenu', 'id="ranking-leagues"',
  "enterScreen('leagues')", '💎 Liga-Menü: alle Stufen & Punkte'])
  assert.ok(!appJs.includes(gone), `getrenntes Liga-Menü noch da: ${gone}`);
for (const marker of ['.league-logo svg{', '.league-row{', '.league-row.current',
  '.league-group-head{', '.chip.league-here{', '.league-status-head{', '.ranking-scroll{'])
  assert.ok(css.includes(marker), `Rangliste&Liga-Stil fehlt: ${marker}`);
const lgm = appJs.match(/const LEAGUE_DEFS[\s\S]*?function leagueOf/);
assert.ok(lgm, 'Liga-Helfer für Menü-Test gefunden');
const mctx = {};
vm.runInNewContext(lgm[0].replace(/function leagueOf[\s\S]*$/, '')
  + '; this.stages = leagueStages; this.logo = leagueLogo; this.lfp = leagueForPoints;', mctx);
const stages = mctx.stages();
assert.strictEqual(stages.length, 15, 'Liga-Menü braucht 15 Stufen');
assert.strictEqual(stages[0].label, 'Bronze 1');
assert.strictEqual(stages[0].from, 0, 'Bronze 1 ab 0 Punkten');
assert.strictEqual(stages[2].label, 'Bronze 3');
assert.strictEqual(stages[2].from, 20, 'Bronze 3 ab 20 Punkten (Start)');
assert.strictEqual(stages[3].label, 'Silber 1');
assert.strictEqual(stages[3].from, 30, 'Silber 1 ab 30 Punkten');
assert.strictEqual(stages[14].label, 'Obsidian 3');
assert.strictEqual(stages[14].from, 305, 'Obsidian 3 ab 305 Punkten');
// Entzerrte Stufen: Grenzen-Abstände wachsen nach oben (10 < 15 < 20 < 30 < 40).
const widths = stages.map((st, i) => i < 14 ? stages[i + 1].from - st.from : 40);
assert.strictEqual(JSON.stringify(widths), JSON.stringify([10,10,10,15,15,15,20,20,20,30,30,30,40,40,40]),
  'Stufen-Abstände müssen nach oben wachsen');
assert.strictEqual(mctx.lfp(20).minPoints, 20, 'Bronze-3-Grenze (Abstiegs-Puffer) falsch');
assert.strictEqual(mctx.lfp(25).pointsToNext, 5, 'Aufstiegs-Abstand falsch');
for (const id of ['bronze', 'silber', 'gold', 'diamant', 'obsidian']) {
  const svg = mctx.logo(id);
  assert.ok(svg.includes('<svg') && svg.includes('league-logo'), `Liga-Logo fehlt: ${id}`);
}
console.log('OK Client: Rangliste & Liga gemeinsam: Stand, Reiter, Stufen, Aufstieg/Abstieg, Logos');

// Schlankeres Hauptmenü (Dennis): Rangliste & Liga nur noch als Symbol
// in der Leiste oben, Regeln nur noch in den Optionen anklickbar. Im
// Hauptmenü bleiben Spiel erstellen, Spiel beitreten, Profil, Optionen.
{
  const mmAt = appJs.indexOf('function mainMenu()');
  const mmEnd = appJs.indexOf('function profileMenu()', mmAt);
  assert.ok(mmAt >= 0 && mmEnd > mmAt, 'Hauptmenü-Abschnitt nicht gefunden');
  const mmSrc = appJs.slice(mmAt, mmEnd);
  assert.ok(mmSrc.includes('strip-icon" id="menu-ranking"'),
    'Ranglisten-Symbol fehlt in der Leiste oben');
  assert.ok(mmSrc.includes('id="menu-ranking" title="Rangliste & Liga"'),
    'Ranglisten-Symbol ohne Titel in der Leiste');
  assert.ok(!mmSrc.includes('main-btn" id="menu-ranking"'),
    'Rangliste ist noch als großer Button im Hauptmenü');
  assert.ok(!mmSrc.includes('id="menu-rules"'),
    'Regeln-Button ist noch im Hauptmenü');
  for (const id of ['id="menu-play"', 'id="menu-join"', 'id="menu-profile"', 'id="menu-options"'])
    assert.ok(mmSrc.includes(id), `Hauptmenü-Eintrag fehlt: ${id}`);
  const optAt = appJs.indexOf('function optionsMenu()');
  const optEnd = appJs.indexOf('function setupMenu()', optAt);
  assert.ok(optAt >= 0 && optEnd > optAt, 'Optionen-Abschnitt nicht gefunden');
  const optSrc = appJs.slice(optAt, optEnd);
  assert.ok(optSrc.includes('id="opt-rules"'), 'Regeln-Eintrag fehlt in den Optionen');
  assert.ok(optSrc.includes("$('#opt-rules').onclick = showRules"),
    'Regeln-Eintrag in den Optionen ist nicht auf die Anleitung verdrahtet');
  // Dennis: „Regeln und Anleitung gerne nach oben statt ganz unten“ –
  // der Button steht in den Optionen ganz oben, vor allen Einstellungen,
  // und kommt nur einmal vor.
  assert.equal(optSrc.split('id="opt-rules"').length - 1, 1,
    'Regeln-Button kommt in den Optionen nicht genau einmal vor');
  assert.ok(optSrc.indexOf('id="opt-rules"') < optSrc.indexOf('id="opt-difficulty"'),
    'Regeln-Button steht nicht oben am Anfang der Optionen');
  // Eigene Spielernamen-Zeile in den Optionen entfernt (Dennis,
  // v130): Das Identitäts-Feld kommt im Optionen-Abschnitt NICHT
  // mehr vor (im Setup und anderswo bleibt es bestehen).
  assert.ok(!optSrc.includes('identityFieldHtml()'),
    'Optionen dürfen KEIN Identitäts-Feld (eigene Spielernamen-Zeile) mehr enthalten');
  console.log('OK Client: Schlankes Hauptmenü – Rangliste als Leisten-Symbol, Regeln in den Optionen oben');
}

// Silbentrennung (Dennis, mit Screenshot): Lange Titel/Namen wurden
// mitten im Wort zerhackt („Farbwechsel / er Garrick“). Jetzt:
// Trennung zuerst an Wortgrenzen, dann an WORTFUGEN (Farb|wechsler,
// Schatten|wanderer, Phönix|reiterin, Mond|jäger), erst dann an
// Silbengrenzen – per Soft Hyphens + CSS hyphens: manual, kein
// overflow-wrap:anywhere mehr auf den Namenszeilen.
{
  const fugSrc = appJs.match(/const NAME_FUGEN[\s\S]*?function softHyphenHtml[\s\S]*?\n\}/);
  assert.ok(fugSrc, 'Silbentrennung: Funktionen nicht gefunden (NAME_FUGEN/softHyphenHtml)');
  const fctx = { esc: (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;') };
  vm.runInNewContext(fugSrc[0] + '; this.shy = softHyphenHtml;', fctx);
  const shy = fctx.shy;
  assert.strictEqual(shy('Farbwechsler'), 'Farb&shy;wec&shy;hsler',
    'Farbwechsler: erste Trennstelle muss die Wortfuge Farb|wechsler sein');
  assert.strictEqual(shy('Schattenwanderer'), 'Schat&shy;ten&shy;wan&shy;derer',
    'Schattenwanderer: Fuge Schatten|wanderer hat Vorrang, dann geschlossene Silben');
  assert.strictEqual(shy('Phönixreiterin'), 'Phönix&shy;rei&shy;terin',
    'Phönixreiterin: Fuge Phönix|reiterin, dann Silben');
  assert.strictEqual(shy('Mondjäger'), 'Mond&shy;jäger',
    'Mondjäger: Fuge Mond|jäger, dann Silben');
  assert.ok(shy('Farbwechsler Garrick').startsWith('Farb&shy;wec&shy;hsler Gar&shy;rick'),
    'Zwei Wörter: Trennung je Wort, Wortgrenze bleibt Leerzeichen');
  const cssH = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
  for (const sel of ['.player .pname{', '.bname-text{', '.friend-name .player-name{', '.profile-name{'])
    assert.ok([...cssH.matchAll(new RegExp(sel.replace(/[.{]/g, '\\$&') + '[^}]*}', 'g'))]
      .some(m => m[0].includes('hyphens:manual')),
      `Namenszeile ohne hyphens:manual: ${sel}`);
  console.log('OK Client: Namen/Titel trennen an Wortfugen + Silben (Soft Hyphens), kein Zerhacken mehr');
}

// Große Effekte (Dennis): Dieb, Klingentänzer und Doppelgänger waren
// zu klein/kaum sichtbar – jetzt deutlich größer und präsenter,
// weit über die Tisch-Karte hinaus. Alle anderen Effekte unverändert.
{
  for (const marker of ["'fx-mini-card trail big'", "'fx-glint big'", "'fx-darkpull'",
    "'fx-slash big'", "'fx-ghost big '", "'fx-seam big'"])
    assert.ok(appJs.includes(marker), `Große Effekte: Marker fehlt: ${marker}`);
  const cssB = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
  for (const marker of ['.fx-mini-card.big', '@keyframes fxSwapBackBig', '.fx-darkpull{', '@keyframes fxDarkPull',
    '.fx-glint.big{', '.fx-slash.big{', '.fx-ghost.big', '@keyframes fxGhostLBig', '@keyframes fxGhostRBig',
    '.fx-seam.big{', 'outline:3px solid #eed493'])
    assert.ok(cssB.includes(marker), `Große Effekte: CSS fehlt: ${marker}`);
  console.log('OK Client: Dieb/Klingentänzer/Doppelgänger-Effekte deutlich größer und präsenter');
}

// Lobby-Kachel (Dennis): Der Titel „Schattenwanderer“ lief rechts aus
// der Spielerkarte („erer“ draußen). Die Kachel nutzt jetzt dieselbe
// Stufen-Schrift wie die Tisch-Badges (badgeNameClass) plus die
// Umbruch-sichere Namenszeile (nameSpanHtml), und das CSS hält Titel +
// Name bei jeder Länge innerhalb der Kachel.
{
  const boxAt = appJs.indexOf('function playerBox(p)');
  const boxSrc = appJs.slice(boxAt, appJs.indexOf('function ', boxAt + 10));
  assert.ok(boxSrc.includes('badgeNameClass(displayName(p))'),
    'Lobby-Kachel ohne Stufen-Schrift für lange Titel/Namen');
  assert.ok(boxSrc.includes('nameSpanHtml(displayName(p))'),
    'Lobby-Kachel ohne Umbruch-sichere Namenszeile');
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
  for (const rule of ['.player .pname.name-medium{font-size:14.5px}',
    '.player .pname.name-long{font-size:13px}',
    '.player .pname.name-xlong{font-size:11.5px}',
    '.player .pname .player-name{display:inline-block;max-width:100%;min-width:0;'])
    assert.ok(css.includes(rule), `Lobby-Kachel-CSS fehlt: ${rule}`);
  assert.ok(/\.player\{[^}]*overflow:hidden/.test(css),
    'Lobby-Kachel ohne overflow:hidden als letzte Sicherung');
  assert.ok(/\.player \.pname\{[^}]*hyphens:manual/.test(css),
    'Lobby-Namenszeile ohne hyphens:manual (Silbentrennung)');
  assert.ok(!/\.player \.pname\{[^}]*overflow-wrap:anywhere/.test(css),
    'Lobby-Namenszeile zerhackt noch mit overflow-wrap:anywhere');
  console.log('OK Client: Lobby-Kachel hält lange Titel/Namen im Rahmen (Stufen-Schrift + Umbruch)');
}

// Erststart-Abfrage (Dennis): Ohne Profil kommt beim ersten
// „Spiel erstellen“ die Abfrage „Profil erstellen oder als Gast
// fortfahren?“ (Profil → Profil-Erstellen-Menü, Gast → normal ins
// Erstellen-Menü mit Gast-Namen-Feld). Die Wahl wird gemerkt, mit
// Profil erscheint die Abfrage nie. Reset Epoche 3 setzt auch die
// Erststart-Merker zurück (Tutorial-Frage + diese Abfrage), damit
// der komplette Erststart-Ablauf wie bei einem neuen Spieler läuft.
{
  for (const marker of ['wiz-profile-choice-asked', 'id="first-create-profile"',
    'id="first-create-guest"', 'Profil oder Gast?', 'Als Gast fortfahren'])
    assert.ok(appJs.includes(marker), `Erststart-Abfrage: Marker fehlt: ${marker}`);
  const gate = appJs.slice(appJs.indexOf('function portalToSetup'), appJs.indexOf('function portalToJoin'));
  assert.ok(gate.includes('if (!hasProfile())'), 'Erststart-Abfrage greift auch MIT Profil');
  assert.ok(gate.indexOf('hasProfile()') < gate.indexOf('portalBurn(btn, setupMenu)'),
    'Erststart-Abfrage steht nicht VOR dem Weg ins Erstellen-Menü');
  assert.ok(gate.includes('profileEditMenu(true)'), 'Erststart-Abfrage: Profil-Weg führt nicht ins Erstellen-Menü');
  assert.ok(appJs.includes("'wiz-tutorial-asked', 'wiz-profile-choice-asked'"),
    'Reset (Epoche 3): Erststart-Merker werden beim Identitäts-Wipe nicht zurückgesetzt');
  console.log('OK Client: Erststart-Abfrage Profil-oder-Gast beim ersten Erstellen (einmalig, nicht mit Profil)');
}

// Zug-Uhr 90 s + Kick-Abstimmung + Verbindungsabbruch (Dennis):
// Der Client zeigt die Abstimmungs-Box (Ja/Nein nur für die Übrigen),
// hält die Uhr-Anzeige bei serverseitigem Einfrieren an (Spieler
// offline) und behandelt das „kicked“-Signal des Servers mit einer
// klaren Meldung statt an einem toten Zugang hängen zu bleiben.
{
  for (const marker of ['function kickVoteHtml()', 'id="kick-yes"', 'id="kick-no"',
    "act({type:'kickVote',yes:true})", "act({type:'kickVote',yes:false})",
    'Über dich wird abgestimmt', 'data-frozen', 'Uhr angehalten – Spieler gerade offline',
    'function handleKicked()', 'if (s.kicked) { handleKicked(); return; }',
    'Du wurdest rausgekickt', 'timeoutNote.text'])
    assert.ok(appJs.includes(marker), `Zug-Uhr/Kick: Marker fehlt: ${marker}`);
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
  assert.ok(css.includes('.kick-box{'), 'Kick-Abstimmungs-Box ohne CSS');
  console.log('OK Client: Kick-Abstimmung, eingefrorene Uhr und Rauskick-Meldung verdrahtet');
}

// Komplett-Reset (Dennis): Wechselt die Store-Generation, muss der
// Client auch die lokale Profil-Identität verwerfen (nicht nur das
// Fortschritts-Backup) – sonst meldet der nächste Heartbeat das alte
// Profil still wieder an und der Spieler wird nie nach einem neuen
// Profil gefragt. Der Client schickt seine Generation bei Presence
// und Profil-Speichern mit; der Server antwortet mit reset: true.
{
  for (const marker of ['function wipeLocalProfileIdentity()', 'function localStoreEpoch()',
    "'wiz-profile-created'", "'wiz-profile-id'", "'wiz-unlock-seen-pending'",
    'storeEpoch:localStoreEpoch()', 'if (prev !== null) wipeLocalProfileIdentity();',
    'if (out.reset) {', 'if (!isRetry) saveProfile(prof, true);',
    // Epoche 2: Heartbeat verwirft die Identität auch beim
    // Unbekannt-Signal (gleiche Generation), und das Profil-Formular
    // schickt das ausdrückliche Erstellen-Kennzeichen mit.
    'out.unknownProfile', 'create: true', 'let lastProfileSaveAt = 0'])
    assert.ok(appJs.includes(marker), `Reset-Identität: Marker fehlt: ${marker}`);
  console.log('OK Client: Komplett-Reset verwirft lokale Profil-Identität, Profil-Erstellung erscheint');
}

// Effekt-Animationen (Dennis, Präzisierung): KRASS und KINOREIF im
// düsteren Stil der Kartenkunst – Weltenfresser als kosmische
// Endzeit (Weltraum-Schwarz, gleißender Lichtbruch, dunkle
// Blitzwolken, fliegende Gesteinsbrocken/Asteroiden), gleißender
// Realitätsriss mit Partikel-Sog, dunkle realistische Flammen beim
// Roten Magier (KEINE Feuerbälle), Wasser/Wald/Sand-Licht bei den
// anderen Magiern. Technik: Canvas-Partikel-Engine + wenige DOM-
// Elemente, per Tipp überspringbar, und bei „Animationen
// reduzieren“ (motionReduced) startet kein Effekt.
// Richtungswechsel (Dennis): Die Groß-Karten-Darstellung
// (fxSpotlight) ist wieder ENTFERNT – die Effekte laufen direkt am
// Tisch an der normal großen gespielten Karte (fxAnchor +
// fxTableClass), mit großzügiger Effekt-Wucht um die Karte
// (fxSpread 2.0). Effekt-Sounds (SPECIAL_SFX/fxSfxZauberer) laufen
// synchron über das Sound-System und sind bei „Animationen
// reduzieren“ ebenfalls stumm.
{
  for (const marker of ['function playCardFx(', 'function observeFxState(', 'function suckTrickCards(',
    'function ensureFxCanvas(', 'function fxFlames(', 'function fxSuction(', 'function fxWispAt(',
    'function fxTableClass(', 'fxAnchor(cardId)', 'fxSpread = 2.0',
    'fx-shadow-dragon', 'fx-rift', 'fx-glare', 'fx-trump-pulse', 'SUIT_FX_COLORS', "case 'farbwechsel'",
    "case 'werwolf'", "c.kind === 'zauberer'", 'if (motionReduced() || !cardId) return;',
    // Angleichung an die freigegebene Effekt-Show (v100): Dieb mit
    // vorbeigleitender Karte + Gold-Glint, Klingentänzer mit genau
    // zwei Stahlblitzen, Runenkreis, Halo, Netz/Spinne.
    'fx-glint', 'fx-mini-card', 'fx-runecircle', 'fx-halo', 'fx-web', 'fx-spider',
    // Weltenfresser NEU (v102): kosmische Endzeit statt Drachen-
    // Glut – Weltraum-Schwarz, gleißender Lichtbruch (berstender
    // Stern) mit Lens-Flare, dunkle Blitzwolken mit je einem Blitz.
    'fx-stormcloud', 'fx-bolt', 'fx-starbreak', 'fx-flare', 'function fxStars(',
    'fx-t-dim', 'fx-t-gleam', 'fx-t-cold', 'fx-t-winner',
    // Weltenfresser mit Wucht: Gesteinsbrocken/Asteroiden + Ströme.
    "'rock'", 'function fxDebrisStorm(',
    // Effekt-Sounds: Farb-Magier + Knistern, Reduced-Motion-Gate.
    'function fxSfxZauberer(', 'function sfxCrackle(', "'-21deg'", "'17deg'"])
    assert.ok(appJs.includes(marker), `Effekt-Animationen: Marker fehlt: ${marker}`);
  // Keine verspielte Comic-Ästhetik mehr: Feuerball- und Maul-Elemente
  // der alten Fassung dürfen nicht zurückkommen.
  for (const banned of ['fx-fireball', 'fx-maw'])
    assert.ok(!appJs.includes(banned), `Effekt-Animationen: alte Comic-Klasse noch da: ${banned}`);
  // Spotlight/Großdarstellung darf nicht zurückkommen (Dennis:
  // „Mach das wieder wie früher – nur den Punkt mit der Karte groß
  // werden lassen weg“).
  for (const bannedSpot of ['fxSpotlight', 'fx-bigcard', 'fx-spot-dim', 'fxHeroClass', 'fxBigCardSize'])
    assert.ok(!appJs.includes(bannedSpot), `Effekt-Animationen: Spotlight-Rest noch da: ${bannedSpot}`);
  // Alter Weltenfresser darf nicht zurückkommen: Die Glut-Partikel
  // und die glühenden Bodenrisse sind aus dem Drachen-Effekt raus
  // (die Bodenriss-Klasse selbst ist komplett entfernt).
  {
    const i0 = appJs.indexOf("case 'drache':");
    const i1 = appJs.indexOf("case 'bombe':", i0);
    const dracheBlock = appJs.slice(i0, i1);
    assert.ok(i0 > 0 && i1 > i0, 'Weltenfresser: Effekt-Block nicht gefunden');
    for (const gone of ['fxEmbers(', 'fx-cracks'])
      assert.ok(!dracheBlock.includes(gone), `Weltenfresser: alter Effekt-Rest noch da: ${gone}`);
  }
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
  for (const marker of ['#fx-layer{', '#fx-canvas{', '.fx-shadow-dragon{', '@keyframes fxDragonPass',
    '.fx-rift{', '@keyframes fxRift', '.fx-glare{', '@keyframes fxGlare', '.fx-storm{', '.fx-sucked', '@keyframes fxSuck',
    '.fx-glint{', '@keyframes fxGlint', '.fx-mini-card', '@keyframes fxSwapBack',
    '.fx-runecircle{', '@keyframes fxRune', '.fx-halo{', '@keyframes fxHalo',
    '.fx-web{', '.fx-spider{', '.fx-crown{', '.fx-washout{', '.fx-washin{', '.fx-prism',
    '.fx-seam{', '.fx-bloodvig{', '.fx-firelight{', '.fx-shaft{', '.fx-wave', '.fx-vine',
    '.fx-cloudband', '.fx-eyes', '.fx-treeline', '.fx-t-dim', '.fx-t-gleam', '.fx-t-cold',
    '.fx-t-winner', '.fx-t-ghost', '.fx-t-shift', '.fx-t-tilt', '@keyframes fxCardTilt',
    // Weltenfresser NEU (v102): Blitzwolken mit Blitz + Wolken-
    // Flackern, Lichtbruch und Lens-Flare.
    '.fx-stormcloud{', '.fx-bolt', '@keyframes fxBoltFlash', '@keyframes fxCloudFlashA',
    '.fx-starbreak{', '@keyframes fxStarBreak', '.fx-flare{', '@keyframes fxFlare'])
    assert.ok(css.includes(marker), `Effekt-Animationen: CSS fehlt: ${marker}`);
  for (const bannedCss of ['.fx-cracks{', '@keyframes fxCracks'])
    assert.ok(!css.includes(bannedCss), `Weltenfresser: alte Bodenrisse noch im CSS: ${bannedCss}`);
  for (const bannedSpotCss of ['.fx-bigcard', '.fx-spot-dim', '.fx-hero-'])
    assert.ok(!css.includes(bannedSpotCss), `Effekt-Animationen: Spotlight-CSS noch da: ${bannedSpotCss}`);
  for (const banned of ['.fx-fireball{', '.fx-maw{', '.fx-vortex{'])
    assert.ok(!css.includes(banned), `Effekt-Animationen: alte Comic-Klasse noch im CSS: ${banned}`);
  console.log('OK Client: Kinoreife Effekt-Animationen für Sonderkarten und Magier verdrahtet (inkl. Tisch-Darstellung, Asteroiden und Reduzieren-Option)');
}

// Eingebautes Test-Spiel ist KOMPLETT entfernt (Dennis): Das Spiel
// geht an Verwandte, da darf kein Test-Modus drin sein. Kein Button
// unter „Spiel erstellen“, keine Start-Route, kein fxTest-Modus in
// Engine/Server/Client. (Die separate, nicht verlinkte Dev-Seite
// /dev-test.html bleibt davon unberührt.)
{
  for (const banned of ['id="setup-fxtest"', '🧪 Test-Spiel', 'function startFxTest(',
    "'/api/fxtest/start'", 'id="fxtest-again"', 'fxTest', 'Test-Spiel',
    // Auch das Solo-Layout für genau einen Spieler ist raus.
    "1: { 0:[50,100,'bottom'] }", '1: { 0:[50,52] }'])
    assert.ok(!appJs.includes(banned), `Test-Spiel noch im Client vorhanden: ${banned}`);
  const serverJs = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  for (const banned of ['createFxTestGame', 'fxtest', 'fxTest', 'FXTEST'])
    assert.ok(!serverJs.includes(banned), `Test-Spiel noch im Server vorhanden: ${banned}`);
  const engineJs = fs.readFileSync(path.join(__dirname, '..', 'engine.js'), 'utf8');
  for (const banned of ['fxTest', 'beginFxTestPlay', 'fxtest'])
    assert.ok(!engineJs.includes(banned), `Test-Spiel noch in der Engine vorhanden: ${banned}`);
  console.log('OK Client: Eingebautes Test-Spiel vollständig entfernt (kein Button, keine Route, kein fxTest-Modus)');
}

// Umbenennungen (eigene Namen statt übernommener Vorbilder): Sonderkarten
// Weltenfresser, Irrlicht, Riss, Mondbestie, Klingentänzer, Sturmwirbel,
// Doppelgänger; Kartensets Grunddeck, Schattenpakt, Das Große Ritual,
// Eigene Mischung. Interne Keys bleiben. Rechts-Sweep: keine fremden
// Marken (Wizard, Amigo, Board Game Arena, Jubiläum) in sichtbaren Texten.
{
  const engineJs = fs.readFileSync(path.join(__dirname, '..', 'engine.js'), 'utf8');
  const rankingJs = fs.readFileSync(path.join(__dirname, '..', 'ranking.js'), 'utf8');
  const cardsJson = fs.readFileSync(path.join(__dirname, '..', 'public', 'cards.json'), 'utf8');
  const labelPairs = ["drache:'Weltenfresser'", "fee:'Irrlicht'", "bombe:'Riss'",
    "werwolf:'Mondbestie'", "jongleur:'Klingentänzer'", "wolke:'Sturmwirbel'",
    "gestaltenwandler:'Doppelgänger'"];
  for (const pair of labelPairs) {
    assert.ok(engineJs.includes(pair), `Engine: neues Sonderkarten-Label fehlt: ${pair}`);
    assert.ok(appJs.includes(pair), `Client: neues Sonderkarten-Label fehlt: ${pair}`);
  }
  for (const name of ['Weltenfresser', 'Irrlicht', 'Riss', 'Mondbestie', 'Klingentänzer', 'Sturmwirbel', 'Doppelgänger'])
    assert.ok(cardsJson.includes(`"name": "${name}"`), `cards.json: neuer Kartenname fehlt: ${name}`);
  for (const old of ['Drache', 'Fee', 'Bombe', 'Werwolf', 'Jongleur', 'Wolke', 'Gestaltenwandler'])
    assert.ok(!cardsJson.includes(`"name": "${old}"`), `cards.json: alter Kartenname noch da: ${old}`);
  for (const setLabel of ["label:'Grunddeck'", "label:'Schattenpakt'", "label:'Das Große Ritual'", "label:'Eigene Mischung'"]) {
    assert.ok(engineJs.includes(setLabel), `Engine: neues Set-Label fehlt: ${setLabel}`);
    assert.ok(appJs.includes(setLabel), `Client: neues Set-Label fehlt: ${setLabel}`);
  }
  const visible = appJs + engineJs + rankingJs + anleitungHtml + cardsJson;
  for (const brand of ['Wizard', 'Amigo', 'Board Game Arena', 'Jubiläum', 'Großes Deck', 'Eigene Auswahl'])
    assert.ok(!visible.includes(brand), `Rechts-Sweep: Altlast/Marke noch sichtbar: ${brand}`);
  for (const old of ['Gestaltenwandler', 'Jongleur', 'Werwolf', 'Bombe', 'Wolke', 'Fee'])
    assert.ok(!anleitungHtml.includes(old), `Anleitung: alter Sonderkarten-Name noch da: ${old}`);
  // Kartenbilder der umbenannten Sonderkarten zeigen die neuen Namen und
  // werden über neue Dateinamen ausgeliefert (Cache-Busting).
  assert.ok(appJs.includes('CARD_IMG_RENAMED'), 'Client: Bild-Mapping für umbenannte Karten fehlt');
  for (const f of ['sonder-drache-v3', 'sonder-fee-v2', 'sonder-bombe-v3', 'sonder-werwolf-v2',
    'sonder-jongleur-v2', 'sonder-wolke-v2', 'sonder-gestaltenwandler-v3',
    'sonder-bluttrinker-v2', 'sonder-fluchweberin-v2']) {
    assert.ok(appJs.includes(`'${f}'`), `Client: neues Kartenbild nicht verdrahtet: ${f}`);
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', 'cards', f + '.webp')),
      `Client: neues Kartenbild fehlt: ${f}.webp`);
  }
  // Bluttrinker/Fluchweberin hatten falsch beschriftete Werwolf-/Fee-Bilder;
  // die alten Dateien sind ersetzt und dürfen nicht mehr ausgeliefert werden.
  for (const f of ['sonder-bluttrinker.webp', 'sonder-fluchweberin.webp'])
    assert.ok(!fs.existsSync(path.join(__dirname, '..', 'public', 'cards', f)),
      `Client: altes falsch beschriftetes Kartenbild noch da: ${f}`);
  console.log('OK Client: eigene Karten-/Set-Namen, Rechts-Sweep ohne Marken/Altlasten');
}

// Obere Leiste: nur noch Symbole, kein Text/Zahlen-Salat mehr –
// Chat-Symbol, blaues Spieler-Symbol (Sozialmenü), X zum Schließen und
// die Freunde-Online-Anzeige (grüner Punkt + Zahl, sonst grau).
// Keine Freunde-/Tutorial-Buttons mehr im Hauptmenü-Raster.
{
  const menuAt = appJs.indexOf('function mainMenu()');
  const menuEnd = appJs.indexOf('function profileMenu()', menuAt);
  const menuSrc = appJs.slice(menuAt, menuEnd);
  const stripAt = menuSrc.indexOf('lobby-box lobby-strip');
  const bannerAt = menuSrc.indexOf('${bannerHtml(false)}');
  const stripSrc = menuSrc.slice(stripAt, bannerAt);
  // Alle vier Elemente sind reine Symbol-Knöpfe gleicher Größe.
  for (const id of ['menu-friends-online', 'menu-chat', 'menu-players', 'menu-close'])
    assert.ok(stripSrc.includes(`class="strip-icon`) && stripSrc.includes(`id="${id}"`),
      `Symbol-Knopf in der Leiste fehlt: ${id}`);
  for (const id of ['menu-chat', 'menu-players', 'menu-close'])
    assert.ok((stripSrc.match(new RegExp(`strip-icon[^"]*" id="${id}"`)) || []).length === 1,
      `Symbol-Knopf ist kein strip-icon: ${id}`);
  // Kein Zahlen-/Text-Salat mehr in der Leiste.
  for (const gone of ['lobby-stats', 'id="lobby-online"', 'id="lobby-games"', 'id="lobby-profiles"',
    '>💬 Chat</button>', '>👥 Spieler</button>', '>👥 Freunde', 'id="menu-friends"', '<small>online</small>'])
    assert.ok(!stripSrc.includes(gone), `Text/Zähler noch in der Leiste: ${gone}`);
  assert.ok(!menuSrc.includes('id="menu-friends"'), 'Alter Freunde-Textknopf noch im Hauptmenü');
  // Verdrahtung: Chat → Sozialmenü Chat, Spieler → Sozialmenü,
  // Freunde-Anzeige → Overlay, X → Schließen.
  assert.ok(menuSrc.includes("$('#menu-chat').onclick = () => openLobby('chat')"),
    'Chat-Symbol ist nicht verdrahtet');
  assert.ok(menuSrc.includes("$('#menu-players').onclick = () => openLobby('online')"),
    'Spieler-Symbol ist nicht verdrahtet');
  assert.ok(menuSrc.includes("$('#menu-friends-online').onclick = () => openFriendsOnline()"),
    'Freunde-Anzeige ist nicht verdrahtet');
  assert.ok(menuSrc.includes("$('#menu-close').onclick = closeGameFromMenu"),
    'X-Symbol ist nicht verdrahtet');
  assert.ok(!menuSrc.includes('id="menu-tutorial"'),
    'Tutorial-Button steht noch im Hauptmenü');
  assert.ok(!menuSrc.includes("$('#menu-tutorial').onclick"),
    'Alter Tutorial-Handler im Hauptmenü noch verdrahtet');
  // Feste schmale Leistenhöhe: alle Symbol-Knöpfe gleich groß (36 px),
  // die Leiste kann sich nicht verziehen.
  assert.ok(css.includes('.strip-icon{position:relative;flex:0 0 auto;width:36px;height:36px;min-height:36px'),
    'Symbol-Knöpfe haben keine feste einheitliche Größe');
  console.log('OK Client: Leiste nur Symbole (Chat/Spieler/X) + Freunde-Anzeige, kein Zahlen-Salat');
}

// Leiste neu sortiert (Dennis): Ganz links steht nur die Gesamtzahl der
// Online-Spieler (klein und ruhig), das Freunde-Symbol sitzt rechts
// direkt neben dem blauen Sozial-Symbol: Chat, Sozial, Freunde, X.
{
  const menuAt = appJs.indexOf('function mainMenu()');
  const menuEnd = appJs.indexOf('function profileMenu()', menuAt);
  const menuSrc = appJs.slice(menuAt, menuEnd);
  const stripAt = menuSrc.indexOf('lobby-box lobby-strip');
  const bannerAt = menuSrc.indexOf('${bannerHtml(false)}');
  const stripSrc = menuSrc.slice(stripAt, bannerAt);
  // Gesamtzahl links: eigenes Element vor allen Symbol-Knöpfen.
  const totalAt = stripSrc.indexOf('id="lobby-online-total"');
  assert.ok(totalAt >= 0 && stripSrc.includes('id="lobby-online-count"'),
    'Online-Gesamtzahl fehlt links in der Leiste');
  assert.ok(totalAt < stripSrc.indexOf('id="menu-chat"'),
    'Online-Gesamtzahl steht nicht ganz links in der Leiste');
  // Reihenfolge rechts: Chat → Sozial → Freunde → X, Freunde direkt
  // neben dem Sozial-Symbol (nur ein Knopf dazwischen-freier Nachbar).
  const order = ['menu-chat', 'menu-players', 'menu-friends-online', 'menu-close']
    .map(id => stripSrc.indexOf(`id="${id}"`));
  assert.ok(order.every(at => at >= 0), 'Symbol-Knopf in der Leiste fehlt');
  assert.ok(order[0] < order[1] && order[1] < order[2] && order[2] < order[3],
    'Reihenfolge in der Leiste falsch (Chat, Sozial, Freunde, X erwartet)');
  const betweenSocialFriends = stripSrc.slice(order[1] + 'id="menu-players"'.length, order[2]);
  assert.ok(!betweenSocialFriends.includes('id="menu-'),
    'Zwischen Sozial- und Freunde-Symbol sitzt noch ein Knopf');
  // Anzeige wird aus den Lobby-Daten gepflegt (onlinePlayers) und hat
  // einen ruhigen Stil mit grünem Punkt.
  assert.ok(appJs.includes('totalCount.textContent = `${data.onlinePlayers} online`'),
    'Online-Gesamtzahl wird nicht aus den Lobby-Daten aktualisiert');
  assert.ok(css.includes('.strip-online-total{flex:0 0 auto;display:flex;align-items:center'),
    'Stil der Online-Gesamtzahl fehlt');
  assert.ok(css.includes('.strip-online-total.has-online .online-total-dot{background:#5fd35f'),
    'Grüner Punkt der Online-Gesamtzahl fehlt');
  console.log('OK Client: Leiste – Gesamtzahl links, rechts Chat/Sozial/Freunde/X');
}

// Freunde-Online-Anzeige: grüner Punkt + Anzahl, wenn Freunde online
// sind; graues Symbol ohne Punkt, wenn keiner online ist. Antippen
// öffnet ein Overlay, das zeigt, welche Freunde online sind.
{
  for (const marker of ['function openFriendsOnline', 'function renderFriendsOnlineList',
    'function updateFriendsIndicator', 'function friendsOnlineCount',
    'id="friends-online-count"', 'id="friends-online-list"', 'data-fo-dm', 'data-fo-invite',
    'Gerade ist keiner deiner Freunde online', 'has-online', 'none-online'])
    assert.ok(appJs.includes(marker), `Freunde-Online-Marker fehlt: ${marker}`);
  for (const marker of ['.friends-indicator.has-online .friends-dot{display:block;background:#5fd35f',
    '.friends-indicator.none-online{filter:grayscale(1);opacity:.55}',
    '.friends-indicator .friends-count{'])
    assert.ok(css.includes(marker), `Freunde-Online-Stil fehlt: ${marker}`);
  // Zustands-Logik per VM: Anzahl aus Serverdaten, Klassen-Umschaltung.
  const fnSrc = appJs.match(/function friendsOnlineCount[\s\S]*?function updateFriendsIndicator[\s\S]*?\n\}/);
  assert.ok(fnSrc, 'Freunde-Online-Helfer gefunden');
  const fctx = {};
  vm.runInNewContext(fnSrc[0] + '; this.count = friendsOnlineCount;', fctx);
  assert.strictEqual(fctx.count({ friendsOnline:3 }), 3, 'Freunde-Anzahl aus Summary falsch');
  assert.strictEqual(fctx.count({ profiles:[{friend:true,online:true},{friend:true,online:false},{friend:false,online:true}] }),
    1, 'Freunde-Anzahl aus Profil-Liste falsch');
  console.log('OK Client: Freunde-Online-Anzeige grün/grau + Overlay mit Online-Freunden');
}

// Tutorial-Einstieg im Spiel-einrichten (Setup), klar beschriftet und
// auf startTutorial verdrahtet.
{
  const setupAt = appJs.indexOf('function setupMenu()');
  const setupEnd = appJs.indexOf('async function checkSavedTable()', setupAt);
  const setupSrc = appJs.slice(setupAt, setupEnd);
  assert.ok(setupSrc.includes('id="setup-tutorial">🎓 Tutorial spielen</button>'),
    'Tutorial-Einstieg im Spiel-einrichten fehlt');
  assert.ok(setupSrc.includes("$('#setup-tutorial').onclick = startTutorial"),
    'Tutorial-Einstieg im Setup ist nicht verdrahtet');
  console.log('OK Client: Tutorial-Einstieg unter „Spiel starten“ (Setup)');
}

// Einrichten-Ansicht OHNE Wiedereinstieg-Leiste (Dennis, v129): Die
// „↩ Zurück ins Spiel“-Leiste steht NUR noch im Hauptmenü – wer ein
// neues Spiel einrichten will, wird dort nicht mehr von seinem alten
// Spiel begrüßt. Der Setup-Ablauf selbst bleibt verdrahtet: Die
// Ansicht prüft weiter das gespeicherte eigene Spiel (checkSavedTable
// läuft auch ohne Anzeige-Elemente), damit der Hook (savedTableHook)
// den „Änderungen übernehmen“-Weg für eine bestehende eigene Lobby
// verdrahten kann, und die Erstellanfrage meldet den Wiedereinstieg-
// Kontext (rejoinLobby) für die wartende Lobby.
{
  const setupAt = appJs.indexOf('function setupMenu()');
  const setupEnd = appJs.indexOf('async function checkSavedTable()', setupAt);
  const setupSrc = appJs.slice(setupAt, setupEnd);
  for (const marker of ['id="rejoin-row"', 'id="rejoin"', 'id="rejoin-leave"', 'id="rejoin-hint"'])
    assert.ok(!setupSrc.includes(marker), `Rejoin-Element darf im Setup nicht mehr stehen: ${marker}`);
  assert.ok(setupSrc.includes('checkSavedTable();'),
    'Setup-Ansicht prüft das gespeicherte eigene Spiel nicht (checkSavedTable)');
  assert.ok(setupSrc.includes('rejoinLobby: true'),
    'Setup-Erstellanfrage meldet keinen Wiedereinstieg-Kontext (rejoinLobby)');
  assert.ok(setupSrc.includes('if (d.existing)'),
    'Setup behandelt die wartende Lobby (existing) nicht');
  assert.ok(setupSrc.includes('savedSeats().find(c => c.tableId === d.tableId)'),
    'Setup sucht den gespeicherten Platz-Token für die wartende Lobby nicht');
  console.log('OK Client: Einrichten-Ansicht ohne Rejoin-Leiste, Lobby-Übernahme weiter verdrahtet');
}

// „Zurück ins Spiel“ als eigene, frei stehende Leiste ÜBER dem
// Panel gibt es nur noch im Hauptmenü (v129); im Setup ist sie weg.
// Dazu: Start-Countdown-Anzeige in der Lobby.
{
  const menuAt = appJs.indexOf('function mainMenu()');
  const menuEnd = appJs.indexOf('function setupMenu()', menuAt);
  const menuSrc = appJs.slice(menuAt, menuEnd);
  assert.ok(menuSrc.includes('rejoin-row rejoin-bar'), 'Rejoin-Leiste fehlt im Hauptmenü');
  assert.strictEqual((appJs.match(/rejoin-row rejoin-bar/g) || []).length, 1,
    'Leisten-Klasse darf nur noch im Hauptmenü auftauchen');
  const cssBar = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
  assert.ok(cssBar.includes('.rejoin-bar{'), 'Leisten-CSS (.rejoin-bar) fehlt');
  assert.ok(cssBar.includes('.start-countdown{'), 'Countdown-CSS (.start-countdown) fehlt');
  assert.ok(appJs.includes('id="start-countdown"') && appJs.includes('Spiel startet in'),
    'Start-Countdown-Anzeige in der Lobby fehlt');
  assert.ok(appJs.includes('state.startCountdown'), 'Lobby liest den Server-Countdown nicht');
  console.log('OK Client: „Zurück ins Spiel“-Leiste nur im Hauptmenü + Countdown-Anzeige');
}

// Stich-Aufpopp-Fix (Dennis): Nach der Riss-Einzieh-Animation
// bleiben die Karten abgeräumt – ein Re-Render/Poll mit demselben
// Server-State darf den Stich nicht wieder in voller Größe zeigen.
// Die Animation selbst (fx-sucked/fxSuck) bleibt unverändert, die
// „Letzter Stich“-Ansicht läuft weiter über state.lastTrick.
{
  const keySrc = appJs.match(/function trickRenderKey\(s\) \{[\s\S]*?\n\}/);
  assert.ok(keySrc, 'trickRenderKey in app.js gefunden');
  const kctx = {};
  vm.runInNewContext(keySrc[0] + '; this.key = trickRenderKey;', kctx);
  const trickA = { round: 3, trick: [{ seat: 0, cardId: 'bombe' }, { seat: 1, cardId: 'r7' }] };
  const trickA2 = { round: 3, trick: [{ seat: 0, cardId: 'bombe' }, { seat: 1, cardId: 'r7' }] };
  const trickB = { round: 3, trick: [{ seat: 2, cardId: 'g5' }] }; // erster Stich des neuen Stichs
  assert.strictEqual(kctx.key(trickA), kctx.key(trickA2),
    'gleicher Stich → gleicher Schlüssel (Re-Render erkennt den abgeräumten Stich)');
  assert.notStrictEqual(kctx.key(trickA), kctx.key(trickB),
    'neuer Stich → neuer Schlüssel (Markierung hebt sich auf, Render normal)');
  assert.strictEqual(kctx.key({ round: 3, trick: [] }), null, 'leerer Tisch → kein Schlüssel');
  const suckSrc = appJs.match(/function suckTrickCards\(s\) \{[\s\S]*?\n\}/);
  assert.ok(suckSrc, 'suckTrickCards in app.js gefunden');
  assert.ok(suckSrc[0].includes('fxSuckedTrickKey = trickRenderKey(s)'),
    'Einsauen markiert den Stich als abgeräumt');
  assert.ok(!suckSrc[0].includes("classList.remove('fx-sucked')"),
    'Einsauen entfernt die Klasse nicht mehr (das war die Aufpopp-Quelle)');
  assert.ok(appJs.includes('const play = trickSucked ? null : playOf(p.seat);'),
    'Render überspringt den abgeräumten Stich');
  assert.ok(appJs.includes('const lt = state.lastTrick'), 'Letzter-Stich-Ansicht bleibt über lastTrick bestehen');
  console.log('OK Client: Eingesaugter Stich bleibt abgeräumt (kein Aufpoppen bei Re-Render)');
}

// Lobby-Einstellungen im Setup ändern (Dennis): Hat der Spieler schon
// eine eigene offene Lobby, heißt der große Button NICHT „Spiel
// erstellen“, sondern „Änderungen übernehmen“ (Gastgeber, Wartephase)
// bzw. „Zurück ins Spiel“ (laufendes Spiel) – und die Übernahme geht an
// den Settings-Endpunkt der bestehenden Lobby, nicht ans Erstellen.
{
  const setupAt = appJs.indexOf('function setupMenu()');
  const setupEnd = appJs.indexOf('async function checkSavedTable()', setupAt);
  const setupSrc = appJs.slice(setupAt, setupEnd);
  assert.ok(setupSrc.includes('id="own-table-note"'),
    'Hinweiszeile zum eigenen offenen Spiel fehlt im Setup');
  assert.ok(setupSrc.includes('savedTableHook = (s, cand) =>'),
    'Setup erfährt nichts vom eigenen offenen Tisch (savedTableHook)');
  assert.ok(setupSrc.includes("btn.textContent = '✓ Änderungen übernehmen'"),
    'Button heißt bei eigener Lobby nicht „Änderungen übernehmen“');
  assert.ok(setupSrc.includes("btn.textContent = '↩ Zurück ins Spiel'"),
    'Button heißt bei laufendem Spiel nicht „Zurück ins Spiel“');
  // Beide Sonder-Zustände rendern kompakt (Dennis: „Änderungen
  // übernehmen“-Button ist riesig, bitte kleiner) – normale Pillengröße
  // statt des vollbreiten Riesen-Buttons, mind. 44 px hoch.
  assert.ok((setupSrc.match(/btn\.classList\.add\('compact'\)/g) || []).length >= 2,
    '„Änderungen übernehmen“/„Zurück ins Spiel“ werden nicht kompakt gerendert');
  assert.ok(setupSrc.includes("btn.classList.remove('compact')"),
    'Nach Spielende wird der kompakte Zustand nicht zurückgesetzt');
  assert.ok(css.includes('#create.compact'),
    'Kompakt-Stil für den Setup-Button fehlt im CSS');
  assert.ok(/#create\.compact\{[^}]*min-height:46px/.test(css),
    'Kompakter Setup-Button ist nicht mind. 44 px hoch (Tippbarkeit)');
  assert.ok(setupSrc.includes('prefillFromTable(s)'),
    'Formular wird nicht auf die Lobby-Einstellungen gestellt');
  assert.ok(setupSrc.includes('/settings`'),
    'Übernahme geht nicht an den Settings-Endpunkt der bestehenden Lobby');
  assert.ok(setupSrc.includes('...settingsPayload()'),
    'Übernahme schickt die Menü-Einstellungen nicht mit');
  // Der Hook-Mechanismus selbst: checkSavedTable meldet den gefundenen
  // Tisch, das Hauptmenü setzt den Hook zurück.
  assert.ok(appJs.includes('let savedTableHook = null'),
    'savedTableHook ist nicht deklariert');
  const csAt = appJs.indexOf('async function checkSavedTable()');
  const csSrc = appJs.slice(csAt, csAt + 4000);
  assert.ok(csSrc.includes('savedTableHook(s, cand)'),
    'checkSavedTable meldet den eigenen Tisch nicht an den Hook');
  assert.ok(appJs.includes('savedTableHook = null; // Setup-Hook gilt nur in der Setup-Ansicht'),
    'Hauptmenü setzt den Setup-Hook nicht zurück');
  console.log('OK Client: Setup-Button „Änderungen übernehmen“ bei eigener Lobby, „Zurück ins Spiel“ bei laufendem Spiel');
}

// Erststart-Abfrage: Nur beim allerersten Start (frischer lokaler Stand)
// wird nach dem Intro einmalig „Tutorial spielen?“ gefragt. Das Flag
// wiz-tutorial-asked wird sofort gesetzt – die Frage kommt nie wieder.
{
  for (const marker of ['function maybeAskTutorialFirstStart', 'wiz-tutorial-asked',
    "localStorage.getItem('wiz-tutorial-asked')", "localStorage.setItem('wiz-tutorial-asked', '1')",
    'id="first-tutorial-yes"', 'id="first-tutorial-no"', '🎓 Ja, Tutorial spielen',
    'Nein, direkt ins Hauptmenü', 'maybeAskTutorialFirstStart();'])
    assert.ok(appJs.includes(marker), `Erststart-Marker fehlt: ${marker}`);
  const fn = appJs.match(/function maybeAskTutorialFirstStart\(\) \{[\s\S]*?\n\}/);
  assert.ok(fn, 'maybeAskTutorialFirstStart gefunden');
  // Flag wird gesetzt, bevor der Dialog überhaupt aufgeht (nie wieder).
  assert.ok(fn[0].indexOf("localStorage.setItem('wiz-tutorial-asked', '1')")
      < fn[0].indexOf('modal('),
    'Erststart-Flag muss vor dem Dialog gesetzt werden');
  assert.ok(fn[0].indexOf("localStorage.getItem('wiz-tutorial-asked')")
      < fn[0].indexOf("localStorage.setItem('wiz-tutorial-asked', '1')"),
    'Erststart-Flag muss vor dem Setzen geprüft werden');
  // Ja startet das Tutorial, Nein schließt nur den Dialog.
  assert.ok(fn[0].includes("$('#first-tutorial-yes').onclick = () => { closeModal(); startTutorial(); }"),
    'Erststart-Ja startet das Tutorial nicht');
  assert.ok(fn[0].includes("$('#first-tutorial-no').onclick = () => closeModal()"),
    'Erststart-Nein schließt den Dialog nicht');
  // Aufruf hängt am Intro-Wegtippen (Einstieg ins Hauptmenü), nicht am Beenden.
  const introAt = appJs.indexOf('function showIntro()');
  assert.ok(appJs.slice(introAt).includes('maybeAskTutorialFirstStart();'),
    'Erststart-Abfrage hängt nicht am Intro');
  console.log('OK Client: Erststart fragt einmalig nach dem Tutorial (Flag, Ja startet Tutorial)');
}

// Eigene Mischung: Checkbox-Grid zweispaltig mit Umbruch, damit auf
// 390x844 und 360x740 alle Sonderkarten-Namen vollständig lesbar sind
// (vorher 3 Spalten + nowrap/overflow:hidden → Namen abgeschnitten).
{
  for (const marker of ['.custom-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))',
    '.custom-grid .chk{white-space:normal;overflow:visible;font-size:14.5px',
    '.custom-grid .chk input{flex:0 0 auto;width:19px;height:19px'])
    assert.ok(css.includes(marker), `Custom-Grid-Stil fehlt: ${marker}`);
  assert.ok(!css.includes('.custom-grid{display:grid;grid-template-columns:repeat(3'),
    'Custom-Grid ist noch dreispaltig');
  // Geometrie-Check: längster Kartenname muss in eine Spalte passen.
  // Spaltenbreite = (Viewport − App-Padding 16 − Panel-Padding 24 −
  // Panel-Rand 2 − Spaltenabstand 10) / 2; davon Checkbox 19 + Abstand 7
  // + Feld-Padding 16 abziehen → reine Textbreite. Zeichenbreite für
  // Georgia 14,5 px konservativ mit 8,2 px pro Zeichen angesetzt.
  const labelSrc = appJs.match(/const SPECIAL_LABEL = \{[^}]*\}/);
  assert.ok(labelSrc, 'SPECIAL_LABEL gefunden');
  const labels = [...labelSrc[0].matchAll(/([a-z]+):'([^']+)'/g)].map(m => m[2]);
  assert.ok(labels.length >= 14, 'Sonderkarten-Labels fehlen');
  const longest = labels.reduce((a, b) => (b.length > a.length ? b : a), '');
  for (const vp of [390, 360]) {
    const colW = (vp - 16 - 24 - 2 - 10) / 2;
    const textW = colW - 19 - 7 - 16;
    assert.ok(longest.length * 8.2 <= textW,
      `Längster Name „${longest}“ passt bei ${vp}px nicht in eine Spalte (${textW.toFixed(0)}px)`);
  }
  console.log(`OK Client: Eigene Mischung zweispaltig, längster Name „${longest}“ passt bei 390/360 px`);
}

// Einfarben-Fluch: Texte nur „Nur der Zahlenwert einer Karte zählt“ –
// kein Trumpf-Hinweis im Modus-Kontext (Setup, Spiel-Banner, Anleitung).
// Zahlenkarten werden im Spiel grau gezeigt (Graustufen-Filter auf
// Tisch, Hand, Stirn-Karten, Trumpfkarte, letztem Stich und Zoom);
// Magier/Gaukler/Sonderkarten behalten ihre Farben.
{
  assert.ok(appJs.includes('Einfarben-Fluch (nur der Zahlenwert einer Karte zählt)'),
    'Setup-Beschreibung zum Einfarben-Fluch fehlt');
  assert.ok(!appJs.includes('alle Zahlenkarten eine Farbe, nur Wert zählt'),
    'Alte Einfarben-Beschreibung noch im Setup');
  assert.ok(appJs.includes('⚠ Einfarben-Fluch aktiv – nur der Zahlenwert zählt'),
    'Spiel-Banner zum Einfarben-Fluch fehlt');
  const einfSection = anleitungHtml.slice(anleitungHtml.indexOf('<h4>Einfarben-Fluch</h4>'),
    anleitungHtml.indexOf('<h4>Großmagier-Modus</h4>'));
  assert.ok(einfSection.includes('Nur der') && einfSection.includes('Zahlenwert'),
    'Anleitung: Einfarben-Fluch ohne Zahlenwert-Erklärung');
  assert.ok(!einfSection.includes('Trumpf'),
    'Anleitung: Trumpf-Hinweis steht noch im Einfarben-Fluch');
  assert.ok(einfSection.includes('grau eingefärbt'),
    'Anleitung: Grau-Hinweis zum Einfarben-Fluch fehlt');
  for (const marker of ['function grayCardCls', 'const isNumberCard', "c.kind === 'suit'",
    "state.einfarbig && isNumberCard(id)", "' gray-card'"])
    assert.ok(appJs.includes(marker), `Einfarben-Grau-Marker fehlt: ${marker}`);
  assert.ok((appJs.match(/grayCardCls\(/g) || []).length >= 6,
    'Grau-Klasse wird nicht an allen Kartenstellen gesetzt (Tisch/Hand/Stirn/Trumpf/letzter Stich/Zoom)');
  assert.ok(css.includes('img.gray-card{filter:grayscale(1)'),
    'Graustufen-Filter für Zahlenkarten fehlt im CSS');
  // Logik per VM: nur Zahlenkarten (kind 'suit') werden grau, und nur
  // wenn der Fluch aktiv ist.
  const gSrc = appJs.match(/const isNumberCard[\s\S]*?function grayCardCls[\s\S]*?\n\}/);
  assert.ok(gSrc, 'Grau-Helfer gefunden');
  const gctx = { CARDS:{ 'rot-05':{kind:'suit'}, 'rot-magier':{kind:'zauberer'},
    'sonder-drache':{kind:'special'} }, state:{ einfarbig:true } };
  vm.runInNewContext(gSrc[0] + '; this.cls = grayCardCls;', gctx);
  assert.strictEqual(gctx.cls('rot-05'), ' gray-card', 'Zahlenkarte wird nicht grau');
  assert.strictEqual(gctx.cls('rot-magier'), '', 'Magier darf nicht grau werden');
  assert.strictEqual(gctx.cls('sonder-drache'), '', 'Sonderkarte darf nicht grau werden');
  gctx.state.einfarbig = false;
  assert.strictEqual(gctx.cls('rot-05'), '', 'Ohne Fluch darf nichts grau werden');
  console.log('OK Client: Einfarben-Fluch – nur Zahlenwert, Zahlenkarten grau, kein Trumpf-Text');
}

// Lobby-Einstellungszeile: nur Paketname, Aufzählung nur bei Eigener Mischung.
{
  const labelSrc = appJs.match(/const SPECIAL_LABEL = \{[^}]*\};/)[0];
  const mtSrc = appJs.match(/function modeText\(s\) \{[\s\S]*?\n\}/)[0];
  const ctx = {};
  vm.runInNewContext(labelSrc + '\n' + mtSrc + '; this.modeText = modeText;', ctx);
  assert.strictEqual(ctx.modeText({ mode:'dennis', modeLabel:'Das Große Ritual', deckSize:72, specials:['drache','fee','bombe'] }),
    'Das Große Ritual · 72 Karten', 'Standard-Paket zählt Sonderkarten auf');
  assert.strictEqual(ctx.modeText({ mode:'basis', modeLabel:'Grunddeck', deckSize:60, specials:[] }),
    'Grunddeck · 60 Karten', 'Grunddeck ohne Paketname/Aufzählung falsch');
  assert.strictEqual(ctx.modeText({ mode:'jubilaeum', modeLabel:'Schattenpakt', deckSize:67, specials:['drache'] }),
    'Schattenpakt · 67 Karten', 'Schattenpakt zählt Sonderkarten auf');
  const custom = ctx.modeText({ mode:'custom', modeLabel:'Eigene Mischung', deckSize:62, specials:['drache','nebel'] });
  assert.ok(custom.includes('Weltenfresser') && custom.includes('Nebel'), 'Eigene Mischung ohne Karten-Aufzählung: ' + custom);
  console.log('OK Client: Lobby zeigt nur Paketname, Aufzählung nur bei Eigener Mischung');
}

// Hauptmenü: „Spiel beitreten“ ist optisch vollständig an „Spiel
// starten“ angeglichen – gleiche Stil-Klassen (Portal-Design in
// dunklem Gold), gleiches Label-Element, gleicher Flammen-Übergang,
// kein Blau und keine eigene Button-Animation mehr.
{
  const menuAt = appJs.indexOf('function mainMenu()');
  const menuSrc = appJs.slice(menuAt, appJs.indexOf('function profileMenu()', menuAt));
  const playBtn = menuSrc.match(/<button class="([^"]+)" id="menu-play">/);
  const joinBtn = menuSrc.match(/<button class="([^"]+)" id="menu-join">/);
  assert.ok(playBtn && joinBtn, 'Start-/Beitreten-Button im Hauptmenü fehlt');
  assert.strictEqual(joinBtn[1], playBtn[1],
    'Beitreten-Button nutzt nicht dieselben Stil-Klassen wie der Start-Button');
  assert.ok(joinBtn[1].split(' ').includes('portal-play'),
    'Beitreten-Button ohne Portal-Stil-Klasse');
  assert.ok(menuSrc.includes('<span class="portal-play-label">${ICONS.key} Spiel beitreten</span>'),
    'Beitreten-Button ohne Portal-Label wie beim Start-Button');
  assert.ok(!appJs.includes('🚪'), 'Tür-Symbol noch irgendwo im Client (Dennis: weg damit)');
  assert.ok(appJs.includes("$('#menu-join').onclick = e => portalToJoin(e.currentTarget)"),
    'Beitreten-Button ohne Flammen-Übergang (portalToJoin)');
  assert.ok(appJs.includes('function portalToJoin(btn) { portalBurn(btn, openGamesMenu); }'),
    'portalToJoin reicht nicht an openGamesMenu weiter');
  assert.ok(!appJs.includes('portal-join') && !css.includes('portal-join'),
    'Alter Beitreten-Sonderstil (portal-join) noch vorhanden');
  assert.ok(!css.includes('joinPulse'), 'Blaue Puls-Animation des Beitreten-Buttons noch im CSS');
  for (const blau of ['#dff3ff', '#0a1424', 'rgba(140,190,255', 'rgba(74,144,217', 'rgba(64,140,220'])
    assert.ok(!css.includes(blau), `Blaue Button-Farbe noch im CSS: ${blau}`);
  console.log('OK Client: Beitreten-Button = Start-Button-Stil (Portal/Gold), kein Blau im Hauptmenü');
}

// Freundeslisten-Layout: Name mit Mindestbreite, Buttons umbrechen statt
// den Namen zeichenweise senkrecht zu zerlegen.
for (const marker of ['.friend-name{flex:1 1 150px;min-width:0', 'flex-wrap:wrap',
  '.friend-name b{overflow-wrap:anywhere;word-break:normal}', '.friend-row .btn{margin:0;padding:9px 10px;flex:0 0 auto}'])
  assert.ok(css.includes(marker), `Freunde-Layout-CSS fehlt: ${marker}`);
console.log('OK Client: Freundesliste – Name waagerecht, Spalte darf schrumpfen, Buttons umbrechen');

// Freundschaftsanfragen, DM-Benachrichtigung, Beitreten, Lobby-Invite,
// Weitergabe-Markierung, Farb-Badges, Bannkreis-/Farbwechsel-Auswahl.
for (const marker of ['function friendButtons', 'function bindFriendButtons', 'function friendRequestsHtml',
  'data-friend-add', 'data-friend-accept', 'data-friend-decline', 'data-friend-remove', 'data-friend-join',
  'Freundschaftsanfragen', 'Anfrage gesendet',
  'function updateDmNotice', 'function showDmToast', 'dm-toast', 'Neue Nachricht von', 'clearDmUnreadLocal',
  'id="menu-join"', 'function openGamesMenu', '/api/open-games', 'portalToJoin', 'data-open-join',
  'function loadLobbyInviteFriends', 'data-lobby2-invite', 'Freunde einladen',
  'give-selected', 'give-badge', 'let giveSelection',
  'function suitChoiceBadge', 'suit-dot suit-', 'function choiceSuffix', 'data-zoom-choice',
  'function bannkreisNeedsChoice', 'excludeSuit', 'Aktueller Trumpf ist',
  'function sortHand', 'sortHand(me.hand, state.trump)'])
  assert.ok(appJs.includes(marker), `Neuer Client-Marker fehlt: ${marker}`);
for (const marker of ['.hcard.give-selected{', '.suit-dot.suit-rot{', '.dm-badge{', '.dm-toast{',
  '.open-game-row{'])
  assert.ok(css.includes(marker), `Neues Client-CSS fehlt: ${marker}`);
// Weitergabe-Schritte dürfen keinen Zoom öffnen: handTap behandelt
// jongleurPass/diebChoice VOR dem cardZoom-Fallthrough und markiert nur.
{
  const ht = appJs.slice(appJs.indexOf('function handTap'), appJs.indexOf('function choiceModal'));
  const passAt = ht.indexOf("state.phase==='jongleurPass'");
  const diebAt = ht.indexOf("state.phase==='diebChoice'");
  const zoomAt = ht.indexOf('cardZoom(id, why)');
  assert.ok(passAt >= 0 && diebAt >= 0 && zoomAt > diebAt, 'Weitergabe-Schritte laufen noch in den Zoom');
  assert.ok(ht.includes('giveSelection = id'), 'Weitergabe-Auswahl wird nicht markiert');
  // Klingentänzer: KEIN großer Bestätigungs-Button mehr (Dennis) – der
  // zweite Tipp auf die markierte Karte (Markierung = Tippziel) gibt ab.
  assert.ok(!appJs.includes('id="give-confirm"'), 'Großer Weitergeben-Button noch da');
  assert.ok(ht.includes("if (giveSelection === id)") && ht.includes("act({type:'jongleur', cardId:id})"),
    'Bestätigung über die Karten-Markierung fehlt');
  assert.ok(appJs.includes('Markierte Karte nochmal antippen = weitergeben'), 'Hinweiszeile zur Markierungs-Bestätigung fehlt');
  console.log('OK Client: Weitergabe markiert statt Zoom, Bestätigung per Karten-Markierung (kein großer Button)');
}

// Dieb-Tausch (Dennis): Der große „✓ Tauschen“-Button ist WEG – er war
// der zweite, konkurrierende Bestätigungsweg neben der Karten-
// Markierung und die Fehlerquelle beim Ausspielen. Jetzt gilt exakt
// das Klingentänzer-Muster als EINZIGER Pfad: Ziel antippen, Karte
// antippen = gold markieren (kleine „✓ Tauschen“-Markierung an der
// Karte), markierte Karte nochmal antippen = Tausch ausführen. Die
// Zielspieler-Auswahl bleibt unverändert.
{
  assert.ok(!appJs.includes('dieb-confirm'), 'Großer Dieb-Bestätigungs-Button noch da');
  assert.ok(!appJs.includes('id="dieb-confirm"'), 'Dieb-Button noch im Render');
  assert.ok(appJs.includes('Markierte Karte nochmal antippen = tauschen'), 'Dieb-Hinweiszeile zum Doppeltipp fehlt');
  assert.ok(appJs.includes("state.phase==='diebChoice'?'✓ Tauschen':'✓ Weitergeben'"),
    'Kleine Tauschen-Markierung an der Karte fehlt');
  // Funktional in der VM: handTap führt den kompletten Doppeltipp-
  // Ablauf aus – ohne Ziel nur Zoom-Hinweis, mit Ziel erst markieren
  // (keine Aktion), dann mit dem zweiten Tipp genau EIN Tausch-Act.
  const htSrc = appJs.slice(appJs.indexOf('function handTap'), appJs.indexOf('function choiceModal'));
  const acts = [], zooms = [];
  const hctx = {
    CARDS: { 'rot-05': { kind: 'suit', suit: 'rot' } },
    state: { phase: 'diebChoice', pending: { seat: 0 }, mySeat: 0, paused: false,
      players: [{ name: 'Ich' }, { name: 'Ziel' }], legal: [], current: 1, trick: [] },
    diebTarget: null, giveSelection: null,
    cardZoom: (id, why) => zooms.push([id, why]),
    sfxCard: () => {}, sfxOwnCard: () => {}, render: () => {},
    act: body => acts.push(body),
    displayName: p => p.name,
    choiceModal: () => { throw new Error('choiceModal darf beim Dieb nicht öffnen'); },
    bannkreisNeedsChoice: () => false,
    showErr: () => {},
  };
  vm.runInNewContext(htSrc + '; this.tap = handTap;' +
    ' this.sel = () => giveSelection; this.tgt = () => diebTarget;', hctx);
  hctx.tap('rot-05'); // ohne Ziel: nur Hinweis-Zoom, keine Markierung
  assert.strictEqual(zooms.length, 1, 'ohne Ziel muss der Zoom-Hinweis kommen');
  assert.strictEqual(hctx.sel(), null, 'ohne Ziel darf nichts markiert sein');
  assert.strictEqual(acts.length, 0, 'ohne Ziel keine Aktion');
  hctx.diebTarget = 1; // Ziel gewählt (Ziel-Buttons wie bisher)
  hctx.tap('rot-05'); // erster Tipp: nur markieren
  assert.strictEqual(hctx.sel(), 'rot-05', 'erster Tipp muss die Karte markieren');
  assert.strictEqual(acts.length, 0, 'erster Tipp darf noch nicht tauschen');
  hctx.tap('rot-05'); // zweiter Tipp auf die markierte Karte: tauschen
  assert.strictEqual(acts.length, 1, 'zweiter Tipp muss genau einen Tausch auslösen');
  assert.strictEqual(acts[0].type, 'dieb', 'Aktions-Typ muss dieb sein');
  assert.strictEqual(acts[0].target, 1, 'Tausch-Ziel muss das gewählte sein');
  assert.strictEqual(acts[0].giveCardId, 'rot-05', 'Tauschkarte muss die markierte sein');
  assert.strictEqual(hctx.sel(), null, 'Markierung nach dem Tausch zurückgesetzt');
  assert.strictEqual(hctx.tgt(), null, 'Ziel nach dem Tausch zurückgesetzt');
  console.log('OK Client: Dieb-Tausch nur per Doppeltipp auf die markierte Karte (kein großer Button)');
}

// --- Dennis/Sophia-Fixes: doppelte Anfrage-Buttons, späte Sozial-
// Updates, Namens-Überlauf in Lobby-Karten, kleiner Rejoin-Button ---
{
  // Echte Client-Funktionen aus app.js ziehen und ausführen.
  const grabFn = name => {
    const m = appJs.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`));
    assert.ok(m, `${name} in app.js gefunden`);
    return m[0];
  };
  const escLine = appJs.match(/const esc = .*/)[0];
  const fugenLine = appJs.match(/const NAME_FUGEN = \{[\s\S]*?\};/)[0];
  const ctx = { knownOpenGames: [], lastUnreadDm: { total:0, byFriend:{} } };
  vm.runInNewContext([
    escLine, fugenLine,
    'function avatarHtml() { return "<span class=\\"avatar\\"></span>"; }',
    'function leagueBadge() { return ""; }',
    'function openGameFor() { return null; }',
    'function dmBadgeFor() { return ""; }',
    grabFn('displayName'), grabFn('softHyphenHtml'), grabFn('nameWordParts'),
    grabFn('nameSyllableParts'), grabFn('nameSpanHtml'), grabFn('friendButtons'),
    grabFn('friendRequestsHtml'), grabFn('socialFriendRow'), grabFn('playerStatusText'),
    '; this.friendButtons = friendButtons; this.friendRequestsHtml = friendRequestsHtml;',
    'this.socialFriendRow = socialFriendRow; this.nameSpanHtml = nameSpanHtml;'
  ].join('\n'), ctx);

  const dennis = { id:'p-dennis', name:'Dennis', title:'Stichjäger', level:5, friendState:'incoming', online:true };

  // 1) Eingehende Anfrage: In der Spieler-Liste NUR Status, keine
  //    Annehmen/Ablehnen-Buttons (die stehen nur in der Anfragen-Box).
  const rowHtml = ctx.socialFriendRow(dennis);
  assert.ok(rowHtml.includes('📩 Anfrage erhalten'), 'Spieler-Liste zeigt keinen Status „Anfrage erhalten“');
  assert.ok(!rowHtml.includes('data-friend-accept') && !rowHtml.includes('data-friend-decline'),
    'Spieler-Liste zeigt doppelte Annehmen/Ablehnen-Buttons');
  const listBtns = ctx.friendButtons(dennis, { list:true });
  assert.ok(listBtns.includes('Anfrage erhalten') && !listBtns.includes('data-friend-accept'),
    'friendButtons im Listen-Modus zeigt noch Buttons statt Status');
  // Ausgehende Anfrage in der Liste: ebenfalls nur Status.
  const outBtns = ctx.friendButtons({ ...dennis, friendState:'outgoing' }, { list:true });
  assert.ok(outBtns.includes('Anfrage gesendet') && !outBtns.includes('<button'),
    'Ausgehende Anfrage in der Liste zeigt keinen reinen Status');

  // Anfragen-Box: dort (und nur dort) stehen die Buttons – genau einmal
  // pro Anfrage im kombinierten Freunde-Inhalt.
  const boxHtml = ctx.friendRequestsHtml({ requestsIn:[dennis] });
  assert.ok(boxHtml.includes('data-friend-accept') && boxHtml.includes('data-friend-decline'),
    'Anfragen-Box ohne Annehmen/Ablehnen-Buttons');
  const combined = boxHtml + rowHtml;
  assert.strictEqual((combined.match(/data-friend-accept/g) || []).length, 1,
    'Annehmen-Button kommt im Freunde-Inhalt nicht genau einmal vor');
  assert.strictEqual((combined.match(/data-friend-decline/g) || []).length, 1,
    'Ablehnen-Button kommt im Freunde-Inhalt nicht genau einmal vor');
  // Ohne Listen-Modus (Anfragen-Box-Pfad) bleiben die Buttons erhalten.
  assert.ok(ctx.friendButtons(dennis).includes('data-friend-accept'),
    'friendButtons ohne Listen-Modus hat keine Annehmen-Buttons mehr');
  // Alle Listen-Aufrufe im Client nutzen den Listen-Modus.
  assert.ok(appJs.includes("friendButtons(p, { list:true })"),
    'Listen-Aufrufe ohne Listen-Modus');
  console.log('OK Client: Freundschaftsanfrage nur einmal mit Buttons, in Listen nur Status');

  // 2) Schnellere Sozial-Updates: Heartbeat 3 s, Anfragen-Toast,
  //    Fokus-Heartbeat, Live-Nachladen im offenen Freunde-Menü.
  assert.ok(appJs.includes('setInterval(heartbeat, 3000)'), 'Heartbeat nicht auf 3000 ms verkürzt');
  assert.ok(!appJs.includes('setInterval(heartbeat, 5000)'), 'Alter 5-s-Heartbeat noch vorhanden');
  for (const marker of ['function noteFriendRequests', 'function showFriendRequestToast',
    'Neue Freundschaftsanfrage', 'friend-toast', "window.addEventListener('focus'",
    'function stopFriendsScreenRefresh', 'friendsScreenTimer = setInterval'])
    assert.ok(appJs.includes(marker), `Sozial-Update-Marker fehlt: ${marker}`);
  const friendsRefresh = appJs.slice(appJs.indexOf('friendsScreenTimer = setInterval'),
    appJs.indexOf('friendsScreenTimer = setInterval') + 400);
  assert.ok(friendsRefresh.includes('4000'), 'Freunde-Bildschirm lädt nicht alle 4 s nach');
  const modalRefresh = appJs.slice(appJs.indexOf('async function refreshLobbyModal'),
    appJs.indexOf('async function refreshLobbyModal') + 700);
  // Freunde-Tab lädt live nach – seit die Spieler-Suche aus der Ansicht
  // geflogen ist (Dennis), ohne Fokus-Wächter direkt per loadLobbyFriends.
  assert.ok(modalRefresh.includes('loadLobbyFriends()'),
    'Offenes Sozialmenü (Freunde-Tab) lädt nicht live nach');
  console.log('OK Client: Sozial-Updates schneller (Heartbeat 3 s, Toast, Live-Nachladen)');

  // 3) Langer Titel bleibt im Rahmen: Shrink-Klasse greift, CSS hat
  //    Ellipsis-Regel und keine starre Mindestbreite mehr.
  const longHtml = ctx.nameSpanHtml('Schattenwanderer Sophia · Lv. 5');
  assert.ok(longHtml.includes('player-name long-name'),
    'Langer Name bekommt keine Shrink-Klasse (long-name)');
  assert.ok(longHtml.includes('<b>Schat&shy;ten&shy;wan&shy;derer Sop&shy;hia · Lv. 5</b>'), 'Langer Name falsch gerendert');
  const shortHtml = ctx.nameSpanHtml('Dennis');
  assert.ok(shortHtml.includes('class="player-name"') && !shortHtml.includes('long-name'),
    'Kurzer Name bekommt unnötig die Shrink-Klasse');
  for (const marker of ['.friend-name .player-name{display:inline-block;max-width:100%;min-width:0;',
    '.friend-name .player-name.long-name{font-size:13.5px}',
    '.friend-name small{color:#cfc0a0;display:block;overflow-wrap:anywhere}'])
    assert.ok(css.includes(marker), `Namens-Rahmen-CSS fehlt: ${marker}`);
  assert.ok(!css.includes('.friend-name{flex:1 1 150px;min-width:150px'),
    'Alte starre Mindestbreite der Namensspalte noch vorhanden');
  assert.ok(!css.includes('min-width:170px'), 'Alte starre Mindestbreite (Lobby-Zeile) noch vorhanden');
  assert.ok(appJs.includes('nameSpanHtml(displayName(p))'), 'Spieler-Zeilen nutzen nameSpanHtml nicht');
  console.log('OK Client: Lange Titel/Namen bleiben im Rahmen (Umbruch + Shrink)');

  // 4) „Zurück ins Spiel“ als kompakte Pille + rotes ✕ daneben, mit dem
  // man das Spiel direkt vom Hauptmenü verlässt (mit Rückfrage). Kein
  // Vollbreite-Riesenbutton mehr; es gibt immer nur EINEN Eintrag.
  const rejoinRule = css.match(/\.btn\.rejoin\{[^}]*\}/);
  assert.ok(rejoinRule, '.btn.rejoin-Regel fehlt');
  assert.ok(rejoinRule[0].includes('font-size:16px'), 'Rejoin-Button nicht kompakt (Schrift)');
  assert.ok(rejoinRule[0].includes('padding:11px 18px'), 'Rejoin-Button nicht kompakt (Padding)');
  assert.ok(rejoinRule[0].includes('min-height:46px'), 'Rejoin-Button ohne Mindest-Tap-Höhe');
  assert.ok(!rejoinRule[0].includes('width:100%'), 'Rejoin-Button füllt noch die volle Breite');
  assert.ok(css.includes('.rejoin-row{'), 'Rejoin-Zeile (Pille + ✕) fehlt im CSS');
  assert.ok(css.includes('.rejoin-x{'), 'Rotes Verlassen-✕ fehlt im CSS');
  assert.ok(appJs.includes('id="rejoin-leave"'), 'Rotes ✕ neben „Zurück ins Spiel“ fehlt');
  assert.ok(appJs.includes('function confirmLeaveSavedGame'), 'Verlassen-Rückfrage aus dem Hauptmenü fehlt');
  assert.ok(appJs.includes("type:'leave'") || appJs.includes('type: \'leave\''), 'Client schickt kein leave an den Server');
  console.log('OK Client: Rejoin kompakte Pille + rotes ✕ mit Verlassen-Rückfrage');
}

// ---------- Nacht-Bau v86: Menü-Umbau, Musik nur in Optionen, Einladen, Lobby ----------
{
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
  const menuAt = appJs.indexOf('function mainMenu()');
  const menuEnd = appJs.indexOf('function profileMenu()', menuAt);
  const menuSrc = appJs.slice(menuAt, menuEnd);
  // Hauptmenü heißt jetzt „Spiel erstellen“ (Lobby wird erstellt,
  // gestartet wird erst in der Lobby – dort bleibt „Spiel starten“).
  assert.ok(menuSrc.includes('▶ Spiel erstellen'), 'Hauptmenü-Button heißt nicht „Spiel erstellen“');
  assert.ok(!menuSrc.includes('▶ Spiel starten'), 'Alter Hauptmenü-Button „Spiel starten“ noch da');
  assert.ok(appJs.includes('Spiel starten (Bots füllen auf)'), 'Lobby-Startbutton umbenannt? Er muss „Spiel starten“ bleiben');
  // Bereit-System (Dennis): Gäste bekommen einen Bereit-Umschalter in
  // der Lobby, der Gastgeber sieht „Warte auf Bereit von: …“, und die
  // Spielerkarten zeigen Bereit/Nicht-bereit-Vermerke.
  assert.ok(appJs.includes('id="ready"'), 'Bereit-Button der Gäste fehlt in der Lobby');
  assert.ok(appJs.includes("type:'ready'"), 'Bereit-Aktion wird vom Client nicht geschickt');
  assert.ok(appJs.includes('Warte auf Bereit von:'), 'Warte-Hinweis auf unbereite Gäste fehlt in der Lobby');
  assert.ok(appJs.includes('ready-chip') && appJs.includes('notready-chip'), 'Bereit-Vermerke an den Lobby-Karten fehlen');
  assert.ok(css.includes('.chip.ready-chip') && css.includes('.chip.notready-chip'), 'Bereit-Vermerk-Styles fehlen');
  // Tages-Challenge: kein Grid-Button mehr, dafür Symbol in der Leiste.
  assert.ok(!menuSrc.includes('id="menu-daily"') === false, 'Challenge-Symbol fehlt in der Leiste');
  assert.ok(menuSrc.includes("$('#menu-daily').onclick") || appJs.includes("$('#menu-daily')"),
    'Challenge-Symbol nicht verdrahtet');
  assert.ok(!/class="btn[^"]*" id="menu-daily"/.test(menuSrc), 'Challenge noch als Menü-Button vorhanden');
  // Erfolge: kein Grid-Button mehr im Hauptmenü, dafür im Profil.
  assert.ok(!menuSrc.includes('id="menu-achievements"'), 'Erfolge-Button noch im Hauptmenü');
  const profAt = appJs.indexOf('function profileMenu()');
  const profSrc = appJs.slice(profAt, profAt + 6000);
  assert.ok(profSrc.includes('id="prof-achievements"'), 'Erfolge-Button fehlt im Profil');
  assert.ok(profSrc.includes('Erfolge'), 'Erfolge-Beschriftung fehlt im Profil');
  // Leisten-Symbole dunkel & einheitlich (Dennis): Gold-Glyphen (SVG)
  // statt bunter Emojis – Sozial = EINE Figur, Freunde = zwei Figuren,
  // Tages-Challenge = Kalenderblatt mit heutiger Tageszahl + roter
  // Badge für offene Challenges.
  assert.ok(menuSrc.includes('id="menu-players" title="Sozialmenü" aria-label="Sozialmenü öffnen">${ICONS.person}'),
    'Sozialmenü-Symbol ist nicht die dunkle Einzel-Figur');
  assert.ok(menuSrc.includes('${ICONS.friends}'), 'Freunde-Symbol (zwei Figuren) fehlt');
  assert.ok(menuSrc.includes('${ICONS.chat}'), 'Chat-Symbol fehlt');
  assert.ok(menuSrc.includes('${dailyIconHtml()}'), 'Kalender-Symbol der Tages-Challenge fehlt');
  for (const gone of ['📅', '💬', '👤', '👥', '🚪'])
    assert.ok(!menuSrc.includes(gone), `Altes Emoji noch in der Leiste: ${gone}`);
  assert.ok(appJs.includes('class="cal-glyph"') && appJs.includes('id="cal-day"') && appJs.includes('berlinToday'),
    'Kalenderblatt mit Tageszahl fehlt');
  assert.ok(appJs.includes('id="daily-open-badge"') && appJs.includes('function refreshDailyBadge')
    && appJs.includes('function markDailyDone') && appJs.includes('function dailyOpenCount'),
    'Offene-Challenge-Badge/Logik fehlt');
  // Genau EINE offene Challenge pro Tag (Dennis): Die Badge zählt nur
  // die heutige – 1, solange heute ungespielt, sonst keine. Kein
  // Aufsammeln verpasster Tage mehr; der Server-Status (doneToday)
  // wird im Challenge-Menü und im Ranglisten-Reiter ausgewertet.
  assert.ok(appJs.includes("dailyDoneList().includes(berlinToday().key) ? 0 : 1"),
    'Badge zählt nicht nur die heutige Challenge');
  assert.ok(appJs.includes('data.doneToday') && appJs.includes('daily.doneToday'),
    'Server-Tagesstatus wird nicht ausgewertet');
  assert.ok(css.includes('.cal-glyph') && css.includes('.daily-badge') && css.includes('.strip-icon svg'),
    'Stile für Kalenderblatt/Badge/Glyphen fehlen');
  // Musik: KEIN Schnellschalter/Symbol in der Leiste (Dennis-Korrektur) –
  // geschaltet wird nur in den Optionen (dort muss der Schalter stehen).
  assert.ok(!menuSrc.includes('id="menu-music"'), 'Musik-Symbol steht noch in der Leiste');
  assert.ok(!menuSrc.includes("$('#menu-music')"), 'Musik-Schnellschalter noch im Hauptmenü verdrahtet');
  assert.ok(!menuSrc.includes('🔊') && !menuSrc.includes('🔇'), 'Lautstärke-Symbol noch im Hauptmenü');
  assert.ok(appJs.includes('id="opt-music"'), 'Musik-Schalter fehlt in den Optionen');
  assert.ok(appJs.includes('function setMusic'), 'setMusic-Helfer für den Optionen-Schalter fehlt');
  assert.ok(appJs.includes("localStorage.setItem('wiz-music'"), 'setMusic schreibt die Einstellung nicht');
  assert.ok(!css.includes('.strip-icon.music-off'), 'Musik-Aus-Stil für das Leisten-Symbol noch da');
  console.log('OK Client: Menü-Umbau (Spiel erstellen, Kalender-Challenge mit Tageszahl + Badge, Erfolge im Profil, dunkle Gold-Symbole, kein Musik-Symbol in der Leiste)');
}
{
  // Musik-Umschalter funktional: setMusic schreibt dieselbe
  // localStorage-Einstellung, die auch der Optionen-Schalter nutzt.
  const m = appJs.match(/function setMusic\([\s\S]*?\n\}/);
  assert.ok(m, 'setMusic in app.js gefunden');
  const store = {};
  const ctx = { localStorage: { setItem: (k, v) => { store[k] = v; }, getItem: k => store[k] ?? null },
    unlockAudio: () => {}, applyAudioOptions: () => {} };
  vm.runInNewContext(m[0] + '; this.setMusic = setMusic;', ctx);
  ctx.setMusic(false);
  assert.strictEqual(store['wiz-music'], '0', 'Musik aus wird nicht gespeichert');
  ctx.setMusic(true);
  assert.strictEqual(store['wiz-music'], '1', 'Musik an wird nicht gespeichert');
  console.log('OK Client: Musik-Schalter in den Optionen schaltet die gespeicherte Einstellung');
}
{
  // Einladen-Menü schlank: keine externen Kanal-Buttons mehr.
  const shareAt = appJs.indexOf('function shareBlock()');
  const shareSrc = appJs.slice(shareAt, appJs.indexOf('function bindShare()', shareAt));
  for (const gone of ['wa.me', 'mailto:', 'WhatsApp', 'Instagram', 'E-Mail'])
    assert.ok(!shareSrc.includes(gone), `Einladen-Menü enthält noch: ${gone}`);
  for (const keep of ['id="share-native"', 'Link teilen', 'id="copy-link"', 'Link kopieren', 'id="qr-toggle"', 'QR-Code'])
    assert.ok(shareSrc.includes(keep), `Einladen-Menü: ${keep} fehlt`);
  assert.ok(!appJs.includes('data-share'), 'Alte data-share-Buttons noch im Client');
  console.log('OK Client: Einladen-Menü nur Teilen/Kopieren/QR, keine Kanal-Buttons');
}
{
  // Lobby: Zurück-Button + Gastgeber-Kennzeichnung + Start-Recht beim
  // aktuellen Gastgeber (hostSeat), nicht starr bei Sitz 0.
  assert.ok(appJs.includes('id="lobby-back"'), 'Zurück-Button fehlt in der Lobby');
  // Zurück in der Lobby = nur ein Schritt in die Setup-Ansicht (Dennis),
  // KEIN Verlassen/Dialog – der Tisch bleibt bestehen (Rejoin möglich).
  assert.ok(appJs.includes("lb.onclick = () => setupMenu()"), 'Lobby-Zurück führt nicht in die Setup-Ansicht');
  assert.ok(!appJs.includes("lb.onclick = () => leaveGame()"), 'Lobby-Zurück darf nicht mehr verlassen');
  assert.ok(appJs.includes('⭐ Gastgeber'), 'Gastgeber-Kennzeichnung fehlt in der Lobby');
  assert.ok(appJs.includes('const hostSeat = state.hostSeat ?? 0') && appJs.includes('state.mySeat === hostSeat'),
    'Start-Recht hängt nicht am hostSeat');
  console.log('OK Client: Lobby-Zurück-Button, Gastgeber-Chip, Start-Recht per hostSeat');
}
{
  // Tisch-Layout + Nebel-Anzeige + Spielverlauf (Dennis): Karten auf
  // eigener Ring-Ebene statt in den Boxen, Nebel als Mini-Karte in der
  // Mitte (kein Text-Pott), Verlauf nur mit Runden-Ergebnissen.
  for (const marker of ['const RING', 'trick-layer', 'table-card', 'pot-stack', "cardImg('sonder-nebel')", 'pot-count'])
    assert.ok(appJs.includes(marker), `Tisch-/Nebel-Marker fehlt: ${marker}`);
  assert.ok(!appJs.includes('Nebel-Pott:'), 'Text-Pott noch im Client');
  assert.ok(!appJs.includes('trickHistory'), 'Client nutzt noch die Stich-Karten-Historie');
  assert.ok(css.includes('.trick-layer') && css.includes('.pot-stack img'), 'Ring-/Pott-Stile fehlen');
  console.log('OK Client: Karten-Ring getrennt von Boxen, Nebel als Mini-Karte, Verlauf ohne Kartenlisten');
}
{
  // Freischalt-Overlays (Dennis): Erfolge direkt am Spielende zeigen +
  // im Hauptmenü alles Neue gesammelt – Gesehen-Status serverseitig.
  for (const marker of ['function showUnlockOverlay', 'function checkUnlockNews', 'function markUnlocksSeen',
    '/api/profile/unlock-seen', 'unlock-overlay', 'unlockShownGameKey', 'data.newUnlocks || []'])
    assert.ok(appJs.includes(marker), `Freischalt-Overlay-Marker fehlt: ${marker}`);
  assert.ok(appJs.includes('Neuer Erfolg freigeschaltet!'), 'Spielende-Overlay-Titel fehlt');
  assert.ok(appJs.includes('🏆 Neue Erfolge freigeschaltet!'), 'Hauptmenü-Overlay nicht als Erfolgs-Meldung gerahmt');
  assert.ok(!appJs.includes('Das ist neu bei dir'), 'Alter Sammel-Titel noch im Client');
  assert.ok(appJs.includes('unlock-card') && appJs.includes('e.target === el'),
    'Overlay nicht mit einem Tipp (Knopf/Hintergrund) schließbar');
  assert.ok(css.includes('#unlock-overlay') && css.includes('.unlock-card'), 'Overlay-Stil fehlt');
  // Exakt EINMAL-Regel (Dennis): beide Wege laufen über dieselbe
  // Strecke (presentUnlockItems), die Spielende-Anzeige zeigt nur die
  // serverseitig noch ungesehenen Erfolge dieses Spiels, und der
  // Gesehen-Status wird im Anzeigemoment gespeichert (Sitzungs-Set +
  // lokale Warteschlange, falls der Server-POST fehlschlägt).
  for (const marker of ['function presentUnlockItems', 'unlockShownIds', 'wiz-unlock-seen-pending',
    '(data.newUnlocks || []).filter(a => ids.includes(a.id))'])
    assert.ok(appJs.includes(marker), `Einmal-Anzeige-Marker fehlt: ${marker}`);
  assert.ok(appJs.includes("presentUnlockItems(items, '🏆 Neue Erfolge freigeschaltet!')"), 'Hauptmenü-Weg nicht über presentUnlockItems');
  assert.ok(appJs.includes("presentUnlockItems(items, '✨ Neuer Erfolg freigeschaltet!')"), 'Spielende-Weg nicht über presentUnlockItems');
  console.log('OK Client: Freischalt-Overlays am Spielende + im Hauptmenü, Gesehen-Status serverseitig, exakt einmal');
}
{
  // Update-Infos (Dennis): Gezeigt wird nur der Eintrag der
  // NEUESTEN Version („Neues vom <Datum>“) – ältere Einträge
  // tauchen in der Anzeige nicht auf, auch keine vom selben Tag
  // (keine Tages-Zusammenführung mehr, Dennis 31.12.2026).
  // Automatisches Aufpoppen NUR bei Updates von heute
  // (Europe/Berlin) und nur einmal pro Version; ältere Neuigkeiten
  // meldet allein der rote Punkt am neuen Update-Symbol in der
  // Kopfleiste, über das die Infos jederzeit nachlesbar sind
  // (openUpdateNews). Der Gesehen-Stand (wiz-news-seen) wird erst
  // beim Wegklicken gespeichert (hideUpdateNewsOverlay ->
  // markUpdateNewsSeen), nicht beim Zeigen.
  for (const marker of ['const UPDATE_NOTES', 'function latestUpdateEntry',
    'function formatUpdateDate', 'function hasUnseenUpdateNews', 'function shouldAutoShowUpdateNews',
    'function maybeShowUpdateNews', 'function showUpdateNewsOverlay', 'function hideUpdateNewsOverlay',
    'function openUpdateNews', 'function refreshNewsDot', 'wiz-news-seen',
    'SHADOWTRICK Alpha', 'Neues vom ', 'news-overlay',
    'markUpdateNewsSeen(APP_BUILD); // Gesehen-Stand erst beim Wegklicken speichern'])
    assert.ok(appJs.includes(marker), `Update-News-Marker fehlt: ${marker}`);
  assert.ok(css.includes('#news-overlay') && css.includes('.news-card') && css.includes('.news-list')
    && css.includes('.news-date'), 'Update-News-Stil fehlt');
  // Update-Symbol in der Kopfleiste: eigenes dunkel-goldenes
  // SVG-Symbol direkt neben der Tages-Challenge, roter Punkt als
  // Kind des Buttons, Klick öffnet die Update-Infos.
  assert.ok(appJs.includes('id="menu-news"') && appJs.includes('id="news-dot"')
    && appJs.includes('${ICONS.news}<span class="news-dot hidden" id="news-dot"'),
    'Update-Symbol mit rotem Punkt fehlt in der Kopfleiste');
  assert.ok(appJs.indexOf('id="menu-news"') < appJs.indexOf('id="menu-daily"')
    && appJs.indexOf('id="menu-daily"') - appJs.indexOf('id="menu-news"') < 400,
    'Update-Symbol steht nicht direkt neben dem Tages-Challenge-Symbol');
  assert.ok(appJs.includes("news: svgIcon("), 'Update-Symbol ist keine eigene SVG-Glyphe');
  assert.ok(appJs.includes("$('#menu-news').onclick = openUpdateNews"),
    'Update-Symbol öffnet die Update-Infos nicht');
  assert.ok(css.includes('.strip-icon .news-dot') && css.includes('.news-dot.hidden'),
    'Roter Punkt am Update-Symbol nicht gestylt');
  // Schließen per Button UND per Tipp auf den Hintergrund (wie beim
  // Freischalt-Overlay).
  assert.ok(appJs.includes("el.querySelector('.news-close').onclick = hideUpdateNewsOverlay")
    && appJs.includes('if (e.target === el) hideUpdateNewsOverlay()'),
    'Update-News nicht per Knopf und Hintergrund-Tipp schließbar');
  // Nur im Hauptmenü (nie im Spiel) und nie über einem offenen
  // Freischalt-Overlay: maybeShowUpdateNews bricht außerhalb von
  // 'main' ab und wartet, solange #unlock-overlay sichtbar ist.
  const newsAt = appJs.indexOf('function maybeShowUpdateNews()');
  const newsSrc = appJs.slice(newsAt, appJs.indexOf('function showUpdateNewsOverlay', newsAt));
  assert.ok(newsSrc.includes("currentScreen !== 'main'"), 'Update-News nicht auf das Hauptmenü beschränkt');
  assert.ok(newsSrc.includes("$('#unlock-overlay')") && newsSrc.includes("classList.contains('hidden')"),
    'Update-News wartet nicht auf das Freischalt-Overlay');
  // Aufruf hängt im Hauptmenü direkt hinter dem Freischalt-Check,
  // und der rote Punkt wird beim Menü-Aufbau gesetzt.
  const menuAt = appJs.indexOf('function mainMenu()');
  const menuSrc = appJs.slice(menuAt, appJs.indexOf('function profileMenu()', menuAt));
  assert.ok(menuSrc.includes('checkUnlockNews();') && menuSrc.includes('maybeShowUpdateNews();'),
    'Update-News wird im Hauptmenü nicht geprüft');
  assert.ok(menuSrc.indexOf('checkUnlockNews();') < menuSrc.indexOf('maybeShowUpdateNews();'),
    'Update-News muss nach dem Freischalt-Check kommen');
  assert.ok(menuSrc.includes('refreshNewsDot();'), 'Roter Punkt wird im Hauptmenü nicht gesetzt');
  // Schließen räumt den Punkt weg (Gesehen-Stand + Punkt-Refresh in
  // hideUpdateNewsOverlay).
  const hideAt = appJs.indexOf('function hideUpdateNewsOverlay()');
  const hideSrc = appJs.slice(hideAt, appJs.indexOf('function refreshNewsDot', hideAt));
  assert.ok(hideSrc.includes('markUpdateNewsSeen(APP_BUILD)') && hideSrc.includes('refreshNewsDot();'),
    'Schließen speichert den Gesehen-Stand nicht / löscht den Punkt nicht');
  // Die eigene Version kommt aus der Asset-Version (app.js?v=…) –
  // keine zweite Versions-Wahrheit im Client.
  assert.ok(appJs.includes('function detectAppBuild()') && appJs.includes('const APP_BUILD = detectAppBuild();')
    && appJs.includes('[?&]v=(\\d+)'), 'Update-News-Version hängt nicht an der Asset-Version');

  // Reine Logik als VM-Test: Datentabelle + Gesehen-Stand.
  const blockAt = appJs.indexOf('const UPDATE_NOTES');
  const blockEnd = appJs.indexOf('// Ende der reinen Update-News-Logik', blockAt);
  assert.ok(blockAt > -1 && blockEnd > blockAt, 'Update-News-Logikblock nicht gefunden');
  const store = {};
  const nctx = { localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } } };
  vm.runInNewContext(appJs.slice(blockAt, blockEnd)
    + '; this.latest = latestUpdateEntry; this.fmt = formatUpdateDate;'
    + ' this.unseenFlag = hasUnseenUpdateNews; this.auto = shouldAutoShowUpdateNews;'
    + ' this.seen = updateNewsSeenVersion; this.mark = markUpdateNewsSeen;', nctx);
  // (Listen per JSON vergleichen – VM-Kontext hat eigene
  // Array-Prototypen, deepStrictEqual würde daran scheitern.)
  // Die alte Tages-Zusammenführung ist weg: Es gibt keine
  // Gruppierungs-Funktion mehr im Client.
  assert.ok(!appJs.includes('function updateDayGroups'), 'Alte Tages-Gruppierung muss entfernt sein');
  assert.ok(!appJs.includes('latestUpdateDay'), 'Alte Jüngster-Tag-Funktion muss entfernt sein');
  // Echte Daten: Gezeigt wird NUR der Eintrag der neuesten Version.
  // Auf einem v125-Client ist das der v125-Eintrag selbst – ein
  // einziger Stichpunkt; die Punkte von v121–v124 tauchen NICHT auf.
  let entry = nctx.latest(125);
  assert.strictEqual(entry.version, 125, 'Neueste Version bis 125 ist 125');
  assert.strictEqual(entry.date, '2026-12-31', 'Eintrag trägt das Datum 2026-12-31');
  assert.strictEqual(entry.items.length, 1, 'Nur die Stichpunkte der neuesten Version werden gezeigt');
  assert.ok(entry.items[0].includes('Update-Infos jetzt oben in der Leiste'), 'v125-Punkt steht da');
  assert.ok(!entry.items.some(t => t.includes('Neues Sonderkarten-Tutorial')), 'v124-Punkt darf NICHT auftauchen');
  assert.ok(!entry.items.some(t => t.includes('Tisch bei 6 Spielern')), 'v121/v123-Punkte dürfen NICHT auftauchen');
  assert.ok(!entry.items.some(t => t.includes('Keine schwarze Leerfläche')), 'v121-Punkt darf NICHT auftauchen');
  // Versionen über der eigenen zählen nicht: Auf einem v122-Client
  // ist der neueste Eintrag v122 (v123–v125 tauchen nicht auf).
  entry = nctx.latest(122);
  assert.strictEqual(entry.version, 122, 'v122-Client: neueste Version ist 122');
  assert.strictEqual(entry.items.length, 1, 'v122-Client: nur der v122-Punkt');
  assert.ok(entry.items[0].includes('Nach jedem Update zeigen wir dir'), 'v122-Punkt steht da');
  // Datumsanzeige: '2026-12-31' → '31.12.2026'.
  assert.strictEqual(nctx.fmt('2026-12-31'), '31.12.2026', 'Datumsformat falsch');
  // Synthetische Daten: Zwei Versionen am SELBEN Tag werden NICHT
  // zusammengeführt – gezeigt wird allein die neueste Version, und
  // ein Eintrag eines anderen (älteren) Tages erst recht nicht.
  const synth = {
    201: { date: '2027-01-02', items: ['a1'] },
    202: { date: '2027-01-02', items: ['b1', 'b2'] },
    203: { date: '2027-01-05', items: ['c1'] },
  };
  entry = nctx.latest(203, synth);
  assert.strictEqual(entry.version, 203, 'Synthetisch: neueste Version ist 203');
  assert.strictEqual(entry.date, '2027-01-05', 'Synthetisch: Datum des neuesten Eintrags');
  assert.strictEqual(JSON.stringify(entry.items), '["c1"]', 'Synthetisch: nur die Punkte der v203');
  entry = nctx.latest(202, synth);
  assert.strictEqual(entry.version, 202, 'Synthetisch: bis 202 ist 202 die neueste Version');
  assert.strictEqual(entry.date, '2027-01-02', 'Synthetisch: Datum 2027-01-02');
  assert.strictEqual(JSON.stringify(entry.items), '["b1","b2"]',
    'Gleicher Tag: KEINE Zusammenführung mit v201 – nur v202-Punkte');
  // Overlay-Regel: Aufpoppen NUR, wenn der neueste Eintrag von
  // heute ist und seine Version ungesehen ist.
  assert.strictEqual(nctx.auto(0, 203, '2027-01-05', synth), true, 'Updates von heute + ungesehen: aufpoppen');
  assert.strictEqual(nctx.auto(202, 203, '2027-01-05', synth), true, 'Neue Version von heute: aufpoppen');
  assert.strictEqual(nctx.auto(203, 203, '2027-01-05', synth), false, 'Schon gesehen: kein Aufpoppen');
  assert.strictEqual(nctx.auto(0, 203, '2027-01-06', synth), false, 'Neuester Eintrag nicht von heute: KEIN Aufpoppen');
  assert.strictEqual(nctx.auto(0, 203, '2027-01-04', synth), false, 'Neuester Eintrag nicht von heute: kein Aufpoppen');
  assert.strictEqual(nctx.auto(0, 125, '2026-12-31'), true, 'Echte Daten: 31.12. + ungesehen poppt auf');
  assert.strictEqual(nctx.auto(0, 125, '2027-01-01'), false, 'Echte Daten: am 1.1. poppt nichts mehr auf');
  // Roter Punkt: an bei ungelesenen Infos (egal von welchem Tag),
  // aus nach dem Öffnen/Wegklicken (Gesehen-Stand = eigene Version).
  assert.strictEqual(nctx.unseenFlag(0, 125), true, 'Frisch: Punkt an');
  assert.strictEqual(nctx.unseenFlag(124, 125), true, 'v125 ungesehen: Punkt an');
  nctx.mark(125);
  assert.strictEqual(nctx.seen(), 125, 'Gesehen-Stand wurde nicht gespeichert');
  assert.strictEqual(nctx.unseenFlag(nctx.seen(), 125), false, 'Nach dem Öffnen: Punkt aus');
  assert.strictEqual(nctx.auto(nctx.seen(), 125, '2026-12-31'), false, 'Nach dem Öffnen: kein Aufpoppen mehr');
  // v126 (Dennis): KEIN eigener UPDATE_NOTES-Eintrag – die Version
  // korrigiert nur den v124-Text (Tutorial: 3 statt 5 Runden). Die
  // Anzeige bleibt dadurch unverändert (neuester Eintrag weiter
  // v125), und v126 allein löst weder roten Punkt noch Overlay aus.
  const notesBlock = appJs.match(/const UPDATE_NOTES = \{([\s\S]*?)\n\};/);
  assert.ok(notesBlock, 'UPDATE_NOTES-Block gefunden');
  assert.ok(!/\n\s+126:\s*\{/.test(notesBlock[1]), 'UPDATE_NOTES darf KEINEN Eintrag für 126 haben');
  const v124Entry = nctx.latest(124);
  assert.strictEqual(v124Entry.version, 124, 'v124-Client: neuester Eintrag ist v124');
  const v124Item = v124Entry.items.find(t => t.includes('Neues Sonderkarten-Tutorial'));
  assert.ok(v124Item && v124Item.includes('über 3 Runden'), 'v124-Text nennt jetzt 3 Runden: ' + v124Item);
  assert.ok(!v124Entry.items.some(t => t.includes('über 5 Runden')), 'Alter 5-Runden-Text ist weg');
  entry = nctx.latest(126);
  assert.strictEqual(entry.version, 125, 'v126 ohne Eintrag: neuester Eintrag bleibt v125');
  assert.strictEqual(entry.items.length, 1, 'v126 ohne Eintrag: Anzeige unverändert (nur v125-Punkt)');
  assert.strictEqual(nctx.unseenFlag(125, 126), false, 'v126 allein: KEIN roter Punkt');
  assert.strictEqual(nctx.auto(125, 126, '2026-12-31'), false, 'v126 allein: KEIN Aufpoppen');
  // v127 (Dennis): GENAU EIN neuer Stichpunkt mit seinem Wortlaut zur
  // Bannkreis-Korrektur. Die Riss-Regeländerung derselben Version
  // wird in den Update-Infos ausdrücklich NICHT erwähnt.
  assert.ok(appJs.includes("  127: { date: '2026-12-31'"), 'UPDATE_NOTES: Eintrag 127 fehlt');
  assert.ok(!notesBlock[1].includes('Riss'), 'Update-Infos dürfen die Riss-Änderung nicht erwähnen');
  entry = nctx.latest(127);
  assert.strictEqual(entry.version, 127, 'v127-Client: neuester Eintrag ist v127 (126 weiter ohne Eintrag)');
  assert.strictEqual(entry.items.length, 1, 'v127-Eintrag hat genau einen Stichpunkt');
  assert.strictEqual(entry.items[0], 'Fehler bei Sonderkarte Bannkreis wurde behoben',
    'v127-Stichpunkt ist exakt Dennis\' Bannkreis-Satz');
  assert.ok(!entry.items.some(t => t.includes('Tisch bei 6 Spielern')), 'Ältere Punkte tauchen auch bei v127 NICHT auf');
  assert.strictEqual(nctx.unseenFlag(125, 127), true, 'v127 ungesehen: roter Punkt an');
  assert.strictEqual(nctx.auto(125, 127, '2026-12-31'), true, 'v127 von heute: Overlay poppt auf');
  // v128 (Dennis): KEIN eigener UPDATE_NOTES-Eintrag – die Version
  // entfernt nur still die Bewohnerin „Luna“ (ai-lara; echte
  // Spielerin heißt so). Wie v126 löst v128 allein weder roten
  // Punkt noch Overlay aus; die Anzeige bleibt gleich.
  assert.ok(!/\n\s+128:\s*\{/.test(notesBlock[1]), 'UPDATE_NOTES darf KEINEN Eintrag für 128 haben');
  entry = nctx.latest(128);
  assert.strictEqual(entry.version, 127, 'v128 ohne Eintrag: neuester Eintrag bleibt v127');
  assert.strictEqual(entry.items.length, 1, 'v128 ohne Eintrag: Anzeige unverändert');
  assert.strictEqual(nctx.unseenFlag(127, 128), false, 'v128 allein: KEIN roter Punkt');
  assert.strictEqual(nctx.auto(127, 128, '2026-12-31'), false, 'v128 allein: KEIN Aufpoppen');
  // v129 (Dennis): Sammelpaket mit genau den sieben freigegebenen
  // Stichpunkten. Die Riss-/Nebel-Korrektur wird auch hier NICHT
  // erwähnt, und nirgends steht „echte Spieler“ (immer nur „Spieler“).
  assert.ok(appJs.includes("  129: { date: '2026-12-31'"), 'UPDATE_NOTES: Eintrag 129 fehlt');
  assert.ok(!notesBlock[1].includes('echte Spieler'), 'Update-Infos: „echte Spieler“ ist verboten (nur „Spieler“)');
  entry = nctx.latest(129);
  assert.strictEqual(entry.version, 129, 'v129-Client: neuester Eintrag ist v129');
  assert.strictEqual(entry.date, '2026-12-31', 'v129-Eintrag trägt das Datum 2026-12-31');
  assert.strictEqual(entry.items.length, 7, 'Gezeigt werden NUR die sieben Stichpunkte der neuesten Version');
  assert.strictEqual(entry.items[0], 'Neu: „Schnelles Spiel“ im Hauptmenü – ein Tipp und die Partie startet mit zufälligen Einstellungen.', 'v129 Punkt 1 (Schnelles Spiel)');
  assert.strictEqual(entry.items[1], 'Neu: Wochen-Challenge – schaffst du alle 7 Tages-Challenges einer Woche, schaltest du einen exklusiven Kartenrücken und einen Titel frei. Was diese Woche zu holen ist, steht bei der Tages-Challenge – dazu gibt es eine Wochen-Rangliste.', 'v129 Punkt 2 (Wochen-Challenge)');
  assert.strictEqual(entry.items[2], 'Rangliste neu sortiert: alle Spieler mit Punkten und Liga-Symbol in einer Liste. Die Bot-Statistiken findest du jetzt in deinem Profil.', 'v129 Punkt 3 (Rangliste)');
  assert.strictEqual(entry.items[3], 'Neu: Bei Freunden und allen Spielern steht jetzt kurz dabei: „Spiel offen“, „Online“ oder „Im Spiel“.', 'v129 Punkt 4 (Spieler-Status)');
  assert.strictEqual(entry.items[4], 'Wer eine laufende Partie verlässt, wird durch einen Bot ersetzt – die Partie läuft für die anderen weiter.', 'v129 Punkt 5 (Bot-Ersatz, gekürzt: kein Wiedereinstieg mehr)');
  // Vermerk „Neujahrs-Update 1.1“ (Dennis): Der Eintrag 129 trägt
  // den sichtbaren Titel, die Anzeige reicht ihn durch.
  assert.ok(appJs.includes("  129: { date: '2026-12-31', title: 'Neujahrs-Update 1.1'"), 'UPDATE_NOTES: Vermerk „Neujahrs-Update 1.1“ am Eintrag 129 fehlt');
  assert.strictEqual(entry.title, 'Neujahrs-Update 1.1', 'Eintrag trägt den Vermerk „Neujahrs-Update 1.1“');
  assert.strictEqual(entry.items[5], 'Bluttrinker wirkt jetzt nur, wenn der Stich-Gewinner schon einen Stich hat.', 'v129 Punkt 6 (Bluttrinker)');
  assert.strictEqual(entry.items[6], 'Fehler behoben: Ausgelöschte Sonderkarten zeigen keine Wirkung mehr.', 'v129 Punkt 7 (Ausgelöschte Karten)');
  // KEINE Stichpunkte älterer Versionen in der Anzeige (Dennis):
  // Im gerenderten Eintrag darf z. B. „Tisch bei 6 Spielern“ nicht
  // vorkommen – Overlay und Panel rendern exakt diese items.
  for (const fremd of ['Tisch bei 6 Spielern', 'Neues Sonderkarten-Tutorial',
    'Fehler bei Sonderkarte Bannkreis wurde behoben', 'Keine schwarze Leerfläche',
    'Update-Infos jetzt oben in der Leiste', 'Nach jedem Update zeigen wir dir'])
    assert.ok(!entry.items.some(t => t.includes(fremd)), `Älterer Stichpunkt darf NICHT auftauchen: ${fremd}`);
  assert.strictEqual(nctx.unseenFlag(128, 129), true, 'v129 ungesehen: roter Punkt an');
  assert.strictEqual(nctx.auto(128, 129, '2026-12-31'), true, 'v129 von heute: Overlay poppt auf');
  console.log('OK Client: Update-Infos – nur der Eintrag der neuesten Version, Overlay nur bei Updates von heute, roter Punkt bis zum Öffnen, Gesehen erst beim Wegklicken');
}
{
  // v130 (Dennis, 01.01.2027, 20-Uhr-Paket direkt auf die Hauptapp):
  // Update-Eintrag mit GENAU den zwei erlaubten sichtbaren Punkten
  // (Turnierserie entfernt, Spielernamen-Zeile in den Optionen
  // entfernt) – keine internen Punkte (Profil-Löschung, Bewohner-
  // Titel, Riss/Bluttrinker/Bannkreis, fx-cine, Label-Positionen,
  // Freundes-Status) und nirgends „echte Spieler“.
  const blockAt = appJs.indexOf('const UPDATE_NOTES');
  const blockEnd = appJs.indexOf('// Ende der reinen Update-News-Logik', blockAt);
  const store = {};
  const nctx = { localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } } };
  vm.runInNewContext(appJs.slice(blockAt, blockEnd)
    + '; this.latest = latestUpdateEntry; this.unseenFlag = hasUnseenUpdateNews; this.auto = shouldAutoShowUpdateNews;', nctx);
  assert.ok(appJs.includes("  130: { date: '2027-01-01'"), 'UPDATE_NOTES: Eintrag 130 fehlt');
  const entry = nctx.latest(130);
  assert.strictEqual(entry.version, 130, 'v130-Client: neuester Eintrag ist v130');
  assert.strictEqual(entry.date, '2027-01-01', 'v130-Eintrag trägt das Datum 2027-01-01');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(entry.items)), [
    'Die Turnierserie ist raus – jedes Spiel zählt jetzt für sich als Einzelspiel.',
    'Optionen aufgeräumt: Die eigene Spielernamen-Zeile ist dort entfernt.',
  ], 'v130: genau die zwei erlaubten Stichpunkte');
  assert.ok(!entry.items.join(' ').includes('echte Spieler'), 'v130: „echte Spieler“ ist verboten (nur „Spieler“)');
  assert.strictEqual(nctx.unseenFlag(129, 130), true, 'v130 ungesehen: roter Punkt an');
  assert.strictEqual(nctx.auto(129, 130, '2027-01-01'), true, 'v130 von heute: Overlay poppt auf');
  // fx-cine-Verankerung (v130): Die Kino-Abdunklung des Welten-
  // fresser-Effekts hängt an 0,0 (CSS inset: 0 = ganzer Bildschirm),
  // NICHT mehr an der Bildmitte (schwarzer Kasten unten rechts).
  assert.ok(appJs.includes("fxEl('fx-cine', 0, 0)"), 'fx-cine muss an 0,0 verankert sein');
  assert.ok(!appJs.includes("fxEl('fx-cine', innerWidth / 2, innerHeight / 2)"),
    'fx-cine darf nicht mehr in der Bildmitte verankert sein');
  // Spieler-Status auch in der Anfragen-Box der Freundeslisten
  // (v130-Verifikation: alle anderen Freundes-Ansichten hatten ihn
  // schon – Freunde-Bildschirm, Sozialmenü, Lobby-Einladung,
  // Freunde-online; nur die Anfragen-Box zeigte ihn noch nicht).
  assert.ok(appJs.includes('${playerStatusText(p)} · möchte dein Freund sein'),
    'Anfragen-Box muss den Spieler-Status zeigen');
  assert.ok((appJs.match(/playerStatusText\(p\)/g) || []).length >= 6,
    'playerStatusText muss in allen Spieler-/Freundes-Listen genutzt werden');
  console.log('OK Client: v130 – Update-Eintrag (2 Punkte), fx-cine an 0,0, Status in der Anfragen-Box');
}
{
  // v131 (Dennis, 01.01.2027, News-Lauf): Die Update-News zeigen das
  // komplette Neujahrs-Update als EINEN Eintrag vom 01.01.2027 –
  // alle sieben Punkte des v129-Eintrags („Neujahrs-Update 1.1“)
  // wörtlich, danach die zwei Punkte des v130-Eintrags wörtlich
  // angehängt. Keine weiteren Punkte, nirgends „echte Spieler“.
  // Die alten Einträge 129/130 bleiben in der Tabelle stehen.
  const blockAt = appJs.indexOf('const UPDATE_NOTES');
  const blockEnd = appJs.indexOf('// Ende der reinen Update-News-Logik', blockAt);
  const store = {};
  const nctx = { localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } } };
  vm.runInNewContext(appJs.slice(blockAt, blockEnd)
    + '; this.latest = latestUpdateEntry; this.unseenFlag = hasUnseenUpdateNews; this.auto = shouldAutoShowUpdateNews;', nctx);
  assert.ok(appJs.includes("  131: { date: '2027-01-01', title: 'Neujahrs-Update 1.1'"), 'UPDATE_NOTES: Eintrag 131 fehlt');
  const entry = nctx.latest(131);
  assert.strictEqual(entry.version, 131, 'v131-Client: neuester Eintrag ist v131');
  assert.strictEqual(entry.date, '2027-01-01', 'v131-Eintrag trägt das Datum 2027-01-01');
  assert.strictEqual(entry.title, 'Neujahrs-Update 1.1', 'v131-Eintrag trägt den Titel „Neujahrs-Update 1.1“');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(entry.items)), [
    'Neu: „Schnelles Spiel“ im Hauptmenü – ein Tipp und die Partie startet mit zufälligen Einstellungen.',
    'Neu: Wochen-Challenge – schaffst du alle 7 Tages-Challenges einer Woche, schaltest du einen exklusiven Kartenrücken und einen Titel frei. Was diese Woche zu holen ist, steht bei der Tages-Challenge – dazu gibt es eine Wochen-Rangliste.',
    'Rangliste neu sortiert: alle Spieler mit Punkten und Liga-Symbol in einer Liste. Die Bot-Statistiken findest du jetzt in deinem Profil.',
    'Neu: Bei Freunden und allen Spielern steht jetzt kurz dabei: „Spiel offen“, „Online“ oder „Im Spiel“.',
    'Wer eine laufende Partie verlässt, wird durch einen Bot ersetzt – die Partie läuft für die anderen weiter.',
    'Bluttrinker wirkt jetzt nur, wenn der Stich-Gewinner schon einen Stich hat.',
    'Fehler behoben: Ausgelöschte Sonderkarten zeigen keine Wirkung mehr.',
    'Die Turnierserie ist raus – jedes Spiel zählt jetzt für sich als Einzelspiel.',
    'Optionen aufgeräumt: Die eigene Spielernamen-Zeile ist dort entfernt.',
  ], 'v131: genau die 7 Punkte aus v129 + die 2 Punkte aus v130, wörtlich');
  assert.ok(!entry.items.join(' ').includes('echte Spieler'), 'v131: „echte Spieler“ ist verboten (nur „Spieler“)');
  assert.strictEqual(nctx.latest(130).items.length, 2, 'v130-Eintrag bleibt unverändert in der Tabelle');
  assert.strictEqual(nctx.latest(129).items.length, 7, 'v129-Eintrag bleibt unverändert in der Tabelle');
  assert.strictEqual(nctx.unseenFlag(130, 131), true, 'v131 ungesehen: roter Punkt an');
  assert.strictEqual(nctx.auto(130, 131, '2027-01-01'), true, 'v131 von heute: Overlay poppt auf');
  console.log('OK Client: v131 – Neujahrs-Update 1.1 als ein Eintrag vom 01.01.2027 (9 Punkte: 7 aus v129 + 2 aus v130)');
}
{
  // --- Fix-Paket zur v129 (Dennis-Befunde aus der Test-App):
  // (1) „Schnelles Spiel“ startete keine Partie: quickPlay nutzte
  //     den rohen api()-Weg, übernahm tableId/token NIE in die
  //     globalen Variablen und sein Fehlerzweig rief die nicht
  //     existierende Funktion flashButtonError auf – das Polling
  //     lief gegen /api/tables/null (404), die serverseitig längst
  //     gestartete Partie erschien nie. Jetzt läuft quickPlay über
  //     denselben post()-Pfad wie Tutorial/Tages-Challenge.
  const qpStart = appJs.indexOf('async function quickPlay()');
  assert.ok(qpStart >= 0, 'quickPlay fehlt');
  const qpBody = appJs.slice(qpStart, appJs.indexOf('\n}', qpStart));
  assert.ok(qpBody.includes("post('/api/tables'"), 'quickPlay muss über post() erstellen');
  assert.ok(qpBody.includes('tableId = d.tableId') && qpBody.includes('token = d.token'),
    'quickPlay muss tableId/token aus der Antwort übernehmen (Bug: Polling gegen null)');
  assert.ok(qpBody.includes('pushBackGuard'), 'quickPlay muss den Zurück-Schutz setzen');
  assert.ok(qpBody.includes("type: 'start'"), 'quickPlay muss die Partie starten');
  assert.ok(qpBody.includes('startPolling()'), 'quickPlay muss das Polling starten');
  assert.ok(qpBody.includes('showErr(e)'), 'quickPlay-Fehler müssen sichtbar gemeldet werden');
  assert.ok(!appJs.includes('flashButtonError'), 'flashButtonError existiert nicht und darf nirgends aufgerufen werden');
  // Zufallsregeln (v129) unverändert in quickPlay (interne Schlüssel:
  // basis/jubilaeum/dennis = die drei Pakete, Runden 5/8/0=Standard,
  // vier Schwierigkeits-Schlüssel, bidMode 'offen' = Standard-Ansage):
  for (const frag of ["['basis', 'jubilaeum', 'dennis']", '3 + Math.floor(Math.random() * 4)',
    'pick([5, 8, 0])', "['lehrling', 'schatten', 'bannkreis', 'erzmagier']", "bidMode: 'offen'"])
    assert.ok(qpBody.includes(frag), `quickPlay-Zufallsregel fehlt: ${frag}`);
  // Gleiche Animation wie „Spiel erstellen“/„Spiel beitreten“:
  assert.ok(appJs.includes("portalBurn(e.currentTarget, () => quickPlay())"),
    'Schnelles Spiel muss über portalBurn laufen (gleiche Animation wie die anderen Menü-Knöpfe)');
  console.log('OK Client: Schnelles Spiel – post()-Pfad mit Sitz-Übernahme, Polling, portalBurn-Animation, Zufallsregeln');
}
{
  // (2) „Alle Profile“ hing ewig auf „Lade Spieler …“: Die in v129
  //     neue Spieler-Status-Hilfsfunktion hieß statusText – genau
  //     wie der Spiel-Kommentator weiter unten in app.js. Die
  //     spätere Definition gewann, jede Profilzeile warf mit
  //     state === null (Hauptmenü) eine TypeError, das Rendern
  //     starb mitten in der Liste und der Platzhalter blieb stehen.
  //     Schutz 1: Jede der beiden Funktionen existiert genau EINMAL
  //     und unter eigenem Namen.
  const count = (hay, needle) => hay.split(needle).length - 1;
  assert.strictEqual(count(appJs, 'function statusText('), 1, 'Genau EIN Spiel-Kommentator statusText() erlaubt');
  assert.strictEqual(count(appJs, 'function playerStatusText('), 1, 'Genau EIN Spieler-Status playerStatusText() erlaubt');
  assert.ok(count(appJs, 'playerStatusText(p)') >= 5, 'Profil-/Freundes-Listen müssen playerStatusText(p) nutzen');
  // Schutz 2: Die „Alle Profile“-Liste rendert funktional (vm) mit
  // dem echten Lobby-Abschnitt aus app.js – inkl. Status-Spalte und
  // Profilen mit/ohne activity-Feld, bei state === null wie im
  // Hauptmenü (genau dort warf die Kollision).
  const lobbyStart = appJs.indexOf('// ---------- Hauptmenü-Lobby: Online-Zähler, Chat, alle Profile ----------');
  const lobbyEnd = appJs.indexOf('\nfunction openDm(');
  assert.ok(lobbyStart >= 0 && lobbyEnd > lobbyStart, 'Lobby-Abschnitt in app.js gefunden');
  const chunk = appJs.slice(lobbyStart, lobbyEnd);
  const mkEl = () => ({ innerHTML: '', textContent: '', value: '', dataset: {},
    scrollHeight: 0, scrollTop: 0, clientHeight: 0,
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {}, querySelector: () => null, querySelectorAll: () => [] });
  const els = {};
  const c = { console, setTimeout, clearTimeout, setInterval, clearInterval,
    document: { querySelector: s => (els[s] ||= mkEl()), querySelectorAll: () => [],
      getElementById: () => mkEl(), createElement: () => mkEl(), body: mkEl(), addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { origin: 'http://test', href: '' }, navigator: {}, URLSearchParams,
    fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }),
    state: null, currentScreen: 'main',
    $: s => (els[s] ||= mkEl()), $$: () => [],
    hasProfile: () => true, getProfile: () => ({ id: 'p-dennis' }),
    knownOpenGames: [], esc: s => String(s ?? ''),
    avatarHtml: () => '<span>A</span>', displayName: p => p.name,
    nameSpanHtml: s => String(s ?? ''), leagueBadge: () => '',
    refreshDailyBadge() {}, api: async () => ({}), showErr() {}, toast() {} };
  c.window = c; c.globalThis = c;
  vm.createContext(c);
  vm.runInContext(chunk + '\nthis.__r = renderLobbyModal; this.__setTab = v => { lobbyTab = v; };', c);
  c.__setTab('all');
  const data = { profiles: [
      { id: 'p-dennis', name: 'Dennis', level: 2, online: true, own: true, activity: 'playing', ladderPoints: 20 },
      { id: 'p-luna', name: 'Luna', level: 5, online: true, activity: 'lobby', ladderPoints: 34 },
      { id: 'p-ka05', name: 'Ka05', level: 4, online: true, ladderPoints: 20 },
      { id: 'p-off', name: 'Weg', level: 1, online: false, ladderPoints: 20 },
    ], chat: [], openGames: [], onlinePlayers: 3, onlineGames: 0,
    runningGames: 0, waitingGames: 0, profileCount: 4, friendsOnline: 0 };
  c.__r(data); // darf NICHT werfen (genau das war der Bug)
  const html = els['#lobby-profile-list'].innerHTML;
  assert.ok(html.includes('Alle Profile'), 'Alle-Profile-Überschrift fehlt');
  for (const frag of ['Dennis', 'Luna', 'Ka05', 'Im Spiel', 'Spiel offen'])
    assert.ok(html.includes(frag), `Alle-Profile-Liste: Inhalt fehlt: ${frag}`);
  assert.ok(!html.includes('Lade Spieler'), 'Platzhalter „Lade Spieler …“ darf nach dem Rendern nicht stehen bleiben');
  console.log('OK Client: „Alle Profile“ rendert (Status-Kollision statusText/playerStatusText abgesichert)');
}
{
  // (3) Wochen-Challenge: kleine Kartenrücken-Vorschau bei der
  //     „Diese Woche zu holen“-Zeile (Dennis-Wunsch, ohne
  //     Update-Infos-Eintrag).
  assert.ok(appJs.includes('weekly-back-preview'), 'Wochen-Vorschau-Klasse fehlt im Tages-Menü');
  assert.ok(appJs.includes('cardBackImg(w.reward.back)'), 'Wochen-Vorschau muss den aktiven Wochen-Rücken zeigen');
  assert.ok(css.includes('.weekly-back-preview'), 'Wochen-Vorschau-Stil fehlt in style.css');
  // (4) Update-Infos-Overlay scrollbar (Dennis): Karte mit
  //     Maximalhöhe + eigenem Scrollen inkl. Touch.
  assert.ok(css.includes('max-height:calc(100dvh - 96px);overflow-y:auto;-webkit-overflow-scrolling:touch'),
    'Update-Infos-Karte muss scrollbar sein (max-height + overflow-y:auto + Touch)');
  // (5) Dieser Block prüfte in v130 „Version bleibt 130“ – mit dem
  //     v131-News-Lauf (Dennis, 01.01.2027) ist die Version regulär 131.
  assert.ok(swJs.includes("shadowtrick-v131"), 'SW-Cache muss shadowtrick-v131 sein');
  console.log('OK Client: Wochen-Vorschau, scrollbares Update-Overlay, Version 131');
}
{
  // Anleitung komplett neu verfasst (Dennis): eigene Formulierungen,
  // eigene Gliederung – keine Spielzeit-Angabe, kein Einsteiger-Satz,
  // keine Altersangabe, keine fremden Beispiel-Namen, korrekte
  // Letzte-Runde-Passage, aktuelle Regeln (Schweigegelübde-Geheimhaltung,
  // Spielverlauf ohne Kartenlisten, Umkehr-Ausnahme beim Gaukler).
  for (const gone of ['10 Jahren', 'ab ca. 10', 'Anna', 'Clara', '30–60', 'Minuten',
    'Die komplette Anleitung', 'Stich liegt – kurz gucken'])
    assert.ok(!anleitungHtml.includes(gone), `Anleitung enthält noch: ${gone}`);
  assert.ok(!/\bBen\b/.test(anleitungHtml), 'Anleitung enthält noch Beispiel-Name Ben');
  assert.ok(!anleitungHtml.includes('es bleibt kein Stapel übrig – also auch kein Trumpf'),
    'Alte pauschale Letzte-Runde-Passage noch in der Anleitung');
  for (const keep of ['Morrigan', 'Vargrim', 'Thessa', 'Geht das Deck exakt auf',
    '4 Spieler × 15 Runden', 'Auch in der letzten Runde wird eine Karte aufgedeckt',
    'Ablauf &amp; Punkte', 'Einstellungen &amp; Modi', 'Erst die Punkte, dann der Rest',
    'Ausnahme Umkehr', 'passt seine Ansage an', 'nachschlagen geht nicht',
    'Online gegen Spieler', 'zweite Tipp auf dieselbe Karte'])
    assert.ok(anleitungHtml.includes(keep), `Anleitung: neuer Inhalt fehlt: ${keep}`);
  console.log('OK Client: Anleitung neu verfasst (keine Spielzeit/Einsteiger/Altersangabe, aktuelle Regeln)');
}

// Verbindung / Wiedereinstieg (Dennis): Spieler flogen raus oder das
// Spiel hing („Verbindung zum Spiel weg“). Ursachen im Client: (1)
// fetch ganz ohne Zeitlimit – ein hängender Abruf blockierte das
// Polling lautlos für Minuten; (2) Versions-Rücksprung nach Server-
// Wiederherstellung wurde für immer verworfen – Spiel fror trotz
// Verbindung ein; (3) Kaltstart-Prüfung löschte den gespeicherten
// Platz beim ersten 404 sofort. Jetzt: Timeout per AbortController,
// kein überlappendes Polling, Versions-Resync, 404-Gnadenfrist auch
// im Hauptmenü – und eine sichtbare Verbindungs-Leiste mit aktivem
// „Wiederverbinden“-Knopf (Abruf abbrechen, Sitz neu binden, frisch
// pollen) statt nur passiv zu warten.
{
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  for (const marker of ['function api(path, opts = {})', 'AbortController', 'timeoutMs',
    'te.timeout = true', 'let pollInFlight = false', 'let pollOwner = 0',
    'if (pollInFlight) return;', 'function pollVersionAction(',
    'function setConnLost(', 'function reconnectNow()', 'pollCtrl.abort()',
    'function seatGoneMark(', 'function seatGoneClear(', 'wiz-seat-404-',
    'function startRejoinSearch(', 'function rejoinAttempt(',
    "pollGoneDecision(search.startedAt, Date.now()) === 'gone'"])
    assert.ok(appJs.includes(marker), `Verbindung: Marker fehlt: ${marker}`);
  for (const marker of ['id="connbar"', 'id="connbar-text"', 'id="reconnect-btn"', 'Wiederverbinden'])
    assert.ok(indexHtml.includes(marker), `Verbindung: Leiste fehlt in index.html: ${marker}`);
  for (const marker of ['#connbar{', '#reconnect-btn{', '#connbar.hidden{display:none}'])
    assert.ok(css.includes(marker), `Verbindung: CSS fehlt: ${marker}`);
  assert.ok(appJs.includes("rb.onclick = () => reconnectNow()"), 'Wiederverbinden-Knopf nicht verdrahtet');
  // Versions-Entscheidung als echte Logik: frischer/gleicher Stand gilt,
  // Rücksprung (Server-Wiederherstellung) löst EINEN Resync aus.
  const vm2 = appJs.match(/function pollVersionAction\([\s\S]*?\n\}/);
  assert.ok(vm2, 'pollVersionAction in app.js gefunden');
  const vctx = {};
  vm.runInNewContext(vm2[0] + '; this.act = pollVersionAction;', vctx);
  assert.strictEqual(vctx.act(12, 10), 'apply', 'neuere Version muss gelten');
  assert.strictEqual(vctx.act(10, 10), 'apply', 'gleiche Version muss gelten');
  assert.strictEqual(vctx.act(7, 10), 'resync', 'zurückgesprungene Version muss Resync auslösen');
  console.log('OK Client: Verbindung mit Timeout, Resync, Gnadenfrist und Wiederverbinden-Knopf');
}

// Verbindungs-Rettung nach Hintergrund-Rückkehr (Dennis, 30.12. abends):
// App kurz in den Hintergrund (WhatsApp) und zurück → rote Leiste
// „Server antwortet nicht“, Wiederverbinden wirkungslos. Ursache: Die
// Android-WebView friert im Hintergrund ein – die laufende Poll-
// Anfrage samt Abbruch-Timer hängt, die Poll-Sperre löst sich nie, und
// das alte Boot-resync startete nur das Intervall neu, das an der
// Sperre abprallte. Jetzt: Rückkehr (sichtbar/Fokus) = Hart-Reset
// (Anfrage abbrechen, Sperre lösen, Sitz neu binden, sofort frisch
// pollen), Wachhund-Selbstheilung ab 6 s ohne erfolgreichen Poll,
// Hintergrund-Fehlschläge zählen nicht als Fehler (Leiste erst nach
// gescheiterter Gnaden-Anfrage), und nach 3 Fehl-Resets bietet die
// Leiste „Seite neu laden“ als letzten Ausweg an.
{
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  for (const marker of ['function hardResetConnection(', 'function resumeConnection(',
    'function watchConnection(', 'function connRecoveryDecision(', 'let lastPollOkAt = 0',
    'let hardResetFails = 0', 'setReconnectBusy(true)', "'Verbinde …'",
    'if (resetPending) { resetPending = false; hardResetFails++; updateReloadBtn(); }',
    'hardResetFails = 0; resetPending = false;',
    "if (document.visibilityState !== 'visible') return;",
    "window.addEventListener('focus', resync)", 'lb.onclick = () => location.reload()'])
    assert.ok(appJs.includes(marker), `Rettung: Marker fehlt: ${marker}`);
  for (const marker of ['id="reload-btn"', 'Seite neu laden'])
    assert.ok(indexHtml.includes(marker), `Rettung: Reload-Knopf fehlt in index.html: ${marker}`);
  for (const marker of ['#reload-btn{', '#reload-btn.hidden{display:none}', '#reconnect-btn[disabled]'])
    assert.ok(css.includes(marker), `Rettung: CSS fehlt: ${marker}`);

  // Wachhund-Entscheidung als echte Logik (VM): nur sichtbar + Tisch +
  // letzter Erfolg > 6 s her + Reset-Abstand (wächst mit Fehlschlägen).
  const dm = appJs.match(/function connRecoveryDecision\([\s\S]*?\n\}/);
  assert.ok(dm, 'connRecoveryDecision in app.js gefunden');
  const dctx = {};
  vm.runInNewContext(dm[0] + '; this.decide = connRecoveryDecision;', dctx);
  const D = dctx.decide;
  assert.strictEqual(D(100000, 99000, 0, 0, true, true), 'none', 'frischer Poll: kein Reset');
  assert.strictEqual(D(100000, 90000, 0, 0, false, true), 'none', 'unsichtbar: kein Reset');
  assert.strictEqual(D(100000, 90000, 0, 0, true, false), 'none', 'ohne Tisch: kein Reset');
  assert.strictEqual(D(100000, 0, 0, 0, true, true), 'none', 'noch kein Erfolg: kein Reset');
  assert.strictEqual(D(100000, 90000, 0, 0, true, true), 'reset', 'über 6 s ohne Poll + kein Reset bisher: Reset');
  assert.strictEqual(D(100000, 90000, 99000, 0, true, true), 'wait', 'Reset erst 1 s her (Abstand 8 s): warten');
  assert.strictEqual(D(100000, 90000, 90000, 1, true, true), 'wait', '1 Fehlschlag: Abstand 16 s noch nicht um');
  assert.strictEqual(D(100000, 90000, 80000, 0, true, true), 'reset', 'ohne Fehlschlag: Abstand 8 s um → Reset');
  assert.strictEqual(D(100000, 90000, 30000, 5, true, true), 'reset', 'Abstand bei vielen Fehlschlägen auf 60 s gedeckelt');

  // Eingefrorene Anfrage + Sichtbar-Werden: Der Rettungs-Block läuft
  // mit Stubs in der VM – die eingefrorene Anfrage wird abgebrochen,
  // die Sperre gelöst, der Sitz neu gebunden und sofort frisch
  // gepollt, ganz ohne Klick auf den Knopf.
  const block = appJs.match(/let lastPollOkAt = 0;[\s\S]*?function watchConnection\(\) \{[\s\S]*?\n\}/);
  assert.ok(block, 'Rettungs-Block in app.js gefunden');
  const calls = { polls: 0, seats: [], connEvents: [] };
  const fakeCtrl = { aborted: false, abort() { this.aborted = true; } };
  const rctx = {
    document: { visibilityState: 'visible' },
    $: () => null,
    pollCtrl: fakeCtrl, pollOwner: 0, pollInFlight: true, pollGoneSince: 4242,
    tableId: 't-frost', token: 'tok-frost',
    saveSeat: (id, tok) => calls.seats.push([id, tok]),
    startPolling: () => { calls.polls++; },
    setConnLost: () => {},
    reportConnEvent: kind => calls.connEvents.push(kind),
  };
  vm.runInNewContext(block[0] +
    '; this.resume = resumeConnection; this.reconnect = reconnectNow;' +
    ' this.state = () => ({ pollInFlight, pollOwner, resetPending, pollGoneSince });' +
    ' this.resetResume = () => { lastResumeAt = 0; };', rctx);
  rctx.resume(); // Sichtbar-Werden mit eingefrorener Anfrage
  assert.strictEqual(fakeCtrl.aborted, true, 'eingefrorene Anfrage muss abgebrochen werden');
  assert.strictEqual(rctx.state().pollInFlight, false, 'Poll-Sperre muss gelöst sein');
  assert.strictEqual(rctx.state().pollOwner, 1, 'Sperr-Besitzer muss wechseln (Zombie-Abruf entmachtet)');
  assert.strictEqual(rctx.state().resetPending, true, 'Reset-Ergebnis muss ausstehen');
  assert.strictEqual(rctx.state().pollGoneSince, 4242,
    'Gnadenfrist bleibt beim Hart-Reset stehen (absolut ab erstem 404 – Resets verlängern sie nicht)');
  assert.strictEqual(calls.polls, 1, 'sofort ein frischer Poll');
  assert.deepStrictEqual(calls.seats, [['t-frost', 'tok-frost']], 'Sitz muss neu gebunden werden');
  assert.deepStrictEqual(calls.connEvents, [], 'automatische Rettung zählt nicht als Hand-Klick');
  rctx.resume(); // Fokus direkt hinterher: entprellt, kein Doppel-Reset
  assert.strictEqual(calls.polls, 1, 'Sichtbar + Fokus zusammen nur ein Reset');
  rctx.document.visibilityState = 'hidden'; rctx.resetResume();
  rctx.resume(); // im Hintergrund passiert nichts
  assert.strictEqual(calls.polls, 1, 'unsichtbar: kein Reset');
  rctx.document.visibilityState = 'visible'; rctx.resetResume();
  rctx.reconnect(); // Knopf bei hängender Anfrage: gleicher Hart-Reset
  assert.strictEqual(calls.polls, 2, 'Wiederverbinden-Knopf muss frisch pollen');
  assert.deepStrictEqual(calls.connEvents, ['reconnect'], 'Hand-Klick wird als Reconnect gezählt');
  console.log('OK Client: Verbindungs-Rettung (Rückkehr-Reset, Wachhund, Reload-Ausweg nach Fehl-Resets)');
}

// Leave-Audit (Dennis): Verlassen darf NUR über die ausdrücklichen
// Knöpfe passieren – kein Unload-/Pagehide-/Sichtbarkeits-Pfad darf
// ein Spiel-Leave an den Server schicken, nur weil die App in den
// Hintergrund geht oder die WebView neu lädt. Befund: So ein Pfad
// existiert NICHT – die Präsenz-Abmeldung (leavePresence) geht nur an
// /api/presence und meldet den Online-Status ab (serverseitig wird
// kein Tisch-Platz angefasst); die beiden Spiel-Leave-Sendestellen
// sitzen in leaveGame (Beenden-Dialog/Knöpfe) und
// confirmLeaveSavedGame (Hauptmenü-✕ mit Rückfrage). Dieser Test
// sichert den Befund gegen Wiedereinführung ab.
{
  assert.ok(!appJs.includes('beforeunload'), 'kein beforeunload-Handler erlaubt');
  const lp = appJs.match(/function leavePresence\(\) \{[\s\S]*?\n\}/);
  assert.ok(lp, 'leavePresence in app.js gefunden');
  assert.ok(lp[0].includes("'/api/presence'"), 'leavePresence muss an /api/presence gehen');
  assert.ok(!lp[0].includes('/api/tables') && !lp[0].includes("'leave'"),
    'leavePresence darf kein Spiel-Leave senden');
  assert.ok(appJs.includes("window.addEventListener('pagehide', leavePresence)"),
    'pagehide darf nur die Präsenz-Abmeldung auslösen');
  const leaveSends = appJs.match(/type: 'leave'/g) || [];
  assert.strictEqual(leaveSends.length, 2, 'Spiel-Leave nur an genau zwei bewussten Sendestellen');
  const lg = appJs.match(/function leaveGame\(ask = true\) \{[\s\S]*?\n\}/);
  assert.ok(lg && lg[0].includes("type: 'leave'"), 'Sendestelle 1 muss in leaveGame sitzen');
  const cl = appJs.match(/function confirmLeaveSavedGame\(cand\) \{[\s\S]*?\n\}/);
  assert.ok(cl && cl[0].includes("type: 'leave'"), 'Sendestelle 2 muss in confirmLeaveSavedGame sitzen');
  console.log('OK Client: Leave-Audit – kein automatisches Verlassen bei Hintergrund/Pagehide');
}

// Wiedereinstiegs-Zustandsmaschine (Dennis): „Zurück ins Spiel“ hing
// endlos auf „wird noch gesucht“, dazu zwei überlagerte Verbindungs-
// Banner im Menü. Jetzt: Suche mit EINEM absoluten Startzeitpunkt
// (90 s inkl. Server-Aufwachzeit, Wiederholungen/Rendern setzen ihn
// nicht zurück), eindeutige Ergebnisse (gefunden / weg / Server
// unerreichbar) und genau EIN Verbindungs-Banner (nur die Leiste,
// nur während des Spiel-Pollings – nie im Menü, nie zusätzlich #err).
(async () => {
  const graceSrc = appJs.match(/const GONE_GRACE_MS[\s\S]*?function pollGoneDecision[\s\S]*?\n\}/)[0];
  const mkEl = () => ({ textContent: '', onclick: null,
    classList: { _s: new Set(['hidden']),
      add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      toggle(c, f) { if (f) this._s.add(c); else this._s.delete(c); },
      contains(c) { return this._s.has(c); } } });
  const flush = () => new Promise(r => setImmediate(r));

  // Banner doppelt anzeigen → nur ein Element im DOM; im Menü
  // (Polling gestoppt) erscheint die Leiste nie.
  const connSrc = appJs.match(/function setConnLost\(lost, msg\) \{[\s\S]*?\n\}/);
  assert.ok(connSrc, 'setConnLost in app.js gefunden');
  const made = {};
  const mkMade = id => (made[id] = made[id] || mkEl());
  const bctx = { $: sel => mkMade(sel.slice(1)), tableId: 't-1', pollTimer: 7,
    connLost: false, hardResetFails: 0, reportConnEvent: () => {}, updateReloadBtn: () => {} };
  vm.runInNewContext(connSrc[0] + '; this.set = setConnLost;', bctx);
  bctx.set(true, 'Verbindung zum Spiel weg – Server startet evtl. neu.');
  bctx.set(true, 'Verbindung zum Spiel weg – Server startet evtl. neu.');
  assert.strictEqual(Object.keys(made).filter(k => k === 'connbar').length, 1,
    'zweimal Anzeigen erzeugt genau EIN Banner-Element');
  assert.strictEqual(made.connbar.classList.contains('hidden'), false, 'Leiste im Spiel sichtbar');
  assert.strictEqual(made['connbar-text'].textContent,
    'Verbindung zum Spiel weg – Server startet evtl. neu.', 'Text wird aktualisiert statt dupliziert');
  bctx.pollTimer = null; // Menü-Zustand: Spiel-Polling gestoppt
  bctx.set(true, 'Verbindung zum Spiel weg – Server startet evtl. neu.');
  assert.strictEqual(made.connbar.classList.contains('hidden'), true,
    'im Menü erscheint keine Verbindungs-Leiste');
  console.log('OK Client: genau ein Verbindungs-Banner (idempotent), im Menü nie sichtbar');
  // Verbindungsfehler schreiben nicht mehr zusätzlich in #err
  // (das war das zweite, überlagerte Banner).
  const pollSrc = appJs.slice(appJs.indexOf('function startPolling()'));
  assert.ok(!pollSrc.slice(0, pollSrc.indexOf('function pumpToast')).includes("$('#err')"),
    'Polling schreibt Verbindungsfehler nicht mehr in #err');

  // Such-Szenarien in der VM (Fake-Uhr, programmierbares api).
  const rejoinSrc = appJs.match(/let rejoinCand = null;[\s\S]*?function wireRejoinButton\(cand, s\) \{[\s\S]*?\n\}/);
  assert.ok(rejoinSrc, 'Rejoin-Block in app.js gefunden');
  const buildRejoinCtx = (seats, apiImpl, clock) => {
    const els = { '#rejoin': mkEl(), '#rejoin-row': mkEl(), '#rejoin-hint': mkEl(), '#rejoin-leave': mkEl() };
    const calls = { cleared: [], saved: [], conn: [], polls: 0, hooks: [] };
    const timers = {};
    const ctx = {
      $: sel => els[sel] || null,
      Date: { now: () => clock.now },
      setInterval: (fn) => { const id = Object.keys(timers).length + 1; timers[id] = fn; return id; },
      clearInterval: (id) => { timers[id] = null; },
      api: (path) => apiImpl(path),
      savedSeats: () => seats.slice(),
      clearSeat: (id) => { calls.cleared.push(id); const i = seats.findIndex(c => c.tableId === id); if (i >= 0) seats.splice(i, 1); },
      saveSeat: (id, tok) => calls.saved.push([id, tok]),
      setConnLost: (lost) => calls.conn.push(lost),
      displayName: (p) => p.name,
      pushBackGuard: () => {}, startPolling: () => { calls.polls++; },
      confirmLeaveSavedGame: () => {},
      tableGoneHint: false, lastServerOkAt: 0,
      tableId: null, token: null, state: null, lastVersion: -1,
      eventsReady: false, shownEvents: new Set(),
    };
    vm.runInNewContext(graceSrc + '\n' + rejoinSrc[0] +
      '; this.check = checkSavedTable; this.attempt = rejoinAttempt;' +
      ' this.rejoinState = () => ({ search: rejoinSearch, notice: rejoinNotice, cand: rejoinCand });' +
      ' this.noteTable = noteSessionTable;' +
      ' this.setHook = (fn) => { savedTableHook = fn; };' +
      ' this.hookCalls = () => hookCalls;', Object.assign(ctx, { hookCalls: calls.hooks }));
    return { ctx, els, calls, timers };
  };

  // Szenario 1: Server wacht spät auf und antwortet dann 404 →
  // nach der absoluten Frist Ergebnis „weg“ (Button weg, genau eine
  // Meldung, kein Banner übrig, Platz gelöscht).
  {
    const clock = { now: 1000000 };
    const seats = [{ tableId: 't-alt', token: 'tok-alt' }];
    let impl = async () => { throw new Error('Netzfehler'); }; // Server schläft: keine Antwort
    const { ctx, els, calls, timers } = buildRejoinCtx(seats, (p) => impl(p), clock);
    await ctx.check(); await flush();
    assert.ok(ctx.rejoinState().search && !ctx.rejoinState().search.done, 'Suche läuft nach Menü-Aufbau');
    assert.strictEqual(ctx.rejoinState().search.startedAt, 1000000, 'Startzeitpunkt der Suche gemerkt');
    assert.strictEqual(els['#rejoin-hint'].textContent,
      'Dein Spiel wird noch gesucht – der Server startet evtl. gerade neu.', 'Such-Hinweis sichtbar');
    assert.strictEqual(els['#rejoin-row'].classList.contains('hidden'), false, 'Button-Zeile während der Suche sichtbar');
    clock.now += 30000;
    await ctx.check(); // erneutes Menü-Rendern
    assert.strictEqual(ctx.rejoinState().search.startedAt, 1000000,
      'Frist läuft ab Suchbeginn – Neu-Rendern setzt sie nicht zurück');
    impl = async () => { const e = new Error('nicht gefunden'); e.status = 404; throw e; }; // Server wach, Tisch unbekannt
    clock.now += 30000; // 60 s gesamt
    await ctx.attempt();
    assert.ok(ctx.rejoinState().search && !ctx.rejoinState().search.done, 'nach 60 s mit 404 noch kein „weg“ (Frist 90 s)');
    assert.strictEqual(seats.length, 1, 'Platz bleibt innerhalb der Frist gespeichert');
    assert.strictEqual(ctx.rejoinState().search.startedAt, 1000000,
      'Wiederholungen verlängern die Frist nicht');
    clock.now += 31000; // 91 s gesamt
    await ctx.attempt();
    assert.strictEqual(seats.length, 0, 'Platz nach Fristablauf gelöscht');
    assert.deepStrictEqual(calls.cleared, ['t-alt'], 'Platz wurde serverseitig-weg aufgeräumt');
    assert.strictEqual(ctx.rejoinState().search, null, 'Suche ist beendet (kein Endlos-Zustand)');
    assert.strictEqual(ctx.rejoinState().notice, null, 'Meldung wurde genau einmal angezeigt (verbraucht)');
    assert.strictEqual(els['#rejoin-row'].classList.contains('hidden'), true, '„Zurück ins Spiel“ ist weg');
    assert.strictEqual(els['#rejoin-hint'].textContent,
      'Dein Spiel ist nicht mehr da – starte einfach ein neues.', 'klare „nicht mehr da“-Meldung');
    assert.strictEqual(els['#rejoin-hint'].classList.contains('hidden'), false, 'Meldung ist sichtbar');
    assert.strictEqual(calls.conn[calls.conn.length - 1], false, 'kein Verbindungs-Banner bleibt zurück');
    assert.ok(Object.values(timers).every(t => t === null), 'Such-Intervall ist gestoppt');
    console.log('OK Client: Wiedereinstieg – Server wacht spät auf, Tisch 404 → nach 90 s klar „nicht mehr da“');
  }

  // Szenario 2: Tisch wird nach dem Neustart gefunden → normaler
  // Wiedereinstieg (Button mit Name, Hook informiert, Tipp startet
  // das Polling).
  {
    const clock = { now: 5000000 };
    const seats = [{ tableId: 't-da', token: 'tok-da' }];
    let n = 0;
    const impl = async () => {
      n++;
      if (n === 1) throw new Error('Netzfehler'); // Server wacht noch auf
      return { mySeat: 1, phase: 'bidding', players: [{ name: 'Mia' }, { name: 'Dennis' }] };
    };
    const { ctx, els, calls } = buildRejoinCtx(seats, impl, clock);
    const hookArgs = [];
    ctx.setHook((s, cand) => hookArgs.push([s, cand]));
    await ctx.check(); await flush();
    assert.ok(ctx.rejoinState().search && !ctx.rejoinState().search.done, 'Suche läuft (Server wacht auf)');
    clock.now += 20000;
    await ctx.attempt();
    assert.ok(ctx.rejoinState().search && ctx.rejoinState().search.done === 'found', 'Tisch nach Neustart gefunden');
    assert.strictEqual(els['#rejoin-row'].classList.contains('hidden'), false, 'Button-Zeile sichtbar');
    assert.ok(els['#rejoin'].textContent.includes('Dennis'), 'Button zeigt den eigenen Namen');
    assert.strictEqual(els['#rejoin-hint'].classList.contains('hidden'), true, 'Such-Hinweis ist weg');
    assert.strictEqual(hookArgs.length, 1, 'Setup-Hook wurde über den Fund informiert');
    assert.deepStrictEqual(calls.saved, [['t-da', 'tok-da']], 'Platz frisch gemerkt');
    els['#rejoin'].onclick(); // Antippen steigt ein
    assert.strictEqual(calls.polls, 1, 'Antippen startet das Spiel-Polling');
    assert.strictEqual(ctx.rejoinState().search, null, 'Suche nach dem Einstieg beendet');
    console.log('OK Client: Wiedereinstieg – Tisch nach Neustart gefunden, Einstieg klappt');
  }

  // Szenario 3: Server antwortet bis zur Frist gar nicht → die
  // Suche endet trotzdem (kein Endlos-„wird gesucht“), der Platz
  // bleibt für einen neuen Versuch per Antippen gespeichert.
  {
    const clock = { now: 9000000 };
    const seats = [{ tableId: 't-weg', token: 'tok-weg' }];
    const impl = async () => { throw new Error('Netzfehler'); };
    const { ctx, els, timers } = buildRejoinCtx(seats, impl, clock);
    await ctx.check(); await flush();
    clock.now += 95000;
    await ctx.attempt();
    assert.ok(ctx.rejoinState().search && ctx.rejoinState().search.done === 'unreachable',
      'Suche endet auch ohne jede Server-Antwort');
    assert.strictEqual(seats.length, 1, 'Platz bleibt gespeichert (Server war nie da – kein „weg“-Urteil)');
    assert.strictEqual(els['#rejoin-hint'].textContent,
      'Der Server antwortet gerade nicht – tippe auf „Zurück ins Spiel“, um es erneut zu versuchen.',
      'klare Unerreichbar-Meldung statt Endlos-Suche');
    assert.ok(Object.values(timers).every(t => t === null), 'Such-Intervall ist gestoppt');
    console.log('OK Client: Wiedereinstieg – Server unerreichbar → Suche endet, Platz bleibt');
  }

  // Szenario 4: „Bekannt vorhanden“ (Dennis-Befund) – der Spieler
  // war in dieser Sitzung gerade noch in seiner Lobby (Tisch-State
  // geladen, tableId/state gesetzt) und geht per „← Zurück“ in die
  // Erstellung. Der Eintrag erscheint sofort, OHNE Suche und OHNE
  // den Such-/Server-Hinweis.
  {
    const clock = { now: 12000000 };
    const seats = [{ tableId: 't-lobby', token: 'tok-lobby' }];
    let apiCalls = 0;
    const impl = async () => { apiCalls++; throw new Error('darf nicht gesucht werden'); };
    const { ctx, els, calls, timers } = buildRejoinCtx(seats, impl, clock);
    const hookArgs = [];
    ctx.setHook((s, cand) => hookArgs.push([s, cand]));
    const lobbyState = { mySeat: 0, phase: 'lobby',
      players: [{ name: 'Dennis', claimed: true }, { name: 'Mia', claimed: true }] };
    ctx.tableId = 't-lobby'; ctx.state = lobbyState; // Sitzung war gerade in der Lobby
    await ctx.check(); await flush();
    assert.strictEqual(apiCalls, 0, 'bekannt vorhandener Tisch wird nicht erneut gesucht');
    assert.strictEqual(Object.keys(timers).length, 0, 'kein Such-Intervall für den bestätigten Tisch');
    assert.ok(ctx.rejoinState().search && ctx.rejoinState().search.done === 'found',
      'bestätigter Tisch gilt sofort als gefunden');
    assert.strictEqual(els['#rejoin-row'].classList.contains('hidden'), false, 'Eintrag sichtbar');
    assert.strictEqual(els['#rejoin-hint'].classList.contains('hidden'), true, 'KEIN Such-/Server-Hinweis');
    assert.strictEqual(els['#rejoin-hint'].textContent, '', 'Hinweis-Text bleibt leer');
    assert.strictEqual(hookArgs.length, 1, 'Setup-Hook über den vorhandenen Tisch informiert');
    assert.strictEqual(hookArgs[0][0], lobbyState, 'Hook bekommt den Lobby-State dieser Sitzung');
    els['#rejoin'].onclick();
    assert.strictEqual(calls.polls, 1, 'Antippen steigt per Polling wieder ein');
    console.log('OK Client: Wiedereinstieg – aus der Lobby zurück → Eintrag ohne Such-/Server-Hinweis');
  }

  // Szenario 5: Der Tisch wurde früher in dieser Sitzung per
  // Polling bestätigt (noteSessionTable wie im Polling-Takt), der
  // Spieler ist aktuell in keinem Tisch (tableId null) → trotzdem
  // sofort „bekannt vorhanden“, keine Suche, kein Hinweis.
  {
    const clock = { now: 15000000 };
    const seats = [{ tableId: 't-poll', token: 'tok-poll' }];
    let apiCalls = 0;
    const impl = async () => { apiCalls++; throw new Error('darf nicht gesucht werden'); };
    const { ctx, els, timers } = buildRejoinCtx(seats, impl, clock);
    const pollState = { mySeat: 1, phase: 'bidding',
      players: [{ name: 'Mia', claimed: true }, { name: 'Dennis', claimed: true }] };
    ctx.noteTable('t-poll', pollState); // wie der Polling-Takt nach erfolgreichem Laden
    await ctx.check(); await flush();
    assert.strictEqual(apiCalls, 0, 'per Polling bestätigter Tisch wird nicht erneut gesucht');
    assert.strictEqual(Object.keys(timers).length, 0, 'kein Such-Intervall');
    assert.ok(ctx.rejoinState().search && ctx.rejoinState().search.done === 'found',
      'sofort als gefunden angeboten');
    assert.strictEqual(els['#rejoin-row'].classList.contains('hidden'), false, 'Eintrag sichtbar');
    assert.strictEqual(els['#rejoin-hint'].classList.contains('hidden'), true, 'KEIN Such-/Server-Hinweis');
    console.log('OK Client: Wiedereinstieg – per Polling bestätigter Tisch ohne neue Suche');
  }
})();

// Sonderkarten-Tutorial (v124, Dennis): zweiter Tutorial-Eintrag im
// Setup, Erklär-Overlay mit allen 14 Texten (seit v127 auch
// Fluchweberin + Bluttrinker), eigene Trichter-Arten.
{
  assert.ok(appJs.includes('id="setup-tutorial-special"'), 'Setup: Sonderkarten-Tutorial-Button fehlt');
  assert.ok(appJs.includes('Sonderkarten-Tutorial'), 'Setup: Beschriftung „Sonderkarten-Tutorial“ fehlt');
  assert.ok(appJs.includes("$('#setup-tutorial-special').onclick = startSpecialTutorial"),
    'Setup: Klickbindung für das Sonderkarten-Tutorial fehlt');
  assert.ok(appJs.includes('async function startSpecialTutorial'), 'startSpecialTutorial fehlt');
  assert.ok(appJs.includes('tutorialSpecial: true'), 'Client sendet tutorialSpecial nicht an den Server');
  assert.ok(appJs.includes("reportFunnel('tutorial-special-started')"), 'Trichter: tutorial-special-started fehlt');
  assert.ok(appJs.includes("'tutorial-special-finished'"), 'Trichter: tutorial-special-finished fehlt');
  assert.ok(appJs.includes('function showSpecialInfoOverlay'), 'Erklär-Overlay fehlt');
  assert.ok(appJs.includes("act({ type:'tutAck' })"), 'Overlay bestätigt nicht per tutAck-Aktion');
  assert.ok(appJs.includes("case 'tutInfo':"), 'Statuszeile kennt die Erklär-Pause nicht');
  // Alle 14 Erklärungstexte vorhanden und den Sonderkarten zugeordnet:
  const mInfo = appJs.match(/const SPECIAL_TUT_INFO = \{([\s\S]*?)\n\};/);
  assert.ok(mInfo, 'SPECIAL_TUT_INFO in app.js gefunden');
  for (const sp of ['drache','fee','bombe','werwolf','jongleur','wolke','gestaltenwandler',
    'bannkreis','umkehr','farbwechsel','nebel','dieb','fluchweberin','bluttrinker'])
    assert.ok(new RegExp('(^|\\n)  ' + sp + ':').test(mInfo[1]), `Erklärungstext fehlt: ${sp}`);
  // Stichworte je Karte (an der Anleitung orientiert):
  for (const kw of ['Irrlicht', 'Gaukler', 'Nichts', 'Trumpffarbe', '7½', '9½', 'Magier oder als Gaukler',
    'löscht', 'erste Gaukler', 'neue Trumpffarbe', 'Nebel liegen', 'verdeckt',
    'niedrigste Zahlenkarte', 'einen Stich ab'])
    assert.ok(mInfo[1].includes(kw), `Erklärungstext-Stichwort fehlt: ${kw}`);
  // v127 (Dennis): Bannkreis löscht auch den Farbwechsel aus – die
  // alte Ausnahme darf in keinem Text mehr stehen; der Riss-Text
  // nennt die neue Riss-Regel (keine Sonderkarten-Effekte).
  assert.ok(mInfo[1].includes('auch Magier, Umkehr und Farbwechsel'), 'Tutorial: Bannkreis-Text ohne Farbwechsel-Auslöschung');
  assert.ok(!appJs.includes('übersteht'), 'App-Text behauptet noch ein Überstehen des Bannkreises');
  assert.ok(!appJs.includes('außer Farbwechsel'), 'App-Text nennt noch die Farbwechsel-Ausnahme');
  assert.ok(mInfo[1].includes('Im Stich mit dem Riss gelten keine Sonderkarten-Effekte'),
    'Tutorial: Riss-Text ohne Effekte-Regel');
  assert.ok(!anleitungHtml.includes('übersteht den Bannkreis'), 'Anleitung: Farbwechsel übersteht noch den Bannkreis');
  assert.ok(!anleitungHtml.includes('außer Farbwechsel'), 'Anleitung: Farbwechsel-Ausnahme noch vorhanden');
  assert.ok(!anleitungHtml.includes('die der Bannkreis nicht auslöschen kann'), 'Anleitung: Farbwechsel noch Bannkreis-sicher');
  assert.ok(anleitungHtml.includes('Im Stich mit dem Riss gelten keine Sonderkarten-Effekte'),
    'Anleitung: Riss-Regel (keine Sonderkarten-Effekte) fehlt');
  // UPDATE_NOTES-Eintrag für diese Version (mit Datumsfeld):
  assert.ok(appJs.includes("  124: { date: '2026-12-31'"), 'UPDATE_NOTES: Eintrag 124 fehlt');
  assert.ok(appJs.includes('Neues Sonderkarten-Tutorial'), 'UPDATE_NOTES: Text zu 124 fehlt');
  // Server + Ranking reichen das Feature durch:
  assert.ok(serverJs.includes("case 'tutAck': E.tutAck(t, seat);"), 'Server: tutAck-Aktion fehlt');
  assert.ok(serverJs.includes('tutorialSpecial: b.tutorialSpecial === true'), 'Server reicht tutorialSpecial nicht durch');
  const rankingJs = fs.readFileSync(path.join(__dirname, '..', 'ranking.js'), 'utf8');
  assert.ok(rankingJs.includes("'tutorial-special-started'"), 'Ranking: Trichter-Art tutorial-special-started fehlt');
  assert.ok(rankingJs.includes("'tutorial-special-finished'"), 'Ranking: Trichter-Art tutorial-special-finished fehlt');
  console.log('OK Client: Sonderkarten-Tutorial (Eintrag, Overlay, 12 Texte, Trichter)');
}
