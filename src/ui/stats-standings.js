/* Standings, Schedule, League Leaders, Staff Market, History & GM Career Ledger. */
import { esc, pName, tName, tShort, ovrSpan, fmtM, logoImg, toast } from './dom.js';
import { League } from '../engine/league.js';
import { Staff } from '../engine/staff.js';
import { showPlayerModal } from './player-modal.js';
import { showSeasonReviewModal } from './review-modal.js';

let subTab = 'standings';

export function renderStaffView(ctx, root) {
  const { state, refresh } = ctx;
  const uid = state.userTeam;
  const team = state.teams[uid];
  const market = Staff.staffMarket(state);
  const coaches = market.filter((m) => m.role === 'coach').sort((a, b) => b.ovr - a.ovr);
  const scouts = market.filter((m) => m.role === 'scout').sort((a, b) => b.ovr - a.ovr);

  const renderCurrent = (role, title) => {
    const m = team[role];
    const sys = role === 'coach' && m ? Staff.SYSTEMS[m.system] : null;
    const detectPct = role === 'scout' && m ? Math.round(Math.min(88, Math.max(35, 38 + (m.eye - 58) * 1.25))) : 0;
    return `
      <div class="card" style="background:#0d1421">
        <div class="row between wrap" style="margin-bottom:8px">
          <div>
            <div class="tiny muted">${title}</div>
            ${m ? `<div style="font-size:17px;font-weight:800">${esc(m.name)} ${ovrSpan(m.ovr)} ${sys ? `<span class="pill b">${esc(sys.name)}</span>` : ''}</div>` : '<div style="font-size:16px;color:var(--loss);font-weight:700">当前空缺（请在下方市场聘请）</div>'}
          </div>
          ${m ? `<div class="row"><button class="btn sm ok" data-renew="${role}">续约</button><button class="btn sm danger" data-release="${role}">解约</button></div>` : ''}
        </div>
        ${m ? `
          <div class="small muted">合同：<b class="mono">${fmtM(m.salary)}</b> × <b>${m.years}</b> 年</div>
          ${role === 'coach' ? `
            <div class="row wrap small mono" style="margin-top:6px;gap:14px">
              <span>进攻 <b>${m.off}</b></span><span>防守 <b>${m.def}</b></span><span>培养 <b>${m.dev}</b></span><span>轮换 <b>${m.rot}</b></span>
            </div>
            ${sys ? `<div class="tiny" style="margin-top:6px;color:#8be2b8">✅ 优势：${esc(sys.good)}</div><div class="tiny muted" style="margin-top:2px">⚠️ 短板：${esc(sys.bad)}</div>` : ''}
          ` : `
            <div class="small" style="margin-top:6px">看人眼光：<b class="mono">${m.eye}</b> · 选秀试训看破率约 <b class="mono" style="color:var(--accent2)">${detectPct}%</b></div>
          `}
        ` : '<div class="tiny muted">解约现有职员后，即可在下方自由市场随时签下更强的主教练或球探。</div>'}
      </div>
    `;
  };

  root.innerHTML = `
    <div class="card" style="margin-bottom:14px">
      <div class="row between wrap">
        <div>
          <h2 style="margin:0">制服组管理 · 雇佣主教练与首席球探</h2>
          <div class="small muted">主教练决定球队战术体系与攻防/成长加成；球探眼光直接决定新秀报告误差与试训看破水货/遗珠概率。</div>
        </div>
        <button class="btn info sm" data-refresh-staff="1">🔄 刷新职员市场</button>
      </div>
    </div>

    <div class="splitcol" style="margin-bottom:14px">
      ${renderCurrent('coach', '现任主教练')}
      ${renderCurrent('scout', '现任首席球探')}
    </div>

    <div class="splitcol">
      <div class="card">
        <h3>主教练自由市场（${coaches.length} 人）</h3>
        <div class="feedlist">
          ${coaches.map((m) => {
            const sys = Staff.SYSTEMS[m.system];
            return `
              <div class="slotcard" style="align-items:flex-start">
                <div style="flex:1;min-width:0">
                  <div class="row wrap" style="gap:6px">
                    <b>${esc(m.name)}</b> ${ovrSpan(m.ovr)}
                    ${sys ? `<span class="pill b">${esc(sys.name)} · ${esc(sys.short)}</span>` : ''}
                  </div>
                  <div class="tiny mono muted" style="margin-top:4px">进攻 ${m.off} · 防守 ${m.def} · 培养 ${m.dev} · 轮换 ${m.rot} · 要价 ${fmtM(m.ask)}/年</div>
                  ${sys ? `<div class="tiny muted" style="margin-top:3px">${esc(sys.good)}</div>` : ''}
                </div>
                <button class="btn sm primary" data-hire="${esc(m.id)}" ${team.coach ? 'title="请先与现任主教练解约"' : ''}>聘请</button>
              </div>
            `;
          }).join('') || '<div class="empty small">市场暂无待业教练，点右上角刷新。</div>'}
        </div>
      </div>

      <div class="card">
        <h3>首席球探自由市场（${scouts.length} 人）</h3>
        <div class="feedlist">
          ${scouts.map((m) => {
            const detectPct = Math.round(Math.min(88, Math.max(35, 38 + (m.eye - 58) * 1.25)));
            return `
              <div class="slotcard">
                <div style="flex:1;min-width:0">
                  <div class="row wrap" style="gap:6px">
                    <b>${esc(m.name)}</b> ${ovrSpan(m.ovr)} <span class="pill g">看破率 ~${detectPct}%</span>
                  </div>
                  <div class="tiny mono muted" style="margin-top:4px">看人眼光 ${m.eye} · 要价 ${fmtM(m.ask)}/年</div>
                </div>
                <button class="btn sm primary" data-hire="${esc(m.id)}" ${team.scout ? 'title="请先与现任球探解约"' : ''}>聘请</button>
              </div>
            `;
          }).join('') || '<div class="empty small">市场暂无待业球探，点右上角刷新。</div>'}
        </div>
      </div>
    </div>
  `;

  root.onclick = (e) => {
    const hire = e.target.closest('[data-hire]');
    if (hire) { const r = Staff.hireStaff(state, hire.dataset.hire); toast(r.ok ? '聘请成功！' : r.msg, 3500); refresh(); return; }
    const rel = e.target.closest('[data-release]');
    if (rel) { const r = Staff.releaseStaff(state, rel.dataset.release); toast(r.ok ? '已解约，现在可在下方市场聘请新人！' : r.msg, 3500); refresh(); return; }
    const ren = e.target.closest('[data-renew]');
    if (ren) { const r = Staff.renewStaff(state, ren.dataset.renew); toast(r.ok ? '续约成功！' : r.msg); refresh(); return; }
    if (e.target.closest('[data-refresh-staff]')) { Staff.refreshStaffMarket(state, true); toast('已刷新职员市场'); refresh(); }
  };
}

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
            <div class="table-wrap">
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
