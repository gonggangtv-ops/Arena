// A bounty on the kill leader (owner 2026-12-02: "ทำ 1 2 9" · 2 = ค่าหัวคนคิลเยอะสุด): the hero with the most kills (at least
// BTY.MIN, and more than anyone else) carries a bounty. Everyone sees them on the minimap wherever they are and a badge over
// their health bar; whoever brings them down gets gold and EXP that grow with their kills. A runaway leader becomes the
// target of the whole valley, so a strong player does not win as easily.
// Host-authoritative: {t:'bty',id,k} who carries it now (id 0 = nobody) · the reward is an ordinary kill plus gold / EXP.
// MIN: kills to carry it · G0 + GK × kills: the gold for bringing the carrier down · XK × kills: the EXP. Set in the World Editor
// (ข้อมูลเกม → เหตุการณ์ในแมตช์); the host's values count.
const BTY = { id: 0, k: 0, MIN: 3, G0: 60, GK: 30, XK: 60, t: 0, gold: k => BTY.G0 + BTY.GK * k, xp: k => BTY.XK * k };
(function () {
  const sim = () => typeof simMode !== 'undefined' && simMode;
  { const sw = setupWorld; setupWorld = function () { BTY.id = 0; BTY.k = 0; BTY.t = 0; return sw.apply(this, arguments) } }

  // ---------------------------------------------------------------- host ----------------------------------------------------------------
  function leader() {
    let a = null, second = 0;
    for (const u of units) {
      if (!u.hero || u.dead) continue;
      if (!a || u.kills > a.kills) { if (a) second = Math.max(second, a.kills); a = u } else second = Math.max(second, u.kills);
    }
    const cur = BTY.id && UMAP.get(BTY.id);
    // the one who has it keeps it while nobody passes them; a new leader needs to be ahead on their own
    if (cur && cur.hero && !cur.dead && cur.kills >= BTY.MIN && cur.kills >= (a ? a.kills : 0)) return cur;
    return a && a.kills >= BTY.MIN && a.kills > second ? a : null;
  }
  function tick(dt) {
    if (state !== 'play' || gameOver || sim() || MC.hunt) return;   // the Boss Hunt has no rivals to put a price on
    if ((BTY.t -= dt || 0) > 0) return;
    BTY.t = 1;
    const L = leader(), id = L ? L.id : 0, k = L ? L.kills : 0;
    if (id === BTY.id && k === BTY.k) return;
    const fresh = id && id !== BTY.id;
    emit({ t: 'bty', id, k });
    if (fresh) {
      emit({ t: 'a', s: `🎯 ค่าหัว 💰${BTY.gold(k)} · ${L.name} · คิล ${k}`, d: 3.5 });
      emit({ t: 'a', s: '🎯 คุณมีค่าหัว! ทุกคนเห็นตำแหน่งคุณบนแผนที่', d: 4, v: [id] });
      emit({ t: 'f', s: `🎯 ${L.name} มีค่าหัว (คิล ${k})` });
    }
  }
  { const hu = hostUpdate; hostUpdate = function (dt) { const r = hu.apply(this, arguments); try { tick(dt) } catch (e) { if (!BTY.err) { BTY.err = 1; console.warn('bounty', e) } } return r } }
  // the reward: whoever b.js kill() credits with the kill (the last enemy hero to hit them within 8 s)
  { const kl = kill; kill = function (t, src) {
      const was = t && t.hero && !t.dead && BTY.id && t.id === BTY.id, k = BTY.k;
      const r = kl.apply(this, arguments);
      try {
        if (was && t.dead && !(t.reviveT > 0) && !(typeof net !== 'undefined' && net.mode === 'client')) {
          const by = src && src.hero && src !== t && isEnemy(src, t) ? src : (t.lastHit && gameT - t.lastHit.time < 8 && !t.lastHit.src.dead && t.lastHit.src.hero ? t.lastHit.src : null);
          if (by) {
            const g = BTY.gold(k);
            by.gold = (by.gold || 0) + g; gainXp(by, BTY.xp(k));
            if (isHuman(by)) fxTextFor(by.x, by.y - 96, `+${g} 🪙 ค่าหัว!`, '#ffd35a', 1.9, [by.id], 1);
            emit({ t: 'f', s: `💰 ${by.name} ล่าค่าหัว ${t.name} ได้ ${g} ทอง`, v: [by.id, t.id] });
          }
          emit({ t: 'bty', id: 0, k: 0 }); BTY.t = 0;
        }
      } catch (e) {}
      return r } }

  // --------------------------------------------------------------- every peer ---------------------------------------------------------------
  { const ae = applyEvent; applyEvent = function (e) { if (e && e.t === 'bty') { BTY.id = e.id | 0; BTY.k = e.k | 0; return } return ae.apply(this, arguments) } }
  if (window.ArenaRejoin) ArenaRejoin.parts.push({ get: () => ({ bt: [BTY.id, BTY.k] }), set: rj => { if (Array.isArray(rj.bt)) { BTY.id = rj.bt[0] | 0; BTY.k = rj.bt[1] | 0 } } });

  // ------------------------------------------------------------------ HUD ------------------------------------------------------------------
  const holder = () => { const u = BTY.id && UMAP.get(BTY.id); return u && u.hero && !u.dead ? u : null };
  // the minimap: the bounty, wherever they are
  { const dm = drawMinimap; drawMinimap = function (me, s) {
      const B = dm.apply(this, arguments);
      try {
        const u = holder();
        if (!u) return B;
        const k = B.w / WORLD, x = B.x + u.x * k, y = B.y + u.y * k, T = performance.now() / 1000;
        ctx.save(); ctx.beginPath(); ctx.rect(B.x, B.y, B.w, B.h); ctx.clip();
        ctx.strokeStyle = u === me ? '#ffd35a' : '#ff4a4a'; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.arc(x, y, 6 + 3 * (.5 + .5 * Math.sin(T * 6)), 0, 7); ctx.stroke();
        ctx.font = `${10 * s}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('🎯', x, y);
        ctx.restore();
      } catch (e) {}
      return B } }
  // over the health bar: the badge with what they are worth (after arena-vitals.js has put its own bars in, at the end of the script)
  setTimeout(() => { const db = drawBars; drawBars = function (px, py, u, me, sc) {
      const r = db.apply(this, arguments);
      try {
        if (u && u.hero && u.id === BTY.id && !u.dead) {
          const txt = `🎯 ค่าหัว 💰${BTY.gold(BTY.k)}`;
          ctx.save(); ctx.font = `bold ${10.5 * sc}px system-ui,sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          const w = ctx.measureText(txt).width + 12 * sc, h = 16 * sc, x = px - w / 2, y = py - 32 * sc;
          ctx.fillStyle = 'rgba(70,8,8,.88)'; rr(x, y, w, h, h / 2); ctx.fill(); ctx.strokeStyle = '#ffd35a'; ctx.lineWidth = 1.2; ctx.stroke();
          ctx.fillStyle = '#ffe9a8'; ctx.fillText(txt, px, y + h / 2 + .5); ctx.restore();
        }
      } catch (e) {}
      return r } }, 0);
})();
