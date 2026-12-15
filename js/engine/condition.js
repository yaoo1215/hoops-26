/* Condition: fatigue, morale, locker room. Pure functions over state. */
(function (root) {
  'use strict';
  const { RNG, clamp, mean } = root.Core;

    function rosterOf(state, abbr) {
    return state.players.filter((p) => p.team === abbr && !p.retired);
  }

  // ---------- after a game: fatigue load + 10-game rolling window ----------
  function afterGame(state, abbr, rows, totals) {
    const roster = rosterOf(state, abbr);
    const team = state.teams[abbr];
    const poss = Math.max(1, (totals.fga || 0) + 0.44 * (totals.fta || 0) + (totals.tov || 0) - (totals.oreb || 0));
    const b2b = team.lastGameDate && root.League.diffDays(team.lastGameDate, state.date) <= 1;
    const playedIds = new Set(rows.map((r) => r.id));

    for (const r of rows) {
      const p = state.players.find((x) => x.id === r.id);
      if (!p) continue;
      const cap = root.Core.capacityOf(p);
      // superlinear in minutes: playing above your ceiling costs much more than below it
      const load = r.min * (r.min / cap) * 1.42 * (b2b ? 1.2 : 1);
      p.fatigue = clamp((p.fatigue || 0) + load, 0, 100);
      p.lastPlayed = state.date;
      const ts = r.pts / (2 * (r.fga + 0.44 * r.fta) || 1);
      const usg = (r.fga + 0.44 * r.fta + r.tov) / poss;
      // defensive production per 36: a lockdown wing earns his minutes here, not on TS%
      const dfw = ((r.stl || 0) * 1.6 + (r.blk || 0) * 1.6 + (r.reb || 0) * 0.75 * 0.5) / Math.max(1, r.min) * 36;
      p.recent = (p.recent || []).concat([{ min: r.min, ts, usg, dfw }]).slice(-10);
    }
    for (const p of roster) {
      if (!playedIds.has(p.id)) p.recent = (p.recent || []).concat([{ min: 0, ts: 0, usg: 0, dfw: 0 }]).slice(-10);
      p.restNextGame = false;   // rest flag is consumed by the game it was set for
    }
    team.lastGameDate = state.date;
  }

  // ---------- daily recovery ----------
  // Exponential decay: every player settles at an equilibrium set by his workload,
  // so a 36 mpg starter carries a constant ~55 and a deep bench player stays near 15.
  function recover(state) {
    for (const p of state.players) {
      if (p.retired || !p.team) continue;
      const played = p.lastPlayed === state.date;
      let rate = played ? 0.20 : 0.48;
      if (p.age >= 33) rate *= 0.78;
      else if (p.age >= 30) rate *= 0.88;
      if (p.injDays > 0) rate *= 0.5;
      p.fatigue = clamp((p.fatigue || 0) * (1 - rate), 0, 100);
    }
  }

  // ---------- personality traits & locker room relationships ----------
  const TRAITS = {
    leader: {
      id: 'leader', name: '更衣室领袖', icon: '👑', pill: 'g',
      short: '稳定军心，老带新加成，能压住刺头',
      desc: '在更衣室极有话语权，连败时稳住队友情绪，还能指导年轻球员加速成长。',
    },
    gymrat: {
      id: 'gymrat', name: '训练狂', icon: '🔥', pill: 'b',
      short: '自律极强，成长快，坐板凳也默默打磨',
      desc: '每天最早到球馆、最晚离开。即便初期出场不多，休赛期仍能稳定进步，是黑马与逆袭的摇篮。',
    },
    competitor: {
      id: 'competitor', name: '好胜派', icon: '⚔️', pill: 'o',
      short: '赢球士气飙升，摆烂连败极易暴躁',
      desc: '眼里只有胜利，硬仗与关键时刻手更热，但难以忍受长期摆烂和连败。',
    },
    diva: {
      id: 'diva', name: '刺头', icon: '⚡', pill: 'r',
      short: '极度看重球权与时间，易引发更衣室摩擦',
      desc: '自信爆棚且渴望核心地位。时间或球权不够会迅速不满、波及队友，还容易与同类型球星起冲突。',
    },
    chill: {
      id: 'chill', name: '佛系', icon: '🌿', pill: '',
      short: '好相处不闹事，但缺少鞭策时成长偏慢',
      desc: '性格随和、从不在更衣室制造麻烦，但自律性一般，高顺位年轻人可能需要好教练敲打才能兑现。',
    },
    fragile: {
      id: 'fragile', name: '玻璃体质', icon: '🩹', pill: 'r',
      short: '伤病风险高、恢复偏慢，需严控负荷',
      desc: '身体耐操度存在隐患，高负荷出场容易遭遇重伤；合理轮休控制时间才能保护巅峰。',
    },
    teamfirst: {
      id: 'teamfirst', name: '团队至上', icon: '🤝', pill: 'g',
      short: '更衣室润滑剂，提升化学反应与新人适应',
      desc: '不计较个人数据和角色，甘当绿叶并乐于分享球权，让整支球队的化学反应明显更好。',
    },
  };

  function hashId(str) {
    let h = 2166136261;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  function assignTrait(p) {
    if (p.trait && TRAITS[p.trait]) return p.trait;
    // Fragile players flagged by real injury data or low durability
    if ((p.injuryRisk || 0) >= 0.42 || (p.dur != null && p.dur <= 46)) {
      p.trait = 'fragile';
      return p.trait;
    }
    const h = hashId((p.id || '') + '|' + (p.name || ''));
    const roll = (h % 1000) / 1000;
    const age = p.age || 25;
    const ovr = p.ovr || 60;
    if (age >= 29 && ovr >= 68 && roll < 0.24) p.trait = 'leader';
    else if (ovr >= 78 && roll < 0.20) p.trait = 'competitor';
    else if (ovr >= 72 && roll >= 0.20 && roll < 0.34) p.trait = 'diva';
    else if (roll < 0.20) p.trait = 'gymrat';
    else if (roll < 0.40) p.trait = 'teamfirst';
    else if (roll < 0.58) p.trait = 'competitor';
    else if (roll < 0.76) p.trait = 'chill';
    else if (roll < 0.88) p.trait = 'leader';
    else p.trait = 'diva';
    return p.trait;
  }

  function traitOf(p) {
    const id = (p && p.trait && TRAITS[p.trait]) ? p.trait : (p ? assignTrait(p) : 'teamfirst');
    return TRAITS[id] || TRAITS.teamfirst;
  }

  function roomProfile(roster) {
    const leaders = roster.filter((p) => p.trait === 'leader');
    const glues = roster.filter((p) => p.trait === 'teamfirst');
    const divas = roster.filter((p) => p.trait === 'diva');
    const mentors = roster.filter((p) => (p.age || 25) >= 28 && (p.trait === 'leader' || p.trait === 'teamfirst'));
    const conflict = divas.length >= 2 || (divas.length >= 1 && !leaders.length && !glues.length);
    let mood = '融洽';
    if (divas.length >= 2 && !leaders.length) mood = '暗流涌动（刺头扎堆）';
    else if (conflict) mood = '略有摩擦';
    else if (leaders.length && glues.length) mood = '铁血团结';
    else if (leaders.length) mood = '领袖压阵';
    return { leaders, glues, divas, mentors, conflict, mood };
  }

  // ---------- morale ----------
  const WEIGHTS = { minutes: 0.40, usage: 0.25, performance: 0.20, team: 0.15 };

  function breakdown(p, roster, team) {
    const tr = p.trait || assignTrait(p);
    // a player who cannot play is not judged on minutes or shots — sitting out
    // injured must never cost morale
    if (root.Injury && root.Injury.isOut(p)) {
      const wins0 = (team.recent || []).slice(-10);
      return {
        score: clamp(68 + 48 * (WEIGHTS.team * (wins0.length >= 3 ? clamp((mean(wins0) - 0.5) / 0.35, -1, 1) : 0)), 12, 96),
        winRate: wins0.length ? mean(wins0) : 0.5,
        minSat: 0, usgSat: 0, perfSat: 0,
        teamSat: wins0.length >= 3 ? clamp((mean(wins0) - 0.5) / 0.35, -1, 1) : 0,
        tsSat: 0, defSat: 0, actualM: 0, expM: 0, actualU: 0, expU: 0,
        actualTS: 0, expTS: 0, actualDef: 0, expDef: 0, injured: true,
      };
    }
    const rec = p.recent || [];
    const expM = root.Core.expectedMinutes(p, roster);
    const actualM = rec.length ? mean(rec.map((x) => x.min)) : expM;
    let minSat = expM > 2 ? clamp((actualM - expM) / Math.max(6, expM), -1, 1) : 0;

    const expU = root.Core.expectedUsage(p);
    const actualU = rec.length ? mean(rec.map((x) => x.usg)) : expU;
    let usgSat = clamp((actualU - expU) / Math.max(0.06, expU), -1, 1);

    const expTS = 0.48 + Math.max(0, (p.ovr || 60) - 55) * 0.0028;
    const actualTS = rec.length ? mean(rec.map((x) => x.ts)) : expTS;
    const tsSat = clamp((actualTS - expTS) / 0.10, -1, 1);

    const defAttr = ((p.pdef || 60) + (p.idef || 60) + (p.reb || 60)) / 3;
    const expDef = 2 + (defAttr - 45) * 0.12;
    const actualDef = rec.length ? mean(rec.map((x) => x.dfw || 0)) : expDef;
    const defSat = clamp((actualDef - expDef) / 2.2, -1, 1);

    const wDef = clamp((0.22 - actualU) / 0.10, 0.25, 0.75);
    const perfSat = clamp((1 - wDef) * tsSat + wDef * defSat, -1, 1);

    const wins = (team.recent || []).slice(-10);
    let teamSat = wins.length >= 3 ? clamp((mean(wins) - 0.5) / 0.35, -1, 1) : 0;

    // Personality modifiers on how each player reacts to role & winning
    let baseScore = 68;
    if (tr === 'diva') {
      if (minSat < 0) minSat *= 1.4;
      if (usgSat < 0) usgSat *= 1.45;
      baseScore = 64;
    } else if (tr === 'competitor') {
      teamSat *= 1.65;
    } else if (tr === 'chill' || tr === 'teamfirst') {
      if (minSat < 0) minSat *= 0.55;
      if (usgSat < 0) usgSat *= 0.55;
      baseScore = 72;
    } else if (tr === 'gymrat') {
      if (minSat < 0) minSat *= 0.72;
      baseScore = 70;
    } else if (tr === 'leader') {
      baseScore = 71;
    }

    const damp = Math.min(1, rec.length / 6);
    const w = damp * (WEIGHTS.minutes * minSat + WEIGHTS.usage * usgSat + WEIGHTS.performance * perfSat) + WEIGHTS.team * teamSat;
    return {
      score: clamp(baseScore + 48 * w, 12, 96),
      winRate: wins.length ? mean(wins) : 0.5,
      minSat, usgSat, perfSat, teamSat, tsSat, defSat,
      actualM, expM, actualU, expU, actualTS, expTS, actualDef, expDef,
    };
  }

  function moraleScore(p) {
    return clamp(Math.round((p.morale == null ? 70 : p.morale)), 0, 100);
  }

  // ---------- daily morale pass + locker room relationships ----------
  function daily(state) {
    const nm = (x) => (root.ZH && x ? root.ZH.name(x) : x);
    for (const team of Object.values(state.teams)) {
      const roster = rosterOf(state, team.abbr);
      roster.forEach(assignTrait);
      const prof = roomProfile(roster);
      const rows = roster.map((p) => ({ p, b: breakdown(p, roster, team) }));
      const chemBonus = Math.min(6, prof.leaders.length * 2 + prof.glues.length * 1.5) - Math.max(0, prof.divas.length * 2.5 - prof.leaders.length * 2);
      team.chemistry = clamp(Math.round(mean(rows.map((r) => r.b.score)) + chemBonus), 20, 99);

      for (const { p, b } of rows) {
        p.moraleBase = Math.round(b.score);
        p.moraleParts = b;
        // current form: recent play + competitor boost when winning
        const compForm = (p.trait === 'competitor' && b.teamSat > 0.25) ? 0.5 : 0;
        p.form = Math.round(clamp(b.perfSat * 2.2 + b.minSat * 1.2 + compForm, -4, 4) * 10) / 10;
        if (!(p.recent || []).length) p.form = 0;
        p.moraleMod = clamp((p.moraleMod || 0) * 0.96, -15, 10);
        // leaders gently stabilize the room every day
        if (prof.leaders.length && p.moraleMod < 0) p.moraleMod = Math.min(0, p.moraleMod + 0.15);
        p.morale = clamp(Math.round(b.score + p.moraleMod), 0, 100);
        p.unhappyDays = p.morale < 32 ? (p.unhappyDays || 0) + 1 : 0;
        p.happyDays = p.morale >= 55 ? (p.happyDays || 0) + 1 : 0;
        if (p.tradeRequest && p.happyDays >= 5) p.tradeRequest = false;
        // Maintain locker room friction lifecycle: clear if teammate left, or fade naturally over time
        if (p.frictionWith) {
          const mate = roster.find((x) => x.name === p.frictionWith);
          if (!mate) {
            p.frictionWith = null;
            p.frictionDays = 0;
          } else {
            p.frictionDays = (p.frictionDays || 0) + 1;
            const winRate10 = (team.recent || []).length ? mean(team.recent.slice(-10)) : 0.5;
            if (p.frictionDays >= 18 && (prof.leaders.length || winRate10 >= 0.45)) {
              p.frictionWith = null;
              p.frictionDays = 0;
            }
          }
        }
      }

      // public discontent: divas/competitors speak up faster, chill/teamfirst rarely request trades
      for (const { p } of rows) {
        const threshold = p.trait === 'diva' ? 36 : p.trait === 'competitor' ? 33 : (p.trait === 'chill' || p.trait === 'teamfirst') ? 22 : 30;
        if (p.morale < threshold && p.unhappyDays >= 3 && !p.tradeRequest) {
          p.tradeRequest = true;
          p.moraleMod = (p.moraleMod || 0) - 6;
          const splash = prof.leaders.length ? -1 : -2;
          const mates = roster.filter((x) => x.id !== p.id).sort((a, b) => (b.ovr || 0) - (a.ovr || 0)).slice(0, 4);
          mates.forEach((m) => { m.moraleMod = (m.moraleMod || 0) + splash; });
          if (p.team === state.userTeam) {
            root.Office.pushInbox(state, {
              type: 'morale',
              title: `${p.name} 提出交易申请`,
              body: `性格「${traitOf(p).name}」· 士气 ${p.morale}，公开表达不满，更衣室受到波及（队友士气 ${splash}）。`,
            });
          }
        }
      }

      // contagion: one sour voice pulls the room down (damped by leaders)
      const grumps = roster.filter((p) => p.morale < 35);
      const spreadP = prof.leaders.length ? 0.05 : 0.11;
      for (const g of grumps) {
        if (RNG.chance(spreadP)) {
          const mates = roster.filter((x) => x.id !== g.id && x.morale > 45 && x.trait !== 'leader');
          if (mates.length) {
            const m = RNG.pick(mates);
            m.moraleMod = Math.max(-12, (m.moraleMod || 0) - 1);
          }
        }
      }

      // winning cures a lot
      const wins = (team.recent || []).slice(-5);
      if (wins.length >= 4 && mean(wins) >= 0.8) {
        roster.forEach((p) => { p.moraleMod = (p.moraleMod || 0) + 0.6; });
      }

      // Periodic living locker room stories (cooldown ~18 days per team)
      const sinceRoomEv = team.lastRoomEvent ? root.League.diffDays(team.lastRoomEvent, state.date) : 99;
      if (sinceRoomEv >= 18 && (team.recent || []).length >= 5) {
        const winRate5 = mean((team.recent || []).slice(-5));
        // 1) Friction between diva and teammate during rough stretch or double-diva ego clash
        if (prof.divas.length && (winRate5 <= 0.4 || prof.divas.length >= 2) && RNG.chance(0.08)) {
          const a = RNG.pick(prof.divas);
          const others = roster.filter((x) => x.id !== a.id && (x.trait === 'diva' || x.trait === 'competitor' || (x.ovr || 0) >= 65));
          if (others.length) {
            const b = RNG.pick(others);
            a.moraleMod = clamp((a.moraleMod || 0) - 4, -15, 10);
            b.moraleMod = clamp((b.moraleMod || 0) - 3, -15, 10);
            a.frictionWith = b.name; b.frictionWith = a.name;
            a.frictionDays = 0; b.frictionDays = 0;
            team.lastRoomEvent = state.date;
            if (team.abbr === state.userTeam) {
              state.seasonLog = state.seasonLog || [];
              state.seasonLog.push({ date: state.date, kind: 'room', team: team.abbr, text: `${nm(a.name)}与${nm(b.name)}在训练馆因球权分配发生口角` });
              root.Office.pushInbox(state, {
                type: 'morale',
                title: `更衣室摩擦：${a.name} 与 ${b.name}`,
                body: `近期球队战绩或球权分配引发不满，两人在训练后发生口角（士气 -4/-3）。可在仪表盘/阵容页点击「组织调解」化解矛盾，或调整轮换/交易拆队。`,
              });
            }
          }
        }
        // 2) Veteran mentor tutoring young prospect
        else if (prof.mentors.length && RNG.chance(0.06)) {
          const kids = roster.filter((p) => (p.age || 25) <= 22 && p.trait !== 'diva');
          if (kids.length) {
            const mentor = RNG.pick(prof.mentors);
            const kid = RNG.pick(kids);
            kid.moraleMod = clamp((kid.moraleMod || 0) + 5, -15, 10);
            kid.mentorName = mentor.name;
            kid.mentorBoost = Math.min(3, (kid.mentorBoost || 0) + 1);
            team.lastRoomEvent = state.date;
            if (team.abbr === state.userTeam) {
              state.seasonLog = state.seasonLog || [];
              state.seasonLog.push({ date: state.date, kind: 'room', team: team.abbr, text: `老将${nm(mentor.name)}加练指导年轻球员${nm(kid.name)}` });
              root.Office.pushInbox(state, {
                type: 'morale',
                title: `老带新：${mentor.name} 指导 ${kid.name}`,
                body: `${mentor.name}（${traitOf(mentor).name}）在训练后留下来带 ${kid.name} 加练并复盘录像，年轻人的士气与休赛期成长效率都将提升。`,
              });
            }
          }
        }
        // 3) Locker room bonding on winning streak
        else if ((prof.leaders.length || prof.glues.length) && winRate5 >= 0.8 && RNG.chance(0.07)) {
          const host = RNG.pick(prof.leaders.length ? prof.leaders : prof.glues);
          roster.forEach((p) => { p.moraleMod = clamp((p.moraleMod || 0) + 3, -15, 10); p.frictionWith = null; });
          team.lastRoomEvent = state.date;
          if (team.abbr === state.userTeam) {
            root.Office.pushInbox(state, {
              type: 'morale',
              title: `更衣室凝聚：${host.name} 组织队内聚餐`,
              body: `连胜期间 ${host.name}（${traitOf(host).name}）带头凝聚全队，此前的小摩擦一扫而空（全队士气 +3）。`,
            });
          }
        }
      }
    }
  }

  function ensureFields(state) {
    for (const p of state.players) {
      if (p.fatigue == null) p.fatigue = 0;
      if (p.morale == null) p.morale = 70;
      if (!p.recent) p.recent = [];
      if (p.moraleMod == null) p.moraleMod = 0;
      if (p.restNextGame == null) p.restNextGame = false;
      if (p.tradeRequest == null) p.tradeRequest = false;
      assignTrait(p);
    }
    for (const t of Object.values(state.teams)) {
      if (t.chemistry == null) t.chemistry = 70;
      if (!t.recent) t.recent = [];
      if (!t.rotation) t.rotation = {};
      if (t.lastGameDate === undefined) t.lastGameDate = null;
    }
  }

  function activeFrictions(state, abbr) {
    const roster = rosterOf(state, abbr);
    const seen = new Set();
    const pairs = [];
    for (const p of roster) {
      if (!p.frictionWith) continue;
      const mate = roster.find((x) => x.name === p.frictionWith);
      if (!mate) continue;
      const key = [p.id, mate.id].sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push({ a: p, b: mate, days: Math.max(p.frictionDays || 0, mate.frictionDays || 0) });
    }
    return pairs;
  }

  function clearFriction(state, player) {
    if (!player) return;
    const oldTarget = player.frictionWith;
    player.frictionWith = null;
    player.frictionDays = 0;
    for (const q of state.players) {
      if (q.frictionWith === player.name || (oldTarget && q.name === oldTarget && q.frictionWith === player.name)) {
        q.frictionWith = null;
        q.frictionDays = 0;
      }
    }
  }

  root.Condition = {
    TRAITS, assignTrait, traitOf, roomProfile, activeFrictions, clearFriction,
    afterGame, recover, daily, breakdown, moraleScore, ensureFields, rosterOf,
  };
})(typeof window !== 'undefined' ? window : globalThis);
