/* Draft Hall: class tier banner, 8 workout invitations, interactive/auto draft, pick ledger. */
import { esc, pName, tShort, ovrSpan, fmtM, toast } from './dom.js';
import { Draft } from '../engine/draft.js';
import { Scout } from '../engine/scout.js';
import { Picks } from '../data/picks-ledger.js';
import { showPlayerModal } from './player-modal.js';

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

  const myPicks = state.picks.filter((pk) => pk.owner === uid && !pk.used && pk.year >= state.season).slice(0, 12);

  root.innerHTML = `
    <div class="card" style="margin-bottom:14px">
      <div class="row between wrap" style="gap:10px">
        <div>
          <div class="row wrap" style="gap:8px">
            <h2 style="margin:0">${state.season} 年选秀大会</h2>
            <span class="pill ${esc(meta.pill)}">${esc(meta.label)}</span>
            <span class="pill b">球探眼光 ${scoutEye}</span>
            <span class="pill">剩余试训名额 ${leftWorkouts} / ${Scout.WORKOUT_CAP}</span>
            <button class="btn sm ghost" data-go-staff="1">更换球探 →</button>
          </div>
          <div class="small muted" style="margin-top:4px">${esc(meta.desc)}</div>
        </div>
        <div class="row wrap">
          ${isOff && !drafted ? `
            <button class="btn primary" data-dr-act="step">${awaitingUser ? `轮到你第 ${curSlot} 顺位！请下方选人` : '模拟到我方顺位'}</button>
            <button class="btn" data-dr-act="auto">一键自动完成选秀</button>
          ` : `<span class="pill ${drafted ? 'g' : 'o'}">${drafted ? '本届选秀已完成' : '常规赛期间可提前试训新秀'}</span>`}
        </div>
      </div>
    </div>

    <div class="splitcol">
      <div class="card">
        <h3>本届新秀榜单（${pool.length} 人待选 · 点击试训看破真伪）</h3>
        <div style="max-height:560px;overflow:auto">
          <table>
            <thead>
              <tr><th>#</th><th>球员</th><th>位置</th><th class="num">年龄</th><th class="num">预估能力</th><th class="num">预估潜力</th><th>评级/试训</th><th></th></tr>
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
          <h3>我方持有选秀权（${myPicks.length}）</h3>
          <div class="feedlist">
            ${myPicks.map((pk) => {
              const note = pk.note || Picks.noteOf(pk.year, pk.round, pk.orig);
              return `
                <div class="slotcard" style="margin-top:0;padding:8px 10px">
                  <div class="small"><b>${pk.year} ${esc(tShort(pk.orig))} ${pk.round === 1 ? '首轮' : '次轮'}</b>${pk.prot ? ` <span class="pill o">前${pk.prot[1]}保护</span>` : ''}</div>
                  ${note ? `<div class="tiny muted">${esc(note)}</div>` : ''}
                </div>
              `;
            }).join('') || '<div class="empty small">暂无可用选秀权</div>'}
          </div>
        </div>

        <div class="card">
          <h3>本届已选结果（${results.length} / 60）</h3>
          <div class="scroll">
            ${results.length ? `
              <table>
                <thead><tr><th>顺位</th><th>球队</th><th>新秀</th><th class="num">能力/潜</th><th class="num">新秀薪资</th></tr></thead>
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
            ` : '<div class="empty small">选秀尚未开始。</div>'}
          </div>
        </div>
      </div>
    </div>
  `;

  root.onclick = (e) => {
    if (e.target.closest('[data-go-staff]')) { ctx.goTab('staff'); return; }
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
