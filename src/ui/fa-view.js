/* Free Agency & Bidding Negotiations view: Bird-rights renewals, competitive bidding,
   direct min signings, buyout status, and AI FA simulation. */
import { esc, pName, tShort, ovrSpan, fmtM, toast } from './dom.js';
import { CAP, payrollOf, rosterOf } from '../engine/core.js';
import { FA } from '../engine/fa.js';
import { showPlayerModal } from './player-modal.js';

let posFilter = 'ALL';

export function renderFAView(ctx, root) {
  const { state, refresh } = ctx;
  const uid = state.userTeam;
  const payroll = payrollOf(uid, state.players, state);
  const capSpace = CAP.cap - payroll;
  const rosterCnt = rosterOf(uid, state.players).length;
  const fas = FA.listFreeAgents(state).filter((p) => posFilter === 'ALL' || p.pos === posFilter);
  const negos = (state.nego || []).filter((n) => n.team === uid);
  const isPlayoffs = state.phase === 'playoffs';

  root.innerHTML = `
    <div class="card" style="margin-bottom:14px">
      <div class="row between wrap" style="gap:10px">
        <div class="row wrap small" style="gap:16px">
          <span>阵容：<b>${rosterCnt} / 15</b></span>
          <span>当前薪资：<b class="mono">${fmtM(payroll)}</b></span>
          <span>帽下空间：<b class="mono" style="color:${capSpace >= 0 ? 'var(--win)' : 'var(--loss)'}">${capSpace >= 0 ? fmtM(capSpace) : `超帽 ${fmtM(-capSpace)}`}</b></span>
          <span>中产特例：<b class="mono">${fmtM(CAP.mle)}</b></span>
          ${FA.buyoutOpen(state) ? '<span class="pill g">买断市场已开启</span>' : ''}
        </div>
        <div class="row">
          ${state.phase === 'offseason' ? '<button class="btn info sm" data-fa-act="aiWave">模拟一波 AI 自由市场签约</button>' : ''}
        </div>
      </div>
    </div>

    ${negos.length ? `
      <div class="card" style="margin-bottom:14px">
        <h3>正在进行的自由球员竞价谈判（${negos.length}）</h3>
        ${negos.map((n) => {
          const p = state.players.find((x) => x.id === n.pid);
          if (!p) return '';
          const outbid = n.rival && n.rival.salary > n.salary;
          return `
            <div class="slotcard ${outbid ? 'active' : ''}">
              <div class="small">
                <b>${esc(pName(p))}</b>（${ovrSpan(p.ovr)}）· 我方报价 <b class="mono">${fmtM(n.salary)} × ${n.years} 年</b>
                ${n.rival ? ` · 对手 ${esc(tShort(n.rival.team))} 出价 <b class="mono" style="color:${outbid ? 'var(--loss)' : 'var(--win)'}">${fmtM(n.rival.salary)}</b>` : ' · 暂无竞争对手'}
                <span class="tiny muted">（截止 ${esc(n.expires)}）</span>
              </div>
              <div class="row">
                <button class="btn primary sm" data-raise="${esc(n.pid)}" data-amt="${Math.round(Math.max(n.salary, n.rival ? n.rival.salary : n.salary) * 1.08)}">加价 +8%</button>
                <button class="btn danger sm" data-withdraw="${esc(n.pid)}">撤回</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    ` : ''}

    <div class="card">
      <h3>
        <span>自由球员市场（${fas.length} 人）</span>
        <div class="tabs" style="margin-bottom:0">
          ${['ALL', 'PG', 'SG', 'SF', 'PF', 'C'].map((pos) =>
            `<button class="${posFilter === pos ? 'on' : ''}" data-fa-pos="${pos}">${pos === 'ALL' ? '全部' : pos}</button>`
          ).join('')}
        </div>
      </h3>
      <div class="table-wrap" style="max-height:540px;overflow:auto">
        <table>
          <thead>
            <tr><th>球员</th><th>位置</th><th class="num">年龄</th><th class="num">能力/潜</th><th class="num">心理要价</th><th>标签</th><th>操作</th></tr>
          </thead>
          <tbody>
            ${fas.slice(0, 60).map((p) => {
              const ask = FA.askingPrice(p);
              const isBird = p.birdTeam === uid;
              const nego = FA.negoFor(state, p.id);
              return `
                <tr>
                  <td class="click" data-open-p="${esc(p.id)}"><b>${esc(pName(p))}</b></td>
                  <td><span class="pos">${esc(p.pos)}</span></td>
                  <td class="num mono">${p.age}</td>
                  <td class="num">${ovrSpan(p.ovr)} <span class="muted">/${p.pot}</span></td>
                  <td class="num mono">${fmtM(ask)}</td>
                  <td>
                    ${isBird ? '<span class="pill g">我队鸟权</span>' : ''}
                    ${p.buyoutFrom ? `<span class="pill o">${esc(tShort(p.buyoutFrom))}买断</span>` : ''}
                    ${nego ? '<span class="pill b">谈判中</span>' : ''}
                  </td>
                  <td class="right">
                    <div class="row" style="justify-content:flex-end;gap:4px">
                      <button class="btn sm primary" ${isPlayoffs || nego ? 'disabled' : ''} data-bid-p="${esc(p.id)}" data-ask="${ask}">报价谈判</button>
                      <button class="btn sm" ${isPlayoffs ? 'disabled' : ''} data-sign-now="${esc(p.id)}" data-ask="${ask}">${isBird ? '鸟权直签' : '按要价直签'}</button>
                    </div>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  root.onclick = (e) => {
    const pf = e.target.closest('[data-fa-pos]');
    if (pf) { posFilter = pf.dataset.faPos; renderFAView(ctx, root); return; }
    const pl = e.target.closest('[data-open-p]');
    if (pl) { showPlayerModal(ctx, pl.dataset.openP); return; }

    const act = e.target.closest('[data-fa-act]');
    if (act && act.dataset.faAct === 'aiWave') {
      FA.aiFreeAgency(state);
      toast('AI 球队已完成一轮自由市场签约');
      refresh();
      return;
    }

    const bid = e.target.closest('[data-bid-p]');
    if (bid) {
      const ask = Number(bid.dataset.ask);
      const r = FA.openNegotiation(state, bid.dataset.bidP, ask, 3);
      toast(r.ok ? '已发起竞价谈判，推进 3 天后结算！' : r.msg, 3500);
      refresh();
      return;
    }

    const sign = e.target.closest('[data-sign-now]');
    if (sign) {
      const ask = Number(sign.dataset.ask);
      const r = FA.signPlayer(state, sign.dataset.signNow, uid, ask, 2);
      toast(r.ok ? '签约成功！' : r.msg, 3500);
      refresh();
      return;
    }

    const raise = e.target.closest('[data-raise]');
    if (raise) {
      const r = FA.raiseOffer(state, raise.dataset.raise, Number(raise.dataset.amt));
      toast(r.ok ? '已提高报价！' : r.msg);
      refresh();
      return;
    }

    const wd = e.target.closest('[data-withdraw]');
    if (wd) {
      FA.withdrawOffer(state, wd.dataset.withdraw);
      toast('已撤回报价');
      refresh();
    }
  };
}
