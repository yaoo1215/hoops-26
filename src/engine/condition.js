/* Condition: fatigue, morale, 7 personality traits, locker room dynamics, player talk & mediation.
   Pure 2K scale (60-99). */
import { RNG, clamp, mean, capacityOf, expectedMinutes, expectedUsage } from './core.js';
import { isOut } from './injury.js';
import { pushEvent, pushInbox, pushNews, pushTx } from './events.js';
import { ZH } from '../data/zh.js';

const DAY = 86400000;
const diffDays = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / DAY);
const addDays = (s, n) => new Date(new Date(`${s}T00:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);

export function rosterOf(state, abbr) {
  return state.players.filter((p) => p.team === abbr && !p.retired);
}

export const TRAITS = {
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

export function assignTrait(p) {
  if (p.trait && TRAITS[p.trait]) return p.trait;
  // Native 2K durability threshold (avg dur ~80.2; fragile <= 68 or high injuryRisk)
  if ((p.injuryRisk || 0) >= 0.42 || (p.dur != null && p.dur <= 68)) {
    p.trait = 'fragile';
    return p.trait;
  }
  const h = hashId(`${p.id || ''}|${p.name || ''}`);
  const roll = (h % 1000) / 1000;
  const age = p.age || 25;
  const ovr = p.ovr || 75;
  if (age >= 29 && ovr >= 80 && roll < 0.24) p.trait = 'leader';
  else if (ovr >= 87 && roll < 0.20) p.trait = 'competitor';
  else if (ovr >= 83 && roll >= 0.20 && roll < 0.34) p.trait = 'diva';
  else if (roll < 0.20) p.trait = 'gymrat';
  else if (roll < 0.40) p.trait = 'teamfirst';
  else if (roll < 0.58) p.trait = 'competitor';
  else if (roll < 0.76) p.trait = 'chill';
  else if (roll < 0.88) p.trait = 'leader';
  else p.trait = 'diva';
  return p.trait;
}

export function traitOf(p) {
  const id = (p && p.trait && TRAITS[p.trait]) ? p.trait : (p ? assignTrait(p) : 'teamfirst');
  return TRAITS[id] || TRAITS.teamfirst;
}

export function roomProfile(roster) {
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

export function afterGame(state, abbr, rows, totals) {
  const roster = rosterOf(state, abbr);
  const team = state.teams[abbr];
  const poss = Math.max(1, (totals.fga || 0) + 0.44 * (totals.fta || 0) + (totals.tov || 0) - (totals.oreb || 0));
  const b2b = team.lastGameDate && diffDays(team.lastGameDate, state.date) <= 1;
  const playedIds = new Set(rows.map((r) => r.id));

  for (const r of rows) {
    const p = state.players.find((x) => x.id === r.id);
    if (!p) continue;
    const cap = capacityOf(p);
    const load = r.min * (r.min / cap) * 1.42 * (b2b ? 1.2 : 1);
    p.fatigue = clamp((p.fatigue || 0) + load, 0, 100);
    p.lastPlayed = state.date;
    const ts = r.pts / (2 * (r.fga + 0.44 * r.fta) || 1);
    const usg = (r.fga + 0.44 * r.fta + r.tov) / poss;
    const dfw = ((r.stl || 0) * 1.6 + (r.blk || 0) * 1.6 + (r.reb || 0) * 0.375) / Math.max(1, r.min) * 36;
    p.recent = (p.recent || []).concat([{ min: r.min, ts, usg, dfw }]).slice(-10);
  }
  for (const p of roster) {
    if (!playedIds.has(p.id)) p.recent = (p.recent || []).concat([{ min: 0, ts: 0, usg: 0, dfw: 0 }]).slice(-10);
    p.restNextGame = false;
  }
  team.lastGameDate = state.date;
}

export function recover(state) {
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

const WEIGHTS = { minutes: 0.40, usage: 0.25, performance: 0.20, team: 0.15 };

export function breakdown(p, roster, team) {
  const tr = p.trait || assignTrait(p);
  if (isOut(p)) {
    const wins0 = (team.recent || []).slice(-10);
    const teamSat0 = wins0.length >= 3 ? clamp((mean(wins0) - 0.5) / 0.35, -1, 1) : 0;
    return {
      score: clamp(68 + 48 * (WEIGHTS.team * teamSat0), 12, 96),
      winRate: wins0.length ? mean(wins0) : 0.5,
      minSat: 0, usgSat: 0, perfSat: 0, teamSat: teamSat0,
      tsSat: 0, defSat: 0, actualM: 0, expM: 0, actualU: 0, expU: 0,
      actualTS: 0, expTS: 0, actualDef: 0, expDef: 0, injured: true,
    };
  }
  const rec = p.recent || [];
  const expM = expectedMinutes(p, roster);
  const actualM = rec.length ? mean(rec.map((x) => x.min)) : expM;
  let minSat = expM > 2 ? clamp((actualM - expM) / Math.max(6, expM), -1, 1) : 0;

  const expU = expectedUsage(p);
  const actualU = rec.length ? mean(rec.map((x) => x.usg)) : expU;
  let usgSat = clamp((actualU - expU) / Math.max(0.06, expU), -1, 1);

  const expTS = 0.50 + Math.max(0, (p.ovr || 76) - 72) * 0.0042;
  const actualTS = rec.length ? mean(rec.map((x) => x.ts)) : expTS;
  const tsSat = clamp((actualTS - expTS) / 0.10, -1, 1);

  const defAttr = ((p.pdef || 63) + (p.idef || 61) + (p.reb || 60)) / 3;
  const expDef = 2 + (defAttr - 50) * 0.11;
  const actualDef = rec.length ? mean(rec.map((x) => x.dfw || 0)) : expDef;
  const defSat = clamp((actualDef - expDef) / 2.2, -1, 1);

  const wDef = clamp((0.22 - actualU) / 0.10, 0.25, 0.75);
  const perfSat = clamp((1 - wDef) * tsSat + wDef * defSat, -1, 1);

  const wins = (team.recent || []).slice(-10);
  let teamSat = wins.length >= 3 ? clamp((mean(wins) - 0.5) / 0.35, -1, 1) : 0;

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

export function moraleScore(p) {
  return clamp(Math.round(p.morale == null ? 70 : p.morale), 0, 100);
}

export function daily(state) {
  for (const team of Object.values(state.teams)) {
    const roster = rosterOf(state, team.abbr);
    roster.forEach(assignTrait);
    const prof = roomProfile(roster);
    const rows = roster.map((p) => ({ p, b: breakdown(p, roster, team) }));
    const chemBonus = Math.min(6, prof.leaders.length * 2 + prof.glues.length * 1.5)
      - Math.max(0, prof.divas.length * 2.5 - prof.leaders.length * 2);
    team.chemistry = clamp(Math.round(mean(rows.map((r) => r.b.score)) + chemBonus), 20, 99);

    for (const { p, b } of rows) {
      p.moraleBase = Math.round(b.score);
      p.moraleParts = b;
      const compForm = (p.trait === 'competitor' && b.teamSat > 0.25) ? 0.5 : 0;
      p.form = Math.round(clamp(b.perfSat * 2.2 + b.minSat * 1.2 + compForm, -4, 4) * 10) / 10;
      if (!(p.recent || []).length) p.form = 0;
      p.moraleMod = clamp((p.moraleMod || 0) * 0.96, -15, 10);
      if (prof.leaders.length && p.moraleMod < 0) p.moraleMod = Math.min(0, p.moraleMod + 0.15);
      p.morale = clamp(Math.round(b.score + p.moraleMod), 0, 100);
      p.unhappyDays = p.morale < 32 ? (p.unhappyDays || 0) + 1 : 0;
      p.happyDays = p.morale >= 55 ? (p.happyDays || 0) + 1 : 0;
      if (p.tradeRequest && p.happyDays >= 5) p.tradeRequest = false;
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

    for (const { p } of rows) {
      const threshold = p.trait === 'diva' ? 36 : p.trait === 'competitor' ? 33
        : (p.trait === 'chill' || p.trait === 'teamfirst') ? 22 : 30;
      if (p.morale < threshold && p.unhappyDays >= 3 && !p.tradeRequest) {
        p.tradeRequest = true;
        p.moraleMod = (p.moraleMod || 0) - 6;
        const splash = prof.leaders.length ? -1 : -2;
        const mates = roster.filter((x) => x.id !== p.id).sort((a, b) => (b.ovr || 0) - (a.ovr || 0)).slice(0, 4);
        mates.forEach((m) => { m.moraleMod = (m.moraleMod || 0) + splash; });
        pushEvent(state, {
          type: 'room',
          team: team.abbr,
          payload: { kind: 'tradeRequest', playerId: p.id, playerName: p.name, morale: p.morale },
        });
        if (p.ovr >= 80 && team.abbr !== state.userTeam) {
          pushNews(state, {
            kind: 'demand',
            headline: `💣 离队警报：${ZH.teamShort(team.abbr)}球星 ${ZH.name(p.name)}（${p.ovr}）提出交易申请！`,
            body: `因球队定位或战绩不满（士气 ${p.morale}），${ZH.name(p.name)}已向管理层递交离队申请，多支争冠队开始蠢蠢欲动。`,
            teams: [team.abbr],
            playerId: p.id,
          });
        }
        if (p.team === state.userTeam) {
          pushInbox(state, {
            type: 'morale',
            title: `${p.name} 提出交易申请`,
            body: `性格「${traitOf(p).name}」· 士气 ${p.morale}，公开表达不满，更衣室受到波及（队友士气 ${splash}）。`,
          });
        }
      }
    }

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

    const wins = (team.recent || []).slice(-5);
    if (wins.length >= 4 && mean(wins) >= 0.8) {
      roster.forEach((p) => { p.moraleMod = (p.moraleMod || 0) + 0.6; });
    }

    const sinceRoomEv = team.lastRoomEvent ? diffDays(team.lastRoomEvent, state.date) : 99;
    if (sinceRoomEv >= 18 && (team.recent || []).length >= 5) {
      const winRate5 = mean((team.recent || []).slice(-5));
      if (prof.divas.length && (winRate5 <= 0.4 || prof.divas.length >= 2) && RNG.chance(0.08)) {
        const a = RNG.pick(prof.divas);
        const others = roster.filter((x) => x.id !== a.id && (x.trait === 'diva' || x.trait === 'competitor' || (x.ovr || 0) >= 78));
        if (others.length) {
          const b = RNG.pick(others);
          a.moraleMod = clamp((a.moraleMod || 0) - 4, -15, 10);
          b.moraleMod = clamp((b.moraleMod || 0) - 3, -15, 10);
          a.frictionWith = b.name; b.frictionWith = a.name;
          a.frictionDays = 0; b.frictionDays = 0;
          team.lastRoomEvent = state.date;
          pushEvent(state, {
            type: 'room',
            team: team.abbr,
            payload: { kind: 'friction', a: a.name, b: b.name, text: `${ZH.name(a.name)}与${ZH.name(b.name)}在训练馆因球权分配发生口角` },
          });
          if (team.abbr === state.userTeam) {
            pushInbox(state, {
              type: 'morale',
              title: `更衣室摩擦：${a.name} 与 ${b.name}`,
              body: `近期战绩或球权分配引发不满，两人在训练后发生口角（士气 -4/-3）。可在总览/阵容页点击「组织调解」化解矛盾。`,
            });
          }
        }
      } else if (prof.mentors.length && RNG.chance(0.06)) {
        const kids = roster.filter((p) => (p.age || 25) <= 22 && p.trait !== 'diva');
        if (kids.length) {
          const mentor = RNG.pick(prof.mentors);
          const kid = RNG.pick(kids);
          kid.moraleMod = clamp((kid.moraleMod || 0) + 5, -15, 10);
          kid.mentorName = mentor.name;
          kid.mentorBoost = Math.min(3, (kid.mentorBoost || 0) + 1);
          team.lastRoomEvent = state.date;
          pushEvent(state, {
            type: 'room',
            team: team.abbr,
            payload: { kind: 'mentor', mentor: mentor.name, kid: kid.name, text: `老将${ZH.name(mentor.name)}加练指导年轻球员${ZH.name(kid.name)}` },
          });
          if (team.abbr === state.userTeam) {
            pushInbox(state, {
              type: 'morale',
              title: `老带新：${mentor.name} 指导 ${kid.name}`,
              body: `${mentor.name}（${traitOf(mentor).name}）带 ${kid.name} 加练并复盘录像，年轻人的士气与休赛期成长效率都将提升。`,
            });
          }
        }
      } else if ((prof.leaders.length || prof.glues.length) && winRate5 >= 0.8 && RNG.chance(0.07)) {
        const host = RNG.pick(prof.leaders.length ? prof.leaders : prof.glues);
        roster.forEach((p) => { p.moraleMod = clamp((p.moraleMod || 0) + 3, -15, 10); p.frictionWith = null; p.frictionDays = 0; });
        team.lastRoomEvent = state.date;
        if (team.abbr === state.userTeam) {
          pushInbox(state, {
            type: 'morale',
            title: `更衣室凝聚：${host.name} 组织队内聚餐`,
            body: `连胜期间 ${host.name}（${traitOf(host).name}）带头凝聚全队，此前的小摩擦一扫而空（全队士气 +3）。`,
          });
        }
      }
    }
  }
}

export function ensureFields(state) {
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

export function activeFrictions(state, abbr) {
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

export function clearFriction(state, player) {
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

// ---------- player talk, promises & mediation ----------
const TALK_COOLDOWN = 10;

export function canTalk(state, p) {
  if (!p || p.team !== state.userTeam) return { ok: false, msg: '不在你的球队' };
  if (p.promise) return { ok: false, msg: '他还有一个未兑现的承诺，先兑现再说' };
  if (p.lastTalk) {
    const gap = diffDays(p.lastTalk, state.date);
    if (gap < TALK_COOLDOWN) return { ok: false, msg: `${TALK_COOLDOWN - gap} 天后才能再找他谈` };
  }
  return { ok: true };
}

export function promisePlan(state, p, type) {
  const roster = rosterOf(state, p.team);
  const recent = (p.recent || []).slice(-6);
  const avgMin = recent.length ? recent.reduce((a, b) => a + b.min, 0) / recent.length : 0;
  const avgUsg = recent.length ? recent.reduce((a, b) => a + b.usg, 0) / recent.length : 0;
  if (type === 'minutes') {
    const target = Math.min(36, Math.max(expectedMinutes(p, roster) + 2, avgMin + 2));
    return { type, target, until: addDays(state.date, 20), label: `场均 ${target.toFixed(0)} 分钟`, stat: 'minutes' };
  }
  if (type === 'usage') {
    const target = Math.min(0.32, Math.max(expectedUsage(p) + 0.03, avgUsg + 0.03));
    return { type, target, until: addDays(state.date, 20), label: `球权占比 ${(target * 100).toFixed(0)}%`, stat: 'usage' };
  }
  return { type: 'trade', target: null, until: addDays(state.date, 25), label: '25 天内送走他', stat: null };
}

export function mediateFriction(state, playerId) {
  const p = state.players.find((x) => x.id === playerId);
  if (!p || !p.team) return { ok: false, msg: '球员不在阵容中' };
  if (!p.frictionWith) return { ok: false, msg: `${p.name} 目前没有队友摩擦` };
  const roster = rosterOf(state, p.team);
  const mate = roster.find((x) => x.name === p.frictionWith);
  if (!mate) {
    clearFriction(state, p);
    return { ok: true, resolved: true, msg: '对方已不在队中，心结自动解开。' };
  }
  if (p.lastMediate) {
    const gap = diffDays(p.lastMediate, state.date);
    if (gap < 5) return { ok: false, msg: `刚调解过不久，${5 - gap} 天后再组织会谈` };
  }
  const prof = roomProfile(roster);
  const t = state.teams[p.team];
  const bothDiva = p.trait === 'diva' && mate.trait === 'diva';
  let chance = 0.70;
  if (prof.leaders.length) chance += 0.20;
  if (prof.glues.length) chance += 0.08;
  if (bothDiva) chance -= 0.18;
  if (t && t.streak <= -3) chance -= 0.12;
  chance = clamp(chance, 0.45, 0.96);

  p.lastMediate = state.date;
  mate.lastMediate = state.date;

  if (RNG.chance(chance)) {
    clearFriction(state, p);
    p.moraleMod = clamp((p.moraleMod || 0) + 5, -15, 10);
    mate.moraleMod = clamp((mate.moraleMod || 0) + 5, -15, 10);
    p.morale = clamp((p.morale || 70) + 5, 0, 100);
    mate.morale = clamp((mate.morale || 70) + 5, 0, 100);
    pushEvent(state, {
      type: 'room',
      team: p.team,
      payload: { kind: 'mediated', a: p.name, b: mate.name, text: `${ZH.name(p.name)}与${ZH.name(mate.name)}在管理层调解后握手言和` },
    });
    pushTx(state, '更衣室', `调解成功：${p.name} 与 ${mate.name} 冰释前嫌`);
    const helper = prof.leaders[0] ? `在更衣室领袖 ${prof.leaders[0].name} 的撮合下，` : '';
    return { ok: true, resolved: true, msg: `${helper}${p.name} 与 ${mate.name} 握手言和（双方士气 +5，摩擦已解除）。` };
  }
  p.moraleMod = clamp((p.moraleMod || 0) + 2, -15, 10);
  mate.moraleMod = clamp((mate.moraleMod || 0) + 2, -15, 10);
  p.morale = clamp((p.morale || 70) + 2, 0, 100);
  mate.morale = clamp((mate.morale || 70) + 2, 0, 100);
  return {
    ok: true,
    resolved: false,
    msg: '双方火气消了一半（士气各 +2），但心结尚未完全解开。建议多赢几场球、配一名更衣室领袖，或 5 天后再谈。',
  };
}

export function talk(state, playerId, type) {
  if (type === 'mediate') return mediateFriction(state, playerId);
  const p = state.players.find((x) => x.id === playerId);
  const gate = canTalk(state, p);
  if (!gate.ok) return gate;
  const morale = p.morale == null ? 70 : p.morale;

  if (type === 'soothe') {
    const tr = p.trait || assignTrait(p);
    let mul = 1.0;
    let flavor = `你私下聊了聊，${p.name} 的情绪缓和了一些`;
    if (tr === 'diva') {
      mul = 0.55;
      flavor = `${p.name}（刺头）不太吃空口安抚这一套，更看重实际时间与球权承诺`;
    } else if (tr === 'chill' || tr === 'teamfirst') {
      mul = 1.35;
      flavor = `${p.name} 很好说话，表示完全理解球队安排`;
      clearFriction(state, p);
    } else if (tr === 'competitor') {
      const t = state.teams[p.team];
      const losing = t && (t.wins + t.losses >= 5) && (t.wins / (t.wins + t.losses) < 0.45);
      if (losing) {
        mul = 0.70;
        flavor = `${p.name}（好胜派）情绪略有平复，但直言“我只想赢球”`;
      }
    } else if (tr === 'leader') {
      mul = 1.25;
      flavor = `${p.name}（更衣室领袖）点点头，表示会继续帮球队稳住更衣室`;
      clearFriction(state, p);
    }
    const boost = Math.max(1, (3 + Math.max(0, 60 - morale) * 0.12) * mul);
    p.moraleMod = Math.min(10, (p.moraleMod || 0) + boost);
    p.lastTalk = state.date;
    p.morale = clamp((p.morale || 70) + Math.round(boost), 0, 100);
    if (p.frictionWith && mul >= 1) clearFriction(state, p);
    pushTx(state, '谈话', `${p.name}：安抚（士气 +${boost.toFixed(0)}）`);
    return { ok: true, msg: `${flavor}（士气 +${boost.toFixed(0)}）。` };
  }

  const plan = promisePlan(state, p, type);
  p.promise = plan;
  p.lastTalk = state.date;
  p.moraleMod = Math.min(10, (p.moraleMod || 0) + 2);
  pushTx(state, '谈话', `${p.name}：承诺${plan.label}`);
  return { ok: true, msg: `你承诺了「${plan.label}」，${plan.until} 前评估。` };
}

export function checkPromises(state) {
  for (const p of state.players) {
    const pr = p.promise;
    if (!pr) continue;
    if (pr.type === 'trade') {
      if (p.team !== state.userTeam) {
        p.promise = null;
        p.moraleMod = Math.min(10, (p.moraleMod || 0) + 8);
        pushInbox(state, { type: 'promise', title: `承诺兑现：已送走 ${p.name}`, body: '他得到了想要的去处。' });
        continue;
      }
      if (state.date > pr.until) {
        p.promise = null;
        p.moraleMod = Math.max(-15, (p.moraleMod || 0) - 15);
        if (p.morale < 40) p.tradeRequest = true;
        pushInbox(state, { type: 'promise', title: `承诺未兑现：${p.name}`, body: '你答应送走他，但期限已过仍未交易，士气大幅下降。' });
      }
      continue;
    }
    const recent = (p.recent || []).slice(-6);
    if (recent.length >= 3) {
      const avg = recent.reduce((a, b) => a + (pr.stat === 'minutes' ? b.min : b.usg), 0) / recent.length;
      if (avg >= pr.target) {
        p.promise = null;
        p.moraleMod = Math.min(10, (p.moraleMod || 0) + 10);
        p.trust = (p.trust || 0) + 5;
        pushInbox(state, { type: 'promise', title: `承诺兑现：${p.name}`, body: `他拿到了「${pr.label}」，士气大涨。` });
        continue;
      }
    }
    if (state.date > pr.until) {
      p.promise = null;
      p.moraleMod = Math.max(-15, (p.moraleMod || 0) - 12);
      p.trust = (p.trust || 0) - 8;
      if ((p.morale || 70) < 45 || p.trust < -10) p.tradeRequest = true;
      pushInbox(state, { type: 'promise', title: `承诺未兑现：${p.name}`, body: `你答应过「${pr.label}」，但没做到，士气下降。` });
    }
  }
}

export const Condition = {
  TRAITS, assignTrait, traitOf, roomProfile, activeFrictions, clearFriction,
  afterGame, recover, daily, breakdown, moraleScore, ensureFields, rosterOf,
  canTalk, promisePlan, mediateFriction, talk, checkPromises,
};
