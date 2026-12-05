// Game data published live from the World Editor (owner 2026-12-05: "ตัวจัดการเกม" · publish = every new match uses it).
// The server keeps every published version (ArenaAdmin); /mp/ping names the one in use (pv). This page loads it once the
// game has loaded (the tuning catalog reads the weapon and boss tables, so not earlier), keeps a copy for the next visit and
// for Solo offline, and loads any other version a match start names (an older one a host started with). A version that
// fails the game's own checks is ignored: the build's own data stays.
const ArenaLive = (() => {
  const KEY = 'ar_live', loading = new Map(), raw = new Map();
  // settled: the server has said which version is in use and this page has it (or the server cannot be reached)
  let settled = false, settle = null;
  const settledP = new Promise(r => { settle = () => { settled = true; r() } });
  const ready = () => (typeof window !== 'undefined' && window.MoonfallLoading && MoonfallLoading.whenReady) || Promise.resolve();
  const base = () => (typeof CfT !== 'undefined' && CfT.base) || '';
  // the menu shows names and numbers from the data in use: refresh them when it changes
  const refresh = () => { try { if (state === 'menu') ArenaProject.activate(ArenaProject.forMatch()) } catch (e) {} };
  function keep(v) { try { if (v && raw.has(v)) lsSet(KEY, JSON.stringify({ v, data: raw.get(v) })); else if (!v) localStorage.removeItem(KEY) } catch (e) {} }
  function add(v, data) { ArenaProject.addVersion(v, data); raw.set(v, data); if (raw.size > 4) raw.delete(raw.keys().next().value) }
  // one version, checked by the game (true once this page has it)
  function load(v) {
    v = Number(v) || 0;
    if (!v || ArenaProject.forVersion(v)) return Promise.resolve(true);
    if (loading.has(v)) return loading.get(v);
    const b = base();
    if (!b) return Promise.resolve(false);
    // a match start waits for this: a stalled network gives up after 15 s (the host holds a loading player 30 s)
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    let timer = 0;
    const p = ready().then(() => { if (ctl) timer = setTimeout(() => ctl.abort(), 15000); return fetch(b + '/mp/project/' + v, ctl ? { signal: ctl.signal } : {}) })
      .then(r => r.ok ? r.json() : Promise.reject(Error('http ' + r.status)))
      .then(data => { add(v, data); return true })
      .catch(e => { console.warn('game data ' + v, e && e.message || e); return false })
      .finally(() => { clearTimeout(timer); loading.delete(v) });
    loading.set(v, p);
    return p;
  }
  // the version every new match uses from now on (0: the build's own)
  async function use(v) {
    v = Number(v) || 0;
    if (v && !(await load(v))) return false;
    await ready();
    ArenaProject.setLive(v); keep(v); refresh();
    return true;
  }
  // the copy from the last visit: in use at once (and in Solo offline)
  ready().then(() => {
    let c = null;
    try { c = JSON.parse(lsGet(KEY, 'null')) } catch (e) {}
    if (!c || !(c.v > 0) || !c.data || ArenaProject.liveVersion()) return;
    try { add(c.v, c.data); ArenaProject.setLive(c.v); refresh() } catch (e) { keep(0) }
  });
  // the server's answer to the game's first check names the version in use
  if (typeof CfT !== 'undefined') {
    const st = CfT.settle;
    CfT.settle = function (b) {
      const r = st.apply(this, arguments);
      const v = b ? Number(this.info && this.info.pv) || 0 : -1;
      if (v >= 0) ready().then(() => v !== ArenaProject.liveVersion() ? use(v) : 0).finally(settle);
      else if (!b) settle();
      return r;
    };
  }
  // the game's check finished before this file loaded (no server to ask: ?mp=off, an app without one)
  if (typeof CfT !== 'undefined' && CfT.base === '') settle();
  // the editor has just published (or switched to) a version it holds itself
  function published(v, data) { if (data) add(v, data); return use(v) }
  const whenSettled = ms => Promise.race([settledP, new Promise(r => setTimeout(r, ms || 8000))]);
  return { load, use, published, whenSettled, get settled() { return settled } };
})();
if (typeof window !== 'undefined') window.ArenaLive = ArenaLive;
