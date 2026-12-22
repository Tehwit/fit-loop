// Bikefit core: colour-sticker detection, tracking, angle maths, cycle analysis, recommendations.
// Pure functions, no DOM. Shared by the page and the node tests.
const BF = (function () {
  'use strict';

  // ---------- colour ----------
  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d > 0) {
      if (mx === r) h = ((g - b) / d) % 6;
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60; if (h < 0) h += 360;
    }
    return { h, s: mx === 0 ? 0 : d / mx, v: mx };
  }

  // Average colour in a (2r+1)^2 window -> colour spec used for thresholding.
  function sampleColor(data, w, h, x, y, r) {
    r = r || 2;
    let R = 0, G = 0, B = 0, n = 0;
    for (let yy = Math.max(0, y - r); yy <= Math.min(h - 1, y + r); yy++)
      for (let xx = Math.max(0, x - r); xx <= Math.min(w - 1, x + r); xx++) {
        const i = (yy * w + xx) * 4; R += data[i]; G += data[i + 1]; B += data[i + 2]; n++;
      }
    const c = rgbToHsv(R / n, G / n, B / n);
    return { h: c.h, s: c.s, v: c.v, tol: 1 };
  }

  function hueDist(a, b) { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; }

  // tol scales all thresholds (0.5 strict .. 2 loose)
  function makeMatcher(spec) {
    const t = spec.tol || 1;
    const hTol = 16 * t;
    const sMin = Math.max(0.18, spec.s * (1 - 0.45 * t));
    const vMin = Math.max(0.15, spec.v * (1 - 0.55 * t));
    return function (r, g, b) {
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx / 255 < vMin) return false;
      const d = mx - mn;
      if (mx === 0 || d / mx < sMin) return false;
      let h;
      if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
      h *= 60; if (h < 0) h += 360;
      return hueDist(h, spec.h) <= hTol;
    };
  }

  // Connected components on the colour mask. Returns [{x,y,area}] sorted by area desc.
  function findBlobs(data, w, h, spec, opts) {
    opts = opts || {};
    const minArea = opts.minArea || 4, maxArea = opts.maxArea || (w * h) / 50;
    const match = makeMatcher(spec);
    const mask = new Uint8Array(w * h);
    for (let i = 0, p = 0; p < w * h; p++, i += 4) if (match(data[i], data[i + 1], data[i + 2])) mask[p] = 1;
    const blobs = [], stack = new Int32Array(w * h);
    for (let p = 0; p < w * h; p++) {
      if (mask[p] !== 1) continue;
      let sp = 0, area = 0, sx = 0, sy = 0;
      stack[sp++] = p; mask[p] = 2;
      while (sp) {
        const q = stack[--sp], qx = q % w, qy = (q - qx) / w;
        area++; sx += qx; sy += qy;
        if (qx > 0 && mask[q - 1] === 1) { mask[q - 1] = 2; stack[sp++] = q - 1; }
        if (qx < w - 1 && mask[q + 1] === 1) { mask[q + 1] = 2; stack[sp++] = q + 1; }
        if (qy > 0 && mask[q - w] === 1) { mask[q - w] = 2; stack[sp++] = q - w; }
        if (qy < h - 1 && mask[q + w] === 1) { mask[q + w] = 2; stack[sp++] = q + w; }
      }
      if (area >= minArea && area <= maxArea) blobs.push({ x: sx / area + 0.5, y: sy / area + 0.5, area });
    }
    blobs.sort((a, b) => b.area - a.area);
    return blobs.slice(0, 40);
  }

  // ---------- tracking ----------
  // labels: array of names. init: {name:[x,y]}. Returns tracker with step(blobs) -> {name:[x,y]|null}
  function createTracker(labels, init, w) {
    const st = {};
    labels.forEach(l => { st[l] = { p: init[l] ? init[l].slice() : null, v: [0, 0], miss: 0 }; });
    const base = w * 0.09;
    return {
      step(blobs) {
        const pairs = [];
        labels.forEach(l => {
          const s = st[l]; if (!s.p) return;
          const px = s.p[0] + s.v[0], py = s.p[1] + s.v[1];
          const lim = base * (1 + Math.min(s.miss, 4) * 0.5);
          blobs.forEach((b, bi) => {
            const d = Math.hypot(b.x - px, b.y - py);
            if (d <= lim) pairs.push([d, l, bi]);
          });
        });
        pairs.sort((a, b) => a[0] - b[0]);
        const usedL = {}, usedB = {}, out = {};
        for (const [, l, bi] of pairs) {
          if (usedL[l] || usedB[bi]) continue;
          usedL[l] = 1; usedB[bi] = 1;
          const s = st[l], b = blobs[bi];
          const nv = [b.x - s.p[0], b.y - s.p[1]];
          s.v = s.miss ? [0, 0] : [0.6 * nv[0] + 0.4 * s.v[0], 0.6 * nv[1] + 0.4 * s.v[1]];
          s.p = [b.x, b.y]; s.miss = 0; out[l] = [b.x, b.y];
        }
        labels.forEach(l => { if (!usedL[l]) { out[l] = null; st[l].miss++; st[l].v = [0, 0]; } });
        return out;
      }
    };
  }

  // Snap a tap to the nearest blob within r, else keep the tap.
  function snap(blobs, x, y, r) {
    let best = null, bd = r;
    blobs.forEach(b => { const d = Math.hypot(b.x - x, b.y - y); if (d < bd) { bd = d; best = b; } });
    return best ? [best.x, best.y] : [x, y];
  }

  // ---------- geometry ----------
  function angleAt(a, b, c) { // interior angle at b, degrees
    const v1x = a[0] - b[0], v1y = a[1] - b[1], v2x = c[0] - b[0], v2y = c[1] - b[1];
    const d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
    if (!d) return NaN;
    return Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / d))) * 180 / Math.PI;
  }
  function rotate(p, th) { const c = Math.cos(th), s = Math.sin(th); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c]; }
  function median(a) { const b = a.filter(Number.isFinite).sort((x, y) => x - y); if (!b.length) return NaN; const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }

  // Fill gaps (<= maxGap frames) by linear interpolation, then 3-tap smooth.
  function cleanSeries(frames, label, maxGap, smooth) {
    maxGap = maxGap || 4;
    const n = frames.length, out = new Array(n).fill(null);
    let last = -1;
    for (let i = 0; i < n; i++) {
      const p = frames[i].pts[label];
      if (!p) continue;
      out[i] = p.slice();
      if (last >= 0 && i - last > 1 && i - last - 1 <= maxGap) {
        const a = out[last];
        for (let k = last + 1; k < i; k++) { const t = (k - last) / (i - last); out[k] = [a[0] + (p[0] - a[0]) * t, a[1] + (p[1] - a[1]) * t]; }
      }
      last = i;
    }
    if (!smooth) return out;
    const sm = out.map((p, i) => {
      if (!p) return null;
      const q = [out[i - 1], p, out[i + 1]].filter(Boolean);
      return [q.reduce((s, v) => s + v[0], 0) / q.length, q.reduce((s, v) => s + v[1], 0) / q.length];
    });
    return sm;
  }

  // Peaks (local maxima) of a numeric series with nulls, min separation in frames.
  function findPeaks(sig, minSep) {
    const idx = [];
    for (let i = 1; i < sig.length - 1; i++) {
      const v = sig[i]; if (v == null) continue;
      let ok = true;
      for (let k = Math.max(0, i - minSep); k <= Math.min(sig.length - 1, i + minSep); k++)
        if (k !== i && sig[k] != null && (sig[k] > v || (sig[k] === v && k < i))) { ok = false; break; }
      if (ok) idx.push(i);
    }
    return idx;
  }

  // Dominant period (frames) via autocorrelation.
  function estimatePeriod(sig) {
    const vals = sig.filter(v => v != null); if (vals.length < 20) return null;
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const x = sig.map(v => (v == null ? 0 : v - mean));
    const n = x.length; let best = null, bestR = 0.2;
    const r0 = x.reduce((s, v) => s + v * v, 0) || 1;
    let prev = 1, falling = true;
    for (let lag = 4; lag < n / 2; lag++) {
      let r = 0; for (let i = 0; i + lag < n; i++) r += x[i] * x[i + lag];
      r = r / r0 * n / (n - lag);
      if (falling) { if (r > prev) falling = false; }
      else if (r > bestR && r >= prev) { bestR = r; best = lag; }
      else if (best && r < prev) break;
      prev = r;
    }
    return best;
  }

  // Resample irregular frames (from live playback) onto a uniform fps grid.
  function resample(frames, labels, fps) {
    if (frames.length < 2) return frames;
    const t0 = frames[0].t, t1 = frames[frames.length - 1].t, out = [];
    let j = 0;
    for (let tt = t0; tt <= t1 + 1e-6; tt += 1 / fps) {
      while (j + 1 < frames.length && frames[j + 1].t <= tt) j++;
      const a = frames[j], b = frames[Math.min(j + 1, frames.length - 1)];
      const pts = {};
      labels.forEach(l => {
        const pa = a.pts[l], pb = b.pts[l];
        if (pa && pb && b.t > a.t && b.t - a.t <= 0.12) { const u = (tt - a.t) / (b.t - a.t); pts[l] = [pa[0] + (pb[0] - pa[0]) * u, pa[1] + (pb[1] - pa[1]) * u]; }
        else if (pa && Math.abs(tt - a.t) <= 0.04) pts[l] = pa.slice();
        else if (pb && Math.abs(tt - b.t) <= 0.04) pts[l] = pb.slice();
        else pts[l] = null;
      });
      out.push({ t: tt, pts });
    }
    return out;
  }

  // ---------- targets ----------
  const TARGETS = {
    road_endurance: { name: 'Road – endurance', kneeExt: [140, 150], kneeFlex: [68, 78], hipMin: [45, 60], torso: [40, 55], shoulder: [80, 95], elbow: [150, 165], ankleRom: [15, 30], kops: [-20, 15] },
    road_performance: { name: 'Road – performance', kneeExt: [140, 150], kneeFlex: [66, 76], hipMin: [42, 55], torso: [30, 45], shoulder: [85, 95], elbow: [150, 165], ankleRom: [15, 30], kops: [-15, 15] },
    tt: { name: 'TT / Triathlon', tt: true,kneeExt: [140, 150], kneeFlex: [64, 75], hipMin: [40, 55], torso: [5, 20], shoulder: [80, 95], elbow: [90, 110], ankleRom: [15, 30], kops: [0, 40] },
  };
  const FRONT_TARGETS = { kneeTravel: [0, 15], kneeOffset: [-15, 15] };

  const SIDE_LABELS = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'foot'];
  const FRONT_LABELS = ['kneeL', 'footL', 'kneeR', 'footR'];
  const LABEL_TEXT = {
    shoulder: 'Shoulder', elbow: 'Elbow', wrist: 'Wrist', hip: 'Hip', knee: 'Knee', ankle: 'Ankle', foot: 'Foot (ball)',
    kneeL: 'Left knee', footL: 'Left foot', kneeR: 'Right knee', footR: 'Right foot',
  };

  const METRIC_INFO = {
    kneeExt: { name: 'Knee extension', unit: '°', hint: 'Knee angle at the bottom of the stroke' },
    kneeFlex: { name: 'Knee flexion', unit: '°', hint: 'Knee angle at the top of the stroke' },
    hipMin: { name: 'Hip angle (closed)', unit: '°', hint: 'Smallest torso-thigh angle, top of the stroke' },
    torso: { name: 'Torso angle', unit: '°', hint: 'Hip-to-shoulder line versus horizontal' },
    shoulder: { name: 'Shoulder angle', unit: '°', hint: 'Torso to upper arm' },
    elbow: { name: 'Elbow angle', unit: '°', hint: 'Upper arm to forearm' },
    ankleRom: { name: 'Ankle movement', unit: '°', hint: 'Range of ankle angle over one stroke' },
    kops: { name: 'Knee over pedal', unit: 'mm', hint: 'Knee ahead (+) or behind (−) the ball of the foot at 3 o\'clock' },
    kneeTravelL: { name: 'Left knee side travel', unit: 'mm', hint: 'How far the knee moves sideways over a stroke' },
    kneeTravelR: { name: 'Right knee side travel', unit: 'mm', hint: 'How far the knee moves sideways over a stroke' },
    kneeOffsetL: { name: 'Left knee over foot', unit: 'mm', hint: 'Knee inside (+) or outside (−) the foot line' },
    kneeOffsetR: { name: 'Right knee over foot', unit: 'mm', hint: 'Knee inside (+) or outside (−) the foot line' },
  };

  // ---------- analysis ----------
  // frames: [{t, pts:{label:[x,y]|null}}], calib: {tilt (rad), mmPerPx|null}
  function prep(frames, labels, calib) {
    const th = -(calib.tilt || 0);
    const rot = frames.map(f => { const pts = {}; labels.forEach(l => { pts[l] = f.pts[l] ? rotate(f.pts[l], th) : null; }); return { t: f.t, pts }; });
    const S = {}; labels.forEach(l => { S[l] = cleanSeries(rot, l); });
    return S;
  }

  function cyclesFrom(sig, fps) {
    const per = estimatePeriod(sig);
    if (!per) return { per: null, bounds: [] };
    const peaks = findPeaks(sig, Math.max(2, Math.round(per * 0.35)));
    const bounds = [];
    for (let i = 0; i + 1 < peaks.length; i++) {
      const len = peaks[i + 1] - peaks[i];
      if (len > per * 0.6 && len < per * 1.5) bounds.push([peaks[i], peaks[i + 1]]);
    }
    return { per, bounds, peaks, cadence: fps ? 60 * fps / per : null };
  }

  function analyzeSide(frames, calib, fps) {
    const S = prep(frames, SIDE_LABELS, calib);
    const n = frames.length;
    const has = (l, i) => S[l][i] != null;
    // facing direction
    const dxs = []; for (let i = 0; i < n; i++) if (has('shoulder', i) && has('hip', i)) dxs.push(S.shoulder[i][0] - S.hip[i][0]);
    const dir = median(dxs) >= 0 ? 1 : -1;
    const ang = { knee: [], hip: [], ankle: [], elbow: [], shoulder: [], torso: [] };
    for (let i = 0; i < n; i++) {
      const g = l => S[l][i];
      ang.knee.push(g('hip') && g('knee') && g('ankle') ? angleAt(g('hip'), g('knee'), g('ankle')) : null);
      ang.hip.push(g('shoulder') && g('hip') && g('knee') ? angleAt(g('shoulder'), g('hip'), g('knee')) : null);
      ang.ankle.push(g('knee') && g('ankle') && g('foot') ? angleAt(g('knee'), g('ankle'), g('foot')) : null);
      ang.elbow.push(g('shoulder') && g('elbow') && g('wrist') ? angleAt(g('shoulder'), g('elbow'), g('wrist')) : null);
      ang.shoulder.push(g('hip') && g('shoulder') && g('elbow') ? angleAt(g('hip'), g('shoulder'), g('elbow')) : null);
      ang.torso.push(g('hip') && g('shoulder') ? Math.atan2(-(g('shoulder')[1] - g('hip')[1]), dir * (g('shoulder')[0] - g('hip')[0])) * 180 / Math.PI : null);
    }
    const coverage = {};
    SIDE_LABELS.forEach(l => { coverage[l] = S[l].filter(Boolean).length / Math.max(1, n); });
    const res = { kind: 'side', dir, coverage, series: ang, frames: n, metrics: {}, warnings: [] };

    // Static (photo / very short clip)
    if (n < 20) {
      const v = k => median(ang[k]);
      res.static = true;
      res.metrics = { knee: v('knee'), hip: v('hip'), torso: v('torso'), shoulder: v('shoulder'), elbow: v('elbow') };
      res.warnings.push('Single photo: angles are for this crank position only. Pedal on video for full results.');
      return res;
    }
    const footSig = S.foot.map((p, i) => (p ? p[1] : (S.ankle[i] ? S.ankle[i][1] : null)));
    const cyc = cyclesFrom(footSig, fps);
    res.cadence = cyc.cadence; res.cycles = cyc.bounds.length; res.bdc = cyc.peaks || [];
    let bounds = cyc.bounds;
    if (bounds.length < 2) {
      res.warnings.push('Fewer than 2 full pedal strokes found. Record at least 10 seconds of steady pedalling.');
      if (!bounds.length) bounds = [[0, n - 1]];
    }
    const per = { kneeExt: [], kneeFlex: [], hipMin: [], ankleRom: [], kops: [], bdcFrame: [], kopsFrame: [] };
    bounds.forEach(([a, b]) => {
      const sl = k => ang[k].slice(a, b + 1).filter(Number.isFinite);
      const kn = sl('knee'), hp = sl('hip'), ak = sl('ankle');
      if (kn.length > 3) { per.kneeExt.push(Math.max(...kn)); per.kneeFlex.push(Math.min(...kn)); }
      if (hp.length > 3) per.hipMin.push(Math.min(...hp));
      if (ak.length > 3) per.ankleRom.push(Math.max(...ak) - Math.min(...ak));
      // 3 o'clock = most forward foot position in this cycle
      let bi = -1, bx = -Infinity;
      for (let i = a; i <= b; i++) { const f = S.foot[i]; if (f && dir * f[0] > bx) { bx = dir * f[0]; bi = i; } }
      if (bi >= 0 && S.knee[bi]) { per.kops.push(dir * (S.knee[bi][0] - S.foot[bi][0])); per.kopsFrame.push(bi); }
      // BDC frame for display = max knee angle
      let mi = -1, mv = -1; for (let i = a; i <= b; i++) if (Number.isFinite(ang.knee[i]) && ang.knee[i] > mv) { mv = ang.knee[i]; mi = i; }
      if (mi >= 0) per.bdcFrame.push(mi);
    });
    const m = res.metrics;
    m.kneeExt = median(per.kneeExt); m.kneeFlex = median(per.kneeFlex); m.hipMin = median(per.hipMin);
    m.ankleRom = median(per.ankleRom);
    m.torso = median(ang.torso); m.shoulder = median(ang.shoulder); m.elbow = median(ang.elbow);
    const kopsPx = median(per.kops);
    m.kops = calib.mmPerPx ? kopsPx * calib.mmPerPx : NaN;
    res.kopsPx = kopsPx;
    res.spread = { kneeExt: spread(per.kneeExt), hipMin: spread(per.hipMin) };
    res.showFrame = per.bdcFrame.length ? per.bdcFrame[Math.floor(per.bdcFrame.length / 2)] : 0;
    res.kopsFrame = per.kopsFrame.length ? per.kopsFrame[Math.floor(per.kopsFrame.length / 2)] : null;
    SIDE_LABELS.forEach(l => { if (coverage[l] < 0.6) res.warnings.push(`${LABEL_TEXT[l]} sticker was lost in ${Math.round((1 - coverage[l]) * 100)}% of frames.`); });
    if (!calib.mmPerPx) res.warnings.push('No scale set, so knee-over-pedal is not measured.');
    return res;
  }
  function spread(a) { const b = a.filter(Number.isFinite); return b.length > 1 ? Math.max(...b) - Math.min(...b) : 0; }

  function analyzeFront(frames, calib, fps) {
    const S = prep(frames, FRONT_LABELS, calib);
    const n = frames.length;
    const res = { kind: 'front', frames: n, metrics: {}, warnings: [], coverage: {} };
    FRONT_LABELS.forEach(l => { res.coverage[l] = S[l].filter(Boolean).length / Math.max(1, n); });
    const center = [];
    for (let i = 0; i < n; i++) if (S.footL[i] && S.footR[i]) center.push((S.footL[i][0] + S.footR[i][0]) / 2);
    const c = median(center);
    const k = calib.mmPerPx || NaN;
    if (!calib.mmPerPx) res.warnings.push('No scale set, so front-view values are shown in pixels.');
    const unit = calib.mmPerPx || 1;
    res.unitIsPx = !calib.mmPerPx;
    ['L', 'R'].forEach(side => {
      const kn = S['knee' + side], ft = S['foot' + side];
      const sig = kn.map(p => (p ? -p[1] : null)); // knee highest = peak
      const cyc = cyclesFrom(sig, fps);
      let bounds = cyc.bounds; if (bounds.length < 2) bounds = [[0, n - 1]];
      const travel = bounds.map(([a, b]) => { const xs = kn.slice(a, b + 1).filter(Boolean).map(p => p[0]); return xs.length > 3 ? Math.max(...xs) - Math.min(...xs) : NaN; });
      const offs = [];
      for (let i = 0; i < n; i++) if (kn[i] && ft[i] && Number.isFinite(c)) offs.push(Math.abs(ft[i][0] - c) - Math.abs(kn[i][0] - c));
      res.metrics['kneeTravel' + side] = median(travel) * unit;
      res.metrics['kneeOffset' + side] = median(offs) * unit;
      if (side === 'L') res.cadence = cyc.cadence;
    });
    FRONT_LABELS.forEach(l => { if (res.coverage[l] < 0.6) res.warnings.push(`${LABEL_TEXT[l]} sticker was lost in ${Math.round((1 - res.coverage[l]) * 100)}% of frames.`); });
    void k;
    return res;
  }

  // ---------- status + recommendation ----------
  function status(v, range) {
    if (!Number.isFinite(v) || !range) return 'na';
    const [lo, hi] = range, w = Math.max(2, (hi - lo) * 0.15);
    if (v >= lo && v <= hi) return 'ok';
    if (v >= lo - w && v <= hi + w) return 'near';
    return 'out';
  }
  function targetFor(key, t) {
    if (t[key]) return t[key];
    if (key.startsWith('kneeTravel')) return FRONT_TARGETS.kneeTravel;
    if (key.startsWith('kneeOffset')) return FRONT_TARGETS.kneeOffset;
    return null;
  }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const r5 = v => Math.round(v);

  // One change at a time, in fitting order. side/front: analysis results (either may be null).
  function recommend(side, front, t) {
    const later = [];
    const m = side ? side.metrics : {};
    const out = (k) => Number.isFinite(m[k]) && status(m[k], t[k]) !== 'ok';
    const mid = k => (t[k][0] + t[k][1]) / 2;
    const cands = [];

    if (side && !side.static) {
      if (out('kneeExt')) {
        const delta = (m.kneeExt < t.kneeExt[0] ? t.kneeExt[0] + 2 : t.kneeExt[1] - 2) - m.kneeExt;
        const mm = clamp(r5(Math.abs(delta) * 2.2), 2, 6);
        const up = delta > 0;
        cands.push({ key: 'kneeExt', part: 'Saddle height', title: `${up ? 'Raise' : 'Lower'} the saddle by ${mm} mm`,
          why: `Knee extension is ${m.kneeExt.toFixed(0)}°, target ${t.kneeExt[0]}–${t.kneeExt[1]}°. ${up ? 'The leg is too bent at the bottom of the stroke.' : 'The leg reaches too far at the bottom; watch for rocking hips or pointed toes.'}`,
          how: `Mark the seatpost first. About 1 mm of saddle height changes knee extension by roughly 0.4–0.5°. Steps are capped at 6 mm so the body can adapt.`, mm: up ? mm : -mm });
      }
      if (out('kops') && Number.isFinite(m.kops)) {
        const tgt = clamp(m.kops, t.kops[0] + 3, t.kops[1] - 3);
        const move = clamp(r5(m.kops - tgt), -10, 10); // knee too far forward (+) -> saddle back
        if (Math.abs(move) >= 2) cands.push({ key: 'kops', part: 'Saddle setback', title: `Move the saddle ${move > 0 ? 'back' : 'forward'} by ${Math.abs(move)} mm`,
          why: `The knee is ${Math.abs(m.kops).toFixed(0)} mm ${m.kops >= 0 ? 'ahead of' : 'behind'} the ball of the foot at 3 o'clock, target ${t.kops[0]} to +${t.kops[1]} mm.`,
          how: `Slide the saddle on its rails. Moving it back also raises it slightly along the seat tube, so lower it about ${Math.max(1, Math.round(Math.abs(move) / 3))} mm if you move it back, raise it the same if you move it forward.`, mm: move });
      }
      if (out('hipMin')) {
        const low = m.hipMin < t.hipMin[0];
        if (low) cands.push({ key: 'hipMin', part: 'Front end height', title: t.tt ? 'Raise the arm pads by 10 mm' : 'Raise the bars by 5 mm (one spacer)',
          why: `The hip closes to ${m.hipMin.toFixed(0)}° at the top of the stroke, target at least ${t.hipMin[0]}°. Too closed limits power and breathing.`,
          how: `Move one spacer from above the stem to below it${t.tt ? ', or add pad risers' : ''}. If the hip is still closed after the front end is comfortable, shorter cranks are the next option.` });
      }
      if (out('torso') && !(cands.length && cands[cands.length - 1].key === 'hipMin')) {
        const tooLow = m.torso < t.torso[0];
        cands.push({ key: 'torso', part: 'Front end height', title: tooLow ? `Raise the ${t.tt ? 'arm pads' : 'bars'} by 5 mm` : `Lower the ${t.tt ? 'arm pads' : 'bars'} by 5 mm`,
          why: `Torso angle is ${m.torso.toFixed(0)}°, target ${t.torso[0]}–${t.torso[1]}°.`,
          how: tooLow ? 'Move one 5 mm spacer below the stem.' : 'Only lower if the rider is comfortable and the hip angle stays in range. Move one 5 mm spacer above the stem.' });
      }
      if (out('shoulder')) {
        const long = m.shoulder > t.shoulder[1];
        cands.push({ key: 'shoulder', part: 'Reach', title: long ? `Shorten the reach by 10 mm` : `Lengthen the reach by 10 mm`,
          why: `Shoulder angle is ${m.shoulder.toFixed(0)}°, target ${t.shoulder[0]}–${t.shoulder[1]}°. ${long ? 'The rider is stretched.' : 'The rider is cramped.'}`,
          how: t.tt ? `Move the arm pads ${long ? 'back' : 'forward'} 10 mm, or adjust extension length.` : `Fit a stem 10 mm ${long ? 'shorter' : 'longer'}, or rotate the hoods slightly ${long ? 'up/back' : 'forward'} for a smaller test first.` });
      }
      if (out('elbow')) later.push({ key: 'elbow', text: m.elbow > t.elbow[1] ? 'Elbows are locked: cue a softer bend, or shorten reach if it persists.' : 'Elbows are very bent: check reach once the other items are settled.' });
      if (out('ankleRom')) later.push({ key: 'ankleRom', text: m.ankleRom > t.ankleRom[1] ? 'A lot of ankle movement: often linked to saddle height or cleat position.' : 'Very little ankle movement: fine if comfortable; check cleat fore-aft.' });
      if (out('kneeFlex') && !out('kneeExt')) later.push({ key: 'kneeFlex', text: `Knee closes to ${m.kneeFlex.toFixed(0)}° at the top. If the knee feels crowded, shorter cranks help.` });
    }
    if (front) {
      ['L', 'R'].forEach(s => {
        const tv = front.metrics['kneeTravel' + s], of = front.metrics['kneeOffset' + s];
        if (!front.unitIsPx && Number.isFinite(tv) && tv > FRONT_TARGETS.kneeTravel[1])
          later.push({ key: 'kneeTravel' + s, text: `${s === 'L' ? 'Left' : 'Right'} knee moves ${tv.toFixed(0)} mm sideways. Check cleat rotation, stance width, insoles or wedges after saddle height is set.` });
        if (!front.unitIsPx && Number.isFinite(of) && Math.abs(of) > FRONT_TARGETS.kneeOffset[1])
          later.push({ key: 'kneeOffset' + s, text: `${s === 'L' ? 'Left' : 'Right'} knee tracks ${Math.abs(of).toFixed(0)} mm ${of > 0 ? 'inside' : 'outside'} the foot. Consider cleat lateral position or a pedal spacer.` });
      });
    }
    const next = cands.shift() || null;
    const queued = cands.map(c => ({ key: c.key, text: `${c.part}: ${c.title.charAt(0).toLowerCase() + c.title.slice(1)}.` }));
    void mid;
    return { next, later: queued.concat(later) };
  }

  return { resample, rgbToHsv, sampleColor, makeMatcher, findBlobs, createTracker, snap, angleAt, rotate, median, cleanSeries, findPeaks, estimatePeriod,
    analyzeSide, analyzeFront, recommend, status, targetFor, TARGETS, FRONT_TARGETS, SIDE_LABELS, FRONT_LABELS, LABEL_TEXT, METRIC_INFO };
})();
if (typeof module !== 'undefined') module.exports = BF;
