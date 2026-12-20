// Offline examples. They go through the same interpreter as a live lesson and
// aren't substituted for a model response, even when the prompt matches one.
const box = { x: 150, y: 60, width: 900, height: 480 }

const solar = {
  x: 150, y: 60, width: 900, height: 480,
  title: 'Earth’s orbit and the seasons', space: true, duration: 24,
  parameter: 'Axial tilt (°)', min: 0, max: 45, value: 23.5,
  code: `// One turn starts at the December solstice. Not to scale.
const { PI, sin, cos, asin, sqrt, abs } = Math;
const a = progress * 2 * PI, tilt = value * PI / 180;
const x = 242 + 146*cos(a), y = 238 - 146*sin(a);
const gold = '#f08c00', ice = '#1971c2', muted = '#868e96';

// In the orbit view the north end of the axis always points right.
ellipse(242,238,146,146,'#868e9688',1.6);
for (let i = 0; i < 50; i++) {
  const angle = a - i * .016;
  circle(242+146*cos(angle),238-146*sin(angle),2-i*.035,ice);
}
for (const [m,tx,ty] of [['DEC',443,238],['MAR',242,36],['JUN',41,238],['SEP',242,440]]) {
  text(m,tx,ty,16,muted);
}
glow(242,238,72,'#ffec99');
circle(242,238,32,'#ffd43b');
ellipse(242,238,32,32,gold,2.5);
text('Sun',242,294,18,gold);
glow(x,y,36,'#a5d8ff');
sphere(x,y,17,'#4dabf7',PI-a);
line(x-25*sin(tilt),y+25*cos(tilt),x+25*sin(tilt),y-25*cos(tilt),'#1e1e1e',1.6);
circle(x+25*sin(tilt),y-25*cos(tilt),3,ice);
text('Earth',x,y<238 ? y+40 : y-41,17,ice);

// A section along the rays: only the component of tilt toward the Sun
// changes. The actual 3D axis keeps its direction throughout the year.
line(486,32,486,448,'#1e1e1e1a',1);
const angle = asin(sin(tilt)*cos(a));
const dx = sin(angle), dy = cos(angle);
const cx = 716, cy = 210, r = 80;
text('Sunlight at Earth',694,38,23);
for(let i=-2;i<=2;i++) {
  const yy = cy + i*31;
  arrow(523,yy,621,yy,'#f08c00aa',1.8);
  circle(527+(progress*12%1)*84,yy,2.6,gold);
}
glow(cx,cy,110,'#a5d8ff');
sphere(cx,cy,r,'#4dabf7',PI);
for (let i=-3; i<=3; i++) {
  const h = i*21, w = sqrt(r*r-h*h);
  line(cx+dx*h-dy*w,cy-dy*h-dx*w,cx+dx*h+dy*w,cy-dy*h+dx*w,'#ffffffaa',1.3);
}
for (let i=0; i<r; i++) {
  const h = sqrt(r*r-i*i);
  line(cx+i,cy-h,cx+i,cy+h,'#1e1e1e4d',1.3);
}
ellipse(cx,cy,r,r,'#1e1e1e',1.5);
line(cx-dy*r,cy-dx*r,cx+dy*r,cy+dx*r,gold,2,true);
line(cx-109*dx,cy+109*dy,cx+109*dx,cy-109*dy,'#1e1e1e',2);
text('N',cx+124*dx,cy-124*dy,17,ice);
text('S',cx-124*dx,cy+124*dy,17,ice);
const north = angle < 0, even = abs(angle) < .04;
text(even ? 'Equal light in both hemispheres' : (north ? 'North' : 'South')+' tilts toward the Sun',694,382,21,gold);
text(even ? 'Both get about 12 hours of daylight.' : 'Longer days, more direct sunlight.',694,417,18,muted);`,
}

const pendulum = {
  ...box,
  title: 'Pendulum and simple harmonic motion', space: false, duration: 16,
  parameter: 'Length (m)', min: 0.5, max: 3, value: 1.5,
  code: `// Small-angle model: θ(t) = θ₀ cos(√(g/L) t).
const { PI, sin, cos, sqrt, max, ceil } = Math;
const ink = '#1e1e1e', muted = '#868e96', gold = '#f08c00', pink = '#e03131';
const g = 9.81, L = value, w = sqrt(g / L), T = 2 * PI / w, A = 20 * PI / 180;
const angle = s => A * cos(w * max(0, s));

const px = 210, py = 58, len = L * 104;
const a = angle(t), bx = px + len * sin(a), by = py + len * cos(a);
rect(125, 46, 170, 10, '#868e96', 4);
line(px, py, px, py + len + 22, '#1e1e1e33', 1, true);
for (let i = 0; i <= 28; i++) {
  const s = -A + 2 * A * i / 28;
  circle(px + len * sin(s), py + len * cos(s), 1.5, '#868e9699');
}
['40', '30', '22', '16', '0c'].forEach((alpha, i) => {
  const s = angle(t - (i + 1) * 0.04);
  circle(px + len * sin(s), py + len * cos(s), 16 - i, '#e03131' + alpha);
});
line(px, py, bx, by, ink, 2.2);
circle(px, py, 5, ink);
glow(bx, by, 46, '#ffc9c9');
sphere(bx, by, 18, pink);
text('θ = ' + (a * 180 / PI).toFixed(1) + '°', px, 428, 20, pink);
text('L = ' + L.toFixed(2) + ' m   g = 9.81 m/s²', px, 456, 15, muted);

line(400, 28, 400, 452, '#1e1e1e1a', 1);
const gx = 470, gw = 390, gy = 210, amp = 96, win = 8;
const t0 = max(0, t - win), X = s => gx + (s - t0) / win * gw, Y = s => gy - angle(s) / A * amp;
text('Angle over time', gx, 40, 21, ink, 'left');
text('θ(t) = θ₀ cos(√(g/L) · t)', gx, 68, 15, muted, 'left');
for (const [v, label] of [[1, '+20°'], [0, '0°'], [-1, '−20°']]) {
  line(gx, gy - v * amp, gx + gw, gy - v * amp, v ? '#1e1e1e14' : '#1e1e1e40', 1, v !== 0);
  text(label, gx - 10, gy - v * amp, 13, muted, 'right');
}
line(gx, gy - amp - 14, gx, gy + amp + 14, '#1e1e1e40', 1);
for (let k = max(1, ceil(t0 / T)); k * T <= t0 + win; k++) {
  line(X(k * T), gy - amp - 8, X(k * T), gy + amp + 8, '#f08c0055', 1, true);
  text(k === 1 ? 'T' : k + 'T', X(k * T), gy + amp + 24, 13, gold);
}
text('time →', gx + gw, gy + amp + 46, 13, muted, 'right');
let prev = [X(t0), Y(t0)];
for (let i = 1; i <= 120; i++) {
  const s = t0 + (t - t0) * i / 120;
  line(prev[0], prev[1], X(s), Y(s), pink, 2.4);
  prev = [X(s), Y(s)];
}
glow(X(t), Y(t), 22, '#ffc9c9');
circle(X(t), Y(t), 5, pink);
text('Period T = 2π√(L/g) = ' + T.toFixed(2) + ' s', gx, 388, 19, gold, 'left');
text('Small swings are simple harmonic motion.', gx, 420, 15, ink, 'left');
text('A longer string swings slower; mass doesn’t matter.', gx, 444, 15, muted, 'left');`,
}

const pendulumEnergy = {
  ...box,
  title: 'Pendulum: forces and energy', space: false, duration: 8.51,
  parameter: 'Length (m)', min: 0.5, max: 3, value: 2,
  code: `// Three periods of a 2 m pendulum per loop. Energy trades between height and speed.
const { PI, sin, cos, sqrt, abs, min } = Math;
const ink = '#1e1e1e', blue = '#1971c2', red = '#e03131', green = '#2f9e44', orange = '#f08c00', grey = '#868e96', violet = '#7048e8';
const g = 9.81, L = value, w = sqrt(g / L), A = 0.5, T = 2 * PI / w;
const th = s => A * cos(w * s), om = s => -A * w * sin(w * s);
const px = 220, py = 60, len = 80 + L * 55;
const a = th(t), bx = px + len * sin(a), by = py + len * cos(a);

rect(120, 40, 200, 14, '#868e9655', 4, grey, 1.5);
for (let i = 0; i < 10; i++) line(128 + i * 20, 40, 140 + i * 20, 28, grey, 1.2);
line(px, py, px, py + len + 30, '#1e1e1e33', 1, true);
arc(px, py, 64, PI / 2, PI / 2 - a, violet, 2, '#7048e822');
if (abs(a) > 0.08) text('θ', px + 84 * cos(PI / 2 - a / 2), py + 84 * sin(PI / 2 - a / 2), 20, violet, null, true);

const trail = [];
for (let i = 0; i <= 30; i++) { const b = th(t - i * 0.02); trail.push(px + len * sin(b), py + len * cos(b)); }
path(trail, '#1971c255', 7, null, false, false, true);
line(px, py, bx, by, ink, 3);
circle(px, py, 6, ink);
sphere(bx, by, 22, blue, -2.4);
const v = om(t) * len * 0.35;
if (abs(v) > 6) { arrow(bx, by, bx + cos(a) * v, by - sin(a) * v, green, 3); text('v', bx + cos(a) * v * 1.25, by - sin(a) * v * 1.25 - 4, 18, green, null, true); }
arrow(bx, by + 26, bx, by + 74, red, 2.5);
text('mg', bx + 14, by + 58, 16, red, 'left');

const gx = 480, gw = 380, gy = 140, gh = 70, X = s => gx + gw * s / duration, Y = th2 => gy - gh * th2 / A;
text('Angle over time', gx, 52, 20, ink, 'left', true);
line(gx, gy, gx + gw + 10, gy, grey, 1);
line(gx, gy - gh - 14, gx, gy + gh + 14, grey, 1);
for (let s = 0; s <= duration; s++) line(X(s), gy - 4, X(s), gy + 4, grey, 1);
text('+θ', gx - 8, gy - gh, 14, grey, 'right');
text('−θ', gx - 8, gy + gh, 14, grey, 'right');
text('time (s)', gx + gw + 10, gy + 22, 14, grey, 'right');
const ghost = [], traced = [];
for (let i = 0; i <= 160; i++) {
  const s = duration * i / 160;
  ghost.push(X(s), Y(th(s)));
  if (s <= t) traced.push(X(s), Y(th(s)));
}
path(ghost, '#868e9666', 1.5, null, false, true, true);
traced.push(X(t), Y(a));
if (traced.length >= 4) path(traced, blue, 3, null, false, false, true);
line(X(t), gy - gh - 10, X(t), gy + gh + 10, '#1971c244', 1);
circle(X(t), Y(a), 6, blue, ink, 1.5);

const E = g * L * (1 - cos(A)), ke = 0.5 * (L * om(t)) ** 2, pe = g * L * (1 - cos(a));
const base = 420, hmax = 120;
text('Energy', gx, 262, 20, ink, 'left', true);
[['Kinetic', ke, green, '#b2f2bb'], ['Potential', pe, orange, '#ffec99'], ['Total', E, ink, '#1e1e1e22']].forEach(([name, e, c, fill], i) => {
  const x = gx + 20 + i * 120, h = hmax * min(1, e / E);
  rect(x, base - hmax, 70, hmax, null, 8, '#868e9655', 1);
  if (h > 1) rect(x, base - h, 70, h, fill, 8, c, 2);
  text(name, x + 35, base + 18, 16, c);
});
line(gx, base, gx + 360, base, grey, 1);

text('θ = ' + (a * 180 / PI).toFixed(1) + '°', 40, 420, 22, violet, 'left', true);
text('Period T = 2π√(L/g) = ' + T.toFixed(2) + ' s', 40, 452, 17, grey, 'left');
const phase = abs(a) / A;
const caption = phase > 0.92 ? 'Turning point: all potential energy' : phase < 0.15 ? 'Bottom: fastest, all kinetic' : 'Trading height for speed';
text(caption, 640, 462, 18, ink);`,
}

const bubbleSort = {
  ...box,
  title: 'Bubble sort, one comparison at a time', space: false, duration: 30,
  parameter: 'Bars', min: 5, max: 16, value: 10,
  code: `// A fixed seed shuffles 1..n, so every run with the same n is identical.
const { floor, round, min, max, sin, PI } = Math;
const ink = '#1e1e1e', muted = '#868e96', gold = '#f08c00', pink = '#e03131', green = '#2f9e44', idle = '#a5d8ff';
const n = round(value);
let seed = 20240607;
const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const start = [];
for (let i = 1; i <= n; i++) start.push(i);
for (let i = n - 1; i > 0; i--) {
  const j = floor(rand() * (i + 1));
  [start[i], start[j]] = [start[j], start[i]];
}

const steps = [], arr = start.slice();
let swaps = 0, passes = 0;
for (let p = 0; p < n - 1; p++) {
  let swapped = false;
  passes = p + 1;
  for (let i = 0; i < n - 1 - p; i++) {
    const swap = arr[i] > arr[i + 1];
    steps.push({ arr: arr.slice(), i, swap, pass: p, swaps });
    if (swap) {
      [arr[i], arr[i + 1]] = [arr[i + 1], arr[i]];
      swaps++;
      swapped = true;
    }
  }
  if (!swapped) break;
}

const per = min(0.9, duration * 0.85 / steps.length);
const k = floor(t / per), f = t / per - k;
const s = steps[k], cur = s ? s.arr : arr;
const moving = s && s.swap && f > 0.45;
const m0 = moving ? (f - 0.45) / 0.55 : 0, m = m0 * m0 * (3 - 2 * m0);
const slot = 720 / n, bw = slot * 0.68, base = 372, unit = 250 / n;
const xOf = i => 90 + slot * i + (slot - bw) / 2;

for (let j = 0; j < n; j++) {
  let pos = j, lift = 0, col = !s || j >= n - s.pass ? green : idle;
  if (s && (j === s.i || j === s.i + 1)) {
    col = moving ? pink : gold;
    if (moving) {
      pos = j === s.i ? j + m : j - m;
      lift = j === s.i ? sin(PI * m) * 30 : 0;
    }
  }
  const h = cur[j] * unit, x = xOf(pos), y = base - h - lift;
  if (col !== idle) glow(x + bw / 2, y + h / 2, bw, col + '22');
  rect(x, y, bw, h, col, 4);
  text(cur[j], x + bw / 2, y - 13, 15, ink);
}
line(70, base + 1, 830, base + 1, '#1e1e1e40', 1);

text(s ? 'Pass ' + (s.pass + 1) : 'Sorted', 90, 40, 22, ink, 'left');
text('Comparisons ' + min(k + 1, steps.length) + '   Swaps ' + (s ? s.swaps + (moving ? 1 : 0) : swaps), 90, 68, 15, muted, 'left');
[['Comparing', gold, 520], ['Swapping', pink, 636], ['In final place', green, 744]].forEach(([label, c, x]) => {
  rect(x, 33, 12, 12, c, 3);
  text(label, x + 18, 40, 14, muted, 'left');
});

if (s) {
  const a = cur[s.i], b = cur[s.i + 1];
  for (const j of [s.i, s.i + 1]) arrow(xOf(j) + bw / 2, base + 40, xOf(j) + bw / 2, base + 14, gold, 2);
  text(s.swap ? a + ' > ' + b + ', so they swap.' : a + ' < ' + b + ', already in order.', 450, 436, 19, s.swap ? pink : gold);
} else {
  text('Sorted in ' + passes + ' passes, ' + steps.length + ' comparisons and ' + swaps + ' swaps.', 450, 436, 19, green);
}
text('Each pass carries the largest unsorted value to the right end.', 450, 464, 15, muted);`,
}

const projectile = {
  ...box,
  title: 'Projectile motion', space: false, duration: 7,
  parameter: 'Launch angle (°)', min: 10, max: 80, value: 45,
  code: `// No air resistance. The flight plays over 4.5 s, then the result holds.
const { PI, sin, cos, min } = Math;
const ink = '#1e1e1e', muted = '#868e96', gold = '#f08c00', pink = '#e03131', ice = '#1971c2';
const g = 9.81, v0 = 22, th = value * PI / 180;
const vx = v0 * cos(th), vy0 = v0 * sin(th);
const T = 2 * vy0 / g, R = vx * T, H = vy0 * vy0 / (2 * g), tp = vy0 / g;
const ox = 70, oy = 408, k = 14.5;
const X = m => ox + m * k, Y = m => oy - m * k;
const at = s => [X(vx * s), Y(vy0 * s - g * s * s / 2)];
const s = T * min(1, t / 4.5);

rect(0, oy, 900, 72, '#b2f2bb66');
line(0, oy, 900, oy, '#2f9e44', 1.5);
for (let m = 0; m <= 50; m += 10) {
  line(X(m), oy, X(m), oy + 7, '#2f9e44', 1.5);
  text(m + ' m', X(m), oy + 20, 12, muted);
}
for (let i = 1; i < 40; i++) {
  const [x, y] = at(T * i / 40);
  circle(x, y, 1.3, '#1e1e1e40');
}
line(ox, oy, ox + 34 * cos(th), oy - 34 * sin(th), '#868e96', 9);
circle(ox, oy, 11, ink);
for (let i = 0; i <= 12; i++) circle(ox + 54 * cos(th * i / 12), oy - 54 * sin(th * i / 12), 1.4, muted);
text('θ = ' + value.toFixed(0) + '°', ox + 64, oy - 16, 15, muted, 'left');

let prev = at(0);
for (let i = 1; i <= 60; i++) {
  const p = at(s * i / 60);
  line(prev[0], prev[1], p[0], p[1], gold, 2.5);
  prev = p;
}
if (s >= tp) {
  const [x, y] = at(tp);
  line(x, y, x, oy, '#f08c0088', 1.2, true);
  circle(x, y, 4, gold);
  text('Peak ' + H.toFixed(1) + ' m', x, y - 22, 16, gold);
}
const [bx, by] = at(s);
if (s < T) {
  const vy = vy0 - g * s, sc = 3.2;
  arrow(bx, by, bx + vx * sc, by, ice, 2.2);
  arrow(bx, by, bx, by - vy * sc, pink, 2.2);
  arrow(bx, by, bx + vx * sc, by - vy * sc, ink, 2.4);
  if (by < oy - 50) {
    text('vx', bx + vx * sc + 16, by, 14, ice);
    text('vy', bx - 16, by - vy * sc, 14, pink);
  }
} else {
  arrow(X(R / 2), oy + 42, X(0), oy + 42, ice, 1.6);
  arrow(X(R / 2), oy + 42, X(R), oy + 42, ice, 1.6);
  text('Range ' + R.toFixed(1) + ' m', X(R / 2), oy + 60, 15, ice);
}
glow(bx, by, 30, '#ffc9c9');
sphere(bx, by, 10, pink);

text('v₀ = 22 m/s at ' + value.toFixed(0) + '°', 870, 36, 19, ink, 'right');
text('Flight time ' + T.toFixed(2) + ' s', 870, 62, 15, muted, 'right');
text('Horizontal velocity (vx) never changes.', 870, 96, 15, ice, 'right');
text('Gravity only shrinks and flips vy.', 870, 118, 15, pink, 'right');
text('45° gives the longest range.', 870, 140, 15, muted, 'right');`,
}

const waves = {
  ...box,
  title: 'Two-source wave interference', space: false, duration: 12,
  parameter: 'Separation (λ)', min: 0.5, max: 4, value: 2,
  code: `// Each dot is the sum of both waves at that point, right now.
const { PI, sqrt, cos, abs, round, min, max } = Math;
const ink = '#1e1e1e', muted = '#868e96', gold = '#f08c00';
const lam = 40, kk = 2 * PI / lam, period = 1.5, wt = 2 * PI * t / period;
const sx = 90, cy = 222, d = value * lam, sources = [cy - d / 2, cy + d / 2];
const hex = a => ('0' + round(max(0, min(1, a)) * 255).toString(16)).slice(-2);

for (const sy of sources) {
  for (let m = 0; m < 11; m++) {
    const r = (m + (t / period) % 1) * lam;
    ellipse(sx, sy, r, r, '#1971c2' + hex(0.3 * (1 - r / 460)), 1);
  }
}
for (let x = 118; x <= 794; x += 26) {
  for (let y = 40; y <= 404; y += 26) {
    const r1 = sqrt((x - sx) ** 2 + (y - sources[0]) ** 2), r2 = sqrt((x - sx) ** 2 + (y - sources[1]) ** 2);
    const v = (cos(kk * r1 - wt) + cos(kk * r2 - wt)) / 2;
    circle(x, y, 1.2 + 5 * abs(v), (v > 0 ? '#1971c2' : '#e03131') + hex(0.25 + 0.75 * abs(v)));
  }
}

const xs = 822;
line(xs, 40, xs, 404, '#1e1e1e40', 1);
text('Intensity', xs + 30, 18, 13, muted);
let prev;
for (let y = 40; y <= 404; y += 7) {
  const dr = sqrt((xs - sx) ** 2 + (y - sources[0]) ** 2) - sqrt((xs - sx) ** 2 + (y - sources[1]) ** 2);
  const p = [xs + 54 * cos(kk * dr / 2) ** 2, y];
  if (prev) line(prev[0], prev[1], p[0], p[1], gold, 2);
  prev = p;
}

sources.forEach((sy, i) => {
  glow(sx, sy, 26, '#ffec99');
  circle(sx, sy, 5 + abs(cos(wt)), gold);
  text(i ? 'S₂' : 'S₁', sx - 30, sy, 15, gold);
});
line(sx - 48, sources[0], sx - 48, sources[1], '#f08c0088', 1.2);
text('d = ' + value.toFixed(1) + 'λ', sx - 48, sources[1] + 22, 14, gold);

text('Quiet lanes: a crest meets a trough and they cancel (destructive).', 450, 438, 16, ink);
text('Bright lanes: crests add up (constructive). Wider separation, more lanes.', 450, 462, 15, muted);`,
}

const unitCircle = {
  ...box,
  title: 'From the unit circle to a sine wave', space: false, duration: 20,
  parameter: 'Frequency (Hz)', min: 0.1, max: 1, value: 0.25,
  code: `// The newest point of the wave is at the left, next to the circle.
const { PI, sin, cos } = Math;
const ink = '#1e1e1e', muted = '#868e96', gold = '#f08c00', pink = '#e03131', ice = '#1971c2';
const f = value, wave = s => 2 * PI * f * s, th = wave(t);
const cx = 190, cy = 222, R = 120, gx = 400, gw = 460, win = 6;
const X = s => gx + (t - s) / win * gw;
const px = cx + R * cos(th), py = cy - R * sin(th);

line(cx - R - 20, cy, cx + R + 20, cy, '#1e1e1e30', 1);
line(cx, cy - R - 20, cx, cy + R + 20, '#1e1e1e30', 1);
ellipse(cx, cy, R, R, '#868e96', 1.6);
const turn = th % (2 * PI);
for (let i = 0; i <= 18; i++) circle(cx + 30 * cos(turn * i / 18), cy - 30 * sin(turn * i / 18), 1.3, gold);
line(cx, cy, px, py, ink, 1.8);
line(cx, cy, px, cy, ice, 3.2);
line(px, cy, px, py, pink, 3.2);
line(px, py, gx, py, '#e0313188', 1.2, true);

for (const [v, label] of [[1, '+1'], [0, '0'], [-1, '−1']]) {
  line(gx, cy - v * R, gx + gw, cy - v * R, v ? '#1e1e1e14' : '#1e1e1e40', 1, v !== 0);
  text(label, gx + gw + 10, cy - v * R, 13, muted, 'left');
}
line(gx, cy - R - 14, gx, cy + R + 14, '#1e1e1e40', 1);
for (let j = 1; j < win; j++) line(gx + j / win * gw, cy - 4, gx + j / win * gw, cy + 4, '#1e1e1e40', 1);
text('now', gx, cy + R + 30, 13, muted);
text('6 s ago', gx + gw, cy + R + 30, 13, muted, 'right');
for (const [fn, c, w] of [[cos, '#1971c2aa', 1.6], [sin, pink, 2.6]]) {
  let prev;
  for (let i = 0; i <= 150; i++) {
    const s = t - win * i / 150;
    if (s < 0) break;
    const p = [X(s), cy - R * fn(wave(s))];
    if (prev) line(prev[0], prev[1], p[0], p[1], c, w);
    prev = p;
  }
}
glow(gx, py, 20, '#ffc9c9');
circle(gx, py, 5, pink);
glow(px, py, 22, '#ffec99');
circle(px, py, 7, gold);

text('θ = ' + (turn * 180 / PI).toFixed(0) + '°', cx, 384, 19, gold);
text('sin θ = ' + sin(th).toFixed(2), cx - 64, 414, 16, pink);
text('cos θ = ' + cos(th).toFixed(2), cx + 64, 414, 16, ice);
text('Height of the point traces a wave', gx, 40, 21, ink, 'left');
text('sin θ', gx, 68, 15, pink, 'left');
text('cos θ (a quarter turn ahead)', gx + 50, 68, 15, ice, 'left');
text('One turn of the circle draws one full wave.', gx, 404, 16, ink, 'left');
text('Frequency ' + f.toFixed(2) + ' Hz = turns per second. Period ' + (1 / f).toFixed(1) + ' s.', gx, 430, 15, muted, 'left');`,
}

export const lessons = {
  'solar system': solar,
  pendulum,
  'pendulum energy': pendulumEnergy,
  'bubble sort': bubbleSort,
  projectile,
  'wave interference': waves,
  'unit circle': unitCircle,
}

export const demoLabel = (name: string) => name[0].toUpperCase() + name.slice(1)
export const demoSlug = (name: string) => name.toLowerCase().replaceAll(' ', '-')
