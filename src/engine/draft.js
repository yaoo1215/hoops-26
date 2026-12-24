/* Draft engine (native 2K scale 60-99):
   - Anti-streak draft class quality (weak / normal / strong / historic)
   - Three authentic high-pick bust archetypes (overhyped / mental / glass)
   - True Round-2 hidden gems & rare franchise super-gems
   - Real 2028-2031 swap & protection resolution via picks-ledger.js */
import { RNG, clamp } from './core.js';
import { Picks } from '../data/picks-ledger.js';
import { Scout } from './scout.js';
import { computeShotProfile } from './profile.js';

const FIRST = ['Jalen', 'Marcus', 'Tyrese', 'Amari', 'Cameron', 'Devin', 'Isaiah', 'Kobe', 'Malik', 'Darius', 'Elijah', 'Trey', 'Zion', 'Omar', 'Andre', 'Kyle', 'Noah', 'Luka', 'Mateo', 'Nikola', 'Dimitri', 'Yuki', 'Kwame', 'Tariq', 'Rashad', 'Cole', 'Bryce', 'Xavier', 'Jaden', 'Terrance'];
const LAST = ['Washington', 'Bridges', 'Hayes', 'Okafor', 'Carter', 'Bennett', 'Rivers', 'Sanders', 'Petrovic', 'Ndiaye', 'Tanaka', 'Moreau', 'Silva', 'Kovac', 'Freeman', 'Dixon', 'Watson', 'Boone', 'Ellis', 'Prince', 'Holloway', 'Vasquez', 'Adebayo', 'Mensah', 'Langford', 'Sutton', 'Reyes', 'Novak', 'Barlow', 'Griffin'];

const ATTRS = ['ins', 'mid', 'three', 'ft', 'pass', 'handle', 'oiq', 'diq', 'pdef', 'idef', 'reb', 'spd', 'str', 'sta', 'dur'];

export const DRAFT_TIERS = {
  weak: {
    id: 'weak', label: '选秀小年', pill: 'o',
    desc: '本届缺乏公认建队核心，乐透成材率偏低，更考验选秀眼光与中后段淘金。',
    strength: [0.05, 0.28], topOvr: [74, 77], topPotBonus: [6, 10], blueCap: 1,
  },
  normal: {
    id: 'normal', label: '均衡之年', pill: 'b',
    desc: '头部有一两位准全明星坯子，首轮中后段与次轮藏着不少实用拼图。',
    strength: [0.38, 0.66], topOvr: [76, 80], topPotBonus: [9, 13], blueCap: 2,
  },
  strong: {
    id: 'strong', label: '选秀大年', pill: 'g',
    desc: '前五顺位天赋出众，乐透区深度扎实，适合手握高顺位签重建。',
    strength: [0.72, 0.90], topOvr: [79, 82], topPotBonus: [11, 15], blueCap: 3,
  },
  historic: {
    id: 'historic', label: '历史级大年', pill: 'g',
    desc: '十年一遇的超级选秀年，状元与前五可能诞生划时代超巨！',
    strength: [0.92, 1.0], topOvr: [81, 85], topPotBonus: [12, 16], blueCap: 4,
  },
};

function pickDraftTier(prevTier) {
  const r = RNG.next();
  if (prevTier === 'strong' || prevTier === 'historic') {
    if (r < 0.44) return DRAFT_TIERS.weak;
    if (r < 0.94) return DRAFT_TIERS.normal;
    return DRAFT_TIERS.strong;
  }
  if (prevTier === 'weak') {
    if (r < 0.20) return DRAFT_TIERS.weak;
    if (r < 0.68) return DRAFT_TIERS.normal;
    if (r < 0.92) return DRAFT_TIERS.strong;
    return DRAFT_TIERS.historic;
  }
  if (r < 0.32) return DRAFT_TIERS.weak;
  if (r < 0.78) return DRAFT_TIERS.normal;
  if (r < 0.95) return DRAFT_TIERS.strong;
  return DRAFT_TIERS.historic;
}

function rollProspectTrait(isFragile) {
  if (isFragile) return 'fragile';
  const r = RNG.next();
  if (r < 0.18) return 'gymrat';
  if (r < 0.36) return 'teamfirst';
  if (r < 0.54) return 'competitor';
  if (r < 0.74) return 'chill';
  if (r < 0.87) return 'leader';
  return 'diva';
}

function blankLine() {
  return { gp: 0, min: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0 };
}

function makeProspect(season, rank, tierObj, strength) {
  const pos = RNG.pick(['PG', 'SG', 'SF', 'PF', 'C']);
  const h = pos === 'C' ? 82 + RNG.int(6) : pos === 'PF' ? 79 + RNG.int(5) : pos === 'SF' ? 77 + RNG.int(4) : 74 + RNG.int(4);
  const elite = Math.max(0, (60 - rank) / 59);
  const normS = (strength - tierObj.strength[0]) / Math.max(0.05, tierObj.strength[1] - tierObj.strength[0]);
  const topOvr = tierObj.topOvr[0] + (tierObj.topOvr[1] - tierObj.topOvr[0]) * normS;
  const ovr = clamp(Math.round(67 + (topOvr - 67) * Math.pow(elite, 0.85) + RNG.range(-1.8, 1.8)), 66, 86);
  const potTop = tierObj.topPotBonus[0] + RNG.range(0, tierObj.topPotBonus[1] - tierObj.topPotBonus[0]);
  const upside = 2 + Math.round(Math.pow(elite, 1.15) * potTop + RNG.range(0, 4));
  const pot = clamp(ovr + upside, ovr, 98);

  const big = pos === 'C' ? 1 : pos === 'PF' ? 0.7 : 0;
  const guard = pos === 'PG' ? 1 : pos === 'SG' ? 0.8 : pos === 'SF' ? 0.4 : 0;
  const r = (v) => clamp(Math.round(v + RNG.range(-3, 3)), 45, 95);
  const r3 = (v) => clamp(Math.round(v + RNG.range(-4, 4)), 36, 95);

  // Explicit offensive style divergence for rookies (blue-collar vs stretch bigs, mid-range vs Moreyball)
  let threeVal = r3(ovr + 2 - big * 26);
  let midVal = r(ovr - 2);
  let insVal = r(ovr - 4 + big * 10);
  if (pos === 'C') {
    const roll = RNG.next();
    if (roll < 0.45) {
      // Blue-collar rim-running center
      threeVal = r3(40 + RNG.int(14));
      insVal = r(ovr + 8);
    } else if (roll < 0.75) {
      // Stretch 5
      threeVal = r3(76 + RNG.int(11));
      insVal = r(ovr + 2);
    } else {
      // Post scorer
      threeVal = r3(60 + RNG.int(12));
      midVal = r(ovr + 4);
      insVal = r(ovr + 9);
    }
  } else if (pos === 'PF') {
    const roll = RNG.next();
    if (roll < 0.30) threeVal = r3(48 + RNG.int(10));
    else if (roll < 0.72) threeVal = r3(76 + RNG.int(11));
  } else {
    const roll = RNG.next();
    if (roll < 0.25) {
      // Mid-range master
      midVal = r(ovr + 9);
      threeVal = r3(ovr - 4);
    } else if (roll < 0.55) {
      // Moreyball 3PT sniper
      threeVal = r3(ovr + 8);
      midVal = r(ovr - 8);
    }
  }

  const injuryRisk = RNG.chance(0.15) ? RNG.range(0.38, 0.72) : RNG.range(0, 0.16);
  const trait = rollProspectTrait(injuryRisk >= 0.45);
  const workEthic = trait === 'gymrat' ? RNG.range(0.72, 0.96)
    : trait === 'chill' ? RNG.range(0.18, 0.48)
    : trait === 'diva' ? RNG.range(0.22, 0.65)
    : RNG.range(0.38, 0.85);

  const prospect = {
    id: `d${season}-${Math.floor(RNG.next() * 1e9)}`,
    name: `${RNG.pick(FIRST)} ${RNG.pick(LAST)}`,
    team: null, pos, age: 19 + RNG.int(3), h, w: 190 + Math.round(h * 0.9) + RNG.int(20),
    college: RNG.pick(['杜克', '肯塔基', '堪萨斯', '冈萨加', 'UCLA', '贝勒', '亚利桑那', '奥本', '密歇根', '北卡', '皇马', '梅加', '点燃队']),
    exp: 0, jersey: '', photo: '', salary: 0, years: 0, opt: 0,
    ovr, pot, trueOvr: ovr, truePot: pot,
    trait, lateBloomer: false, gem: false, bust: false, bustType: null,
    injuryRisk, workEthic, sq: 50,
    ins: insVal,
    mid: midVal,
    three: threeVal,
    ft: r(ovr - 2),
    pass: r(ovr - 5 + guard * 8),
    handle: r(ovr - 4 + guard * 9 - big * 14),
    oiq: r(ovr - 5),
    diq: r(ovr - 8),
    pdef: r(ovr - 9 + guard * 5 - big * 8),
    idef: r(ovr - 10 + big * 14),
    reb: r(ovr - 12 + big * 18),
    spd: r(ovr - 2 + guard * 8 - big * 15),
    str: r(ovr - 6 + big * 12),
    sta: r(82),
    dur: r(trait === 'fragile' ? 62 : 82),
    st: blankLine(), pst: blankLine(), fst: blankLine(),
    injDays: 0, morale: 75, fatigue: 0, recent: [], moraleMod: 0, rookie: true,
  };
  const prof = computeShotProfile(prospect);
  prospect.tendency = prof.tendency;
  prospect.offRole = prof.offRole;
  return prospect;
}

export function makeDraftClass(season, stateRef) {
  const prevTier = stateRef && stateRef.lastDraftTier ? stateRef.lastDraftTier : null;
  const tier = pickDraftTier(prevTier);
  const strength = RNG.range(tier.strength[0], tier.strength[1]);
  if (stateRef) {
    stateRef.lastDraftTier = tier.id;
    stateRef.draftMeta = { season, tier: tier.id, label: tier.label, pill: tier.pill, desc: tier.desc, strength };
  }

  const list = [];
  for (let i = 0; i < 60; i++) list.push(makeProspect(season, i + 1, tier, strength));

  // 1) High-pick busts (2-3 in lottery)
  const byTrue = list.slice().sort((a, b) => (b.trueOvr + b.truePot * 0.48) - (a.trueOvr + a.truePot * 0.48));
  const lottery = byTrue.slice(0, 14);
  const nBust = tier.id === 'weak' ? (3 + (RNG.chance(0.5) ? 1 : 0)) : (2 + (RNG.chance(0.55) ? 1 : 0));
  const busts = [];
  for (let i = 0; i < nBust; i++) {
    let cand = lottery.filter((p) => !busts.includes(p));
    if (i === 0) cand = cand.filter((p) => lottery.indexOf(p) < 6);
    else if (i === 1 && tier.id === 'weak') cand = cand.filter((p) => lottery.indexOf(p) < 8);
    else cand = cand.filter((p) => lottery.indexOf(p) >= 5);
    if (!cand.length) cand = lottery.filter((p) => !busts.includes(p));
    const pick = RNG.pick(cand);
    if (!pick) break;

    pick._hypedOvr = pick.trueOvr;
    pick._hypedPot = pick.truePot;
    const bRoll = RNG.next();
    if (bRoll < 0.45) {
      pick.bustType = 'overhyped';
      pick.trueOvr = clamp(Math.round(pick.trueOvr - RNG.range(6, 10)), 67, 73);
      pick.truePot = clamp(Math.round(pick.trueOvr + RNG.range(1, 4)), pick.trueOvr, 76);
    } else if (bRoll < 0.75) {
      pick.bustType = 'mental';
      pick.trait = RNG.chance(0.65) ? 'diva' : 'chill';
      pick.workEthic = RNG.range(0.06, 0.20);
      pick.trueOvr = clamp(Math.round(pick.trueOvr - RNG.range(4, 7)), 69, 75);
      pick.truePot = clamp(Math.round(pick.trueOvr + RNG.range(1, 3)), pick.trueOvr, 78);
    } else {
      pick.bustType = 'glass';
      pick.trait = 'fragile';
      pick.injuryRisk = RNG.range(0.60, 0.88);
      pick.dur = clamp(Math.round(RNG.range(52, 65)), 50, 66);
      pick.trueOvr = clamp(Math.round(pick.trueOvr - RNG.range(2, 4)), 72, 79);
      pick.truePot = clamp(Math.round(pick.trueOvr + RNG.range(4, 7)), pick.trueOvr, 85);
    }
    pick.bust = true;
    busts.push(pick);
  }

  // 2) True Round-2 hidden gems (projected 31-60)
  const r2Pool = byTrue.slice(33);
  const gems = [];
  const nSleepers = 1 + (RNG.chance(0.65) ? 1 : 0);
  for (let i = 0; i < nSleepers; i++) {
    const cand = r2Pool.filter((p) => !gems.includes(p));
    if (!cand.length) break;
    const g = RNG.pick(cand);
    g.gem = true;
    g.lateBloomer = RNG.chance(0.6);
    g.trueOvr = 73 + RNG.int(4);
    g.truePot = 85 + RNG.int(6);
    g.trait = RNG.pick(['gymrat', 'teamfirst', 'competitor', 'leader']);
    g.workEthic = RNG.range(0.70, 0.94);
    gems.push(g);
  }
  if (RNG.chance(0.45)) {
    const cand = r2Pool.filter((p) => !gems.includes(p));
    if (cand.length) {
      const superGem = RNG.pick(cand);
      superGem.gem = true;
      superGem.superGem = true;
      superGem.lateBloomer = true;
      superGem.trueOvr = 73 + RNG.int(4);
      superGem.truePot = 92 + RNG.int(6);
      superGem.trait = RNG.pick(['gymrat', 'teamfirst', 'competitor']);
      superGem.workEthic = RNG.range(0.78, 0.96);
      gems.push(superGem);
    }
  }

  // 3) Pre-draft fog of war
  for (const p of list) {
    p.sq = clamp(Math.round(48 + RNG.range(-15, 18)), 25, 84);
    const err = ((100 - p.sq) / 100) * 4.5;
    let scoutOvr = clamp(Math.round(p.trueOvr + RNG.range(-err, err) * 0.6), 66, 86);
    let scoutPot = clamp(Math.round(p.truePot + RNG.range(-err, err)), scoutOvr, 98);

    if (p.bust) {
      scoutOvr = clamp(Math.round((p._hypedOvr || 78) + RNG.range(-1, 2)), 75, 84);
      scoutPot = clamp(Math.round((p._hypedPot || 88) + RNG.range(1, 5)), Math.max(85, scoutOvr + 6), 97);
      p.sq = clamp(Math.round(38 + RNG.range(0, 14)), 34, 54);
      delete p._hypedOvr; delete p._hypedPot;
    } else if (p.gem) {
      scoutOvr = clamp(67 + RNG.int(4), 66, 70);
      scoutPot = clamp(72 + RNG.int(5), scoutOvr + 3, 77);
      p.sq = clamp(Math.round(28 + RNG.range(0, 14)), 26, 44);
    }
    p.ovr = scoutOvr;
    p.pot = Math.max(scoutPot, scoutOvr);
  }

  const ranked = list.slice().sort((a, b) => b.pot - a.pot);
  let blue = 0;
  for (const p of ranked) {
    if (p.pot >= 90) {
      blue++;
      if (blue > tier.blueCap) p.pot = clamp(86 + Math.round(RNG.range(0, 3)), p.ovr, 89);
    }
  }

  const keyed = list.map((p) => ({ p, k: p.ovr * 0.55 + p.pot * 0.45 + RNG.range(-1.6, 1.6) }));
  keyed.sort((a, b) => b.k - a.k);
  return keyed.map((x, i) => ({ ...x.p, rank: i + 1, scout: null }));
}

export function revealDrafted(p) {
  if (!p) return;
  if (p.trueOvr != null && p.trueOvr !== p.ovr) {
    const shift = Math.round((p.trueOvr - p.ovr) * 0.7);
    p.ovr = clamp(p.ovr + shift, 65, 98);
    ATTRS.forEach((k) => {
      p[k] = clamp(Math.round((p[k] || p.ovr) + shift), 40, 99);
    });
  }
  if (p.truePot != null) {
    p.pot = clamp(Math.round(p.pot + (p.truePot - p.pot) * 0.25), p.ovr, 98);
  }
}

export function standingsList(state) {
  const rows = Object.values(state.teams).map((t) => ({
    ...t, gp: t.wins + t.losses,
    pct: t.wins + t.losses ? t.wins / (t.wins + t.losses) : 0,
    diff: t.pf - t.pa,
  }));
  rows.sort((a, b) => b.pct - a.pct || b.diff - a.diff || b.wins - a.wins);
  return rows;
}

export function draftOrder(state) {
  const stand = standingsList(state);
  const playoff = stand.slice(0, 16);
  const lottery = stand.slice(16).reverse();
  const weights = lottery.map((t, i) => Math.pow(0.94, i));
  const picked = [];
  for (let i = 0; i < 4; i++) {
    const total = weights.reduce((a, b, j) => (picked.includes(lottery[j].abbr) ? a : a + b), 0);
    let r = RNG.next() * total;
    for (let j = 0; j < lottery.length; j++) {
      if (picked.includes(lottery[j].abbr)) continue;
      r -= weights[j];
      if (r <= 0) { picked.push(lottery[j].abbr); break; }
    }
  }
  const restLottery = lottery.filter((t) => !picked.includes(t.abbr)).map((t) => t.abbr);
  const playoffsWorstFirst = playoff.slice().reverse().map((t) => t.abbr);
  return [...picked, ...restLottery, ...playoffsWorstFirst];
}

export function draftBoard(state, order, round) {
  if (state.season >= 2027 && round === 1) {
    return Picks.resolve(state.season, round, order).map((r) => {
      const rec = state.picks.find((q) => q.year === state.season && q.round === round && q.orig === r.orig);
      const prot = (rec && rec.prot) || r.prot || null;
      const inside = prot && r.slot >= prot[0] && r.slot <= prot[1];
      return {
        slot: r.slot, orig: r.orig, round,
        owner: inside ? r.orig : (rec ? rec.owner : r.owner),
        pick: rec || null, prot, protectedStay: !!inside,
        note: (rec && rec.note) || r.note || '',
      };
    });
  }
  return order.map((abbr, i) => {
    const rec = state.picks.find((q) => q.year === state.season && q.round === round && q.orig === abbr);
    const prot = rec && rec.prot ? rec.prot : null;
    const inside = prot && i + 1 >= prot[0] && i + 1 <= prot[1];
    return {
      slot: i + 1, orig: abbr, round,
      owner: inside ? abbr : (rec ? rec.owner : abbr),
      pick: rec || null, prot, protectedStay: !!inside,
      note: (rec && rec.note) || '',
    };
  });
}

export function initLottery(state) {
  if (state._draftOrder && state._draftOrderSeason === state.season) {
    return {
      order: state._draftOrder,
      r1: draftBoard(state, state._draftOrder, 1),
      r2: draftBoard(state, state._draftOrder, 2),
      locked: true,
    };
  }
  const order = draftOrder(state);
  state._draftOrder = order;
  state._draftOrderSeason = state.season;
  state._draftResults = [];
  state._draftSlot = 1;
  state._draftPosTaken = {};
  state._board = null;
  state._boardKey = null;
  return {
    order,
    r1: draftBoard(state, order, 1),
    r2: draftBoard(state, order, 2),
    locked: true,
  };
}

export function getProjectedBoards(state) {
  if (state._draftOrder && state._draftOrderSeason === state.season) {
    return {
      locked: true,
      order: state._draftOrder,
      r1: draftBoard(state, state._draftOrder, 1),
      r2: draftBoard(state, state._draftOrder, 2),
    };
  }
  // Live projection during regular season / playoffs (worst record or weakest roster first)
  const stand = standingsList(state);
  const anyGames = stand.some((t) => t.gp >= 3);
  let worstFirst;
  if (anyGames) {
    worstFirst = stand.slice().reverse().map((t) => t.abbr);
  } else {
    worstFirst = Object.keys(state.teams)
      .map((abbr) => {
        const rs = state.players.filter((p) => p.team === abbr && !p.retired).sort((a, b) => b.ovr - a.ovr).slice(0, 6);
        const avg = rs.length ? rs.reduce((a, p) => a + p.ovr, 0) / rs.length : 72;
        return { abbr, avg };
      })
      .sort((a, b) => a.avg - b.avg)
      .map((x) => x.abbr);
  }
  return {
    locked: false,
    order: worstFirst,
    r1: draftBoard(state, worstFirst, 1),
    r2: draftBoard(state, worstFirst, 2),
  };
}

export function draftSlot(state, order, slotNo) {
  const round = slotNo <= 30 ? 1 : 2;
  const idx = (slotNo - 1) % 30;
  const key = `${state.season}-${round}-${order.join('')}`;
  if (!state._board || state._boardKey !== key) {
    state._board = draftBoard(state, order, round);
    state._boardKey = key;
  }
  const row = state._board[idx];
  return { ...row, rank: idx + 1, swapped: row.orig !== order[idx] };
}

function needWeight(state, team, pos) {
  const rs = state.players.filter((p) => p.team === team && !p.retired);
  const same = rs.filter((p) => p.pos === pos);
  const young = same.filter((p) => p.age <= 25).length;
  const old = same.filter((p) => p.age >= 31).length;
  let w = 0;
  if (!same.length) w = 5;
  else if (same.length === 1) w = 2.5;
  else if (same.length === 2) w = 0.4;
  else if (same.length >= 4) w = -3;
  return w - young * 0.9 + old * 0.6;
}

export function pickDraftProspect(state, owner, pool, posTaken) {
  if (!pool || !pool.length) return null;
  const scoutR = Scout.staffRating(state, owner);
  const taken = (posTaken && (posTaken[owner] || (posTaken[owner] = {}))) || {};
  const noise = ((100 - scoutR) / 100) * 5;
  const scored = pool.slice(0, 20).map((p) => {
    let v = p.ovr * 0.4 + p.pot * 0.6 + RNG.range(-noise, noise);
    v += needWeight(state, owner, p.pos);
    v -= (taken[p.pos] || 0) * 3;
    v -= (p.injuryRisk || 0) * 2.5;
    v += p.age <= 19 ? 0.6 : 0;
    return { p, v };
  }).sort((a, b) => b.v - a.v);
  return scored[0] ? scored[0].p : pool[0];
}

export function runDraft(state, autoAll = false) {
  if (!state.draftClass) state.draftClass = makeDraftClass(state.season, state);
  if (!state._draftOrder || state._draftOrderSeason !== state.season) {
    state._draftOrder = draftOrder(state);
    state._draftOrderSeason = state.season;
    state._draftResults = [];
    state._draftSlot = 1;
    state._draftPosTaken = {};
  }
  const order = state._draftOrder;
  const results = state._draftResults;
  const posTaken = state._draftPosTaken;
  const draftedIds = new Set(results.map((r) => r.prospect.id));
  let pool = state.draftClass.filter((p) => !draftedIds.has(p.id))
    .sort((a, b) => (b.ovr * 0.45 + b.pot * 0.55) - (a.ovr * 0.45 + a.pot * 0.55));

  let slot = state._draftSlot || 1;
  while (slot <= 60 && pool.length) {
    const round = slot <= 30 ? 1 : 2;
    const ds = draftSlot(state, order, slot);
    const owner = ds.owner;
    const isUser = owner === state.userTeam;
    let prospect = null;
    if (isUser && !autoAll) {
      if (!state.pendingPick) {
        state._draftSlot = slot;
        return { results, order, slot, owner, ds, pool, done: false, awaitingUser: true };
      }
      prospect = pool.find((p) => p.id === state.pendingPick.id) || state.pendingPick;
      state.pendingPick = null;
    }
    if (!prospect) prospect = pickDraftProspect(state, owner, pool, posTaken);
    if (!prospect) break;

    const taken = posTaken[owner] || (posTaken[owner] = {});
    taken[prospect.pos] = (taken[prospect.pos] || 0) + 1;
    pool = pool.filter((p) => p.id !== prospect.id);
    prospect.team = owner;
    prospect.years = round === 1 ? 4 : 2;
    prospect.salary = Math.round((round === 1 ? 13500000 * Math.pow(0.94, slot - 1) : 2400000 * Math.pow(0.96, slot - 31)) / 1000) * 1000;
    prospect.opt = round === 1 ? 2 : 0;
    prospect.rookie = true;
    prospect.draftSlot = slot;
    prospect.draftYear = state.season;
    revealDrafted(prospect);
    state.players.push(prospect);
    if (ds.pick) ds.pick.used = true;
    results.push({ slot, round, owner, orig: ds.orig, prospect });
    slot++;
    state._draftSlot = slot;
  }

  state.off = state.off || {};
  state.off.drafted = true;
  state.off.step = 'fa';
  state.workouts = [];
  (state.draftClass || []).forEach((p) => { p.workedOut = false; });
  return { results, order, slot, done: true, awaitingUser: false };
}

export const Draft = {
  DRAFT_TIERS, makeDraftClass, revealDrafted, draftOrder, draftBoard, draftSlot,
  initLottery, getProjectedBoards, pickDraftProspect, runDraft,
};
