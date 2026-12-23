/* Free agency, bidding negotiations, Bird rights, sign-and-trade, waivers, and buyout market.
   Native 2K scale (60-99). */
import { CAP, RNG, clamp, fmtM, marketSalary, tradeValue, pickValue, rosterOf, payrollOf } from './core.js';
import { assetValue } from './trade.js';
import { clearFriction } from './condition.js';
import { pushInbox, pushTx } from './events.js';

const DAY = 86400000;
const addDays = (s, n) => new Date(new Date(`${s}T00:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);

export function askingPrice(p) {
  const base = marketSalary(p.ovr);
  const ageMod = p.age <= 24 ? 1.1 : p.age <= 28 ? 1.0 : p.age <= 31 ? 0.92 : 0.8;
  const morale = p.morale == null ? 70 : p.morale;
  const moodMul = clamp(1 + (70 - morale) / 500, 0.85, 1.25);
  return Math.round(base * ageMod * moodMul);
}

export function listFreeAgents(state) {
  return state.players.filter((p) => !p.team && !p.retired).sort((a, b) => b.ovr - a.ovr);
}

export function signCheck(state, p, teamAbbr, salary) {
  const roster = rosterOf(teamAbbr, state.players);
  if (roster.length >= 15) return { ok: false, msg: '名单已满 15 人，请先裁人' };
  const payroll = payrollOf(teamAbbr, state.players, state);
  const isBird = p.birdTeam === teamAbbr;
  const capSpace = CAP.cap - payroll;
  if (p.buyoutFrom === teamAbbr && p.buyoutSeason === state.season) {
    return { ok: false, msg: '本赛季被自己买断的球员不能重新签回' };
  }
  if (state.teams[teamAbbr] && state.teams[teamAbbr].hardCap === 'apron1' && payroll + salary > CAP.apron1) {
    return { ok: false, msg: `先签后换后球队被硬帽在第一围裙（${fmtM(CAP.apron1)}）` };
  }
  if (isBird) {
    if (salary + payroll > CAP.apron2) {
      return { ok: false, msg: `鸟权续约不能越过第二围裙（还剩 ${fmtM(Math.max(0, CAP.apron2 - payroll))}）` };
    }
  } else if (salary > capSpace + CAP.mle && salary > CAP.min) {
    return { ok: false, msg: `薪资空间不足（可用 ${fmtM(Math.max(0, capSpace))} + 中产）` };
  }
  return { ok: true };
}

export function signPlayer(state, playerId, teamAbbr, salary, years) {
  const p = state.players.find((x) => x.id === playerId);
  if (!p || p.team) return { ok: false, msg: '球员已有球队' };
  const check = signCheck(state, p, teamAbbr, salary);
  if (!check.ok) return check;
  const t = state.teams[teamAbbr];
  const g = t ? (t.wins + t.losses) : 0;
  const winPct = g >= 10 ? t.wins / g : 0.5;
  if (p.ovr >= 88 && winPct < 0.45 && !['BOS', 'LAL', 'NYK', 'GSW', 'DEN', 'OKC', 'MIA', 'MIL'].includes(teamAbbr) && RNG.chance(0.45)) {
    return { ok: false, msg: `${p.name} 更想去争冠球队` };
  }
  p.team = teamAbbr;
  p.salary = Math.round(salary);
  p.years = Math.max(1, Math.min(5, years || 1));
  p.opt = 0;
  p.morale = 78;
  p.birdTeam = null;
  p.tradeRequest = false;
  p.noPlayoffs = state.date > `${state.season}-03-01` && state.phase !== 'offseason';
  pushTx(state, '签约', `${teamAbbr} 签下 ${p.name}（${fmtM(p.salary)} × ${p.years} 年）`);
  if (teamAbbr === state.userTeam) {
    pushInbox(state, { type: 'sign', title: `签约成功：${p.name}`, body: `${fmtM(p.salary)} × ${p.years} 年` });
  }
  return { ok: true };
}

export function aiFreeAgency(state) {
  const fas = listFreeAgents(state);
  const teams = Object.keys(state.teams);
  for (const p of fas.slice(0, 45)) {
    if (p.team) continue;
    if (p.birdTeam === state.userTeam && state.off && state.off.step === 'draft') continue;
    const ask = askingPrice(p);
    for (const t of RNG.shuffle(teams)) {
      if (t === state.userTeam) continue;
      const roster = rosterOf(t, state.players);
      if (roster.length >= 15) continue;
      const payroll = payrollOf(t, state.players, state);
      const room = CAP.cap - payroll;
      if (ask > room + CAP.mle && ask > CAP.min) continue;
      if (RNG.chance(0.38)) {
        const salary = Math.max(CAP.min, Math.round(ask * RNG.range(0.9, 1.08)));
        if (salary > room + CAP.mle && salary > CAP.min) continue;
        p.team = t; p.salary = salary; p.years = 1 + RNG.int(3); p.birdTeam = null;
        pushTx(state, '签约', `${t} 签下 ${p.name}（${fmtM(salary)}）`);
        break;
      }
    }
  }
}

// ---------- bidding negotiations ----------
const NEGO_DAYS = 3;

export function rivalPool(state, p, excludeTeam) {
  const need = askingPrice(p);
  return Object.keys(state.teams).filter((t) => {
    if (t === excludeTeam) return false;
    if (rosterOf(t, state.players).length >= 15) return false;
    const payroll = payrollOf(t, state.players, state);
    if (payroll + need * 0.88 > CAP.apron1) return false;
    const tm = state.teams[t];
    const winPct = tm.wins / Math.max(1, tm.wins + tm.losses);
    return RNG.chance(0.18 + winPct * 0.22 + (p.ovr - 78) * 0.006);
  });
}

export function negoFor(state, pid) {
  return (state.nego || []).find((n) => n.pid === pid && n.team === state.userTeam) || null;
}

export function openNegotiation(state, pid, salary, years) {
  const p = state.players.find((x) => x.id === pid);
  if (!p || p.team) return { ok: false, msg: '球员已有球队' };
  if (state.phase === 'playoffs') return { ok: false, msg: '季后赛期间不开放自由球员谈判' };
  if (negoFor(state, pid)) return { ok: false, msg: '已经有一份报价在谈' };
  const check = signCheck(state, p, state.userTeam, salary);
  if (!check.ok) return check;
  const ask = askingPrice(p);
  if (salary < ask * 0.72) return { ok: false, msg: `${p.name} 的经纪人：这个价连谈的兴趣都没有（要价 ${fmtM(ask)}）` };
  state.nego = state.nego || [];
  const rivals = rivalPool(state, p, state.userTeam);
  const rivalTeam = rivals.length ? RNG.pick(rivals) : null;
  let rivalOffer = null;
  if (rivalTeam && RNG.chance(0.58)) {
    const room = CAP.apron1 - payrollOf(rivalTeam, state.players, state);
    const bid = Math.min(Math.round(ask * RNG.range(1.02, 1.15)), Math.round(room * 0.98));
    if (bid >= ask * 0.9) rivalOffer = { team: rivalTeam, salary: bid, years: 2 + RNG.int(2) };
  }
  const n = {
    id: `n${state.date}-${pid}`, team: state.userTeam, pid,
    salary: Math.round(salary), years: Math.max(1, Math.min(5, years || 2)),
    opened: state.date, expires: addDays(state.date, NEGO_DAYS),
    rival: rivalOffer, bumped: false, rounds: 1,
  };
  state.nego.push(n);
  const lead = rivalOffer && rivalOffer.salary > salary;
  pushInbox(state, {
    type: 'nego',
    title: `报价已提交：${p.name}`,
    body: `${fmtM(n.salary)} × ${n.years} 年。${lead ? `有球队（${rivalOffer.team}）出了 ${fmtM(rivalOffer.salary)}，${NEGO_DAYS} 天内可加价。` : `${NEGO_DAYS} 天内无人抬价即可签约。`}`,
  });
  return { ok: true, nego: n, lead };
}

export function raiseOffer(state, pid, salary, years) {
  const n = negoFor(state, pid);
  if (!n) return { ok: false, msg: '没有正在进行的谈判' };
  const p = state.players.find((x) => x.id === pid);
  const check = signCheck(state, p, state.userTeam, salary);
  if (!check.ok) return check;
  if (salary <= n.salary) return { ok: false, msg: '新报价要高于现在的报价' };
  n.salary = Math.round(salary);
  n.years = Math.max(1, Math.min(5, years || n.years));
  n.rounds += 1;
  pushInbox(state, { type: 'nego', title: `已加价：${p && p.name}`, body: `现在报 ${fmtM(n.salary)} × ${n.years} 年。` });
  return { ok: true };
}

export function withdrawOffer(state, pid) {
  state.nego = (state.nego || []).filter((n) => !(n.pid === pid && n.team === state.userTeam));
  return { ok: true };
}

export function tickNegotiations(state) {
  if (!state.nego || !state.nego.length) return [];
  const news = [];
  const keep = [];
  for (const n of state.nego) {
    const p = state.players.find((x) => x.id === n.pid);
    if (!p || p.team) continue;
    if (n.rival && RNG.chance(0.42)) {
      const room = CAP.apron1 - payrollOf(n.rival.team, state.players, state);
      n.rival.salary = Math.min(Math.round(n.rival.salary * RNG.range(1.01, 1.06)), Math.round(room * 0.98));
    } else if (!n.rival && RNG.chance(0.20)) {
      const pool = rivalPool(state, p, state.userTeam);
      if (pool.length) {
        n.rival = { team: pool[0], salary: Math.round(Math.max(n.salary, askingPrice(p)) * RNG.range(1.01, 1.12)), years: 2 + RNG.int(2) };
        news.push(`${n.rival.team} 加入了对 ${p.name} 的争夺`);
      }
    }
    const outbid = n.rival && n.rival.salary > n.salary;
    if (outbid && !n.warned) {
      n.warned = true;
      pushInbox(state, {
        type: 'nego',
        title: `被抬价：${p.name}`,
        body: `${n.rival.team} 报出 ${fmtM(n.rival.salary)}，高于你的 ${fmtM(n.salary)}，请尽快加价。`,
      });
    }
    if (state.date >= n.expires) {
      if (outbid) {
        const rivalOk = signPlayer(state, p.id, n.rival.team, n.rival.salary, n.rival.years);
        if (rivalOk.ok) {
          pushInbox(state, { type: 'nego', title: `错失 ${p.name}`, body: `${n.rival.team} 以 ${fmtM(n.rival.salary)} 抢签成功。` });
          news.push(`${n.rival.team} 抢签了 ${p.name}`);
          continue;
        }
      }
      const ok = signPlayer(state, p.id, state.userTeam, n.salary, n.years);
      if (ok.ok) news.push(`你签下了 ${p.name}`);
      else {
        pushInbox(state, { type: 'nego', title: `${p.name} 谈判破裂`, body: `${ok.msg}。` });
        news.push(`${p.name} 谈判破裂`);
      }
      continue;
    }
    keep.push(n);
  }
  state.nego = keep;
  return news;
}

// ---------- sign-and-trade ----------
export function signTradeDemand(state, playerId, toTeam) {
  const p = state.players.find((x) => x.id === playerId);
  if (!p || p.team || p.retired) return { ok: false, msg: '只有自由球员才能先签后换' };
  if (!p.birdTeam) return { ok: false, msg: '这名球员没有母队，不能先签后换' };
  const salary = askingPrice(p);
  const payroll = payrollOf(toTeam, state.players, state) + salary;
  if (payroll > CAP.apron1) {
    return { ok: false, msg: `${toTeam} 吃下这份合同会越过第一围裙（${fmtM(CAP.apron1)}），不能先签后换` };
  }
  const need = Math.round(tradeValue(p) * 1.15) + pickValue(45, 0) * 0.6;
  return { ok: true, salary, need, team: p.birdTeam, player: p };
}

export function signAndTrade(state, playerId, toTeam, assets) {
  const d = signTradeDemand(state, playerId, toTeam);
  if (!d.ok) return d;
  const p = d.player;
  const fromTeam = p.birdTeam;
  if (fromTeam === toTeam) return { ok: false, msg: '母队直接续约即可，不需要先签后换' };
  const give = (assets || []).reduce((a, x) => a + assetValue(state, x), 0);
  if (give < d.need) {
    const firsts = (d.need / pickValue(15, 0)).toFixed(1);
    return { ok: false, msg: `${fromTeam} 要更多回报：大约相当于 ${firsts} 个中段首轮`, need: d.need, give };
  }
  const years = Math.max(3, 3 + RNG.int(2));
  const salary = d.salary;
  p.team = toTeam; p.salary = salary; p.years = years; p.opt = 0; p.birdTeam = null;
  state.teams[toTeam].hardCap = 'apron1';
  p.morale = 80;
  p.noPlayoffs = state.date > `${state.season}-03-01` && state.phase !== 'offseason';
  for (const x of assets || []) {
    if (x.kind === 'pick') { const pk = state.picks.find((q) => q.id === x.id); if (pk) pk.owner = fromTeam; }
    else if (x.kind === 'player') { const q = state.players.find((y) => y.id === x.id); if (q) q.team = fromTeam; }
  }
  const text = `先签后换：${toTeam} 以 ${fmtM(salary)} × ${years} 年得到 ${p.name}，${fromTeam} 收回 ${(assets || []).map((x) => x.name).join('、') || '无'}`;
  pushTx(state, '先签后换', text);
  pushInbox(state, { type: 'trade', title: '先签后换完成', body: text });
  return { ok: true, msg: text };
}

// ---------- waivers & buyouts ----------
export function waivePlayer(state, playerId) {
  const p = state.players.find((x) => x.id === playerId);
  if (!p || !p.team) return { ok: false, msg: '球员不在阵容中' };
  const team = p.team;
  const sal = p.salary || 0;
  const yrs = Math.max(1, p.years || 1);
  if (sal > 0) {
    state.teams[team].dead = state.teams[team].dead || [];
    state.teams[team].dead.push({ amount: sal, years: yrs, from: p.name, note: '裁员死钱' });
  }
  p.team = null; p.salary = 0; p.years = 0; p.opt = 0; p.birdTeam = null;
  p.waived = true; p.waivedAt = state.date; p.restNextGame = false;
  clearFriction(state, p);
  pushTx(state, '裁员', `${team} 裁掉 ${p.name}${sal > 0 ? `（死钱 ${fmtM(sal)} × ${yrs} 年）` : ''}`);
  return { ok: true };
}

export function buyoutOpen(state) {
  if (!state.deadline) return false;
  return state.date > state.deadline && state.phase !== 'offseason';
}

export function buyoutDemand(state, playerId) {
  const p = state.players.find((x) => x.id === playerId);
  if (!p || !p.team) return { ok: false, msg: '球员不在阵容里' };
  if (!buyoutOpen(state)) return { ok: false, msg: '买断市场在交易截止日后开启' };
  if (p.years <= 0) return { ok: false, msg: '合同已到期' };
  const total = (p.salary || 0) * Math.max(1, p.years || 1);
  const keep = clamp(0.42 + (p.ovr - 78) * 0.028 + Math.max(0, 30 - p.age) * 0.006, 0.30, 0.95);
  return { ok: true, total, keepRatio: keep, keep: Math.round(total * keep), giveBack: Math.round(total * (1 - keep)), player: p };
}

export function executeBuyout(state, playerId, opts = {}) {
  const d = buyoutDemand(state, playerId);
  if (!d.ok) return d;
  const p = d.player;
  const team = p.team;
  const keep = Math.round(opts.keep != null ? opts.keep : d.keep);
  if (keep < d.keep) return { ok: false, msg: `${p.name} 不接受：他要保住 ${fmtM(d.keep)}（剩余 ${fmtM(d.total)}）` };
  const stretch = !!opts.stretch;
  const years = stretch ? Math.max(1, (p.years || 1) * 2 + 1) : Math.max(1, p.years || 1);
  state.teams[team].dead = state.teams[team].dead || [];
  state.teams[team].dead.push({ amount: Math.round(keep / years), years, from: p.name, note: stretch ? '买断摊薄' : '买断' });
  const text = `${team} 买断 ${p.name}，剩余 ${fmtM(d.total)} 中支付 ${fmtM(keep)}（${stretch ? `摊到 ${years} 年` : `计 ${years} 年`}）`;
  pushTx(state, '买断', text);
  p.team = null; p.salary = 0; p.years = 0; p.opt = 0; p.birdTeam = null;
  p.buyoutFrom = team; p.buyoutSeason = state.season; p.waivedAt = state.date;
  p.morale = 55; p.noPlayoffs = false;
  clearFriction(state, p);
  pushInbox(state, { type: 'buyout', title: `买断完成：${p.name}`, body: text });
  return { ok: true, msg: text };
}

export function aiBuyoutMarket(state) {
  if (!buyoutOpen(state)) return;
  const pool = state.players.filter((p) => !p.team && !p.retired && p.buyoutFrom && !p.noPlayoffs);
  if (!pool.length) return;
  for (const p of pool.slice(0, 6)) {
    const teams = RNG.shuffle(Object.keys(state.teams)).filter((t) => t !== p.buyoutFrom && t !== state.userTeam);
    for (const t of teams) {
      if (rosterOf(t, state.players).length >= 15) continue;
      const ask = Math.round(CAP.min * (1 + Math.max(0, p.ovr - 78) * 0.08));
      if (payrollOf(t, state.players, state) + ask > CAP.apron2) continue;
      if (!RNG.chance(0.5)) continue;
      p.team = t; p.salary = Math.max(CAP.min, ask); p.years = 1; p.opt = 0;
      p.noPlayoffs = state.date > `${state.season}-03-01`;
      pushTx(state, '签约', `${t} 签下被买断的 ${p.name}（${fmtM(p.salary)}）`);
      break;
    }
  }
}

export const FA = {
  askingPrice, listFreeAgents, signCheck, signPlayer, aiFreeAgency,
  rivalPool, negoFor, openNegotiation, raiseOffer, withdrawOffer, tickNegotiations,
  signTradeDemand, signAndTrade, waivePlayer, buyoutOpen, buyoutDemand, executeBuyout, aiBuyoutMarket,
};
