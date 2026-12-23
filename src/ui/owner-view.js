/* Owner Office View + Pre-Season Direction Modal + Unemployment Interview Hall Modal. */
import { esc, tName, tShort, fmtM, logoImg, openModal, closeModal, toast } from './dom.js';
import { Owner } from '../engine/owner.js';
import { CAP, payrollOf, rosterOf } from '../engine/core.js';

function trustBarClass(trust) {
  if (trust >= 65) return 'trust-hi';
  if (trust >= 35) return 'trust-mid';
  return 'trust-lo';
}

export function showDirectionModal(ctx) {
  const { state, refresh } = ctx;
  const brief = Owner.getOpeningBrief(state);
  const o = brief.owner;

  const html = `
    <div class="row" style="gap:12px;margin-bottom:10px">
      ${logoImg(state.userTeam, 48)}
      <div>
        <h2 style="margin:0">开季老板定调会谈 · ${esc(brief.teamName)}</h2>
        <div class="small muted">老板：<b>${esc(o.name)}</b> <span class="pill ${o.archetype === 'winNow' ? 'r' : o.archetype === 'rebuilder' ? 'g' : 'b'}">${esc(o.archetypeLabel)}</span> · ${esc(o.market)}</div>
      </div>
    </div>
    <div class="card" style="padding:12px;margin-bottom:10px;background:#0d1421">
      <div class="small">${esc(o.desc)}</div>
      <div class="row wrap small muted" style="margin-top:8px;gap:16px">
        <span>先发均分：<b class="mono">${brief.avg5}</b></span>
        <span>当前总薪资：<b class="mono">${fmtM(brief.payroll)}</b></span>
        <span>未来3年首轮：<b class="mono">${brief.firsts}</b> 枚</span>
        <span>U23 潜力股：<b class="mono">${brief.u23Count}</b> 人</span>
      </div>
    </div>
    <div class="small" style="margin-bottom:4px">请选择本赛季球队战略方向（老板倾向：<b style="color:var(--win)">${esc(Owner.DIRECTION_META[brief.recommended].label)}</b>）：</div>
    <div class="dirgrid">
      ${brief.options.map((opt) => `
        <div class="dircard ${opt.recommended ? 'rec' : opt.opposed ? 'opp' : ''}" data-pick-dir="${esc(opt.id)}">
          <div class="row between">
            <b>${esc(opt.label)}</b>
            ${opt.recommended ? '<span class="pill g">老板推荐</span>' : opt.opposed ? '<span class="pill r">逆老板意愿</span>' : '<span class="pill b">折中方案</span>'}
          </div>
          <div class="small muted">${esc(opt.desc)}</div>
          <div class="tiny" style="color:#b8c7dc">目标：${esc(opt.goalLabel)}</div>
          <div class="tiny muted">薪资红线：<b class="mono">${fmtM(opt.capLimit)}</b></div>
          <div class="tiny" style="color:${opt.opposed ? 'var(--loss)' : 'var(--win)'}">${esc(opt.note)}</div>
          <button class="btn ${opt.recommended ? 'primary' : ''} sm" style="margin-top:auto">确定：${esc(opt.label)}</button>
        </div>
      `).join('')}
    </div>
  `;

  openModal(html, { lock: true });
  const box = document.querySelector('#modal .box');
  if (!box) return;
  box.addEventListener('click', (e) => {
    const card = e.target.closest('[data-pick-dir]');
    if (!card) return;
    const dir = card.dataset.pickDir;
    const r = Owner.commitDirection(state, dir);
    closeModal(true);
    toast(r.note, 4500);
    refresh();
  });
}

export function showInterviewHallModal(ctx) {
  const { state, refresh, goTab } = ctx;
  const o = state.owner;
  if (!o || !o.fired) return;
  const offers = o.jobOffers && o.jobOffers.length ? o.jobOffers : Owner.generateJobOffers(state, state.userTeam);
  o.jobOffers = offers;

  const html = `
    <h2 style="margin-bottom:6px">🏢 失业面试大厅 · 重启总经理生涯</h2>
    <div class="small muted" style="margin-bottom:10px">
      你已被 <b>${esc(tName(state.userTeam))}</b> 解雇，但你的 GM 履历（${state.gm.seasons} 季 · ${state.gm.careerWins} 胜 ${state.gm.careerLosses} 负 · ${state.gm.titles} 冠 · 声望 ${state.gm.reputation}）完整保留。
      以下 ${offers.length} 支球队正虚位以待，选择新东家即可立即接手并进入该队休赛期！
    </div>
    <div class="offergrid">
      ${offers.map((job) => `
        <div class="jobcard">
          <div class="row" style="gap:10px">
            ${logoImg(job.team, 40)}
            <div>
              <b>${esc(job.teamName)}</b>
              <div class="tiny muted">上季 ${job.wins}-${job.losses} · ${esc(job.market)}</div>
            </div>
          </div>
          <div class="row wrap tiny">
            <span class="pill ${job.archetype === 'winNow' ? 'r' : job.archetype === 'rebuilder' ? 'g' : 'b'}">${esc(job.archetypeLabel)}</span>
            <span class="pill">老板：${esc(job.ownerName)}</span>
          </div>
          <div class="small" style="line-height:1.6">
            <div>核心阵容：${esc(job.stars.join('、') || '重建班底')}</div>
            <div>薪资空间：<b class="mono">${job.capSpace >= 0 ? `+${fmtM(job.capSpace)}` : `超帽 ${fmtM(-job.capSpace)}`}</b></div>
            <div>未来首轮：<b class="mono">${job.firsts}</b> 枚 · 建议方向：<b>${esc(Owner.DIRECTION_META[job.recommendedDirection]?.label || '季后赛')}</b></div>
          </div>
          <button class="btn primary sm" data-accept-job="${esc(job.team)}" style="margin-top:auto">接受邀请，入主${esc(tShort(job.team))}</button>
        </div>
      `).join('')}
    </div>
  `;

  openModal(html, { lock: true });
  const box = document.querySelector('#modal .box');
  if (!box) return;
  box.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-accept-job]');
    if (!btn) return;
    const team = btn.dataset.acceptJob;
    const r = Owner.acceptJobOffer(state, team);
    if (!r.ok) { toast(r.msg); return; }
    closeModal(true);
    toast(`欢迎入主 ${tName(team)}！你可以直接开始新东家的休赛期操盘。`, 4500);
    goTab('dashboard');
    refresh();
  });
}

export function renderOwnerView(ctx, root) {
  const { state } = ctx;
  const o = state.owner || Owner.createOwnerForTeam(state, state.userTeam, 70);
  const payroll = payrollOf(state.userTeam, state.players, state);
  const overCap = payroll > o.capLimit;
  const rs = rosterOf(state.userTeam, state.players);
  const u23 = rs.filter((p) => p.age <= 23 && (p.pot || p.ovr) >= 82);
  const dirInfo = Owner.DIRECTION_META[o.direction] || Owner.DIRECTION_META.playoffs;

  root.innerHTML = `
    <div class="grid" style="grid-template-columns:1.1fr 1fr">
      <div class="card">
        <h3>老板办公室 · ${esc(tName(state.userTeam))}</h3>
        <div class="row between wrap" style="margin-bottom:12px">
          <div class="row">
            ${logoImg(state.userTeam, 48)}
            <div>
              <div style="font-size:18px;font-weight:800">${esc(o.name)}</div>
              <div class="row wrap small muted">
                <span class="pill ${o.archetype === 'winNow' ? 'r' : o.archetype === 'rebuilder' ? 'g' : 'b'}">${esc(o.archetypeLabel)}</span>
                <span>${esc(o.market)}</span>
                <span>耐心度：${o.patience}</span>
              </div>
            </div>
          </div>
          ${o.fired ? '<button class="btn primary" data-open-interview="1">打开失业面试大厅</button>' : ''}
          ${!o.fired && o.pendingDirection ? '<button class="btn primary" data-open-dir="1">进行开季定调会谈</button>' : ''}
        </div>
        <div class="small muted" style="margin-bottom:14px">${esc(o.desc)}</div>

        <div style="margin-bottom:14px">
          <div class="row between small">
            <span>帅位信任度（&lt; 20 将面临解雇风险）</span>
            <b class="mono" style="font-size:18px;color:${o.trust >= 65 ? 'var(--win)' : o.trust >= 35 ? 'var(--gold)' : 'var(--loss)'}">${o.trust} / 100</b>
          </div>
          <div class="trustbar"><i class="${trustBarClass(o.trust)}" style="width:${o.trust}%"></i></div>
        </div>

        <div class="splitcol">
          <div class="card" style="padding:12px;background:#0d1421">
            <h3>本季定调与目标</h3>
            <div style="font-weight:700;margin-bottom:4px">${esc(dirInfo.label)}</div>
            <div class="small muted">${esc(o.seasonGoal ? o.seasonGoal.label : dirInfo.short)}</div>
            <div class="tiny muted" style="margin-top:6px">薪资红线：<b class="mono" style="color:${overCap ? 'var(--loss)' : 'var(--win)'}">${fmtM(o.capLimit)}</b>（当前 ${fmtM(payroll)}）</div>
          </div>
          <div class="card" style="padding:12px;background:#0d1421">
            <h3>重伤豁免监测</h3>
            <div class="big">${o.starGamesMissed || 0} <span class="small muted">场</span></div>
            <div class="tiny muted">队内 OVR 前二核心重伤累计缺阵达 <b>25 场</b>，季末未达标扣分减半。</div>
            ${u23.length ? `<div class="tiny muted" style="margin-top:6px">重点 U23 培养名单：${u23.slice(0, 3).map((p) => esc(p.name)).join('、')}</div>` : ''}
          </div>
        </div>
      </div>

      <div class="card">
        <h3>月度考核简报 & GM 声望</h3>
        <div class="row wrap small" style="margin-bottom:12px;gap:14px">
          <span>总经理：<b>${esc(state.gm.name)}</b></span>
          <span>生涯战绩：<b class="mono">${state.gm.careerWins}-${state.gm.careerLosses}</b></span>
          <span>总冠军：<b class="mono">${state.gm.titles}</b></span>
          <span>联盟声望：<b class="mono">${state.gm.reputation}</b></span>
        </div>
        ${(o.monthlyReports || []).length ? `
          <div class="feedlist scroll">
            ${o.monthlyReports.slice().reverse().map((r) => `
              <div class="newsitem owner">
                <div class="hd">
                  <span>${esc(r.month)} 月度简报（战绩 ${esc(r.record)}，预计 ${r.projWins} 胜）</span>
                  <span class="pill ${r.delta >= 0 ? 'g' : 'r'}">${r.delta >= 0 ? `+${r.delta}` : r.delta} → 信任 ${r.trust}</span>
                </div>
                <div class="bd">${esc(r.summary)}</div>
              </div>
            `).join('')}
          </div>
        ` : '<div class="empty">常规赛每月 1 号将收到老板月度考核简报。</div>'}
      </div>
    </div>

    ${o.lastVerdict ? `
      <div class="card" style="margin-top:14px">
        <h3>上季末老板总评（${o.lastVerdict.season - 1}-${String(o.lastVerdict.season).slice(2)}）</h3>
        <div style="font-weight:700;margin-bottom:6px">${esc(o.lastVerdict.verdictText)}</div>
        <div class="small muted">${(o.lastVerdict.notes || []).map((n) => `• ${esc(n)}`).join('<br/>')}</div>
      </div>
    ` : ''}
  `;

  root.onclick = (e) => {
    if (e.target.closest('[data-open-interview]')) showInterviewHallModal(ctx);
    if (e.target.closest('[data-open-dir]')) showDirectionModal(ctx);
  };
}
