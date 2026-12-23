/* Playoffs bracket view + live playoff coaching + 1-click sim remaining playoffs. */
import { esc, tShort, tName, logoImg } from './dom.js';
import { League } from '../engine/league.js';

function serCard(s, uid) {
  if (!s) return '<div class="ser empty"><span class="tiny muted">待定</span></div>';
  const row = (abbr, w, oppW) => {
    const cls = [
      'row',
      s.done ? (s.winner === abbr ? 'w' : 'l') : (w > oppW ? 'lead' : ''),
      abbr === uid ? 'me' : '',
    ].filter(Boolean).join(' ');
    return `<div class="${cls}">${logoImg(abbr, 16)}<span class="tm">${esc(tShort(abbr))}</span><b class="mono">${w}</b></div>`;
  };
  return `<div class="ser ${s.done ? 'done' : 'live'}">${row(s.a, s.wa, s.wb)}${row(s.b, s.wb, s.wa)}</div>`;
}

export function renderPlayoffsView(ctx, root) {
  const { state, startLiveGame, fastForward } = ctx;
  const uid = state.userTeam;
  const po = state.playoffs;

  if (!po) {
    const east = League.confStandings(state, 'East').slice(0, 10);
    const west = League.confStandings(state, 'West').slice(0, 10);
    root.innerHTML = `
      <div class="card">
        <h3>季后赛预测对阵（常规赛结束后自动开启）</h3>
        <div class="splitcol">
          ${[['东部前十', east], ['西部前十', west]].map(([title, list]) => `
            <div>
              <div class="bhead">${title}</div>
              <table>
                <thead><tr><th>#</th><th>球队</th><th class="num">胜-负</th><th>分区状态</th></tr></thead>
                <tbody>
                  ${list.map((t, i) => `
                    <tr>
                      <td class="mono">${i + 1}</td>
                      <td><div class="row" style="gap:6px">${logoImg(t.abbr, 18)}<b style="color:${t.abbr === uid ? 'var(--accent)' : ''}">${esc(tName(t.abbr))}</b></div></td>
                      <td class="num mono">${t.wins}-${t.losses}</td>
                      <td>${i < 6 ? '<span class="pill g">直通季后赛</span>' : '<span class="pill o">附加赛区</span>'}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `).join('')}
        </div>
      </div>
    `;
    return;
  }

  const all = po.all || [];
  const byConfRound = (conf, round) => all.filter((s) => s.conf === conf && s.round === round);
  const finals = all.find((s) => s.round === 4);
  const myActive = (po.series || []).find((s) => !s.done && (s.a === uid || s.b === uid));

  const renderConf = (conf, label, reverse) => {
    const pi = byConfRound(conf, 0);
    const r1 = byConfRound(conf, 1);
    const r2 = byConfRound(conf, 2);
    const r3 = byConfRound(conf, 3);
    const cols = [
      ['首轮', r1, 4],
      ['半决赛', r2, 2],
      ['分区决赛', r3, 1],
    ];
    if (reverse) cols.reverse();
    return `
      <div>
        <div class="bhead">${label}</div>
        ${pi.length ? `<div class="playin"><span class="tiny muted">附加赛</span>${pi.map((s) => `<span class="pill ${s.done ? '' : 'b'}">${esc(tShort(s.a))} ${s.wa}-${s.wb} ${esc(tShort(s.b))}</span>`).join('')}</div>` : ''}
        <div class="rounds">
          ${cols.map(([lbl, list, need]) => `
            <div class="round">
              <div class="rlbl">${lbl}</div>
              <div class="rlist">${Array.from({ length: need }, (_, i) => serCard(list[i], uid)).join('')}</div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  };

  root.innerHTML = `
    <div class="card" style="margin-bottom:14px">
      <div class="row between wrap" style="gap:10px">
        <div>
          <h2 style="margin:0">${state.season} 年 NBA 季后赛</h2>
          <div class="small muted">${po.champion ? `🏆 总冠军：${esc(tName(po.champion))}` : `当前阶段：${esc(po.stage)}`}</div>
        </div>
        <div class="row wrap">
          ${myActive ? '<button class="btn primary" data-po-act="live">🏀 2D 进场执教我队季后赛</button>' : ''}
          ${state.phase === 'playoffs' ? '<button class="btn info" data-po-act="simAll">⚡ 一键模拟完整个季后赛</button>' : ''}
        </div>
      </div>
    </div>

    <div class="card">
      <div class="bracket">
        ${renderConf('West', '西部联盟', false)}
        <div class="bfinals">
          <div class="bhead center">NBA 总决赛</div>
          ${finals ? serCard(finals, uid) : '<div class="ser empty"><span class="tiny muted">等待东西部冠军</span></div>'}
          ${po.champion ? `<div class="ser champ" style="text-align:center;padding:12px"><div class="tiny muted">总冠军</div><div class="row" style="justify-content:center;margin-top:4px">${logoImg(po.champion, 32)}<b style="font-size:15px;color:var(--gold)">${esc(tName(po.champion))}</b></div></div>` : ''}
        </div>
        ${renderConf('East', '东部联盟', true)}
      </div>
    </div>
  `;

  root.onclick = (e) => {
    const act = e.target.closest('[data-po-act]');
    if (!act) return;
    if (act.dataset.poAct === 'live' && myActive) startLiveGame({ kind: 'playoff', series: myActive });
    if (act.dataset.poAct === 'simAll') fastForward('endPlayoffs');
  };
}
