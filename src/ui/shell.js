/* Shell: topbar, nav tabs, fast-forward menu, 4-slot IndexedDB save/load modal & team picker. */
import { $, esc, tName, tShort, logoImg, openModal, closeModal, toast } from './dom.js';
import { ROSTER_DATA } from '../data/roster-2k.js';
import { StateStore } from '../engine/state.js';
import { Owner } from '../engine/owner.js';
import { Trade } from '../engine/trade.js';

export const NAV_ITEMS = [
  ['dashboard', '总览'],
  ['owner', '老板办公室'],
  ['feed', '联盟动态'],
  ['roster', '阵容与战术'],
  ['staff', '制服组'],
  ['trade', '交易谈判'],
  ['draft', '选秀大厅'],
  ['fa', '自由市场'],
  ['playoffs', '季后赛'],
  ['stats', '排名与履历'],
];

export function renderTopbar(ctx) {
  const { state, activeTab, goTab } = ctx;
  const chip = $('#teamchip');
  const ochip = $('#ownerchip');
  const dbox = $('#datebox');
  const nav = $('#nav');
  const adv = $('#advance');

  if (!state) {
    chip.innerHTML = '';
    ochip.classList.add('hidden');
    dbox.innerHTML = '<b>请选择执教球队</b><span>2026-27 新世代</span>';
    nav.innerHTML = '';
    adv.disabled = true;
    return;
  }

  adv.disabled = false;
  const t = state.teams[state.userTeam];
  chip.innerHTML = `${logoImg(t.abbr, 24)}<b>${esc(tShort(t.abbr))}</b><span class="rec">${t.wins}-${t.losses}</span>`;

  if (state.owner) {
    const tr = state.owner.trust;
    const col = tr >= 65 ? 'var(--win)' : tr >= 35 ? 'var(--gold)' : 'var(--loss)';
    ochip.classList.remove('hidden');
    ochip.innerHTML = `<span>👔 老板信任</span><b class="mono" style="color:${col}">${tr}</b>`;
  }

  const phaseCn = state.phase === 'regular' ? '常规赛' : state.phase === 'playoffs' ? '季后赛' : '休赛期';
  const dtd = state.phase === 'regular' ? Trade.daysToDeadline(state) : -1;
  dbox.innerHTML = `<b>${esc(state.date)}</b><span>${state.season - 1}-${String(state.season).slice(2)} · ${phaseCn}${dtd >= 0 ? ` · 截止日 ${dtd}天` : ''}</span>`;

  const offerBadge = (state.offers || []).length;
  const newsBadge = Math.min(99, (state.news || []).length);

  nav.innerHTML = NAV_ITEMS.map(([id, lbl]) => {
    let b = '';
    if (id === 'trade' && offerBadge) b = `<span class="badge">${offerBadge}</span>`;
    if (id === 'feed' && newsBadge) b = `<span class="badge">${newsBadge}</span>`;
    return `<button class="${activeTab === id ? 'on' : ''}" data-nav="${id}">${lbl}${b}</button>`;
  }).join('');

  nav.onclick = (e) => {
    const btn = e.target.closest('[data-nav]');
    if (btn) goTab(btn.dataset.nav);
  };
}

export function renderFastMenu(ctx) {
  const menu = $('#fastMenu');
  if (!menu || !ctx.state) return;
  const phase = ctx.state.phase;
  const items = [];
  if (phase === 'regular') {
    items.push(['day', '推进 1 天', '空格']);
    items.push(['week', '推进 7 天', '1周']);
    items.push(['nextGame', '快进到下一场并模拟', '我队']);
    if (Trade.daysToDeadline(ctx.state) > 0) items.push(['deadline', '快进到交易截止日前1天', '截止潮']);
    items.push(['endRegular', '模拟完整个常规赛', '82场']);
  } else if (phase === 'playoffs') {
    items.push(['day', '推进 1 天', '空格']);
    items.push(['week', '推进 7 天', '1周']);
    items.push(['endPlayoffs', '一键模拟完整个季后赛', '直达选秀']);
  } else {
    items.push(['day', '推进 1 天（刷新谈判）', '空格']);
    items.push(['week', '推进 7 天', '1周']);
  }

  menu.innerHTML = items.map(([k, lbl, hint]) =>
    `<button data-ff="${k}"><span>${lbl}</span><span class="muted">${hint}</span></button>`
  ).join('');
  menu.onclick = (e) => {
    const b = e.target.closest('[data-ff]');
    if (!b) return;
    menu.classList.add('hidden');
    ctx.fastForward(b.dataset.ff);
  };
}

export async function showSaveMenuModal(ctx) {
  const slots = await StateStore.listSlots();
  const html = `
    <h2>💾 存档槽位与设置（IndexedDB 4 槽）</h2>
    <div class="small muted" style="margin-bottom:10px">支持 4 槽本地永久保存，也支持导出/导入 JSON 备份。</div>
    ${slots.map((s) => `
      <div class="slotcard ${s.slot === ctx.activeSlot ? 'active' : ''}">
        <div>
          <b>槽位 ${s.slot}</b>
          ${s.empty ? '<span class="muted small"> · 空槽位</span>' : `
            <span class="pill b">${esc(s.meta.teamName)}</span>
            <span class="mono small">${esc(s.meta.record)} · ${esc(s.meta.date)} · 信任 ${s.meta.trust}</span>
          `}
        </div>
        <div class="row">
          ${ctx.state ? `<button class="btn sm primary" data-sv-save="${s.slot}">存入</button>` : ''}
          ${!s.empty ? `<button class="btn sm ok" data-sv-load="${s.slot}">读取</button>` : ''}
          ${!s.empty ? `<button class="btn sm danger" data-sv-del="${s.slot}">删除</button>` : ''}
        </div>
      </div>
    `).join('')}

    <div class="row wrap between" style="margin-top:16px;padding-top:12px;border-top:1px solid var(--line)">
      <div class="row wrap">
        ${ctx.state ? '<button class="btn sm" data-sv-export="1">导出 JSON 存档</button>' : ''}
        <label class="btn sm" style="cursor:pointer">导入 JSON 存档<input type="file" id="inpImportJson" accept=".json,application/json" style="display:none" /></label>
      </div>
      <button class="btn sm danger" data-sv-new="1">重新选队开新档</button>
    </div>
  `;
  openModal(html);

  const box = document.querySelector('#modal .box');
  if (!box) return;
  box.onclick = async (e) => {
    const sv = e.target.closest('[data-sv-save]');
    if (sv) {
      const slot = Number(sv.dataset.svSave);
      ctx.activeSlot = slot;
      try { localStorage.setItem('hoops_ng_active_slot', String(slot)); } catch { /* ignore */ }
      const r = await StateStore.saveSlot(slot, ctx.state);
      toast(r.ok ? `已保存到槽位 ${slot}` : r.msg);
      showSaveMenuModal(ctx);
      return;
    }
    const ld = e.target.closest('[data-sv-load]');
    if (ld) {
      const slot = Number(ld.dataset.svLoad);
      const r = await StateStore.loadSlot(slot);
      if (!r.ok) { toast(r.msg); return; }
      ctx.activeSlot = slot;
      try { localStorage.setItem('hoops_ng_active_slot', String(slot)); } catch { /* ignore */ }
      ctx.setState(r.state, { skipSave: true });
      closeModal(true);
      toast(`已读取槽位 ${slot} 存档`);
      return;
    }
    const dl = e.target.closest('[data-sv-del]');
    if (dl) {
      await StateStore.deleteSlot(Number(dl.dataset.svDel));
      toast('已删除存档槽位');
      showSaveMenuModal(ctx);
      return;
    }
    if (e.target.closest('[data-sv-export]') && ctx.state) {
      const blob = new Blob([StateStore.exportJSON(ctx.state)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hoops-ng-${ctx.state.userTeam}-${ctx.state.date}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast('已导出 JSON 存档');
      return;
    }
    if (e.target.closest('[data-sv-new]')) {
      closeModal(true);
      ctx.setState(null);
    }
  };
  const fileInp = box.querySelector('#inpImportJson');
  if (fileInp) {
    fileInp.onchange = async () => {
      const file = fileInp.files && fileInp.files[0];
      if (!file) return;
      const txt = await file.text();
      const r = StateStore.importJSON(txt);
      if (!r.ok) { toast(r.msg); return; }
      ctx.setState(r.state);
      closeModal(true);
      toast('JSON 存档导入成功！');
    };
  }
}

export async function renderTeamPicker(ctx, root) {
  const slots = (await StateStore.listSlots()).filter((s) => !s.empty);
  const teams = ROSTER_DATA.teams.slice().sort((a, b) => a.conf.localeCompare(b.conf) || a.abbr.localeCompare(b.abbr));
  const playersByTeam = {};
  for (const p of ROSTER_DATA.players) {
    if (!p.team) continue;
    (playersByTeam[p.team] ||= []).push(p);
  }

  root.innerHTML = `
    <div class="card" style="margin-bottom:14px">
      <div class="row between wrap" style="gap:10px">
        <div>
          <h1 style="margin:0 0 6px;font-size:24px">NBA 篮球经理 · 新一代硬核总经理模拟器</h1>
          <div class="small muted">纯原生 ES Modules · 单一 2K 能力刻度（60–99）· 30 队老板考核与下课再就业 · 活起来的 AI 联盟与截胡流言板 · 60fps 2D 战术球场</div>
        </div>
        <div class="row">
          <input class="inp" id="inpGmName" placeholder="你的总经理名号" value="玩家总经理" style="width:160px" />
        </div>
      </div>
      ${slots.length ? `
        <div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line)">
          <div class="tiny muted" style="margin-bottom:6px">继续已有本地存档：</div>
          <div class="row wrap">
            ${slots.map((s) => `<button class="btn ok sm" data-resume-slot="${s.slot}">继续槽位 ${s.slot}：${esc(s.meta.teamName)} (${esc(s.meta.record)} · ${esc(s.meta.date)})</button>`).join('')}
          </div>
        </div>
      ` : ''}
    </div>

    <div class="card">
      <h3>选择你要执教的 NBA 球队（2026-27 真实名单与薪资）</h3>
      <div class="teamgrid">
        ${teams.map((t) => {
          const rs = (playersByTeam[t.abbr] || []).sort((a, b) => b.ovr - a.ovr);
          const prof = Owner.ownerProfileOf(t.abbr);
          return `
            <div class="tcard" data-pick-team="${esc(t.abbr)}">
              <div class="row" style="gap:10px">
                ${logoImg(t.abbr, 38)}
                <div>
                  <b>${esc(tName(t.abbr))}</b>
                  <div class="tiny muted">${t.conf === 'East' ? '东部' : '西部'} · ${esc(prof.market)}</div>
                </div>
              </div>
              <div class="row wrap tiny">
                <span class="pill ${prof.archetype === 'winNow' ? 'r' : prof.archetype === 'rebuilder' ? 'g' : 'b'}">${esc(prof.label)}</span>
                <span class="muted">老板：${esc(prof.ownerName)}</span>
              </div>
              <div class="tiny muted">头牌：${rs.slice(0, 2).map((p) => `${esc(p.name.split(' ').slice(-1)[0])}(${p.ovr})`).join(' / ')}</div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;

  root.onclick = async (e) => {
    const resBtn = e.target.closest('[data-resume-slot]');
    if (resBtn) {
      const slot = Number(resBtn.dataset.resumeSlot);
      const r = await StateStore.loadSlot(slot);
      if (r.ok) { ctx.activeSlot = slot; ctx.setState(r.state); toast(`已载入槽位 ${slot}`); }
      else toast(r.msg);
      return;
    }
    const card = e.target.closest('[data-pick-team]');
    if (card) {
      const gmName = (root.querySelector('#inpGmName')?.value || '').trim() || '玩家总经理';
      ctx.startNewGame(card.dataset.pickTeam, gmName);
    }
  };
}
