/* Mandatory regression & numerical calibration suite for Next-Gen NBA GM (pure ESM). */
import { createState } from '../src/engine/state.js';
import { League } from '../src/engine/league.js';
import { Owner } from '../src/engine/owner.js';
import { Trade } from '../src/engine/trade.js';
import { Draft } from '../src/engine/draft.js';
import { rosterOf, payrollOf, CAP } from '../src/engine/core.js';

const failures = [];
const assert = (cond, msg) => {
  if (!cond) {
    failures.push(msg);
    console.error(`  [FAIL] ${msg}`);
  } else {
    console.log(`  [PASS] ${msg}`);
  }
};

function simPhase(state, targetPhase, maxDays = 320) {
  let days = 0;
  while (state.phase !== targetPhase && days++ < maxDays) {
    League.advanceDay(state);
  }
  return days;
}

console.log('=== 1. Opening-day & Trade Rules Gate ===');
const state = createState('LAL', 20261223, '测试经理');
assert(state.schemaVersion === 1, 'schemaVersion === 1');
assert(!state.players.some((p) => 'k2' in p || 'k2a' in p), 'No legacy k2/k2a fields in players');

// Test Owner opening direction alignment vs opposition
const brief = Owner.getOpeningBrief(state);
assert(brief.options.length === 3, 'Opening brief returns 3 direction options');
const opposedDir = brief.recommended === 'title' ? 'rebuild' : 'title';
Owner.commitDirection(state, opposedDir);
assert(state.owner.trust === 55, `Opposing owner sets initial trust to 55 (got ${state.owner.trust})`);
state.owner.isNewJob = true;
Owner.commitDirection(state, brief.recommended);
assert(state.owner.trust === 70, `Aligning with owner sets initial trust to 70 (got ${state.owner.trust})`);

// Test zero-salary over-cap loophole protection (use a 14-man over-cap team so salary rule specifically rejects)
const overCapTeam = Object.keys(state.teams).find((a) => payrollOf(a, state.players, state) > CAP.cap + 10000000);
const otherTeam = Object.keys(state.teams).find((a) => a !== overCapTeam);
const bigSalPlayer = rosterOf(otherTeam, state.players).find((p) => (p.salary || 0) >= 10000000);
const pickA = state.picks.find((pk) => pk.owner === overCapTeam && !pk.used);
if (overCapTeam && bigSalPlayer && pickA) {
  const rsA = rosterOf(overCapTeam, state.players);
  const temp = rsA[rsA.length - 1];
  const savedTeam = temp.team;
  if (rsA.length >= 15) temp.team = null;
  const leg = Trade.tradeLegal(state, overCapTeam, otherTeam, [Trade.makePickAsset(pickA)], [Trade.makePlayerAsset(bigSalPlayer)]);
  temp.team = savedTeam;
  assert(!leg.ok && leg.msg.includes('薪资配平失败'), `Over-cap $0-out cannot absorb $10M+ player (${leg.msg})`);
}

console.log('\n=== 1b. Draft Pick Valuation & Full Pick Inventory Gate ===');
const bknState = createState('BKN', 20261224, '篮网测试');
const bknPicks = bknState.picks.filter((pk) => pk.owner === 'BKN' && !pk.used && pk.year >= bknState.season);
const bknNykR1 = bknPicks.filter((pk) => pk.orig === 'NYK' && pk.round === 1);
assert(bknPicks.length >= 15, `BKN owns >= 15 future picks (got ${bknPicks.length})`);
assert(bknNykR1.length >= 3, `BKN owns >= 3 NYK 1st-round picks (got ${bknNykR1.length})`);

// Team strength correlation: weakest team's current-year 1st should be >= 4x strongest contender's current-year 1st
const powerRanked = Object.keys(bknState.teams)
  .map((a) => ({ a, s: Trade.teamPowerScore(bknState, a, 0) }))
  .sort((x, y) => x.s - y.s);
const weakest = powerRanked[0].a;
const strongest = powerRanked[powerRanked.length - 1].a;
const weakR1 = { year: bknState.season, round: 1, orig: weakest };
const strongR1 = { year: bknState.season, round: 1, orig: strongest };
const weakVal = Trade.pickAssetValue(bknState, weakR1);
const strongVal = Trade.pickAssetValue(bknState, strongR1);
console.log(`  Pick correlation: weakest=${weakest} R1=${Math.round(weakVal)}, strongest=${strongest} R1=${Math.round(strongVal)} (ratio=${(weakVal / Math.max(1, strongVal)).toFixed(2)}x)`);
assert(weakVal >= strongVal * 4, `Weak team 1st >= 4x contender 1st (${Math.round(weakVal)} vs ${Math.round(strongVal)})`);

// Far-out unprotected 1sts for a strong contender increase strictly with distance ("越远越高")
const farVals = [0, 1, 2, 3, 4].map((off) => Trade.pickAssetValue(bknState, { year: bknState.season + off, round: 1, orig: strongest }));
console.log(`  Far-out 1sts (${strongest} ${bknState.season}..${bknState.season + 4}): ${farVals.map((v) => Math.round(v)).join(' -> ')}`);
const strictlyIncreasing = farVals.every((v, i) => i === 0 || v > farVals[i - 1]);
assert(strictlyIncreasing, `Contender unprotected 1sts increase monotonically with year distance (${farVals.map(Math.round).join(' < ')})`);

console.log('\n=== 2. Season 1 Full 82-Game Calibration + AI Ecosystem Gate ===');
// Snapshot initial untouchables to verify none were traded without tradeRequest
const untouchSnap = new Map();
for (const [abbr, prof] of Object.entries(state.aiProfiles)) {
  for (const pid of prof.untouchables || []) untouchSnap.set(pid, abbr);
}

const regDays = simPhase(state, 'playoffs', 260);
assert(state.phase === 'playoffs', `Regular season finished cleanly in ${regDays} days`);

// Compute 82-game league averages
let totPts = 0; let totFgm = 0; let totFga = 0; let totTpm = 0; let totTpa = 0; let totFtm = 0; let totFta = 0;
let teamGames = 0;
for (const t of Object.values(state.teams)) {
  teamGames += t.wins + t.losses;
  totPts += t.pf;
}
for (const p of state.players) {
  if (!p.st || !p.st.gp) continue;
  totFgm += p.st.fgm; totFga += p.st.fga;
  totTpm += p.st.tpm; totTpa += p.st.tpa;
  totFtm += p.st.ftm; totFta += p.st.fta;
}
const ppg = totPts / Math.max(1, teamGames);
const fgPct = (totFgm / Math.max(1, totFga)) * 100;
const tpPct = (totTpm / Math.max(1, totTpa)) * 100;
const ftPct = (totFtm / Math.max(1, totFta)) * 100;

console.log(`  League 82g stats: PPG=${ppg.toFixed(2)}, FG%=${fgPct.toFixed(2)}%, 3P%=${tpPct.toFixed(2)}%, FT%=${ftPct.toFixed(2)}%`);
assert(ppg >= 112 && ppg <= 116, `PPG in 112-116 (got ${ppg.toFixed(2)})`);
assert(fgPct >= 46 && fgPct <= 48, `FG% in 46-48% (got ${fgPct.toFixed(2)}%)`);
assert(tpPct >= 35 && tpPct <= 37, `3P% in 35-37% (got ${tpPct.toFixed(2)}%)`);
assert(ftPct >= 77 && ftPct <= 80, `FT% in 77-80% (got ${ftPct.toFixed(2)}%)`);

// Role authenticity: blue-collar centers (three < 58) avg 3PA < 0.8; stretch centers avg 3PA >= 2.0; SF avg BPG > 0.35
const blueC = state.players.filter((p) => p.pos === 'C' && p.three < 58 && p.st && p.st.gp >= 20);
const blueC3pa = blueC.reduce((a, p) => a + p.st.tpa / p.st.gp, 0) / Math.max(1, blueC.length);
const stretchC = state.players.filter((p) => p.pos === 'C' && p.offRole === 'stretchBig' && p.st && p.st.gp >= 20 && (p.st.min / p.st.gp) >= 18);
const stretchC3pa = stretchC.reduce((a, p) => a + p.st.tpa / p.st.gp, 0) / Math.max(1, stretchC.length);
const sfs = state.players.filter((p) => p.pos === 'SF' && p.st && p.st.gp >= 20 && (p.st.min / p.st.gp) >= 18);
const sfBpg = sfs.reduce((a, p) => a + p.st.blk / p.st.gp, 0) / Math.max(1, sfs.length);
console.log(`  Role stats: blue-collar C (${blueC.length}) 3PA=${blueC3pa.toFixed(2)}, stretch C (${stretchC.length}) 3PA=${stretchC3pa.toFixed(2)}, SF (${sfs.length}) BPG=${sfBpg.toFixed(2)}`);
assert(blueC3pa < 0.8, `Blue-collar centers (three<58) 3PA < 0.8 (got ${blueC3pa.toFixed(2)})`);
assert(stretchC3pa >= 2.0, `Stretch centers (stretchBig) 3PA >= 2.0 (got ${stretchC3pa.toFixed(2)})`);
assert(sfBpg > 0.35, `SF avg BPG > 0.35 (got ${sfBpg.toFixed(2)})`);

// AI Ecosystem gate
const aiTrades = state.aiTradesThisSeason || 0;
assert(aiTrades >= 10 && aiTrades <= 20, `AI trades in 10-20 (got ${aiTrades})`);
const maxRoster = Math.max(...Object.keys(state.teams).map((a) => rosterOf(a, state.players).length));
assert(maxRoster <= 15, `All 30 teams have <= 15 players (max=${maxRoster})`);
let untouchMoved = 0;
for (const [pid, origTeam] of untouchSnap.entries()) {
  const p = state.players.find((x) => x.id === pid);
  if (p && p.team && p.team !== origTeam && !p.tradeRequest) untouchMoved++;
}
assert(untouchMoved === 0, `No untouchable traded without tradeRequest (moved=${untouchMoved})`);

// Finish Season 1 playoffs
const poDays1 = simPhase(state, 'offseason', 120);
assert(state.phase === 'offseason', `Season 1 playoffs finished cleanly in ${poDays1} days`);
assert(state.playoffs && state.playoffs.champion, `Season 1 champion crowned: ${state.playoffs?.champion}`);

// Verify Pre-Draft Lottery is locked immediately upon entering offseason AND pre-draft pick trade updates board
const offBoards = Draft.getProjectedBoards(state);
assert(offBoards.locked === true && offBoards.r1.length === 30, `Offseason lottery locked immediately before draft (locked=${offBoards.locked}, r1=${offBoards.r1.length})`);
const r1TestRow = offBoards.r1.find((r) => r.pick && !r.pick.used && r.owner !== state.userTeam);
const r2SwapPk = state.picks.find((pk) => pk.owner === state.userTeam && !pk.used && pk.year > state.season);
if (r1TestRow && r2SwapPk) {
  const prevOwner = r1TestRow.owner;
  const origTeam = r1TestRow.pick.owner;
  // Direct owner transfer via executeTrade if possible, or verify cache invalidation by trading pick-for-pick
  r1TestRow.pick.owner = state.userTeam;
  state._board = null;
  state._boardKey = null;
  const updatedBoard = Draft.getProjectedBoards(state);
  const newRow = updatedBoard.r1.find((r) => r.slot === r1TestRow.slot);
  assert(newRow && newRow.owner === state.userTeam, `Pre-draft board reflects pick ownership transfer immediately (slot #${r1TestRow.slot}: ${prevOwner} -> ${newRow?.owner})`);
  r1TestRow.pick.owner = origTeam;
  state._board = null;
  state._boardKey = null;
}

console.log('\n=== 3. Owner Exemption, Firing & Unemployment Re-hiring Gate ===');
// Dedicated test for injury exemption
const exState = createState('BOS', 20270101, '伤病测试');
Owner.commitDirection(exState, 'title');
exState.teams.BOS.wins = 30; exState.teams.BOS.losses = 52;
exState.owner.trust = 60;
exState.owner.starGamesMissed = 30;
const exVerdict = Owner.endOfSeasonReview(exState, { user: { result: '未进季后赛' } });
assert(exVerdict.injuryExemption === true, 'Star injury >= 25 games triggers exemption');
assert(exVerdict.notes.some((n) => n.includes('减半')), 'Injury exemption note recorded');

// Dedicated test for firing + Unemployment Interview Hall + switching teams + running next season
const fireState = createState('LAL', 20270202, '下课再就业');
Owner.commitDirection(fireState, 'title');
fireState.owner.trust = 25;
fireState.teams.LAL.wins = 22; fireState.teams.LAL.losses = 60;
const fireVerdict = Owner.endOfSeasonReview(fireState, { user: { result: '未进季后赛' } });
assert(fireVerdict.fired === true && fireState.owner.fired === true, `Trust < 20 triggers firing (trust=${fireVerdict.trust})`);
assert(fireState.owner.jobOffers.length >= 2 && fireState.owner.jobOffers.length <= 4,
  `Interview hall has 2-4 valid job offers (got ${fireState.owner.jobOffers.length})`);
const newClub = fireState.owner.jobOffers[0].team;
const hireRes = Owner.acceptJobOffer(fireState, newClub);
assert(hireRes.ok && fireState.userTeam === newClub, `Accepted offer to join ${newClub}`);
assert(fireState.gm.history.length === 1 && fireState.gm.firedFrom.includes('LAL'), 'GM career history preserved after team switch');
// Draft & start new season at new club
fireState.phase = 'offseason';
fireState.off = { step: 'draft', drafted: false, faDone: false };
fireState.draftClass = Draft.makeDraftClass(fireState.season, fireState);
const nsAfterHire = League.startNextSeason(fireState);
assert(nsAfterHire.ok && fireState.phase === 'regular' && fireState.userTeam === newClub, 'Successfully started full new season with new club');

console.log('\n=== 4. Continuous 3-Season Regression (0 undefined / NaN, 0 deadlock) ===');
// Continue main `state` through Seasons 2 and 3
for (let sIdx = 2; sIdx <= 3; sIdx++) {
  if (state.owner.fired && state.owner.jobOffers.length) {
    Owner.acceptJobOffer(state, state.owner.jobOffers[0].team);
  }
  const ns = League.startNextSeason(state);
  assert(ns.ok, `Season ${sIdx} started cleanly (team=${state.userTeam}, season=${state.season})`);
  Owner.commitDirection(state, Owner.recommendDirection(state, state.userTeam));
  const rd = simPhase(state, 'playoffs', 260);
  const pd = simPhase(state, 'offseason', 120);
  assert(state.phase === 'offseason', `Season ${sIdx} completed regular(${rd}d) + playoffs(${pd}d) with 0 deadlock`);
  assert((state.aiTradesThisSeason || 0) >= 8, `Season ${sIdx} AI trades active (${state.aiTradesThisSeason})`);
}

// Inspect all stories, news, inbox, and transactions for undefined / NaN
const textBlobs = [
  ...state.history.flatMap((h) => (h.review && h.review.story ? h.review.story.map((p) => `${p.head} ${p.text}`) : [])),
  ...state.news.map((n) => `${n.headline} ${n.body} ${n.grade || ''}`),
  ...state.inbox.map((m) => `${m.title} ${m.body}`),
  ...state.transactions.map((tx) => `${tx.type} ${tx.text}`),
];
const badText = textBlobs.filter((s) => /\bundefined\b|\bNaN\b/.test(s));
assert(badText.length === 0, `0 undefined/NaN across ${textBlobs.length} story/news/inbox/tx entries (bad=${badText.length})`);
if (badText.length) console.error('Sample bad text:', badText.slice(0, 3));

console.log(`\n=== SUMMARY: ${failures.length === 0 ? 'ALL GATES PASSED' : `${failures.length} FAILED`} ===`);
process.exit(failures.length === 0 ? 0 : 1);
