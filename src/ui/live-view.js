/* 2D Tactical Court Live Coaching View (integrates src/court/court.js + src/engine/sim.js). */
import { esc, pName, tName, tShort, logoImg, toast } from './dom.js';
import { Sim } from '../engine/sim.js';
import { League } from '../engine/league.js';
import { Court } from '../court/court.js';

function fmtClock(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function describeEvent(ev, pmap) {
  const name = (id) => (pmap[id] ? pName(pmap[id]) : '');
  const tag = `Q${ev.q} ${fmtClock(ev.clock)}`;
  if (ev.action === 'turnover') {
    return `${tag} · ${tShort(ev.team)} ${name(ev.pid)} 失误${ev.steal ? `（${name(ev.steal)} 抢断）` : ''}`;
  }
  if (ev.action === 'foul') {
    return `${tag} · ${tShort(ev.team)} ${name(ev.pid)} 造犯规罚球 ${ev.ftm}/${ev.fta}`;
  }
  if (ev.action === 'make' || ev.action === 'secondChance') {
    return `${tag} · ${tShort(ev.team)} ${name(ev.pid)} ${ev.shot === 'three' ? '三分' : ev.shot === 'rim' ? '篮下' : '中投'}命中 (+${ev.pts})${ev.ast ? ` · 助攻 ${name(ev.ast)}` : ''}${ev.andOne ? ' 2+1!' : ''}`;
  }
  return `${tag} · ${tShort(ev.team)} ${name(ev.pid)} 出手不中${ev.blocked ? `（被 ${name(ev.blocker)} 封盖）` : ''}${ev.reb ? ` · ${name(ev.reb)} 篮板` : ''}`;
}

export function mountLiveView(ctx, root, spec) {
  const { state, refresh, goTab } = ctx;
  const uid = state.userTeam;

  let homeAbbr; let awayAbbr;
  if (spec.kind === 'playoff') {
    const m = League.nextSeriesMatchup(spec.series);
    if (!m) { goTab('playoffs'); return; }
    homeAbbr = m.home; awayAbbr = m.away;
  } else {
    homeAbbr = spec.game.home; awayAbbr = spec.game.away;
  }

  const session = Sim.createSession(state, homeAbbr, awayAbbr, { events: true, autoSub: true });
  if (!session) { toast('无法创建比赛会话'); goTab('dashboard'); return; }

  const pmap = {};
  state.players.forEach((p) => { pmap[p.id] = p; });
  const hTeam = state.teams[homeAbbr];
  const aTeam = state.teams[awayAbbr];
  const userSide = homeAbbr === uid ? 'home' : awayAbbr === uid ? 'away' : null;

  let speed = 2;
  let paused = false;
  let committed = false;
  let destroyed = false;
  let running = false;

  root.innerHTML = `
    <div class="hud">
      <div class="row" style="gap:10px">
        ${logoImg(awayAbbr, 36)}
        <div>
          <div class="small muted">${esc(tName(awayAbbr))} (客)</div>
          <div class="sc" id="liveAwaySc">0</div>
        </div>
      </div>
      <div class="q">
        <div class="clockbadge" id="liveClock">Q1 · 12:00</div>
        <div class="tiny muted" id="livePhase" style="margin-top:4px">${spec.kind === 'playoff' ? '季后赛临场执教' : '常规赛临场执教'}</div>
      </div>
      <div class="row" style="gap:10px">
        <div class="right">
          <div class="small muted">${esc(tName(homeAbbr))} (主)</div>
          <div class="sc" id="liveHomeSc">0</div>
        </div>
        ${logoImg(homeAbbr, 36)}
      </div>
    </div>

    <div class="gamewrap">
      <div>
        <div class="court" id="courtbox"></div>
        <div class="card" style="margin-top:12px">
          <div class="row between wrap" style="gap:8px">
            <div class="row wrap">
              <button class="btn sm primary" id="btnLivePause">暂停</button>
              <button class="btn sm" data-spd="1">1x</button>
              <button class="btn sm primary" data-spd="2">2x</button>
              <button class="btn sm" data-spd="4">4x</button>
              ${userSide ? `<button class="btn sm info" id="btnLiveTimeout">⏸ 叫暂停 (<span id="toLeft">${session.timeoutsLeft(uid)}</span>)</button>` : ''}
              <button class="btn sm ghost" id="btnLiveSound">🔊 音效</button>
              <button class="btn sm ghost" id="btnLiveTac">📐 战术线</button>
            </div>
            <div class="row">
              <button class="btn sm ok" id="btnLiveFinish">直接跳至终场</button>
              <button class="btn sm ghost" id="btnLiveExit">退出返回</button>
            </div>
          </div>
          ${userSide ? `
            <div class="row wrap tiny muted" style="margin-top:10px;gap:8px">
              <span>我队在场阵容：</span>
              <span id="liveOnCourt"></span>
              <label style="margin-left:auto"><input type="checkbox" id="chkAutoSub" checked /> 自动轮换</label>
            </div>
          ` : ''}
        </div>
      </div>

      <div class="card">
        <h3>实时文字直播 & 核心数据</h3>
        <div class="pbp" id="livePbp"></div>
        <div id="liveBoxMini" style="margin-top:12px"></div>
      </div>
    </div>
  `;

  const courtEl = root.querySelector('#courtbox');
  Court.init(courtEl, {
    home: { abbr: homeAbbr, name: tShort(homeAbbr), color: hTeam.color, alt: hTeam.alt },
    away: { abbr: awayAbbr, name: tShort(awayAbbr), color: aTeam.color, alt: aTeam.alt },
  });
  Court.setSpeed(speed);
  Court.setPaused(false);
  Court.setSound(false);

  const updateHud = () => {
    const hSc = root.querySelector('#liveHomeSc');
    const aSc = root.querySelector('#liveAwaySc');
    const clk = root.querySelector('#liveClock');
    if (hSc) hSc.textContent = String(session.score[homeAbbr] || 0);
    if (aSc) aSc.textContent = String(session.score[awayAbbr] || 0);
    if (clk) clk.textContent = `${session.quarter > 4 ? `OT${session.quarter - 4}` : `Q${Math.max(1, session.quarter)}`} · ${fmtClock(session.clock)}`;
    const oc = session.onCourt();
    if (userSide) {
      const ocEl = root.querySelector('#liveOnCourt');
      if (ocEl) ocEl.textContent = (oc[uid] || []).map((id) => pName(pmap[id])).join(' · ');
    }
    const boxEl = root.querySelector('#liveBoxMini');
    if (boxEl) {
      const top = Object.values(session.box).sort((a, b) => b.pts - a.pts).slice(0, 6);
      boxEl.innerHTML = `
        <table>
          <thead><tr><th>球员</th><th class="num">分</th><th class="num">板</th><th class="num">助</th></tr></thead>
          <tbody>
            ${top.map((r) => `<tr><td>${esc(pName(r.name))} <span class="tiny muted">${esc(tShort(r.team))}</span></td><td class="num mono">${r.pts}</td><td class="num mono">${r.reb}</td><td class="num mono">${r.ast}</td></tr>`).join('')}
          </tbody>
        </table>
      `;
    }
  };

  const commitFinal = () => {
    if (committed) return;
    committed = true;
    const res = session.result();
    if (spec.kind === 'playoff') {
      if (!spec.series.done) League.applySeriesResult(state, spec.series, res);
    } else if (!spec.game.played) {
      League.applyResult(state, spec.game, res);
      // Finish remaining games scheduled on the same day so the calendar advances cleanly
      League.simDayGames(state);
    }
    updateHud();
    const finBtn = root.querySelector('#btnLiveFinish');
    if (finBtn) finBtn.disabled = true;
    const ph = root.querySelector('#livePhase');
    if (ph) ph.textContent = `终场！${tShort(awayAbbr)} ${res.away.score} - ${res.home.score} ${tShort(homeAbbr)}`;
    toast(`比赛结束：${tShort(awayAbbr)} ${res.away.score} - ${res.home.score} ${tShort(homeAbbr)}`, 4000);
  };

  async function loop() {
    if (running) return;
    running = true;
    let lastEvIdx = 0;
    while (!destroyed && !session.finished) {
      if (paused) {
        await new Promise((r) => setTimeout(r, 120));
        continue;
      }
      const step = session.stepOne();
      if (!step) break;
      const oc = session.onCourt();
      Court.setLineups({ home: oc[homeAbbr], away: oc[awayAbbr] }, pmap, null, step === 'start');
      Court.setHot(session.hot);
      updateHud();

      if (step === 'pos' && session.events.length > lastEvIdx) {
        const ev = session.events[session.events.length - 1];
        lastEvIdx = session.events.length;
        const pbp = root.querySelector('#livePbp');
        if (pbp) {
          const line = document.createElement('div');
          line.className = ev.made ? 'sc' : '';
          line.textContent = describeEvent(ev, pmap);
          pbp.prepend(line);
        }
        await Court.showEvent(ev, {
          onScore: () => updateHud(),
        });
      } else {
        await new Promise((r) => setTimeout(r, 180));
      }
    }
    if (!destroyed && session.finished) {
      commitFinal();
    }
    running = false;
  }

  root.querySelector('#btnLivePause').onclick = () => {
    paused = !paused;
    Court.setPaused(paused);
    root.querySelector('#btnLivePause').textContent = paused ? '继续' : '暂停';
  };
  root.querySelectorAll('[data-spd]').forEach((b) => {
    b.onclick = () => {
      speed = Number(b.dataset.spd);
      Court.setSpeed(speed);
      root.querySelectorAll('[data-spd]').forEach((x) => x.classList.toggle('primary', x === b));
    };
  });
  const toBtn = root.querySelector('#btnLiveTimeout');
  if (toBtn) {
    toBtn.onclick = () => {
      const r = session.callTimeout(uid);
      if (r.ok) {
        root.querySelector('#toLeft').textContent = String(r.left);
        toast('叫暂停成功！对手火热手感已被打断冷却。');
      } else toast(r.msg);
    };
  }
  const sndBtn = root.querySelector('#btnLiveSound');
  sndBtn.onclick = () => {
    const on = !Court.isSoundOn();
    Court.setSound(on);
    sndBtn.textContent = on ? '🔊 音效开' : '🔇 音效关';
  };
  const tacBtn = root.querySelector('#btnLiveTac');
  tacBtn.onclick = () => {
    const on = !Court.isTacticsVisible();
    Court.setTacticsVisible(on);
    tacBtn.textContent = on ? '📐 战术线开' : '📐 战术线关';
  };
  const autoSubChk = root.querySelector('#chkAutoSub');
  if (autoSubChk) {
    autoSubChk.onchange = () => session.setAutoSub(uid, autoSubChk.checked);
  }
  root.querySelector('#btnLiveFinish').onclick = () => {
    destroyed = true;
    Court.stop();
    let guard = 0;
    while (!session.finished && guard++ < 25) session.stepQuarter();
    commitFinal();
  };
  root.querySelector('#btnLiveExit').onclick = () => {
    destroyed = true;
    Court.stop();
    if (!committed) {
      let guard = 0;
      while (!session.finished && guard++ < 25) session.stepQuarter();
      commitFinal();
    }
    goTab(spec.kind === 'playoff' ? 'playoffs' : 'dashboard');
  };

  loop();

  return () => {
    destroyed = true;
    Court.stop();
  };
}
