/* Game simulation: possession-based, produces box score + play-by-play. */
(function (root) {
  'use strict';
  const { RNG, clamp, mean } = root.Core;

  // Calibrated against 2025-26 league averages (v3.0 realistic FT%, shot profile, SF defense).
  const TUNE = {
    rimPct: 0.658, midPct: 0.420, threePct: 0.338,
    tovRate: 0.134, orbRate: 0.232,
    homeAdv: 0.021,
    foulRim: 0.198, foulMid: 0.064, foulThree: 0.032, andOne: 0.068,
    actionWeights: { transition: 0.115, pnr: 0.185, iso: 0.135, post: 0.095, spot: 0.240, cut: 0.135, offscreen: 0.095 },
    shotMix: {
      transition: { rim: 0.60, mid: 0.02, three: 0.38 },
      pnr: { rim: 0.38, mid: 0.26, three: 0.36 },
      iso: { rim: 0.26, mid: 0.44, three: 0.30 },
      post: { rim: 0.74, mid: 0.24, three: 0.02 },
      spot: { rim: 0.05, mid: 0.20, three: 0.75 },
      cut: { rim: 0.86, mid: 0.13, three: 0.01 },
      offscreen: { rim: 0.10, mid: 0.38, three: 0.52 },
    },
  };

  const POS_BIG = { PF: 1, C: 1 };
  const isOut = (p) => (root.Injury ? root.Injury.isOut(p) : !!p.injDays);
  const POS_IDX = { PG: 1, SG: 2, SF: 3, PF: 4, C: 5 };

  // Free-throw percentage mapped from internal engine ft scale (league avg ~62 -> ~77.5% FT).
  function ftPctOf(p) {
    return clamp(0.775 + ((p.ft || 62) - 62) * 0.0055, 0.52, 0.93);
  }

  function usageWeight(p) {
    const scoring = 0.42 * (p.ins || 55) + 0.36 * (p.three || 50) + 0.22 * (p.mid || 50);
    const star = Math.pow(Math.max(2, root.Core.effOvr(p) - 46), 1.28);
    // how much of the offense runs through him: shot-making and creation, not defense
    return star * (0.52 + scoring / 190 + (p.handle || 50) / 420) * (1 + (p.usageBias || 0));
  }

  function buildContext(teamAbbr, players, tactics, isHome, teamState) {
    let roster = players.filter((p) => p.team === teamAbbr && !p.retired && !isOut(p) && !p.restNextGame);
    // never let rest flags make a team unplayable
    if (roster.length < 5) roster = players.filter((p) => p.team === teamAbbr && !p.retired && !isOut(p));
    if (roster.length < 5) {
      // emergency: dress the least-injured bodies rather than deadlock the season
      const hurt = players.filter((p) => p.team === teamAbbr && !p.retired)
        .sort((a, b) => (a.injDays || 0) - (b.injDays || 0));
      hurt.slice(0, 5 - roster.length).forEach((p) => { p.injDays = 0; });
      roster = players.filter((p) => p.team === teamAbbr && !p.retired);
    }
    if (roster.length < 5) return null;
    const minutes = root.Core.rotation(roster, tactics, { manual: teamState && teamState.rotation });
    const chem = teamState && teamState.chemistry != null ? teamState.chemistry : 70;
    // the coach's system is folded into the tactics the engine actually runs
    const t = root.Staff ? root.Staff.tacticsFor(teamState && teamState.coach, tactics) : (tactics || {});
    if (root.Staff && teamState && teamState.coach) {
      t.coachOff = root.Staff.coachOff(teamState.coach);
      t.coachDef = root.Staff.coachDef(teamState.coach);
    }
    const five0 = root.Core.bestFive([...minutes.keys()], (p) => (minutes.get(p) || 0) * 0.02);
    const r = root.Core.lineupRating(five0, t);
    const wUsage = roster.map((p) => ({ p, w: usageWeight(p) }));
    const tw = wUsage.reduce((a, x) => a + x.w, 0);
    wUsage.forEach((x) => { x.p.usage = x.w / tw; });
    // shot share: stars take a bigger but bounded slice of the pie
    const shareRaw = roster.map((p) => Math.pow(Math.max(6, p.ovr - 42), 1.05));
    const shareSum = shareRaw.reduce((a, b) => a + b, 0);
    roster.forEach((p, i) => { p.share = shareRaw[i] / shareSum; });
    return {
      team: teamAbbr, roster, minutes, tactics: t,
      off: r.off, def: r.def, reb: r.reb, pace: r.pace,
      isHome, usage: wUsage, chemMul: 0.975 + (chem / 100) * 0.05,
    };
  }

  function pickWeighted(list, weightFn) {
    let total = 0;
    for (const x of list) total += weightFn(x);
    if (total <= 0) return list[0];
    let r = RNG.next() * total;
    for (const x of list) { r -= weightFn(x); if (r <= 0) return x; }
    return list[list.length - 1];
  }

  function pickAction(t) {
    const w = { ...TUNE.actionWeights };
    const bias = t.threeBias || 0;
    w.spot *= 1 + bias * 0.18;
    w.offscreen *= 1 + bias * 0.12;
    w.post *= 1 - bias * 0.10;
    w.iso += (t.isoBias || 0) * 0.05;
    const ab = t.actionBias || {};
    for (const k of Object.keys(ab)) {
      if (w[k] != null) w[k] = Math.max(0.01, w[k] * (1 + ab[k]));
    }
    const keys = Object.keys(w);
    return pickWeighted(keys, (k) => w[k]);
  }

  function chooseShooter(ctx, action, five, clutch) {
    let skill;
    let roleMul = () => 1;
    switch (action) {
      case 'spot':
        skill = (p) => p.three || 40;
        roleMul = (p) => Math.pow(clamp(((p.three || 35) - 18) / 48, 0.06, 1.18), 2.0);
        break;
      case 'offscreen':
        skill = (p) => 0.6 * (p.three || 40) + 0.4 * (p.mid || 40);
        roleMul = (p) => Math.pow(clamp((0.65 * (p.three || 35) + 0.35 * (p.mid || 40) - 18) / 48, 0.10, 1.18), 1.7);
        break;
      case 'post':
        skill = (p) => 0.75 * (p.ins || 40) + 0.25 * (p.str || 40) + (p.h - 79) * 1.4;
        roleMul = (p) => Math.pow(clamp(((p.ins || 45) + (p.h - 76) * 2.2) / 68, 0.22, 1.30), 1.4);
        break;
      case 'pnr':
        skill = (p) => 0.45 * (p.handle || 40) + 0.3 * (p.pass || 40) + 0.25 * (p.three || 40);
        roleMul = (p) => clamp(((p.handle || 45) + 22) / 72, 0.50, 1.16);
        break;
      case 'iso':
        skill = (p) => 0.55 * (p.handle || 40) + 0.45 * (p.mid || 40);
        roleMul = (p) => clamp(((p.handle || 45) + 20) / 72, 0.45, 1.18);
        break;
      case 'cut':
        skill = (p) => 0.65 * (p.ins || 40) + 0.35 * (p.spd || 40);
        break;
      default:
        skill = (p) => 0.6 * (p.spd || 40) + 0.4 * (p.ins || 40);
    }
    if (clutch) {
      // the ball finds the best player: share matters much more than it does in a
      // normal possession, and the star's rating adds on top of it
      const star = (p) => 0.65 + Math.max(0, (root.Core.effOvr(p) - 60) / 52);
      return pickWeighted(five, (p) => Math.pow(p.share || 0.1, 0.26) * star(p) * roleMul(p) * (0.88 + (skill(p) / 99) * 0.24));
    }
    return pickWeighted(five, (p) => Math.pow(p.share || 0.1, 0.32) * roleMul(p) * (0.85 + (skill(p) / 99) * 0.30));
  }

  function chooseDefender(defCtx, five, action, shotType) {
    const perim = five.filter((p) => p.pos === 'PG' || p.pos === 'SG' || p.pos === 'SF');
    const interior = five.filter((p) => p.pos === 'SF' || p.pos === 'PF' || p.pos === 'C');
    if (shotType === 'three' || action === 'pnr' || action === 'iso') {
      const pool = perim.length ? perim : five;
      return pickWeighted(pool, (p) => (p.pdef || 50) ** 1.45);
    }
    if (shotType === 'mid') {
      const wings = five.filter((p) => p.pos === 'SG' || p.pos === 'SF' || p.pos === 'PF');
      const pool = wings.length ? wings : five;
      return pickWeighted(pool, (p) => ((p.pdef || 50) * 0.55 + (p.idef || 50) * 0.45) ** 1.35);
    }
    const pool = interior.length ? interior : five;
    return pickWeighted(pool, (p) => {
      const posW = p.pos === 'C' ? 1.55 : p.pos === 'PF' ? 1.12 : 0.48;
      return posW * Math.max(10, (p.idef || 50) * 1.15 + Math.max(0, (p.h || 78) - 76) * 2.4) ** 1.35;
    });
  }

  function createSession(state, homeAbbr, awayAbbr, opts = {}) {
    const tacticsFor = (abbr) => (state.teams[abbr] && state.teams[abbr].tactics) || {};
    const H = buildContext(homeAbbr, state.players, tacticsFor(homeAbbr), true, state.teams[homeAbbr]);
    const A = buildContext(awayAbbr, state.players, tacticsFor(awayAbbr), false, state.teams[awayAbbr]);
    if (!H || !A) return null;

    const box = {};
    const ensure = (p) => (box[p.id] ||= {
      id: p.id, name: p.name, pos: p.pos, team: p.team,
      min: 0, pts: 0, reb: 0, oreb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0,
      fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, pm: 0,
    });
    [...H.roster, ...A.roster].forEach(ensure);

    const onCourt = { [homeAbbr]: [], [awayAbbr]: [] };
    const secs = {};
    const hot = {};
    [...H.roster, ...A.roster].forEach((p) => { secs[p.id] = 0; hot[p.id] = 0; });

    const events = [];
    const qScores = { home: [], away: [] };
    const totals = {
      [homeAbbr]: { fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, reb: 0, oreb: 0, tov: 0, pf: 0, stl: 0, blk: 0, pts: 0 },
      [awayAbbr]: { fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, reb: 0, oreb: 0, tov: 0, pf: 0, stl: 0, blk: 0, pts: 0 },
    };

    const ctxOf = (abbr) => (abbr === homeAbbr ? H : A);
    const oppOf = (abbr) => (abbr === homeAbbr ? A : H);
    const score = { [homeAbbr]: 0, [awayAbbr]: 0 };

    const planned = (ctx) => [...ctx.minutes.keys()];

    // one player per position, ordered PG..C, weighted by the minutes still owed
    function pickFive(ctx, pool) {
      const remain = (p) => Math.max(0, (ctx.minutes.get(p) || 0) - secs[p.id] / 60);
      const list = (pool && pool.length ? pool : planned(ctx));
      const five = root.Core.bestFive(list, (p) => remain(p) * 1.4);
      return five.length === 5 ? five : list.slice(0, 5);
    }

    function remainingFive(ctx) { return pickFive(ctx); }
    function freshFive(ctx) { return pickFive(ctx); }

    // substitution: keep the five with the most remaining planned minutes
    // a coach can pin the five he wants on the floor between quarters
    const forced = { [homeAbbr]: null, [awayAbbr]: null };
    // watching a game means the coach (you) decides who plays; skipping means the
    // rotation does it. Auto-sub can be switched back on from the live panel.
    const autoSub = { [homeAbbr]: opts.autoSub !== false, [awayAbbr]: true };

    function pinnedFive(abbr) {
      const ids = forced[abbr];
      if (!ids || !ids.length) return null;
      const ctx = ctxOf(abbr);
      const five = ids.map((id) => ctx.roster.find((p) => p.id === id)).filter((p) => p && !isOut(p) && box[p.id].pf < 5);
      return five.length === 5 ? five : null;
    }

    function refreshRatings(abbr) {
      const five = onCourt[abbr];
      if (!five || !five.length) return;
      const ctx = ctxOf(abbr);
      const r = root.Core.lineupRating(five, ctx.tactics);
      ctx.off = r.off;
      ctx.def = r.def;
      ctx.reb = r.reb;
      ctx.pace = r.pace;
    }

    function primaryHandler(five, excludeId) {
      const pool = five.filter((p) => p.id !== excludeId);
      const list = pool.length ? pool : five;
      return list.slice().sort((a, b) =>
        ((b.pos === 'PG' ? 14 : b.pos === 'SG' ? 6 : 0) + (b.handle || 50) * 0.7 + (b.pass || 50) * 0.5)
        - ((a.pos === 'PG' ? 14 : a.pos === 'SG' ? 6 : 0) + (a.handle || 50) * 0.7 + (a.pass || 50) * 0.5))[0];
    }

    function primaryScreener(five, excludeA, excludeB) {
      const pool = five.filter((p) => p.id !== excludeA && p.id !== excludeB);
      const list = pool.length ? pool : five.filter((p) => p.id !== excludeA);
      if (!list.length) return null;
      return list.slice().sort((a, b) =>
        ((b.pos === 'C' ? 18 : b.pos === 'PF' ? 12 : 0) + (b.str || 50) * 0.5 + (b.h || 78) * 0.5)
        - ((a.pos === 'C' ? 18 : a.pos === 'PF' ? 12 : 0) + (a.str || 50) * 0.5 + (a.h || 78) * 0.5))[0];
    }

    function substitute(abbr) {
      const ctx = ctxOf(abbr);
      const five = onCourt[abbr];
      const remain = (p) => (ctx.minutes.get(p) || 0) - secs[p.id] / 60;
      const pool = [...ctx.minutes.keys()].sort((a, b) => remain(b) - remain(a));
      const next = pinnedFive(abbr) || pickFive(ctx, pool);
      // players in foul trouble sit
      const fixed = next.map((p) => (box[p.id].pf >= 5 ? pool.find((q) => !next.includes(q) && box[q.id].pf < 5) || p : p));
      onCourt[abbr] = fixed;
      refreshRatings(abbr);
      return five.filter((p) => !fixed.includes(p));
    }

    function foulOut(abbr) {
      const five = onCourt[abbr];
      const bad = five.filter((p) => box[p.id].pf >= 6);
      if (!bad.length) return;
      const ctx = ctxOf(abbr);
      const pool = [...ctx.minutes.keys()].filter((p) => !five.includes(p) && !isOut(p) && box[p.id].pf < 6);
      for (const p of bad) {
        const rep = pool.sort((a, b) => (b.ovr || 0) - (a.ovr || 0))[0];
        if (!rep) break;
        onCourt[abbr] = onCourt[abbr].map((x) => (x === p ? rep : x));
        pool.splice(pool.indexOf(rep), 1);
        hot[rep.id] = 0;
      }
      refreshRatings(abbr);
    }

    function award(abbr, pts) {
      score[abbr] += pts;
      const other = abbr === homeAbbr ? awayAbbr : homeAbbr;
      onCourt[abbr].forEach((p) => { box[p.id].pm += pts; });
      onCourt[other].forEach((p) => { box[p.id].pm -= pts; });
    }

    function addTime(abbr, seconds) {
      onCourt[abbr].forEach((p) => { secs[p.id] += seconds; });
    }

    let nextEntry = { kind: 'tip', pid: null };
    const timeouts = { [homeAbbr]: 7, [awayAbbr]: 7 };

    function resolve(offAbbr, defAbbr, q, clockStart, dur, clutch) {
      const off = ctxOf(offAbbr), def = ctxOf(defAbbr);
      const five = onCourt[offAbbr], dfive = onCourt[defAbbr];
      const oStats = totals[offAbbr], dStats = totals[defAbbr];
      const entry = nextEntry.kind;
      const entryPid = nextEntry.pid;
      const clockEnd = Math.max(0, Math.round(clockStart - dur));
      const pg = primaryHandler(five);

      // turnovers: four flavours, so the play-by-play reads like basketball
      const tovP = TUNE.tovRate * (1 + (0.5 - off.off / 130) * 0.55);
      if (RNG.chance(tovP)) {
        const handler = pickWeighted(five, (p) => (p.handle || 50) ** 1.3 * (p.usage * 30 + 1));
        const roll = RNG.next();
        const kind = roll < 0.45 ? 'badpass' : roll < 0.65 ? 'lostball' : roll < 0.85 ? 'offfoul' : 'travel';
        box[handler.id].tov++; oStats.tov++;
        let thief = null;
        if (kind === 'badpass' || (kind === 'lostball' && RNG.chance(0.7))) {
          thief = pickWeighted(dfive, (p) => (p.pdef || 50) ** 1.8 * (kind === 'badpass' ? (p.diq || 50) : (p.spd || 50)));
          if (thief) { box[thief.id].stl++; dStats.stl++; }
        } else if (kind === 'offfoul') {
          box[handler.id].pf++; oStats.pf++;
        }
        const target = five.find((p) => p.id !== handler.id) || handler;
        nextEntry = thief ? { kind: 'steal', pid: thief.id } : { kind: 'dead', pid: null };
        events.push({
          q, clock: clockEnd, clockStart: Math.round(clockStart), dur: Math.round(dur),
          team: offAbbr, action: 'turnover', kind, play: 'pnr', entry, entryPid,
          handler: handler.id, passTarget: target.id, pid: handler.id, made: false, pts: 0,
          steal: thief ? thief.id : null,
        });
        return 0;
      }

      let action = pickAction(off.tactics);
      // Fast breaks only happen off a live rebound or steal (never off an inbound!)
      if (action === 'transition' && entry !== 'rebound' && entry !== 'steal') {
        action = RNG.chance(0.5) ? 'pnr' : 'spot';
      }
      if ((entry === 'steal') && RNG.chance(0.62)) action = 'transition';
      // last three minutes, one-possession game: clear out and let the star go to work
      if (clutch && RNG.chance(0.38)) action = RNG.chance(0.68) ? 'iso' : 'pnr';

      const shooter = chooseShooter(off, action, five, clutch);
      const mix = TUNE.shotMix[action];
      // Shooter-aware shot profile: non-shooting bigs won't hoist threes, snipers lean into threes
      const threeTend = clamp(((shooter.three || 35) - 24) / 36, 0.015, 1.25);
      const midTend = clamp(((shooter.mid || 45) - 22) / 42, 0.20, 1.30);
      const rimTend = clamp(((shooter.ins || 50) - 20) / 42, 0.40, 1.45);
      const shotW = { rim: mix.rim * rimTend, mid: mix.mid * midTend, three: mix.three * threeTend };
      const shotType = pickWeighted(['rim', 'mid', 'three'], (k) => shotW[k]);
      const screener = primaryScreener(five, pg ? pg.id : null, shooter.id);
      const handler = (action === 'iso' || action === 'pnr') && (shooter.handle || 50) >= 65
        ? shooter : (pg || shooter);

      // shooting foul before the shot
      const foulP = shotType === 'rim' ? TUNE.foulRim : shotType === 'three' ? TUNE.foulThree : TUNE.foulMid;
      if (RNG.chance(foulP)) {
        const ftN = shotType === 'three' ? 3 : 2;
        const ftPct = ftPctOf(shooter);
        let made = 0;
        const ftSeq = [];
        for (let i = 0; i < ftN; i++) {
          const ok = RNG.chance(ftPct);
          ftSeq.push(ok);
          if (ok) made++;
        }
        box[shooter.id].ftm += made; box[shooter.id].fta += ftN; box[shooter.id].pts += made;
        oStats.ftm += made; oStats.fta += ftN; oStats.pts += made;
        award(offAbbr, made);
        const df = chooseDefender(def, dfive, action, shotType);
        box[df.id].pf++; dStats.pf++;
        const lastMade = ftSeq[ftSeq.length - 1];
        const ftReb = lastMade ? null : pickWeighted(dfive, (p) => (p.reb || 50) ** 1.18);
        nextEntry = lastMade ? { kind: 'inbound', pid: null } : { kind: 'rebound', pid: ftReb ? ftReb.id : null };
        events.push({
          q, clock: clockEnd, clockStart: Math.round(clockStart), dur: Math.round(dur),
          team: offAbbr, action: 'foul', kind: 'shooting', play: action, entry, entryPid,
          handler: handler.id, screener: screener ? screener.id : null,
          shot: shotType, pid: shooter.id, defender: df.id, made: made > 0, pts: made,
          ft: true, fta: ftN, ftm: made, ftSeq, reb: ftReb ? ftReb.id : null,
        });
        return made;
      }

      const skill = shotType === 'rim' ? shooter.ins : shotType === 'mid' ? shooter.mid : shooter.three;
      const defender = chooseDefender(def, dfive, action, shotType);
      const defSkill = shotType === 'rim' ? defender.idef : shotType === 'mid' ? (defender.pdef * 0.5 + defender.idef * 0.5) : defender.pdef;
      const base = shotType === 'rim' ? TUNE.rimPct : shotType === 'mid' ? TUNE.midPct : TUNE.threePct;

      const skillMul = 0.80 + 0.42 * ((skill || 60) / 99);
      const defMul = 1.075 - 0.185 * ((defSkill || 60) / 99);
      const fatigue = Math.max(0, (secs[shooter.id] / 60 - 30) / 60) * 0.012 + Math.max(0, (shooter.fatigue || 0) - 40) / 60 * 0.09;
      const hotMul = (1 + (hot[shooter.id] || 0) * 0.004) * (1 + (shooter.form || 0) * 0.0075);
      const homeMul = off.isHome ? 1 + TUNE.homeAdv : 1 - TUNE.homeAdv * 0.55;
      const teamMul = (0.72 + 0.28 * (off.off / def.def)) * (off.chemMul || 1);

      let pct = base * skillMul * defMul * teamMul * (1 - fatigue) * hotMul * homeMul;
      pct = clamp(pct, 0.10, 0.86);

      const blockP = shotType === 'rim' ? 0.175 : shotType === 'mid' ? 0.026 : 0.002;
      const blocked = RNG.chance(blockP * (defSkill / 68));
      const made = !blocked && RNG.chance(pct);

      box[shooter.id].fga++;
      if (shotType === 'three') { box[shooter.id].tpa++; oStats.tpa++; } else oStats.fga2 = (oStats.fga2 || 0) + 1;
      oStats.fga++;
      let blocker = null;
      if (blocked) { blocker = defender; box[blocker.id].blk++; dStats.blk++; }

      let pts = 0;
      if (made) {
        pts = shotType === 'three' ? 3 : 2;
        box[shooter.id].fgm++; box[shooter.id].pts += pts;
        if (shotType === 'three') { box[shooter.id].tpm++; oStats.tpm++; }
        oStats.fgm++; oStats.pts += pts;
        award(offAbbr, pts);
        hot[shooter.id] = clamp((hot[shooter.id] || 0) + 1, -2, 4);
        // assist (iso rarely assisted; spot/cut/offscreen almost always assisted)
        let passer = null;
        const astP = action === 'iso' ? 0.18 : shotType === 'three' ? 0.90 : 0.66;
        if (RNG.chance(astP)) {
          passer = pickWeighted(five.filter((p) => p !== shooter), (p) => (p.pass || 50) ** 2.2 * (p.usage * 25 + 0.4));
          if (passer) { box[passer.id].ast++; oStats.ast = (oStats.ast || 0) + 1; }
        }
        // and-one bonus free throw
        const andOneP = shotType === 'rim' ? TUNE.andOne : shotType === 'mid' ? TUNE.andOne * 0.42 : TUNE.andOne * 0.10;
        let andOne = false;
        let bonusMade = 0;
        if (RNG.chance(andOneP)) {
          andOne = true;
          box[defender.id].pf++; dStats.pf++;
          const ftPct = ftPctOf(shooter);
          bonusMade = RNG.chance(ftPct) ? 1 : 0;
          box[shooter.id].fta += 1; oStats.fta += 1;
          if (bonusMade) {
            box[shooter.id].ftm += 1; box[shooter.id].pts += 1;
            oStats.ftm += 1; oStats.pts += 1;
            award(offAbbr, 1);
            pts += 1;
          }
        }
        nextEntry = { kind: 'inbound', pid: null };
        events.push({
          q, clock: clockEnd, clockStart: Math.round(clockStart), dur: Math.round(dur),
          team: offAbbr, action: 'make', play: action, entry, entryPid,
          handler: (passer && action !== 'post') ? passer.id : handler.id,
          screener: screener ? screener.id : null,
          pid: shooter.id, defender: defender.id,
          made: true, pts, shot: shotType, ast: passer ? passer.id : null, clutch: !!clutch,
          andOne, bonusFt: bonusMade, hot: hot[shooter.id],
        });
        return pts;
      }
      hot[shooter.id] = clamp((hot[shooter.id] || 0) - 1, -2, 4);

      // rebound
      const offRebW = five.reduce((a, p) => a + (p.reb || 50) ** 1.6, 0);
      const defRebW = dfive.reduce((a, p) => a + (p.reb || 50) ** 1.6, 0);
      const orbP = clamp(TUNE.orbRate * Math.pow(offRebW / Math.max(1, defRebW), 0.75), 0.07, 0.46);
      if (RNG.chance(orbP)) {
        const reb = pickWeighted(five, (p) => (p.reb || 50) ** 1.18);
        box[reb.id].reb++; box[reb.id].oreb++; oStats.reb++; oStats.oreb++;
        const putback = RNG.chance(0.55);
        const t2 = putback ? 'rim' : 'three';
        const sh2 = putback
          ? reb
          : pickWeighted(five.filter((p) => p !== reb).length ? five.filter((p) => p !== reb) : five, (p) => Math.pow(Math.max(10, (p.three || 35) - 18), 2.2));
        const df2 = chooseDefender(def, dfive, 'cut', t2);
        const defSkill2 = t2 === 'rim' ? df2.idef : df2.pdef;
        const base2 = t2 === 'rim' ? TUNE.rimPct + 0.03 : TUNE.threePct - 0.01;
        const p2 = clamp(base2 * (0.80 + 0.42 * ((t2 === 'rim' ? sh2.ins : sh2.three) || 60) / 99) *
          (1.075 - 0.185 * ((defSkill2 || 60) / 99)) * (0.72 + 0.28 * (off.off / def.def)), 0.12, 0.82);
        const m2 = RNG.chance(p2);
        box[sh2.id].fga++;
        if (t2 === 'three') { box[sh2.id].tpa++; oStats.tpa++; } else oStats.fga2 = (oStats.fga2 || 0) + 1;
        oStats.fga++;
        if (m2) {
          const pts2 = t2 === 'three' ? 3 : 2;
          box[sh2.id].fgm++; box[sh2.id].pts += pts2;
          if (t2 === 'three') { box[sh2.id].tpm++; oStats.tpm++; }
          oStats.fgm++; oStats.pts += pts2; award(offAbbr, pts2);
          nextEntry = { kind: 'inbound', pid: null };
          events.push({
            q, clock: clockEnd, clockStart: Math.round(clockStart), dur: Math.round(dur),
            team: offAbbr, action: 'secondChance', play: action, entry, entryPid,
            handler: handler.id, screener: screener ? screener.id : null,
            pid: sh2.id, firstPid: shooter.id, firstShot: shotType, blocked: !!blocked, blocker: blocker ? blocker.id : null,
            made: true, pts: pts2, shot: t2, oreb: reb.id, clutch: !!clutch,
          });
          return pts2;
        }
        const dreb2 = pickWeighted(dfive, (p) => (p.reb || 50) ** 1.18);
        box[dreb2.id].reb++; dStats.reb++;
        nextEntry = { kind: 'rebound', pid: dreb2.id };
        events.push({
          q, clock: clockEnd, clockStart: Math.round(clockStart), dur: Math.round(dur),
          team: offAbbr, action: 'secondChanceMiss', play: action, entry, entryPid,
          handler: handler.id, screener: screener ? screener.id : null,
          pid: sh2.id, firstPid: shooter.id, firstShot: shotType, blocked: !!blocked, blocker: blocker ? blocker.id : null,
          made: false, pts: 0, shot: t2, oreb: reb.id, reb: dreb2.id, clutch: !!clutch,
        });
        return 0;
      }
      const dreb = pickWeighted(dfive, (p) => (p.reb || 50) ** 1.18);
      box[dreb.id].reb++; dStats.reb++;
      nextEntry = { kind: 'rebound', pid: dreb.id };
      events.push({
        q, clock: clockEnd, clockStart: Math.round(clockStart), dur: Math.round(dur),
        team: offAbbr, action: 'miss', play: action, entry, entryPid,
        handler: handler.id, screener: screener ? screener.id : null,
        pid: shooter.id, defender: defender.id,
        blocked: !!blocked, blocker: blocker ? blocker.id : null,
        made: false, pts: 0, shot: shotType, reb: dreb.id, clutch: !!clutch,
      });
      return 0;
    }

    // tip off
    const tipWinner = RNG.chance(0.5) ? homeAbbr : awayAbbr;
    let firstOff = tipWinner;

    const quarters = opts.quarters || 4;
    let q = 0;
    let finished = false;

    let clock = 0;
    let offNow = null;
    let nextSub = 0;
    const pending = { [homeAbbr]: null, [awayAbbr]: null };

    // a coach queues a five; it goes on at the next dead ball (possession boundary)
    function applyPending(abbr) {
      const ids = pending[abbr];
      if (!ids) return;
      pending[abbr] = null;
      const ctx = ctxOf(abbr);
      const five = ids.map((id) => ctx.roster.find((p) => p.id === id)).filter((p) => p && !isOut(p) && box[p.id].pf < 5);
      if (five.length !== 5) return;
      const out = onCourt[abbr].filter((p) => !five.includes(p));
      onCourt[abbr] = five.slice().sort((a, b) => (POS_IDX[a.pos] || 3) - (POS_IDX[b.pos] || 3));
      out.forEach((p) => { hot[p.id] = 0; });
      refreshRatings(abbr);
    }

    function callTimeout(abbr) {
      if (!timeouts[abbr] || timeouts[abbr] <= 0) return { ok: false, msg: '本场暂停已用完', left: 0 };
      timeouts[abbr] -= 1;
      // cool down opponent hot hands & execute any queued substitution right away
      const opp = abbr === homeAbbr ? awayAbbr : homeAbbr;
      onCourt[opp].forEach((p) => { if ((hot[p.id] || 0) > 0) hot[p.id] = Math.max(0, hot[p.id] - 2); });
      applyPending(abbr);
      nextEntry = { kind: 'dead', pid: null };
      return { ok: true, left: timeouts[abbr] };
    }

    function startQuarter() {
      if (finished) return false;
      const nextQ = q + 1;
      if (nextQ > quarters && score[homeAbbr] !== score[awayAbbr]) { finished = true; return false; }
      if (nextQ > quarters + 6) { finished = true; return false; }
      q = nextQ;
      const isOt = q > quarters;
      clock = isOt ? 300 : 720;
      applyPending(homeAbbr);
      applyPending(awayAbbr);
      onCourt[homeAbbr] = pinnedFive(homeAbbr) || remainingFive(H);
      onCourt[awayAbbr] = pinnedFive(awayAbbr) || remainingFive(A);
      refreshRatings(homeAbbr);
      refreshRatings(awayAbbr);
      offNow = isOt ? (q % 2 ? homeAbbr : awayAbbr) : (q % 2 === 1 ? firstOff : firstOff === homeAbbr ? awayAbbr : homeAbbr);
      nextEntry = { kind: (q === 1 || isOt) ? 'tip' : 'inbound', pid: null };
      nextSub = 0;
      return true;
    }

    function stepPossession() {
      if (finished || clock <= 0.5) return false;
      applyPending(homeAbbr);
      applyPending(awayAbbr);
      const isOt = q > quarters;
      const subsAt = isOt ? [150] : [420, 180];
      const margin = Math.abs(score[homeAbbr] - score[awayAbbr]);
      const clutch = q === quarters && clock < 240 && margin <= 9;
      const avgPace = clamp(((H.pace || 1) + (A.pace || 1)) / 2, 0.82, 1.22);
      const dur = clamp((clutch ? RNG.range(10, 21) : RNG.range(7, 21)) / avgPace, 5, 23);
      const used = Math.min(dur, clock);
      resolve(offNow, offNow === homeAbbr ? awayAbbr : homeAbbr, q, clock, used, clutch);
      addTime(offNow, used);
      addTime(offNow === homeAbbr ? awayAbbr : homeAbbr, used);
      clock -= used;

      if (nextSub < subsAt.length && clock <= subsAt[nextSub]) {
        nextSub++;
        const outH = autoSub[homeAbbr] ? substitute(homeAbbr) : [];
        const outA = autoSub[awayAbbr] ? substitute(awayAbbr) : [];
        [...outH, ...outA].forEach((p) => { hot[p.id] = 0; });
      }
      // a player on six fouls leaves regardless of who is coaching
      if (autoSub[homeAbbr] === false) foulOut(homeAbbr);
      if (autoSub[awayAbbr] === false) foulOut(awayAbbr);
      offNow = offNow === homeAbbr ? awayAbbr : homeAbbr;
      return true;
    }

    function finishQuarter() {
      qScores.home.push(score[homeAbbr]);
      qScores.away.push(score[awayAbbr]);
      if (q >= quarters && score[homeAbbr] !== score[awayAbbr]) finished = true;
      if (q >= quarters + 6) finished = true;
    }

    function stepQuarter() {
      if (!startQuarter()) return false;
      let guard = 0;
      while (stepPossession() && guard++ < 600) { /* one possession */ }
      finishQuarter();
      return true;
    }

    // live driving: 'pos' = a possession was played, 'quarter' = a new quarter started, false = done
    function stepOne() {
      if (finished) return false;
      if (clock <= 0.5) {
        const wasQ = q;
        if (q > 0) { finishQuarter(); if (finished) return false; }
        if (!startQuarter()) return false;
        return wasQ === 0 ? 'start' : 'quarter';
      }
      return stepPossession() ? 'pos' : false;
    }

    // finalize minutes + plus/minus
    const allRows = Object.values(box);
    allRows.forEach((r) => { r.min = Math.round(secs[r.id] / 60 * 10) / 10; });


    const teamBox = (abbr) => {
      const t = totals[abbr];
      const rows = allRows.filter((r) => r.team === abbr).sort((a, b) => b.min - a.min);
      return {
        team: abbr, score: score[abbr],
        fgm: t.fgm, fga: t.fga, tpm: t.tpm, tpa: t.tpa, ftm: t.ftm, fta: t.fta,
        reb: t.reb, oreb: t.oreb, tov: t.tov, ast: t.ast || 0, stl: t.stl, blk: t.blk,
        fgPct: t.fga ? t.fgm / t.fga : 0, tpPct: t.tpa ? t.tpm / t.tpa : 0,
        rows,
      };
    };

    function result() {
      allRows.forEach((r) => { r.min = Math.round(secs[r.id] / 60 * 10) / 10; });
      return {
        home: teamBox(homeAbbr), away: teamBox(awayAbbr),
        qHome: qScores.home, qAway: qScores.away,
        events: opts.events ? events.slice(-260) : [],
        eventCount: events.length,
        ot: Math.max(0, qScores.home.length - 4),
      };
    }

    return {
      homeAbbr, awayAbbr, H, A,
      stepQuarter, stepOne, result,
      get finished() { return finished; },
      get quarter() { return q; },
      get score() { return { [homeAbbr]: score[homeAbbr], [awayAbbr]: score[awayAbbr] }; },
      get events() { return events; },
      get box() { return box; },
      get minutes() { const m = {}; Object.keys(secs).forEach((id) => { m[id] = secs[id] / 60; }); return m; },
      get totals() { return totals; },
      get clock() { return Math.max(0, Math.round(clock)); },
      get hot() { return { ...hot }; },
      timeoutsLeft: (abbr) => timeouts[abbr] || 0,
      callTimeout,
      setFive(abbr, ids) { pending[abbr] = ids.slice(0, 5); },
      setAutoSub(abbr, on) { autoSub[abbr] = !!on; },
      autoSub: (abbr) => autoSub[abbr],
      queue(abbr) { return pending[abbr]; },
      onCourt: () => ({ [homeAbbr]: onCourt[homeAbbr].map((p) => p.id), [awayAbbr]: onCourt[awayAbbr].map((p) => p.id) }),
    };
  }

  function playGame(state, homeAbbr, awayAbbr, opts = {}) {
    const s = createSession(state, homeAbbr, awayAbbr, opts);
    if (!s) return null;
    let guard = 0;
    while (!s.finished && guard++ < 20) s.stepQuarter();
    return s.result();
  }

  root.Sim = { playGame, createSession, TUNE };
})(typeof window !== 'undefined' ? window : globalThis);
