/* Core: RNG, cap constants, pure 2K-scale (60-99) valuation, lineup & rotation math. */
import { isOut, effMul } from './injury.js';

export const CAP = {
  cap: 164961000,
  tax: 200428000,
  apron1: 209428000,
  apron2: 221686000,
  floor: 148465000,
  mle: 15044000,
  bae: 5477000,
  room: 9366000,
  min: 1272870,
  max: 58617000,
};

// ---------- RNG (mulberry32) ----------
let S = 123456789;
export const RNG = {
  seed(s) { S = (s >>> 0) || 1; },
  get state() { return S; },
  set state(v) { S = v >>> 0; },
  next() {
    S = (S + 0x6D2B79F5) >>> 0;
    let t = S;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  },
  int(n) { return Math.floor(RNG.next() * n); },
  range(a, b) { return a + RNG.next() * (b - a); },
  gauss() {
    let u = 0; let v = 0;
    while (u === 0) u = RNG.next();
    while (v === 0) v = RNG.next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  },
  chance(p) { return RNG.next() < p; },
  pick(arr) { return arr[Math.floor(RNG.next() * arr.length)]; },
  shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(RNG.next() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  },
};

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
export const round = Math.round;

export function fmtM(n) {
  if (n == null || !Number.isFinite(n)) return '-';
  const s = n < 0 ? '-' : '';
  const v = Math.abs(n);
  if (v >= 1e6) return `${s}$${(v / 1e6).toFixed(v >= 1e7 ? 1 : 2)}M`;
  if (v >= 1e3) return `${s}$${(v / 1e3).toFixed(0)}K`;
  return `${s}$${Math.round(v)}`;
}

// ---------- salary model (native 2K scale) ----------
// 97 = supermax, 88 = max All-NBA, 81 = $27M starter, 75 = MLE, 68 = minimum.
export const SAL_ANCHORS = [
  [68, 1272870], [70, 4200000], [72, 8000000], [75, 14000000],
  [78, 20000000], [81, 27000000], [84, 35000000], [88, 44000000],
  [93, 52000000], [97, 58617000],
];

export function marketSalary(ovr) {
  const o = clamp(ovr == null ? 74 : ovr, 65, 99);
  if (o <= SAL_ANCHORS[0][0]) return CAP.min;
  for (let i = 1; i < SAL_ANCHORS.length; i++) {
    const [o1, s1] = SAL_ANCHORS[i - 1];
    const [o2, s2] = SAL_ANCHORS[i];
    if (o <= o2) return Math.round(s1 + (s2 - s1) * ((o - o1) / (o2 - o1)));
  }
  return CAP.max;
}

// ---------- valuation (native 2K scale) ----------
export function ageFactor(age) {
  if (age <= 19) return 1.18;
  if (age <= 21) return 1.2;
  if (age <= 23) return 1.12;
  if (age <= 25) return 1.05;
  if (age <= 28) return 1.0;
  if (age <= 30) return 0.9;
  if (age <= 32) return 0.74;
  if (age <= 34) return 0.55;
  if (age <= 36) return 0.36;
  return 0.2;
}

// Trade value in points: franchise star (94-97) ~ 5000-11000, All-Star (87-90) ~ 1500-3000,
// solid starter (80) ~ 500, rotation player (75) ~ 170.
export function tradeValue(p) {
  const ovr = p.ovr || 72;
  const talent = 110 * Math.exp((ovr - 76) / 4.75);
  const potGap = Math.max(0, (p.pot || ovr) - ovr);
  const youth = Math.max(0, 26 - (p.age || 26)) * (potGap > 0 ? 22 : 5);
  const salary = p.salary || 0;
  const mkt = marketSalary(ovr);
  const surplus = (mkt - salary) / 5.5e5;
  const contractPen = salary > mkt * 1.6 ? -0.28 : 0;
  let v = (talent + potGap * 44 + youth) * ageFactor(p.age || 26)
    * (1 + clamp(surplus / 26, -0.35, 0.45)) * (1 + contractPen);
  if (p.injuryHistory) v *= clamp(1 - Math.min(0.12, p.injuryHistory * 0.03), 0.88, 1);
  if (p.lastPermDamage) v *= 0.96;
  if (p.noTrade) v *= 0.92;
  if (p.tradeRequest) v *= 0.85;
  if (p.injDays > 40) v *= 0.75;
  return Math.max(20, v);
}

// Draft pick value by slot (1..60):
// - Round 1: steep lottery curve (#1 ~ 9660, #5 ~ 6345, #14 ~ 2547, #28 ~ 760)
//   plus far-out unprotected 1st-round premium ("越远越高" — future volatility & aging upside).
// - Round 2: realistic modest value (150-490).
export function pickValue(slot, yearOffset = 0, opts = {}) {
  const s = clamp(slot, 1, 60);
  const y = Math.max(0, yearOffset || 0);
  if (s <= 30) {
    const raw = 9400 * Math.exp(-(s - 1) / 9.2) + 260;
    const farMul = y <= 0
      ? 1
      : opts.protectedHeavy
        ? 1 + 0.03 * Math.min(y, 5)
        : 1 + 0.095 * Math.min(y, 5);
    return raw * farMul;
  }
  const raw2 = 420 * Math.exp(-(s - 31) / 18) + 70;
  return raw2 / (1 + 0.04 * Math.min(y, 5));
}

// ---------- roster helpers ----------
export function rosterOf(teamAbbr, players) {
  return players.filter((p) => p.team === teamAbbr && !p.retired);
}

export function payrollOf(teamAbbr, players, state) {
  const base = rosterOf(teamAbbr, players).reduce((a, p) => a + (p.salary || 0), 0);
  const dead = state && state.teams && state.teams[teamAbbr] && state.teams[teamAbbr].dead;
  const buyoutPay = dead ? dead.reduce((a, d) => a + (d.amount || 0), 0) : 0;
  return base + buyoutPay;
}

export function capRoom(teamAbbr, players, state) {
  return CAP.cap - payrollOf(teamAbbr, players, state);
}

export function taxRoom(teamAbbr, players, state) {
  return CAP.tax - payrollOf(teamAbbr, players, state);
}

// Suggested workload ceiling (native 2K stamina ~75-97, league avg ~83.5).
export function capacityOf(p) {
  const sta = p.sta != null ? p.sta : 82;
  const age = p.age || 26;
  return clamp(33 + (sta - 84) * 0.35 - Math.max(0, age - 29) * 0.9, 16, 38);
}

const MIN_CURVE = [35, 34, 32, 31, 29, 22, 18, 15, 11, 8, 5, 3, 1, 0, 0];
export function expectedMinutes(p, roster) {
  const ranked = roster.filter((x) => !x.retired).sort((a, b) => (b.ovr || 0) - (a.ovr || 0));
  const i = ranked.findIndex((x) => x.id === p.id);
  if (i < 0) return 0;
  return MIN_CURVE[Math.min(i, MIN_CURVE.length - 1)];
}

// Expected usage on 2K scale (avg ins ~68.5, three ~75, mid ~74.6, handle ~72, pass ~68 -> avg off ~71.7).
export function expectedUsage(p) {
  const off = 0.34 * (p.ins || 68) + 0.34 * (p.three || 74) + 0.18 * (p.mid || 74)
    + 0.07 * (p.handle || 70) + 0.07 * (p.pass || 68);
  return clamp((off - 56) * 0.0085, 0.02, 0.33);
}

// ---------- minutes rotation ----------
export function rotation(players, tactics, opts) {
  const o = opts || {};
  const available = players.filter((p) => !p.retired && !isOut(p)
    && !p.restNextGame && !(o.playoffs && p.noPlayoffs));
  const manual = o.manual || {};
  const entries = available.filter((p) => (manual[p.id] || 0) > 0).map((p) => [p, manual[p.id]]);
  const banged = (p) => (p.injDays > 0 && !isOut(p) ? 0.8 : 1);
  if (entries.length >= 5) {
    const sum = entries.reduce((a, x) => a + x[1] * banged(x[0]), 0);
    const scale = sum > 0 ? 240 / sum : 1;
    const mins = new Map();
    entries.forEach(([p, m]) => mins.set(p, clamp(m * banged(p) * scale, 0, 44)));
    return mins;
  }
  const score = (p) => (p.ovr || 72) + (p.pot > p.ovr ? Math.min(3, (p.pot - p.ovr) * 0.22) : 0);
  const ranked = available.slice().sort((a, b) => score(b) - score(a)).slice(0, 12);
  const base = [0.148, 0.140, 0.131, 0.122, 0.111, 0.080, 0.068, 0.056, 0.044, 0.032, 0.023, 0.015];
  const sh = base.slice(0, ranked.length);
  const tot = sh.reduce((a, b) => a + b, 0) || 1;
  const mins = new Map();
  ranked.forEach((p, i) => mins.set(p, (240 * sh[i]) / tot * banged(p)));
  for (let g = 0; g < 24; g++) {
    const over = [...mins.entries()].filter(([, m]) => m > 37.5);
    if (!over.length) break;
    let spare = 0;
    over.forEach(([p, m]) => { spare += m - 37.5; mins.set(p, 37.5); });
    const under = [...mins.entries()].filter(([, m]) => m < 37.4).sort((a, b) => a[1] - b[1]);
    if (!under.length) break;
    const each = spare / under.length;
    under.forEach(([p, m]) => mins.set(p, m + each));
  }
  return mins;
}

// ---------- positions ----------
export const POS_LIST = ['PG', 'SG', 'SF', 'PF', 'C'];
export const POS_IDX = { PG: 1, SG: 2, SF: 3, PF: 4, C: 5 };
export const POS_PEN = [1, 0.93, 0.85, 0.76];

export function effOvr(p) {
  return (p && p.ovr ? p.ovr : 72) * effMul(p);
}

export function posFactor(p, pos) {
  const nat = POS_IDX[p && p.pos] || 3;
  const want = POS_IDX[pos] || 3;
  return POS_PEN[Math.min(3, Math.abs(nat - want))];
}

export function ovrAt(p, pos) {
  return effOvr(p) * posFactor(p, pos);
}

export function posLabel(p) {
  const nat = POS_IDX[p && p.pos] || 3;
  return { pos: p.pos, can: POS_LIST.filter((x) => Math.abs(POS_IDX[x] - nat) <= 1 && x !== p.pos) };
}

export function bestFive(players, weightFn) {
  const pool = players.filter((p) => p && !p.retired);
  if (!pool.length) return [];
  const w = weightFn || (() => 0);
  const val = (p, pos) => ovrAt(p, pos) + w(p);
  const chosen = {};
  const used = new Set();

  for (const pos of POS_LIST) {
    let best = null; let bestV = -1e9;
    for (const p of pool) {
      if (used.has(p.id) || p.pos !== pos) continue;
      const v = val(p, pos);
      if (v > bestV) { bestV = v; best = p; }
    }
    if (best) { chosen[pos] = best; used.add(best.id); }
  }
  for (const pos of POS_LIST) {
    if (chosen[pos]) continue;
    let best = null; let bestV = -1e9;
    for (const p of pool) {
      if (used.has(p.id)) continue;
      const v = val(p, pos);
      if (v > bestV) { bestV = v; best = p; }
    }
    if (best) { chosen[pos] = best; used.add(best.id); }
  }
  return POS_LIST.map((pos) => chosen[pos]).filter(Boolean);
}

export function lineupRating(five, tactics) {
  const w = (k, def = 72) => mean(five.map((p) => (p[k] != null ? p[k] : def)));
  const off = 0.30 * w('ins', 69) + 0.26 * w('three', 75) + 0.16 * w('pass', 68)
    + 0.14 * w('handle', 70) + 0.14 * w('oiq', 70);
  const def = 0.30 * w('pdef', 65) + 0.28 * w('idef', 62) + 0.26 * w('diq', 66) + 0.16 * w('str', 68);
  const reb = 0.55 * w('reb', 62) + 0.25 * w('str', 68) + 0.20 * w('idef', 62);
  const t = tactics || {};
  const cOff = t.coachOff || 1;
  const cDef = t.coachDef || 1;
  const small = five.length > 0 && !five.some((p) => p.pos === 'C');
  const k = small ? 0.94 : 1;
  return {
    off: off * (1 + (t.threeBias || 0) * 0.04) * k * cOff,
    def: def * k * cDef,
    reb: reb * (small ? 0.90 : 1),
    pace: 1 + (t.pace || 0) * 0.06,
    small,
  };
}

export const Core = {
  CAP, RNG, clamp, mean, round, fmtM, SAL_ANCHORS, marketSalary, ageFactor, tradeValue, pickValue,
  rosterOf, payrollOf, capRoom, taxRoom, rotation, lineupRating,
  POS_LIST, POS_IDX, POS_PEN, posFactor, ovrAt, posLabel, bestFive, effOvr,
  capacityOf, expectedMinutes, expectedUsage,
};
