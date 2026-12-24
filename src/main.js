/* Application entry point (pure native ES Modules) with auto-save & refresh auto-resume. */
import { $, bindModalShell, toast } from './ui/dom.js';
import { StateStore, createState } from './engine/state.js';
import { League } from './engine/league.js';
import { Trade } from './engine/trade.js';
import { renderTopbar, renderFastMenu, showSaveMenuModal, renderTeamPicker } from './ui/shell.js';
import { renderDashboard } from './ui/dashboard.js';
import { renderOwnerView, showDirectionModal, showInterviewHallModal } from './ui/owner-view.js';
import { renderLeagueFeed } from './ui/league-feed.js';
import { renderRoster } from './ui/roster.js';
import { renderTradeView, preselectHijack, preselectUserPick } from './ui/trade-view.js';
import { renderDraftView } from './ui/draft-view.js';
import { renderFAView } from './ui/fa-view.js';
import { renderPlayoffsView } from './ui/playoffs-view.js';
import { mountLiveView } from './ui/live-view.js';
import { renderStatsStandings, renderStaffView } from './ui/stats-standings.js';

const ACTIVE_SLOT_KEY = 'hoops_ng_active_slot';
let liveCleanup = null;
let autoSaveTimer = null;

function readStoredSlot() {
  try {
    const v = Number(localStorage.getItem(ACTIVE_SLOT_KEY));
    return v >= 1 && v <= StateStore.MAX_SLOTS ? v : 1;
  } catch {
    return 1;
  }
}

function writeStoredSlot(slot) {
  try { localStorage.setItem(ACTIVE_SLOT_KEY, String(slot)); } catch { /* ignore */ }
}

const ctx = {
  state: null,
  activeTab: 'dashboard',
  activeSlot: readStoredSlot(),
  liveSpec: null,
  autoSaveStatus: '',

  scheduleAutoSave(immediate = false) {
    if (!ctx.state) return;
    clearTimeout(autoSaveTimer);
    const run = async () => {
      if (!ctx.state) return;
      writeStoredSlot(ctx.activeSlot);
      const r = await StateStore.saveSlot(ctx.activeSlot, ctx.state);
      if (r.ok) {
        ctx.autoSaveStatus = `已自动存至槽位 ${ctx.activeSlot}`;
        const btn = $('#btnSave');
        if (btn) btn.title = `${ctx.autoSaveStatus}（${new Date().toLocaleTimeString()}）`;
      }
    };
    if (immediate) {
      run();
    } else {
      autoSaveTimer = setTimeout(() => {
        if (typeof window.requestIdleCallback === 'function') {
          window.requestIdleCallback(() => run(), { timeout: 2500 });
        } else {
          run();
        }
      }, 1200);
    }
  },

  setState(nextState, { skipSave = false } = {}) {
    if (liveCleanup) { liveCleanup(); liveCleanup = null; }
    ctx.liveSpec = null;
    ctx.state = nextState;
    ctx.activeTab = 'dashboard';
    ctx.refresh({ dirty: false });
    ctx.checkMandatoryModals();
    if (nextState && !skipSave) ctx.scheduleAutoSave(true);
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
    ctx.refresh({ dirty: false });
  },

  jumpHijack(teamB, playerId) {
    if (!ctx.state) return;
    preselectHijack(ctx.state, teamB, playerId);
    ctx.activeTab = 'trade';
    ctx.refresh({ dirty: false });
    toast('已为你锁定流言目标球员，点「⚡ 自动配平」即可快速生成截胡方案！', 4000);
  },

  jumpTradePick(pickId) {
    if (!ctx.state) return;
    preselectUserPick(ctx.state, pickId);
    ctx.activeTab = 'trade';
    ctx.refresh({ dirty: false });
    toast('已为你选中该选秀权，可挑选交易对象或点击「🔍 全联盟询价 / ⚡ 自动配平」！', 4000);
  },

  startLiveGame(spec) {
    if (liveCleanup) { liveCleanup(); liveCleanup = null; }
    ctx.liveSpec = spec;
    ctx.activeTab = 'live';
    ctx.refresh({ dirty: false });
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
    ctx.refresh({ dirty: false });
    ctx.checkMandatoryModals();
    ctx.scheduleAutoSave(true);
    if (days > 1) toast(`已快进 ${days} 天（当前 ${st.date}）`);
  },

  refresh(opts = {}) {
    const dirty = opts.dirty !== false;
    const app = $('#app');
    renderTopbar(ctx);
    renderFastMenu(ctx);
    if (!ctx.state) {
      renderTeamPicker(ctx, app);
      return;
    }
    if (dirty) ctx.scheduleAutoSave(false);
    if (ctx.activeTab === 'live' && ctx.liveSpec) {
      liveCleanup = mountLiveView(ctx, app, ctx.liveSpec);
      return;
    }
    if (ctx.activeTab === 'dashboard') renderDashboard(ctx, app);
    else if (ctx.activeTab === 'owner') renderOwnerView(ctx, app);
    else if (ctx.activeTab === 'feed') renderLeagueFeed(ctx, app);
    else if (ctx.activeTab === 'roster') renderRoster(ctx, app);
    else if (ctx.activeTab === 'staff') renderStaffView(ctx, app);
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
    writeStoredSlot(ctx.activeSlot);
    const r = await StateStore.saveSlot(ctx.activeSlot, ctx.state);
    toast(r.ok ? `已手动保存至槽位 ${ctx.activeSlot}（平时也会自动保存）` : r.msg);
  };
  $('#btnMenu').onclick = () => showSaveMenuModal(ctx);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && ctx.state) ctx.scheduleAutoSave(true);
  });
  window.addEventListener('pagehide', () => {
    if (ctx.state) ctx.scheduleAutoSave(true);
  });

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

async function boot() {
  bindGlobalControls();
  // Auto-resume last active slot on page refresh so progress is never lost!
  const slot = readStoredSlot();
  const loaded = await StateStore.loadSlot(slot);
  if (loaded.ok && loaded.state) {
    ctx.activeSlot = slot;
    ctx.setState(loaded.state, { skipSave: true });
    toast(`已自动恢复槽位 ${slot} 存档（${loaded.state.date}）`, 2600);
    return;
  }
  // Fallback: if slot 1..4 has any save, auto-load the most recently saved one
  const slots = (await StateStore.listSlots()).filter((s) => !s.empty)
    .sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')));
  if (slots.length) {
    const recent = await StateStore.loadSlot(slots[0].slot);
    if (recent.ok && recent.state) {
      ctx.activeSlot = slots[0].slot;
      writeStoredSlot(ctx.activeSlot);
      ctx.setState(recent.state, { skipSave: true });
      toast(`已自动恢复槽位 ${ctx.activeSlot} 存档（${recent.state.date}）`, 2600);
      return;
    }
  }
  ctx.refresh();
}

window.__HOOPS__ = ctx;
boot();
