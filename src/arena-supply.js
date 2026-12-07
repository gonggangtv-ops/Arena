// Supply drops (owner 2026-12-02: "ทำ 1 2 9" · 1 = กล่องเสบียงจากฟ้า): three times a match a crate of legendary / SSR gear
// comes down on a parachute at a random open spot inside the next safe circle. Everyone is told 25 s before it lands and
// sees it on the minimap, an arrow at the screen edge and a pillar of gold light, so the middle of the match gets a fight.
// Host-authoritative like the chests: {t:'sup',i,x,y,l} a crate is on its way (l = gameT it lands) · {t:'supl',i} it landed ·
// {t:'supo',i,by} someone opened it (the loot is ordinary items on the ground around it). The open button, the F key and
// bots reach it through boxNear / openBox with ids from SUP.BASE up. A rejoin brings the crates back (arena-rejoin.js parts).
// AT: up to six drop times (gameT seconds, 0 = none) · WARN: told this long before it lands · FALL: the last seconds of its fall ·
// ALIVE: heroes still standing for a drop · SSR: chance its weapon / armour is SSR (else legendary) · GOLD: gold coins in it ·
// TOME: chance of a tome. All of them are set in the World Editor (ข้อมูลเกม → เหตุการณ์ในแมตช์); the host's values count.
const SUP = { list: [], next: 0, AT: [150, 300, 450, 0, 0, 0], WARN: 25, FALL: 8, ALIVE: 3, SSR: .35, GOLD: 3, TOME: .45, BASE: 90000, H: 900 };
(function () {
  const landed = c => gameT >= c.l;
  const host = () => typeof net === 'undefined' || net.mode !== 'client';
  const sim = () => typeof simMode !== 'undefined' && simMode;

  // a new world: no crates
  { const sw = setupWorld; setupWorld = function () { SUP.list = []; SUP.next = 0; return sw.apply(this, arguments) } }

  // ---------------------------------------------------------------- host ----------------------------------------------------------------
  // an open spot inside the circle the storm is closing to, away from water, houses, the dungeon, the other crates and the
  // bosses' grounds (the Overlord's altar, the castle, the Snow Queen's fort, any boss or big monster still standing)
  function spot() {
    const C = WD.castle, F = WD.fort && WD.fort.castle;
    const big = units.filter(u => u.mob && !u.dead && (u.boss || u.golem || u.big || u.elite || u.ecl || u.lord));
    const camps = (WD.camps || []).filter(c => c.tier === 'ancient' || c.tier === 'eclipse');
    const ok = p => walkable(p.x, p.y, 44) && !inWater(p.x, p.y) && !houseAt(p) && !inDG(p, 120) && !blockedAt(p, 46)
      && Math.hypot(p.x - zone.x, p.y - zone.y) < zone.r - 260 && SUP.list.every(c => c.open || Math.hypot(c.x - p.x, c.y - p.y) > 900)
      && !(C && p.x > C.x - 300 && p.x < C.x + C.w + 300 && p.y > C.y - 300 && p.y < C.y + C.h + 300) && !(F && Math.hypot(p.x - F.x, p.y - F.y) < 1400)
      && camps.every(c => Math.hypot(c.x - p.x, c.y - p.y) > 1100) && big.every(u => Math.hypot(u.x - p.x, u.y - p.y) > 800);
    const R = Math.max(260, zone.tr * .8);
    for (let k = 0; k < 400; k++) {
      const a = Math.random() * 6.2832, d = Math.sqrt(Math.random()) * (k < 300 ? R : zone.r * .7), cx = k < 300 ? zone.tx : zone.x, cy = k < 300 ? zone.ty : zone.y;
      const p = { x: Math.round(cx + Math.cos(a) * d), y: Math.round(cy + Math.sin(a) * d) };
      if (ok(p)) return p;
    }
    return null;
  }
  function drop() {
    const p = spot();
    if (!p) return;
    const i = SUP.list.length;
    emit({ t: 'sup', i, x: p.x, y: p.y, l: Math.round(gameT + SUP.WARN) });
    emit({ t: 'a', s: '📦 กล่องเสบียงกำลังร่วงลงมา! ของระดับตำนานรออยู่ ดูจุดบนแผนที่', d: 4 });
    emit({ t: 'f', s: '📦 กล่องเสบียงจะลงในอีก ' + SUP.WARN + ' วินาที' });
  }
  function tick() {
    if (state !== 'play' || gameOver || sim() || !WD || !zone || MC.hunt) return;   // no crates in the Boss Hunt
    const at = SUP.AT.filter(t => t > 0).sort((a, b) => a - b);
    if (SUP.next < at.length && gameT >= at[SUP.next] - SUP.WARN) {
      SUP.next++;
      if (units.filter(u => u.hero && !u.dead).length >= SUP.ALIVE) drop();
    }
    for (const c of SUP.list) if (!c.down && landed(c)) {
      c.down = 1;
      emit({ t: 'supl', i: c.i });
      sndAt('heavy', c.x, c.y); emit({ t: 'k', a: 9, x: c.x, y: c.y });
      emit({ t: 'f', s: '📦 กล่องเสบียงลงถึงพื้นแล้ว' });
    }
  }
  // the back office drops one now (game-host.js command 'supply'): false when no open spot was found
  SUP.dropNow = () => { const n = SUP.list.length; drop(); return SUP.list.length > n };   // emit applies the 'sup' at once
  { const hu = hostUpdate; hostUpdate = function () { const r = hu.apply(this, arguments); try { tick() } catch (e) { if (!SUP.err) { SUP.err = 1; console.warn('supply', e) } } return r } }

  function open(u, i) {
    const c = SUP.list[i];
    if (!c || c.open || !landed(c) || !u || !u.hero || u.dead || dist(u, c) > u.r + 80) return;
    emit({ t: 'supo', i, by: u.id });
    burstE(c.x, c.y, '#ffd35a', 44); sndAt('chest', c.x, c.y);
    // the loot fans out in front of the crate: a legendary or SSR weapon and armour, gold, a big potion, sometimes a tome
    const at = k => ({ x: c.x + Math.cos(k * 1.26) * 62, y: c.y + Math.sin(k * 1.26) * 62 });
    dropItem(Object.assign({ k: 'w', wk: WK[Math.floor(Math.random() * WK.length)], tier: Math.random() < SUP.SSR ? 4 : 3 }, at(0)));
    dropItem(Object.assign({ k: 'r', tier: Math.random() < SUP.SSR ? 4 : 3 }, at(1)));
    if (SUP.GOLD > 0) dropItem(Object.assign({ k: 'c', n: SUP.GOLD, gold: true }, at(2)));
    dropItem(Object.assign({ k: 'p', b: 2 }, at(3)));
    if (Math.random() < SUP.TOME) dropItem(Object.assign({ k: 'i', it: 'tome' }, at(4)));
    emit({ t: 'f', s: `📦 ${u.name} เปิดกล่องเสบียง!` });
    if (isHuman(u)) fxTextFor(c.x, c.y - 70, '💎 กล่องเสบียง!', '#ffd35a', 1.8, [u.id], 1);
  }
  { const ob = openBox; openBox = function (u, id) { if ((id | 0) >= SUP.BASE) return open(u, (id | 0) - SUP.BASE); return ob.apply(this, arguments) } }
  // the open button / F key / a passing bot: a landed crate within reach counts as the nearest chest
  { const bn = boxNear; boxNear = function (u) {
      const b = bn.apply(this, arguments);
      if (!u || u.dead || !SUP.list.length) return b;
      let best = null, bd = u.r + 70;
      for (const c of SUP.list) { if (c.open || !landed(c)) continue; const d = dist(u, c); if (d < bd) { bd = d; best = c } }
      if (!best || b && dist(u, b) < bd) return b;
      return { id: SUP.BASE + best.i, x: best.x, y: best.y, supply: 1 };
    } }
  // bots near a crate go for it (the closest few, not all 31), and open it when they get there
  if (typeof botThink === 'function') {
    const bt = botThink;
    botThink = function (u, dt) {
      const ai = u.ai, dec = ai && ai.t - dt <= 0;
      const m = bt.apply(this, arguments);
      try {
        if (dec && SUP.list.length && u.wk && !ai.flee && u.hp > u.maxHp * .45 && !(ai.tgt && ai.tgt.hero && dist(u, ai.tgt) < 500)) {
          for (const c of SUP.list) {
            if (c.open || gameT < c.l - 14) continue;
            const d = dist(u, c);
            if (d > 2400 || Math.hypot(c.x - zone.x, c.y - zone.y) > zone.r - 80) continue;
            const closer = units.filter(o => o.hero && !o.dead && o !== u && dist(o, c) < d).length;
            if (closer < 5) { ai.goal = { x: c.x, y: c.y, sup: c.i }; ai.tgt = ai.tgt && ai.tgt.hero ? ai.tgt : null; break }
          }
        }
        const G = ai && ai.goal;
        if (G && G.sup !== undefined) { const c = SUP.list[G.sup]; if (!c || c.open) ai.goal = null; else if (landed(c) && dist(u, c) < u.r + 70) open(u, c.i) }
      } catch (e) {}
      return m;
    };
  }

  // --------------------------------------------------------------- every peer ---------------------------------------------------------------
  { const ae = applyEvent; applyEvent = function (e) {
      if (e && e.t === 'sup') { if (!SUP.list[e.i | 0]) SUP.list[e.i | 0] = { i: e.i | 0, x: +e.x, y: +e.y, l: +e.l, open: 0 }; return }
      if (e && e.t === 'supl') { const c = SUP.list[e.i | 0]; if (c) { c.down = 1; c.fx = 1 } return }
      if (e && e.t === 'supo') { const c = SUP.list[e.i | 0]; if (c) { c.open = 1; c.by = e.by | 0; c.fx = 2 } return }
      return ae.apply(this, arguments) } }
  // a rejoin: the crates of this match
  if (window.ArenaRejoin) ArenaRejoin.parts.push({
    get: () => ({ sp: SUP.list.filter(Boolean).map(c => [c.i, c.x, c.y, c.l, c.open ? 1 : 0, c.down ? 1 : 0]), spn: SUP.next }),
    set: rj => { if (!Array.isArray(rj.sp)) return; SUP.list = []; for (const q of rj.sp) SUP.list[q[0] | 0] = { i: q[0] | 0, x: +q[1], y: +q[2], l: +q[3], open: q[4] ? 1 : 0, down: q[5] ? 1 : 0 }; SUP.next = rj.spn | 0 } });

  // ------------------------------------------------------------------ HUD ------------------------------------------------------------------
  const live = () => SUP.list.filter(c => c && !c.open);
  // the minimap: a crate on its way pulses (with its countdown), a landed one is a gold square
  { const dm = drawMinimap; drawMinimap = function (me, s) {
      const B = dm.apply(this, arguments);
      try {
        const L = live();
        if (!L.length) return B;
        const k = B.w / WORLD, T = performance.now() / 1000;
        ctx.save(); ctx.beginPath(); ctx.rect(B.x, B.y, B.w, B.h); ctx.clip();
        for (const c of L) {
          const x = B.x + c.x * k, y = B.y + c.y * k, wait = c.l - gameT;
          ctx.strokeStyle = '#ffd35a'; ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.arc(x, y, 5 + 4 * (.5 + .5 * Math.sin(T * 5)), 0, 7); ctx.stroke();
          ctx.fillStyle = '#ffd35a'; ctx.fillRect(x - 3, y - 3, 6, 6); ctx.strokeStyle = '#3a2a08'; ctx.lineWidth = 1; ctx.strokeRect(x - 3, y - 3, 6, 6);
          if (wait > 0) { ctx.font = `bold ${8.5 * s}px system-ui,sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(0,0,0,.8)';
            const t = Math.ceil(wait) + ''; ctx.strokeText(t, x, y - 7); ctx.fillStyle = '#ffe9a8'; ctx.fillText(t, x, y - 7) }
        }
        ctx.restore();
      } catch (e) {}
      return B } }
  // the screen: an arrow at the edge toward a crate that is off screen; over the spot itself, the countdown
  { const dh = drawHUD; drawHUD = function () {
      const r = dh.apply(this, arguments);
      try {
        const me = ME(), L = live();
        if (!me || !L.length || state !== 'play') return r;
        const s = UI.s, F = listener() || me;
        ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
        for (const c of L) {
          const p = w2s(c.x, c.y), wait = c.l - gameT, on = p.ok && p.x > 40 && p.x < W - 40 && p.y > 60 && p.y < H - 60;
          const txt = wait > 0 ? `📦 ${Math.ceil(wait)} วิ` : '📦';
          if (on) {
            if (wait > 0) { ctx.font = `bold ${13 * s}px system-ui,sans-serif`; ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.strokeText(txt, p.x, p.y - 30 * s); ctx.fillStyle = '#ffe9a8'; ctx.fillText(txt, p.x, p.y - 30 * s) }
            continue;
          }
          // off screen: an arrow on a ring round the hero (clear of the HUD along the edges), pointing at it
          const o = w2s(F.x, F.y), a = Math.atan2(c.y - F.y, c.x - F.x), ca = Math.cos(a), sa = Math.sin(a), R = Math.min(W, H) * .3;
          const x = clamp((o.ok ? o.x : W / 2) + ca * R, 70 * s, W - 70 * s), y = clamp((o.ok ? o.y : H / 2) + sa * R * .8, 90 * s, H - 90 * s);
          ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.fillStyle = '#ffd35a'; ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(16 * s, 0); ctx.lineTo(4 * s, -8 * s); ctx.lineTo(4 * s, 8 * s); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
          ctx.font = `bold ${12 * s}px system-ui,sans-serif`; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.8)';
          const lx = x - ca * 22 * s, ly = y - sa * 18 * s; ctx.strokeText(txt, lx, ly); ctx.fillStyle = '#ffe9a8'; ctx.fillText(txt, lx, ly);
        }
        ctx.restore();
      } catch (e) {}
      return r } }

  // ------------------------------------------------------------------- 3D -------------------------------------------------------------------
  if (typeof R3 === 'undefined' || typeof THREE === 'undefined') return;
  const T = THREE, P = R3;
  const mats = R => SUP.mats || (SUP.mats = {
    wood: new T.MeshStandardMaterial({ color: '#6a4426', roughness: .82, metalness: 0 }),
    gold: new T.MeshStandardMaterial({ color: '#e8b846', roughness: .3, metalness: .85 }),
    gem: new T.MeshStandardMaterial({ color: '#8ff4ff', roughness: .2, emissive: '#36d6ff', emissiveIntensity: 2 }),
    cloth: new T.MeshStandardMaterial({ color: '#d8423a', roughness: .9, side: T.DoubleSide }),
    ring: new T.MeshBasicMaterial({ color: '#ffd35a', transparent: true, opacity: .5, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false, side: T.DoubleSide }),
    line: new T.LineBasicMaterial({ color: '#f2ecd8', transparent: true, opacity: .8 }) });
  function build(R) {
    const M = mats(R), g = new T.Group(), crate = new T.Group();
    const add = (geo, m, x, y, z, to) => { const o = new T.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = !!R.hi; o.receiveShadow = true; (to || crate).add(o); return o };
    add(new T.BoxGeometry(70, 46, 70), M.wood, 0, 23, 0);
    for (const x of [-24, 24]) add(new T.BoxGeometry(6, 48, 72), M.gold, x, 23, 0);
    add(new T.BoxGeometry(74, 4, 74), M.gold, 0, 2, 0);
    const lid = new T.Group(); lid.position.set(0, 46, -35); crate.add(lid);
    add(new T.BoxGeometry(74, 10, 74), M.wood, 0, 5, 35, lid); add(new T.BoxGeometry(76, 3, 76), M.gold, 0, 1.5, 35, lid); add(new T.BoxGeometry(14, 6, 60), M.gem, 0, 11, 35, lid);
    g.add(crate);
    // the parachute: a canopy over four cords to the crate's corners
    const chute = new T.Group();
    const can = new T.Mesh(new T.SphereGeometry(120, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2.2), M.cloth); can.position.y = 230; can.scale.y = .55; chute.add(can);
    const pts = [];
    for (const [x, z] of [[-34, -34], [34, -34], [34, 34], [-34, 34]]) pts.push(new T.Vector3(x, 48, z), new T.Vector3(x * 3, 236, z * 3));
    chute.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(pts), M.line));
    g.add(chute);
    // a pillar of gold light while it is unopened, and a ring where it will land
    const beam = new T.Mesh(new T.CylinderGeometry(15, 20, 1900, 16, 1, true), new T.MeshBasicMaterial({ color: '#ffd35a', transparent: true, opacity: .2, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false, side: T.DoubleSide })); beam.position.y = 950; beam.renderOrder = 3;
    const ring = new T.Mesh(new T.RingGeometry(120, 142, 48), M.ring); ring.rotation.x = -Math.PI / 2; ring.renderOrder = 3;
    for (const o of [g, beam, ring]) { o.userData.ownMat = 1; R.scene.add(o) }
    return { g, crate, lid, chute, beam, ring, k: 0 };
  }
  function frame(R, dt) {
    if (SUP.scene !== R.scene) { SUP.scene = R.scene; SUP.objs = new Map() }
    const O = SUP.objs, T0 = performance.now() / 1000;
    for (const [i, o] of O) if (!SUP.list[i]) { for (const m of [o.g, o.beam, o.ring]) R.scene.remove(m); O.delete(i) }
    for (const c of SUP.list) {
      if (!c) continue;
      let o = O.get(c.i);
      if (!o) { o = build(R); O.set(c.i, o) }
      const gy = R.gY(c.x, c.y), wait = Math.max(0, c.l - gameT), h = wait > 0 ? SUP.H * Math.min(1, wait / SUP.FALL) : 0;   // high up, then down in the last FALL seconds
      o.g.position.set(c.x, gy + h, c.y); o.g.rotation.y = c.i * 1.7 + (wait > 0 ? Math.sin(T0 * .9) * .25 : 0);
      o.chute.visible = wait > 0; o.ring.visible = wait > 0;
      o.ring.position.set(c.x, gy + 3, c.y); const q = 1 + .08 * Math.sin(T0 * 5); o.ring.scale.set(q, q, q);
      o.k = c.open ? Math.min(1, o.k + (dt || 0) * 3) : 0;
      o.lid.rotation.x = -1.9 * o.k;
      const L = listener(), near = L ? Math.min(1, Math.max(0, (Math.hypot(L.x - c.x, L.y - c.y) - 250) / 900)) : 1;
      o.beam.position.set(c.x, gy + 950, c.y); o.beam.visible = o.k < 1; o.beam.material.opacity = (.05 + .17 * near) * (1 + .3 * Math.sin(T0 * 3));
      o.beam.scale.x = o.beam.scale.z = 1 - o.k;
      // landing: dust; opening: sparks
      if (c.fx && R.pfxApi) {
        if (c.fx === 1) R.pfxApi.smoke({ x: c.x, y: gy + 10, z: c.y }, R.hi ? 16 : 8, '#b8a888', 90, { a: .5, size: 1.6 });
        else R.pfxApi.sparks({ x: c.x, y: gy + 50, z: c.y }, R.hi ? 30 : 14, '#ffd35a', '#ffffff', 320, 260, { life: .9 });
        c.fx = 0;
      }
      if (!c.open && wait <= 0 && dt > 0 && R.sp && Math.random() < dt * 6)
        R.sp(true, { x: c.x + rand(-30, 30), y: gy + rand(30, 70), z: c.y + rand(-30, 30), vx: rand(-8, 8), vy: rand(40, 80), vz: rand(-8, 8), l: rand(1, 1.6), s: rand(8, 14), s1: 2, c: '#ffe9a8', sp: 1, dr: .6 });
    }
  }
  const fx = P.fxExtra;
  P.fxExtra = function (Tm, dt) { const r = fx.apply(this, arguments); try { if (this.scene) frame(this, dt) } catch (e) { if (!SUP.err3) { SUP.err3 = 1; console.warn('supply 3d', e) } } return r };
})();
