// Skill slots (owner 2026-12-05: "ปรับระยะสกิว เปลี่ยนสกิว"): a weapon's Q / E / R running another weapon's skill, as the World
// Editor sets it (SKILL_SLOT in a.js · ข้อมูลเกม → สกิลอาวุธ → ใช้สกิลของ). For the moment of the cast the hero holds that skill's
// weapon in that skill's slot, at this slot's level (no higher than the skill goes) and with this slot's cooldown; then
// everything goes back, and the cooldown the skill set lands on this slot. The skill's own code, mana cost, range and power
// apply as they are; the slot's rune too (t1.js castX wraps this). Loaded after every pack that wraps cast0 (summoner.js), so
// any slot may borrow from any weapon, fused and summoner ones included.
// casts of a borrowed skill that went through, this page / room (the server's tests read it)
const SKILL_SLOT_USE = { casts: 0 };
(function () {
  if (typeof cast0 !== 'function' || typeof slotOf !== 'function') return;
  const c0 = cast0;
  cast0 = function (u, i, ap) {
    if (!u || !u.wk || !SK[u.wk]) return c0.apply(this, arguments);
    const [w, j] = slotOf(u.wk, i);
    if (w === u.wk && j === i) return c0.apply(this, arguments);
    const wk = u.wk, L = u.skl[j], C = u.cd[j], lv = u.skl[i] | 0;
    u.wk = w; u.skl[j] = lv ? Math.min(lv, SK[w][j].cd.length) : 0; u.cd[j] = u.cd[i];
    let cd = 0;
    try { const ok = c0.call(this, u, j, ap); if (ok) SKILL_SLOT_USE.casts++; return ok }
    finally { cd = u.cd[j]; u.wk = wk; u.skl[j] = L; u.cd[j] = C; u.cd[i] = cd }
  };
})();
