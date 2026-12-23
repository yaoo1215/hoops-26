/* Living AI League System (Soul #2):
   - Periodic 30-team cycle evaluation (contender / playin / seller / tank)
   - League-wide Trade Block & Untouchables protection
   - Authentic NBA-paced AI-to-AI trades (steady mid-season + deadline rush -> 10-18 deals/season)
   - League headlines, trade grades (A+..D), and rumor mill supporting 1-click hijack offers */
import { CAP, RNG, clamp, fmtM, tradeValue, rosterOf, payrollOf } from './core.js';
import {
  tradeBlocked, daysToDeadline, tradeLegal, executeTrade, pickAssetValue,
  makePlayerAsset, makePickAsset, rosterNeed, assetValue,
} from './trade.js';
import { pushEvent, pushNews } from './events.js';
import { ZH } from '../data/zh.js';

export const MODE_LABEL = {
  contender: { label: '争冠买家', pill: 'g' },
  playin: { label: '附加赛观望', pill: 'b' },
  seller: { label: '理性卖家', pill: 'o' },
  tank: { label: '彻底重建', pill: 'r' },
};

export function gradeForRatio(ratio) {
  if (ratio >= 1.22) return 'A+';
  if (ratio >= 1.10) return 'A';
  if (ratio >= 1.02) return 'B+';
  if (ratio >= 0.94) return 'B';
  if (ratio >= 0.86) return 'C+';
  if (ratio >= 0.78) return 'C';
  return 'D';
}

export function evaluateLeague(state, reason = 'periodic') {
  state.aiProfiles = state.aiProfiles || {};
  const teams = Object.values(state.teams);
  const newBlockHighlights = [];

  for (const t of teams) {
    const abbr = t.abbr;
    const rs = rosterOf(abbr, state.players).sort((a, b) => b.ovr - a.ovr);
    const gp = t.wins + t.losses;
    const winPct = gp >= 8 ? t.wins / gp : null;
    const avg5 = rs.slice(0, 5).reduce((a, p) => a + p.ovr, 0) / Math.max(1, Math.min(5, rs.length));

    let mode = 'playin';
    if (winPct != null) {
      if (winPct >= 0.57 || (winPct >= 0.52 && avg5 >= 82.5)) mode = 'contender';
      else if (winPct >= 0.44) mode = 'playin';
      else if (winPct >= 0.34) mode = 'seller';
      else mode = 'tank';
    } else {
      if (avg5 >= 82.2) mode = 'contender';
      else if (avg5 >= 79.2) mode = 'playin';
      else if (avg5 >= 77.2) mode = 'seller';
      else mode = 'tank';
    }

    // Untouchables: franchise cornerstone (top OVR >= 84) or young high-ceiling star (age <= 24 & pot >= 86), unless requesting trade
    const untouchables = [];
    for (let i = 0; i < rs.length; i++) {
      const p = rs[i];
      if (p.tradeRequest) continue;
      const isCornerstone = i === 0 && p.ovr >= 84;
      const isYoungCore = p.age <= 24 && (p.pot || p.ovr) >= 86;
      if (isCornerstone || isYoungCore) untouchables.push(p.id);
    }
    const untouchSet = new Set(untouchables);

    // Trade block: players the club is actively shopping
    const tradeBlock = [];
    for (const p of rs) {
      if (untouchSet.has(p.id)) continue;
      if (p.tradeRequest) { tradeBlock.push(p.id); continue; }
      if (mode === 'tank' || mode === 'seller') {
        if (p.age >= 26 && p.ovr >= 74 && (p.years <= 2 || p.salary >= 10000000)) {
          tradeBlock.push(p.id);
        }
      } else if (mode === 'playin') {
        if (p.age >= 28 && p.years === 1 && p.ovr >= 74) tradeBlock.push(p.id);
      } else if (mode === 'contender') {
        if (p.age <= 23 && p.ovr <= 74 && (p.pot || p.ovr) < 84) tradeBlock.push(p.id);
      }
    }

    // Ensure sellers/tanks always put at least 1-2 real assets on the block
    if ((mode === 'seller' || mode === 'tank') && tradeBlock.length < 2) {
      const extra = rs.filter((p) => !untouchSet.has(p.id) && !tradeBlock.includes(p.id) && p.ovr >= 73 && p.age >= 24)
        .slice(0, 2 - tradeBlock.length);
      extra.forEach((p) => tradeBlock.push(p.id));
    }

    const prevBlock = new Set((state.aiProfiles[abbr] && state.aiProfiles[abbr].tradeBlock) || []);
    const finalBlock = tradeBlock.slice(0, 4);

    if (abbr !== state.userTeam) {
      for (const pid of finalBlock) {
        if (!prevBlock.has(pid)) {
          const pl = rs.find((x) => x.id === pid);
          if (pl && pl.ovr >= 78) newBlockHighlights.push({ abbr, mode, p: pl });
        }
      }
    }

    state.aiProfiles[abbr] = {
      mode,
      needPos: rosterNeed(abbr, state.players),
      tradeBlock: finalBlock,
      untouchables,
      updatedAt: state.date,
    };
  }

  // Publish 2-3 headlines when notable players hit the block
  const picks = RNG.shuffle(newBlockHighlights).sort((a, b) => b.p.ovr - a.p.ovr).slice(0, reason === 'opening' ? 3 : 2);
  for (const item of picks) {
    const ml = MODE_LABEL[item.mode] ? MODE_LABEL[item.mode].label : '交易调整';
    pushNews(state, {
      kind: 'block',
      headline: `🏷️ 货架更新：${ZH.teamShort(item.abbr)}（${ml}）将 ${ZH.name(item.p.name)}（${item.p.ovr}）摆上交易货架`,
      body: `${ZH.team(item.abbr)}正在听取关于 ${ZH.name(item.p.name)}（${item.p.pos}，${item.p.age} 岁，年薪 ${fmtM(item.p.salary)}）的报价，争冠队可趁机截胡补强。`,
      teams: [item.abbr],
      playerId: item.p.id,
    });
  }

  return state.aiProfiles;
}

function isUntouchable(state, abbr, pid) {
  const prof = state.aiProfiles && state.aiProfiles[abbr];
  if (!prof || !prof.untouchables) return false;
  const p = state.players.find((x) => x.id === pid);
  if (p && p.tradeRequest) return false;
  return prof.untouchables.includes(pid);
}

function buildSellerToBuyerDeal(state, buyer, seller) {
  const profS = state.aiProfiles[seller];
  const profB = state.aiProfiles[buyer];
  if (!profS || !profB) return null;

  const sellerRoster = rosterOf(seller, state.players);
  const buyerRoster = rosterOf(buyer, state.players);
  if (sellerRoster.length < 7 || buyerRoster.length < 7) return null;

  // Pick a target from seller's tradeBlock (or tradeRequest star), never an untouchable
  let targets = (profS.tradeBlock || [])
    .map((id) => sellerRoster.find((p) => p.id === id))
    .filter((p) => p && !isUntouchable(state, seller, p.id) && p.ovr >= 73 && (p.salary || 0) > 0);
  if (!targets.length) {
    targets = sellerRoster.filter((p) => !isUntouchable(state, seller, p.id) && p.ovr >= 74 && p.ovr <= 85 && (p.salary || 0) > 0);
  }
  if (!targets.length) return null;

  // Prefer matching buyer's needPos
  const needMatches = targets.filter((p) => p.pos === profB.needPos);
  const target = needMatches.length && RNG.chance(0.7) ? RNG.pick(needMatches) : RNG.pick(targets);
  if (!target) return null;

  // Respect NTC if buyer is struggling
  const bt = state.teams[buyer];
  const bPct = (bt.wins + bt.losses) >= 10 ? bt.wins / (bt.wins + bt.losses) : 0.55;
  if (target.noTrade && !target.tradeRequest && bPct < 0.48) return null;

  const targetSal = target.salary || 0;
  const targetVal = tradeValue(target);
  const outS = [makePlayerAsset(target)];

  // Buyer builds matching salary from non-untouchables + picks
  const buyerPool = buyerRoster
    .filter((p) => !isUntouchable(state, buyer, p.id) && p.ovr <= target.ovr + 1 && (p.salary || 0) > 0)
    .sort((a, b) => Math.abs((a.salary || 0) - targetSal) - Math.abs((b.salary || 0) - targetSal));
  if (!buyerPool.length) return null;

  const buyerPicks = state.picks
    .filter((pk) => pk.owner === buyer && !pk.used && pk.year >= state.season && pk.year <= state.season + 4)
    .sort((a, b) => pickAssetValue(state, a) - pickAssetValue(state, b));
  const sellerPicks = state.picks
    .filter((pk) => pk.owner === seller && !pk.used && pk.year >= state.season && pk.year <= state.season + 4)
    .sort((a, b) => pickAssetValue(state, a) - pickAssetValue(state, b));

  // Try 1-player or 2-player matching package
  let outB = null;
  for (const p1 of buyerPool.slice(0, 7)) {
    const cand = [makePlayerAsset(p1)];
    if (tradeLegal(state, buyer, seller, cand, outS).ok) {
      outB = cand;
      break;
    }
    for (const p2 of buyerPool.slice(0, 8)) {
      if (p2.id === p1.id) continue;
      const cand2 = [makePlayerAsset(p1), makePlayerAsset(p2)];
      if (tradeLegal(state, buyer, seller, cand2, outS).ok) {
        outB = cand2;
        break;
      }
    }
    if (outB) break;
  }
  if (!outB) return null;

  // Balance value with picks (buyer adds picks if underpaying; seller adds 2nd-rounder if buyer overpays)
  let vB = outB.reduce((a, x) => a + assetValue(state, x), 0);
  let vS = outS.reduce((a, x) => a + assetValue(state, x), 0);

  let added = 0;
  while (vB < vS * 0.90 && added < 2) {
    const gap = vS - vB;
    const avail = buyerPicks.filter((pk) => !outB.some((x) => x.id === pk.id));
    if (!avail.length) break;
    const pk = avail.find((q) => pickAssetValue(state, q) >= gap * 0.65) || avail[avail.length - 1];
    outB.push(makePickAsset(pk));
    vB += pickAssetValue(state, pk);
    added++;
  }
  if (vB > vS * 1.24 && sellerPicks.length) {
    const pk = sellerPicks.find((q) => pickAssetValue(state, q) <= (vB - vS) * 0.95);
    if (pk) {
      outS.push(makePickAsset(pk));
      vS += pickAssetValue(state, pk);
    }
  }

  const ratio = vB / Math.max(1, vS);
  if (ratio < 0.78 || ratio > 1.32) return null;
  if (!tradeLegal(state, buyer, seller, outB, outS).ok) return null;
  return { buyer, seller, outB, outS, vB, vS, target };
}

export function tryAITrade(state, opts = {}) {
  if (tradeBlocked(state)) return null;
  if (!state.aiProfiles || !Object.keys(state.aiProfiles).length) evaluateLeague(state, 'init');

  const aiTeams = Object.keys(state.teams).filter((a) => a !== state.userTeam);
  const buyers = aiTeams.filter((a) => ['contender', 'playin'].includes(state.aiProfiles[a]?.mode));
  const sellers = aiTeams.filter((a) => ['seller', 'tank'].includes(state.aiProfiles[a]?.mode));
  const anyBuyers = buyers.length ? buyers : aiTeams;
  const anySellers = sellers.length ? sellers : aiTeams;

  // Also prioritize teams with an unhappy player requesting a trade
  const demandTeams = aiTeams.filter((a) => rosterOf(a, state.players).some((p) => p.tradeRequest));

  const maxAttempts = opts.deadlineRush ? 28 : 16;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const seller = demandTeams.length && attempt < 4
      ? RNG.pick(demandTeams)
      : (attempt < maxAttempts * 0.75 ? RNG.pick(anySellers) : RNG.pick(aiTeams));
    const buyer = attempt < maxAttempts * 0.8 ? RNG.pick(anyBuyers) : RNG.pick(aiTeams);
    if (!buyer || !seller || buyer === seller) continue;

    const deal = buildSellerToBuyerDeal(state, buyer, seller);
    if (!deal) continue;

    // Final safety check: never trade any untouchable without tradeRequest
    const violated = deal.outB.concat(deal.outS).some((x) => {
      if (x.kind !== 'player') return false;
      const p = state.players.find((q) => q.id === x.id);
      if (!p) return false;
      return isUntouchable(state, p.team, p.id);
    });
    if (violated) continue;

    const res = executeTrade(state, deal.buyer, deal.seller, deal.outB, deal.outS, { aiOnly: true, silent: true });
    if (!res.ok) continue;

    const gradeB = gradeForRatio(deal.vS / Math.max(1, deal.vB));
    const gradeS = gradeForRatio(deal.vB / Math.max(1, deal.vS));
    const headline = `🔁 官宣交易：${ZH.teamShort(deal.buyer)}引进 ${ZH.name(deal.target.name)}（${deal.target.ovr}），与${ZH.teamShort(deal.seller)}达成协议`;
    const body = `${ZH.teamShort(deal.buyer)}送出 ${deal.outB.map((x) => x.kind === 'player' ? ZH.name(x.name) : x.name).join(' + ')}，`
      + `得到 ${deal.outS.map((x) => x.kind === 'player' ? ZH.name(x.name) : x.name).join(' + ')}。`
      + `评级：${ZH.teamShort(deal.buyer)} ${gradeB} ｜ ${ZH.teamShort(deal.seller)} ${gradeS}。`;

    pushNews(state, {
      kind: 'trade',
      headline,
      body,
      teams: [deal.buyer, deal.seller],
      playerId: deal.target.id,
      grade: `${deal.buyer} ${gradeB} / ${deal.seller} ${gradeS}`,
    });

    // Remove traded players from tradeBlock
    [deal.buyer, deal.seller].forEach((abbr) => {
      if (state.aiProfiles[abbr]) {
        const tradedIds = new Set(deal.outB.concat(deal.outS).filter((x) => x.kind === 'player').map((x) => x.id));
        state.aiProfiles[abbr].tradeBlock = (state.aiProfiles[abbr].tradeBlock || []).filter((id) => !tradedIds.has(id));
      }
    });

    state.aiTradesThisSeason = (state.aiTradesThisSeason || 0) + 1;
    return { ...deal, gradeB, gradeS, headline };
  }
  return null;
}

function maybeEmitRumor(state) {
  if (tradeBlocked(state)) return null;
  const aiTeams = Object.keys(state.teams).filter((a) => a !== state.userTeam);
  const sellers = aiTeams.filter((a) => (state.aiProfiles?.[a]?.tradeBlock || []).length > 0);
  const buyers = aiTeams.filter((a) => state.aiProfiles?.[a]?.mode === 'contender');
  if (!sellers.length || !buyers.length) return null;

  const seller = RNG.pick(sellers);
  const buyer = RNG.pick(buyers.filter((b) => b !== seller));
  if (!buyer) return null;
  const blockIds = state.aiProfiles[seller].tradeBlock;
  const p = state.players.find((x) => x.id === RNG.pick(blockIds) && x.team === seller && !x.retired);
  if (!p) return null;

  return pushNews(state, {
    kind: 'rumor',
    headline: `🗣️ 交易流言：${ZH.teamShort(buyer)}正在询价${ZH.teamShort(seller)}的 ${ZH.name(p.name)}（${p.ovr}）`,
    body: `据联盟消息源透露，${ZH.team(buyer)}有意补强 ${p.pos} 位置，正与${ZH.teamShort(seller)}讨论 ${ZH.name(p.name)}（年薪 ${fmtM(p.salary)}）的交易框架。你可以立即出手截胡报价！`,
    teams: [seller, buyer],
    playerId: p.id,
  });
}

export function dailyTick(state) {
  if (state.phase !== 'regular') return { trades: [], evaluated: false };
  const out = { trades: [], evaluated: false };
  const date = state.date || '';
  const dtd = daysToDeadline(state);

  // Periodic league evaluation: opening day, Dec 15, and 14 days before deadline
  const dec15 = `${state.season - 1}-12-15`;
  if (!state.aiProfiles || !Object.keys(state.aiProfiles).length) {
    evaluateLeague(state, 'opening');
    out.evaluated = true;
  } else if (date === dec15 && state._aiEvalMark !== 'dec15') {
    state._aiEvalMark = 'dec15';
    evaluateLeague(state, 'dec15');
    out.evaluated = true;
  } else if (dtd === 14 && state._aiEvalMark !== 'rush') {
    state._aiEvalMark = 'rush';
    evaluateLeague(state, 'deadlineRush');
    out.evaluated = true;
  }

  if (tradeBlocked(state)) return out;

  // Rumor mill (~every 5-7 days, faster near deadline)
  const rumorP = (dtd >= 0 && dtd <= 14) ? 0.30 : 0.14;
  if (RNG.chance(rumorP)) maybeEmitRumor(state);

  // AI-to-AI trades: target 10-18 deals/season
  // Pre-rush (~90 days): ~0.06/day -> ~5-6 deals; Rush (14 days): ~0.65/day -> ~8-9 deals; Deadline day: 1-2 extra
  const doneSoFar = state.aiTradesThisSeason || 0;
  if (doneSoFar >= 18) return out;

  const inRush = dtd >= 0 && dtd <= 14;
  if (dtd === 0) {
    // Deadline day climax (2-3 attempts so deadline day always buzzes)
    const want = Math.min(3, Math.max(1, 13 - doneSoFar));
    for (let i = 0; i < want && (state.aiTradesThisSeason || 0) < 18; i++) {
      const tr = tryAITrade(state, { deadlineRush: true });
      if (tr) out.trades.push(tr);
    }
    return out;
  }

  const pTrade = inRush
    ? (doneSoFar < 11 ? 0.72 : 0.45)
    : (doneSoFar < 7 ? 0.065 : 0.025);

  if (RNG.chance(pTrade)) {
    const tr = tryAITrade(state, { deadlineRush: inRush });
    if (tr) out.trades.push(tr);
  }
  return out;
}

export function listTradeBlock(state) {
  const rows = [];
  for (const [abbr, prof] of Object.entries(state.aiProfiles || {})) {
    for (const pid of prof.tradeBlock || []) {
      const p = state.players.find((x) => x.id === pid && x.team === abbr && !x.retired);
      if (p) rows.push({ team: abbr, mode: prof.mode, player: p });
    }
  }
  rows.sort((a, b) => b.player.ovr - a.player.ovr);
  return rows;
}

export const AILeague = {
  MODE_LABEL, evaluateLeague, tryAITrade, dailyTick, listTradeBlock, gradeForRatio,
};
