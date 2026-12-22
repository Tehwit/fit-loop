const BF = require('./core.js');
const W = 480, H = 270, FPS = 30;
let fails = 0;
const check = (name, got, exp, tol) => {
  const ok = Math.abs(got - exp) <= tol;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: got ${got.toFixed(2)} expected ${exp.toFixed(2)} ±${tol}`);
};

function ik(hip, foot, L1, L2, dir) {
  const dx = foot[0] - hip[0], dy = foot[1] - hip[1], d = Math.min(Math.hypot(dx, dy), L1 + L2 - 0.01);
  const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  const ux = dx / d, uy = dy / d;
  const px = hip[0] + a * ux, py = hip[1] + a * uy;
  // knee forward (dir) of the hip-ankle line
  const k1 = [px - h * uy, py + h * ux], k2 = [px + h * uy, py - h * ux];
  return (k1[0] - k2[0]) * dir > 0 ? k1 : k2;
}

function pose(t, dir, cad) {
  const bb = [240 + dir * 30, 205], R = 30;
  const th = 2 * Math.PI * cad / 60 * t;
  const pedal = [bb[0] + dir * R * Math.cos(th), bb[1] + R * Math.sin(th)];
  const foot = [pedal[0] + dir * 4, pedal[1] - 3];
  const ankle = [pedal[0] - dir * 16 + dir * 3 * Math.sin(th), pedal[1] - 12];
  const hip = [240 - dir * 45, 110];
  const knee = ik(hip, ankle, 72, 66, dir);
  const shoulder = [240 + dir * 35, 65 + 1.5 * Math.sin(th * 2)];
  const elbow = [shoulder[0] + dir * 22, shoulder[1] + 32];
  const wrist = [elbow[0] + dir * 30, elbow[1] + 12];
  return { shoulder, elbow, wrist, hip, knee, ankle, foot };
}

function render(p, seed, extra) {
  const d = new Uint8ClampedArray(W * H * 4);
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let i = 0; i < W * H; i++) { const g = 150 + rnd() * 40; d[i * 4] = g; d[i * 4 + 1] = g - 5; d[i * 4 + 2] = g + 5; d[i * 4 + 3] = 255; }
  const disc = (x, y, r, c) => { for (let yy = Math.floor(y - r); yy <= y + r; yy++) for (let xx = Math.floor(x - r); xx <= x + r; xx++) {
    if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; if (Math.hypot(xx + 0.5 - x, yy + 0.5 - y) > r) continue;
    const i = (yy * W + xx) * 4; d[i] = c[0] + rnd() * 10; d[i + 1] = c[1] + rnd() * 10; d[i + 2] = c[2] + rnd() * 10; } };
  // dark rider body blobs
  disc(p.hip[0], p.hip[1], 14, [30, 30, 35]); disc(p.knee[0], p.knee[1], 9, [30, 30, 35]); disc(p.shoulder[0], p.shoulder[1], 12, [30, 30, 35]);
  // distractor: an orange bottle and a dull green poster
  disc(60, 60, 10, [240, 120, 20]); disc(420, 40, 14, [90, 130, 90]);
  Object.values(p).forEach(q => disc(q[0], q[1], 4, [40, 230, 60]));
  if (extra) extra(disc);
  return d;
}

function runSide(dir, cad, mmPerPx, tilt) {
  const frames = [];
  let tracker = null;
  const N = FPS * 10;
  const spec0 = (() => { const p = pose(0, dir, cad); const img = render(p, 1); return BF.sampleColor(img, W, H, Math.round(p.knee[0]), Math.round(p.knee[1]), 1); })();
  const truth = { knee: [], hip: [], torso: [] };
  for (let f = 0; f < N; f++) {
    const t = f / FPS;
    let p = pose(t, dir, cad);
    if (tilt) { // camera rolled: rotate scene about origin
      const q = {}; Object.keys(p).forEach(k => q[k] = BF.rotate(p[k], tilt)); p = q;
    }
    const img = render(p, f + 7);
    const blobs = BF.findBlobs(img, W, H, spec0, { minArea: 6 });
    if (!tracker) {
      const init = {}; BF.SIDE_LABELS.forEach(l => init[l] = BF.snap(blobs, p[l][0] + 2, p[l][1] - 2, 12));
      tracker = BF.createTracker(BF.SIDE_LABELS, init, W);
    }
    frames.push({ t, pts: tracker.step(blobs) });
    const tp = pose(t, dir, cad);
    truth.knee.push(BF.angleAt(tp.hip, tp.knee, tp.ankle));
    truth.hip.push(BF.angleAt(tp.shoulder, tp.hip, tp.knee));
    truth.torso.push(Math.atan2(-(tp.shoulder[1] - tp.hip[1]), dir * (tp.shoulder[0] - tp.hip[0])) * 180 / Math.PI);
  }
  const res = BF.analyzeSide(frames, { tilt: tilt || 0, mmPerPx }, FPS);
  return { res, truth };
}

console.log('--- side view, rider facing right, 90 rpm');
let { res, truth } = runSide(1, 90, 2.5, 0);
check('cadence', res.cadence, 90, 3);
check('knee extension', res.metrics.kneeExt, Math.max(...truth.knee), 2);
check('knee flexion', res.metrics.kneeFlex, Math.min(...truth.knee), 2);
check('hip closed', res.metrics.hipMin, Math.min(...truth.hip), 2);
check('torso', res.metrics.torso, BF.median(truth.torso), 1.5);
console.log('dir', res.dir, 'cycles', res.cycles, 'kops mm', res.metrics.kops.toFixed(1), 'warnings', res.warnings);

console.log('--- facing left, 75 rpm, camera tilted 4°');
({ res, truth } = runSide(-1, 75, 2.5, 4 * Math.PI / 180));
check('cadence', res.cadence, 75, 3);
check('knee extension', res.metrics.kneeExt, Math.max(...truth.knee), 2);
check('torso (tilt corrected)', res.metrics.torso, BF.median(truth.torso), 1.5);
console.log('dir', res.dir, 'warnings', res.warnings);

console.log('--- recommendation');
const rec = BF.recommend(res, null, BF.TARGETS.road_endurance);
console.log(JSON.stringify(rec, null, 1));

// photo mode
const p = pose(0.3, 1, 90), img = render(p, 3);
const spec = BF.sampleColor(img, W, H, Math.round(p.hip[0]), Math.round(p.hip[1]), 1);
const blobs = BF.findBlobs(img, W, H, spec, { minArea: 6 });
console.log('--- photo: blobs found', blobs.length, '(expect 7)');
if (blobs.length !== 7) fails++;

console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
process.exit(fails ? 1 : 0);
