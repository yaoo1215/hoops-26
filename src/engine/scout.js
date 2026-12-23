/* Scout: archetypes, player comparisons, combine & draft workout reports (native 2K scale). */
import { RNG, clamp } from './core.js';
import { ZH } from '../data/zh.js';

export const ARCH = {
  playmaker: '组织核心',
  scorer: '得分手',
  shooter: '外线射手',
  wing: '3D 锋线',
  stretch5: '空间型中锋',
  rimProt: '护框内线',
  post: '内线终结者',
};

export function archetype(p) {
  const o = p.ovr || 75;
  const big = p.pos === 'C' || p.pos === 'PF';
  const d = (k) => (p[k] == null ? o : p[k]) - o;
  if (big) {
    if ((p.three || 60) >= 75 && d('reb') <= 2) return 'stretch5';
    if ((p.idef || 60) >= 74 || (p.reb || 60) >= 76) return 'rimProt';
    return 'post';
  }
  if (d('pass') >= 1 && d('handle') >= 1) return 'playmaker';
  if ((p.pdef || 62) >= 74 && (p.three || 70) >= 76) return 'wing';
  if ((p.three || 70) >= 82) return 'shooter';
  if ((p.pdef || 62) >= 76) return 'wing';
  return 'scorer';
}

export function compPool(state) {
  const cur = state.players
    .filter((p) => p.team && !p.retired && !p.rookie && p.ovr >= 74)
    .map((p) => ({ name: p.name, pos: p.pos, ovr: p.ovr, arch: archetype(p) }));
  const leg = (state.legends || []).map((l) => ({ name: l.name, pos: l.pos, ovr: l.ovr, arch: l.arch, legend: true }));
  return cur.concat(leg);
}

const BIG_ARCH = { post: 1, rimProt: 1, stretch5: 1 };

function pickComp(pool, arch, target, exclude, maxOvr) {
  const isBig = !!BIG_ARCH[arch];
  const groups = [
    (x) => x.arch === arch,
    (x) => ((x.pos === 'C' || x.pos === 'PF') === isBig),
  ];
  for (const g of groups) {
    const cands = pool.filter((x) => x.name !== exclude && (maxOvr == null || x.ovr <= maxOvr) && g(x));
    if (!cands.length) continue;
    const sorted = cands.slice().sort((a, b) => Math.abs(a.ovr - target) - Math.abs(b.ovr - target));
    const band = sorted.slice(0, 4);
    const pick = RNG.pick(band);
    return pick ? { name: pick.name, ovr: pick.ovr, pos: pick.pos, legend: !!pick.legend } : null;
  }
  return null;
}

const ATTRS = [
  ['three', '三分投射'], ['pass', '组织策应'], ['handle', '持球创造'], ['reb', '篮板保护'],
  ['idef', '护框'], ['pdef', '外线防守'], ['spd', '速度'], ['ins', '内线终结'],
  ['str', '身体对抗'], ['ft', '罚球'],
];

const RELEVANT = {
  PG: ['three', 'pass', 'handle', 'spd', 'pdef', 'ft'],
  SG: ['three', 'handle', 'spd', 'pdef', 'ins', 'ft'],
  SF: ['three', 'pdef', 'ins', 'spd', 'str', 'handle'],
  PF: ['ins', 'reb', 'idef', 'str', 'three', 'ft'],
  C: ['ins', 'reb', 'idef', 'str', 'ft', 'pass'],
};

export function traits(p) {
  const out = [];
  if ((p.injuryHistory || 0) >= 3) out.push(`近年伤过 ${p.injuryHistory} 次，耐操度打问号`);
  else if ((p.injuryRisk || 0) >= 0.45 || p.trait === 'fragile') out.push('伤病史明显，出勤有隐患');
  else if ((p.injuryRisk || 0) <= 0.05) out.push('身体素质过硬，耐操');
  if (p.trait === 'leader') out.push('在大学时期就是球队更衣室领袖');
  else if (p.trait === 'gymrat') out.push('训练态度极佳，球馆常客');
  else if (p.trait === 'diva') out.push('场上极具表现欲，渴望掌控球权');
  else if (p.trait === 'competitor') out.push('好胜心极强，硬仗敢出手');
  else if (p.trait === 'chill') out.push('性格随和好相处，但有时略显慢热');
  else if (p.trait === 'teamfirst') out.push('团队意识出色，愿意干脏活累活');
  if ((p.workEthic || 0) <= 0.22 && p.trait !== 'chill') out.push('自律性存疑，场外专注度有待观察');
  return out;
}

export function grade(pot) {
  if (pot >= 92) return 'S';
  if (pot >= 88) return 'A+';
  if (pot >= 84) return 'A';
  if (pot >= 80) return 'B+';
  if (pot >= 76) return 'B';
  if (pot >= 72) return 'C+';
  return 'C';
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function combine(p) {
  const h = hash(String(p.id) + (p.name || ''));
  const pick = (i, lo, hi) => lo + (((h >>> (i * 3)) % 997) / 997) * (hi - lo);
  const ht = p.h || 78;
  const spd = p.spd || 74;
  return {
    height: ht,
    weight: p.w || 210,
    wingspan: Math.round(ht + pick(1, 1.6, 5.4)),
    reach: Math.round(ht * 1.32 + pick(2, 0, 3.2)),
    vert: Math.round(26 + (spd - 50) * 0.22 + pick(3, -2.5, 5.5)),
    sprint: +(3.34 - (spd - 65) * 0.0085 + pick(4, -0.03, 0.06)).toFixed(2),
    lane: +(11.45 - (spd - 65) * 0.015 + pick(5, -0.08, 0.14)).toFixed(2),
    bench: Math.round(6 + ((p.str || 68) - 55) * 0.24 + pick(6, -1.5, 2.5)),
  };
}

export const WORKOUT_CAP = 8;

export function workoutsLeft(state) {
  return Math.max(0, WORKOUT_CAP - ((state.workouts || []).length));
}

export function hasWorkout(state, p) {
  return !!(p && p.workedOut) || (state.workouts || []).includes(p && p.id);
}

export function staffRating(state, abbr) {
  const t = state.teams[abbr];
  if (!t) return 72;
  if (t.scout && t.scout.eye) return t.scout.eye;
  if (typeof t.scout === 'number') return t.scout;
  let h = 0;
  for (let i = 0; i < abbr.length; i++) h = (h * 31 + abbr.charCodeAt(i)) | 0;
  return 60 + (Math.abs(h) % 30);
}

export function workout(state, p) {
  if (!p || !p.id) return { ok: false, msg: '没有这名球员' };
  if (hasWorkout(state, p)) return { ok: false, msg: `${p.name} 已经试训过了` };
  if (workoutsLeft(state) <= 0) return { ok: false, msg: `本赛季试训名额已用完（${WORKOUT_CAP} 人）` };
  state.workouts = state.workouts || [];
  state.workouts.push(p.id);
  p.workedOut = true;

  const eye = staffRating(state, state.userTeam);
  const detectP = clamp(0.38 + (eye - 58) * 0.0125, 0.35, 0.88);
  const detected = RNG.chance(detectP);
  const truthO = p.trueOvr != null ? p.trueOvr : p.ovr;
  const truthP = p.truePot != null ? p.truePot : p.pot;
  let text = '试训表现与录像基本吻合，没有明显的意外发现。';
  let estOvr = p.ovr;
  let estPot = p.pot;

  if (p.bust && detected) {
    if (p.bustType === 'mental') text = '试训访谈里态度偏散漫，对非核心定位流露出抵触——球探提醒存在更衣室与自律风险。';
    else if (p.bustType === 'glass') text = '队医体测复查发现了隐性劳损，高强度赛程下出勤风险偏高。';
    else text = '对抗强度一上来，投篮选择和终结都掉了一档——球探下调了对他的真实估值。';
    estOvr = Math.round(p.ovr + (truthO - p.ovr) * 0.65);
    estPot = Math.round(p.pot + (truthP - p.pot) * 0.6);
  } else if ((p.gem || p.lateBloomer) && detected) {
    text = p.superGem
      ? '实战对抗远超录像！处理球和身体协调性惊艳，球探认为他可能是本届最大的次轮遗珠！'
      : '试训里的表现比录像扎实得多，对抗和投射都不错，属于被严重低估的潜力股。';
    estOvr = Math.round(p.ovr + (truthO - p.ovr) * 0.65);
    estPot = Math.round(p.pot + (truthP - p.pot) * 0.6);
  } else if (detected && truthP - (p.pot || truthP) >= 3) {
    text = '动态测试和投篮手感比录像更好看，潜力可能略被低估。';
    estPot = Math.round(p.pot + (truthP - p.pot) * 0.5);
  } else if (detected && truthP - (p.pot || truthP) <= -3) {
    text = '实战对抗下细节略显粗糙，上限可能没有报告写得那么乐观。';
    estPot = Math.round(p.pot + (truthP - p.pot) * 0.5);
  } else if (!detected && (p.bust || p.gem)) {
    text = '试训内容中规中矩，球探暂时没有看出明显破绽或惊喜（提升球探评分可提高看破率）。';
  }
  p.workoutResult = { detected, text, estOvr, estPot };
  p.scout = null;
  return { ok: true, msg: `${p.name} 试训结束，报告已更新` };
}

export function workoutNote(state, p) {
  if (!hasWorkout(state, p)) return null;
  if (p.workoutResult && p.workoutResult.text) return p.workoutResult.text;
  return '试训内容与球探报告基本吻合，没有新发现。';
}

export function range(p, scoutRating, workedOut) {
  const base = clamp(p.sq == null ? 60 : p.sq, 20, 95);
  const staff = clamp((scoutRating == null ? 72 : scoutRating) - 72, -20, 22);
  const certainty = clamp(base + staff * 0.8, 15, 97);
  let w = Math.max(1, Math.round(((100 - certainty) / 100) * 5));
  let centerO = p.ovr;
  let centerP = p.pot;
  if (workedOut) {
    w = Math.max(1, Math.round(w * 0.55));
    if (p.workoutResult) {
      if (p.workoutResult.estOvr != null) centerO = p.workoutResult.estOvr;
      if (p.workoutResult.estPot != null) centerP = p.workoutResult.estPot;
    }
  }
  return {
    ovr: [clamp(Math.round(centerO) - Math.round(w * 0.6), 60, 99), clamp(Math.round(centerO) + Math.round(w * 0.6), 60, 99)],
    pot: [clamp(Math.round(centerP) - w, 62, 99), clamp(Math.round(centerP) + w, 62, 99)],
    w,
  };
}

export function makeReport(state, p) {
  const pool = compPool(state);
  const arch = archetype(p);
  const d = (k) => (p[k] == null ? p.ovr : p[k]) - p.ovr;
  const rel = new Set(RELEVANT[p.pos] || RELEVANT.SF);
  const pool2 = ATTRS.filter(([k]) => rel.has(k));
  const strengths = pool2.map(([k, label]) => ({ label, v: d(k) })).filter((x) => x.v >= 2)
    .sort((a, b) => b.v - a.v).slice(0, 2).map((x) => x.label);
  const weaknesses = pool2.map(([k, label]) => ({ label, v: d(k) })).filter((x) => x.v <= -3)
    .sort((a, b) => a.v - b.v).slice(0, 2).map((x) => x.label);
  const ceiling = pickComp(pool, arch, clamp(p.pot, 76, 97));
  const floor = pickComp(pool, arch, clamp(Math.max(p.ovr - 3, 68), 68, 90), ceiling && ceiling.name, ceiling ? ceiling.ovr - 1 : 99);
  const tr = traits(p);
  const bits = [];
  bits.push(`模板定位：${ARCH[arch]}`);
  if (strengths.length) bits.push(`${strengths.join('、')}是他在这个位置上的立身之本`);
  if (weaknesses.length) bits.push(`${weaknesses.join('、')}还需要时间打磨`);
  if (ceiling) bits.push(`如果一切顺利，天花板是${ZH.name(ceiling.name)}`);
  if (floor) bits.push(`最差也是${ZH.name(floor.name)}这一档的轮换`);
  if (tr.length) bits.push(tr.join('；'));
  return {
    arch,
    archLabel: ARCH[arch],
    grade: grade(p.pot),
    ceiling,
    floor,
    strengths,
    weaknesses,
    traits: tr,
    note: `${bits.join('。')}。`,
    sq: Math.round(p.sq || 60),
  };
}

export function report(state, p) {
  if (!p) return null;
  if (p.scout && p.scout.season === state.season && p.scout.v === 3) return p.scout;
  const r = makeReport(state, p);
  r.season = state.season;
  r.v = 3;
  p.scout = r;
  return r;
}

export const Scout = {
  archetype, compPool, makeReport, report, range, grade, staffRating, ARCH,
  combine, workout, workoutsLeft, hasWorkout, workoutNote, WORKOUT_CAP, traits,
};
