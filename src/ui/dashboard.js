/* Dashboard view: offseason 3-step bar, next game hero + 2D live coach, owner summary,
   league headlines preview, locker room 1-click mediate, non-playoff fast finish, cap bar & inbox. */
import { esc, pName, tName, tShort, fmtM, logoImg, toast } from './dom.js';
import { CAP, payrollOf, rosterOf } from '../engine/core.js';
import { League } from '../engine/league.js';
import { Condition } from '../engine/condition.js';
import { Owner } from '../engine/owner.js';
import { Draft } from '../engine/draft.js';
import { Trade } from '../engine/trade.js';
import { showDirectionModal, showInterviewHallModal } from './owner-view.js';
import { showSeasonReviewModal } from './review-modal.js';

export function renderDashboard(ctx, root) {
  const { state, goTab, startLiveGame, refresh, jumpHijack, fastForward } = ctx;
  const uid = state.userTeam;
  const team = state.teams[uid];
  const payroll = payrollOf(uid, state.players, state);
  const roster = rosterOf(uid, state.players);
  const stand = League.standings(state);
  const confRank = League.confStandings(state, team.conf).findIndex((x) => x.abbr === uid) + 1;
  const o = state.owner;
  const frictions = Condition.activeFrictions(state, uid);
  const prof = Condition.roomProfile(roster);
  const nextGame = state.phase === 'regular'
    ? state.games.find((g) => !g.played && (g.home === uid || g.away === uid))
    : null;
  const userPlayoffSeries = state.phase === 'playoffs' && state.playoffs
    ? (state.playoffs.series || []).find((s) => !s.done && (s.a === uid || s.b === uid))
    : null;
  const inPlayoffs = !!userPlayoffSeries;

  const off = state.off || { step: 'draft', drafted: false, faDone: false };
  const capPct = Math.min(100, (payroll / CAP.apron2) * 100);
  const capMark = (CAP.cap / CAP.apron2) * 100;
  const taxMark = (CAP.tax / CAP.apron2) * 100;

  let heroHtml = '';
  if (state.phase === 'offseason') {
    heroHtml = `
      <div class="nextgame" style="--tc:${team.color || '#ff6b35'}">
        <div class="small muted">休赛期模式 · ${state.season} 年夏窗</div>
        <h2>${esc(tName(uid))} 休赛期操盘</h2>
        <div class="small muted">按三步引导完成选秀、自由市场补强与交易，随后开启全新赛季。</div>
        <div class="row wrap" style="margin-top:14px">
          ${o && o.fired ? '<button class="btn primary" data-dash-act="interview">打开失业面试大厅</button>' : `
            ${!off.drafted ? '<button class="btn primary" data-dash-act="goDraft">① 前往选秀大会 →</button>' : ''}
            <button class="btn ${off.drafted ? 'primary' : ''}" data-dash-act="goFA">② 自由市场补强 →</button>
            <button class="btn ok" data-dash-act="newSeason">③ 开启 ${state.season}-${String(state.season + 1).slice(2)} 新赛季 →</button>
          `}
          ${state.review ? '<button class="btn info" data-dash-act="openReview">📖 赛季总结与年度故事</button>' : ''}
        </div>
      </div>
    `;
  } else if (state.phase === 'playoffs') {
    const opp = userPlayoffSeries ? (userPlayoffSeries.a === uid ? userPlayoffSeries.b : userPlayoffSeries.a) : null;
    heroHtml = `
      <div class="nextgame" style="--tc:${team.color || '#ff6b35'}">
        <div class="small muted">季后赛 · ${esc(state.playoffs?.stage || '')}</div>
        ${inPlayoffs ? `
          <div class="lg">
            ${logoImg(uid, 56)}
            <div>
              <h2>对阵 ${esc(tName(opp))}（大比分 ${userPlayoffSeries.a === uid ? userPlayoffSeries.wa : userPlayoffSeries.wb}-${userPlayoffSeries.a === uid ? userPlayoffSeries.wb : userPlayoffSeries.wa}）</h2>
              <div class="small muted">你可以亲自进入 2D 球场临场执教本轮关键战！</div>
            </div>
          </div>
          <div class="row wrap" style="margin-top:14px">
            <button class="btn primary" data-dash-act="livePlayoff">🏀 2D 进场执教本场季后赛</button>
            <button class="btn" data-dash-act="goPlayoffs">查看完整对阵图</button>
          </div>
        ` : `
          <h2>本季已无季后赛任务</h2>
          <div class="small muted">无需逐日等待，可一键快速模拟完整个季后赛，直接进入选秀大会与休赛期！</div>
          <div class="row wrap" style="margin-top:14px">
            <button class="btn primary" data-dash-act="simPlayoffs">⚡ 一键模拟完季后赛 → 进入选秀</button>
            <button class="btn" data-dash-act="goPlayoffs">查看季后赛对阵</button>
          </div>
        `}
      </div>
    `;
  } else if (nextGame) {
    const isHome = nextGame.home === uid;
    const opp = isHome ? nextGame.away : nextGame.home;
    const oppT = state.teams[opp];
    heroHtml = `
      <div class="nextgame" style="--tc:${team.color || '#ff6b35'}">
        <div class="small muted">下一场常规赛 · ${esc(nextGame.date)} · ${isHome ? '主场' : '客场'}</div>
        <div class="lg" style="margin-top:6px">
          ${logoImg(uid, 56)}
          <div class="vs">VS</div>
          ${logoImg(opp, 56)}
          <div>
            <h2>${isHome ? '主场迎战' : '客场挑战'} ${esc(tName(opp))}</h2>
            <div class="small muted">对手战绩 ${oppT.wins}-${oppT.losses} · 距交易截止日 ${Math.max(0, Trade.daysToDeadline(state))} 天</div>
          </div>
        </div>
        <div class="row wrap" style="margin-top:14px">
          <button class="btn primary" data-dash-act="liveNext">🏀 2D 战术球场临场执教</button>
          <button class="btn" data-dash-act="simToNext">快进到本场并模拟</button>
          <button class="btn ghost" data-dash-act="goRoster">调整轮换与战术</button>
        </div>
      </div>
    `;
  } else {
    heroHtml = `<div class="nextgame"><h2>常规赛即将收官</h2><div class="small muted">点击右上角「推进一天」进入季后赛。</div></div>`;
  }

  root.innerHTML = `
    ${state.phase === 'offseason' ? `
      <div class="stepbar">
        <div class="stepitem ${!off.drafted ? 'active' : 'done'}">
          <div><b>① 选秀大会</b><div class="tiny muted">${off.drafted ? '已完成选秀' : '试训新秀并摘下潜力股'}</div></div>
          <button class="btn sm ${!off.drafted ? 'primary' : ''}" data-dash-act="goDraft">${off.drafted ? '查看' : '前往'}</button>
        </div>
        <div class="stepitem ${off.drafted && !off.faDone ? 'active' : ''}">
          <div><b>② 自由市场 & 交易</b><div class="tiny muted">鸟权续约、竞价抢人、夏窗交易</div></div>
          <button class="btn sm ${off.drafted ? 'primary' : ''}" data-dash-act="goFA">前往</button>
        </div>
        <div class="stepitem">
          <div><b>③ 开启新赛季</b><div class="tiny muted">自动裁补名单并进入开季定调</div></div>
          <button class="btn sm ok" data-dash-act="newSeason">开季 →</button>
        </div>
      </div>
    ` : ''}

    <div class="hero">
      ${heroHtml}
      <div class="card">
        <h3>
          <span>老板考核简报</span>
          <button class="btn sm ghost" data-dash-act="goOwner">办公室 →</button>
        </h3>
        ${o ? `
          <div class="row between small">
            <span><b>${esc(o.name)}</b> <span class="pill ${o.archetype === 'winNow' ? 'r' : o.archetype === 'rebuilder' ? 'g' : 'b'}">${esc(o.archetypeLabel)}</span></span>
            <b class="mono" style="color:${o.trust >= 65 ? 'var(--win)' : o.trust >= 35 ? 'var(--gold)' : 'var(--loss)'}">信任 ${o.trust}</b>
          </div>
          <div class="trustbar"><i class="${o.trust >= 65 ? 'trust-hi' : o.trust >= 35 ? 'trust-mid' : 'trust-lo'}" style="width:${o.trust}%"></i></div>
          <div class="small muted" style="margin-top:6px">方向：<b>${esc(Owner.DIRECTION_META[o.direction]?.label || '-')}</b> · ${esc(o.seasonGoal?.label || '')}</div>
          <div class="tiny muted" style="margin-top:4px">红线 ${fmtM(o.capLimit)} · 核心重伤缺阵 ${o.starGamesMissed || 0}/25 场（满25场触发豁免）</div>
          ${o.pendingDirection && !o.fired ? '<button class="btn primary sm" style="margin-top:8px" data-dash-act="openDir">立即完成开季定调</button>' : ''}
          ${o.fired ? '<button class="btn primary sm" style="margin-top:8px" data-dash-act="interview">打开失业面试大厅</button>' : ''}
        ` : ''}
      </div>
    </div>

    <div class="grid" style="grid-template-columns:1fr 1fr 1fr;margin-top:14px">
      <div class="card">
        <h3>球队概况与工资帽</h3>
        <div class="statline" style="margin-top:0">
          <div>战绩<b>${team.wins}-${team.losses}</b></div>
          <div>${team.conf === 'East' ? '东部' : '西部'}排名<b>#${confRank}</b></div>
          <div>化学反应<b>${team.chemistry}</b></div>
          <div>阵容人数<b>${roster.length}/15</b></div>
        </div>
        <div style="margin-top:12px">
          <div class="row between tiny muted"><span>总薪资 ${fmtM(payroll)}</span><span>帽 ${fmtM(CAP.cap)} / 税 ${fmtM(CAP.tax)}</span></div>
          <div class="capbar"><i style="width:${capPct}%"></i><em style="left:${capMark}%"></em><em style="left:${taxMark}%;background:#ff6b35"></em></div>
        </div>
        <div class="small muted" style="margin-top:10px">
          更衣室氛围：<b>${esc(prof.mood)}</b>
          ${frictions.length ? `
            <div style="margin-top:8px;padding:8px 10px;background:#ff547018;border:1px solid #ff547044;border-radius:9px">
              <div class="small" style="color:var(--loss)">⚠️ 更衣室摩擦：${frictions.map((f) => `${esc(pName(f.a))} ↔ ${esc(pName(f.b))}`).join('；')}</div>
              <button class="btn ok sm" style="margin-top:6px" data-mediate-pid="${esc(frictions[0].a.id)}">🤝 一键组织调解会谈</button>
            </div>
          ` : ''}
        </div>
      </div>

      <div class="card">
        <h3>
          <span>联盟头条速览</span>
          <button class="btn sm ghost" data-dash-act="goFeed">全部动态 →</button>
        </h3>
        <div class="feedlist">
          ${(state.news || []).slice(0, 4).map((n) => {
            const tp = n.playerId ? state.players.find((x) => x.id === n.playerId && x.team && x.team !== uid && !x.retired) : null;
            const canHj = !Trade.tradeBlocked(state) && tp && ['rumor', 'block', 'demand'].includes(n.kind);
            return `
              <div class="newsitem ${esc(n.kind)}" style="padding:8px 10px">
                <div class="hd small"><span>${esc(n.headline)}</span></div>
                <div class="row between tiny muted">
                  <span>${esc(n.date)}</span>
                  ${canHj ? `<button class="btn sm primary" data-hijack-team="${esc(tp.team)}" data-hijack-pid="${esc(tp.id)}">截胡 →</button>` : ''}
                </div>
              </div>
            `;
          }).join('') || '<div class="empty small">推进赛程即可查看全联盟交易与流言。</div>'}
        </div>
      </div>

      <div class="card">
        <h3>
          <span>总经理收件箱 ${(state.inbox || []).filter((m) => !m.read).length ? `<span class="pill o">${(state.inbox || []).filter((m) => !m.read).length} 未读</span>` : ''}</span>
          <button class="btn sm ghost" data-dash-act="readAll">全部已阅</button>
        </h3>
        <div class="inbox scroll">
          ${(state.inbox || []).slice(0, 16).map((m) => `
            <div class="msg ${m.read ? 'read' : ''}" data-read-msg="${esc(m.id)}">
              <div class="dot"></div>
              <div style="min-width:0;flex:1">
                <div class="t"><b>${esc(m.title)}</b>${m.review ? ' <span class="pill b">点击读年度故事</span>' : ''}</div>
                <div class="tiny muted">${esc(m.body)}</div>
                <div class="d">${esc(m.date)}</div>
              </div>
            </div>
          `).join('') || '<div class="empty small">暂无消息</div>'}
        </div>
      </div>
    </div>
  `;

  root.onclick = (e) => {
    const med = e.target.closest('[data-mediate-pid]');
    if (med) {
      const r = Condition.mediateFriction(state, med.dataset.mediatePid);
      toast(r.msg, 4000);
      refresh();
      return;
    }
    const hj = e.target.closest('[data-hijack-team]');
    if (hj) { jumpHijack(hj.dataset.hijackTeam, hj.dataset.hijackPid); return; }
    const rd = e.target.closest('[data-read-msg]');
    if (rd) {
      const m = state.inbox.find((x) => x.id === rd.dataset.readMsg);
      if (m) {
        m.read = true;
        if (m.review) {
          const rev = state.review || (state.history && state.history[0] && state.history[0].review);
          if (rev) { refresh(); showSeasonReviewModal(ctx, rev); return; }
        }
      }
      refresh();
      return;
    }
    const actEl = e.target.closest('[data-dash-act]');
    if (!actEl) return;
    const act = actEl.dataset.dashAct;
    if (act === 'readAll') {
      const unread = (state.inbox || []).filter((m) => !m.read);
      unread.forEach((m) => { m.read = true; });
      toast(unread.length ? `已将 ${unread.length} 条消息全部标为已阅` : '收件箱已是全部已阅');
      refresh();
      return;
    }
    if (act === 'openReview' && state.review) { showSeasonReviewModal(ctx, state.review); return; }
    if (act === 'goDraft') goTab('draft');
    else if (act === 'goFA') goTab('fa');
    else if (act === 'goOwner') goTab('owner');
    else if (act === 'goFeed') goTab('feed');
    else if (act === 'goRoster') goTab('roster');
    else if (act === 'goPlayoffs') goTab('playoffs');
    else if (act === 'openDir') showDirectionModal(ctx);
    else if (act === 'interview') showInterviewHallModal(ctx);
    else if (act === 'simPlayoffs') fastForward('endPlayoffs');
    else if (act === 'simToNext') fastForward('nextGame');
    else if (act === 'liveNext' && nextGame) {
      // Advance days up to nextGame.date before entering live coaching
      let guard = 0;
      while (state.phase === 'regular' && state.date < nextGame.date && guard++ < 40) {
        League.advanceDay(state);
      }
      startLiveGame({ kind: 'regular', game: nextGame });
    } else if (act === 'livePlayoff' && userPlayoffSeries) {
      startLiveGame({ kind: 'playoff', series: userPlayoffSeries });
    } else if (act === 'newSeason') {
      if (state.off && !state.off.drafted) Draft.runDraft(state, true);
      const r = League.startNextSeason(state);
      if (!r.ok) { toast(r.msg); return; }
      toast(`${state.season - 1}-${String(state.season).slice(2)} 新赛季正式开启！`);
      refresh();
      if (state.owner && state.owner.pendingDirection) showDirectionModal(ctx);
    }
  };
}
