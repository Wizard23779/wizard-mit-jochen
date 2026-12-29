// Tisch-Layout (Dennis): Bei 3–6 Spielern dürfen sich gespielte
// Karten und Spieler-Boxen NICHT überlappen. Geprüft wird die echte
// Geometrie aus app.js (SEATS/RING) + style.css (Kartengrößen) als
// Rechteck-Modell für einen schmalen, kurzen Tisch (360×430) und
// einen normalen Tisch (390×560), jeweils in beiden Größen-Stufen
// (Standard + max-height:760px-Stufe).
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
const SEAT_W = { 3: 148, 4: 148, 5: 140, 6: 108 };   // .seat-Breiten je Spielerzahl
const SEAT_W_SIDE = { 5: { bottom: 116 } };          // 5er-Unten-Boxen schmaler (CSS .side-bottom)
const BADGE_H = { top: 66, side: 60, bottom: 66 };    // Worst Case inkl. Chips + 2-zeiligem Namen

function badgeRect(n, seatDef, W, H) {
  const [xp, yp, side] = seatDef;
  const sw = (SEAT_W_SIDE[n] && SEAT_W_SIDE[n][side]) || SEAT_W[n];
  const bw = (n === 4 && (side === 'left' || side === 'right')) ? 124 : sw; // 4er-Seitenboxen schmaler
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

// Gleichmäßige Karten-Höhen (Dennis): obere Reihe einheitlich auf
// y=31, untere Reihe einheitlich im Band 69–73 – keine gelegte
// Karte sitzt deutlich höher oder tiefer als die anderen.
for (let n = 3; n <= 6; n++) {
  const ys = Object.values(RING[n]).map(p => p[1]);
  assert.ok(ys.some(y => y === 31), `${n} Spieler: keine Karte in der oberen Reihe (y=31)`);
  for (const y of ys)
    assert.ok(y === 31 || (y >= 69 && y <= 73), `${n} Spieler: Karten-Höhe ${y} außerhalb der Reihen (31 / 69–73)`);
}
// 4 Spieler: perfektes Rechteck – obere Karten gleich hoch, untere
// gleich hoch, links/rechts gespiegelt.
{
  const r = RING[4];
  assert.ok(r[1][1] === r[2][1] && r[0][1] === r[3][1], '4 Spieler: Karten-Reihen nicht gleich hoch');
  assert.ok(r[1][0] + r[2][0] === 100 && r[0][0] + r[3][0] === 100, '4 Spieler: Karten nicht gespiegelt');
}
console.log('OK Layout: Karten-Höhen gleichmäßig (obere Reihe y=31, untere Reihe y=69–73, 4er-Rechteck gespiegelt)');

// Zuordnungs-Schema (Dennis, 4 Spieler): Jede gespielte Karte liegt
// für JEDEN Sitz auf der zur Tischmitte zeigenden Seite ihrer Box –
// nie uneinheitlich mal über, mal unter der Box. Konkret: eigene Box
// (unten) → Karte darüber; obere Box → Karte darunter; Seiten-Boxen →
// Karte darunter UND zur Mitte hin versetzt (wie bei 5/6 Spielern).
for (let n = 3; n <= 6; n++) {
  for (let rel = 0; rel < n; rel++) {
    const [bx, by, side] = SEATS[n][rel];
    const [cx, cy] = RING[n][rel];
    if (side === 'bottom')
      assert.ok(cy < by, `${n} Spieler rel${rel}: eigene Karte nicht über der Box`);
    else if (side === 'top')
      assert.ok(cy > by, `${n} Spieler rel${rel}: obere Karte nicht unter der Box`);
    else if (side === 'left') {
      assert.ok(cy > by, `${n} Spieler rel${rel}: linke Karte nicht unter ihrer Box (Schema wie 5/6 Spieler)`);
      assert.ok(cx > bx, `${n} Spieler rel${rel}: linke Karte nicht zur Tischmitte hin versetzt`);
    } else if (side === 'right') {
      assert.ok(cy > by, `${n} Spieler rel${rel}: rechte Karte nicht unter ihrer Box (Schema wie 5/6 Spieler)`);
      assert.ok(cx < bx, `${n} Spieler rel${rel}: rechte Karte nicht zur Tischmitte hin versetzt`);
    }
    // Karte bleibt in der eigenen Tischhälfte des Sitzes:
    if (side === 'left') assert.ok(cx < 50, `${n} Spieler rel${rel}: linke Karte über der Tischmitte`);
    if (side === 'right') assert.ok(cx > 50, `${n} Spieler rel${rel}: rechte Karte über der Tischmitte`);
  }
}
console.log('OK Layout: Karten-Zuordnung einheitlich – jede Karte auf der Mitten-Seite ihrer Box (3–6 Spieler)');
