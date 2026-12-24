/* 2D Tactical Court Live Coaching View (FC-style Full-Court 2D Broadcast + Live 24s Clock + Subs). */
import { esc, pName, tName, tShort, logoImg, toast } from './dom.js';
import { Sim } from '../engine/sim.js';
import { League } from '../engine/league.js';
import { Profile } from '../engine/profile.js';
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
  const { state, goTab } = ctx;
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
  state.players.forEach((p) => { Profile.ensureProfile(p); pmap[p.id] = p; });
  const hTeam = state.teams[homeAbbr];
  const aTeam = state.teams[awayAbbr];
  const userSide = homeAbbr === uid ? 'home' : awayAbbr === uid ? 'away' : null;

  let speed = 1.5;
  let paused = false;
  let committed = false;
  let destroyed = false;
  let running = false;

  root.innerHTML = `
    <div class="hud">
      <div class="row" style="gap:10px">
        ${logoImg(awayAbbr, 36)}
        <div>
          <div class="small muted">◀ 攻向左筐 · ${esc(tName(awayAbbr))} (客)</div>
          <div class="sc" id="liveAwaySc">0</div>
        </div>
      </div>
      <div class="q">
        <div class="row" style="justify-content:center;gap:6px">
          <span class="clockbadge" id="liveClock">Q1 · 12:00</span>
          <span class="shotbadge" id="liveShotClock">24s</span>
        </div>
        <div class="tiny muted" id="livePhase" style="margin-top:4px">${spec.kind === 'playoff' ? '季后赛 · FC 2D 战术视角' : '常规赛 · FC 2D 战术视角'}</div>
      </div>
      <div class="row" style="gap:10px">
        <div class="right">
          <div class="small muted">${esc(tName(homeAbbr))} (主) · 攻向右筐 ▶</div>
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
              <button class="btn sm primary" data-spd="1.5">1.5x</button>
              <button class="btn sm" data-spd="2.5">2.5x</button>
              <button class="btn sm" data-spd="4">4x</button>
              ${userSide ? `<button class="btn sm info" id="btnLiveTimeout">⏸ 叫暂停 (<span id="toLeft">${session.timeoutsLeft(uid)}</span>)</button>` : ''}
              <button class="btn sm info" id="btnLiveTac">📐 战术网:开</button>
              <button class="btn sm ghost" id="btnLiveShots">🎯 投篮热图</button>
              <button class="btn sm ghost" id="btnLiveSound">🔇 音效关</button>
            </div>
            <div class="row">
              <button class="btn sm ok" id="btnLiveFinish">直接跳至终场</button>
              <button class="btn sm ghost" id="btnLiveExit">退出返回</button>
            </div>
          </div>
          <div class="row wrap tiny muted" style="margin-top:10px;gap:10px">
            <span id="liveSpacingTag">空间分析中...</span>
            ${userSide ? `
              <span>· 我队在场：<b id="liveOnCourt" style="color:var(--fg)"></b></span>
              <label style="margin-left:auto"><input type="checkbox" id="chkAutoSub" checked /> 自动轮换</label>
            ` : ''}
          </div>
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
  Court.setTacticsVisible(true);
  Court.setSound(false);

  let shotChartOn = false;

  const updateClocks = (gameSec, shotSec) => {
    const clk = root.querySelector('#liveClock');
    const sc = root.querySelector('#liveShotClock');
    if (clk) clk.textContent = `${session.quarter > 4 ? `OT${session.quarter - 4}` : `Q${Math.max(1, session.quarter)}`} · ${fmtClock(gameSec)}`;
    if (sc && shotSec != null) sc.textContent = `${shotSec}s`;
  };

  const updateHud = (offSide = null) => {
    const hSc = root.querySelector('#liveHomeSc');
    const aSc = root.querySelector('#liveAwaySc');
    if (hSc) hSc.textContent = String(session.score[homeAbbr] || 0);
    if (aSc) aSc.textContent = String(session.score[awayAbbr] || 0);
    updateClocks(session.clock, null);

    const oc = session.onCourt();
    if (userSide) {
      const ocEl = root.querySelector('#liveOnCourt');
      if (ocEl) ocEl.textContent = (oc[uid] || []).map((id) => pName(pmap[id])).join(' · ');
    }
    if (offSide) {
      const offAbbr = offSide === 'home' ? homeAbbr : awayAbbr;
      const offFive = (oc[offAbbr] || []).map((id) => pmap[id]).filter(Boolean);
      const sp = Profile.computeSpacing(offFive);
      const spEl = root.querySelector('#liveSpacingTag');
      if (spEl) {
        spEl.innerHTML = `${offSide === 'home' ? '▶ 主队进攻' : '◀ 客队进攻'} · 进攻空间 <span class="pill ${esc(sp.pill)}">${esc(sp.label)}</span>（青圈=外线射手拉空间）`;
      }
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
      League.simDayGames(state);
    }
    updateHud();
    ctx.scheduleAutoSave(true);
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
      const ev = session.events.length > lastEvIdx ? session.events[session.events.length - 1] : null;
      const offSide = ev ? (ev.team === homeAbbr ? 'home' : 'away') : 'home';

      Court.setLineups({ home: oc[homeAbbr], away: oc[awayAbbr] }, pmap, offSide, step === 'start');
      Court.setHot(session.hot);

      if (step === 'pos' && ev) {
        lastEvIdx = session.events.length;
        updateHud(offSide);
        const pbp = root.querySelector('#livePbp');
        if (pbp) {
          const line = document.createElement('div');
          line.className = ev.made ? 'sc' : '';
          line.textContent = describeEvent(ev, pmap);
          pbp.prepend(line);
        }
        // Pass all 4 required args: (ev, players, offSide, hooks) so home attacks right & away attacks left!
        await Court.showEvent(ev, pmap, offSide, {
          onResolve: () => updateHud(offSide),
          onClock: (gameSec, shotSec) => updateClocks(gameSec, shotSec),
        });
      } else {
        updateHud(offSide);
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
    tacBtn.textContent = on ? '📐 战术网:开' : '📐 战术网:关';
  };
  const shotsBtn = root.querySelector('#btnLiveShots');
  shotsBtn.onclick = () => {
    shotChartOn = !shotChartOn;
    Court.setShotChart(shotChartOn);
    shotsBtn.classList.toggle('info', shotChartOn);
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
