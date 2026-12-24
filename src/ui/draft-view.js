/* Draft Hall: class tier banner, pre-draft lottery & projected 1-60 board,
   1-click trade-pick jump, 8 workout invitations, interactive/auto draft, full pick ledger. */
import { esc, pName, tShort, ovrSpan, fmtM, logoImg, toast } from './dom.js';
import { Draft } from '../engine/draft.js';
import { Scout } from '../engine/scout.js';
import { Trade } from '../engine/trade.js';
import { Picks } from '../data/picks-ledger.js';
import { showPlayerModal } from './player-modal.js';

let boardRound = 1; // 1 | 2
let ledgerFilter = 'all'; // 'all' | 'r1' | 'r2'

export function renderDraftView(ctx, root) {
  const { state, refresh } = ctx;
  const uid = state.userTeam;
  if (!state.draftClass) state.draftClass = Draft.makeDraftClass(state.season, state);
  const meta = state.draftMeta || { label: '均衡之年', pill: 'b', desc: '' };
  const scoutEye = Scout.staffRating(state, uid);
  const leftWorkouts = Scout.workoutsLeft(state);
  const isOff = state.phase === 'offseason';
  const drafted = state.off && state.off.drafted;
  const results = state._draftResults || [];
  const draftedIds = new Set(results.map((r) => r.prospect.id));
  const pool = (state.draftClass || []).filter((p) => !draftedIds.has(p.id));
  const curSlot = state._draftSlot || 1;
  const awaitingUser = isOff && !drafted && state._draftOrder && Draft.draftSlot(state, state._draftOrder, curSlot).owner === uid;
  const canTrade = !Trade.tradeBlocked(state);

  // Live projected OR locked offseason lottery boards (1-30 R1, 31-60 R2)
  const boards = Draft.getProjectedBoards(state);
  const myCurR1 = boards.r1.filter((r) => r.owner === uid).map((r) => ({ ...r, absSlot: r.slot }));
  const myCurR2 = boards.r2.filter((r) => r.owner === uid).map((r) => ({ ...r, absSlot: 30 + r.slot }));
  const myCurAll = [...myCurR1, ...myCurR2];

  // ALL user-owned picks (no truncation!), sorted by Year asc -> Round -> Value desc
  const allMyPicks = state.picks
    .filter((pk) => pk.owner === uid && !pk.used && pk.year >= state.season)
    .sort((a, b) => a.year - b.year || a.round - b.round || Trade.pickAssetValue(state, b) - Trade.pickAssetValue(state, a));
  const r1Count = allMyPicks.filter((pk) => pk.round === 1).length;
  const visibleLedger = allMyPicks.filter((pk) => (
    ledgerFilter === 'r1' ? pk.round === 1 : ledgerFilter === 'r2' ? pk.round === 2 : true
  ));

  const activeBoard = boardRound === 1 ? boards.r1 : boards.r2;

  root.innerHTML = `
    <div class="card" style="margin-bottom:14px">
      <div class="row between wrap" style="gap:10px">
        <div>
          <div class="row wrap" style="gap:8px">
            <h2 style="margin:0">${state.season} 年选秀大会</h2>
            <span class="pill ${esc(meta.pill)}">${esc(meta.label)}</span>
            <span class="pill ${boards.locked ? 'g' : 'b'}">${boards.locked ? '🎰 乐透顺位已落定' : '📊 顺位实时预计中'}</span>
            <span class="pill b">球探眼光 ${scoutEye}</span>
            <span class="pill">剩余试训 ${leftWorkouts}/${Scout.WORKOUT_CAP}</span>
            <button class="btn sm ghost" data-go-staff="1">更换球探 →</button>
          </div>
          <div class="small muted" style="margin-top:4px">${esc(meta.desc)}</div>
        </div>
        <div class="row wrap">
          ${isOff && !drafted ? `
            <button class="btn primary" data-dr-act="step">${awaitingUser ? `轮到你第 ${curSlot} 顺位！请下方选人` : '开始 / 模拟到我方顺位'}</button>
            <button class="btn" data-dr-act="auto">一键自动完成选秀</button>
          ` : `<span class="pill ${drafted ? 'g' : 'o'}">${drafted ? '本届选秀已完成' : '常规赛期间可提前试训并交易选秀权'}</span>`}
        </div>
      </div>
    </div>

    <div class="card" style="margin-bottom:14px;border-color:${boards.locked ? '#37c98b55' : '#2fb5ff44'}">
      <div class="row between wrap" style="margin-bottom:8px;gap:8px">
        <h3 style="margin:0">
          ${state.season} 届我方签位（${boards.locked ? '已抽签落定 · 选秀前可随时交易或试训' : '按当前实力/战绩实时预计'}）
        </h3>
        <span class="tiny muted">共持有本届 ${myCurAll.length} 枚签位（首轮 ${myCurR1.length} · 次轮 ${myCurR2.length}）</span>
      </div>
      ${myCurAll.length ? `
        <div class="row wrap" style="gap:8px">
          ${myCurAll.map((r) => {
            const pk = r.pick;
            const val = pk ? Math.round(Trade.pickAssetValue(state, pk)) : 0;
            const origTag = r.orig !== uid ? ` · 原${tShort(r.orig)}` : '';
            const tradable = canTrade && !drafted && pk && !pk.used && r.absSlot >= curSlot;
            return `
              <div class="slotcard" style="margin-top:0;padding:8px 11px;flex:1 1 220px;border-color:${r.round === 1 ? '#f5c45144' : 'var(--line)'}">
                <div>
                  <div class="row wrap" style="gap:6px">
                    <span class="pill ${r.absSlot <= 4 ? 'gold' : r.round === 1 ? 'g' : 'b'}">#${r.absSlot}</span>
                    <b>${r.round === 1 ? '首轮' : '次轮'}${esc(origTag)}</b>
                    ${r.protectedStay ? '<span class="pill o">受保护留队</span>' : ''}
                  </div>
                  <div class="tiny muted" style="margin-top:3px">${pk ? `估值 ${val}` : ''}${r.note ? ` · ${esc(r.note)}` : ''}</div>
                </div>
                ${tradable ? `<button class="btn sm info" data-trade-pick="${esc(pk.id)}">去交易此签 →</button>` : ''}
              </div>
            `;
          }).join('')}
        </div>
      ` : '<div class="small muted">本届选秀你暂未持有任何签位（可前往交易市场用球员或未来选秀权换回本届签位）。</div>'}
    </div>

    <div class="splitcol">
      <div class="card">
        <h3>本届新秀榜单（${pool.length} 人待选 · 点击试训看破真伪）</h3>
        <div class="table-wrap" style="max-height:640px;overflow:auto">
          <table>
            <thead>
              <tr><th>#</th><th>球员</th><th>位置</th><th class="num">年龄</th><th class="num">预估能力</th><th class="num">预估潜力</th><th>评级</th><th></th></tr>
            </thead>
            <tbody>
              ${pool.slice(0, 60).map((p) => {
                const worked = Scout.hasWorkout(state, p);
                const rg = Scout.range(p, scoutEye, worked);
                const rep = Scout.report(state, p);
                const note = Scout.workoutNote(state, p);
                return `
                  <tr>
                    <td class="mono muted">${p.rank}</td>
                    <td class="click" data-open-p="${esc(p.id)}">
                      <b>${esc(pName(p))}</b>
                      <div class="tiny muted">${esc(p.college)} · ${esc(rep?.archLabel || '')}</div>
                      ${note ? `<div class="tiny" style="color:var(--accent2)">🔍 ${esc(note)}</div>` : ''}
                    </td>
                    <td><span class="pos">${esc(p.pos)}</span></td>
                    <td class="num mono">${p.age}</td>
                    <td class="num mono">${rg.ovr[0]}-${rg.ovr[1]}</td>
                    <td class="num mono">${rg.pot[0]}-${rg.pot[1]}</td>
                    <td><span class="pill gold">${esc(rep?.grade || 'B')}</span></td>
                    <td class="right">
                      <div class="row" style="justify-content:flex-end;gap:4px">
                        ${!worked && leftWorkouts > 0 ? `<button class="btn sm ghost" data-workout="${esc(p.id)}">试训</button>` : ''}
                        ${awaitingUser ? `<button class="btn sm primary" data-pick-p="${esc(p.id)}">选中</button>` : ''}
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="grid" style="align-content:start">
        <div class="card">
          <h3>
            <span>${state.season} 届顺位看板（${boards.locked ? '已落定' : '实时预计'}）</span>
            <div class="row" style="gap:4px">
              <button class="btn sm ${boardRound === 1 ? 'info' : 'ghost'}" data-board-rd="1">首轮 #1-30</button>
              <button class="btn sm ${boardRound === 2 ? 'info' : 'ghost'}" data-board-rd="2">次轮 #31-60</button>
            </div>
          </h3>
          <div class="table-wrap scroll" style="max-height:320px">
            <table>
              <thead><tr><th>顺位</th><th>持有球队</th><th>原属/备注</th><th class="right">操作</th></tr></thead>
              <tbody>
                ${activeBoard.map((r) => {
                  const absSlot = boardRound === 1 ? r.slot : 30 + r.slot;
                  const isMe = r.owner === uid;
                  const doneRow = results.find((x) => x.slot === absSlot);
                  const tradable = isMe && canTrade && !drafted && !doneRow && r.pick && !r.pick.used;
                  return `
                    <tr style="${isMe ? 'background:#ff6b3514' : ''}">
                      <td class="mono"><b style="color:${absSlot <= 4 ? 'var(--gold)' : isMe ? 'var(--accent)' : ''}">#${absSlot}</b></td>
                      <td>
                        <div class="row" style="gap:6px">
                          ${logoImg(r.owner, 18)}
                          <b style="color:${isMe ? 'var(--accent)' : ''}">${esc(tShort(r.owner))}</b>
                          ${absSlot === curSlot && isOff && !drafted ? '<span class="pill o">当前</span>' : ''}
                        </div>
                      </td>
                      <td class="tiny muted">
                        ${r.orig !== r.owner ? `原 ${esc(tShort(r.orig))}` : '自持'}
                        ${r.protectedStay ? ' · <span style="color:var(--gold)">受保护留队</span>' : ''}
                        ${doneRow ? ` · 已选 <b>${esc(pName(doneRow.prospect))}</b>` : ''}
                      </td>
                      <td class="right">
                        ${tradable ? `<button class="btn sm ghost" data-trade-pick="${esc(r.pick.id)}">交易</button>` : ''}
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h3>
            <span>我方全部选秀权（共 ${allMyPicks.length} 枚 · 首轮 ${r1Count}）</span>
            <div class="row" style="gap:4px">
              <button class="btn sm ${ledgerFilter === 'all' ? 'info' : 'ghost'}" data-ldg-flt="all">全部</button>
              <button class="btn sm ${ledgerFilter === 'r1' ? 'info' : 'ghost'}" data-ldg-flt="r1">首轮</button>
              <button class="btn sm ${ledgerFilter === 'r2' ? 'info' : 'ghost'}" data-ldg-flt="r2">次轮</button>
            </div>
          </h3>
          <div class="feedlist scroll" style="max-height:300px">
            ${visibleLedger.map((pk) => {
              const proj = Trade.projectPickSlot(state, pk);
              const dispSlot = proj.displaySlot != null ? proj.displaySlot : Math.round(proj.slot);
              const val = Math.round(Trade.pickAssetValue(state, pk));
              const prot = pk.prot || Picks.protOf(pk.year, pk.round, pk.orig);
              const note = pk.note || Picks.noteOf(pk.year, pk.round, pk.orig);
              return `
                <div class="slotcard" style="margin-top:0;padding:8px 10px">
                  <div style="min-width:0;flex:1">
                    <div class="row wrap small" style="gap:5px">
                      <b>${pk.year} ${esc(tShort(pk.orig))} ${pk.round === 1 ? '首轮' : '次轮'}</b>
                      <span class="pill ${proj.locked ? 'g' : dispSlot <= 5 ? 'gold' : 'b'}">${proj.locked ? '落定' : '预计'} #${dispSlot}</span>
                      ${prot ? `<span class="pill o">前${prot[1]}保护</span>` : ''}
                      <span class="tiny mono muted">估值 ${val}</span>
                    </div>
                    ${note ? `<div class="tiny muted" style="margin-top:2px">${esc(note)}</div>` : ''}
                  </div>
                  ${canTrade ? `<button class="btn sm ghost" data-trade-pick="${esc(pk.id)}">交易</button>` : ''}
                </div>
              `;
            }).join('') || '<div class="empty small">暂无可用选秀权</div>'}
          </div>
        </div>

        ${results.length ? `
          <div class="card">
            <h3>本届已选结果（${results.length} / 60）</h3>
            <div class="table-wrap scroll">
              <table>
                <thead><tr><th>顺位</th><th>球队</th><th>新秀</th><th class="num">能力/潜</th><th class="num">薪资</th></tr></thead>
                <tbody>
                  ${results.slice().reverse().map((r) => `
                    <tr class="click" data-open-p="${esc(r.prospect.id)}">
                      <td class="mono">#${r.slot}</td>
                      <td><b>${esc(tShort(r.owner))}</b></td>
                      <td>${esc(pName(r.prospect))} <span class="pos">${esc(r.prospect.pos)}</span></td>
                      <td class="num">${ovrSpan(r.prospect.ovr)} <span class="muted">/${r.prospect.pot}</span></td>
                      <td class="num mono small">${fmtM(r.prospect.salary)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        ` : ''}
      </div>
    </div>
  `;

  root.onclick = (e) => {
    if (e.target.closest('[data-go-staff]')) { ctx.goTab('staff'); return; }

    const bRd = e.target.closest('[data-board-rd]');
    if (bRd) { boardRound = Number(bRd.dataset.boardRd); renderDraftView(ctx, root); return; }

    const lFlt = e.target.closest('[data-ldg-flt]');
    if (lFlt) { ledgerFilter = lFlt.dataset.ldgFlt; renderDraftView(ctx, root); return; }

    const trPk = e.target.closest('[data-trade-pick]');
    if (trPk) { ctx.jumpTradePick(trPk.dataset.tradePick); return; }

    const pEl = e.target.closest('[data-open-p]');
    if (pEl) { showPlayerModal(ctx, pEl.dataset.openP); return; }

    const wk = e.target.closest('[data-workout]');
    if (wk) {
      const p = state.draftClass.find((x) => x.id === wk.dataset.workout);
      const r = Scout.workout(state, p);
      toast(r.msg, 3500);
      refresh();
      return;
    }

    const pk = e.target.closest('[data-pick-p]');
    if (pk) {
      const p = state.draftClass.find((x) => x.id === pk.dataset.pickP);
      if (p) {
        state.pendingPick = p;
        const res = Draft.runDraft(state, false);
        toast(`你选中了 ${pName(p)}（实际能力 ${p.ovr}）！`, 4000);
        if (res.done) toast('本届选秀大会圆满结束！', 4000);
        refresh();
      }
      return;
    }

    const act = e.target.closest('[data-dr-act]');
    if (!act) return;
    if (act.dataset.drAct === 'auto') {
      Draft.runDraft(state, true);
      toast('已自动完成全部 60 顺位选秀！', 3500);
      refresh();
    } else if (act.dataset.drAct === 'step') {
      const res = Draft.runDraft(state, false);
      if (res.awaitingUser) toast(`轮到你在第 ${res.slot} 顺位选人！`, 3500);
      else if (res.done) toast('本届选秀大会已完成！', 3500);
      refresh();
    }
  };
}
