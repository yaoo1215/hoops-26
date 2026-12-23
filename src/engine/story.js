/* Season story generator: strictly reads structured state.eventLog so it NEVER emits undefined/NaN. */
import { CAP, fmtM, payrollOf } from './core.js';
import { Staff } from './staff.js';
import { ZH } from '../data/zh.js';
import { eventsOfSeason } from './events.js';

let nameMapCache = null;

export function localizeTx(text, state) {
  let out = String(text || '').replace(/\b([A-Z]{2,3})\b/g, (m) => (ZH.TEAM[m] ? ZH.team(m) : m));
  const pool = (state && state.players) || [];
  if (!nameMapCache || nameMapCache.length < pool.length) {
    nameMapCache = [];
    pool.forEach((p) => { if (p && p.name) nameMapCache.push([p.name, ZH.name(p.name)]); });
    nameMapCache.sort((a, b) => b[0].length - a[0].length);
  }
  for (const [en, zh] of nameMapCache) {
    if (en && out.indexOf(en) >= 0) out = out.split(en).join(zh);
  }
  return out;
}

export function writeStory(state) {
  const uid = state.userTeam;
  const nm = (x) => (x ? ZH.name(x) : '');
  const tn = (a) => (a ? ZH.team(a) : '');
  const t = state.teams[uid];
  if (!t) return [];

  const stand = Object.values(state.teams).map((tm) => ({
    ...tm,
    pct: tm.wins + tm.losses ? tm.wins / (tm.wins + tm.losses) : 0,
    diff: tm.pf - tm.pa,
  })).sort((a, b) => b.pct - a.pct || b.diff - a.diff || b.wins - a.wins);
  const rank = stand.findIndex((x) => x.abbr === uid) + 1;
  const po = state.playoffs || {};
  const ROUND_CN = { 0: '附加赛', 1: '首轮', 2: '分区半决赛', 3: '分区决赛', 4: '总决赛' };
  const startDate = `${state.season - 1}-10-20`;
  const P = [];

  const roster = state.players.filter((p) => p.team === uid && !p.retired);
  const byPts = roster.slice().sort((a, b) => (b.st.pts / Math.max(1, b.st.gp)) - (a.st.pts / Math.max(1, a.st.gp)));
  const star = roster.slice().sort((a, b) => b.ovr - a.ovr)[0];
  const scorer = byPts[0];
  const games = t.wins + t.losses;
  const pct = games ? t.wins / games : 0;
  const dirMap = { rebuild: '重建养新赛季', playoffs: '冲击季后赛赛季', title: '全力争冠赛季' };
  const ownerDir = state.owner && dirMap[state.owner.direction] ? dirMap[state.owner.direction]
    : (pct >= 0.62 ? '争冠赛季' : pct >= 0.5 ? '冲击季后赛赛季' : pct >= 0.38 ? '过渡赛季' : '重建赛季');
  const coach = t.coach;
  const sys = coach && Staff.SYSTEMS[coach.system] ? Staff.SYSTEMS[coach.system] : null;

  P.push({
    head: `开季 · ${startDate}`,
    text: `${startDate}，${tn(uid)}的总经理办公室。名单最上面写着${star ? nm(star.name) : '年轻核心'}的名字。`
      + `${coach ? `主教练${coach.name}坐在对面，他的${sys ? sys.name : '体系'}写在白板正中——${sys ? sys.short : '强调执行'}。` : '教练席当时还悬而未决。'}`
      + `你与老板把这一年定调为「${ownerDir}」。`,
  });

  const core = roster.filter((p) => (p.st && p.st.gp >= 20)).sort((a, b) => (b.st.min / Math.max(1, b.st.gp)) - (a.st.min / Math.max(1, a.st.gp))).slice(0, 8);
  const unhappy = core.filter((p) => (p.morale == null ? 70 : p.morale) < 52).sort((a, b) => (a.morale || 70) - (b.morale || 70))[0];
  const happy = core.filter((p) => (p.morale || 70) >= 78)[0];
  const angry = roster.find((p) => p.tradeRequest);
  const roomEvents = eventsOfSeason(state, 'room', uid).filter((e) => e.payload && e.payload.text).slice(0, 2);
  const scenes = [];
  if (angry) {
    scenes.push(`更衣室里最刺眼的柜子属于${nm(angry.name)}，他在赛季中递交了交易申请。`);
  } else if (unhappy) {
    scenes.push(`更衣室里并非全无波澜，${nm(unhappy.name)}对自己的角色和出场时间颇有微词。`);
  }
  if (roomEvents.length) {
    scenes.push(roomEvents.map((e) => `${e.date}，${e.payload.text}。`).join(''));
  }
  if (happy && (!unhappy || happy.id !== unhappy.id)) {
    scenes.push(`${nm(happy.name)}则是更衣室里的定海神针，公开力挺球队的打法。`);
  }
  if (!scenes.length) {
    scenes.push('这一年更衣室整体平稳，没有公开内讧，训练馆的作息始终井井有条。');
  }
  P.push({ head: '更衣室', text: scenes.join('') });

  const played = (state.games || []).filter((g) => g.played && (g.home === uid || g.away === uid))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const myScore = (g) => (g.home === uid ? g.hs : g.as);
  const theirScore = (g) => (g.home === uid ? g.as : g.hs);
  let bestStreak = 0; let worstStreak = 0; let cur = 0;
  let bestWin = null; let worstLoss = null;
  const months = {};
  for (const g of played) {
    const won = myScore(g) > theirScore(g);
    const m = g.date.slice(0, 7);
    months[m] = months[m] || { w: 0, l: 0 };
    if (won) months[m].w += 1; else months[m].l += 1;
    cur = won ? (cur > 0 ? cur + 1 : 1) : (cur < 0 ? cur - 1 : -1);
    if (cur > bestStreak) bestStreak = cur;
    if (-cur > worstStreak) worstStreak = -cur;
    const margin = myScore(g) - theirScore(g);
    if (margin > 0 && (!bestWin || margin > bestWin.margin)) bestWin = { ...g, margin };
    if (margin < 0 && (!worstLoss || margin < worstLoss.margin)) worstLoss = { ...g, margin };
  }
  const homeTop = stand[0];
  P.push({
    head: '常规赛',
    text: `八十二场打完，${tn(uid)}交出 ${t.wins} 胜 ${t.losses} 负，排名联盟第 ${rank}`
      + (rank <= 8 ? '，手握主场优势' : rank <= 16 ? '，成功拿到季后赛席位' : '，提前进入休赛期布局')
      + `。${scorer ? `头号得分手是${nm(scorer.name)}，场均 ${(scorer.st.pts / Math.max(1, scorer.st.gp)).toFixed(1)} 分` : ''}`
      + `${star && scorer && star.id !== scorer.id ? `，核心支柱是${nm(star.name)}（${star.ovr}）` : ''}。`
      + `${homeTop ? `同一年，${tn(homeTop.abbr)}以 ${homeTop.wins} 胜领跑全联盟。` : ''}`,
  });

  const monthLine = Object.keys(months).sort().map((m) => `${Number(m.slice(5))}月 ${months[m].w}胜${months[m].l}负`).join('、');
  if (monthLine) {
    P.push({
      head: '走势',
      text: `${monthLine}。`
        + (bestStreak >= 4 ? `最长连胜达到 ${bestStreak} 场。` : '')
        + (worstStreak >= 5 ? `最艰难阶段遭遇 ${worstStreak} 连败。` : '')
        + (bestWin ? `${bestWin.date} 曾大胜对手 ${bestWin.margin} 分（${myScore(bestWin)}-${theirScore(bestWin)}）。` : '')
        + (worstLoss && worstLoss.margin <= -20 ? `${worstLoss.date} 也曾惨败 ${-worstLoss.margin} 分。` : ''),
    });
  }

  const tradeEvents = eventsOfSeason(state, 'trade', uid).slice(-6);
  if (tradeEvents.length) {
    P.push({
      head: '截止日前后',
      text: tradeEvents.map((e) => `${e.date}，${localizeTx(e.payload.desc || '', state)}。`).join('')
        + '几番运作后，球队的轮换结构焕然一新。',
    });
  } else {
    P.push({
      head: '截止日前后',
      text: `交易截止日 ${state.deadline || ''} 前后联盟交易频发，你选择按兵不动，继续信任现有班底。`,
    });
  }

  const badInj = eventsOfSeason(state, 'injury', uid)
    .filter((e) => e.payload && e.payload.sev && e.payload.sev !== 'minor' && e.payload.playerName && e.payload.label && Number.isFinite(e.payload.days))
    .sort((a, b) => (b.payload.days || 0) - (a.payload.days || 0))
    .slice(0, 4);
  if (badInj.length) {
    P.push({
      head: '伤病考验',
      text: badInj.map((e) => `${e.date}，${nm(e.payload.playerName)}${e.payload.label}，预计缺阵 ${e.payload.days} 天。`).join('')
        + '康复室这个赛季几乎没有空过。',
    });
  }

  const minePo = (po.all || []).filter((x) => x.a === uid || x.b === uid);
  if (minePo.length) {
    const lines = minePo.map((x) => {
      const home = x.a === uid;
      const me = home ? x.wa : x.wb;
      const them = home ? x.wb : x.wa;
      return `${x.round === 0 ? '附加赛' : (ROUND_CN[x.round] || '季后赛')}对阵${tn(home ? x.b : x.a)}，${me}-${them}${x.winner === uid ? '，成功过关' : '，遗憾止步'}。`;
    });
    const champ = po.champion === uid;
    P.push({
      head: '季后赛',
      text: lines.join('') + (champ ? `终场哨响，${tn(uid)}捧起奥布莱恩杯！` : po.champion ? `最终总冠军归属${tn(po.champion)}。` : ''),
    });
  } else {
    P.push({ head: '季后赛', text: '今年未能进入季后赛，办公室早早开始研究选秀签位与夏窗补强。' });
  }

  const payroll = payrollOf(uid, state.players, state);
  const room = CAP.cap - payroll;
  const firsts = state.picks.filter((x) => x.owner === uid && x.year === state.season + 1 && x.round === 1 && !x.used).length;
  const seconds = state.picks.filter((x) => x.owner === uid && x.year === state.season + 1 && x.round === 2 && !x.used).length;
  P.push({
    head: '休赛期展望',
    text: `进入 ${state.season}-${String(state.season + 1).slice(2)} 休赛期，球队薪资总额 ${fmtM(payroll)}`
      + (room > 0 ? `，距工资帽尚有 ${fmtM(room)} 空间` : `，已超工资帽 ${fmtM(-room)}`)
      + `；明年握有 ${firsts} 枚首轮签与 ${seconds} 枚次轮签。`,
  });

  return P;
}

export const Story = { writeStory, localizeTx };
