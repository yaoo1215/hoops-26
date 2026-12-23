/* Application entry point (pure native ES Modules). */
import { $, bindModalShell, toast } from './ui/dom.js';
import { StateStore, createState } from './engine/state.js';
import { League } from './engine/league.js';
import { Trade } from './engine/trade.js';
import { renderTopbar, renderFastMenu, showSaveMenuModal, renderTeamPicker } from './ui/shell.js';
import { renderDashboard } from './ui/dashboard.js';
import { renderOwnerView, showDirectionModal, showInterviewHallModal } from './ui/owner-view.js';
import { renderLeagueFeed } from './ui/league-feed.js';
import { renderRoster } from './ui/roster.js';
import { renderTradeView, preselectHijack } from './ui/trade-view.js';
import { renderDraftView } from './ui/draft-view.js';
import { renderFAView } from './ui/fa-view.js';
import { renderPlayoffsView } from './ui/playoffs-view.js';
import { mountLiveView } from './ui/live-view.js';
import { renderStatsStandings } from './ui/stats-standings.js';

let liveCleanup = null;

const ctx = {
  state: null,
  activeTab: 'dashboard',
  activeSlot: 1,
  liveSpec: null,

  setState(nextState) {
    if (liveCleanup) { liveCleanup(); liveCleanup = null; }
    ctx.liveSpec = null;
    ctx.state = nextState;
    ctx.activeTab = 'dashboard';
    ctx.refresh();
    ctx.checkMandatoryModals();
  },

  startNewGame(teamAbbr, gmName) {
    const seed = Math.floor(Date.now() % 1e9) || 20261223;
    const st = createState(teamAbbr, seed, gmName);
    ctx.setState(st);
  },

  goTab(tab) {
    if (liveCleanup) { liveCleanup(); liveCleanup = null; }
    ctx.liveSpec = null;
    ctx.activeTab = tab;
    ctx.refresh();
  },

  jumpHijack(teamB, playerId) {
    if (!ctx.state) return;
    preselectHijack(ctx.state, teamB, playerId);
    ctx.activeTab = 'trade';
    ctx.refresh();
    toast('已为你锁定流言目标球员，点「⚡ 自动配平」即可快速生成截胡方案！', 4000);
  },

  startLiveGame(spec) {
    if (liveCleanup) { liveCleanup(); liveCleanup = null; }
    ctx.liveSpec = spec;
    ctx.activeTab = 'live';
    ctx.refresh();
  },

  checkMandatoryModals() {
    if (!ctx.state || !ctx.state.owner) return;
    const modalOpen = !$('#modal').classList.contains('hidden');
    if (modalOpen) return;
    if (ctx.state.owner.fired) {
      showInterviewHallModal(ctx);
    } else if (ctx.state.owner.pendingDirection && ctx.state.phase === 'regular') {
      showDirectionModal(ctx);
    }
  },

  fastForward(mode) {
    const st = ctx.state;
    if (!st) return;
    if (st.owner && st.owner.fired) { showInterviewHallModal(ctx); return; }
    if (st.owner && st.owner.pendingDirection && st.phase === 'regular') { showDirectionModal(ctx); return; }

    let days = 0;
    const prevPhase = st.phase;
    if (mode === 'day') {
      League.advanceDay(st);
      days = 1;
    } else if (mode === 'week') {
      for (let i = 0; i < 7 && st.phase === prevPhase; i++) { League.advanceDay(st); days++; }
    } else if (mode === 'nextGame') {
      let guard = 0;
      while (st.phase === 'regular' && guard++ < 40) {
        const ev = League.advanceDay(st);
        days++;
        if (ev.games.some((g) => g.isUser)) break;
      }
    } else if (mode === 'deadline') {
      let guard = 0;
      while (st.phase === 'regular' && Trade.daysToDeadline(st) > 1 && guard++ < 200) {
        League.advanceDay(st);
        days++;
      }
    } else if (mode === 'endRegular') {
      let guard = 0;
      while (st.phase === 'regular' && guard++ < 260) {
        League.advanceDay(st);
        days++;
      }
    } else if (mode === 'endPlayoffs') {
      let guard = 0;
      while (st.phase === 'playoffs' && guard++ < 140) {
        League.advanceDay(st);
        days++;
      }
    }
    ctx.refresh();
    ctx.checkMandatoryModals();
    if (days > 1) toast(`已快进 ${days} 天（当前 ${st.date}）`);
  },

  refresh() {
    const app = $('#app');
    renderTopbar(ctx);
    renderFastMenu(ctx);
    if (!ctx.state) {
      renderTeamPicker(ctx, app);
      return;
    }
    if (ctx.activeTab === 'live' && ctx.liveSpec) {
      liveCleanup = mountLiveView(ctx, app, ctx.liveSpec);
      return;
    }
    if (ctx.activeTab === 'dashboard') renderDashboard(ctx, app);
    else if (ctx.activeTab === 'owner') renderOwnerView(ctx, app);
    else if (ctx.activeTab === 'feed') renderLeagueFeed(ctx, app);
    else if (ctx.activeTab === 'roster') renderRoster(ctx, app);
    else if (ctx.activeTab === 'trade') renderTradeView(ctx, app);
    else if (ctx.activeTab === 'draft') renderDraftView(ctx, app);
    else if (ctx.activeTab === 'fa') renderFAView(ctx, app);
    else if (ctx.activeTab === 'playoffs') renderPlayoffsView(ctx, app);
    else if (ctx.activeTab === 'stats') renderStatsStandings(ctx, app);
  },
};

function bindGlobalControls() {
  bindModalShell();

  $('#advance').onclick = () => ctx.fastForward('day');
  $('#btnFastMenu').onclick = (e) => {
    e.stopPropagation();
    $('#fastMenu').classList.toggle('hidden');
  };
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#advGroup')) $('#fastMenu').classList.add('hidden');
  });

  $('#ownerchip').onclick = () => { if (ctx.state) ctx.goTab('owner'); };
  $('#btnSave').onclick = async () => {
    if (!ctx.state) { toast('请先选择一支球队开始游戏'); return; }
    const r = await StateStore.saveSlot(ctx.activeSlot, ctx.state);
    toast(r.ok ? `已保存至本地槽位 ${ctx.activeSlot}` : r.msg);
  };
  $('#btnMenu').onclick = () => showSaveMenuModal(ctx);

  document.addEventListener('keydown', (e) => {
    if (e.code !== 'Space') return;
    const tag = (e.target && e.target.tagName) || '';
    if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(tag)) return;
    if (!$('#modal').classList.contains('hidden')) return;
    if (!ctx.state || ctx.activeTab === 'live') return;
    e.preventDefault();
    ctx.fastForward('day');
  });
}

// Expose debug handle on window for E2E verification without polluting global architecture
window.__HOOPS__ = ctx;

bindGlobalControls();
ctx.refresh();
