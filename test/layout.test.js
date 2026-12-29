// Tisch-Layout (Dennis): Bei 3–6 Spielern dürfen sich gespielte
// Karten und Spieler-Boxen NICHT überlappen, die Boxen stehen in
// einem geraden Raster (Spalten bündig, Reihen auf einer Ebene)
// und alle Boxen einer Spielerzahl sind gleich groß. Geprüft wird
// die echte Geometrie aus app.js (SEATS/RING) + style.css
// (Kartengrößen) als Rechteck-Modell für einen schmalen, kurzen
// Tisch (360×430) und einen normalen Tisch (390×560), jeweils in
// beiden Größen-Stufen (Standard + max-height:760px-Stufe).
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

function extractConst(name) {
  const m = appJs.match(new RegExp('const ' + name + ' = (\\{[\\s\\S]*?\\n\\});'));
  assert.ok(m, name + ' nicht gefunden');
  return new Function('return ' + m[1])();
}
const SEATS = extractConst('SEATS');
const RING = extractConst('RING');

// Kartengrößen aus dem CSS ziehen (Breite je Spielerzahl, beide Stufen)
function cardWidth(cls, mediaBlock) {
  const src = mediaBlock || css;
  const re = new RegExp(cls.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{[^}]*?width:(\\d+)px');
  const m = src.match(re);
  assert.ok(m, 'Kartengröße fehlt: ' + cls);
  return Number(m[1]);
}
const mediaStart = css.indexOf('@media (max-height:760px)');
const mediaCss = mediaStart >= 0 ? css.slice(mediaStart, css.indexOf('\n}', mediaStart)) : '';
const TIERS = [
  { name: 'Standard', w: { 3: cardWidth('.table-card img', css.slice(0, mediaStart)), 4: cardWidth('.table.players-4 .table-card img', css.slice(0, mediaStart)), 5: cardWidth('.table.players-5 .table-card img', css.slice(0, mediaStart)), 6: cardWidth('.table.players-6 .table-card img', css.slice(0, mediaStart)) } },
  { name: 'Kurz', w: { 3: cardWidth('.table-card img', mediaCss), 4: cardWidth('.table.players-4 .table-card img', mediaCss), 5: cardWidth('.table.players-5 .table-card img', mediaCss), 6: cardWidth('.table.players-6 .table-card img', mediaCss) } },
];
const CARD_RATIO = 1424 / 1024; // Kartenbild H/B
const SEAT_W = { 3: 148, 4: 148, 5: 140, 6: 108 };   // .seat-Breiten je Spielerzahl – für ALLE Sitze gleich
const BADGE_H = { top: 66, side: 60, bottom: 66 };    // Worst Case inkl. Chips + 2-zeiligem Namen

function badgeRect(n, seatDef, W, H) {
  const [xp, yp, side] = seatDef;
  const sw = SEAT_W[n];
  const bw = sw; // einheitliche Boxgröße: kein Sitz bekommt eine schmalere Box
  const cx = xp / 100 * W, cy = yp / 100 * H;
  let x;
  if (side === 'left') x = cx - 0.36 * sw + (bw < sw ? 0 : 0);            // translate(-36%), linksbündig
  else if (side === 'right') x = cx - 0.64 * sw + (sw - bw);              // translate(-64%), rechtsbündig
  else x = cx - bw / 2;
  let y, h = BADGE_H[side] || 60;
  if (side === 'top') y = 6;
  else if (side === 'bottom') y = H - 6 - h;
  else y = cy - h / 2;
  return { x, y, w: bw, h, label: `Box ${side}` };
}
function cardRect(n, pos, W, H, tier) {
  const w = tier.w[n], h = w * CARD_RATIO;
  return { x: pos[0] / 100 * W - w / 2, y: pos[1] / 100 * H - h / 2, w, h, label: 'Karte' };
}
function overlap(a, b) {
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return ox > 1 && oy > 1 ? { ox, oy } : null;
}

const TABLES = [{ W: 360, H: 430 }, { W: 390, H: 560 }];
let checks = 0;
for (const tier of TIERS) for (const { W, H } of TABLES) for (let n = 3; n <= 6; n++) {
  const badges = [], cards = [];
  for (let rel = 0; rel < n; rel++) {
    badges.push({ ...badgeRect(n, SEATS[n][rel], W, H), label: `Box rel${rel}` });
    cards.push({ ...cardRect(n, RING[n][rel], W, H, tier), label: `Karte rel${rel}` });
  }
  // Nebel-Pott (Mini-Karte 32×44 in der Tischmitte)
  const pot = { x: W / 2 - 16, y: H / 2 - 22, w: 32, h: 44, label: 'Nebel-Pott' };
  const all = [...badges.map(b => [b, 'box']), ...cards.map(c => [c, 'card'])];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const [a] = all[i], [b] = all[j];
    const ov = overlap(a, b);
    assert.ok(!ov, `${tier.name} ${W}×${H} ${n} Spieler: ${a.label} überlappt ${b.label} um ${ov && ov.ox.toFixed(0)}×${ov && ov.oy.toFixed(0)} px`);
    checks++;
  }
  for (const c of cards) {
    const ov = overlap(c, pot);
    assert.ok(!ov, `${tier.name} ${W}×${H} ${n} Spieler: ${c.label} überlappt den Nebel-Pott`);
    checks++;
  }
  // Alles innerhalb des Tisches (2 px Toleranz für Rahmen/Rundung)
  for (const r of [...badges, ...cards]) {
    assert.ok(r.x >= -2 && r.y >= -2 && r.x + r.w <= W + 2 && r.y + r.h <= H + 2,
      `${tier.name} ${W}×${H} ${n} Spieler: ${r.label} ragt aus dem Tisch (${r.x.toFixed(0)},${r.y.toFixed(0)} ${r.w.toFixed(0)}×${r.h.toFixed(0)})`);
    checks++;
  }
}
console.log(`OK Layout: keine Überlappungen Boxen/Karten/Pott bei 3–6 Spielern (${checks} Rechteck-Prüfungen)`);

// Mindestgrößen: Karten bleiben sicher erkennbar (Dennis: nicht zu klein)
for (const tier of TIERS) for (let n = 3; n <= 6; n++)
  assert.ok(tier.w[n] >= 66, `Karte bei ${n} Spielern zu klein: ${tier.w[n]} px (${tier.name})`);
console.log('OK Layout: Kartengrößen ' + TIERS.map(t => `${t.name} 3P:${t.w[3]}/4P:${t.w[4]}/5P:${t.w[5]}/6P:${t.w[6]} px`).join(' · '));

// Karten-Reihen (Dennis): Pro Spielerzahl gibt es genau ZWEI
// Karten-Reihen – eine obere (für die Boxen der oberen Tischreihe)
// und eine untere (für alle übrigen Boxen). Innerhalb einer Reihe
// haben alle Karten dieselbe Höhe, und die x-Positionen sind
// links/rechts gespiegelt.
for (let n = 3; n <= 6; n++) {
  const ys = [...new Set(Object.values(RING[n]).map(p => p[1]))].sort((a, b) => a - b);
  assert.strictEqual(ys.length, 2, `${n} Spieler: Karten nicht in genau zwei Reihen: ${ys}`);
  assert.ok(ys[0] < 40 && ys[1] > 60, `${n} Spieler: Karten-Reihen nicht oben/unten getrennt: ${ys}`);
  const pairs = { 3: [[0, 2]], 4: [[0, 3], [1, 2]], 5: [[1, 4], [2, 3]], 6: [[0, 5], [1, 4], [2, 3]] }[n];
  for (const [a, b] of pairs) {
    assert.strictEqual(RING[n][a][0] + RING[n][b][0], 100, `${n} Spieler: Karten rel${a}/rel${b} nicht gespiegelt`);
    assert.strictEqual(RING[n][a][1], RING[n][b][1], `${n} Spieler: Karten rel${a}/rel${b} nicht auf einer Reihe`);
  }
}
console.log('OK Layout: Karten in genau zwei geraden Reihen, links/rechts gespiegelt (3–6 Spieler)');

// Zuordnungs-Schema (Dennis): Jede gespielte Karte liegt im immer
// gleichen Verhältnis an ihrer Box – auf der zur Tischmitte
// zeigenden Seite: obere Box → Karte darunter; Mittel-Box (links/
// rechts) → Karte darunter; untere Box → Karte darüber. Seiten-
// Karten bleiben in ihrer Tischhälfte.
for (let n = 3; n <= 6; n++) {
  for (let rel = 0; rel < n; rel++) {
    const [bx, by, side] = SEATS[n][rel];
    const [cx, cy] = RING[n][rel];
    if (side === 'bottom')
      assert.ok(cy < by, `${n} Spieler rel${rel}: Karte der unteren Box nicht über der Box`);
    else if (side === 'top')
      assert.ok(cy > by, `${n} Spieler rel${rel}: Karte der oberen Box nicht unter der Box`);
    else if (side === 'left') {
      assert.ok(cy > by, `${n} Spieler rel${rel}: Karte der linken Mittel-Box nicht unter der Box`);
      assert.ok(cx < 50, `${n} Spieler rel${rel}: linke Karte über der Tischmitte`);
    } else if (side === 'right') {
      assert.ok(cy > by, `${n} Spieler rel${rel}: Karte der rechten Mittel-Box nicht unter der Box`);
      assert.ok(cx > 50, `${n} Spieler rel${rel}: rechte Karte über der Tischmitte`);
    }
  }
}
console.log('OK Layout: Karten-Zuordnung einheitlich – jede Karte im gleichen Verhältnis an ihrer Box (3–6 Spieler)');

// Gerades Raster (Dennis): Spalten vertikal bündig, Reihen
// horizontal auf einer Ebene – kein Versatz. Geprüft an den
// Ankern UND an den echten Box-Rechtecken (Kanten-Abweichung
// höchstens 2 px durch die %-Anker).
{
  // 5 Spieler: Spieler 3 (rechts, rel4) und Spieler 5 (links, rel1)
  // liegen auf derselben horizontalen Ebene.
  assert.strictEqual(SEATS[5][1][1], SEATS[5][4][1], '5 Spieler: Spieler 3 und 5 nicht auf einer Ebene (Anker-y)');
  // 6 Spieler: eigene Box (rel0) in derselben Spalte wie Spieler 1
  // (oben links, rel2) und in derselben Reihe wie Spieler 4
  // (unten rechts, rel5).
  assert.strictEqual(SEATS[6][0][0], SEATS[6][2][0], '6 Spieler: eigene Box nicht in der Spalte von Spieler 1 (Anker-x)');
  assert.strictEqual(SEATS[6][0][1], SEATS[6][5][1], '6 Spieler: eigene Box nicht in der Reihe von Spieler 4 (Anker-y)');
  // Reihen-Anker: obere Reihe y=0, untere Reihe y=100, Mittelreihe
  // (5/6 Spieler) y=50 – für alle Sitze einer Reihe identisch.
  for (let n = 3; n <= 6; n++)
    for (let rel = 0; rel < n; rel++) {
      const y = SEATS[n][rel][1];
      assert.ok([0, 50, 100].includes(y), `${n} Spieler rel${rel}: Box nicht auf einer Raster-Reihe (y=${y})`);
    }
  // Rechteck-Ebene: Sitze einer Reihe haben dieselbe obere Kante,
  // Sitze einer Spalte dieselbe äußere Kante (links/rechts).
  for (const { W, H } of TABLES) for (let n = 3; n <= 6; n++) {
    const rects = [];
    for (let rel = 0; rel < n; rel++) rects.push({ rel, def: SEATS[n][rel], r: badgeRect(n, SEATS[n][rel], W, H) });
    for (const a of rects) for (const b of rects) {
      if (a.def[1] === b.def[1])
        assert.ok(Math.abs(a.r.y - b.r.y) <= 2, `${W}×${H} ${n} Spieler: Boxen rel${a.rel}/rel${b.rel} nicht auf einer Reihe`);
      if (a.def[0] < 50 && b.def[0] < 50)
        assert.ok(Math.abs(a.r.x - b.r.x) <= 2, `${W}×${H} ${n} Spieler: linke Spalte rel${a.rel}/rel${b.rel} nicht bündig`);
      if (a.def[0] > 50 && b.def[0] > 50)
        assert.ok(Math.abs((a.r.x + a.r.w) - (b.r.x + b.r.w)) <= 2, `${W}×${H} ${n} Spieler: rechte Spalte rel${a.rel}/rel${b.rel} nicht bündig`);
    }
  }
}
console.log('OK Layout: gerades Raster – Spalten bündig, Reihen auf einer Ebene (5er: Spieler 3 = Spieler 5; 6er: eigene Box unter Spieler 1, neben Spieler 4)');

// Alle Spielerboxen gleich groß (Dennis): Das CSS kennt pro
// Spielerzahl nur EINE Box-Breite – keine schmaleren Einzel-Boxen.
assert.ok(css.includes('.table.players-5 .seat{width:140px}'), '5er-Boxbreite fehlt im CSS');
assert.ok(css.includes('.table.players-6 .seat{width:108px}'), '6er-Boxbreite fehlt im CSS');
assert.ok(css.includes('width:min(148px,44vw)'), 'Basis-Boxbreite fehlt im CSS');
for (const banned of ['.seat.side-bottom{width', '.seat.side-top{width', '.seat.side-left{width', '.seat.side-right{width',
  'players-4 .seat.side-left .badge{width', 'players-4 .seat.side-right .badge{width',
  'players-5 .seat.side-bottom', 'players-6 .seat.side-bottom'])
  assert.ok(!css.includes(banned), `Boxgrößen-Ausnahme noch im CSS: ${banned}`);
// Namens-Schrift: stufig (badgeNameClass) und bei 6 Spielern auf die
// schmalere Einheits-Box abgestimmt – keine pauschale Überschreibung
// aller Stufen mehr.
assert.ok(!css.includes('.table.players-5 .bname,.table.players-6 .bname{font-size'),
  'Pauschale Namens-Schrift für 5/6 Spieler überschreibt noch die Stufen');
for (const marker of ['.table.players-6 .bname.name-short{font-size:13px}',
  '.table.players-6 .bname.name-medium{font-size:12px}',
  '.table.players-6 .bname.name-long{font-size:11px}',
  '.table.players-6 .bname.name-xlong{font-size:10px}'])
  assert.ok(css.includes(marker), `6er-Schriftstufe fehlt: ${marker}`);
console.log('OK Layout: alle Boxen einer Spielerzahl gleich groß, Namens-Schrift stufig auf die Box abgestimmt');

// Keine Bot-Titel in den Boxen (Dennis): Der Bot-Pool trägt keine
// Zusatztitel mehr, also zeigt die Box (Titel + Name über
// displayName) bei Bots nur den reinen Namen.
{
  const E = require('../engine');
  assert.ok(E.BOT_PROFILES.length >= 25, 'Bot-Pool zu klein');
  for (const bp of E.BOT_PROFILES) {
    assert.ok(!bp.title, `Bot hat noch einen Titel: ${bp.name}`);
    const shown = (bp.title ? bp.title + ' ' : '') + bp.name; // = displayName-Logik im Client
    assert.strictEqual(shown, bp.name, `Box zeigt nicht den reinen Bot-Namen: ${shown}`);
  }
}
console.log('OK Layout: keine Bot-Titel in den Boxen – Bots zeigen nur ihren Namen');
