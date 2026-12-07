# AGENTS.md — กติกาทำงานร่วมกัน (Codex + Claude)

โปรเจกต์นี้มี AI 2 ตัวทำงานใน repo เดียวกัน: **Codex** และ **Claude** เจ้าของโปรเจกต์คือผู้ตัดสินใจสุดท้าย
ทั้งสองตัวต้องอ่านไฟล์นี้และ `HANDOFF.md` ก่อนเริ่มงานทุกครั้ง ตอบผู้ใช้เป็นภาษาไทย

## โครงสร้าง
- `src/` — **ซอร์สจริง** แก้ที่นี่เท่านั้น
  - `a.js` ข้อมูล/แผนที่ · `b.js` ระบบเกม (host) · `c.js` ออนไลน์+HUD · `r3`–`r12.js` ภาพ 3D · `t1.js` ระบบ Cursed Realm · `d.js` เมนู/ตั้งค่า
  - `celestial-*`, `moonfall-*` = ไฟล์แยกที่ก๊อปไป `app/src/main/assets/` ตรงๆ (ไม่ได้รวมใน html) · index ใช้ `celestial-assets.js` `celestial-theme.css` `moonfall-village/ui/menu/inventory/loading` · `celestial-render.js` `moonfall-collision-data/environment/biome.js` ใช้แค่ cursed
  - `build.py` รวมไฟล์ (ตัวแปร `CURSED` = ระบบเกมใหม่, `MOON` = ฉาก Moonfall):
    - `python3 build.py` → `index.html` **Arena Royale**: ระบบทั้งหมดของ Cursed Realm (เหรียญ ร้านค้า อาวุธสุ่มลักษณะ/รูน สกิลพิเศษ หลบ/ป้องกัน 5 ภูมิภาค UI/เมนู/หน้าโหลด) + ฉากเดิม + บ้าน Meshy (CURSED=true, MOON=false)
    - `python3 build.py cursed` → `cursed.html` **The Cursed Realm**: ระบบเดียวกัน + ฉาก Moonfall (CURSED=true, MOON=true) — **เลิกดูแลแล้ว ไม่ต้อง build** (ข้อ 0)
    - `python3 build.py classic` → `classic.html` เกมเดิม v2.5 ไว้อ้างอิง (ไม่ deploy)
- `src/server/arena-server.js` — เซิร์ฟเวอร์ออนไลน์บน Cloudflare (Worker + Durable Objects `ArenaRoom` `ArenaLobby`) `wrangler.json` ที่รากของ repo deploy มันพร้อมไฟล์เกม · ทดสอบด้วย `npx wrangler dev`
  - `src/admin.html` — หน้าหลังบ้าน API `/mp/admin/*` ต้องใช้ secret `ADMIN_PASSWORD` ห้ามใส่รหัสในโค้ด · Durable Object `ArenaAdmin` เก็บสถานะห้อง สถิติ การตั้งค่า
    · หน้าจอหลังบ้านอยู่ที่ `src/admin-dash.js` + `src/admin-dash.css` ชุดเดียว ใช้ทั้ง admin.html (build.py ใส่แทน `/*@admin-dash.css*/` `/*@admin-dash.js*/`) และแท็บของตัวจัดการเกมใน World Editor (pack-editor.mjs, id ขึ้นต้น `adm-`) — เพิ่ม/แก้ส่วนหลังบ้านที่ admin-dash.js ไม่ใช่ใน admin.html · กฎ CSS อยู่ใต้ `#admDash` เท่านั้น และต้องตั้งซ้ำทุก property ที่ CSS ของเกมตั้งไว้กับ class ชื่อเดียวกัน (`.row` `.msg` `.empty` `.tip` และ `input` จัดกลาง) · ข้อความใช้ `t(ไทย, อังกฤษ)`
  - อันดับผู้เล่น: Durable Object `ArenaStats` (SQLite) + `GET /mp/rank` · บัญชี guest `ar_acct` ส่งใน hello ของห้องเซิร์ฟเวอร์ ArenaRoom ตัดออกก่อนถึงเกม (token ห้ามหลุดไปที่อื่น เก็บแค่ hash) · นับเฉพาะผลจาก simulation ของเซิร์ฟเวอร์ (`results()` ใน game-host.js) · UI: `src/arena-ranks.js`
  - กลับเข้าแมตช์: `src/arena-rejoin.js` (ตั๋ว `ar_rejoin`, hello `rj:1`, `hostRejoin` ส่ง start + `rj` สภาพโลก) · ถ้าเพิ่มสิ่งที่เปลี่ยนได้ในโลกระหว่างแมตช์ (เช่น สิ่งที่ทำลายได้) ต้องเพิ่มใน `rjState()` ด้วย ไม่งั้นคนที่กลับเข้ามาจะเห็นของเดิม
  - เหตุการณ์กลางแมตช์: `src/arena-supply.js` (กล่องเสบียง `SUP`) `src/arena-bounty.js` (ค่าหัว `BTY`) host ตัดสินแล้ว emit ให้ทุกเครื่อง ลงทะเบียนสภาพไว้ใน `ArenaRejoin.parts` · สถิติอาวุธ: `results().weapons` ใน game-host.js → `ArenaStats.weapons` → `/mp/admin/weapons`
  - ค่าที่ปรับได้จาก World Editor อยู่ใน `arena-catalog.js` (bind กับตารางของเกม: `SUP` `BTY` `DROP` `RANK_POINTS` `LOOT` `LOOT_ODDS` `BOTX` ฯลฯ) · ตัวเลขใหม่ที่อยากให้ปรับได้ ให้ย้ายไปอยู่ในตารางแล้ว bind ไม่ใช่เขียนตัวเลขตรงในโค้ด · ห้ามเปลี่ยน/ลบ path ที่มีอยู่ (เวอร์ชันที่เผยแพร่แล้วจะไม่ผ่านการตรวจ) · ของตอนสร้างโลก (a.js) ปรับได้แค่ค่าที่ไม่เปลี่ยนจำนวนการสุ่ม/จำนวนของ
  - สกิลของช่อง: อ่านด้วย `skillOf(อาวุธ,ช่อง)` / `powerOf` / `slotOf` (a.js) ไม่ใช่ `SK[อาวุธ][ช่อง]` ตรงๆ เพราะเจ้าของตั้งให้ช่องใช้สกิลของอาวุธอื่นได้ (`SKILL_SLOT`) · การร่ายผ่าน `arena-skill-slots.js` ที่ห่อ cast0 ไว้ชั้นนอกสุด: แพ็กใหม่ที่ห่อ cast0 ต้องโหลดก่อนไฟล์นี้ · ตัวเลขพื้นที่ของสกิลใหม่ให้ใส่ใน SKV (ปรับได้ใน Editor) ไม่ใช่เขียนตายตัวใน cast
  - สั่งการแมตช์สด: `POST /mp/admin/room` → `ArenaRoom.adminCommand/adminKick` → `game.command()` (game-host.js) · เวลากลางวัน/กลางคืนอ่านผ่าน `dayClock()` / `isNight()` (b.js) ห้ามคำนวณ `gameT%(DAY+NIGHT)` เอง เพราะหลังบ้านเลื่อนนาฬิกาได้ (`DN_OFF` ส่งใน snapshot เป็น `dn`) · แบนอยู่ในตาราง `bans` ของ ArenaAdmin
  - วัตถุที่เจ้าของเพิ่ม/ลบบนแผนที่ (`objects` ของโปรเจกต์ → `ArenaProject.placeObjects` → `addObject/removeObject` ใน arena-population.js): วัตถุที่ลบ**ยังอยู่ใน list** พร้อม `gone:1` (ห้ามลบออกจาก array เพราะ path `boxes.N` ของ layout และ id จะเลื่อน) ที่เพิ่มต่อท้าย list (`added:1`) · โค้ดใหม่ที่วนกล่อง/หินชน/พ่อค้า/จุดเกิด/ไอเทมของ `WD` ต้องข้ามตัวที่ `gone` · วางแบบทั้งหมดหรือไม่มีเลย (ไม่ผ่าน = ย้อนกลับ แล้วเก็บเหตุผลใน `layoutIssue`)
  - โหมดล่าบอส (`src/arena-hunt.js` + `.css`): แมตช์ที่ `MC.hunt` = 1 ไม่ใช่ battle royale · ระบบที่มีไว้สำหรับ BR (วงบีบ กล่องเสบียง ค่าหัว กระโดดร่ม อันดับ/หน้าจบ ตกรอบ) ต้องเช็ก `MC.hunt` แล้วไม่ทำงาน · ฮีโร่ล้มใน `kill()` ส่งต่อให้ `ArenaHunt.down` (ห้ามเพิ่มโค้ดตกรอบ/ดรอปของก่อนจุดนั้น) · เพดานเลเวลคือ `MAXL` (let, setupWorld ตั้งต่อแมตช์) ห้ามเขียน 18 ตายตัว · บอสที่ติด `m.hk` มีความแกร่งคงที่ (campTick ห้ามโตเกินนั้น) · ตัวละครเก็บใน `localStorage ar_hunt` (v1): ช่องใหม่ของฮีโร่ที่ควรติดตัวข้ามวันต้องเพิ่มทั้ง `put/give/check` ใน arena-hunt.js
    · สู้บอส (`src/arena-hunt-boss.js`): wrapper `hostUpdate` ของไฟล์นี้อยู่นอกสุดและหยุดทั้งโลกระหว่างคัตซีนตอนเล่นคนเดียว (wrapper ใหม่ของ hostUpdate ที่ต้องทำงานทุกเฟรมให้ใส่ก่อนไฟล์นี้ใน build.py หรือรู้ว่าจะไม่ถูกเรียกช่วงนั้น) · กล้องคัตซีนผ่าน `ArenaHuntBoss.cine()` ใน r4.js ({x,y,yaw,el,k,lift}; ระหว่างคัตซีน r4 ไม่วาดแถบเลือดเหนือหัว) · บอสใหม่ในโหมดล่าบอสต้องมีความสูงใน `HUNTB.CAM` (ไม่มี = r×5) ไม่งั้นคัตซีนอาจเห็นแค่ขา ·
    · เล่นกับเพื่อน (ช่วง 3): ห้องสร้างด้วยรหัสที่ `net.cfg.hunt` = 1 · ตัวละครของเพื่อนอยู่ที่ host ใน `u.hs` (ใช้ `ArenaHunt.saveOf(u)` เสมอ ห้ามแตะ `ArenaHunt.state` ตรงๆ ถ้าหมายถึงฮีโร่คนอื่น) และกลับไปเครื่องเพื่อนด้วย `{t:'hs'}` · ข้อมูลใหม่ที่จอเพื่อนต้องใช้ระหว่างสู้บอสต้องใส่ใน `hu` ของ snapshot (arena-hunt-boss.js `huSnap`/`fromSnap`) · ระบบที่ฝั่งเพื่อนรอ/บล็อกตอนเริ่มแมตช์ (`clientStart2`) ต้องดู `d.cfg.hunt` · ฟังก์ชันที่ประกาศในบล็อกของไฟล์อื่น (เช่น `feelWindOf` ใน arena-feel.js) ห่อจากข้างนอกแล้วการเรียกภายในบล็อกไม่ผ่าน wrapper — แก้ผลลัพธ์ทีหลังแทน
  - ตัวนับโควตาในหลังบ้าน: Durable Object ใหม่หรือ RPC ใหม่ต้องนับด้วย (`this.use.rq++` ในห้อง, `meter()` ใน DO อื่น, `hit()` ใน ArenaAdmin)
  - ข้อมูลเกมที่เผยแพร่จาก World Editor (ตัวจัดการเกม `src/editor-manager.js`): ArenaAdmin ตาราง `projects` + `conf.pv` · `GET /mp/project/<v>` · client `src/arena-live.js` · start ของทุกแมตช์มี `pv` ให้ทุกเครื่องสร้างโลกจากเวอร์ชันเดียวกัน · โค้ดเกมอ่านข้อมูลโปรเจกต์ผ่าน `ArenaProject.forMatch()`/`forVersion(pv)` เท่านั้น (อ่าน `ArenaProject.published` ตรงๆ = ข้ามค่าที่เจ้าของเผยแพร่) · ค่าใหม่ที่เพิ่มในโปรเจกต์ต้องผ่าน `validate()` เพราะเวอร์ชันที่เผยแพร่ถูกตรวจด้วยกฎเดียวกันทั้ง client และห้องเซิร์ฟเวอร์
  - `src/server/gen/arena-game.js` — **ไฟล์ที่ build.py สร้าง** (เกมชุดเดียวกับ index.html ห่อเป็นฟังก์ชันให้ห้องจับคู่ด่วนบนเซิร์ฟเวอร์รัน) ห้ามแก้มือ commit พร้อม index.html ทุกครั้ง · `game-shim.js` แทน DOM/three.js ฝั่งเซิร์ฟเวอร์ · `game-host.js` ต่อท้ายเกมใน scope เดียวกัน
- `app/src/main/assets/` — ไฟล์ที่ deploy (HTML ที่ build แล้ว, lib, `assets/meshy/*.glb`, `assets/ui/*`, เพลง)
- `moonfall-docs/` — รายงาน สคริปต์ทดสอบ และวิธีย่อโมเดล
- `.github/workflows/pages.yml` — push ขึ้น `main` แล้ว deploy ไป branch `gh-pages` อัตโนมัติ (ก๊อปไฟล์ทีละชื่อ: เพิ่มไฟล์ใหม่ต้องเพิ่มในนี้ด้วย)

## กติกาสำคัญ
0. **เจ้าของสั่ง 2026-11-23: เลิกยุ่งกับ `cursed.html` ไปเลย — ทำงานเฉพาะ `index.html` (Arena Royale)** ไม่ต้อง build `cursed` ไม่ต้องทดสอบ ไม่ต้องแก้ให้เข้ากับ cursed
   · `app/src/main/assets/cursed.html` ที่ deploy อยู่ค้างไว้ที่เวอร์ชันสุดท้าย (PR #47) อย่า build ทับ · ไฟล์ร่วม (manifest, `celestial-assets.js`, `moonfall-*`, โมเดล) แก้ได้ตามที่ index ต้องการ ไม่ต้องเช็กว่า cursed ยังเปิดได้
   (แทนคำสั่ง 2026-11-17 ที่ให้หยุดพัฒนา cursed ชั่วคราวแต่ยัง build ผ่านและเปิดเล่นได้)
1. **ห้ามแก้หรือเปิด PR เข้า `gh-pages`** มันถูกเขียนทับทุกครั้งที่ deploy — PR ต้อง base = `main`
2. **ห้ามแก้ `index.html` / `cursed.html` ที่ build แล้วตรงๆ** แก้ใน `src/` แล้ว build ใหม่ และก๊อปไป `app/src/main/assets/`
3. ระบบเกม/UI/ฉากใหม่ทำสำหรับ `index.html` เท่านั้น (index = `CURSED=true`, `MOON=false`) · เงื่อนไข `CURSED`/`MOON` ที่มีอยู่แล้วในโค้ดปล่อยไว้ได้ ไม่ต้องรื้อ และไม่ต้องเพิ่มใหม่เพื่อ cursed
4. ทำงานใน branch ของตัวเอง: `codex/<เรื่อง>` หรือ `claude/<เรื่อง>` แล้วเปิด PR เข้า `main` · branch สั้น merge บ่อย
5. ก่อนเริ่ม: `git pull` main และดูว่าอีกตัวกำลังแก้ไฟล์ไหน (ดู `HANDOFF.md` ส่วน "กำลังทำ") — อย่าแก้ไฟล์เดียวกันพร้อมกัน
6. จบงาน: เขียนบันทึกใน `HANDOFF.md` (ทำอะไร, ไฟล์ที่แตะ, ทดสอบอะไร, อะไรค้าง) ในคอมมิตเดียวกัน
7. โมเดล Meshy ต้องย่อก่อนใส่ (ดู `moonfall-docs/OPTIMIZE.md`) — ไฟล์ละไม่เกิน ~1 MB ห้าม commit GLB ดิบ 5–10 MB
8. ไฟล์รูปรายงาน/สกรีนช็อตไม่ต้อง commit (เก็บแค่ .json/.txt/.md) เพื่อไม่ให้ repo บวม
9. การใช้เครดิต Meshy ต้องบอกเจ้าของก่อนทุกครั้ง

## การทดสอบขั้นต่ำก่อน merge
- `node --check` ไฟล์ JS ที่แก้ และ `python3 build.py` (index) ผ่าน
- เปิด `index.html` ผ่าน http server (ไม่ใช่ file://) เริ่มเกมได้ ไม่มี error ใน console
- สคริปต์ใน `src/tests/` ทดสอบเฉพาะ index (`smoke-arena-refresh.py` `smoke-arena-combat-hud.py` `smoke-arena-vfx*.py`) · `smoke-ui-ux.py` และ `smoke-cinematic-ui.py` เป็นของ cursed (Moonfall UI) เลิกใช้แล้ว ไม่ต้องรัน
- ถ้าแตะระบบเกม/ออนไลน์: เล่นจนจบ 1 แมตช์ (บอท) และทดสอบ 2 เครื่อง (host/client) ถ้าทำได้ · แตะ `c.js` ส่วนออนไลน์หรือ `src/server/` ให้รัน `smoke-arena-cloud.py` (ต้องมี wrangler: ตั้ง `WRANGLER=` หรือใช้ npx) · แตะระบบเกมใดๆ ให้รัน `node src/tests/smoke-arena-server-game.mjs` (เกมฝั่งเซิร์ฟเวอร์เล่นจนจบ)

## ข้อควรรู้
- เกมออนไลน์: host คำนวณทุกอย่าง client ส่งแค่ input · จับคู่ด่วนเวอร์ชันเดียวกับเซิร์ฟเวอร์: host คือ ArenaRoom (เกมเดียวกันรันใน Durable Object ไม่มีผู้เล่นของตัวเอง โค้ด host ต้องไม่พึ่ง DOM/R3/ME() ตอนรัน) · ห้องที่สร้างด้วยรหัส: host คือเครื่องคนเปิดห้อง · ข้อความทุกอันผ่านเซิร์ฟเวอร์ Cloudflare (transport `CfT` ใน `c.js`) ถ้าเซิร์ฟเวอร์ไม่ตอบจึงใช้ PeerJS (`PeerT`) · ข้อมูลโลก (WD) ต้องสร้างเหมือนกันทุกเครื่อง (ใช้ seed ห้ามใช้ Math.random ตอนสร้างโลก)
- ปุ่ม: J/Space = โจมตี (ตีฮีโร่ก่อนเสมอ), K = ตีมอนสเตอร์อย่างเดียว (ปุ่มเล็กข้างปุ่มโจมตี · wire input ช่อง a = 0/1/2), Shift = พุ่ง (คูลดาวน์ 45 วิ, อมตะระหว่างพุ่ง — เจ้าของสั่ง 2026-11-17 · ปุ่มอยู่ซ้ายขวดเลือด), V = สกิลพิเศษ (ปุ่มอยู่เหนือปุ่มพุ่ง), P = ร้านค้า (เปิดได้เฉพาะตอนยืนใกล้พ่อค้า NPC ในหมู่บ้าน — เจ้าของสั่ง 2026-11-23; ปุ่มกลิ้งหลบถูกเอาออก · ตำแหน่งปุ่มทั้งหมดดู `arena-buttons.js`), F = เปิดกล่อง / เก็บอาวุธ / ค้นร่างอัศวินในป่าต้องสาป (`arena-tombs.js`), T = สลับอาวุธ (คูลดาวน์ 5 วิ และห้ามสลับภายใน 3 วิหลังโดนตี — `b.js` swapWeapons) · เริ่มแมตช์ด้วยฉากลงจากฟ้า (`arena-drop.js`) ทดสอบอัตโนมัติให้เรียก `__game.skipDrop()` หลังเข้าเกม · ระบบป้องกัน/คลิกขวาและแถบสตามิน่าถูกเอาออกแล้ว (ช่องข้อมูล sta ในแพ็กเก็ตตอนนี้ส่ง `dgcd` คูลดาวน์พุ่ง)
