/* League: calendar, 82-game schedule, standings, playoffs, and daily orchestration.
   Preserves all v3.0.1 anti-deadlock fixes and integrates Owner + AILeague hooks. */
import { RNG } from './core.js';
import { Injury } from './injury.js';
import { Condition } from './condition.js';
import { Sim } from './sim.js';
import { Trade } from './trade.js';
import { FA } from './fa.js';
import { Season } from './season.js';
import { Owner } from './owner.js';
import { AILeague } from './ai-league.js';
import { pushEvent, pushInbox } from './events.js';

export const DAY = 86400000;
export const iso = (d) => d.toISOString().slice(0, 10);
export const parse = (s) => new Date(`${s}T00:00:00Z`);
export const addDays = (s, n) => iso(new Date(parse(s).getTime() + n * DAY));
export const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / DAY);

function blankLine() {
  return { gp: 0, min: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0 };
}

function pairCounts(teams) {
  const cnt = new Map();
  const key = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const byConf = { East: [], West: [] };
  teams.forEach((t) => byConf[t.conf].push(t.abbr));

  for (const t of teams) {
    for (const o of teams) {
      if (o.abbr <= t.abbr) continue;
      let n;
      if (t.conf !== o.conf) n = 2;
      else if (t.div === o.div) n = 4;
      else n = 3;
      cnt.set(key(t.abbr, o.abbr), n);
    }
  }
  for (const conf of ['East', 'West']) {
    const list = byConf[conf];
    const need = new Map(list.map((a) => [a, 0]));
    for (const a of list) {
      for (const b of list) {
        if (a >= b) continue;
        const k = key(a, b);
        const t1 = teams.find((t) => t.abbr === a);
        const t2 = teams.find((t) => t.abbr === b);
        if (t1.div === t2.div) continue;
        if ((cnt.get(k) || 0) !== 3) continue;
        if (need.get(a) >= 6 || need.get(b) >= 6) continue;
        if (RNG.chance(0.55)) {
          cnt.set(k, 4);
          need.set(a, need.get(a) + 1);
          need.set(b, need.get(b) + 1);
        }
      }
    }
    let guard = 0;
    while (guard++ < 200) {
      const short = list.filter((a) => need.get(a) < 6);
      if (!short.length) break;
      const a = short[0];
      const cand = list.filter((b) => b !== a && need.get(b) < 6 && (cnt.get(key(a, b)) || 0) === 3
        && teams.find((t) => t.abbr === a).div !== teams.find((t) => t.abbr === b).div);
      if (!cand.length) break;
      const b = cand[0];
      cnt.set(key(a, b), 4);
      need.set(a, need.get(a) + 1);
      need.set(b, need.get(b) + 1);
    }
  }
  return cnt;
}

export function buildSchedule(teams, startDate) {
  const cnt = pairCounts(teams);
  const remaining = [];
  for (const [k, n] of cnt) {
    const [a, b] = k.split('|');
    for (let i = 0; i < n; i++) remaining.push([a, b]);
  }
  const abbrs = teams.map((t) => t.abbr);
  const left = new Map();
  for (const [a, b] of remaining) {
    left.set(`${a}|${b}`, (left.get(`${a}|${b}`) || 0) + 1);
    left.set(`${b}|${a}`, (left.get(`${b}|${a}`) || 0) + 1);
  }

  const rounds = [];
  let guard = 0;
  while (guard++ < 400) {
    const any = [...left.values()].some((v) => v > 0);
    if (!any) break;
    const round = [];
    const used = new Set();
    const order = RNG.shuffle(abbrs);
    for (const a of order) {
      if (used.has(a)) continue;
      const cands = abbrs.filter((b) => b !== a && !used.has(b) && (left.get(`${a}|${b}`) || 0) > 0);
      if (!cands.length) continue;
      cands.sort((x, y) => (left.get(`${a}|${y}`) || 0) - (left.get(`${a}|${x}`) || 0));
      const b = cands[0];
      round.push([a, b]);
      left.set(`${a}|${b}`, left.get(`${a}|${b}`) - 1);
      left.set(`${b}|${a}`, left.get(`${b}|${a}`) - 1);
      used.add(a); used.add(b);
    }
    if (!round.length) break;
    rounds.push(round);
  }

  const seen = new Map();
  const games = [];
  const totalDays = 174;
  rounds.forEach((round, i) => {
    const day = addDays(startDate, Math.round((i * totalDays) / Math.max(1, rounds.length - 1)));
    round.forEach(([a, b], j) => {
      const k = a < b ? `${a}|${b}` : `${b}|${a}`;
      const n = seen.get(k) || 0;
      seen.set(k, n + 1);
      const flip = n % 2 === 1;
      const home = flip ? (a === k.split('|')[0] ? b : a) : (a === k.split('|')[0] ? a : b);
      const away = home === a ? b : a;
      games.push({ id: `${i}-${j}`, date: day, home, away, played: false, hs: 0, as: 0 });
    });
  });

  const count = {};
  abbrs.forEach((a) => { count[a] = 0; });
  games.forEach((g) => { count[g.home]++; count[g.away]++; });
  let extra = 0;
  for (let pass = 0; pass < 40; pass++) {
    const need = abbrs.filter((a) => count[a] < 82).sort((x, y) => count[x] - count[y]);
    if (need.length < 2) break;
    const a = need[0];
    const b = need[1];
    const home = extra % 2 === 0 ? a : b;
    games.push({ id: `x${extra++}`, date: addDays(startDate, totalDays), home, away: home === a ? b : a, played: false, hs: 0, as: 0 });
    count[a]++; count[b]++;
  }
  return games;
}

export function standings(state) {
  const rows = Object.values(state.teams).map((t) => ({
    ...t, gp: t.wins + t.losses,
    pct: t.wins + t.losses ? t.wins / (t.wins + t.losses) : 0,
    diff: t.pf - t.pa,
  }));
  rows.sort((a, b) => b.pct - a.pct || b.diff - a.diff || b.wins - a.wins);
  return rows;
}

export function confStandings(state, conf) {
  return standings(state).filter((t) => t.conf === conf);
}

export function accumulate(state, abbr, side, opts = {}) {
  const rows = (side.rows || []).filter((r) => r.min >= 1);
  const playoff = !!opts.playoff;
  if (!playoff && abbr === state.userTeam) {
    Owner.recordStarInjuries(state, abbr);
  }
  for (const r of rows) {
    const p = state.players.find((x) => x.id === r.id);
    if (!p) continue;
    if (playoff) {
      p.pst = p.pst || blankLine();
      p.fst = p.fst || blankLine();
    }
    const st = playoff ? p.pst : p.st;
    const fst = playoff && opts.finals ? p.fst : null;
    for (const target of fst ? [st, fst] : [st]) {
      target.gp += 1; target.min += r.min; target.pts += r.pts; target.reb += r.reb;
      target.ast += r.ast; target.stl += r.stl; target.blk += r.blk; target.tov += r.tov;
      target.fgm += r.fgm; target.fga += r.fga; target.tpm += r.tpm; target.tpa += r.tpa;
      target.ftm += r.ftm; target.fta += r.fta;
    }
    const hurtNow = state.players.filter((x) => x.team === abbr && !x.retired && Injury.isOut(x)).length;
    if (hurtNow >= 3) continue;
    // Native 2K durability baseline (avg dur ~80)
    const risk = 0.005
      * (1 + Math.max(0, 78 - (p.dur || 80)) / 32)
      * (1 + Math.max(0, r.min - 28) / 30)
      * (1 + Math.max(0, (p.fatigue || 0) - 50) / 60)
      * (1 + (p.injuryRisk || 0) * 1.8)
      * (p.trait === 'fragile' ? 1.45 : 1)
      * (1 + Math.min(0.8, (p.injuryHistory || 0) * 0.15));
    if (!p.injDays && RNG.chance(risk)) {
      const inj = Injury.injure(state, p, RNG, (p.injuryRisk || 0) * 0.8);
      pushEvent(state, {
        type: 'injury',
        team: abbr,
        payload: { playerId: p.id, playerName: p.name, sev: inj.sev, label: inj.label, days: inj.days },
      });
      if (abbr === state.userTeam || inj.sev === 'severe') {
        const cn = Injury.SEV_CN[inj.sev];
        pushInbox(state, {
          type: 'injury',
          title: `${p.name} 受伤：${inj.label}（${cn}）`,
          body: inj.sev === 'minor'
            ? `预计 ${inj.days} 天，期间可以带伤出战，但能力下降约 ${Math.round(p.injury.pen * 100)}%。`
            : `预计缺阵 ${inj.days} 天。`,
        });
      }
    }
  }
  Condition.afterGame(state, abbr, rows, side);
}

export function applyResult(state, g, result) {
  const H = state.teams[g.home];
  const A = state.teams[g.away];
  g.played = true;
  g.hs = result.home.score;
  g.as = result.away.score;
  const hw = g.hs > g.as;
  H.wins += hw ? 1 : 0; H.losses += hw ? 0 : 1;
  A.wins += hw ? 0 : 1; A.losses += hw ? 1 : 0;
  H.pf += g.hs; H.pa += g.as;
  A.pf += g.as; A.pa += g.hs;
  H.streak = hw ? Math.max(1, H.streak + 1) : Math.min(-1, H.streak - 1);
  A.streak = hw ? Math.min(-1, A.streak - 1) : Math.max(1, A.streak + 1);
  H.recent = (H.recent || []).concat([hw ? 1 : 0]).slice(-10);
  A.recent = (A.recent || []).concat([hw ? 0 : 1]).slice(-10);
  accumulate(state, g.home, result.home);
  accumulate(state, g.away, result.away);
}

export function simDayGames(state) {
  const todays = state.games.filter((g) => g.date <= state.date && !g.played);
  const results = [];
  for (const g of todays) {
    const isUser = g.home === state.userTeam || g.away === state.userTeam;
    const res = Sim.playGame(state, g.home, g.away, { events: isUser });
    if (!res) continue;
    applyResult(state, g, res);
    results.push({ game: g, result: res, isUser });
  }
  return results;
}

export function regularSeasonEnd(state) {
  return state.games.reduce((m, g) => (g.date > m ? g.date : m), `${state.season - 1}-10-20`);
}

// ---------------- playoffs ----------------
function seedPlayoffs(state) {
  return {
    East: confStandings(state, 'East').slice(0, 10),
    West: confStandings(state, 'West').slice(0, 10),
  };
}

function makeSeries(id, conf, round, a, b) {
  return { id, conf, round, a, b, wa: 0, wb: 0, done: false, winner: null, next: null, best: round === 0 ? 1 : 4 };
}

export function startPlayoffs(state) {
  const seeds = seedPlayoffs(state);
  const po = { seeds, stage: 'playin', playinStep: 1, series: [], all: [], round: 0, champion: null, started: state.date };
  for (const conf of ['East', 'West']) {
    const s = seeds[conf];
    const g1 = makeSeries(`${conf}-pi78`, conf, 0, s[6].abbr, s[7].abbr);
    const g2 = makeSeries(`${conf}-pi910`, conf, 0, s[8].abbr, s[9].abbr);
    g1.slot = 0; g2.slot = 1;
    po.series.push(g1, g2);
  }
  po.series.forEach((s) => { s.next = state.date; });
  po.all = po.series.slice();
  state.playoffs = po;
}

export function applySeriesResult(state, s, res) {
  const h = res.home.team;
  const a = res.away.team;
  const winner = res.home.score > res.away.score ? h : a;
  accumulate(state, h, res.home, { playoff: true, finals: s.round === 4 });
  accumulate(state, a, res.away, { playoff: true, finals: s.round === 4 });
  state.teams[h].recent = (state.teams[h].recent || []).concat([winner === h ? 1 : 0]).slice(-10);
  state.teams[a].recent = (state.teams[a].recent || []).concat([winner === a ? 1 : 0]).slice(-10);
  if (winner === s.a) s.wa++; else s.wb++;
  const need = s.best === 1 ? 1 : 4;
  if (s.wa >= need || s.wb >= need) { s.done = true; s.winner = winner; }
  else s.next = addDays(state.date, 2);
  return { series: s, result: res, winner };
}

export function nextSeriesMatchup(s) {
  if (!s || s.done) return null;
  const played = s.wa + s.wb;
  const homeIsA = [0, 0, 1, 1, 0, 1, 0][played] === 0;
  return { home: homeIsA ? s.a : s.b, away: homeIsA ? s.b : s.a };
}

function playSeriesGame(state, s) {
  if (s.done) return null;
  const m = nextSeriesMatchup(s);
  if (!m || !m.home || !m.away) {
    s.done = true; s.winner = s.a || s.b;
    return null;
  }
  const isUser = m.home === state.userTeam || m.away === state.userTeam;
  const res = Sim.playGame(state, m.home, m.away, { events: isUser });
  if (!res) {
    const ha = state.teams[m.home];
    const aa = state.teams[m.away];
    const winAbbr = (ha ? ha.wins : 41) >= (aa ? aa.wins : 41) ? m.home : m.away;
    if (winAbbr === s.a) s.wa++; else s.wb++;
    const need = s.best === 1 ? 1 : 4;
    if (s.wa >= need || s.wb >= need) { s.done = true; s.winner = winAbbr; }
    else s.next = addDays(state.date, 2);
    return {
      series: s, winner: winAbbr,
      result: {
        home: { team: m.home, score: winAbbr === m.home ? 105 : 98, rows: [] },
        away: { team: m.away, score: winAbbr === m.away ? 105 : 98, rows: [] },
      },
    };
  }
  return applySeriesResult(state, s, res);
}

function buildRound(po, round, pairs) {
  const next = [];
  const counts = {};
  pairs.forEach((pair, i) => {
    if (!pair[0] || !pair[1]) return;
    const conf = round === 4 ? 'Finals' : pair[2];
    counts[conf] = counts[conf] || 0;
    const s = makeSeries(`r${round}-${i}`, conf, round, pair[0], pair[1]);
    s.slot = counts[conf]++;
    next.push(s);
  });
  po.series = next;
  po.all = (po.all || []).concat(next);
  po.round = round;
  po.stage = round === 1 ? 'r1' : round === 2 ? 'semis' : round === 3 ? 'cf' : 'finals';
  if (!next.length) po.stage = 'done';
}

function advancePlayoffRound(state) {
  const po = state.playoffs;
  const winners = po.series.filter((s) => s.done).map((s) => s.winner);
  if (po.stage === 'playin') {
    const find = (conf, suffix) => (po.all || []).find((s) => s.conf === conf && s.id.endsWith(suffix));
    if (po.playinStep === 1) {
      const next = [];
      for (const conf of ['East', 'West']) {
        const s78 = find(conf, 'pi78');
        const s910 = find(conf, 'pi910');
        if (!s78 || !s910) continue;
        const loser = s78.winner === s78.a ? s78.b : s78.a;
        const g = makeSeries(`${conf}-pi8`, conf, 0, loser, s910.winner);
        g.slot = 2; g.next = state.date;
        next.push(g);
      }
      po.series = next;
      po.all = (po.all || []).concat(next);
      po.playinStep = 2;
      return;
    }
    const pairs = [];
    for (const conf of ['East', 'West']) {
      const seeded = po.seeds[conf].slice(0, 6).map((t) => t.abbr);
      seeded.push(find(conf, 'pi78').winner, find(conf, 'pi8').winner);
      pairs.push([seeded[0], seeded[7], conf], [seeded[3], seeded[4], conf], [seeded[2], seeded[5], conf], [seeded[1], seeded[6], conf]);
    }
    buildRound(po, 1, pairs);
    return;
  }
  const prev = po.series.slice().filter((s) => s.done);
  const pairs = [];
  for (let i = 0; i < prev.length; i += 2) {
    if (prev[i] && prev[i + 1]) pairs.push([prev[i].winner, prev[i + 1].winner, prev[i].conf]);
  }
  const round = po.round + 1;
  if (round > 4) {
    po.champion = winners[0];
    po.stage = 'done';
    return;
  }
  buildRound(po, round, pairs);
}

function playPlayoffDay(state, events) {
  let po = state.playoffs;
  if (!po) { startPlayoffs(state); po = state.playoffs; }
  if (!po) return;
  const finishPlayoffs = () => {
    state.phase = 'offseason';
    pushInbox(state, { type: 'champion', title: `总冠军：${po.champion || '-'}`, body: `${po.champion || '-'} 夺冠，赛季结束。` });
    Season.finishSeason(state);
  };
  if (po.stage === 'done') { finishPlayoffs(); return; }

  const today = state.date;
  let played = false;
  for (const s of po.series) {
    if (s.done || (s.next && s.next > today)) continue;
    const out = playSeriesGame(state, s);
    if (out) {
      played = true;
      events.games.push({
        game: { home: out.result.home.team, away: out.result.away.team, hs: out.result.home.score, as: out.result.away.score, date: today, playoff: true },
        result: out.result,
        isUser: out.result.home.team === state.userTeam || out.result.away.team === state.userTeam,
      });
    }
  }
  if (po.series.every((s) => s.done)) {
    advancePlayoffRound(state);
    if (po.stage === 'done') {
      finishPlayoffs();
    } else {
      const nextDate = played ? addDays(today, 2) : today;
      po.series.forEach((s) => { s.next = nextDate; });
    }
  }
}

export function advanceDay(state) {
  const events = { games: [], notes: [] };
  if (state.phase === 'regular') {
    const before = state.date;
    events.games = simDayGames(state);
    Condition.recover(state);
    state.date = addDays(state.date, 1);
    Condition.daily(state);
    Condition.checkPromises(state);

    const healed = Injury.daily(state, RNG);
    for (const h of healed) {
      if (h.p.team === state.userTeam || (h.p.lastPermDamage && h.p.lastPermDamage.date === state.date)) {
        pushInbox(state, { type: 'injury', title: '伤情更新', body: h.text });
      }
    }

    const negoNews = FA.tickNegotiations(state);
    if (negoNews.length) events.notes.push({ type: 'nego', title: negoNews[0] });

    // Owner monthly review
    const monthly = Owner.monthlyCheck(state);
    if (monthly) events.notes.push({ type: 'owner', title: `老板月报：信任 ${monthly.trust}` });

    // AI League daily pulse (cycle re-eval, trade block, rumors, AI-to-AI trades)
    const aiTick = AILeague.dailyTick(state);
    if (aiTick.trades.length) {
      events.notes.push({ type: 'aiTrade', title: aiTick.trades[0].headline });
    }

    // Trade offers & buyout market
    Trade.pruneOffers(state);
    const off = Trade.pushOffer(state);
    if (off) events.notes.push({ type: 'offer', title: `收到 ${off.from} 的交易报价` });

    if (FA.buyoutOpen(state)) {
      for (const tm of Object.values(state.teams)) {
        if (tm.tpe) tm.tpe = tm.tpe.filter((x) => x.expires >= state.date);
      }
      FA.aiBuyoutMarket(state);
    }

    if (state.deadline && before <= state.deadline && state.date > state.deadline) {
      state.offers = [];
      pushInbox(state, {
        type: 'deadline',
        title: '交易截止日已过',
        body: `本季交易窗口正式关闭，全联盟累计完成 ${state.aiTradesThisSeason || 0} 笔 AI 互交易。买断市场现已开启！`,
      });
      events.notes.push({ type: 'deadline', title: '交易截止日已过' });
    }

    const left = state.games.some((g) => !g.played);
    if (!left) {
      state.phase = 'playoffs';
      state.date = addDays(regularSeasonEnd(state), 3);
      startPlayoffs(state);
      pushInbox(state, { type: 'info', title: '常规赛结束', body: '附加赛与季后赛对阵已确定。' });
    }
  } else if (state.phase === 'playoffs') {
    playPlayoffDay(state, events);
    if (state.phase === 'playoffs') {
      Condition.recover(state);
      state.date = addDays(state.date, 1);
      Injury.daily(state, RNG);
    }
  } else if (state.phase === 'offseason') {
    state.date = addDays(state.date, 1);
    const negoNews = FA.tickNegotiations(state);
    if (negoNews.length) events.notes.push({ type: 'nego', title: negoNews[0] });
  }
  return events;
}

export function startNextSeason(state) {
  return Season.startNewSeason(state, buildSchedule);
}

export const League = {
  DAY, iso, parse, addDays, diffDays,
  buildSchedule, standings, confStandings, advanceDay, applyResult,
  startPlayoffs, regularSeasonEnd, simDayGames, applySeriesResult, nextSeriesMatchup,
  startNextSeason,
};
