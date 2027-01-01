// Tisch-Layout (Dennis): Bei 3–6 Spielern dürfen sich gespielte
// Karten und Spieler-Boxen NICHT überlappen, die Boxen stehen in
// einem geraden Raster (Spalten bündig, Reihen auf einer Ebene)
// und alle Boxen einer Spielerzahl sind EXAKT gleich groß – Breite
// wie Höhe sind fest verdrahtet, der Inhalt (langer Name, Chips)
// darf die Box nicht vergrößern. Geprüft wird die echte Geometrie
// aus app.js (SEATS/RING) + style.css (Kartengrößen, Box-Höhen)
// als Rechteck-Modell für einen schmalen, kurzen Tisch (360×430)
// und einen normalen Tisch (390×560), jeweils in beiden
// Größen-Stufen (Standard + max-height:760px-Stufe).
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

function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
// Kartengrößen aus dem CSS ziehen (Breite je Spielerzahl, beide Stufen)
function cardWidth(cls, src) {
  const re = new RegExp(escRe(cls) + '\\s*\\{[^}]*?width:(\\d+)px');
  const m = src.match(re);
  assert.ok(m, 'Kartengröße fehlt: ' + cls);
  return Number(m[1]);
}
// Box-Höhen aus dem CSS ziehen (feste .badge-Höhe je Spielerzahl)
function badgeHeight(cls, src) {
  const re = new RegExp(escRe(cls) + '\\s*\\{[^}]*?height:(\\d+)px');
  const m = src.match(re);
  return m ? Number(m[1]) : null;
}
const mediaStart = css.indexOf('@media (max-height:760px)');
const stdCss = css.slice(0, mediaStart);
const mediaCss = mediaStart >= 0 ? css.slice(mediaStart, css.indexOf('\n}', mediaStart)) : '';
function badgeHeights(src) {
  const base = badgeHeight('.badge', src);
  assert.ok(base, 'Basis-Boxhöhe fehlt im CSS');
  const out = { 3: base, 4: base };
  for (const n of [5, 6]) out[n] = badgeHeight('.table.players-' + n + ' .badge', src) ?? base;
  return out;
}
const TIERS = [
  { name: 'Standard', w: { 3: cardWidth('.table-card img', stdCss), 4: cardWidth('.table.players-4 .table-card img', stdCss), 5: cardWidth('.table.players-5 .table-card img', stdCss), 6: cardWidth('.table.players-6 .table-card img', stdCss) }, badge: badgeHeights(stdCss) },
  { name: 'Kurz', w: { 3: cardWidth('.table-card img', mediaCss), 4: cardWidth('.table.players-4 .table-card img', mediaCss), 5: cardWidth('.table.players-5 .table-card img', mediaCss), 6: cardWidth('.table.players-6 .table-card img', mediaCss) }, badge: badgeHeights(mediaCss) },
];
// Feste Box-Höhen wie gebaut (Dennis): kein Sitz darf höher oder
// niedriger sein – das Modell unten nutzt für ALLE Sitze einer
// Spielerzahl dieselbe Höhe aus dem CSS.
assert.deepStrictEqual(TIERS[0].badge, { 3: 68, 4: 68, 5: 62, 6: 64 }, 'Standard-Boxhöhen geändert: ' + JSON.stringify(TIERS[0].badge));
assert.deepStrictEqual(TIERS[1].badge, { 3: 66, 4: 66, 5: 62, 6: 62 }, 'Kurz-Boxhöhen geändert: ' + JSON.stringify(TIERS[1].badge));
console.log('OK Layout: feste Box-Höhen je Spielerzahl (Standard 68/68/62/64, Kurz 66/66/62/62)');

const CARD_RATIO = 1424 / 1024; // Kartenbild H/B
// .seat-Breiten je Spielerzahl – für ALLE Sitze eines Tisches gleich.
// 6 Spieler: min(120px, 32,8 % der Tischbreite) aus dem CSS – drei
// Boxen pro Reihe (Mockup-Anordnung), breitenabhängig wie gebaut.
function seatW(n, W) {
  return n === 6 ? Math.min(120, 0.328 * W) : { 3: 148, 4: 148, 5: 140 }[n];
}

function badgeRect(n, seatDef, W, H, tier) {
  const [xp, yp, side] = seatDef;
  const sw = seatW(n, W);
  const bw = sw; // einheitliche Boxgröße: kein Sitz bekommt eine andere Box
  const cx = xp / 100 * W, cy = yp / 100 * H;
  let x;
  if (side === 'left') x = cx - 0.36 * sw;             // translate(-36%), linksbündig
  else if (side === 'right') x = cx - 0.64 * sw + (sw - bw); // translate(-64%), rechtsbündig
  else x = cx - bw / 2;
  const h = tier.badge[n]; // feste Höhe – für jeden Sitz gleich
  let y;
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
    badges.push({ ...badgeRect(n, SEATS[n][rel], W, H, tier), label: `Box rel${rel}` });
    cards.push({ ...cardRect(n, RING[n][rel], W, H, tier), label: `Karte rel${rel}` });
  }
  // Alle Boxen exakt gleich groß (Breite UND Höhe)
  for (const b of badges) {
    assert.strictEqual(b.w, seatW(n, W), `${tier.name} ${W}×${H} ${n} Spieler: ${b.label} hat andere Breite`);
    assert.strictEqual(b.h, tier.badge[n], `${tier.name} ${W}×${H} ${n} Spieler: ${b.label} hat andere Höhe`);
    checks++;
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
  const pairs = { 3: [[0, 2]], 4: [[0, 3], [1, 2]], 5: [[1, 4], [2, 3]], 6: [[1, 5], [2, 4]] }[n];
  for (const [a, b] of pairs) {
    assert.strictEqual(RING[n][a][0] + RING[n][b][0], 100, `${n} Spieler: Karten rel${a}/rel${b} nicht gespiegelt`);
    assert.strictEqual(RING[n][a][1], RING[n][b][1], `${n} Spieler: Karten rel${a}/rel${b} nicht auf einer Reihe`);
  }
  // 6 Spieler: Die Mittelsitze (ich unten, rel0; gegenüber oben,
  // rel3) liegen auf der Spiegelachse selbst (x=50).
  if (n === 6) for (const rel of [0, 3]) {
    assert.strictEqual(RING[6][rel][0], 50, `6 Spieler: Karte rel${rel} nicht auf der Mittelachse`);
    assert.strictEqual(SEATS[6][rel][0], 50, `6 Spieler: Box rel${rel} nicht auf der Mittelachse`);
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

// Spalten-Zuordnung (Dennis, 6-Spieler-Befund): Bei 5 und 6 Spielern
// steht die Karte der oberen und unteren Sitze horizontal INNERHALB
// der Spalte ihrer eigenen Box – man sieht sofort, wem sie gehört.
// Die Karten der Mittel-Sitze ragen von ihrer Box zur Tischmitte,
// überlappen ihre Box-Spalte aber deutlich (mind. 25 % der
// Kartenbreite) und bleiben klar auf ihrer Tischseite.
for (const tier of TIERS) for (const { W, H } of TABLES) for (const n of [5, 6]) {
  for (let rel = 0; rel < n; rel++) {
    const b = badgeRect(n, SEATS[n][rel], W, H, tier);
    const c = cardRect(n, RING[n][rel], W, H, tier);
    const side = SEATS[n][rel][2];
    if (side === 'top' || side === 'bottom') {
      assert.ok(c.x >= b.x - 2 && c.x + c.w <= b.x + b.w + 2,
        `${tier.name} ${W}×${H} ${n} Spieler rel${rel}: Karte nicht in der Spalte ihrer Box (Karte ${c.x.toFixed(0)}..${(c.x + c.w).toFixed(0)}, Box ${b.x.toFixed(0)}..${(b.x + b.w).toFixed(0)})`);
    } else {
      const ox = Math.min(c.x + c.w, b.x + b.w) - Math.max(c.x, b.x);
      assert.ok(ox >= 0.25 * c.w,
        `${tier.name} ${W}×${H} ${n} Spieler rel${rel}: Mittel-Karte hängt nicht an ihrer Box (Überlappung ${ox.toFixed(0)} px)`);
    }
    checks++;
  }
}
console.log('OK Layout: Karten stehen in der Spalte ihrer Box (5/6 Spieler) – Zuordnung auf einen Blick klar');

// Gerades Raster (Dennis): Spalten vertikal bündig, Reihen
// horizontal auf einer Ebene – kein Versatz. Geprüft an den
// Ankern UND an den echten Box-Rechtecken (Kanten-Abweichung
// höchstens 2 px durch die %-Anker).
{
  // 5 Spieler: Spieler 3 (rechts, rel4) und Spieler 5 (links, rel1)
  // liegen auf derselben horizontalen Ebene.
  assert.strictEqual(SEATS[5][1][1], SEATS[5][4][1], '5 Spieler: Spieler 3 und 5 nicht auf einer Ebene (Anker-y)');
  // 6 Spieler (Mockup-Anordnung): obere Reihe rel2/3/4 am oberen
  // Rand (Anker-y 0), untere Reihe rel0/1/5 am unteren Rand
  // (Anker-y 100); je eine Spalte teilen sich ein oberer und ein
  // unterer Sitz (17: rel1/rel2, 50: rel0/rel3, 83: rel4/rel5).
  for (const rel of [2, 3, 4]) assert.strictEqual(SEATS[6][rel][1], 0, `6 Spieler: Box rel${rel} nicht in der oberen Reihe`);
  for (const rel of [0, 1, 5]) assert.strictEqual(SEATS[6][rel][1], 100, `6 Spieler: Box rel${rel} nicht in der unteren Reihe`);
  assert.strictEqual(SEATS[6][1][0], SEATS[6][2][0], '6 Spieler: linke Spalte (rel1/rel2) nicht bündig');
  assert.strictEqual(SEATS[6][0][0], SEATS[6][3][0], '6 Spieler: Mittel-Spalte (rel0/rel3) nicht bündig');
  assert.strictEqual(SEATS[6][4][0], SEATS[6][5][0], '6 Spieler: rechte Spalte (rel4/rel5) nicht bündig');
  // Reihen-Anker: obere Reihe y=0, untere Reihe y=100, Mittelreihe
  // (5/6 Spieler) y=50 – für alle Sitze einer Reihe identisch.
  for (let n = 3; n <= 6; n++)
    for (let rel = 0; rel < n; rel++) {
      const y = SEATS[n][rel][1];
      assert.ok([0, 50, 100].includes(y), `${n} Spieler rel${rel}: Box nicht auf einer Raster-Reihe (y=${y})`);
    }
  // Rechteck-Ebene: Sitze einer Reihe haben dieselbe obere Kante,
  // Sitze einer Spalte dieselbe äußere Kante (links/rechts).
  for (const tier of TIERS) for (const { W, H } of TABLES) for (let n = 3; n <= 6; n++) {
    const rects = [];
    for (let rel = 0; rel < n; rel++) rects.push({ rel, def: SEATS[n][rel], r: badgeRect(n, SEATS[n][rel], W, H, tier) });
    for (const a of rects) for (const b of rects) {
      if (a.def[1] === b.def[1])
        assert.ok(Math.abs(a.r.y - b.r.y) <= 2, `${tier.name} ${W}×${H} ${n} Spieler: Boxen rel${a.rel}/rel${b.rel} nicht auf einer Reihe`);
      if (a.def[0] < 50 && b.def[0] < 50)
        assert.ok(Math.abs(a.r.x - b.r.x) <= 2, `${tier.name} ${W}×${H} ${n} Spieler: linke Spalte rel${a.rel}/rel${b.rel} nicht bündig`);
      if (a.def[0] > 50 && b.def[0] > 50)
        assert.ok(Math.abs((a.r.x + a.r.w) - (b.r.x + b.r.w)) <= 2, `${tier.name} ${W}×${H} ${n} Spieler: rechte Spalte rel${a.rel}/rel${b.rel} nicht bündig`);
    }
  }
}
console.log('OK Layout: gerades Raster – Spalten bündig, Reihen auf einer Ebene (5er: Spieler 3 = Spieler 5; 6er: zwei Reihen à drei Boxen, Spalten oben/unten geteilt)');

// 6-Spieler-Anordnung nach Dennis' freigegebenem Mockup: Karten
// exakt in der Spalte ihrer Box (gleicher x-Anker), obere Reihe
// spielt ihre Karten UNTER die Boxen, untere Reihe ÜBER die Boxen;
// das Sonderkarten-Label der unteren Reihe steht über der Karte
// (Klasse lower-card), damit es in der eigenen Spalte bleibt und
// nie mit der Box darunter kollidiert.
{
  for (let rel = 0; rel < 6; rel++) {
    assert.strictEqual(RING[6][rel][0], SEATS[6][rel][0], `6 Spieler rel${rel}: Karte nicht exakt in der Box-Spalte`);
    if (SEATS[6][rel][2] === 'top') assert.ok(RING[6][rel][1] < 50, `6 Spieler rel${rel}: Karte der oberen Reihe nicht unter der Box`);
    if (SEATS[6][rel][2] === 'bottom') assert.ok(RING[6][rel][1] > 50, `6 Spieler rel${rel}: Karte der unteren Reihe nicht über der Box`);
  }
  assert.ok(appJs.includes("const lowerCls = RING[n][rel][1] > 50 && rel!==0 ? ' lower-card' : '';"),
    'Label-Regel (v130): lower-card muss aus der Ring-Reihe kommen (alle Spielerzahlen, untere Reihe → Label über der Karte)');
  assert.ok(appJs.includes("${rel===0?'own-card':''}${lowerCls}"), '6 Spieler: lower-card wird an den Karten nicht gesetzt');
  assert.ok(css.includes('.table-card.lower-card .choice-tag{top:auto;bottom:100%'),
    '6 Spieler: Label-Spiegelung für die untere Reihe fehlt im CSS');
  // Keine Mittel-Sitze mehr bei 6 Spielern – nur noch oben/unten.
  for (let rel = 0; rel < 6; rel++)
    assert.ok(['top', 'bottom'].includes(SEATS[6][rel][2]), `6 Spieler rel${rel}: noch ein Mittel-Sitz (${SEATS[6][rel][2]})`);
}
console.log('OK Layout: 6 Spieler Mockup-Anordnung – Karten exakt in der Box-Spalte, oben→darunter, unten→darüber, Label in eigener Spalte');

// Label-Regel für ALLE Spielerzahlen (Dennis, v130): obere Karten-
// Reihe → Label UNTER der Karte (Grundregel im CSS), untere Reihe →
// Label ÜBER der Karte (lower-card). Jede Ring-Position liegt klar
// in einer der beiden Reihen, und ALLE Tisch-Labels (Sonderkarten,
// Magier/Gaukler, Doppelgänger-Ansage) laufen in renderGame über
// denselben choice-tag-Pfad mit derselben lowerCls-Klasse – es gibt
// keinen zweiten Label-Renderpfad am Tisch.
{
  for (const n of [3, 4, 5, 6])
    for (let rel = 0; rel < n; rel++)
      assert.ok(RING[n][rel][1] < 50 || RING[n][rel][1] > 50,
        `${n} Spieler rel${rel}: Ring-Reihe nicht eindeutig oben/unten`);
  const tagCount = (appJs.match(/class="choice-tag"/g) || []).length;
  assert.strictEqual(tagCount, 2, 'Tisch-Labels müssen alle über den einen choice-tag-Pfad laufen (verdeckt + gespielt)');
  assert.ok(appJs.includes("if (play.choice==='zauberer') label += ' als Magier';"),
    'Doppelgänger-Ansage muss im selben tableLabel-Pfad entstehen');
}
console.log('OK Layout: Label-Regel oben→unter der Karte / unten→über der Karte für alle Spielerzahlen und Label-Arten');

// Alle Spielerboxen gleich groß (Dennis): Das CSS kennt pro
// Spielerzahl nur EINE Box-Breite – keine schmaleren Einzel-Boxen.
assert.ok(css.includes('.table.players-5 .seat{width:140px}'), '5er-Boxbreite fehlt im CSS');
assert.ok(css.includes('.table.players-6 .seat{width:min(120px,32.8%)}'), '6er-Boxbreite (drei pro Reihe) fehlt im CSS');
assert.ok(css.includes('.table.players-6 .badge{grid-template-columns:18px minmax(0,1fr)}'), '6er-Avatar-Spalte (schmaler) fehlt im CSS');
assert.ok(css.includes('width:min(148px,44vw)'), 'Basis-Boxbreite fehlt im CSS');
for (const banned of ['.seat.side-bottom{width', '.seat.side-top{width', '.seat.side-left{width', '.seat.side-right{width',
  'players-4 .seat.side-left .badge{width', 'players-4 .seat.side-right .badge{width',
  'players-5 .seat.side-bottom', 'players-6 .seat.side-bottom'])
  assert.ok(!css.includes(banned), `Boxgrößen-Ausnahme noch im CSS: ${banned}`);
// Namens-Schrift: stufig (badgeNameClass) und bei 5/6 Spielern auf
// die Einheits-Box abgestimmt – keine pauschale Überschreibung
// aller Stufen mehr.
assert.ok(!css.includes('.table.players-5 .bname,.table.players-6 .bname{font-size'),
  'Pauschale Namens-Schrift für 5/6 Spieler überschreibt noch die Stufen');
for (const marker of ['.table.players-6 .bname.name-short{font-size:13px}',
  '.table.players-6 .bname.name-medium{font-size:12px}',
  '.table.players-6 .bname.name-long{font-size:11px}',
  '.table.players-6 .bname.name-xlong{font-size:9.5px}',
  '.table.players-6 .bname.name-xxlong{font-size:8.5px}',
  '.table.players-5 .bname.name-short{font-size:13.5px}',
  '.table.players-5 .bname.name-long{font-size:11px}',
  '.table.players-5 .bname.name-xxlong{font-size:9px}',
  '.bname.name-xxlong{font-size:10px}'])
  assert.ok(css.includes(marker), `Schriftstufe fehlt: ${marker}`);
// Feste Namensfläche (zwei Zeilen) je Spielerzahl – der Name kann
// die Box nicht mehr sprengen.
assert.ok(css.includes('.table.players-5 .bname{height:28px}'), 'Feste Namenshöhe 5 Spieler fehlt');
assert.ok(css.includes('.table.players-6 .bname{height:28px}'), 'Feste Namenshöhe 6 Spieler fehlt');
// Chip-Zeile ist IMMER Teil der Box (auch leer) – sonst würde ein
// auftauchendes SPIELT AUS/GEBER die Box höher machen als andere.
{
  const m = appJs.match(/function badge\(p\) \{[\s\S]*?\n\}/);
  assert.ok(m, 'badge() nicht gefunden');
  assert.ok(m[0].includes('<div class="bchips">${chips}</div>'), 'Chip-Zeile wird nicht immer gerendert');
  assert.ok(!m[0].includes('chips ?'), 'Chip-Zeile hängt noch an einer Bedingung');
}
console.log('OK Layout: alle Boxen einer Spielerzahl gleich groß, Namens-Schrift stufig, Chip-Zeile immer Teil der festen Box');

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
