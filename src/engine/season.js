/* Season end & new season reset (native 2K scale 60-99). */
import { CAP, RNG, clamp, fmtM, rosterOf } from './core.js';
import { Awards } from './awards.js';
import { Staff } from './staff.js';
import { Scout } from './scout.js';
import { Condition } from './condition.js';
import { Draft, makeDraftClass } from './draft.js';
import { FA, askingPrice, listFreeAgents } from './fa.js';
import { setDeadline } from './trade.js';
import { Story } from './story.js';
import { Owner } from './owner.js';
import { AILeague } from './ai-league.js';
import { pushEvent, pushInbox, pushNews, pushTx } from './events.js';
import { ZH } from '../data/zh.js';

const ATTRS = ['ins', 'mid', 'three', 'ft', 'pass', 'handle', 'oiq', 'diq', 'pdef', 'idef', 'reb', 'spd', 'str', 'sta', 'dur'];

function blankLine() {
  return { gp: 0, min: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0 };
}

function standingsRows(state) {
  const rows = Object.values(state.teams).map((t) => ({
    ...t, gp: t.wins + t.losses,
    pct: t.wins + t.losses ? t.wins / (t.wins + t.losses) : 0,
    diff: t.pf - t.pa,
  }));
  rows.sort((a, b) => b.pct - a.pct || b.diff - a.diff || b.wins - a.wins);
  return rows;
}

function aiResign(state, expiring) {
  const stand = standingsRows(state);
  const rankOf = new Map(stand.map((t, i) => [t.abbr, i]));
  for (const t of Object.keys(state.teams)) {
    if (t === state.userTeam) continue;
    const roster = rosterOf(t, state.players);
    let payroll = roster.reduce((a, p) => a + (p.salary || 0), 0);
    const rank = rankOf.get(t) ?? 15;
    const contender = rank < 10;
    const pool = expiring.filter((p) => p.birdTeam === t && !p.retired).sort((a, b) => b.ovr - a.ovr);
    for (const p of pool) {
      if (roster.length >= 15) break;
      const market = askingPrice(p);
      const overApron = payroll + market > CAP.apron2;
      let keep;
      if (p.ovr >= 90) keep = 0.97;
      else if (p.ovr >= 84) keep = 0.90;
      else if (p.ovr >= 79) keep = 0.80;
      else if (p.ovr >= 75) keep = 0.68;
      else if (p.ovr >= 71) keep = 0.50;
      else keep = 0.30;
      if (p.age >= 34) keep *= 0.6;
      else if (p.age >= 32) keep *= 0.85;
      if (p.age <= 24 && (p.pot || p.ovr) > p.ovr + 2) keep = Math.min(0.95, keep + 0.2);
      if (contender && p.ovr >= 79) keep = Math.min(0.95, keep + 0.08);
      if (overApron) keep *= 0.55;
      const mood = clamp(0.55 + (p.morale == null ? 70 : p.morale) / 130, 0.5, 1.15);
      keep *= mood;
      if (p.tradeRequest) keep *= 0.25;
      if (!RNG.chance(Math.min(0.97, keep))) continue;
      const salary = Math.round(Math.min(CAP.max, market * RNG.range(0.9, 1.07)));
      const yrs = p.age <= 26 ? 3 + RNG.int(2) : p.age <= 30 ? 2 + RNG.int(2) : 1 + RNG.int(2);
      p.team = t; p.salary = salary; p.years = yrs; p.birdTeam = null; p.opt = RNG.chance(0.18) ? 1 : 0;
      payroll += salary;
      roster.push(p);
      pushTx(state, '续约', `${t} 用鸟权续约 ${p.name}（${fmtM(salary)} × ${yrs} 年）`);
    }
  }
}

export function finishSeason(state) {
  const aw = Awards.compute(state);
  const rows = state.players.filter((p) => p.st && p.st.gp > 0);
  const score = (p) => Awards.value(p);

  const finals = state.playoffs ? state.playoffs.champion : null;
  const po = state.playoffs || {};
  const finalSeries = (po.all || []).find((x) => x.round === 4) || null;

  state.awards = {
    mvp: aw.mvp && aw.mvp.id,
    dpoy: aw.dpoy && aw.dpoy.id,
    roy: aw.roy && aw.roy.id,
    mip: aw.mip && aw.mip.id,
    smoy: aw.smoy && aw.smoy.id,
    fmvp: aw.fmvp && aw.fmvp.id,
    allNBA: aw.allNBA.map((t) => t.map((p) => p.id)),
    allDef: aw.allDef.map((t) => t.map((p) => p.id)),
    allRookie: aw.allRookie.map((p) => p.id),
  };

  pushEvent(state, {
    type: 'award',
    team: finals,
    payload: {
      champion: finals,
      mvp: aw.mvp ? aw.mvp.name : null,
      dpoy: aw.dpoy ? aw.dpoy.name : null,
      roy: aw.roy ? aw.roy.name : null,
      fmvp: aw.fmvp ? aw.fmvp.name : null,
    },
  });

  const stand = standingsRows(state);
  const uid = state.userTeam;
  const userTeam = state.teams[uid];
  const userRank = stand.findIndex((t) => t.abbr === uid) + 1;
  const userSeries = (po.all || []).filter((x) => x.a === uid || x.b === uid);
  const lastUser = userSeries[userSeries.length - 1];
  const ROUND_CN = { 0: '附加赛', 1: '首轮', 2: '分区半决赛', 3: '分区决赛', 4: '总决赛' };
  let userResult = '未进季后赛';
  if (lastUser) {
    userResult = po.champion === uid
      ? '总冠军'
      : lastUser.winner === uid
        ? `${ROUND_CN[lastUser.round]}晋级`
        : `止步${ROUND_CN[lastUser.round]}`;
  }

  const leaders = (key, n) => {
    const g = (p) => Math.max(1, p.st.gp);
    return rows.slice().sort((a, b) => b.st[key] / g(b) - a.st[key] / g(a)).slice(0, n)
      .map((p) => ({ id: p.id, name: p.name, team: p.team, val: p.st[key] / g(p) }));
  };

  const userRows = rows.filter((p) => p.team === uid);
  const review = {
    season: state.season,
    champion: finals,
    finals: finalSeries ? { a: finalSeries.a, b: finalSeries.b, wa: finalSeries.wa, wb: finalSeries.wb } : null,
    user: {
      team: uid, wins: userTeam.wins, losses: userTeam.losses, rank: userRank, result: userResult,
      roster: userRows.slice().sort((a, b) => score(b) - score(a)).slice(0, 5)
        .map((p) => ({ id: p.id, name: p.name, gp: p.st.gp, pts: p.st.pts / Math.max(1, p.st.gp), reb: p.st.reb / Math.max(1, p.st.gp), ast: p.st.ast / Math.max(1, p.st.gp) })),
    },
    awards: {
      mvp: aw.mvp && { id: aw.mvp.id, name: aw.mvp.name, team: aw.mvp.team },
      dpoy: aw.dpoy && { id: aw.dpoy.id, name: aw.dpoy.name, team: aw.dpoy.team },
      roy: aw.roy && { id: aw.roy.id, name: aw.roy.name, team: aw.roy.team },
      mip: aw.mip && { id: aw.mip.id, name: aw.mip.name, team: aw.mip.team },
      smoy: aw.smoy && { id: aw.smoy.id, name: aw.smoy.name, team: aw.smoy.team },
      fmvp: aw.fmvp && { id: aw.fmvp.id, name: aw.fmvp.name, team: aw.fmvp.team },
      allNBA: aw.allNBA.map((t) => t.map((p) => ({ id: p.id, name: p.name, team: p.team }))),
      allDef: aw.allDef.map((t) => t.map((p) => ({ id: p.id, name: p.name, team: p.team }))),
      allRookie: aw.allRookie.map((p) => ({ id: p.id, name: p.name, team: p.team })),
    },
    leaders: { pts: leaders('pts', 5), reb: leaders('reb', 5), ast: leaders('ast', 5), stl: leaders('stl', 5), blk: leaders('blk', 5) },
    standings: stand.slice(0, 8).map((t) => ({ abbr: t.abbr, wins: t.wins, losses: t.losses })),
  };
  review.story = Story.writeStory(state);
  state.review = review;

  // Owner end-of-season review (may trigger firing + unemployment interview hall)
  const ownerVerdict = Owner.endOfSeasonReview(state, review);
  review.ownerVerdict = ownerVerdict;

  state.history.unshift({
    season: state.season, champion: finals || '-',
    mvp: aw.mvp ? aw.mvp.name : '-',
    dpoy: aw.dpoy ? aw.dpoy.name : '-',
    roy: aw.roy ? aw.roy.name : '-',
    mip: aw.mip ? aw.mip.name : '-',
    fmvp: aw.fmvp ? aw.fmvp.name : '-',
    user: { team: uid, wins: userTeam.wins, losses: userTeam.losses, result: userResult },
    standings: review.standings,
    review,
  });
  if (state.history.length > 30) state.history.length = 30;
  state.history.forEach((h, i) => { if (i >= 10) delete h.review; });

  const nm = (x) => (x ? x.name : '-');
  pushInbox(state, {
    type: 'season',
    title: `${state.season - 1}-${String(state.season).slice(2)} 赛季总结`,
    body: `总冠军 ${finals || '-'}｜MVP ${nm(aw.mvp)}｜DPOY ${nm(aw.dpoy)}｜最佳新秀 ${nm(aw.roy)}｜FMVP ${nm(aw.fmvp)}。战绩 ${userTeam.wins}-${userTeam.losses}（${userResult}）。`,
    review: true,
  });

  // Aging + native 2K development
  const teamMentors = {};
  for (const abbr of Object.keys(state.teams)) {
    const rs = rosterOf(abbr, state.players);
    teamMentors[abbr] = rs.some((x) => (x.age || 25) >= 28 && (x.trait === 'leader' || x.trait === 'teamfirst'));
  }

  for (const p of state.players) {
    if (p.retired) continue;
    p.age += 1;
    p.exp = (p.exp || 0) + 1;
    if (p.exp >= 1) p.rookie = false;

    if (p.trueOvr != null && p.exp === 1 && p.ovr !== p.trueOvr) {
      const diff = p.trueOvr - p.ovr;
      p.ovr = clamp(Math.round(p.ovr + diff), 65, 98);
      ATTRS.forEach((k) => { p[k] = clamp(Math.round((p[k] || p.ovr) + diff), 40, 99); });
      delete p.trueOvr;
    }

    const truth = p.truePot || p.pot || p.ovr;
    const gap = Math.max(0, truth - p.ovr);
    const eth = p.workEthic == null ? 0.55 : p.workEthic;
    const ethMul = 0.68 + eth * 0.64;

    const tr = p.trait || Condition.assignTrait(p);
    let traitMul = 1.0;
    if (tr === 'gymrat') traitMul = 1.22;
    else if (tr === 'chill') traitMul = 0.80;
    else if (tr === 'diva' && (p.morale || 70) < 50) traitMul = 0.72;
    else if (tr === 'leader' || tr === 'competitor') traitMul = 1.05;
    const mentorBonus = (p.age <= 22 && p.team && (teamMentors[p.team] || (p.mentorBoost || 0) > 0)) ? 1.12 : 1.0;

    const mpg = p.st && p.st.gp ? p.st.min / p.st.gp : 0;
    let opp = mpg >= 28 ? 1.20 : mpg >= 22 ? 1.05 : mpg >= 15 ? 0.86 : mpg >= 8 ? 0.66 : mpg >= 3 ? 0.48 : 0.25;
    if (p.age <= 23 && p.team) {
      const floorOpp = tr === 'gymrat' ? 0.78 : (p.lateBloomer || p.gem) ? 0.72 : 0.58;
      opp = Math.max(opp, floorOpp);
    }
    const tsRaw = p.st && p.st.fga ? p.st.pts / (2 * (p.st.fga + 0.44 * p.st.fta) || 1) : 0.55;
    const eff = clamp(0.84 + (tsRaw - 0.54) * 0.9, 0.68, 1.18);

    let delta = 0;
    if (p.bustType === 'mental' && p.age <= 25 && ((p.morale || 70) < 55 || RNG.chance(0.42))) {
      delta = -Math.round(RNG.range(0, 1.8));
    } else if (p.lateBloomer && p.age <= 21) {
      delta = Math.min(gap, RNG.range(1.5, 3.2));
    } else if (p.lateBloomer && p.age <= 26) {
      delta = Math.min(gap, RNG.range(3.2, 6.2));
    } else if (p.lateBloomer && p.age <= 28) {
      delta = Math.min(gap, RNG.range(1.0, 2.8));
    } else if (p.age <= 23) {
      delta = Math.min(gap, 1.2 + RNG.range(0.4, 4.0));
    } else if (p.age <= 26) {
      delta = Math.min(gap, RNG.range(0.4, 2.5));
    } else if (p.age <= 29) {
      delta = Math.round(RNG.range(-1, 1));
    } else if (p.age <= 32) {
      delta = -Math.round(RNG.range(0, 1.6));
    } else if (p.age <= 35) {
      delta = -Math.round(RNG.range(1, 2.4));
    } else {
      delta = -Math.round(RNG.range(1.5, 3.8));
    }

    if (delta > 0) delta = Math.min(gap, Math.round(delta * opp * eff * ethMul * traitMul * mentorBonus));
    else delta = Math.round(delta * (0.75 + Math.min(1.2, mpg / 30) * 0.5));

    const before = p.ovr;
    const devMul = Staff.coachDev(state.teams[p.team] && state.teams[p.team].coach);
    const grown = delta > 0 ? Math.min(gap, delta * devMul) : delta;
    p.ovr = clamp(Math.round(p.ovr + grown), 65, 99);
    const shift = p.ovr - before;
    ATTRS.forEach((k) => {
      if (k === 'three' && (p.three || 60) < 58) {
        // Keep blue-collar non-shooters from magically becoming snipers
        p.three = clamp((p.three || 50) + Math.min(1, Math.max(-2, shift)), 35, 57);
      } else {
        p[k] = clamp((p[k] || p.ovr) + shift, 42, 99);
      }
    });
    if (p.truePot) p.pot = clamp(Math.round(p.pot + (p.truePot - p.pot) * 0.48), p.ovr, 99);
    else if (p.age <= 23) p.pot = clamp(Math.max(p.ovr, p.pot + Math.round(RNG.range(0, 2))), p.ovr, 99);

    p.mentorBoost = 0;
    p.frictionWith = null;
    p.frictionDays = 0;
    p.peak = Math.max(p.peak || 0, p.ovr);
    if (p.injDays > 0) p.injDays = Math.max(0, p.injDays - 60);
    if (p.injDays === 0) p.injury = null;
    p.years = (p.years || 1) - 1;

    if (p.age >= 37 && (p.ovr < 79 || RNG.chance(0.35))) {
      const peak = Math.max(p.peak || 0, p.ovr);
      if (peak >= 89) {
        state.legends = state.legends || [];
        state.legends.push({ name: p.name, pos: p.pos, ovr: peak, arch: Scout.archetype(p), season: state.season });
        if (state.legends.length > 80) state.legends.shift();
      }
      p.retired = true; p.team = null;
    }
  }

  // Expiring contracts
  const fa = [];
  for (const p of state.players) {
    if (p.retired || !p.team) continue;
    if (p.years <= 0) {
      p.birdTeam = p.team; p.team = null; p.salary = 0; p.years = 0; p.opt = 0;
      p.moraleMod = 0; p.tradeRequest = false; p.morale = 68;
      fa.push(p);
    }
  }

  aiResign(state, fa);
  state.freeAgents = fa.map((p) => p.id);

  const mine = fa.filter((p) => p.birdTeam === state.userTeam);
  if (mine.length) {
    pushInbox(state, {
      type: 'resign',
      title: `${mine.length} 名球员合同到期`,
      body: `你可以用鸟权续约（不受工资帽限制，但不能超过第二围裙）：${mine.map((p) => p.name).join('、')}。`,
    });
  }

  state.phase = 'offseason';
  state.off = { step: 'draft', drafted: false, faDone: false };
  state.date = `${state.season}-06-25`;
  state.draftClass = makeDraftClass(state.season, state);
  state._draftOrder = null;
  state._draftOrderSeason = null;
  state._draftResults = [];
  state._draftSlot = 1;
  state.playoffsDone = true;

  // Draw the NBA Draft Lottery immediately upon entering offseason so user sees exact slots
  // and can trade up/down or target workouts BEFORE starting the draft!
  const lot = Draft.initLottery(state);
  const top4 = lot.r1.slice(0, 4).map((r) => `#${r.slot} ${ZH.teamShort(r.owner)}${r.orig !== r.owner ? `(原${ZH.teamShort(r.orig)})` : ''}`).join('、');
  const myR1 = lot.r1.filter((r) => r.owner === state.userTeam).map((r) => `#${r.slot}`);
  const myR2 = lot.r2.filter((r) => r.owner === state.userTeam).map((r) => `#${r.slot + 30}`);
  const mySummary = myR1.length || myR2.length
    ? `我方本届精确签位：${[...myR1.map((s) => `首轮 ${s}`), ...myR2.map((s) => `次轮 ${s}`)].join('、')}。`
    : '我方本届暂无选秀签位（可在开选前前往交易市场换取签位）。';

  pushNews(state, {
    kind: 'owner',
    headline: `🎰 ${state.season} 乐透抽签出炉：前四顺位 ${top4}`,
    body: `${mySummary} 现在可在选秀大厅查看完整顺位表、提前试训新秀，或去交易市场向上/向下交易签位！`,
    teams: lot.r1.slice(0, 4).map((r) => r.owner),
  });
  pushInbox(state, {
    type: 'season',
    title: `🎰 ${state.season} 乐透抽签结果已出炉`,
    body: `前四顺位：${top4}。${mySummary} 可先考察试训或交易签位，再开启选秀！`,
  });
  pushInbox(state, {
    type: 'season',
    title: `${state.season - 1}-${String(state.season).slice(2)} 赛季结束`,
    body: `总冠军：${finals || '-'}。休赛期三步引导已就绪：查看签位/选秀 → 自由市场 → 开启新赛季。`,
  });
}

export function startNewSeason(state, buildScheduleFn) {
  if (state.owner && state.owner.fired) {
    return { ok: false, msg: '你尚未确定新东家，请先在「失业面试大厅」接受一支球队的邀请。' };
  }
  if (state.off && !state.off.drafted) {
    Draft.runDraft(state, true);
  }
  FA.aiFreeAgency(state);

  state.players.forEach((p) => { if (!p.retired) p.ovrStart = p.ovr; });
  Staff.tickStaff(state);
  Staff.refreshStaffMarket(state, true);

  // 1) Resolve player options
  for (const p of state.players) {
    if (p.opt === 1 && p.years === 1) { p.team = null; p.salary = 0; p.years = 0; p.opt = 0; }
  }

  // 2) Trim rosters > 15 while protecting rookies & young high-potential players
  const keepScore = (p) => (p.ovr || 70)
    + ((p.exp || 0) <= 1 ? 10 : 0)
    + ((p.age || 25) <= 22 ? 8 : (p.age || 25) <= 24 ? 4 : 0)
    + Math.max(0, (p.pot || p.ovr || 70) - (p.ovr || 70)) * 0.6
    - ((p.age || 25) >= 32 && (p.ovr || 70) < 75 ? 6 : 0);

  for (const abbr of Object.keys(state.teams)) {
    const roster = rosterOf(abbr, state.players).sort((a, b) => keepScore(a) - keepScore(b));
    let guard = 0;
    while (roster.length > 15 && guard++ < 30) {
      const cut = roster.shift();
      cut.team = null; cut.salary = 0; cut.years = 0; cut.opt = 0;
      pushTx(state, '裁员', `${abbr} 裁掉 ${cut.name}`);
      if (abbr === state.userTeam) {
        pushInbox(state, { type: 'cut', title: `阵容超编，已裁掉 ${cut.name}`, body: '新赛季名单上限 15 人。' });
      }
    }
  }

  // 3) Fill thin rosters with minimum deals
  for (const abbr of Object.keys(state.teams)) {
    const target = abbr === state.userTeam ? 13 : 14;
    const roster = rosterOf(abbr, state.players);
    let guard = 0;
    while (roster.length < target && guard++ < 40) {
      const p = listFreeAgents(state)[0];
      if (!p) break;
      p.team = abbr; p.salary = CAP.min; p.years = 1; p.opt = 0;
      roster.push(p);
      pushTx(state, '签约', `${abbr} 底薪签下 ${p.name}`);
    }
  }
  for (const p of state.players) { if (!p.team) p.birdTeam = null; }

  for (const t of Object.values(state.teams)) {
    if (t.dead && t.dead.length) {
      t.dead.forEach((d) => { d.years = (d.years || 1) - 1; });
      t.dead = t.dead.filter((d) => d.years > 0);
    }
    t.hardCap = null;
    t.recent = [];
    t.lastGameDate = null;
    t.wins = 0; t.losses = 0; t.pf = 0; t.pa = 0; t.streak = 0;
  }

  state.season += 1;
  state.phase = 'regular';
  state.date = `${state.season - 1}-10-20`;
  setDeadline(state);
  state.offers = [];
  state.nego = [];
  state.playoffs = null;
  state.off = null;
  state._board = null;
  state._boardKey = null;
  state._aiEvalMark = null;
  state.aiTradesThisSeason = 0;

  // Populate pick ledger 5 years ahead
  const abbrs = Object.keys(state.teams);
  for (let yr = state.season; yr <= state.season + 5; yr++) {
    for (const round of [1, 2]) {
      for (const abbr of abbrs) {
        const exists = state.picks.some((pk) => pk.year === yr && pk.round === round && pk.orig === abbr);
        if (!exists) {
          state.picks.push({
            id: `${yr}-${round}-${abbr}`, year: yr, round, orig: abbr, owner: abbr,
            prot: null, swap: null, note: '', simplified: true,
          });
        }
      }
    }
  }

  state.games = buildScheduleFn(Object.values(state.teams).map((t) => ({ ...t, abbr: t.abbr })), state.date);
  state.players.forEach((p) => {
    p.st = blankLine();
    p.pst = blankLine();
    p.fst = blankLine();
    p.fatigue = 0;
    p.recent = [];
    p.form = 0;
    p.restNextGame = false;
    p.noPlayoffs = false;
    p.buyoutFrom = null;
    p.buyoutSeason = null;
  });

  // Cap total active pool to avoid unbounded inflation
  const active = state.players.filter((p) => !p.retired);
  const excess = Math.max(0, active.length - 575);
  if (excess > 0) {
    active.filter((p) => !p.team).sort((a, b) => a.ovr - b.ovr).slice(0, excess).forEach((p) => { p.retired = true; });
  }

  // Refresh owner direction meeting for new season (preserve trust if staying at same club)
  const prevTrust = state.owner && state.owner.team === state.userTeam ? state.owner.trust : 70;
  const prevBad = state.owner && state.owner.team === state.userTeam ? state.owner.badSeasons : 0;
  const nextOwner = Owner.createOwnerForTeam(state, state.userTeam, prevTrust);
  nextOwner.badSeasons = prevBad;
  nextOwner.pendingDirection = true;
  state.owner = nextOwner;

  // Fresh AI cycle evaluation for opening night
  AILeague.evaluateLeague(state, 'opening');

  pushInbox(state, {
    type: 'season',
    title: `${state.season - 1}-${String(state.season).slice(2)} 赛季揭幕`,
    body: '新赛季揭幕！请先与老板完成开季定调会谈。',
  });
  return { ok: true };
}

export const Season = { finishSeason, startNewSeason };
