/* Roster, rotation minutes, tactics, personality/morale, and locker room mediation view. */
import { esc, pName, ovrSpan, fmtM, ppgOf, rpgOf, apgOf, toast } from './dom.js';
import { rosterOf, rotation, expectedMinutes, bestFive } from '../engine/core.js';
import { Condition } from '../engine/condition.js';
import { Injury } from '../engine/injury.js';
import { Staff } from '../engine/staff.js';
import { Profile } from '../engine/profile.js';
import { showPlayerModal } from './player-modal.js';

export function renderRoster(ctx, root) {
  const { state, refresh } = ctx;
  const uid = state.userTeam;
  const team = state.teams[uid];
  const roster = rosterOf(uid, state.players).sort((a, b) => b.ovr - a.ovr);
  const autoMins = rotation(roster, team.tactics, { manual: team.rotation });
  const prof = Condition.roomProfile(roster);
  const frictions = Condition.activeFrictions(state, uid);
  const coach = team.coach;
  const sys = Staff.systemOf(coach);
  const t = team.tactics || { pace: 0, threeBias: 0, isoBias: 0 };
  const startFive = bestFive([...autoMins.keys()], (p) => (autoMins.get(p) || 0) * 0.02);
  const spacing = Profile.computeSpacing(startFive);

  root.innerHTML = `
    <div class="splitcol" style="margin-bottom:14px">
      <div class="card">
        <h3>战术微调 & 主教练体系</h3>
        <div class="small" style="margin-bottom:10px">
          主教练：<b>${coach ? esc(coach.name) : '空缺'}</b>
          ${sys ? `<span class="pill b">${esc(sys.name)}</span> <span class="muted">${esc(sys.short)}</span>` : ''}
        </div>
        <div class="row wrap small" style="margin-bottom:10px;gap:8px">
          <span>首发空间评级：<span class="pill ${esc(spacing.pill)}">${esc(spacing.label)}</span></span>
          <span class="tiny muted">空间点 ${spacing.spacers} · 非空间点 ${spacing.nonShooters} · 篮下加成 ${spacing.rimMul >= 1 ? `+${((spacing.rimMul - 1) * 100).toFixed(1)}%` : `${((spacing.rimMul - 1) * 100).toFixed(1)}%`}</span>
        </div>
        <div class="grid" style="grid-template-columns:repeat(3,1fr);gap:10px">
          <label class="small">节奏 Pace (<b class="mono">${(t.pace || 0).toFixed(1)}</b>)
            <input type="range" min="-0.4" max="0.4" step="0.1" value="${t.pace || 0}" data-tac="pace" style="width:100%" />
          </label>
          <label class="small">三分倾向 (<b class="mono">${(t.threeBias || 0).toFixed(1)}</b>)
            <input type="range" min="-0.6" max="0.6" step="0.1" value="${t.threeBias || 0}" data-tac="threeBias" style="width:100%" />
          </label>
          <label class="small">单打倾向 (<b class="mono">${(t.isoBias || 0).toFixed(1)}</b>)
            <input type="range" min="-0.5" max="0.5" step="0.1" value="${t.isoBias || 0}" data-tac="isoBias" style="width:100%" />
          </label>
        </div>
      </div>

      <div class="card">
        <h3>更衣室与化学反应（${team.chemistry}）</h3>
        <div class="row wrap small" style="gap:10px;margin-bottom:8px">
          <span>氛围：<b>${esc(prof.mood)}</b></span>
          <span>👑 领袖 ${prof.leaders.length}</span>
          <span>🤝 润滑剂 ${prof.glues.length}</span>
          <span>⚡ 刺头 ${prof.divas.length}</span>
        </div>
        ${frictions.length ? `
          <div class="row wrap between" style="padding:8px 10px;background:#ff547018;border-radius:9px;border:1px solid #ff547044">
            <span class="small" style="color:var(--loss)">摩擦：${frictions.map((f) => `${esc(pName(f.a))} ↔ ${esc(pName(f.b))}`).join('；')}</span>
            <button class="btn ok sm" data-mediate="${esc(frictions[0].a.id)}">🤝 组织调解会谈</button>
          </div>
        ` : '<div class="small muted">更衣室目前没有活跃冲突，点击任意球员可私下谈话或安排轮休。</div>'}
      </div>
    </div>

    <div class="card">
      <h3>
        <span>球队大名单（${roster.length} / 15 人 · 点击球员查看 2K 详情与谈话）</span>
        <button class="btn sm ghost" data-reset-rot="1">恢复自动轮换</button>
      </h3>
      <div style="overflow:auto">
        <table>
          <thead>
            <tr>
              <th>球员</th><th>位置</th><th class="num">年龄</th><th class="num">能力/潜</th>
              <th>进攻标签 / 倾向(篮·中·三)</th><th>性格</th><th class="num">场均得分/板/助</th><th class="num">士气/疲劳</th>
              <th class="num">年薪/年限</th><th class="num">计划分钟</th><th>状态</th>
            </tr>
          </thead>
          <tbody>
            ${roster.map((p) => {
              const tr = Condition.traitOf(p);
              const role = Profile.roleInfoOf(p);
              const td = p.tendency || { rim: 34, mid: 22, three: 44 };
              const inj = Injury.label(p);
              const planned = team.rotation && team.rotation[p.id] != null ? team.rotation[p.id] : Math.round(autoMins.get(p) || 0);
              const expM = expectedMinutes(p, roster);
              return `
                <tr class="click" data-open-p="${esc(p.id)}">
                  <td><b>${esc(pName(p))}</b>${p.frictionWith ? ' <span class="pill r">摩擦</span>' : ''}${p.tradeRequest ? ' <span class="pill r">申请交易</span>' : ''}</td>
                  <td><span class="pos">${esc(p.pos)}</span></td>
                  <td class="num mono">${p.age}</td>
                  <td class="num">${ovrSpan(p.ovr)} <span class="muted">/${p.pot}</span></td>
                  <td>
                    <span class="pill ${esc(role.pill)}" title="${esc(role.desc)}">${esc(role.label)}</span>
                    <div class="tiny mono muted">${td.rim}/${td.mid}/${td.three}</div>
                  </td>
                  <td><span class="pill ${esc(tr.pill)}" title="${esc(tr.desc)}">${tr.icon} ${esc(tr.name)}</span></td>
                  <td class="num mono small">${ppgOf(p)} / ${rpgOf(p)} / ${apgOf(p)}</td>
                  <td class="num mono small">${Condition.moraleScore(p)} / ${Math.round(p.fatigue || 0)}%</td>
                  <td class="num mono small">${fmtM(p.salary)} · ${p.years}年</td>
                  <td class="num" onclick="event.stopPropagation()">
                    <input class="inp mono" style="width:58px;padding:3px 6px;text-align:right" type="number" min="0" max="42" value="${planned}" data-rot-pid="${esc(p.id)}" title="球员预期约 ${expM} 分钟" />
                  </td>
                  <td class="small">${inj ? `<span class="pill r">${esc(inj)}</span>` : p.restNextGame ? '<span class="pill o">下场轮休</span>' : '<span class="pill g">健康</span>'}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  root.oninput = (e) => {
    const tac = e.target.closest('[data-tac]');
    if (tac) {
      team.tactics = team.tactics || {};
      team.tactics[tac.dataset.tac] = Number(tac.value);
      renderRoster(ctx, root);
      return;
    }
    const rot = e.target.closest('[data-rot-pid]');
    if (rot) {
      team.rotation = team.rotation || {};
      team.rotation[rot.dataset.rotPid] = Math.max(0, Math.min(42, Number(rot.value) || 0));
    }
  };

  root.onclick = (e) => {
    const med = e.target.closest('[data-mediate]');
    if (med) {
      const r = Condition.mediateFriction(state, med.dataset.mediate);
      toast(r.msg, 4000);
      refresh();
      return;
    }
    if (e.target.closest('[data-reset-rot]')) {
      team.rotation = {};
      toast('已恢复系统自动轮换');
      refresh();
      return;
    }
    const row = e.target.closest('[data-open-p]');
    if (row) showPlayerModal(ctx, row.dataset.openP);
  };
}
