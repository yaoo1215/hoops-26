/* Roster, quick rotation presets/sliders (auto-240), tactics, spacing rating, and locker room mediation. */
import { esc, pName, ovrSpan, fmtM, ppgOf, rpgOf, apgOf, toast } from './dom.js';
import { rosterOf, rotation, expectedMinutes, bestFive, clamp } from '../engine/core.js';
import { Condition } from '../engine/condition.js';
import { Injury } from '../engine/injury.js';
import { Staff } from '../engine/staff.js';
import { Profile } from '../engine/profile.js';
import { showPlayerModal } from './player-modal.js';

function applyPreset(team, roster, mode) {
  const healthy = roster.filter((p) => !Injury.isOut(p));
  const rot = {};
  if (mode === 'auto') {
    team.rotation = {};
    return '已恢复系统自动轮换';
  }
  if (mode === 'playoff8') {
    const sorted = healthy.slice().sort((a, b) => b.ovr - a.ovr);
    const curve = [38, 36, 35, 33, 32, 24, 22, 20];
    sorted.forEach((p, i) => { rot[p.id] = curve[i] || 0; });
    team.rotation = rot;
    return '已应用「季后赛 8 人死操」（总计 240 分钟）';
  }
  if (mode === 'balanced9') {
    const sorted = healthy.slice().sort((a, b) => b.ovr - a.ovr);
    const curve = [34, 33, 31, 30, 28, 24, 22, 20, 18];
    sorted.forEach((p, i) => { rot[p.id] = curve[i] || 0; });
    team.rotation = rot;
    return '已应用「常规 9 人均衡」（总计 240 分钟）';
  }
  if (mode === 'youth') {
    // Prioritize U23 high-potential prospects + top veterans
    const score = (p) => p.ovr + (p.age <= 23 && (p.pot || p.ovr) >= 80 ? 12 : 0) + (p.age <= 21 ? 5 : 0);
    const sorted = healthy.slice().sort((a, b) => score(b) - score(a));
    const curve = [34, 32, 30, 29, 27, 24, 22, 20, 14, 8];
    sorted.forEach((p, i) => { rot[p.id] = curve[i] || 0; });
    team.rotation = rot;
    return '已应用「练新人轮换」（U23 潜力股优先获得主力时间）';
  }
  return '';
}

function normalizeTo240(team, roster) {
  const cur = roster.map((p) => ({ id: p.id, m: Math.max(0, Number(team.rotation?.[p.id] ?? 0)) }));
  const sum = cur.reduce((a, x) => a + x.m, 0);
  if (sum <= 0) return;
  const out = {};
  let total = 0;
  const active = cur.filter((x) => x.m > 0);
  active.forEach((x) => {
    const v = clamp(Math.round((x.m / sum) * 240), 0, 42);
    out[x.id] = v;
    total += v;
  });
  // Fix rounding drift on highest-minute player
  if (active.length && total !== 240) {
    active.sort((a, b) => (out[b.id] || 0) - (out[a.id] || 0));
    out[active[0].id] = clamp((out[active[0].id] || 0) + (240 - total), 0, 42);
  }
  cur.forEach((x) => { if (out[x.id] == null) out[x.id] = 0; });
  team.rotation = out;
}

export function renderRoster(ctx, root) {
  const { state, refresh, goTab } = ctx;
  const uid = state.userTeam;
  const team = state.teams[uid];
  const roster = rosterOf(uid, state.players).sort((a, b) => b.ovr - a.ovr);
  const autoMins = rotation(roster, team.tactics, { manual: team.rotation });
  const hasManual = Object.values(team.rotation || {}).some((v) => v > 0);
  const getPlan = (p) => (hasManual ? Math.round(team.rotation[p.id] || 0) : Math.round(autoMins.get(p) || 0));
  const totalPlan = roster.reduce((a, p) => a + getPlan(p), 0);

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
        <h3>
          <span>战术微调 & 主教练体系</span>
          <button class="btn sm info" data-go-staff="1">更换主教练 / 雇佣球探 →</button>
        </h3>
        <div class="small" style="margin-bottom:8px">
          主教练：<b>${coach ? esc(coach.name) : '空缺（请前往制服组聘请）'}</b>
          ${sys ? `<span class="pill b">${esc(sys.name)}</span> <span class="muted">${esc(sys.short)}</span>` : ''}
        </div>
        <div class="row wrap small" style="margin-bottom:10px;gap:8px">
          <span>首发空间评级：<span class="pill ${esc(spacing.pill)}">${esc(spacing.label)}</span></span>
          <span class="tiny muted">空间点 ${spacing.spacers} · 非空间点 ${spacing.nonShooters} · 篮下加成 ${spacing.rimMul >= 1 ? `+${((spacing.rimMul - 1) * 100).toFixed(1)}%` : `${((spacing.rimMul - 1) * 100).toFixed(1)}%`}</span>
        </div>
        <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px">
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
        ` : '<div class="small muted">更衣室目前没有活跃冲突，点击任意球员可私下谈话、安抚或安排轮休。</div>'}
      </div>
    </div>

    <div class="card">
      <div class="row between wrap" style="gap:10px;margin-bottom:12px">
        <div class="row wrap" style="gap:8px">
          <h3 style="margin:0">轮换与上场时间（${roster.length}/15 人）</h3>
          <span class="pill ${totalPlan === 240 ? 'g' : 'o'}" id="rotTotalPill">计划总计 ${totalPlan} / 240 分钟</span>
          <button class="btn sm ok ${totalPlan === 240 ? 'hidden' : ''}" id="btnNorm240" data-norm-240="1">自动配平到 240 分</button>
        </div>
        <div class="row wrap" style="gap:6px">
          <button class="btn sm" data-preset="playoff8">🏆 8人死操</button>
          <button class="btn sm" data-preset="balanced9">⚖️ 9人均衡</button>
          <button class="btn sm" data-preset="youth">🌱 练新人</button>
          <button class="btn sm ghost" data-preset="auto">🔄 自动轮换</button>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>球员</th><th>位置</th><th class="num">能力/潜</th>
              <th>进攻标签 / 篮·中·三</th><th>性格</th><th class="num">分/板/助</th><th class="num">士气/疲劳</th>
              <th style="min-width:190px">出场分钟（拖动或点 +/-）</th><th>状态</th>
            </tr>
          </thead>
          <tbody>
            ${roster.map((p) => {
              const tr = Condition.traitOf(p);
              const role = Profile.roleInfoOf(p);
              const td = p.tendency || { rim: 34, mid: 22, three: 44 };
              const inj = Injury.label(p);
              const planned = getPlan(p);
              const expM = expectedMinutes(p, roster);
              return `
                <tr class="click" data-open-p="${esc(p.id)}">
                  <td>
                    <b>${esc(pName(p))}</b> <span class="tiny muted">${p.age}岁</span>
                    ${p.frictionWith ? ' <span class="pill r">摩擦</span>' : ''}${p.tradeRequest ? ' <span class="pill r">申请交易</span>' : ''}
                    <div class="tiny mono muted">${fmtM(p.salary)} · ${p.years}年</div>
                  </td>
                  <td><span class="pos">${esc(p.pos)}</span></td>
                  <td class="num">${ovrSpan(p.ovr)} <span class="muted">/${p.pot}</span></td>
                  <td>
                    <span class="pill ${esc(role.pill)}" title="${esc(role.desc)}">${esc(role.label)}</span>
                    <div class="tiny mono muted">${td.rim}/${td.mid}/${td.three}</div>
                  </td>
                  <td><span class="pill ${esc(tr.pill)}" title="${esc(tr.desc)}">${tr.icon} ${esc(tr.name)}</span></td>
                  <td class="num mono small">${ppgOf(p)}/${rpgOf(p)}/${apgOf(p)}</td>
                  <td class="num mono small">${Condition.moraleScore(p)} / ${Math.round(p.fatigue || 0)}%</td>
                  <td data-no-modal="1">
                    <div class="row" style="gap:5px">
                      <button class="btn sm ghost" style="padding:2px 6px" data-step-min="${esc(p.id)}" data-delta="-2">-2</button>
                      <input type="range" min="0" max="42" step="1" value="${planned}" data-rot-slider="${esc(p.id)}" style="flex:1;min-width:74px" title="预期约 ${expM} 分钟" />
                      <button class="btn sm ghost" style="padding:2px 6px" data-step-min="${esc(p.id)}" data-delta="2">+2</button>
                      <b class="mono" style="width:26px;text-align:right" data-rot-val="${esc(p.id)}">${planned}</b>
                    </div>
                  </td>
                  <td class="small">${inj ? `<span class="pill r">${esc(inj)}</span>` : p.restNextGame ? '<span class="pill o">轮休</span>' : '<span class="pill g">健康</span>'}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  const ensureManualSeed = () => {
    if (!Object.values(team.rotation || {}).some((v) => v > 0)) {
      team.rotation = {};
      roster.forEach((p) => { team.rotation[p.id] = Math.round(autoMins.get(p) || 0); });
    }
  };

  const syncTotalBadge = () => {
    const tot = roster.reduce((a, p) => a + Math.round(team.rotation?.[p.id] || 0), 0);
    const pill = root.querySelector('#rotTotalPill');
    if (pill) {
      pill.textContent = `计划总计 ${tot} / 240 分钟`;
      pill.className = `pill ${tot === 240 ? 'g' : 'o'}`;
    }
    const normBtn = root.querySelector('#btnNorm240');
    if (normBtn) normBtn.classList.toggle('hidden', tot === 240);
    ctx.scheduleAutoSave(false);
  };

  root.oninput = (e) => {
    const tac = e.target.closest('[data-tac]');
    if (tac) {
      team.tactics = team.tactics || {};
      team.tactics[tac.dataset.tac] = Number(tac.value);
      renderRoster(ctx, root);
      ctx.scheduleAutoSave(false);
      return;
    }
    const sl = e.target.closest('[data-rot-slider]');
    if (sl) {
      ensureManualSeed();
      const pid = sl.dataset.rotSlider;
      const val = clamp(Number(sl.value) || 0, 0, 42);
      team.rotation[pid] = val;
      const lbl = root.querySelector(`[data-rot-val="${pid}"]`);
      if (lbl) lbl.textContent = String(val);
      syncTotalBadge();
    }
  };

  root.onclick = (e) => {
    if (e.target.closest('[data-go-staff]')) { goTab('staff'); return; }
    const pre = e.target.closest('[data-preset]');
    if (pre) {
      const msg = applyPreset(team, roster, pre.dataset.preset);
      toast(msg);
      refresh();
      return;
    }
    if (e.target.closest('[data-norm-240]')) {
      ensureManualSeed();
      normalizeTo240(team, roster);
      toast('已自动按比例配平至 240 分钟');
      refresh();
      return;
    }
    const step = e.target.closest('[data-step-min]');
    if (step) {
      ensureManualSeed();
      const pid = step.dataset.stepMin;
      const delta = Number(step.dataset.delta) || 0;
      const val = clamp((team.rotation[pid] || 0) + delta, 0, 42);
      team.rotation[pid] = val;
      const sl = root.querySelector(`[data-rot-slider="${pid}"]`);
      if (sl) sl.value = String(val);
      const lbl = root.querySelector(`[data-rot-val="${pid}"]`);
      if (lbl) lbl.textContent = String(val);
      syncTotalBadge();
      return;
    }
    const med = e.target.closest('[data-mediate]');
    if (med) {
      const r = Condition.mediateFriction(state, med.dataset.mediate);
      toast(r.msg, 4000);
      refresh();
      return;
    }
    if (e.target.closest('[data-no-modal]')) return;
    const row = e.target.closest('[data-open-p]');
    if (row) showPlayerModal(ctx, row.dataset.openP);
  };
}
