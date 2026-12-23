/* League Feed: Headlines, Trade Rumors, Graded AI Trades, and League-Wide Trade Block
   with 1-click "Hijack Offer ->" jump to Trade Builder. */
import { esc, pName, tShort, tName, ovrSpan, fmtM, logoImg } from './dom.js';
import { AILeague } from '../engine/ai-league.js';
import { Trade } from '../engine/trade.js';
import { showPlayerModal } from './player-modal.js';

let feedFilter = 'all';

export function renderLeagueFeed(ctx, root) {
  const { state, jumpHijack } = ctx;
  const news = state.news || [];
  const filtered = feedFilter === 'all' ? news : news.filter((n) => n.kind === feedFilter);
  const blockRows = AILeague.listTradeBlock(state).filter((x) => x.team !== state.userTeam);
  const blocked = Trade.tradeBlocked(state);

  const kindLabel = {
    trade: ['交易官宣', 'b'],
    rumor: ['流言板', 'gold'],
    block: ['货架动态', 'o'],
    demand: ['离队申请', 'r'],
    owner: ['管理层', 'g'],
  };

  root.innerHTML = `
    <div class="splitcol">
      <div class="card">
        <h3>
          <span>联盟头条与交易流言板</span>
          <span class="pill b">本季 AI 交易 ${state.aiTradesThisSeason || 0} 笔</span>
        </h3>
        <div class="tabs">
          ${[['all', '全部'], ['trade', '官宣交易'], ['rumor', '交易流言'], ['block', '货架动态'], ['demand', '球星逼宫'], ['owner', '老板人事']].map(([k, l]) =>
            `<button class="${feedFilter === k ? 'on' : ''}" data-feed-tab="${k}">${l}</button>`
          ).join('')}
        </div>
        <div class="feedlist" style="max-height:560px;overflow:auto">
          ${filtered.length ? filtered.slice(0, 40).map((n) => {
            const [kl, kp] = kindLabel[n.kind] || ['动态', ''];
            const targetP = n.playerId ? state.players.find((x) => x.id === n.playerId && x.team && x.team !== state.userTeam && !x.retired) : null;
            const canHijack = !blocked && targetP && ['rumor', 'block', 'demand'].includes(n.kind);
            return `
              <div class="newsitem ${esc(n.kind)}">
                <div class="hd">
                  <span>${esc(n.headline)}</span>
                  <div class="row" style="gap:6px">
                    ${n.grade ? `<span class="pill b">${esc(n.grade)}</span>` : ''}
                    <span class="pill ${kp}">${kl}</span>
                  </div>
                </div>
                <div class="bd">${esc(n.body)}</div>
                <div class="row between tiny muted">
                  <span class="mono">${esc(n.date)}</span>
                  <div class="row">
                    ${targetP ? `<button class="btn sm ghost" data-open-player="${esc(targetP.id)}">查看球员</button>` : ''}
                    ${canHijack ? `<button class="btn sm primary" data-hijack-team="${esc(targetP.team)}" data-hijack-pid="${esc(targetP.id)}">去报价截胡 →</button>` : ''}
                  </div>
                </div>
              </div>
            `;
          }).join('') : '<div class="empty">推进赛季即可收到全联盟交易流言、货架更新与 AI 互交易头条。</div>'}
        </div>
      </div>

      <div class="card">
        <h3>
          <span>全联盟交易货架（可一键截胡）</span>
          <span class="tiny muted">${blockRows.length} 人在售</span>
        </h3>
        <div style="max-height:600px;overflow:auto">
          ${blockRows.length ? `
            <table>
              <thead><tr><th>球员</th><th>球队</th><th class="num">能力/潜</th><th class="num">薪资</th><th></th></tr></thead>
              <tbody>
                ${blockRows.slice(0, 36).map(({ team, mode, player: p }) => {
                  const ml = AILeague.MODE_LABEL[mode] || { label: '调整', pill: '' };
                  return `
                    <tr>
                      <td class="click" data-open-player="${esc(p.id)}">
                        <b>${esc(pName(p))}</b> <span class="pos">${esc(p.pos)}</span>
                        <div class="tiny muted">${p.age} 岁${p.tradeRequest ? ' · <span style="color:var(--loss)">申请离队</span>' : ''}</div>
                      </td>
                      <td>
                        <div class="row" style="gap:5px">${logoImg(team, 18)}<span>${esc(tShort(team))}</span></div>
                        <span class="pill ${ml.pill}" style="margin-top:2px">${ml.label}</span>
                      </td>
                      <td class="num">${ovrSpan(p.ovr)} <span class="muted">/${p.pot}</span></td>
                      <td class="num mono small">${fmtM(p.salary)}<div class="tiny muted">${p.years} 年</div></td>
                      <td class="right">
                        <button class="btn sm ${blocked ? '' : 'primary'}" ${blocked ? 'disabled' : ''} data-hijack-team="${esc(team)}" data-hijack-pid="${esc(p.id)}">去报价截胡 →</button>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          ` : '<div class="empty">当前暂无其他球队摆上货架。</div>'}
        </div>
      </div>
    </div>

    <div class="card" style="margin-top:14px">
      <h3>30 队战略定位总览</h3>
      <div class="row wrap" style="gap:8px">
        ${Object.values(state.teams).map((t) => {
          const prof = state.aiProfiles && state.aiProfiles[t.abbr];
          const ml = prof && AILeague.MODE_LABEL[prof.mode] ? AILeague.MODE_LABEL[prof.mode] : { label: '评估中', pill: '' };
          return `
            <div class="slotcard" style="margin-top:0;padding:7px 10px;min-width:170px;flex:1">
              <div class="row" style="gap:6px">${logoImg(t.abbr, 20)}<b>${esc(tShort(t.abbr))}</b> <span class="mono tiny muted">${t.wins}-${t.losses}</span></div>
              <span class="pill ${ml.pill}">${ml.label}</span>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;

  root.onclick = (e) => {
    const tab = e.target.closest('[data-feed-tab]');
    if (tab) { feedFilter = tab.dataset.feedTab; renderLeagueFeed(ctx, root); return; }
    const pl = e.target.closest('[data-open-player]');
    if (pl) { showPlayerModal(ctx, pl.dataset.openPlayer); return; }
    const hj = e.target.closest('[data-hijack-team]');
    if (hj) { jumpHijack(hj.dataset.hijackTeam, hj.dataset.hijackPid); }
  };
}
