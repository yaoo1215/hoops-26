/* Player detail modal: 2K ratings, stats, contract, personality, morale breakdown, talk/mediate/waive/buyout. */
import { esc, pName, tName, ovrSpan, fmtM, openModal, closeModal, toast } from './dom.js';
import { Condition } from '../engine/condition.js';
import { Injury } from '../engine/injury.js';
import { Scout } from '../engine/scout.js';
import { FA } from '../engine/fa.js';
import { Profile } from '../engine/profile.js';
import { rosterOf } from '../engine/core.js';

const ATTR_LABELS = [
  ['ins', '内线终结'], ['mid', '中距离'], ['three', '三分投射'], ['ft', '罚球'],
  ['pass', '传球组织'], ['handle', '控球'], ['oiq', '进攻球商'], ['diq', '防守球商'],
  ['pdef', '外线防守'], ['idef', '内线护框'], ['reb', '篮板'], ['spd', '速度'],
  ['str', '力量'], ['sta', '体能'], ['dur', '耐操度'],
];

export function showPlayerModal(ctx, pid) {
  const { state, refresh } = ctx;
  const p = state.players.find((x) => x.id === pid)
    || (state.draftClass || []).find((x) => x.id === pid);
  if (!p) return;

  const isMine = p.team === state.userTeam;
  const tr = Condition.traitOf(p);
  const injTxt = Injury.label(p);
  const arch = Scout.ARCH[Scout.archetype(p)] || '全能球员';
  Profile.ensureProfile(p);
  const role = Profile.roleInfoOf(p);
  const tend = p.tendency || { rim: 34, mid: 22, three: 44 };
  const g = p.st && p.st.gp ? p.st.gp : 0;
  const pg = (k) => (g ? (p.st[k] / g).toFixed(1) : '0.0');
  const fgPct = p.st && p.st.fga ? `${((p.st.fgm / p.st.fga) * 100).toFixed(1)}%` : '-';
  const tpPct = p.st && p.st.tpa ? `${((p.st.tpm / p.st.tpa) * 100).toFixed(1)}%` : '-';
  const ftPct = p.st && p.st.fta ? `${((p.st.ftm / p.st.fta) * 100).toFixed(1)}%` : '-';
  const roster = p.team ? rosterOf(p.team, state.players) : [];
  const mb = p.team ? Condition.breakdown(p, roster, state.teams[p.team]) : null;
  const talkGate = isMine ? Condition.canTalk(state, p) : { ok: false };
  const canBuyout = isMine && FA.buyoutOpen(state) && p.years > 0;

  const html = `
    <div class="row between wrap" style="margin-bottom:10px">
      <div>
        <h2 style="margin:0">${esc(pName(p))} <span class="muted small">(${esc(p.name)})</span></h2>
        <div class="row wrap small muted" style="margin-top:4px">
          <span class="pill b">${esc(p.pos)}</span>
          <span>${p.age} 岁</span>
          <span>${p.team ? esc(tName(p.team)) : '自由球员'}</span>
          <span>定位：${esc(arch)}</span>
          <span class="pill ${esc(role.pill)}" title="${esc(role.desc)}">🎯 ${esc(role.label)}</span>
          <span class="pill ${esc(tr.pill)}" title="${esc(tr.desc)}">${tr.icon} ${esc(tr.name)}</span>
          ${p.noTrade ? '<span class="pill r">交易否决权</span>' : ''}
          ${p.tradeRequest ? '<span class="pill r">申请交易</span>' : ''}
          ${injTxt ? `<span class="pill r">${esc(injTxt)}</span>` : ''}
        </div>
      </div>
      <div class="row" style="gap:16px">
        <div><div class="tiny muted">能力 OVR</div><div class="big">${ovrSpan(p.ovr)}</div></div>
        <div><div class="tiny muted">潜力 POT</div><div class="big">${ovrSpan(p.pot)}</div></div>
      </div>
    </div>

    <div class="splitcol" style="margin-bottom:14px">
      <div class="card" style="padding:12px">
        <h3>合同与状态</h3>
        <div class="small" style="line-height:1.8">
          <div>年薪：<b class="mono">${p.salary ? fmtM(p.salary) : '无合同'}</b>${p.years ? ` · 剩余 <b>${p.years}</b> 年` : ''}${p.opt === 1 ? ' <span class="pill o">球员选项</span>' : p.opt === 2 ? ' <span class="pill b">球队选项</span>' : ''}</div>
          <div>士气：<b class="mono">${Condition.moraleScore(p)}</b> / 100 · 疲劳：<b class="mono">${Math.round(p.fatigue || 0)}%</b></div>
          <div class="muted tiny">${esc(tr.desc)}</div>
          ${p.frictionWith ? `<div style="color:var(--loss);margin-top:4px">⚠️ 与 ${esc(pName(p.frictionWith))} 存在更衣室摩擦（已持续 ${p.frictionDays || 0} 天）</div>` : ''}
          ${p.promise ? `<div style="color:var(--gold);margin-top:4px">📌 未兑现承诺：${esc(p.promise.label)}（截止 ${esc(p.promise.until)}）</div>` : ''}
        </div>
      </div>
      <div class="card" style="padding:12px">
        <h3>本季场均数据（${g} 场）</h3>
        <div class="attr">
          <div><span>得分</span><b>${pg('pts')}</b></div>
          <div><span>篮板</span><b>${pg('reb')}</b></div>
          <div><span>助攻</span><b>${pg('ast')}</b></div>
          <div><span>抢断</span><b>${pg('stl')}</b></div>
          <div><span>盖帽</span><b>${pg('blk')}</b></div>
          <div><span>出场</span><b>${pg('min')}</b></div>
          <div><span>命中率</span><b>${fgPct}</b></div>
          <div><span>三分%</span><b>${tpPct}</b></div>
          <div><span>罚球%</span><b>${ftPct}</b></div>
        </div>
      </div>
    </div>

    <div class="card" style="padding:12px;margin-bottom:14px">
      <h3>出手倾向与进攻角色（${esc(role.label)}）</h3>
      <div class="tiny muted" style="margin-bottom:6px">${esc(role.desc)}</div>
      <div class="tendbar">
        <i class="t-rim" style="width:${tend.rim}%" title="篮下 ${tend.rim}%"></i>
        <i class="t-mid" style="width:${tend.mid}%" title="中投 ${tend.mid}%"></i>
        <i class="t-three" style="width:${tend.three}%" title="三分 ${tend.three}%"></i>
      </div>
      <div class="row between tiny mono" style="margin-top:5px">
        <span style="color:#ff7a45">篮下 ${tend.rim}%</span>
        <span style="color:#f5c451">中投 ${tend.mid}%</span>
        <span style="color:#2fb5ff">三分 ${tend.three}%</span>
      </div>
    </div>

    <div class="card" style="padding:12px;margin-bottom:14px">
      <h3>2K 能力详情（60–99 统一刻度）</h3>
      <div class="attr">
        ${ATTR_LABELS.map(([k, lbl]) => `<div><span>${lbl}</span><b>${Math.round(p[k] || p.ovr || 70)}</b></div>`).join('')}
      </div>
    </div>

    ${mb ? `
    <div class="card" style="padding:12px;margin-bottom:14px">
      <h3>士气拆解</h3>
      <div class="row wrap small muted">
        <span>时间满意度：<b>${mb.actualM.toFixed(1)}</b> / 预期 ${mb.expM.toFixed(0)} 分</span>
        <span>· 球权：<b>${(mb.actualU * 100).toFixed(0)}%</b> / 预期 ${(mb.expU * 100).toFixed(0)}%</span>
        <span>· 近10场胜率：<b>${(mb.winRate * 100).toFixed(0)}%</b></span>
      </div>
    </div>` : ''}

    ${isMine ? `
    <div class="row wrap between" style="gap:8px">
      <div class="row wrap">
        ${p.frictionWith ? `<button class="btn ok sm" data-pm-act="mediate" data-pid="${esc(p.id)}">🤝 组织调解会谈</button>` : ''}
        <button class="btn sm" data-pm-act="soothe" data-pid="${esc(p.id)}" ${talkGate.ok ? '' : 'disabled title="' + esc(talkGate.msg) + '"'}>私下安抚</button>
        <button class="btn sm" data-pm-act="minutes" data-pid="${esc(p.id)}" ${talkGate.ok ? '' : 'disabled'}>承诺出场时间</button>
        <button class="btn sm" data-pm-act="usage" data-pid="${esc(p.id)}" ${talkGate.ok ? '' : 'disabled'}>承诺球权</button>
        <button class="btn sm" data-pm-act="rest" data-pid="${esc(p.id)}">${p.restNextGame ? '取消下场轮休' : '安排下场轮休'}</button>
      </div>
      <div class="row">
        ${canBuyout ? `<button class="btn sm danger" data-pm-act="buyout" data-pid="${esc(p.id)}">协商买断</button>` : ''}
        <button class="btn sm danger" data-pm-act="waive" data-pid="${esc(p.id)}">裁掉</button>
      </div>
    </div>` : ''}
  `;

  openModal(html);
  const box = document.querySelector('#modal .box');
  if (!box) return;
  box.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pm-act]');
    if (!btn) return;
    const act = btn.dataset.pmAct;
    if (act === 'rest') {
      p.restNextGame = !p.restNextGame;
      toast(p.restNextGame ? `已安排 ${pName(p)} 下场轮休` : `已取消 ${pName(p)} 轮休`);
      showPlayerModal(ctx, pid);
      refresh();
    } else if (act === 'waive') {
      const r = FA.waivePlayer(state, pid);
      toast(r.ok ? `已裁掉 ${pName(p)}` : r.msg);
      if (r.ok) { closeModal(true); refresh(); }
    } else if (act === 'buyout') {
      const d = FA.buyoutDemand(state, pid);
      if (!d.ok) { toast(d.msg); return; }
      const r = FA.executeBuyout(state, pid, { keep: d.keep, stretch: true });
      toast(r.msg || (r.ok ? '买断成功' : '买断失败'));
      if (r.ok) { closeModal(true); refresh(); }
    } else {
      const r = Condition.talk(state, pid, act);
      toast(r.msg || (r.ok ? '已沟通' : '沟通失败'));
      showPlayerModal(ctx, pid);
      refresh();
    }
  });
}
