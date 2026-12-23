/* Standings, Schedule, League Leaders, Staff Market, History & GM Career Ledger. */
import { esc, pName, tName, tShort, ovrSpan, fmtM, logoImg, toast } from './dom.js';
import { League } from '../engine/league.js';
import { Staff } from '../engine/staff.js';
import { showPlayerModal } from './player-modal.js';
import { showSeasonReviewModal } from './review-modal.js';

let subTab = 'standings';

export function renderStatsStandings(ctx, root) {
  const { state, refresh } = ctx;
  const uid = state.userTeam;

  let body = '';
  if (subTab === 'standings') {
    const east = League.confStandings(state, 'East');
    const west = League.confStandings(state, 'West');
    body = `
      <div class="splitcol">
        ${[['东部排名', east], ['西部排名', west]].map(([title, list]) => `
          <div class="card">
            <h3>${title}</h3>
            <table>
              <thead><tr><th>#</th><th>球队</th><th class="num">胜</th><th class="num">负</th><th class="num">胜率</th><th class="num">净胜</th></tr></thead>
              <tbody>
                ${list.map((t, i) => `
                  <tr>
                    <td class="mono">${i + 1}</td>
                    <td><div class="row" style="gap:6px">${logoImg(t.abbr, 18)}<b style="color:${t.abbr === uid ? 'var(--accent)' : ''}">${esc(tName(t.abbr))}</b></div></td>
                    <td class="num mono">${t.wins}</td>
                    <td class="num mono">${t.losses}</td>
                    <td class="num mono">${(t.pct * 100).toFixed(1)}%</td>
                    <td class="num mono">${t.diff >= 0 ? `+${t.diff}` : t.diff}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `).join('')}
      </div>
    `;
  } else if (subTab === 'leaders') {
    const active = state.players.filter((p) => p.st && p.st.gp >= 1);
    const board = (key, label) => {
      const top = active.slice().sort((a, b) => (b.st[key] / b.st.gp) - (a.st[key] / a.st.gp)).slice(0, 10);
      return `
        <div class="card">
          <h3>场均${label}榜</h3>
          <table>
            <thead><tr><th>#</th><th>球员</th><th>队</th><th class="num">${label}</th></tr></thead>
            <tbody>
              ${top.map((p, i) => `
                <tr class="click" data-open-p="${esc(p.id)}">
                  <td class="mono">${i + 1}</td>
                  <td><b>${esc(pName(p))}</b></td>
                  <td class="muted small">${esc(tShort(p.team))}</td>
                  <td class="num mono"><b>${(p.st[key] / p.st.gp).toFixed(1)}</b></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    };
    body = `<div class="grid" style="grid-template-columns:repeat(3,1fr)">${board('pts', '得分')}${board('reb', '篮板')}${board('ast', '助攻')}</div>`;
  } else if (subTab === 'schedule') {
    const myGames = (state.games || []).filter((g) => g.home === uid || g.away === uid);
    const recent = myGames.filter((g) => g.played).slice(-12).reverse();
    const upcoming = myGames.filter((g) => !g.played).slice(0, 15);
    body = `
      <div class="splitcol">
        <div class="card">
          <h3>未来赛程（${upcoming.length}）</h3>
          <table>
            <thead><tr><th>日期</th><th>对手</th><th>主客</th></tr></thead>
            <tbody>
              ${upcoming.map((g) => {
                const isH = g.home === uid;
                const opp = isH ? g.away : g.home;
                return `<tr><td class="mono small">${esc(g.date)}</td><td>${esc(tName(opp))}</td><td><span class="pill ${isH ? 'g' : 'b'}">${isH ? '主场' : '客场'}</span></td></tr>`;
              }).join('') || '<tr><td colspan="3" class="empty">暂无待打赛程</td></tr>'}
            </tbody>
          </table>
        </div>
        <div class="card">
          <h3>近期战绩</h3>
          <table>
            <thead><tr><th>日期</th><th>对阵</th><th class="num">比分</th><th>结果</th></tr></thead>
            <tbody>
              ${recent.map((g) => {
                const isH = g.home === uid;
                const my = isH ? g.hs : g.as;
                const op = isH ? g.as : g.hs;
                const won = my > op;
                return `<tr><td class="mono small">${esc(g.date)}</td><td>${esc(tShort(isH ? g.away : g.home))} (${isH ? '主' : '客'})</td><td class="num mono">${my}-${op}</td><td><span class="pill ${won ? 'g' : 'r'}">${won ? '胜' : '负'}</span></td></tr>`;
              }).join('') || '<tr><td colspan="4" class="empty">尚未开赛</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else if (subTab === 'staff') {
    const team = state.teams[uid];
    const market = Staff.staffMarket(state);
    body = `
      <div class="splitcol">
        <div class="card">
          <h3>当前制服组</h3>
          ${['coach', 'scout'].map((role) => {
            const m = team[role];
            const title = role === 'coach' ? '主教练' : '首席球探';
            const sys = role === 'coach' && m ? Staff.SYSTEMS[m.system] : null;
            return `
              <div class="slotcard">
                <div>
                  <div class="tiny muted">${title}</div>
                  ${m ? `<b>${esc(m.name)}</b> · ${ovrSpan(m.ovr)} ${sys ? `<span class="pill b">${esc(sys.name)}</span>` : ''}<div class="tiny muted">${fmtM(m.salary)} × ${m.years} 年</div>` : '<div class="muted">空缺</div>'}
                </div>
                ${m ? `<div class="row"><button class="btn sm" data-renew="${role}">续约</button><button class="btn sm danger" data-release="${role}">解约</button></div>` : ''}
              </div>
            `;
          }).join('')}
        </div>
        <div class="card">
          <h3>
            <span>职员市场（${market.length}）</span>
            <button class="btn sm ghost" data-refresh-staff="1">刷新市场</button>
          </h3>
          <div class="scroll">
            ${market.map((m) => `
              <div class="slotcard">
                <div class="small">
                  <span class="pill ${m.role === 'coach' ? 'b' : 'g'}">${m.role === 'coach' ? '教练' : '球探'}</span>
                  <b>${esc(m.name)}</b> ${ovrSpan(m.ovr)}
                  ${m.system ? `<span class="tiny muted">· ${esc(Staff.SYSTEMS[m.system]?.name)}</span>` : ''}
                  <div class="tiny muted">要价 ${fmtM(m.ask)} / 年</div>
                </div>
                <button class="btn sm primary" data-hire="${esc(m.id)}">聘请</button>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    `;
  } else {
    const gm = state.gm || { name: '玩家总经理', careerWins: 0, careerLosses: 0, titles: 0, seasons: 0, reputation: 65, history: [] };
    body = `
      <div class="card" style="margin-bottom:14px">
        <h3>GM 个人生涯履历 · ${esc(gm.name)}</h3>
        <div class="statline" style="margin-top:0">
          <div>执教赛季<b>${gm.seasons}</b></div>
          <div>生涯胜负<b>${gm.careerWins}-${gm.careerLosses}</b></div>
          <div>总冠军<b>${gm.titles}</b></div>
          <div>联盟声望<b>${gm.reputation}</b></div>
        </div>
        ${gm.history.length ? `
          <table style="margin-top:12px">
            <thead><tr><th>赛季</th><th>球队</th><th class="num">战绩</th><th>季后赛结果</th><th>老板终评</th></tr></thead>
            <tbody>
              ${gm.history.map((h) => `
                <tr>
                  <td class="mono">${h.season - 1}-${String(h.season).slice(2)}</td>
                  <td>${esc(tName(h.team))}</td>
                  <td class="num mono">${h.wins}-${h.losses}</td>
                  <td>${esc(h.result)}</td>
                  <td class="small muted">${esc(h.ownerVerdict)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : '<div class="empty small">完成首个赛季后将在此记录你的总经理生涯轨迹。</div>'}
      </div>

      <div class="card">
        <h3>联盟历史冠军与奖项</h3>
        ${state.history.length ? `
          <table>
            <thead><tr><th>赛季</th><th>总冠军</th><th>MVP</th><th>DPOY</th><th>FMVP</th><th>最佳新秀</th><th></th></tr></thead>
            <tbody>
              ${state.history.map((h, idx) => `
                <tr>
                  <td class="mono">${h.season - 1}-${String(h.season).slice(2)}</td>
                  <td><b>${esc(tName(h.champion))}</b></td>
                  <td>${esc(pName(h.mvp))}</td>
                  <td>${esc(pName(h.dpoy))}</td>
                  <td>${esc(pName(h.fmvp))}</td>
                  <td>${esc(pName(h.roy))}</td>
                  <td class="right">${h.review ? `<button class="btn sm info" data-open-rev="${idx}">📖 年度故事</button>` : ''}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : '<div class="empty small">尚无完结赛季记录。</div>'}
      </div>
    `;
  }

  root.innerHTML = `
    <div class="tabs">
      ${[['standings', '东西部排名'], ['leaders', '数据榜'], ['schedule', '赛程'], ['staff', '制服组'], ['history', '历史与 GM 履历']].map(([k, l]) =>
        `<button class="${subTab === k ? 'on' : ''}" data-st-tab="${k}">${l}</button>`
      ).join('')}
    </div>
    ${body}
  `;

  root.onclick = (e) => {
    const tab = e.target.closest('[data-st-tab]');
    if (tab) { subTab = tab.dataset.stTab; renderStatsStandings(ctx, root); return; }
    const rev = e.target.closest('[data-open-rev]');
    if (rev) {
      const h = state.history[Number(rev.dataset.openRev)];
      if (h && h.review) showSeasonReviewModal(ctx, h.review);
      return;
    }
    const pl = e.target.closest('[data-open-p]');
    if (pl) { showPlayerModal(ctx, pl.dataset.openP); return; }
    const hire = e.target.closest('[data-hire]');
    if (hire) { const r = Staff.hireStaff(state, hire.dataset.hire); toast(r.ok ? '聘请成功！' : r.msg); refresh(); return; }
    const rel = e.target.closest('[data-release]');
    if (rel) { const r = Staff.releaseStaff(state, rel.dataset.release); toast(r.ok ? '已解约' : r.msg); refresh(); return; }
    const ren = e.target.closest('[data-renew]');
    if (ren) { const r = Staff.renewStaff(state, ren.dataset.renew); toast(r.ok ? '续约成功' : r.msg); refresh(); return; }
    if (e.target.closest('[data-refresh-staff]')) { Staff.refreshStaffMarket(state, true); toast('已刷新职员市场'); refresh(); }
  };
}
