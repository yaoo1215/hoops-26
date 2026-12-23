/* Owner & Job Security System (Soul #1):
   - 30 NBA club owner profiles (winNow / pragmatic / rebuilder)
   - Pre-season direction meeting (rebuild / playoffs / title)
   - Monthly report cards & luxury tax redlines
   - Major star injury exemption (>= 25 star games missed halves penalty)
   - Firing (< 20 trust or 2 consecutive severe failures) & Unemployment Interview Hall */
import { CAP, clamp, fmtM, rosterOf, payrollOf } from './core.js';
import { isOut } from './injury.js';
import { pushEvent, pushInbox, pushNews } from './events.js';
import { ZH } from '../data/zh.js';

export const ARCHETYPES = {
  winNow: {
    id: 'winNow',
    label: '豪门求胜型',
    badge: 'r',
    patience: 35,
    taxTolerance: 'apron2',
    desc: '容忍缴纳奢侈税甚至冲击一二围裙，但极度缺乏耐心，无缘季后赛或首轮游将大幅扣减信任。',
  },
  pragmatic: {
    id: 'pragmatic',
    label: '精明务实型',
    badge: 'b',
    patience: 60,
    taxTolerance: 'apron1',
    desc: '讲究投入产出比与稳定季后赛下限；若没有争冠实力却大交奢侈税，将严厉问责。',
  },
  rebuilder: {
    id: 'rebuilder',
    label: '耐心重建型',
    badge: 'g',
    patience: 82,
    taxTolerance: 'tax',
    desc: '允许短期低胜率，重点考核薪资健康、首轮签囤积以及 23 岁以下高潜新秀的培养时间。',
  },
};

export const DIRECTION_META = {
  rebuild: {
    id: 'rebuild',
    label: '重建养新',
    short: '练新人 + 囤首轮 + 控薪资',
    desc: '不强求战绩，重点给 U23 高潜球员 22+ 分钟出场时间，压在奢侈税线下并积累首轮签。',
  },
  playoffs: {
    id: 'playoffs',
    label: '冲击季后赛',
    short: '42+ 胜并打进季后赛/附加赛',
    desc: '兼顾战绩与薪资理性，力争拿到季后赛席位，证明球队正走在上升通道。',
  },
  title: {
    id: 'title',
    label: '全力争冠',
    short: '52+ 胜并冲刺分区决赛/总冠军',
    desc: '高举高打，允许突破奢侈税线补强，但老板会以分区决赛乃至总冠军为标尺考核你。',
  },
};

const TEAM_OWNERS = {
  LAL: { name: '珍妮·巴斯', archetype: 'winNow', market: '大球市' },
  BOS: { name: '维克·格罗斯贝克', archetype: 'winNow', market: '大球市' },
  NYK: { name: '詹姆斯·多兰', archetype: 'winNow', market: '大球市' },
  GSW: { name: '乔·拉科布', archetype: 'winNow', market: '大球市' },
  LAC: { name: '史蒂夫·鲍尔默', archetype: 'winNow', market: '大球市' },
  PHX: { name: '马特·伊什比亚', archetype: 'winNow', market: '中大球市' },
  DEN: { name: '斯坦·克伦克', archetype: 'winNow', market: '中球市' },
  MIL: { name: '韦斯·埃登斯', archetype: 'winNow', market: '小球市' },
  PHI: { name: '约什·哈里斯', archetype: 'winNow', market: '大球市' },
  DAL: { name: '帕特里克·杜蒙', archetype: 'winNow', market: '大球市' },

  MIA: { name: '米基·阿里森', archetype: 'pragmatic', market: '中大球市' },
  OKC: { name: '克莱·本内特', archetype: 'pragmatic', market: '小球市' },
  CLE: { name: '丹·吉尔伯特', archetype: 'pragmatic', market: '中球市' },
  MIN: { name: '格伦·泰勒', archetype: 'pragmatic', market: '中球市' },
  HOU: { name: '蒂尔曼·费尔蒂塔', archetype: 'pragmatic', market: '大球市' },
  IND: { name: '赫伯·西蒙', archetype: 'pragmatic', market: '小球市' },
  ORL: { name: '丹·德沃斯', archetype: 'pragmatic', market: '中球市' },
  MEM: { name: '罗伯特·佩拉', archetype: 'pragmatic', market: '小球市' },
  SAC: { name: '维韦克·拉纳戴夫', archetype: 'pragmatic', market: '中球市' },
  ATL: { name: '托尼·雷斯勒', archetype: 'pragmatic', market: '中大球市' },
  NOP: { name: '盖尔·本森', archetype: 'pragmatic', market: '小球市' },
  CHI: { name: '杰里·莱因斯多夫', archetype: 'pragmatic', market: '大球市' },
  TOR: { name: '拉里·塔嫩鲍姆', archetype: 'pragmatic', market: '大球市' },

  SAS: { name: '彼得·霍尔特', archetype: 'rebuilder', market: '小球市' },
  DET: { name: '汤姆·戈尔斯', archetype: 'rebuilder', market: '中球市' },
  BKN: { name: '蔡崇信', archetype: 'rebuilder', market: '大球市' },
  CHA: { name: '里克·施纳尔', archetype: 'rebuilder', market: '中球市' },
  POR: { name: '乔迪·艾伦', archetype: 'rebuilder', market: '中球市' },
  UTA: { name: '瑞安·史密斯', archetype: 'rebuilder', market: '小球市' },
  WAS: { name: '泰德·莱昂西斯', archetype: 'rebuilder', market: '中大球市' },
};

export function ownerProfileOf(abbr) {
  const rec = TEAM_OWNERS[abbr] || { name: '球队董事会', archetype: 'pragmatic', market: '中球市' };
  const arch = ARCHETYPES[rec.archetype] || ARCHETYPES.pragmatic;
  return { ...rec, ...arch, archetype: rec.archetype, ownerName: rec.name };
}

function teamStrength(state, abbr) {
  const rs = rosterOf(abbr, state.players).sort((a, b) => b.ovr - a.ovr);
  const top5 = rs.slice(0, 5);
  const avg5 = top5.length ? top5.reduce((a, p) => a + p.ovr, 0) / top5.length : 72;
  const star = rs[0] ? rs[0].ovr : 72;
  const u23 = rs.filter((p) => p.age <= 23 && (p.pot || p.ovr) >= 82);
  const firsts = (state.picks || []).filter((pk) => pk.owner === abbr && pk.round === 1 && !pk.used && pk.year >= state.season && pk.year <= state.season + 3).length;
  return { avg5, star, u23Count: u23.length, firsts, roster: rs };
}

export function recommendDirection(state, abbr) {
  const prof = ownerProfileOf(abbr);
  const st = teamStrength(state, abbr);
  if (st.avg5 >= 83.2 || (prof.archetype === 'winNow' && st.avg5 >= 81.2)) return 'title';
  if (st.avg5 <= 77.8 || (prof.archetype === 'rebuilder' && st.avg5 <= 80.2)) return 'rebuild';
  return 'playoffs';
}

function capLimitFor(archetype, direction) {
  if (direction === 'rebuild') return CAP.tax;
  if (direction === 'title') {
    return archetype === 'winNow' ? CAP.apron2 : CAP.apron1;
  }
  return archetype === 'winNow' ? CAP.apron1 : CAP.tax;
}

function goalFor(direction, archetype) {
  if (direction === 'title') {
    return {
      minWins: archetype === 'winNow' ? 52 : 48,
      minPlayoffRound: archetype === 'winNow' ? 3 : 2,
      label: archetype === 'winNow' ? '常规赛 52+ 胜且打进分区决赛/冲冠' : '常规赛 48+ 胜且打进分区半决赛',
    };
  }
  if (direction === 'playoffs') {
    return {
      minWins: 42,
      minPlayoffRound: 1,
      label: '常规赛 42+ 胜并打进季后赛，薪资不越红线',
    };
  }
  return {
    minWins: 0,
    minPlayoffRound: -1,
    minU23Mpg: 20,
    minFirsts: 3,
    label: '压在奢侈税线下，给 U23 高潜新秀充分出场时间并囤积首轮签',
  };
}

export function createOwnerForTeam(state, abbr, carryTrust = null) {
  const prof = ownerProfileOf(abbr);
  const recDir = recommendDirection(state, abbr);
  const capLimit = capLimitFor(prof.archetype, recDir);
  return {
    team: abbr,
    archetype: prof.archetype,
    archetypeLabel: prof.label,
    name: prof.ownerName,
    market: prof.market,
    patience: prof.patience,
    taxTolerance: prof.taxTolerance,
    desc: prof.desc,
    trust: carryTrust != null ? clamp(Math.round(carryTrust), 25, 95) : 70,
    recommendedDirection: recDir,
    direction: recDir,
    pendingDirection: true,
    seasonGoal: goalFor(recDir, prof.archetype),
    capLimit,
    starGamesMissed: 0,
    starIds: rosterOf(abbr, state.players).sort((a, b) => b.ovr - a.ovr).slice(0, 2).map((p) => p.id),
    fired: false,
    badSeasons: 0,
    jobOffers: [],
    monthlyReports: [],
    lastCheckedMonth: null,
    lastVerdict: null,
  };
}

export function getOpeningBrief(state) {
  const o = state.owner || createOwnerForTeam(state, state.userTeam);
  state.owner = o;
  const st = teamStrength(state, state.userTeam);
  const rec = recommendDirection(state, state.userTeam);
  o.recommendedDirection = rec;
  const payroll = payrollOf(state.userTeam, state.players, state);
  const options = ['rebuild', 'playoffs', 'title'].map((dir) => {
    const aligned = dir === rec;
    const opposed = (rec === 'title' && dir === 'rebuild') || (rec === 'rebuild' && dir === 'title');
    const startTrust = aligned ? 70 : opposed ? 55 : 64;
    const g = goalFor(dir, o.archetype);
    return {
      ...DIRECTION_META[dir],
      recommended: aligned,
      opposed,
      startTrust,
      goalLabel: g.label,
      capLimit: capLimitFor(o.archetype, dir),
      note: aligned
        ? '顺应老板预期，初始信任度 70'
        : opposed
          ? '与老板想法背道而驰，初始信任度降至 55，须用硬成绩证明自己'
          : '略偏离老板建议，初始信任度 64',
    };
  });
  return {
    owner: o,
    teamName: ZH.team(state.userTeam),
    avg5: +st.avg5.toFixed(1),
    payroll,
    firsts: st.firsts,
    u23Count: st.u23Count,
    recommended: rec,
    options,
  };
}

export function commitDirection(state, direction) {
  const dir = DIRECTION_META[direction] ? direction : 'playoffs';
  const o = state.owner || createOwnerForTeam(state, state.userTeam);
  state.owner = o;
  const rec = recommendDirection(state, state.userTeam);
  const aligned = dir === rec;
  const opposed = (rec === 'title' && dir === 'rebuild') || (rec === 'rebuild' && dir === 'title');

  o.recommendedDirection = rec;
  o.direction = dir;
  o.pendingDirection = false;
  o.seasonGoal = goalFor(dir, o.archetype);
  o.capLimit = capLimitFor(o.archetype, dir);
  o.starGamesMissed = 0;
  o.starIds = rosterOf(state.userTeam, state.players).sort((a, b) => b.ovr - a.ovr).slice(0, 2).map((p) => p.id);
  o.monthlyReports = [];
  o.lastCheckedMonth = null;

  // Opening season trust adjustment: on Season 1 or new club set to 70/64/55; returning GM shifts relative to existing trust
  if (state.season === 2027 || o.isNewJob) {
    o.trust = aligned ? 70 : opposed ? 55 : 64;
    o.isNewJob = false;
  } else {
    o.trust = clamp(o.trust + (aligned ? 4 : opposed ? -12 : -4), 25, 95);
  }

  const note = aligned
    ? `你与老板 ${o.name} 就「${DIRECTION_META[dir].label}」达成一致，初始信任度 ${o.trust}。`
    : opposed
      ? `你强逆老板 ${o.name} 的建议（老板更希望「${DIRECTION_META[rec].label}」），执意定调「${DIRECTION_META[dir].label}」，信任度降至 ${o.trust}。`
      : `你选择「${DIRECTION_META[dir].label}」，老板表示愿意观察，信任度 ${o.trust}。`;

  pushEvent(state, {
    type: 'owner',
    team: state.userTeam,
    payload: { kind: 'direction', direction: dir, recommended: rec, trust: o.trust, note },
  });
  pushInbox(state, {
    type: 'owner',
    title: `老板定调会谈：${DIRECTION_META[dir].label}`,
    body: `${note} 本季考核目标：${o.seasonGoal.label}；薪资红线 ${fmtM(o.capLimit)}。`,
  });
  return { ok: true, owner: o, note };
}

export function recordStarInjuries(state, abbr) {
  if (!state.owner || abbr !== state.userTeam) return;
  const rs = rosterOf(abbr, state.players).sort((a, b) => b.ovr - a.ovr);
  const top2Ids = new Set([...(state.owner.starIds || []), ...rs.slice(0, 2).map((p) => p.id)].slice(0, 2));
  for (const id of top2Ids) {
    const p = state.players.find((x) => x.id === id && x.team === abbr && !x.retired);
    if (p && isOut(p)) {
      state.owner.starGamesMissed = (state.owner.starGamesMissed || 0) + 1;
    }
  }
}

export function monthlyCheck(state) {
  const o = state.owner;
  if (!o || o.fired || state.phase !== 'regular') return null;
  const ym = (state.date || '').slice(0, 7);
  const day = Number((state.date || '').slice(8, 10));
  if (day !== 1 || o.lastCheckedMonth === ym) return null;
  const team = state.teams[state.userTeam];
  const gp = team.wins + team.losses;
  if (gp < 6) return null;

  o.lastCheckedMonth = ym;
  const winPct = team.wins / Math.max(1, gp);
  const projWins = Math.round(winPct * 82);
  const payroll = payrollOf(state.userTeam, state.players, state);
  const overCap = payroll > o.capLimit;
  const rs = rosterOf(state.userTeam, state.players);
  const u23 = rs.filter((p) => p.age <= 23 && (p.pot || p.ovr) >= 82);
  const u23AvgMpg = u23.length
    ? u23.reduce((a, p) => a + (p.st && p.st.gp ? p.st.min / p.st.gp : 0), 0) / u23.length
    : 22;

  let delta = 0;
  const reasons = [];

  if (o.direction === 'title') {
    if (projWins >= 55) { delta += 5; reasons.push(`战绩强势（预计 ${projWins} 胜，+5）`); }
    else if (projWins >= 48) { delta += 2; reasons.push(`稳居争冠梯队（预计 ${projWins} 胜，+2）`); }
    else if (projWins < 40) { delta -= 7; reasons.push(`严重低于争冠预期（预计 ${projWins} 胜，-7）`); }
    else if (projWins < 46) { delta -= 3; reasons.push(`战绩略显吃力（预计 ${projWins} 胜，-3）`); }
  } else if (o.direction === 'playoffs') {
    if (projWins >= 48) { delta += 5; reasons.push(`超额完成战绩（预计 ${projWins} 胜，+5）`); }
    else if (projWins >= 42) { delta += 2; reasons.push(`稳居季后赛区（预计 ${projWins} 胜，+2）`); }
    else if (projWins < 32) { delta -= 6; reasons.push(`远离季后赛版图（预计 ${projWins} 胜，-6）`); }
    else if (projWins < 38) { delta -= 3; reasons.push(`战绩低于季后赛线（预计 ${projWins} 胜，-3）`); }
  } else {
    // rebuild
    if (u23AvgMpg >= 20) { delta += 3; reasons.push(`年轻核心培养到位（U23 场均 ${u23AvgMpg.toFixed(1)} 分，+3）`); }
    else if (u23.length > 0 && u23AvgMpg < 14) { delta -= 4; reasons.push(`U23 新星出场偏少（场均 ${u23AvgMpg.toFixed(1)} 分，-4）`); }
    if (payroll <= CAP.tax) { delta += 2; reasons.push('薪资结构健康（+2）'); }
  }

  // Luxury tax redline check
  if (overCap) {
    const taxPen = o.archetype === 'pragmatic' && projWins < 46 ? -7 : o.direction === 'rebuild' ? -6 : -4;
    delta += taxPen;
    reasons.push(`触碰老板薪资红线 ${fmtM(o.capLimit)}（当前 ${fmtM(payroll)}，${taxPen}）`);
  }

  // Injury compassion during the season
  if (delta < 0 && (o.starGamesMissed || 0) >= 12) {
    const saved = Math.floor(Math.abs(delta) * 0.4);
    delta += saved;
    reasons.push(`核心伤停累计 ${o.starGamesMissed} 场，老板酌情缓和问责（+${saved}）`);
  }

  o.trust = clamp(o.trust + delta, 0, 100);
  const report = {
    month: ym,
    date: state.date,
    record: `${team.wins}-${team.losses}`,
    projWins,
    payroll,
    overCap,
    delta,
    trust: o.trust,
    summary: reasons.join('；') || '整体运转符合预期。',
  };
  o.monthlyReports = (o.monthlyReports || []).concat([report]).slice(-8);

  pushEvent(state, { type: 'owner', team: state.userTeam, payload: { kind: 'monthly', ...report } });
  pushInbox(state, {
    type: 'owner',
    title: `老板月度考核（${ym}）：信任 ${o.trust}（${delta >= 0 ? `+${delta}` : delta}）`,
    body: `${o.name}（${o.archetypeLabel}）：${report.summary}。`,
  });
  return report;
}

export function generateJobOffers(state, firedTeam) {
  const candidates = Object.keys(state.teams)
    .filter((abbr) => abbr !== firedTeam)
    .map((abbr) => {
      const t = state.teams[abbr];
      const st = teamStrength(state, abbr);
      const payroll = payrollOf(abbr, state.players, state);
      const prof = ownerProfileOf(abbr);
      // Teams that missed playoffs or underperformed are much likelier to have a GM vacancy
      const gp = Math.max(1, t.wins + t.losses);
      const pct = t.wins / gp;
      const needScore = (0.55 - pct) * 100 + (prof.archetype === 'winNow' && pct < 0.55 ? 18 : 0) + (st.firsts >= 4 ? 10 : 0);
      return {
        team: abbr,
        teamName: ZH.team(abbr),
        wins: t.wins,
        losses: t.losses,
        ownerName: prof.ownerName,
        archetype: prof.archetype,
        archetypeLabel: prof.label,
        market: prof.market,
        recommendedDirection: recommendDirection(state, abbr),
        payroll,
        capSpace: CAP.cap - payroll,
        firsts: st.firsts,
        stars: st.roster.slice(0, 2).map((p) => `${ZH.name(p.name)}（${p.ovr}）`),
        needScore,
      };
    })
    .sort((a, b) => b.needScore - a.needScore);

  const count = clamp(2 + Math.floor(Math.min(2, (state.gm ? state.gm.reputation : 60) / 40)), 2, 4);
  return candidates.slice(0, count);
}

export function endOfSeasonReview(state, review) {
  const o = state.owner || createOwnerForTeam(state, state.userTeam);
  state.owner = o;
  const uid = state.userTeam;
  const team = state.teams[uid];
  const wins = team.wins;
  const losses = team.losses;
  const po = state.playoffs || {};
  const mySeries = (po.all || []).filter((s) => s.a === uid || s.b === uid);
  const wonTitle = po.champion === uid;
  const maxRound = wonTitle ? 5 : mySeries.reduce((m, s) => Math.max(m, s.round), -1);
  const payroll = payrollOf(uid, state.players, state);
  const overCap = payroll > o.capLimit;
  const rs = rosterOf(uid, state.players);
  const u23 = rs.filter((p) => p.age <= 23 && (p.pot || p.ovr) >= 82);
  const u23AvgMpg = u23.length
    ? u23.reduce((a, p) => a + (p.st && p.st.gp ? p.st.min / p.st.gp : 0), 0) / u23.length
    : 22;
  const firsts = (state.picks || []).filter((pk) => pk.owner === uid && pk.round === 1 && !pk.used && pk.year >= state.season && pk.year <= state.season + 3).length;

  let perfDelta = 0;
  const notes = [];

  if (wonTitle) {
    perfDelta += 28;
    notes.push('夺得总冠军！老板高度赞赏（+28）');
  } else if (o.direction === 'title') {
    if (maxRound >= 3) { perfDelta += 14; notes.push('杀入分区决赛/总决赛，达成争冠预期（+14）'); }
    else if (maxRound >= 2 && wins >= 48) { perfDelta += 4; notes.push('打进次轮，基本稳住基本盘（+4）'); }
    else if (maxRound < 1) { perfDelta -= 28; notes.push('定调争冠却无缘季后赛，老板震怒（-28）'); }
    else { perfDelta -= 14; notes.push('争冠季早早出局，未达老板预期（-14）'); }
  } else if (o.direction === 'playoffs') {
    if (maxRound >= 2) { perfDelta += 16; notes.push('季后赛打进次轮以上，超额完成目标（+16）'); }
    else if (maxRound >= 1 || wins >= 42) { perfDelta += 8; notes.push('完成季后赛目标，球队稳步向上（+8）'); }
    else if (wins >= 36) { perfDelta -= 10; notes.push('差一步没进季后赛，略显遗憾（-10）'); }
    else { perfDelta -= 22; notes.push('战绩远低于季后赛目标（-22）'); }
  } else {
    // rebuild
    if (u23AvgMpg >= 20 && firsts >= 3) { perfDelta += 12; notes.push(`年轻核心场均 ${u23AvgMpg.toFixed(1)} 分钟且握有 ${firsts} 枚首轮，重建扎实（+12）`); }
    else if (u23AvgMpg >= 16 || firsts >= 3) { perfDelta += 4; notes.push('重建节奏总体平稳（+4）'); }
    else { perfDelta -= 14; notes.push('重建既没练出年轻人也没囤够首轮签（-14）'); }
  }

  // Major injury exemption (>= 25 star games missed halves negative performance delta)
  let injuryExemption = false;
  if (perfDelta < 0 && (o.starGamesMissed || 0) >= 25) {
    injuryExemption = true;
    perfDelta = Math.round(perfDelta * 0.5);
    notes.push(`核心主力因重伤累计缺阵 ${o.starGamesMissed} 场，老板理解伤病不可抗力，未达标扣分减半`);
  }

  let taxDelta = 0;
  if (overCap && !wonTitle && maxRound < 3) {
    taxDelta = o.archetype === 'pragmatic' ? -12 : o.direction === 'rebuild' ? -14 : -8;
    notes.push(`薪资 ${fmtM(payroll)} 越过老板红线 ${fmtM(o.capLimit)}（${taxDelta}）`);
  }

  const totalDelta = perfDelta + taxDelta;
  o.trust = clamp(o.trust + totalDelta, 0, 100);
  if (totalDelta <= -16) o.badSeasons = (o.badSeasons || 0) + 1;
  else if (totalDelta >= 4) o.badSeasons = 0;

  const fired = o.trust < 20 || o.badSeasons >= 2;
  const verdictText = fired
    ? `信任崩盘（${o.trust}），老板 ${o.name} 宣布解雇你！`
    : totalDelta >= 10
      ? `老板非常满意（信任 ${o.trust}），全力支持你继续掌舵。`
      : totalDelta >= 0
        ? `考核过关（信任 ${o.trust}），帅位稳固。`
        : `老板表达不满（信任 ${o.trust}），帅位压力上升。`;

  o.lastVerdict = {
    season: state.season,
    team: uid,
    wins,
    losses,
    result: review ? review.user.result : '-',
    delta: totalDelta,
    trust: o.trust,
    injuryExemption,
    starGamesMissed: o.starGamesMissed || 0,
    notes,
    verdictText,
    fired,
  };

  // Update GM career ledger
  state.gm = state.gm || { name: '玩家总经理', careerWins: 0, careerLosses: 0, titles: 0, seasons: 0, reputation: 65, history: [], firedFrom: [] };
  state.gm.careerWins += wins;
  state.gm.careerLosses += losses;
  state.gm.seasons += 1;
  if (wonTitle) state.gm.titles += 1;
  state.gm.reputation = clamp(state.gm.reputation + (wonTitle ? 15 : totalDelta >= 8 ? 5 : fired ? -14 : totalDelta < 0 ? -4 : 1), 20, 99);
  state.gm.history.unshift({
    season: state.season,
    team: uid,
    wins,
    losses,
    result: review ? review.user.result : '-',
    ownerVerdict: verdictText,
  });

  if (fired) {
    o.fired = true;
    if (!state.gm.firedFrom.includes(uid)) state.gm.firedFrom.push(uid);
    o.jobOffers = generateJobOffers(state, uid);
    pushNews(state, {
      kind: 'owner',
      headline: `🚨 重磅人事：${ZH.team(uid)}宣布解雇总经理！`,
      body: `在交出 ${wins}-${losses}（${review ? review.user.result : '-'}）的成绩后，老板 ${o.name} 决定换帅。目前联盟有 ${o.jobOffers.length} 支空缺球队向你发出面试邀请。`,
      teams: [uid],
    });
    pushInbox(state, {
      type: 'owner',
      title: `帅位动荡：你被 ${ZH.teamShort(uid)} 解雇`,
      body: `${verdictText} 已为你打开「失业面试大厅」，共有 ${o.jobOffers.length} 支球队抛来橄榄枝，选择新东家继续你的总经理生涯！`,
    });
  } else {
    pushInbox(state, {
      type: 'owner',
      title: `赛季末老板考核：信任 ${o.trust}（${totalDelta >= 0 ? `+${totalDelta}` : totalDelta}）`,
      body: `${verdictText} ${notes.join('；')}。`,
    });
  }

  pushEvent(state, {
    type: 'owner',
    team: uid,
    payload: { kind: 'seasonReview', ...o.lastVerdict },
  });
  return o.lastVerdict;
}

export function acceptJobOffer(state, newTeamAbbr) {
  const o = state.owner;
  if (!o || !o.fired) return { ok: false, msg: '你当前仍在任，无需应聘新队' };
  const offer = (o.jobOffers || []).find((x) => x.team === newTeamAbbr);
  if (!offer || !state.teams[newTeamAbbr]) return { ok: false, msg: '该球队并未发出面试邀请' };

  const oldTeam = state.userTeam;
  state.userTeam = newTeamAbbr;
  state.offers = [];
  state.nego = [];
  const nextOwner = createOwnerForTeam(state, newTeamAbbr, 70);
  nextOwner.isNewJob = true;
  nextOwner.pendingDirection = true;
  state.owner = nextOwner;

  pushEvent(state, {
    type: 'owner',
    team: newTeamAbbr,
    payload: { kind: 'hired', from: oldTeam, to: newTeamAbbr },
  });
  pushNews(state, {
    kind: 'owner',
    headline: `🤝 官宣上任：你正式出任${ZH.team(newTeamAbbr)}新任总经理！`,
    body: `离开${ZH.teamShort(oldTeam)}后，你接过${ZH.team(newTeamAbbr)}教鞭，将从本休赛期起全面操盘新东家。`,
    teams: [newTeamAbbr],
  });
  pushInbox(state, {
    type: 'owner',
    title: `欢迎入主 ${ZH.team(newTeamAbbr)}`,
    body: `新老板 ${nextOwner.name}（${nextOwner.archetypeLabel}）欢迎你的到来。你保留了全部 GM 生涯履历，现在可直接进入休赛期操作！`,
  });
  return { ok: true, team: newTeamAbbr, owner: nextOwner };
}

export const Owner = {
  ARCHETYPES, DIRECTION_META, ownerProfileOf, recommendDirection,
  createOwnerForTeam, getOpeningBrief, commitDirection,
  recordStarInjuries, monthlyCheck, generateJobOffers, endOfSeasonReview, acceptJobOffer,
};
