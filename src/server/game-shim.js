// A per-room stand-in for the browser, so the game script (src/server/gen/arena-game.js) runs its host code inside a Durable
// Object. Nothing is drawn: elements remember what is written to them, canvases accept every call, THREE is an inert value
// (R3 never starts), and the room's timers are tracked so a finished room can stop them all. Every room gets its own copy:
// rooms that share an isolate share none of this state.
const noop = () => {};
// THREE stand-in: any property, call or construction gives back the same inert value; it reads as 0 and iterates as empty
const inert = new Proxy(function () {}, {
  get: (t, k) => k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator ? function* () {} : k === 'then' ? undefined : k === 'length' ? 0 : inert,
  set: () => true, apply: () => inert, construct: () => inert, has: () => false, deleteProperty: () => true
});

function makeStyle() {
  return new Proxy({ setProperty: noop, removeProperty: noop, getPropertyValue: () => '' }, { get: (o, k) => k in o ? o[k] : '', set: (o, k, v) => (o[k] = v, true) });
}
function classList() {
  const s = new Set();
  return { add: (...a) => a.forEach(x => s.add(x)), remove: (...a) => a.forEach(x => s.delete(x)), contains: x => s.has(x), replace: (a, b) => { s.delete(a); s.add(b) },
    toggle: (x, f) => { const on = f === undefined ? !s.has(x) : !!f; on ? s.add(x) : s.delete(x); return on }, get length() { return s.size }, [Symbol.iterator]: () => s[Symbol.iterator]() };
}
function ctx2d() {
  return new Proxy({}, { get: (o, k) => {
    if (k in o) return o[k];
    if (k === 'measureText') return () => ({ width: 0, actualBoundingBoxAscent: 0, actualBoundingBoxDescent: 0 });
    if (k === 'getImageData' || k === 'createImageData') return (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(4, (w | 0) * (h | 0) * 4)), width: w, height: h });
    if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createConicGradient' || k === 'createPattern') return () => ({ addColorStop: noop });
    if (k === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    if (k === 'canvas') return makeEl('canvas');
    return noop;
  }, set: (o, k, v) => (o[k] = v, true) });
}
function makeEl(tag, id) {
  const kids = [];
  const base = {
    tagName: String(tag || 'div').toUpperCase(), id: id || '', style: makeStyle(), classList: classList(), dataset: {}, children: kids, childNodes: kids,
    value: '', textContent: '', innerHTML: '', innerText: '', checked: false, disabled: false, hidden: false, width: 300, height: 150, offsetWidth: 0, offsetHeight: 0,
    clientWidth: 1280, clientHeight: 720, scrollTop: 0, parentNode: null, nextSibling: null, previousSibling: null, nextElementSibling: null, files: [], options: [], selectedIndex: 0,
    get firstChild() { return kids[0] || (kids[0] = makeEl('span')) }, get lastChild() { return kids[kids.length - 1] || (kids[0] = makeEl('span')) },
    get firstElementChild() { return this.firstChild }, get lastElementChild() { return this.lastChild },
    appendChild(c) { kids.push(c); if (c && typeof c === 'object') try { c.parentNode = this } catch (e) {} return c }, append(...c) { c.forEach(x => this.appendChild(x)) }, prepend(...c) { kids.unshift(...c) },
    removeChild(c) { const i = kids.indexOf(c); if (i >= 0) kids.splice(i, 1); return c }, remove: noop, replaceChildren(...c) { kids.length = 0; kids.push(...c) }, insertBefore(c) { kids.push(c); return c },
    replaceWith: noop, before: noop, after: noop, insertAdjacentHTML: noop, insertAdjacentElement: noop, cloneNode() { return makeEl(tag) },
    setAttribute(k, v) { this['@' + k] = String(v) }, getAttribute(k) { return this['@' + k] ?? null }, removeAttribute(k) { delete this['@' + k] }, hasAttribute(k) { return ('@' + k) in this }, toggleAttribute: noop,
    addEventListener: noop, removeEventListener: noop, dispatchEvent: () => true, focus: noop, blur: noop, click() { if (typeof this.onclick === 'function') this.onclick({}) }, select: noop,
    querySelector: () => makeEl('div'), querySelectorAll: () => [], getElementsByTagName: () => [], getElementsByClassName: () => [], closest: () => makeEl('div'), matches: () => false, contains: () => false,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 1280, bottom: 720, width: 1280, height: 720, x: 0, y: 0 }), getClientRects: () => [],
    getContext: k => k === '2d' ? ctx2d() : null, toDataURL: () => 'data:,', toBlob: noop, requestFullscreen: () => Promise.resolve(), scrollIntoView: noop,
    animate: () => ({ finished: Promise.resolve(), cancel: noop }), showModal: noop, close: noop, play: () => Promise.resolve(), pause: noop, load: noop,
    setPointerCapture: noop, releasePointerCapture: noop, attachShadow() { return makeEl('div') }, decode: () => Promise.resolve()
  };
  return new Proxy(base, { get: (o, k) => k in o ? o[k] : (typeof k === 'string' && k.startsWith('on') && k !== 'onclick') ? null : undefined, set: (o, k, v) => (o[k] = v, true) });
}

export function makeBrowser() {
  const els = new Map(), store = new Map(), timers = new Set(), intervals = new Set();
  // a page script that throws in a timer only loses that call; a few reports are logged so the cause can be found
  let errs = 0;
  const safe = (f, a) => { try { f(...a) } catch (e) { if (errs++ < 20) console.error('room script', e && e.stack || e) } };
  const byId = id => { if (!els.has(id)) els.set(id, makeEl('div', id)); return els.get(id) };
  const document = {
    getElementById: byId, createElement: t => makeEl(t), createElementNS: (n, t) => makeEl(t), createTextNode: t => ({ textContent: t }), createDocumentFragment: () => makeEl('fragment'),
    querySelector: () => null, querySelectorAll: () => [], getElementsByTagName: () => [], getElementsByClassName: () => [], addEventListener: noop, removeEventListener: noop,
    body: makeEl('body'), head: makeEl('head'), documentElement: makeEl('html'), readyState: 'complete', visibilityState: 'visible', hidden: false,
    fonts: { ready: Promise.resolve(), load: () => Promise.resolve(), add: noop }, exitFullscreen: () => Promise.resolve(), fullscreenElement: null, activeElement: null,
    title: '', cookie: '', createEvent: () => ({ initEvent: noop })
  };
  const storage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => { store.set(k, String(v)) }, removeItem: k => { store.delete(k) }, clear: () => store.clear(),
    key: i => [...store.keys()][i] ?? null, get length() { return store.size } };
  const G = {
    document, localStorage: storage, sessionStorage: storage, THREE: inert,
    location: { href: 'https://server.invalid/', origin: 'https://server.invalid', protocol: 'https:', host: 'server.invalid', hostname: 'server.invalid', pathname: '/', search: '?mp=off', hash: '', replace: noop, reload: noop, assign: noop },
    navigator: { userAgent: 'ArenaRoomServer', language: 'th', languages: ['th'], maxTouchPoints: 0, hardwareConcurrency: 4, deviceMemory: 8, onLine: true, vibrate: noop,
      clipboard: { writeText: () => Promise.resolve() }, getGamepads: () => [] },
    innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
    screen: { width: 1280, height: 720, orientation: { lock: () => Promise.resolve(), addEventListener: noop } },
    matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop, addListener: noop, removeListener: noop }),
    getComputedStyle: () => makeStyle(), requestAnimationFrame: () => 0, cancelAnimationFrame: noop, addEventListener: noop, removeEventListener: noop, dispatchEvent: () => true,
    Image: function () { return makeEl('img') }, Audio: function () { return makeEl('audio') }, Path2D: function () { return { addPath: noop, moveTo: noop, lineTo: noop, arc: noop, rect: noop, closePath: noop } },
    MutationObserver: function () { return { observe: noop, disconnect: noop, takeRecords: () => [] } },
    ResizeObserver: function () { return { observe: noop, disconnect: noop, unobserve: noop } }, CanvasRenderingContext2D: function () {},
    // the menu asks for the page language; text stays as written (Thai), the players' pages translate it
    ArenaLanguage: new Proxy({ language: 'th' }, { get: (o, k) => k in o ? o[k] : x => x }),
    alert: noop, confirm: () => false, prompt: () => null, open: noop, scrollTo: noop, speechSynthesis: { speak: noop, cancel: noop, getVoices: () => [] },
    // the room's own timers: dispose() ends every one when the room closes
    setTimeout: (f, ms, ...a) => { const id = setTimeout(() => { timers.delete(id); safe(f, a) }, ms); timers.add(id); return id },
    clearTimeout: id => { timers.delete(id); clearTimeout(id) },
    setInterval: (f, ms, ...a) => { const id = setInterval(() => safe(f, a), ms); intervals.add(id); return id },
    clearInterval: id => { intervals.delete(id); clearInterval(id) },
    dispose() { for (const id of timers) clearTimeout(id); for (const id of intervals) clearInterval(id); timers.clear(); intervals.clear(); els.clear() }
  };
  // window: the browser globals above, plus accessors the generated module links to its own variables (window.X and X agree)
  G.window = Object.create(G);
  G.link = acc => Object.defineProperties(G.window, Object.getOwnPropertyDescriptors(acc));
  return G;
}
