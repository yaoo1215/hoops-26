/* Structured event logger, inbox, news feed, and transaction ledger.
   Every eventLog entry strictly follows: { date, season, type, team, payload }. */

let seq = 1;

export function pushEvent(state, { type, team = null, payload = {} }) {
  state.eventLog = state.eventLog || [];
  const entry = {
    date: state.date || '',
    season: state.season || 2027,
    type: String(type || 'misc'),
    team: team || null,
    payload: payload && typeof payload === 'object' ? { ...payload } : {},
  };
  state.eventLog.push(entry);
  if (state.eventLog.length > 1200) {
    state.eventLog.splice(0, state.eventLog.length - 1200);
  }
  return entry;
}

export function pushInbox(state, msg) {
  state.inbox = state.inbox || [];
  const item = {
    id: `m${state.season || 2027}-${seq++}`,
    date: state.date || '',
    read: false,
    type: 'info',
    title: '',
    body: '',
    ...msg,
  };
  state.inbox.unshift(item);
  if (state.inbox.length > 150) state.inbox.length = 150;
  return item;
}

export function pushNews(state, item) {
  state.news = state.news || [];
  const entry = {
    id: `n${state.season || 2027}-${seq++}`,
    date: state.date || '',
    kind: item.kind || 'rumor',
    headline: String(item.headline || ''),
    body: String(item.body || ''),
    teams: Array.isArray(item.teams) ? item.teams.filter(Boolean) : [],
    playerId: item.playerId || null,
    grade: item.grade || null,
  };
  state.news.unshift(entry);
  if (state.news.length > 120) state.news.length = 120;
  return entry;
}

export function pushTx(state, type, text) {
  state.transactions = state.transactions || [];
  const entry = { date: state.date || '', type: String(type || '动态'), text: String(text || '') };
  state.transactions.unshift(entry);
  if (state.transactions.length > 400) state.transactions.length = 400;
  return entry;
}

export function eventsOfSeason(state, type, team = null) {
  const season = state.season;
  return (state.eventLog || []).filter((e) =>
    e && e.season === season
    && (!type || e.type === type)
    && (!team || e.team === team));
}
