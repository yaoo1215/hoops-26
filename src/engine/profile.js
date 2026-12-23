/* Player Offensive Role Tags, Shot Tendencies (rim/mid/three), and 5-man Floor Spacing model.
   - Players with ovr < 70 && pot < 70 use fast position defaults.
   - Players with ovr >= 70 || pot >= 70 combine real 25-26 shot distribution (p.s) with 2K attributes. */
import { clamp } from './core.js';

export const DEFAULT_TENDENCY_BY_POS = {
  PG: { rim: 34, mid: 22, three: 44 },
  SG: { rim: 28, mid: 20, three: 52 },
  SF: { rim: 34, mid: 20, three: 46 },
  PF: { rim: 48, mid: 18, three: 34 },
  C: { rim: 78, mid: 16, three: 6 },
};

export const ROLE_META = {
  blueCenter: { id: 'blueCenter', label: '蓝领吃饼中锋', pill: 'b', desc: '专注顺下终结、二次进攻与护框，几乎不投三分。' },
  stretchBig: { id: 'stretchBig', label: '空间型内线', pill: 'g', desc: '具备外弹三分威胁，能把对方护框中锋拉出禁区，显著提升全队进攻空间。' },
  postBig: { id: 'postBig', label: '低位背打内线', pill: 'o', desc: '擅长低位强吃与近筐抛投，兼顾内线杀伤与中距离惩罚。' },
  moreyShooter: { id: 'moreyShooter', label: '魔球三分手', pill: 'g', desc: '极度偏爱三分与篮下高效终结，极少出手低效长两分。' },
  midMaster: { id: 'midMaster', label: '中投大师', pill: 'gold', desc: '单打与挡拆急停中距离极具把握，是季后赛半场阵地战的硬解武器。' },
  slasher: { id: 'slasher', label: '突破终结手', pill: 'r', desc: '冲击篮筐欲望极强，靠速度与对抗高频造杀伤和篮下得分。' },
  threeAndD: { id: 'threeAndD', label: '3D 锋卫', pill: 'b', desc: '外线防守强硬，进攻端主打定点接球三分与空切。' },
  creator: { id: 'creator', label: '全能持球核', pill: 'gold', desc: '能突能投能组织，兼顾三分牵制、中投惩罚与篮下终结。' },
  balanced: { id: 'balanced', label: '均衡得分手', pill: '', desc: '进攻手段分布均衡，可根据战术灵活调整出手区域。' },
  roleBench: { id: 'roleBench', label: '轮换拼图', pill: '', desc: '按位置执行常规战术站位的功能型轮换球员。' },
};

function normalizeTendency(rim, mid, three) {
  const r = Math.max(1, rim);
  const m = Math.max(1, mid);
  const t = Math.max(1, three);
  const sum = r + m + t;
  const rn = Math.round((r / sum) * 100);
  const tn = Math.round((t / sum) * 100);
  const mn = Math.max(1, 100 - rn - tn);
  return { rim: rn, mid: mn, three: tn };
}

export function computeShotProfile(p) {
  const ovr = p.ovr || 72;
  const pot = p.pot || ovr;
  const pos = p.pos || 'SF';
  const threeAttr = p.three != null ? p.three : 72;
  const midAttr = p.mid != null ? p.mid : 72;
  const insAttr = p.ins != null ? p.ins : 68;
  const pdefAttr = p.pdef != null ? p.pdef : 62;
  const handleAttr = p.handle != null ? p.handle : 68;
  const passAttr = p.pass != null ? p.pass : 66;

  // Lightweight default for low-tier players (ovr < 70 && pot < 70)
  if (ovr < 70 && pot < 70) {
    const def = DEFAULT_TENDENCY_BY_POS[pos] || DEFAULT_TENDENCY_BY_POS.SF;
    if (pos === 'C' && threeAttr >= 75) {
      return { tendency: { rim: 50, mid: 16, three: 34 }, offRole: 'stretchBig' };
    }
    return {
      tendency: { ...def },
      offRole: pos === 'C' ? (threeAttr < 58 ? 'blueCenter' : 'roleBench') : 'roleBench',
    };
  }

  // Real 2025-26 shooting distribution when available (p.s.fga >= 2.5)
  const hasReal = p.s && Number.isFinite(p.s.fga) && p.s.fga >= 2.5 && Number.isFinite(p.s.tpa);
  const realThreeShare = hasReal ? clamp(p.s.tpa / Math.max(0.1, p.s.fga), 0, 0.85) : null;

  const isBig = pos === 'C' || pos === 'PF';
  let threeW;
  if (threeAttr < 58) {
    threeW = realThreeShare != null ? clamp(realThreeShare * 100, 1, 5) : 2;
  } else {
    const attrThree = clamp((threeAttr - 54) * 1.45, 4, 62) * (pos === 'C' ? 0.78 : pos === 'PF' ? 0.88 : 1.0);
    threeW = realThreeShare != null ? (realThreeShare * 100 * 0.72 + attrThree * 0.28) : attrThree;
  }

  const twoRemain = Math.max(15, 100 - threeW);
  // Split 2-point shots between rim and mid-range using ins vs mid & position
  const rimBias = clamp(0.56 + (insAttr - midAttr) * 0.011 + (pos === 'C' ? 0.24 : pos === 'PF' ? 0.12 : pos === 'PG' ? -0.06 : 0), 0.24, 0.88);
  let rimW = twoRemain * rimBias;
  let midW = twoRemain * (1 - rimBias);

  // Boost pure mid-range masters (high mid >= 84, relatively lower 3P share)
  if (midAttr >= 84 && threeW < 36 && !isBig) {
    midW += 10;
    rimW = Math.max(12, rimW - 6);
  }
  // Suppress mid-range for Moreyball snipers
  if (threeW >= 54 && midAttr < 84) {
    midW = Math.max(6, midW * 0.55);
  }

  const tendency = normalizeTendency(rimW, midW, threeW);

  // Assign clear, human-readable offensive role tag
  let offRole = 'balanced';
  if (pos === 'C') {
    if (threeAttr < 58 || tendency.three <= 7) offRole = 'blueCenter';
    else if (threeAttr >= 75 && tendency.three >= 22) offRole = 'stretchBig';
    else offRole = 'postBig';
  } else if (pos === 'PF') {
    if (threeAttr < 60 || tendency.three <= 10) offRole = insAttr >= 76 ? 'postBig' : 'blueCenter';
    else if (threeAttr >= 76 && tendency.three >= 30) offRole = 'stretchBig';
    else if (insAttr >= 78 && tendency.rim >= 52) offRole = 'slasher';
    else offRole = 'balanced';
  } else {
    // PG / SG / SF
    if (ovr >= 83 && handleAttr >= 78 && passAttr >= 74) offRole = 'creator';
    else if (tendency.three >= 48 && tendency.mid <= 18 && threeAttr >= 78) offRole = 'moreyShooter';
    else if (midAttr >= 83 && tendency.mid >= 24) offRole = 'midMaster';
    else if (pdefAttr >= 73 && threeAttr >= 76 && tendency.three >= 36) offRole = 'threeAndD';
    else if (tendency.rim >= 46 && insAttr >= 72) offRole = 'slasher';
    else if (threeAttr >= 80 && tendency.three >= 44) offRole = 'moreyShooter';
    else offRole = 'balanced';
  }

  return { tendency, offRole };
}

export function ensureProfile(p) {
  if (!p) return null;
  if (!p.tendency || !p.offRole || !ROLE_META[p.offRole]) {
    const prof = computeShotProfile(p);
    p.tendency = prof.tendency;
    p.offRole = prof.offRole;
  }
  return p;
}

export function roleInfoOf(p) {
  ensureProfile(p);
  return ROLE_META[p.offRole] || ROLE_META.balanced;
}

/* Floor Spacing Model for a 5-man lineup:
   - Each genuine perimeter/wing floor spacer (three >= 77 && tendency.three >= 25) adds +1.0
   - A Stretch 5 (C with three >= 75 && tendency.three >= 22) adds +1.5 (drags opposing rim protector out!)
   - Non-shooters (three < 60 || tendency.three <= 9) count as paint cloggers. */
export function computeSpacing(five) {
  if (!five || !five.length) {
    return { score: 3, spacers: 3, stretchBigs: 0, nonShooters: 1, rimMul: 1, tovMul: 1, label: '空间均衡', pill: 'b' };
  }
  let spacers = 0;
  let stretchBigs = 0;
  let nonShooters = 0;
  for (const p of five) {
    ensureProfile(p);
    const t3 = p.tendency ? p.tendency.three : 20;
    const three = p.three != null ? p.three : 70;
    const isStretchC = p.pos === 'C' && three >= 75 && t3 >= 22;
    const isSpacer = three >= 77 && t3 >= 25;
    const isClogger = three < 60 || t3 <= 9;
    if (isStretchC) {
      spacers += 1.5;
      stretchBigs += 1;
    } else if (isSpacer) {
      spacers += 1.0;
      if (p.pos === 'PF') stretchBigs += 0.5;
    } else if (isClogger) {
      nonShooters += 1;
    }
  }

  let rimMul = 1.0;
  let tovMul = 1.0;
  let label = '空间均衡';
  let pill = 'b';

  if (spacers >= 4.5) {
    rimMul = 1.036;
    tovMul = 0.96;
    label = '顶级空间 (五外拉扯)';
    pill = 'g';
  } else if (spacers >= 3.5) {
    rimMul = 1.018;
    tovMul = 0.985;
    label = '空间良好';
    pill = 'g';
  } else if (nonShooters >= 2 && spacers < 2.5) {
    rimMul = 0.962;
    tovMul = 1.045;
    label = '空间拥挤 (双非空间)';
    pill = 'r';
  } else if (nonShooters >= 2) {
    rimMul = 0.982;
    tovMul = 1.02;
    label = '空间偏紧';
    pill = 'o';
  }

  return {
    score: +spacers.toFixed(1),
    spacers: +spacers.toFixed(1),
    stretchBigs,
    nonShooters,
    rimMul,
    tovMul,
    label,
    pill,
  };
}

export const Profile = {
  DEFAULT_TENDENCY_BY_POS, ROLE_META, computeShotProfile, ensureProfile, roleInfoOf, computeSpacing,
};
