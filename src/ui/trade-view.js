/* Beginner-friendly Trade Builder:
   - Rich player rows (pos / age / pot / PPG / salary & years / 1-click details)
   - ALL draft picks visible (sorted by year/round/value) with projected/locked slots & filter
   - Auto-Balance, League-wide Trade Finder (Shop), Random Trade Idea
   - Incoming AI Trade Offers + Hijack & Draft-Pick pre-selection support */
import { esc, pName, tName, tShort, ovrSpan, fmtM, ppgOf, logoImg, openModal, closeModal, toast } from './dom.js';
import { rosterOf, payrollOf, tradeValue } from '../engine/core.js';
import { Trade } from '../engine/trade.js';
import { AILeague } from '../engine/ai-league.js';
import { Picks } from '../data/picks-ledger.js';
import { showPlayerModal } from './player-modal.js';

export const tradeUIState = {
  teamB: null,
  outA: [],
  outB: [],
  pickFilter: 'all', // 'all' | 'r1' | 'r2'
};

export function preselectHijack(state, teamB, playerId) {
  tradeUIState.teamB = teamB;
  tradeUIState.outA = [];
  const p = state.players.find((x) => x.id === playerId && x.team === teamB && !x.retired);
  tradeUIState.outB = p ? [Trade.makePlayerAsset(p)] : [];
}

export function preselectUserPick(state, pickId) {
  const uid = state.userTeam;
  const pk = state.picks.find((x) => x.id === pickId && x.owner === uid && !x.used);
  tradeUIState.outA = pk ? [Trade.makePickAsset(pk)] : [];
  tradeUIState.outB = [];
  if (!tradeUIState.teamB || tradeUIState.teamB === uid || !state.teams[tradeUIState.teamB]) {
    const others = Object.keys(state.teams).filter((a) => a !== uid).sort();
    tradeUIState.teamB = others[0] || null;
  }
}

function toggleAsset(list, asset) {
  const idx = list.findIndex((x) => x.kind === asset.kind && x.id === asset.id);
  if (idx >= 0) list.splice(idx, 1);
  else list.push(asset);
}

function sortPicks(state, list) {
  return list.slice().sort((a, b) => (
    a.year - b.year
    || a.round - b.round
    || Trade.pickAssetValue(state, b) - Trade.pickAssetValue(state, a)
  ));
}

export function renderTradeView(ctx, root) {
  const { state, refresh } = ctx;
  const uid = state.userTeam;
  const otherTeams = Object.keys(state.teams).filter((a) => a !== uid).sort();
  if (!tradeUIState.teamB || tradeUIState.teamB === uid || !state.teams[tradeUIState.teamB]) {
    tradeUIState.teamB = otherTeams[0];
    tradeUIState.outB = [];
  }
  const teamB = tradeUIState.teamB;

  // Prune stale selections
  const validAsset = (abbr, x) => {
    if (x.kind === 'player') return state.players.some((p) => p.id === x.id && p.team === abbr && !p.retired);
    if (x.kind === 'pick') return state.picks.some((pk) => pk.id === x.id && pk.owner === abbr && !pk.used);
    return false;
  };
  tradeUIState.outA = tradeUIState.outA.filter((x) => validAsset(uid, x));
  tradeUIState.outB = tradeUIState.outB.filter((x) => validAsset(teamB, x));

  const blocked = Trade.tradeBlocked(state);
  const ev = Trade.evaluateTrade(state, uid, teamB, tradeUIState.outA, tradeUIState.outB);
  const rosterA = rosterOf(uid, state.players).sort((a, b) => b.ovr - a.ovr);
  const rosterB = rosterOf(teamB, state.players).sort((a, b) => b.ovr - a.ovr);
  const allPicksA = sortPicks(state, state.picks.filter((pk) => pk.owner === uid && !pk.used && pk.year >= state.season));
  const allPicksB = sortPicks(state, state.picks.filter((pk) => pk.owner === teamB && !pk.used && pk.year >= state.season));
  const filterFn = (pk) => (tradeUIState.pickFilter === 'r1' ? pk.round === 1 : tradeUIState.pickFilter === 'r2' ? pk.round === 2 : true);
  const picksA = allPicksA.filter(filterFn);
  const picksB = allPicksB.filter(filterFn);

  const profB = state.aiProfiles && state.aiProfiles[teamB];
  const blockSetB = new Set((profB && profB.tradeBlock) || []);
  const untouchSetB = new Set((profB && profB.untouchables) || []);

  const isSelected = (list, kind, id) => list.some((x) => x.kind === kind && x.id === id);

  const renderPickChip = (side, list, pk) => {
    const on = isSelected(list, 'pick', pk.id);
    const proj = Trade.projectPickSlot(state, pk);
    const dispSlot = proj.displaySlot != null ? proj.displaySlot : Math.round(proj.slot);
    const val = Math.round(Trade.pickAssetValue(state, pk));
    const prot = pk.prot || Picks.protOf(pk.year, pk.round, pk.orig);
    const note = pk.note || Picks.noteOf(pk.year, pk.round, pk.orig);
    const slotPill = proj.locked
      ? `<span class="pill ${dispSlot <= 4 ? 'gold' : 'g'}">落定 #${dispSlot}</span>`
      : pk.round === 1
        ? `<span class="pill ${dispSlot <= 5 ? 'gold' : dispSlot <= 14 ? 'b' : ''}">预计 #${dispSlot}</span>`
        : `<span class="pill">预计 #${dispSlot}</span>`;
    const farTag = pk.round === 1 && pk.year - state.season >= 3 && (!prot || prot[1] < 10)
      ? '<span class="pill b">远期溢价</span>' : '';
    return `
      <div class="chip ${on ? 'on' : ''}" data-toggle-side="${side}" data-kind="pick" data-id="${esc(pk.id)}" ${note ? `title="${esc(note)}"` : ''}>
        <div style="min-width:0;flex:1">
          <div class="row wrap" style="gap:5px">
            <span>🎟️ <b>${pk.year} ${esc(tShort(pk.orig))}</b> ${pk.round === 1 ? '首轮' : '次轮'}</span>
            ${slotPill}
            ${prot ? `<span class="pill o">前${prot[1]}保护</span>` : ''}
            ${farTag}
          </div>
          ${note ? `<div class="tiny muted" style="margin-top:2px">${esc(note)}</div>` : ''}
        </div>
        <span class="mono tiny muted" style="white-space:nowrap">估值 <b>${val}</b></span>
      </div>
    `;
  };

  const renderSide = (abbr, side, roster, allPicks, visiblePicks, isB) => {
    const list = side === 'A' ? tradeUIState.outA : tradeUIState.outB;
    const r1Cnt = allPicks.filter((pk) => pk.round === 1).length;
    const r2Cnt = allPicks.length - r1Cnt;
    return `
      <div class="card">
        <h3>
          <span class="row wrap" style="gap:8px">${logoImg(abbr, 22)} ${esc(tName(abbr))} <span class="mono tiny muted">薪资 ${fmtM(payrollOf(abbr, state.players, state))}</span></span>
          ${isB ? `
            <select class="sel" id="selTradePartner">
              ${otherTeams.map((a) => {
                const mode = state.aiProfiles?.[a]?.mode;
                const ml = AILeague.MODE_LABEL[mode]?.label || '';
                return `<option value="${esc(a)}" ${a === teamB ? 'selected' : ''}>${esc(tShort(a))}（${state.teams[a].wins}-${state.teams[a].losses} · ${ml}）</option>`;
              }).join('')}
            </select>
          ` : '<span class="pill b">我方筹码</span>'}
        </h3>
        <div class="tradecol scroll trade-list-scroll">
          ${roster.map((p) => {
            const on = isSelected(list, 'player', p.id);
            const onBlock = isB && blockSetB.has(p.id);
            const untouch = isB && untouchSetB.has(p.id) && !p.tradeRequest;
            return `
              <div class="chip ${on ? 'on' : ''}" data-toggle-side="${side}" data-kind="player" data-id="${esc(p.id)}">
                <div style="min-width:0;flex:1">
                  <div class="row wrap" style="gap:6px">
                    <span class="pos">${esc(p.pos)}</span>
                    <b>${esc(pName(p))}</b>
                    ${ovrSpan(p.ovr)}<span class="tiny muted">/${p.pot}</span>
                    ${onBlock ? '<span class="pill o">货架</span>' : ''}
                    ${untouch ? '<span class="pill r">非卖</span>' : ''}
                    ${p.tradeRequest ? '<span class="pill r">逼宫</span>' : ''}
                  </div>
                  <div class="tiny muted">${p.age} 岁 · 场均 ${ppgOf(p)} 分 · ${fmtM(p.salary)} × ${p.years} 年 · 估值 ${Math.round(tradeValue(p))}</div>
                </div>
                <button class="btn sm ghost" data-inspect-p="${esc(p.id)}" onclick="event.stopPropagation()">详情</button>
              </div>
            `;
          }).join('')}
          <div class="row between wrap" style="margin-top:8px;padding-top:6px;border-top:1px solid #ffffff12">
            <span class="tiny muted">选秀权（共 <b>${allPicks.length}</b> 枚 · 首轮 ${r1Cnt} / 次轮 ${r2Cnt}）</span>
            <div class="row" style="gap:4px">
              <button class="btn sm ${tradeUIState.pickFilter === 'all' ? 'info' : 'ghost'}" data-pk-flt="all">全部</button>
              <button class="btn sm ${tradeUIState.pickFilter === 'r1' ? 'info' : 'ghost'}" data-pk-flt="r1">首轮</button>
              <button class="btn sm ${tradeUIState.pickFilter === 'r2' ? 'info' : 'ghost'}" data-pk-flt="r2">次轮</button>
            </div>
          </div>
          ${visiblePicks.map((pk) => renderPickChip(side, list, pk)).join('') || '<div class="tiny muted" style="padding:8px">当前筛选下暂无选秀权</div>'}
        </div>
      </div>
    `;
  };

  root.innerHTML = `
    ${blocked ? '<div class="card" style="margin-bottom:12px;border-color:#ff547055"><b style="color:var(--loss)">交易窗口当前已关闭</b>（常规赛交易截止日后及季后赛期间不可交易，休赛期将重新开放）。</div>' : ''}

    <div class="card" style="margin-bottom:14px">
      <div class="row between wrap" style="gap:10px">
        <div class="row wrap">
          <button class="btn info" data-tr-act="balance" ${blocked ? 'disabled' : ''}>⚡ 自动配平</button>
          <button class="btn info" data-tr-act="shop" ${blocked ? 'disabled' : ''}>🔍 全联盟询价</button>
          <button class="btn info" data-tr-act="random" ${blocked ? 'disabled' : ''}>🎲 随机交易提案</button>
          <button class="btn ghost" data-tr-act="clear">清空双方</button>
        </div>
        <div class="row wrap">
          <span class="small ${ev.accept ? '' : 'muted'}" style="color:${ev.accept ? 'var(--win)' : ''}">${esc(ev.msg)}</span>
          <button class="btn primary" data-tr-act="submit" ${blocked || !ev.accept ? 'disabled' : ''}>确认成交</button>
        </div>
      </div>
      <div class="row wrap tiny muted" style="margin-top:8px;gap:16px">
        <span>我方送出：<b>${tradeUIState.outA.map((x) => x.kind === 'player' ? pName(x.name) : x.name).join(' + ') || '无'}</b>（价值 ${Math.round(ev.vA || 0)}）</span>
        <span>对方送出：<b>${tradeUIState.outB.map((x) => x.kind === 'player' ? pName(x.name) : x.name).join(' + ') || '无'}</b>（价值 ${Math.round(ev.vB || 0)}）</span>
      </div>
    </div>

    <div class="splitcol">
      ${renderSide(uid, 'A', rosterA, allPicksA, picksA, false)}
      ${renderSide(teamB, 'B', rosterB, allPicksB, picksB, true)}
    </div>

    ${(state.offers || []).length ? `
      <div class="card" style="margin-top:14px">
        <h3>收到的 AI 主动交易报价（${state.offers.length}）</h3>
        ${state.offers.map((o) => `
          <div class="slotcard">
            <div class="small">
              <b>${esc(tName(o.from))}</b> 想用 <b>${o.give.map((x) => x.kind === 'player' ? esc(pName(x.name)) : esc(x.name)).join(' + ')}</b>
              换你的 <b>${esc(pName(o.target.name))}（${o.target.ovr}）</b>
              <span class="tiny muted">· 截止 ${esc(o.expires)}</span>
            </div>
            <div class="row">
              <button class="btn ok sm" data-acc-offer="${esc(o.id)}" ${blocked ? 'disabled' : ''}>接受交易</button>
              <button class="btn danger sm" data-rej-offer="${esc(o.id)}">拒绝</button>
            </div>
          </div>
        `).join('')}
      </div>
    ` : ''}
  `;

  const sel = root.querySelector('#selTradePartner');
  if (sel) {
    sel.onchange = () => {
      tradeUIState.teamB = sel.value;
      tradeUIState.outB = [];
      renderTradeView(ctx, root);
    };
  }

  root.onclick = (e) => {
    const flt = e.target.closest('[data-pk-flt]');
    if (flt) {
      tradeUIState.pickFilter = flt.dataset.pkFlt;
      renderTradeView(ctx, root);
      return;
    }

    const insp = e.target.closest('[data-inspect-p]');
    if (insp) { showPlayerModal(ctx, insp.dataset.inspectP); return; }

    const chip = e.target.closest('[data-toggle-side]');
    if (chip) {
      const side = chip.dataset.toggleSide;
      const kind = chip.dataset.kind;
      const id = chip.dataset.id;
      const list = side === 'A' ? tradeUIState.outA : tradeUIState.outB;
      if (kind === 'player') {
        const p = state.players.find((x) => x.id === id);
        if (p) toggleAsset(list, Trade.makePlayerAsset(p));
      } else {
        const pk = state.picks.find((x) => x.id === id);
        if (pk) toggleAsset(list, Trade.makePickAsset(pk));
      }
      renderTradeView(ctx, root);
      return;
    }

    const acc = e.target.closest('[data-acc-offer]');
    if (acc) {
      const r = Trade.acceptOffer(state, acc.dataset.accOffer);
      toast(r.ok ? '已接受报价，交易达成！' : r.msg);
      refresh();
      return;
    }
    const rej = e.target.closest('[data-rej-offer]');
    if (rej) {
      Trade.rejectOffer(state, rej.dataset.rejOffer);
      toast('已拒绝报价');
      refresh();
      return;
    }

    const actBtn = e.target.closest('[data-tr-act]');
    if (!actBtn) return;
    const act = actBtn.dataset.trAct;
    if (act === 'clear') {
      tradeUIState.outA = [];
      tradeUIState.outB = [];
      renderTradeView(ctx, root);
    } else if (act === 'balance') {
      const res = Trade.autoBalanceTrade(state, uid, teamB, tradeUIState.outA, tradeUIState.outB);
      if (res.outA) tradeUIState.outA = res.outA;
      if (res.outB) tradeUIState.outB = res.outB;
      toast(res.msg, 4000);
      renderTradeView(ctx, root);
    } else if (act === 'random') {
      const res = Trade.randomTradeIdea(state, uid);
      if (res.ok) {
        tradeUIState.teamB = res.teamB;
        tradeUIState.outA = res.outA;
        tradeUIState.outB = res.outB;
      }
      toast(res.msg, 4000);
      renderTradeView(ctx, root);
    } else if (act === 'shop') {
      const res = Trade.shopAssets(state, uid, tradeUIState.outA);
      if (!res.ok) { toast(res.msg, 4000); return; }
      openModal(`
        <h2>🔍 全联盟询价结果（${res.offers.length} 份报价）</h2>
        <div class="feedlist">
          ${res.offers.map((off, idx) => `
            <div class="slotcard">
              <div>
                <div class="row" style="gap:6px">${logoImg(off.teamB, 22)} <b>${esc(tName(off.teamB))}</b> <span class="pill b">${esc(off.tag)}</span></div>
                <div class="small muted" style="margin-top:4px">对方提供：<b>${off.outB.map((x) => x.kind === 'player' ? esc(pName(x.name)) : esc(x.name)).join(' + ')}</b></div>
              </div>
              <button class="btn primary sm" data-pick-shop="${idx}">载入此方案</button>
            </div>
          `).join('')}
        </div>
      `);
      const box = document.querySelector('#modal .box');
      if (box) {
        box.onclick = (ev2) => {
          const b = ev2.target.closest('[data-pick-shop]');
          if (!b) return;
          const off = res.offers[Number(b.dataset.pickShop)];
          tradeUIState.teamB = off.teamB;
          tradeUIState.outA = off.outA;
          tradeUIState.outB = off.outB;
          closeModal(true);
          toast(`已载入来自 ${tShort(off.teamB)} 的报价，点击「确认成交」即可完成！`);
          renderTradeView(ctx, root);
        };
      }
    } else if (act === 'submit') {
      const res = Trade.executeTrade(state, uid, teamB, tradeUIState.outA, tradeUIState.outB);
      if (!res.ok) { toast(res.msg, 4000); return; }
      tradeUIState.outA = [];
      tradeUIState.outB = [];
      toast('交易正式达成！', 3500);
      refresh();
    }
  };
}
