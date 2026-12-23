/* State factory (schemaVersion: 1), validation, IndexedDB 4-slot storage & JSON import/export. */
import { ROSTER_DATA } from '../data/roster-2k.js';
import { RNG, clamp } from './core.js';
import { Staff } from './staff.js';
import { Condition } from './condition.js';
import { Owner } from './owner.js';
import { AILeague } from './ai-league.js';
import { Profile } from './profile.js';
import { buildSchedule } from './league.js';
import { ZH } from '../data/zh.js';

export const SCHEMA_VERSION = 1;

function blankLine() {
  return { gp: 0, min: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0 };
}

function hashStr(x) {
  let h = 0;
  for (let i = 0; i < String(x).length; i++) h = (h * 31 + String(x).charCodeAt(i)) | 0;
  return h;
}

export function createState(userTeam = 'LAL', seedNum = 20261027, gmName = '玩家总经理') {
  RNG.seed(seedNum || 20261027);
  const data = ROSTER_DATA;

  const players = data.players.map((p) => ({
    ...p,
    injDays: 0,
    injury: null,
    pst: blankLine(),
    fst: blankLine(),
    ovrStart: p.ovr,
    morale: 70,
    fatigue: 0,
    recent: [],
    moraleMod: 0,
    restNextGame: false,
    tradeRequest: false,
    st: blankLine(),
  }));

  const teams = {};
  data.teams.forEach((t) => {
    teams[t.abbr] = {
      ...t,
      wins: 0, losses: 0, pf: 0, pa: 0, streak: 0,
      tactics: { pace: 0, threeBias: 0, isoBias: 0, defScheme: 0 },
      chemistry: 70, recent: [], rotation: {}, lastGameDate: null, dead: [], tpe: [],
    };
  });

  // Veteran free agent pool (native 2K scale 68-78)
  const FA_FIRST = ['Jamal', 'Terrance', 'Reggie', 'Cory', 'Wesley', 'Dwight', 'Marcus', 'Landry', 'Troy', 'Elijah'];
  const FA_LAST = ['Crawford', 'Ross', 'Temple', 'Muscala', 'Bembry', 'Hollis', 'Nwora', 'Kaminsky', 'Dedmon', 'Bazley'];
  for (let i = 0; i < 36; i++) {
    const ovr = 68 + Math.floor(RNG.range(0, 10));
    const pos = RNG.pick(['PG', 'SG', 'SF', 'PF', 'C']);
    const big = pos === 'C' ? 1 : pos === 'PF' ? 0.7 : 0;
    const guard = pos === 'PG' ? 1 : pos === 'SG' ? 0.8 : pos === 'SF' ? 0.4 : 0;
    const r = (v) => clamp(Math.round(v + RNG.range(-3, 3)), 45, 92);
    const r3 = (v) => clamp(Math.round(v + RNG.range(-4, 4)), 40, 92);
    players.push({
      id: `fa${i}`,
      name: `${FA_FIRST[i % 10]} ${FA_LAST[Math.floor(i / 4) % 10]}`,
      team: null, pos, age: 24 + Math.floor(RNG.range(0, 11)),
      h: pos === 'C' ? 82 + RNG.int(5) : pos === 'PF' ? 79 + RNG.int(4) : 75 + RNG.int(4),
      w: 200 + RNG.int(45), college: '', exp: 3 + RNG.int(6), jersey: '', photo: '',
      salary: 0, years: 0, opt: 0, ovr,
      pot: clamp(ovr + (RNG.chance(0.3) ? RNG.int(4) : 0), ovr, 85),
      ins: r(ovr - 4 + big * 10), mid: r(ovr - 2), three: r3(ovr - 2 - big * 22), ft: r(ovr - 1),
      pass: r(ovr - 5 + guard * 7), handle: r(ovr - 5 + guard * 8 - big * 12),
      oiq: r(ovr - 4), diq: r(ovr - 8),
      pdef: r(ovr - 9 + guard * 5 - big * 8), idef: r(ovr - 10 + big * 13), reb: r(ovr - 11 + big * 16),
      spd: r(ovr - 2 + guard * 6 - big * 14), str: r(ovr - 5 + big * 11), sta: r(80), dur: r(78),
      st: blankLine(), pst: blankLine(), fst: blankLine(),
      injDays: 0, injury: null, ovrStart: ovr, morale: 70, fatigue: 0, recent: [], moraleMod: 0,
      restNextGame: false, tradeRequest: false,
    });
  }

  // Opening-night 15-man roster trim
  const cutLog = [];
  for (const t of data.teams) {
    const roster = players.filter((p) => p.team === t.abbr);
    const freeFirst = roster.filter((p) => !p.salary).sort((a, b) => b.ovr - a.ovr);
    const paid = roster.filter((p) => p.salary).sort((a, b) => b.ovr - a.ovr);
    const keep = [...paid, ...freeFirst].slice(0, 15);
    for (const p of roster) {
      if (!keep.includes(p)) {
        p.team = null; p.waived = true;
        if (t.abbr === userTeam) cutLog.push(p.name);
      }
    }
  }

  const schedule = buildSchedule(data.teams, '2026-10-20');
  Object.keys(teams).forEach((abbr) => {
    const c = Staff.finish(Staff.makeCoach(RNG, abbr === userTeam ? 0.45 : 0.2 + (Math.abs(hashStr(abbr)) % 60) / 100));
    c.salary = c.ask; c.years = 2 + (Math.abs(hashStr(`${abbr}c`)) % 3);
    teams[abbr].coach = c;
    const sc = Staff.finish(Staff.makeScout(RNG, abbr === userTeam ? 0.50 : 0.2 + (Math.abs(hashStr(`${abbr}s`)) % 60) / 100));
    sc.salary = sc.ask; sc.years = 2 + (Math.abs(hashStr(`${abbr}s2`)) % 3);
    teams[abbr].scout = sc;
  });

  const state = {
    schemaVersion: SCHEMA_VERSION,
    seed: seedNum || 20261027,
    rngState: RNG.state,
    userTeam,
    date: '2026-10-20',
    season: 2027,
    phase: 'regular',
    teams,
    players,
    picks: data.picks.map((p) => ({ ...p })),
    games: schedule,
    inbox: [{
      id: 'welcome',
      date: '2026-10-20',
      type: 'info',
      read: false,
      title: `欢迎执掌 ${ZH.team(userTeam)}`,
      body: '新赛季揭幕！请先与老板完成开季定调会谈，随后你可以自由操盘交易、关注全联盟交易流言板、或进入 2D 战术球场临场执教。',
    }],
    eventLog: [],
    news: [],
    aiProfiles: {},
    aiTradesThisSeason: 0,
    gm: {
      name: gmName || '玩家总经理',
      careerWins: 0,
      careerLosses: 0,
      titles: 0,
      seasons: 0,
      reputation: 65,
      history: [],
      firedFrom: [],
    },
    owner: null,
    staffMarket: Staff.makeMarket(RNG, 5, 5),
    transactions: cutLog.length ? [{ date: '2026-10-20', type: '裁员', text: `开季名单裁至 15 人：${cutLog.join('、')}` }] : [],
    history: [],
    deadline: '2027-02-05',
    offers: [],
    nego: [],
    draftClass: null,
    playoffs: null,
    awards: null,
    legends: [],
  };

  Condition.ensureFields(state);
  state.players.forEach((p) => Profile.ensureProfile(p));
  state.owner = Owner.createOwnerForTeam(state, userTeam, 70);
  AILeague.evaluateLeague(state, 'opening');
  return state;
}

export function validateState(state) {
  if (!state || typeof state !== 'object') return { ok: false, msg: '无效存档对象' };
  if (state.schemaVersion !== SCHEMA_VERSION) return { ok: false, msg: `不支持的存档版本（需 v${SCHEMA_VERSION}）` };
  if (!state.teams || !state.players || !state.userTeam || !state.teams[state.userTeam]) {
    return { ok: false, msg: '存档缺少核心球队或球员数据' };
  }
  state.eventLog = state.eventLog || [];
  state.news = state.news || [];
  state.aiProfiles = state.aiProfiles || {};
  state.gm = state.gm || { name: '玩家总经理', careerWins: 0, careerLosses: 0, titles: 0, seasons: 0, reputation: 65, history: [], firedFrom: [] };
  if (!state.owner) state.owner = Owner.createOwnerForTeam(state, state.userTeam, 70);
  Condition.ensureFields(state);
  state.players.forEach((p) => Profile.ensureProfile(p));
  if (state.rngState) RNG.state = state.rngState;
  return { ok: true, state };
}

// ---------- IndexedDB 4-slot storage ----------
const DB_NAME = 'hoops_ng_saves_v1';
const STORE = 'slots';
export const MAX_SLOTS = 4;

function openDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB unavailable')); return; }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'slot' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveSlot(slot, state, label = '') {
  const s = clamp(Number(slot) || 1, 1, MAX_SLOTS);
  state.rngState = RNG.state;
  const t = state.teams[state.userTeam] || { wins: 0, losses: 0 };
  const record = {
    slot: s,
    savedAt: new Date().toISOString(),
    label: label || `${ZH.teamShort(state.userTeam)} ${state.season - 1}-${String(state.season).slice(2)}`,
    meta: {
      userTeam: state.userTeam,
      teamName: ZH.team(state.userTeam),
      season: state.season,
      date: state.date,
      phase: state.phase,
      record: `${t.wins}-${t.losses}`,
      trust: state.owner ? state.owner.trust : 70,
    },
    data: JSON.stringify(state),
  };
  try {
    const db = await openDB();
    await new Promise((res, rej) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(record);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
    return { ok: true, meta: record.meta };
  } catch (err) {
    return { ok: false, msg: String(err && err.message || err) };
  }
}

export async function loadSlot(slot) {
  const s = clamp(Number(slot) || 1, 1, MAX_SLOTS);
  try {
    const db = await openDB();
    const rec = await new Promise((res, rej) => {
      const tx = db.transaction(STORE, 'readonly');
      const r = tx.objectStore(STORE).get(s);
      r.onsuccess = () => res(r.result || null);
      r.onerror = () => rej(r.error);
    });
    if (!rec || !rec.data) return { ok: false, msg: `槽位 ${s} 为空` };
    const parsed = JSON.parse(rec.data);
    return validateState(parsed);
  } catch (err) {
    return { ok: false, msg: String(err && err.message || err) };
  }
}

export async function listSlots() {
  try {
    const db = await openDB();
    const all = await new Promise((res, rej) => {
      const tx = db.transaction(STORE, 'readonly');
      const r = tx.objectStore(STORE).getAll();
      r.onsuccess = () => res(r.result || []);
      r.onerror = () => rej(r.error);
    });
    const map = new Map(all.map((x) => [x.slot, x]));
    const out = [];
    for (let i = 1; i <= MAX_SLOTS; i++) {
      const rec = map.get(i);
      out.push(rec ? { slot: i, savedAt: rec.savedAt, label: rec.label, meta: rec.meta, empty: false } : { slot: i, empty: true });
    }
    return out;
  } catch {
    return Array.from({ length: MAX_SLOTS }, (_, i) => ({ slot: i + 1, empty: true }));
  }
}

export async function deleteSlot(slot) {
  const s = clamp(Number(slot) || 1, 1, MAX_SLOTS);
  try {
    const db = await openDB();
    await new Promise((res, rej) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(s);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, msg: String(err && err.message || err) };
  }
}

export function exportJSON(state) {
  state.rngState = RNG.state;
  return JSON.stringify(state);
}

export function importJSON(jsonText) {
  try {
    const parsed = JSON.parse(jsonText);
    return validateState(parsed);
  } catch (err) {
    return { ok: false, msg: `JSON 解析失败：${err.message}` };
  }
}

export const StateStore = {
  SCHEMA_VERSION, MAX_SLOTS, createState, validateState,
  saveSlot, loadSlot, listSlots, deleteSlot, exportJSON, importJSON,
};
