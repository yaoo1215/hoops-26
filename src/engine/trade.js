/* Trade engine: CBA cap matching, zero-salary loophole guard, TPE, NTC,
   autoBalanceTrade, shopAssets, randomTradeIdea, and offer lifecycle. Native 2K scale. */
import { CAP, RNG, clamp, fmtM, marketSalary, tradeValue, pickValue, rosterOf, payrollOf } from './core.js';
import { clearFriction } from './condition.js';
import { pushEvent, pushInbox, pushTx } from './events.js';
import { Picks } from '../data/picks-ledger.js';

const DAY = 86400000;
const addDays = (s, n) => new Date(new Date(`${s}T00:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);
const diffDays = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / DAY);

export function setDeadline(state) {
  state.deadline = `${state.season}-02-05`;
}

export function tradeBlocked(state) {
  if (state.phase === 'playoffs') return true;
  if (state.phase === 'regular' && state.deadline && state.date > state.deadline) return true;
  return false;
}

export function daysToDeadline(state) {
  if (!state.deadline || !state.date) return 0;
  return diffDays(state.date, state.deadline);
}

export function findTpe(state, team, id) {
  const t = state.teams[team];
  if (!t || !t.tpe) return null;
  return t.tpe.find((x) => x.id === id && x.expires >= state.date) || null;
}

export function teamPowerScore(state, abbr, yearOffset = 0) {
  const rs = rosterOf(abbr, state.players).sort((a, b) => b.ovr - a.ovr);
  const w = [0.25, 0.22, 0.18, 0.15, 0.11, 0.09];
  let rosterOvr = 72;
  if (rs.length) {
    let s = 0; let tw = 0;
    for (let i = 0; i < Math.min(6, rs.length); i++) { s += rs[i].ovr * w[i]; tw += w[i]; }
    rosterOvr = s / (tw || 1);
  }
  const top4 = rs.slice(0, 4);
  const coreAge = top4.length ? top4.reduce((a, p) => a + (p.age || 26), 0) / top4.length : 26;
  const corePot = top4.length ? top4.reduce((a, p) => a + (p.pot || p.ovr || 76), 0) / top4.length : 78;

  let futureOvr = rosterOvr;
  if (yearOffset > 0) {
    if (coreAge >= 29) futureOvr -= (coreAge - 28.5) * 0.85 * Math.min(yearOffset, 4);
    else if (coreAge <= 24.5 && corePot >= 84) futureOvr += 0.75 * Math.min(yearOffset, 3);
  }

  const t = state.teams[abbr];
  const gp = t ? (t.wins + t.losses) : 0;
  const winPct = gp > 0 ? t.wins / gp : 0.5;
  const recordEquiv = 72 + (winPct - 0.5) * 28;
  const recWeight = yearOffset === 0
    ? clamp(gp / 20, 0, 0.82)
    : yearOffset === 1
      ? clamp(gp / 25, 0, 0.35)
      : yearOffset === 2
        ? clamp(gp / 35, 0, 0.12)
        : 0;
  return futureOvr * (1 - recWeight) + recordEquiv * recWeight;
}

export function projectPickSlot(state, pk) {
  if (!pk) return { slot: 15, locked: false };
  const yOff = Math.max(0, pk.year - state.season);

  // If offseason lottery is already drawn for current draft year, use exact locked slot!
  if (pk.year === state.season && state._draftOrder && state._draftOrderSeason === state.season) {
    if (pk.round === 1) {
      const resolved = Picks.resolve(state.season, 1, state._draftOrder);
      const row = resolved.find((r) => r.orig === pk.orig);
      if (row) return { slot: row.slot, displaySlot: row.slot, locked: true };
    }
    const idx = state._draftOrder.indexOf(pk.orig);
    if (idx >= 0) {
      const s = pk.round === 2 ? 31 + idx : idx + 1;
      return { slot: s, displaySlot: s, locked: true };
    }
  }

  // Rank all 30 teams worst -> best for the target yearOffset (worst = #1, best = #30)
  const abbrs = Object.keys(state.teams);
  const ranked = abbrs
    .map((a) => ({ a, s: teamPowerScore(state, a, yOff) }))
    .sort((x, y) => x.s - y.s);
  const idx = ranked.findIndex((x) => x.a === pk.orig);
  let slot1 = idx >= 0 ? idx + 1 : 15;

  // For future 1st-round picks, uncertainty pulls extreme slots gradually toward the lottery middle (~13.5)
  if (pk.round === 1 && yOff > 0) {
    const reg = Math.min(0.55, 0.14 * yOff);
    slot1 = clamp(slot1 * (1 - reg) + 13.5 * reg, 1, 30);
  }
  return {
    slot: pk.round === 2 ? 30 + Math.round(slot1) : slot1,
    displaySlot: pk.round === 2 ? 30 + Math.round(slot1) : Math.round(slot1),
    locked: false,
  };
}

export function pickAssetValue(state, pk) {
  if (!pk) return 0;
  const proj = projectPickSlot(state, pk);
  const yOff = Math.max(0, pk.year - state.season);
  const prot = pk.prot || Picks.protOf(pk.year, pk.round, pk.orig);
  const protectedHeavy = !!(prot && prot[1] >= 10);
  let v = pickValue(proj.slot, yOff, { protectedHeavy });
  if (prot) {
    const inside = proj.slot >= prot[0] && proj.slot <= prot[1];
    if (inside) v *= 0.42;
    else if (proj.slot <= prot[1] + 5) v *= 0.78;
  }
  return v;
}

export function assetValue(state, x) {
  if (!x) return 0;
  if (x.kind === 'pick') {
    const pk = state.picks.find((q) => q.id === x.id);
    return pickAssetValue(state, pk);
  }
  if (x.kind === 'tpe') return 0;
  const p = x.player || state.players.find((q) => q.id === x.id);
  return p ? tradeValue(p) : 0;
}

export function makePlayerAsset(p) {
  return { kind: 'player', id: p.id, name: p.name, salary: p.salary || 0, ovr: p.ovr };
}

export function makePickAsset(pk) {
  return { kind: 'pick', id: pk.id, name: `${pk.year} ${pk.orig} ${pk.round === 1 ? '首轮' : '次轮'}`, year: pk.year, round: pk.round };
}

/* CBA salary matching & roster limit validation.
   Strictly seals the zero-salary over-cap loophole: a team over the cap sending $0 salary
   can only absorb minimum contracts (or use cap space / a valid TPE). */
export function tradeLegal(state, teamA, teamB, outA, outB) {
  if (!teamA || !teamB || teamA === teamB) return { ok: false, msg: '请选择两支不同球队' };
  const sizeOf = (t) => rosterOf(t, state.players).length;
  const cnt = (list) => list.filter((x) => x.kind === 'player').length;
  if (sizeOf(teamA) - cnt(outA) + cnt(outB) > 15) {
    return { ok: false, msg: `${teamA} 名单会超过 15 人（当前 ${sizeOf(teamA)} 人），先裁人再谈` };
  }
  if (sizeOf(teamB) - cnt(outB) + cnt(outA) > 15) {
    return { ok: false, msg: `${teamB} 名单会超过 15 人（当前 ${sizeOf(teamB)} 人）` };
  }
  if (sizeOf(teamA) - cnt(outA) + cnt(outB) < 5 || sizeOf(teamB) - cnt(outB) + cnt(outA) < 5) {
    return { ok: false, msg: '交易后球队可用人数不能少于 5 人' };
  }

  const salOf = (list) => list.filter((x) => x.kind === 'player').reduce((a, x) => {
    const p = state.players.find((q) => q.id === x.id);
    return a + (p ? (p.salary || 0) : (x.salary || 0));
  }, 0);

  const salOutA = salOf(outA);
  const salOutB = salOf(outB);
  const salInA = salOutB;
  const salInB = salOutA;
  const payA = payrollOf(teamA, state.players, state);
  const payB = payrollOf(teamB, state.players, state);
  const roomA = CAP.cap - payA + salOutA;
  const roomB = CAP.cap - payB + salOutB;

  const checkSide = (abbr, pay, salOut, salIn, room, outs, oppOuts) => {
    if (salIn === 0) return { ok: true };
    const t = state.teams[abbr];
    if (t && t.hardCap === 'apron1' && pay - salOut + salIn > CAP.apron1) {
      return { ok: false, msg: `${abbr} 处于第一围裙硬帽限制，交易后薪资将超线` };
    }
    const tpeAsset = outs.find((x) => x.kind === 'tpe');
    if (tpeAsset) {
      const tpe = findTpe(state, abbr, tpeAsset.id);
      if (!tpe) return { ok: false, msg: '交易特例已过期' };
      if (salOut > 0) return { ok: false, msg: '用交易特例吃人时不能再送出球员薪水' };
      if (oppOuts.filter((x) => x.kind === 'player').length > 1) return { ok: false, msg: '一个交易特例只能吃一名球员' };
      if (salIn > tpe.amount) return { ok: false, msg: `交易特例只有 ${fmtM(tpe.amount)}，吃不下 ${fmtM(salIn)}` };
      return { ok: true };
    }
    // Second apron teams cannot aggregate salaries or take back more than 100%
    const overApron2 = pay > CAP.apron2;
    const matchCap = salOut === 0
      ? Math.max(room, CAP.min + 50000)
      : overApron2
        ? Math.max(room, salOut)
        : Math.max(room, salOut * 1.25 + 250000);
    if (salIn <= matchCap) return { ok: true };
    return {
      ok: false,
      msg: `${abbr} 薪资配平失败：最多可接 ${fmtM(Math.max(0, matchCap))}（当前需接 ${fmtM(salIn)}）`,
    };
  };

  const cA = checkSide(teamA, payA, salOutA, salInA, roomA, outA, outB);
  if (!cA.ok) return cA;
  const cB = checkSide(teamB, payB, salOutB, salInB, roomB, outB, outA);
  if (!cB.ok) return cB;
  return { ok: true };
}

export function evaluateTrade(state, teamA, teamB, outA, outB) {
  const legal = tradeLegal(state, teamA, teamB, outA, outB);
  if (!legal.ok) return { accept: false, msg: legal.msg, ratio: 0, vA: 0, vB: 0 };
  const vA = outA.reduce((a, x) => a + assetValue(state, x), 0);
  const vB = outB.reduce((a, x) => a + assetValue(state, x), 0);
  if (!outA.length && !outB.length) return { accept: false, msg: '请先选择双方筹码', ratio: 0, vA: 0, vB: 0 };
  if (!outB.length) return { accept: false, msg: '对方不会白送球员', ratio: 99, vA, vB };

  // Enforce no-trade clauses when destination team is struggling
  const checkNtc = (outs, destAbbr) => {
    const dt = state.teams[destAbbr];
    const dg = dt ? (dt.wins + dt.losses) : 0;
    const dPct = dg >= 10 ? dt.wins / dg : 0.52;
    if (dPct >= 0.48) return null;
    for (const x of outs) {
      if (x.kind !== 'player') continue;
      const p = state.players.find((q) => q.id === x.id);
      if (p && p.noTrade && !p.tradeRequest) return p;
    }
    return null;
  };
  const ntcHit = checkNtc(outA, teamB) || checkNtc(outB, teamA);
  if (ntcHit) {
    return { accept: false, msg: `${ntcHit.name} 拥有交易否决权，拒绝前往战绩低迷的球队。`, ratio: 0, vA, vB };
  }

  // Respect AI untouchables (unless heavily overpaid by 1.45x+)
  const profB = state.aiProfiles && state.aiProfiles[teamB];
  const untouchIds = new Set((profB && profB.untouchables) || []);
  const blockIds = new Set((profB && profB.tradeBlock) || []);

  const playersOutB = outB.filter((x) => x.kind === 'player');
  let bestOut = 0;
  let touchesUntouchable = false;
  let onBlockCount = 0;
  for (const x of playersOutB) {
    const p = state.players.find((q) => q.id === x.id);
    if (!p) continue;
    bestOut = Math.max(bestOut, tradeValue(p));
    if (untouchIds.has(p.id) && !p.tradeRequest) touchesUntouchable = true;
    if (blockIds.has(p.id) || p.tradeRequest) onBlockCount++;
  }

  const star = clamp((bestOut - 750) / 1400, 0, 1);
  const tB = state.teams[teamB];
  const gB = tB.wins + tB.losses;
  const winPct = gB ? tB.wins / gB : 0.5;
  const picksIn = outA.filter((x) => x.kind === 'pick').length;
  let premium = 1.06 + star * 0.16;
  if (winPct < 0.42 || (profB && (profB.mode === 'seller' || profB.mode === 'tank'))) {
    if (picksIn > 0) premium -= 0.06;
  }
  if (winPct > 0.58 || (profB && profB.mode === 'contender')) {
    premium += picksIn ? 0.05 : -0.02;
  }
  if (onBlockCount > 0) premium -= 0.06;
  if (touchesUntouchable) premium += 0.35;

  if (bestOut >= 1400 && vA < vB * 0.78) {
    return { accept: false, msg: '对方直接挂了电话：想动核心这种报价没得谈。', ratio: vB ? vA / vB : 99, vA, vB, premium };
  }
  const ratio = vB === 0 ? 99 : vA / vB;
  const needA = Math.round(vB * premium);
  const accept = vA >= vB * premium;
  let msg;
  if (accept) msg = '对方接受了报价。';
  else if (touchesUntouchable) msg = `对方将目标视为非卖品，至少需溢价至 ${needA} 价值才肯松口。`;
  else if (ratio > premium * 0.90) msg = `很接近了，还差约 ${Math.max(1, needA - Math.round(vA))} 价值（点「自动配平」可补齐）。`;
  else if (ratio > premium * 0.70) msg = `差距明显，还差约 ${Math.max(1, needA - Math.round(vA))} 价值（对方需要更多筹码）。`;
  else msg = `报价差得太远（当前 ${Math.round(vA)} vs 对方心理价 ${needA}）。`;
  return { accept, msg, ratio, vA, vB, premium };
}

export function autoBalanceTrade(state, teamA, teamB, outA0, outB0) {
  if (!teamA || !teamB || teamA === teamB) return { ok: false, msg: '请先选择交易对手' };
  const curA = (outA0 || []).map((x) => ({ ...x }));
  const curB = (outB0 || []).map((x) => ({ ...x }));
  if (!curA.length && !curB.length) {
    return { ok: false, msg: '请先至少勾选一名球员或选秀权，或直接点「随机交易提案」' };
  }
  const hasId = (list, id) => list.some((x) => x.id === id);
  const rosterA = rosterOf(teamA, state.players).sort((a, b) => b.ovr - a.ovr);
  const rosterB = rosterOf(teamB, state.players).sort((a, b) => b.ovr - a.ovr);
  const untouchA = new Set(rosterA.slice(0, 2).map((p) => p.id));
  const untouchB = new Set(rosterB.slice(0, 2).map((p) => p.id));
  const picksA = state.picks.filter((pk) => pk.owner === teamA && !pk.used && pk.year >= state.season)
    .sort((a, b) => pickAssetValue(state, a) - pickAssetValue(state, b));
  const picksB = state.picks.filter((pk) => pk.owner === teamB && !pk.used && pk.year >= state.season)
    .sort((a, b) => pickAssetValue(state, a) - pickAssetValue(state, b));

  const salOf = (list) => list.filter((x) => x.kind === 'player').reduce((a, x) => a + (x.salary || 0), 0);
  const cntOf = (list) => list.filter((x) => x.kind === 'player').length;
  const roomAfter = (abbr, outList) => CAP.cap - payrollOf(abbr, state.players, state) + salOf(outList);

  if (!curB.length) {
    const vA0 = curA.reduce((a, x) => a + assetValue(state, x), 0);
    const salA0 = salOf(curA);
    const candsB = rosterB.filter((p) => !hasId(curB, p.id) && !untouchB.has(p.id) && tradeValue(p) <= vA0 * 1.02)
      .sort((a, b) => {
        const sA = Math.abs(tradeValue(a) - vA0 * 0.85) + Math.abs((a.salary || 0) - salA0) / 1e5;
        const sB = Math.abs(tradeValue(b) - vA0 * 0.85) + Math.abs((b.salary || 0) - salA0) / 1e5;
        return sA - sB;
      });
    if (candsB.length) curB.push(makePlayerAsset(candsB[0]));
    else if (picksB.length) {
      const bestPk = picksB.slice().reverse().find((pk) => pickAssetValue(state, pk) <= vA0 * 0.95) || picksB[0];
      if (bestPk) curB.push(makePickAsset(bestPk));
    }
  }

  for (let step = 0; step < 4; step++) {
    const leg = tradeLegal(state, teamA, teamB, curA, curB);
    if (leg.ok) break;
    const salA = salOf(curA);
    const salB = salOf(curB);
    const roomA = roomAfter(teamA, curA);
    const roomB = roomAfter(teamB, curB);
    const needA = salB > Math.max(salA * 1.25 + 250000, roomA) ? Math.max(0, (salB - 250000) / 1.25 - salA) : 0;
    const needB = salA > Math.max(salB * 1.25 + 250000, roomB) ? Math.max(0, (salA - 250000) / 1.25 - salB) : 0;
    const overA = rosterA.length - cntOf(curA) + cntOf(curB) > 15;
    const overB = rosterB.length - cntOf(curB) + cntOf(curA) > 15;

    if (needA > 0 || overA) {
      const pool = rosterA.filter((p) => !hasId(curA, p.id) && !untouchA.has(p.id) && (p.salary || 0) > 0);
      if (!pool.length) break;
      const targetSal = needA > 0 ? needA : CAP.min;
      pool.sort((a, b) => (Math.abs((a.salary || 0) - targetSal) + tradeValue(a) * 12000)
        - (Math.abs((b.salary || 0) - targetSal) + tradeValue(b) * 12000));
      curA.push(makePlayerAsset(pool[0]));
    } else if (needB > 0 || overB) {
      const pool = rosterB.filter((p) => !hasId(curB, p.id) && !untouchB.has(p.id) && (p.salary || 0) > 0);
      if (!pool.length) break;
      const targetSal = needB > 0 ? needB : CAP.min;
      pool.sort((a, b) => (Math.abs((a.salary || 0) - targetSal) + tradeValue(a) * 12000)
        - (Math.abs((b.salary || 0) - targetSal) + tradeValue(b) * 12000));
      curB.push(makePlayerAsset(pool[0]));
    } else break;
  }

  let ev = evaluateTrade(state, teamA, teamB, curA, curB);
  let picksAdded = 0;
  while (!ev.accept && picksAdded < 4) {
    const leg = tradeLegal(state, teamA, teamB, curA, curB);
    if (!leg.ok) break;
    const gap = Math.max(10, (ev.vB || 0) * (ev.premium || 1.1) - (ev.vA || 0));
    const availPicks = picksA.filter((pk) => !hasId(curA, pk.id));
    if (availPicks.length) {
      const fit = availPicks.find((pk) => pickAssetValue(state, pk) >= gap * 0.85) || availPicks[availPicks.length - 1];
      curA.push(makePickAsset(fit));
      picksAdded++;
      ev = evaluateTrade(state, teamA, teamB, curA, curB);
      continue;
    }
    const availPl = rosterA.filter((p) => !hasId(curA, p.id) && !untouchA.has(p.id) && tradeValue(p) > 40)
      .sort((a, b) => Math.abs(tradeValue(a) - gap) - Math.abs(tradeValue(b) - gap));
    const addedPl = availPl.find((p) => tradeLegal(state, teamA, teamB, curA.concat([makePlayerAsset(p)]), curB).ok);
    if (addedPl) {
      curA.push(makePlayerAsset(addedPl));
      picksAdded++;
      ev = evaluateTrade(state, teamA, teamB, curA, curB);
      continue;
    }
    break;
  }

  if (ev.accept && ev.ratio > 1.32) {
    const surplus = (ev.vA || 0) - (ev.vB || 0) * (ev.premium || 1.1);
    const sweet = picksB.filter((pk) => !hasId(curB, pk.id) && pickAssetValue(state, pk) <= surplus * 0.85).pop();
    if (sweet) {
      const testB = curB.concat([makePickAsset(sweet)]);
      const testEv = evaluateTrade(state, teamA, teamB, curA, testB);
      if (testEv.accept) { curB.push(makePickAsset(sweet)); ev = testEv; }
    }
  }

  const finalLeg = tradeLegal(state, teamA, teamB, curA, curB);
  if (!finalLeg.ok) return { ok: false, outA: curA, outB: curB, eval: ev, msg: `无法自动配平：${finalLeg.msg}` };
  if (!ev.accept) return { ok: false, outA: curA, outB: curB, eval: ev, msg: `已尽量配平薪资，但筹码价值仍不够（${ev.msg}）` };
  return { ok: true, outA: curA, outB: curB, eval: ev, msg: '已自动配平薪资与价值，对方愿意接受此方案！' };
}

export function shopAssets(state, teamA, outA0) {
  const outA = (outA0 || []).map((x) => ({ ...x }));
  if (!outA.length) return { ok: false, offers: [], msg: '请先在左侧选择你想送出的球员或选秀权' };
  const vA = outA.reduce((a, x) => a + assetValue(state, x), 0);
  const salA = outA.filter((x) => x.kind === 'player').reduce((a, x) => a + (x.salary || 0), 0);
  const offers = [];
  const others = Object.keys(state.teams).filter((t) => t !== teamA);

  for (const teamB of others) {
    const rosterB = rosterOf(teamB, state.players).sort((a, b) => tradeValue(b) - tradeValue(a));
    const picksB = state.picks.filter((pk) => pk.owner === teamB && !pk.used && pk.year >= state.season)
      .sort((a, b) => pickAssetValue(state, b) - pickAssetValue(state, a));
    const tB = state.teams[teamB];
    const gB = tB.wins + tB.losses;
    const winPct = gB ? tB.wins / gB : 0.5;
    let best = null;

    const consider = (candB, tag) => {
      if (!candB.length) return;
      const ev = evaluateTrade(state, teamA, teamB, outA, candB);
      if (!ev.accept) return;
      const score = ev.vB * (1 + (winPct < 0.42 && candB.some((x) => x.kind === 'pick') ? 0.04 : 0));
      if (!best || score > best.score) {
        best = { teamB, outA, outB: candB, vA: ev.vA, vB: ev.vB, ratio: ev.ratio, tag, score };
      }
    };

    for (const p of rosterB.slice(0, 10)) {
      const pv = tradeValue(p);
      if (pv > vA * 1.05 || pv < vA * 0.25) continue;
      const base = [makePlayerAsset(p)];
      consider(base, p.age <= 24 ? '年轻即战力互换' : '即战力互换');
      for (const pk of picksB.slice(0, 3)) consider(base.concat([makePickAsset(pk)]), '球员 + 选秀权');
    }

    if (salA >= 15000000) {
      const mid = rosterB.filter((p) => (p.salary || 0) >= salA * 0.25 && (p.salary || 0) <= salA * 0.95).slice(0, 7);
      for (let i = 0; i < mid.length; i++) {
        for (let j = i + 1; j < mid.length; j++) {
          const pair = [makePlayerAsset(mid[i]), makePlayerAsset(mid[j])];
          consider(pair, '双人打包配平');
          if (picksB[0]) consider(pair.concat([makePickAsset(picksB[0])]), '双人 + 选秀权');
        }
      }
    }

    if (picksB.length) {
      consider([makePickAsset(picksB[0])], '选秀权报价');
      if (picksB.length >= 2) consider([makePickAsset(picksB[0]), makePickAsset(picksB[1])], '多签打包');
      const exp = rosterB.filter((p) => (p.years || 1) === 1 && (p.salary || 0) >= salA * 0.65).sort((a, b) => a.ovr - b.ovr)[0];
      if (exp) consider([makePlayerAsset(exp), makePickAsset(picksB[0])], '到期合同 + 选秀权');
    }

    if (best) offers.push(best);
  }

  offers.sort((a, b) => b.vB - a.vB);
  const top = offers.slice(0, 6);
  if (!top.length) {
    return { ok: false, offers: [], msg: '全联盟暂未找到能同时满足薪资配平与价值的报价（可尝试换筹码或搭配一名配平合同）' };
  }
  return { ok: true, offers: top, msg: `共收到 ${top.length} 份联盟真实报价` };
}

export function randomTradeIdea(state, teamA) {
  const rosterA = rosterOf(teamA, state.players).sort((a, b) => b.ovr - a.ovr);
  if (rosterA.length < 6) return { ok: false, msg: '球队可用球员不足' };
  const candidates = rosterA.slice(1, Math.min(11, rosterA.length));
  for (const p of RNG.shuffle(candidates).slice(0, 6)) {
    const res = shopAssets(state, teamA, [makePlayerAsset(p)]);
    if (res.ok && res.offers.length) {
      const pick = RNG.pick(res.offers.slice(0, Math.min(3, res.offers.length)));
      return {
        ok: true, teamB: pick.teamB, outA: pick.outA, outB: pick.outB, tag: pick.tag,
        msg: `随机提案（${pick.tag}）：与 ${pick.teamB} 互换，对方愿意成交！`,
      };
    }
  }
  const others = RNG.shuffle(Object.keys(state.teams).filter((t) => t !== teamA));
  for (const teamB of others.slice(0, 6)) {
    const rb = rosterOf(teamB, state.players).sort((a, b) => b.ovr - a.ovr);
    const target = rb[2 + RNG.int(Math.min(5, Math.max(1, rb.length - 3)))];
    if (!target) continue;
    const bal = autoBalanceTrade(state, teamA, teamB, [], [makePlayerAsset(target)]);
    if (bal.ok) {
      return {
        ok: true, teamB, outA: bal.outA, outB: bal.outB, tag: '补强提案',
        msg: `随机提案：从 ${teamB} 引进 ${target.name}，已自动配平，对方愿意成交！`,
      };
    }
  }
  return { ok: false, msg: '暂时没刷到合适的随机方案，再试一次或手动挑选目标球员' };
}

export function executeTrade(state, teamA, teamB, outA, outB, opts = {}) {
  if (!opts.force && tradeBlocked(state)) return { ok: false, msg: '交易窗口已关闭' };
  const legal = tradeLegal(state, teamA, teamB, outA, outB);
  if (!legal.ok) return legal;

  for (const x of outA) {
    if (x.kind === 'player') {
      const p = state.players.find((q) => q.id === x.id);
      if (p) {
        p.team = teamB; p.years = Math.max(1, p.years); p.tradeRequest = false;
        clearFriction(state, p);
      }
    } else if (x.kind === 'pick') {
      const pk = state.picks.find((q) => q.id === x.id);
      if (pk) pk.owner = teamB;
    }
  }
  for (const x of outB) {
    if (x.kind === 'player') {
      const p = state.players.find((q) => q.id === x.id);
      if (p) {
        p.team = teamA; p.years = Math.max(1, p.years); p.tradeRequest = false;
        clearFriction(state, p);
      }
    } else if (x.kind === 'pick') {
      const pk = state.picks.find((q) => q.id === x.id);
      if (pk) pk.owner = teamA;
    }
  }

  for (const [side, outs] of [[teamA, outA], [teamB, outB]]) {
    const used = outs.find((x) => x.kind === 'tpe');
    const t = state.teams[side];
    if (used && t.tpe) {
      const i = t.tpe.findIndex((x) => x.id === used.id);
      if (i >= 0) {
        const incoming = (side === teamA ? outB : outA).filter((x) => x.kind === 'player').reduce((a, x) => a + (x.salary || 0), 0);
        t.tpe[i].amount -= incoming;
        if (t.tpe[i].amount < 100000) t.tpe.splice(i, 1);
      }
    }
  }

  const netA = outA.filter((x) => x.kind === 'player').reduce((a, x) => a + (x.salary || 0), 0)
    - outB.filter((x) => x.kind === 'player').reduce((a, x) => a + (x.salary || 0), 0);
  const netB = -netA;
  const hasTpe = outA.concat(outB).some((x) => x.kind === 'tpe');
  if (!hasTpe) {
    for (const [side, net] of [[teamA, netA], [teamB, netB]]) {
      if (net <= 100000) continue;
      const t = state.teams[side];
      t.tpe = t.tpe || [];
      t.tpe.push({
        id: `tpe-${side}-${state.date}-${t.tpe.length}`,
        amount: Math.round(net),
        expires: addDays(state.date, 365),
        from: side === teamA ? teamB : teamA,
      });
      if (side === state.userTeam && !opts.silent) {
        pushInbox(state, {
          type: 'tpe',
          title: `获得交易特例 ${fmtM(net)}`,
          body: `${side} 在交易中得到 ${fmtM(net)} 交易特例，一年内有效，只能单独吃一名球员。`,
        });
      }
    }
  }

  // Invalidate cached draft board so pre-draft pick trades reflect immediately
  state._board = null;
  state._boardKey = null;

  const desc = `${teamA} 送出 ${outA.map((x) => x.name).join('、') || '无'}，得到 ${outB.map((x) => x.name).join('、') || '无'}`;
  pushTx(state, '交易', desc);
  pushEvent(state, {
    type: 'trade',
    team: teamA === state.userTeam || teamB === state.userTeam ? state.userTeam : teamA,
    payload: { teamA, teamB, outA: outA.map((x) => x.name), outB: outB.map((x) => x.name), desc, aiOnly: !!opts.aiOnly },
  });
  if ((teamA === state.userTeam || teamB === state.userTeam) && !opts.silent) {
    pushInbox(state, { type: 'trade', title: '交易完成', body: desc });
  }
  return { ok: true, desc };
}

export function rosterNeed(teamAbbr, players) {
  const roster = rosterOf(teamAbbr, players).sort((a, b) => b.ovr - a.ovr);
  const weakest = ['PG', 'SG', 'SF', 'PF', 'C']
    .map((pos) => {
      const list = roster.filter((p) => p.pos === pos);
      return { pos, top: list[0] ? list[0].ovr : 60, n: list.length };
    })
    .sort((a, b) => (a.top + a.n * 3) - (b.top + b.n * 3))[0];
  return weakest.pos;
}

export function pruneOffers(state) {
  if (!state.offers) { state.offers = []; return; }
  state.offers = state.offers.filter((o) => !o.expires || o.expires >= state.date);
}

export function buildOffer(state) {
  if (tradeBlocked(state)) return null;
  pruneOffers(state);
  if ((state.offers || []).length >= 2) return null;
  const toDeadline = daysToDeadline(state);
  const pressure = toDeadline >= 0 && toDeadline <= 10 ? 0.55 : 0.20;
  if (!RNG.chance(pressure)) return null;

  const mine = rosterOf(state.userTeam, state.players).sort((a, b) => b.ovr - a.ovr);
  if (mine.length < 7) return null;
  const targets = mine.slice(1, 8).filter((p) => {
    if (p.ovr < 75 || (p.salary || 0) > 35000000) return false;
    const density = tradeValue(p) / Math.max(150, marketSalary(p.ovr) / 60000);
    return density > 1.05;
  });
  if (!targets.length) return null;
  const target = RNG.pick(targets);

  const suitors = Object.keys(state.teams).filter((t) => t !== state.userTeam);
  const suitor = RNG.pick(suitors);
  const theirRoster = rosterOf(suitor, state.players);
  if (theirRoster.length < 6) return null;
  if (rosterNeed(suitor, state.players) !== target.pos && !RNG.chance(0.55)) return null;

  const targetValue = tradeValue(target);
  const targetSal = target.salary || 0;
  const lo = Math.max(CAP.min * 0.85, targetSal / 1.25 - 250000);
  const hi = targetSal * 1.25 + 250000;
  const pool = theirRoster
    .filter((p) => (p.salary || 0) >= lo * 0.65 && (p.salary || 0) <= hi)
    .map((p) => ({ p, gap: Math.abs(tradeValue(p) - targetValue) }))
    .sort((a, b) => a.gap - b.gap)
    .map((x) => x.p);
  if (!pool.length) return null;

  let give = [];
  const single = pool.find((p) => (p.salary || 0) >= lo && (p.salary || 0) <= hi);
  if (single) give = [single];
  else {
    for (const p of pool) {
      const comp = pool.find((q) => q !== p && (p.salary || 0) + (q.salary || 0) >= lo && (p.salary || 0) + (q.salary || 0) <= hi);
      if (comp) { give = [p, comp]; break; }
    }
  }
  if (!give.length) return null;

  let giveValue = give.reduce((a, p) => a + tradeValue(p), 0);
  const pick = state.picks.find((p) => p.owner === suitor && !p.used && p.year >= state.season && p.year <= state.season + 2);
  const outGive = give.map(makePlayerAsset);
  if (pick && giveValue < targetValue * 0.95 && RNG.chance(0.6)) {
    giveValue += pickAssetValue(state, pick);
    outGive.push(makePickAsset(pick));
  }
  if (giveValue < targetValue * 0.7 || giveValue > targetValue * 1.8) return null;

  const legal = tradeLegal(state, state.userTeam, suitor, [makePlayerAsset(target)], outGive);
  if (!legal.ok) return null;

  return {
    id: `o${Math.floor(RNG.next() * 1e9)}`,
    date: state.date,
    from: suitor,
    to: state.userTeam,
    target: makePlayerAsset(target),
    give: outGive,
    ratio: giveValue / Math.max(1, targetValue),
    expires: state.deadline && addDays(state.date, 7) > state.deadline ? state.deadline : addDays(state.date, 7),
  };
}

export function pushOffer(state) {
  const off = buildOffer(state);
  if (!off) return null;
  state.offers = state.offers || [];
  state.offers.push(off);
  const txt = off.give.map((x) => x.name).join(' + ');
  pushInbox(state, {
    type: 'offer',
    title: `${off.from} 报价：想要 ${off.target.name}`,
    body: `对方送出 ${txt}，换 ${off.target.name}（${off.target.ovr}）。${off.ratio >= 0.9 ? '报价很有诚意。' : '报价偏低。'}`,
    offerId: off.id,
  });
  return off;
}

export function acceptOffer(state, offerId) {
  const off = (state.offers || []).find((o) => o.id === offerId);
  if (!off) return { ok: false, msg: '报价已失效' };
  if (tradeBlocked(state)) return { ok: false, msg: '交易窗口已关闭' };
  const res = executeTrade(state, state.userTeam, off.from, [off.target], off.give);
  if (!res.ok) return res;
  state.offers = state.offers.filter((o) => o.id !== offerId);
  return { ok: true };
}

export function rejectOffer(state, offerId) {
  state.offers = (state.offers || []).filter((o) => o.id !== offerId);
  return { ok: true };
}

export const Trade = {
  setDeadline, tradeBlocked, daysToDeadline, findTpe, teamPowerScore, projectPickSlot, pickAssetValue, assetValue,
  makePlayerAsset, makePickAsset, tradeLegal, evaluateTrade, executeTrade,
  autoBalanceTrade, shopAssets, randomTradeIdea, rosterNeed, pruneOffers,
  buildOffer, pushOffer, acceptOffer, rejectOffer,
};
