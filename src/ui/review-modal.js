/* Annual Season Review & 8-Chapter Season Story Modal. */
import { esc, pName, tName, tShort, logoImg, openModal } from './dom.js';

export function showSeasonReviewModal(ctx, review) {
  if (!review) return;
  const sLabel = `${review.season - 1}-${String(review.season).slice(2)}`;
  const aw = review.awards || {};
  const user = review.user || {};
  const story = review.story || [];
  const verdict = review.ownerVerdict;

  const awardRow = (title, obj) => obj
    ? `<div><span class="muted">${title}</span><b>${esc(pName(obj.name))} <span class="tiny muted">${esc(tShort(obj.team))}</span></b></div>`
    : '';

  const html = `
    <div class="row between wrap" style="margin-bottom:12px">
      <div class="row" style="gap:12px">
        ${review.champion ? logoImg(review.champion, 48) : ''}
        <div>
          <h2 style="margin:0">${sLabel} 赛季总结与年度故事</h2>
          <div class="small muted">
            🏆 总冠军：<b>${esc(tName(review.champion))}</b>
            ${review.finals ? `（总决赛 ${esc(tShort(review.finals.a))} ${review.finals.wa}-${review.finals.wb} ${esc(tShort(review.finals.b))}）` : ''}
          </div>
        </div>
      </div>
      <div class="right">
        <div class="tiny muted">${esc(tName(user.team))}</div>
        <div class="mono" style="font-size:18px;font-weight:800">${user.wins ?? 0}-${user.losses ?? 0} · <span style="color:var(--accent)">${esc(user.result || '-')}</span></div>
      </div>
    </div>

    ${verdict ? `
      <div class="card" style="padding:12px;margin-bottom:12px;background:#0d1421;border-color:${verdict.fired ? '#ff547066' : '#37c98b44'}">
        <div class="row between wrap">
          <b>👔 老板赛季终评：${esc(verdict.verdictText)}</b>
          <span class="pill ${verdict.delta >= 0 ? 'g' : 'r'}">信任 ${verdict.trust} (${verdict.delta >= 0 ? `+${verdict.delta}` : verdict.delta})</span>
        </div>
        ${(verdict.notes || []).length ? `<div class="tiny muted" style="margin-top:6px">${verdict.notes.map((n) => `• ${esc(n)}`).join(' &nbsp; ')}</div>` : ''}
      </div>
    ` : ''}

    <div class="splitcol" style="margin-bottom:14px">
      <div class="card" style="padding:12px">
        <h3>个人荣誉</h3>
        <div class="attr" style="grid-template-columns:1fr">
          ${awardRow('常规赛 MVP', aw.mvp)}
          ${awardRow('总决赛 FMVP', aw.fmvp)}
          ${awardRow('最佳防守 DPOY', aw.dpoy)}
          ${awardRow('最佳新秀 ROY', aw.roy)}
          ${awardRow('最快进步 MIP', aw.mip)}
          ${awardRow('最佳第六人 SMOY', aw.smoy)}
        </div>
      </div>

      <div class="card" style="padding:12px">
        <h3>球队主力数据</h3>
        ${(user.roster || []).length ? `
          <table>
            <thead><tr><th>球员</th><th class="num">场次</th><th class="num">分</th><th class="num">板</th><th class="num">助</th></tr></thead>
            <tbody>
              ${user.roster.map((p) => `
                <tr>
                  <td><b>${esc(pName(p.name))}</b></td>
                  <td class="num mono">${p.gp}</td>
                  <td class="num mono">${Number(p.pts || 0).toFixed(1)}</td>
                  <td class="num mono">${Number(p.reb || 0).toFixed(1)}</td>
                  <td class="num mono">${Number(p.ast || 0).toFixed(1)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : '<div class="empty small">无主力统计</div>'}
      </div>
    </div>

    ${(aw.allNBA || []).length ? `
      <div class="card" style="padding:12px;margin-bottom:14px">
        <h3>最佳阵容</h3>
        <div class="small" style="line-height:1.8">
          ${aw.allNBA.map((team, i) => `<div><span class="pill gold">${['一阵', '二阵', '三阵'][i] || ''}</span> ${team.map((p) => `${esc(pName(p.name))}(${esc(tShort(p.team))})`).join(' · ')}</div>`).join('')}
        </div>
      </div>
    ` : ''}

    <div class="card" style="padding:14px;background:#0d1421">
      <h3>📖 ${sLabel} 年度故事</h3>
      ${story.length ? story.map((ch) => `
        <div style="margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid #ffffff08">
          <div class="small" style="color:var(--accent2);font-weight:700;margin-bottom:4px">${esc(ch.head)}</div>
          <div class="small" style="color:#d4e0f0;line-height:1.7">${esc(ch.text)}</div>
        </div>
      `).join('') : '<div class="empty small">暂无年度故事记录。</div>'}
    </div>
  `;

  openModal(html);
}
