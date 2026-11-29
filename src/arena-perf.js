/* Arena Royale · smoother play on mid-range phones (Claude, 2026-11-29 · index only). Render and pacing only: the simulation is not touched.
 * Owner 2026-11-26: "มือถือระดับกลางเล่นแล้วกระตุก" (mid-range phones stutter). Measured with a phone profile (Android, 915×412 at
 * 2.625, auto quality = low): 3.5–8.9 M triangles a frame, the shadow pass alone up to 4.9 M; 1.15 M of them the 180 chests, drawn
 * everywhere on the map whatever the camera saw; and every frame drawn at the screen's own rate (a 120 Hz phone tries for 120).
 *  - LOD: on phones, props instanced 4 times or more with over 1,500 triangles in a part draw a simplified index buffer (meshoptimizer,
 *    vendored in meshopt-simplifier.js) over the same vertex buffers: low quality ~30 % of the triangles (seams may shift a little), high
 *    ~55 % (seams kept). Made once per model part when the world is first built and kept with the shared model geometry.
 *    localStorage 'ar_lod' = '0' turns it off.
 *  - frame cap: on phones at most ~60 drawn frames a second (120 Hz screens draw every second refresh, 90 Hz every second = 45);
 *    localStorage 'ar_fps' = 'max' uncapped, '30' thirty (also on desktop).
 *  - render scale: in a match on a phone, when frames keep arriving late while the script itself finishes quickly (the GPU is the
 *    bottleneck), the pixel ratio steps down by 15 % (never below 0.85 pixel per CSS pixel), and steps back up after frames have been
 *    on time for a while; one that turns out too much is not tried again for a minute. localStorage 'ar_dyn' = '0' turns it off.
 *  - the sun's shadow box fits what the camera sees (the ground under the view and anything up to 260 high), not a square around it.
 *  - hidden parts of the scene (loot far away, rigs out of sight) are no longer brought up to date every frame (all platforms;
 *    localStorage 'ar_umw' = '0' turns it off).
 * R3.perf holds the numbers (fps, script ms, scale, LOD) for the tests; ?perf in the address shows FPS, script ms, pixel ratio,
 * triangles and draw calls at the top of the screen (to try on a real phone). */
(()=>{
  'use strict';
  if(typeof R3==='undefined'||typeof THREE==='undefined'||(typeof MOON!=='undefined'&&MOON))return;
  const P=R3,T=THREE,MOB=/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  const LS=k=>{try{return localStorage.getItem(k)}catch(e){return null}};
  const warn=(w,e)=>{if(!P._perfE){P._perfE=1;console.warn('perf '+w,e)}};
  const S=P.perf={mob:MOB,lod:{made:0,saved:0,ratio:0},cap:0,scale:1,fps:0,js:0,budget:0,gpuBound:false,steps:[]};

  // ---------------- LOD ----------------
  const MS=()=>typeof MeshoptSimplifier!=='undefined'&&MeshoptSimplifier.supported?MeshoptSimplifier:null;
  let msReady=false;try{const m=MS();if(m)m.ready.then(()=>{msReady=true},e=>warn('lod',e))}catch(e){warn('lod',e)}
  const lodMode=()=>!MOB||LS('ar_lod')==='0'?null:P.hi?{r:.55,e:.012,f:['Prune']}:{r:.3,e:.025,f:['Prune','Permissive']};
  const lodCache=new WeakMap();
  P.lodGeo=function(geo){const L=lodMode();if(!L||!msReady||!geo||!geo.isBufferGeometry)return geo;
    const key=L.r+'/'+L.e;const c=lodCache.get(geo);if(c&&c.key===key)return c.g;let g=geo;
    try{const idx=geo.index,pos=geo.attributes.position;
      if(idx&&pos&&idx.count>=4500&&!geo.groups.length&&!(geo.morphAttributes&&geo.morphAttributes.position)){
        const N=pos.count;let F=pos.array instanceof Float32Array&&pos.itemSize===3&&!pos.isInterleavedBufferAttribute&&!pos.normalized?pos.array:null;
        if(!F){F=new Float32Array(N*3);for(let i=0;i<N;i++){F[i*3]=pos.getX(i);F[i*3+1]=pos.getY(i);F[i*3+2]=pos.getZ(i)}}
        const I=idx.array instanceof Uint32Array?idx.array:Uint32Array.from(idx.array),n=I.length/3,want=Math.min(I.length,Math.max(900,Math.floor(n*L.r))*3);
        const out=MS().simplify(I,F,3,want,L.e,L.f)[0];
        if(out.length>=3&&out.length<I.length*.85){g=new T.BufferGeometry();for(const k in geo.attributes)g.setAttribute(k,geo.attributes[k]);
          g.setIndex(new T.BufferAttribute(N<65536?Uint16Array.from(out):out,1));
          g.boundingBox=geo.boundingBox?geo.boundingBox.clone():null;g.boundingSphere=geo.boundingSphere?geo.boundingSphere.clone():null;
          if(!g.boundingBox)g.computeBoundingBox();if(!g.boundingSphere)g.computeBoundingSphere();
          g.name=(geo.name||'part')+'#lod';this.cachedGeos.add(g);S.lod.made++;S.lod.saved+=n-out.length/3}}}catch(e){warn('lod',e);g=geo}
    S.lod.ratio=L.r;lodCache.set(geo,{key,g});return g};
  // repeated world props (natural props, tombs, bone heaps, city rocks …) go through instC; a lone set piece (the castle, the stairs) does not
  const _instC=P.instC;P.instC=function(geo,mat,items,place,shadow,onInst,csz){
    if(items&&items.length>=4&&!(mat&&mat.isShaderMaterial))geo=this.lodGeo(geo);return _instC.call(this,geo,mat,items,place,shadow,onInst,csz)};

  // ---------------- the sun's shadow box ----------------
  // r4.js frame asks for it when the camera's distance, pitch, turn, field of view or the window shape changes. The box is in the
  // shadow camera's own frame (it looks from the sun at the camera's target): x = up × toward-sun, y = toward-sun × x.
  const V=[0,0,0,0,0,0].map(()=>new T.Vector3()),SUN=new T.Vector3(-560,1300,420).normalize(),SX=new T.Vector3(0,1,0).cross(SUN).normalize(),SY=SUN.clone().cross(SX);
  P.shadowFit=function(tx,ly,ty){const C=this.cam;if(!C)return null;C.updateMatrixWorld();const o=C.position,Tg=V[0].set(tx,ly,ty);let u0=1e9,u1=-1e9,v0=1e9,v1=-1e9;
    for(const [nx,ny] of[[-1,-1],[1,-1],[1,1],[-1,1]]){const d=V[1].set(nx,ny,.5).unproject(C).sub(o).normalize();
      for(const h of[0,260]){let t=d.y<-1e-4?(ly+h-o.y)/d.y:6000;if(!(t>0)||t>6000)t=6000;const q=V[2].copy(o).addScaledVector(d,t).sub(Tg),u=q.dot(SX),v=q.dot(SY);
        if(u<u0)u0=u;if(u>u1)u1=u;if(v<v0)v0=v;if(v>v1)v1=v}}
    const m=90,c=1500,r=x=>Math.round(x/25)*25;return[r(Math.max(-c,u0-m)),r(Math.min(c,u1+m)),r(Math.max(-c,v0-m)),r(Math.min(c,v1+m))]};

  // ---------------- the scene graph: a hidden subtree is not brought up to date until it is shown ----------------
  // three.js recomputes every object's world matrix every frame, shown or not; the map keeps ~950 hidden loot groups (~5,000 objects)
  // and hidden rigs in the scene, a quarter of a phone frame's script time. Hidden children are skipped (flagged when their parent
  // moved, so they catch up the frame they are shown); getWorldPosition and friends still work on them (they update their own chain).
  const BASE=T.Object3D.prototype.updateMatrixWorld;
  function umw(o,force){if(o.matrixAutoUpdate)o.updateMatrix();
    if(o.matrixWorldNeedsUpdate||force){if(o.matrixWorldAutoUpdate!==false){if(o.parent===null)o.matrixWorld.copy(o.matrix);else o.matrixWorld.multiplyMatrices(o.parent.matrixWorld,o.matrix)}o.matrixWorldNeedsUpdate=false;force=true}
    const ch=o.children;for(let i=0,l=ch.length;i<l;i++){const c=ch[i];if(!c.visible){if(force)c.matrixWorldNeedsUpdate=true;continue}if(c.updateMatrixWorld===BASE)umw(c,force);else c.updateMatrixWorld(force)}}
  function sceneUMW(force){umw(this,force)}
  const hookScene=()=>{const S=P.scene;if(S&&S.updateMatrixWorld!==sceneUMW&&LS('ar_umw')!=='0')S.updateMatrixWorld=sceneUMW};

  // ---------------- frame cap and render scale ----------------
  const pref=LS('ar_fps'),CAP=pref==='max'?0:pref==='30'?1000/30-3:MOB?1000/60-3:0;   // the least gap between drawn frames, ms
  S.cap=CAP?Math.round(1000/(CAP+3)):0;
  const DYN=MOB&&LS('ar_dyn')!=='0',G={n:0,g:0,j:0,t0:0,cool:0,good:0,scale:1,ceil:1,ceilT:0,lastUp:0,vs:1000/60};
  const base=()=>Math.min(window.devicePixelRatio||1,P.hi?(MOB?1.75:2):(MOB?1.45:1.35));
  function applyScale(){const R=P.renderer;if(!R||!P.ok)return;R.setPixelRatio(base()*G.scale);P.resize();S.scale=+G.scale.toFixed(3)}
  const _sq=P.setQuality;P.setQuality=function(){const r=_sq.apply(this,arguments);try{if(G.scale!==1)applyScale()}catch(e){warn('scale',e)}return r};
  function govern(gap,js,t){
    if(!DYN||typeof state==='undefined'||state!=='play'||document.hidden||!P.ok){G.n=G.g=G.j=0;G.t0=t;return}
    if(gap>250){G.t0=t;return}   // a pause, a tab switch or a loading overlay: not a frame
    G.n++;G.g+=gap;G.j+=js;if(t-G.t0<1500)return;
    const avg=G.g/G.n,js_=G.j/G.n;G.n=G.g=G.j=0;G.t0=t;
    // the frame budget is the refresh interval times the frames the cap waits (a 60 Hz screen 16.7 ms, 120 Hz 16.7, 90 Hz 22.2)
    const vs=Math.min(G.vs,1000/60),budget=vs*Math.max(1,Math.ceil((CAP||0)/vs-.02));
    S.fps=+(1000/avg).toFixed(1);S.js=+js_.toFixed(2);S.budget=+budget.toFixed(1);
    const slow=avg>budget*1.22,gpu=js_<avg*.62;S.gpuBound=slow&&gpu;if(t<G.cool)return;
    const MIN=Math.max(.5,.85/base());
    if(slow&&gpu&&G.scale>MIN+1e-3){if(t-G.lastUp<4000){G.ceil=G.scale;G.ceilT=t+60000}   // the last step up was too much: stay below it for a minute
      G.scale=Math.max(MIN,G.scale*.85);G.cool=t+3000;G.good=0;S.steps.push(['down',+G.scale.toFixed(3),Math.round(avg)]);applyScale()}
    else if(avg<budget*1.06&&G.scale<1){if(++G.good>=4){const up=Math.min(1,G.scale/.85),ceil=t<G.ceilT?G.ceil:1;
        if(up<=ceil+1e-3){G.scale=up;G.lastUp=t;G.cool=t+4000;S.steps.push(['up',+G.scale.toFixed(3),Math.round(avg)]);applyScale()}G.good=0}}
    else G.good=0}
  // a small readout for testing on a real phone: open the game with ?perf (or localStorage 'ar_perfhud' = '1')
  const HUD=/[?&]perf\b/.test(location.search)||LS('ar_perfhud')==='1',H={el:null,t:0,n:0,g:0,j:0};
  function hudTick(gap,js,t){if(!HUD)return;if(gap<2000){H.n++;H.g+=gap;H.j+=js}if(t-H.t<500)return;H.t=t;
    if(!H.el&&document.body){H.el=document.createElement('div');H.el.id='arPerfHud';H.el.setAttribute('aria-hidden','true');
      H.el.style.cssText='position:fixed;left:50%;top:2px;transform:translateX(-50%);z-index:99999;font:600 11px/1.35 ui-monospace,monospace;color:#d8ffe0;background:#000a;padding:2px 8px;border-radius:6px;pointer-events:none;white-space:nowrap';document.body.appendChild(H.el)}
    if(!H.el)return;const R=P.renderer,I=R&&R.info.render;
    H.el.textContent='FPS '+(H.n?Math.round(1000*H.n/H.g):0)+' · JS '+(H.n?(H.j/H.n).toFixed(1):'0')+' ms · px '+(R?R.getPixelRatio().toFixed(2):'-')+' · tri '+(I?(I.triangles/1e6).toFixed(2):0)+'M · draws '+(I?I.calls:0)+(S.lod.made?' · LOD':'');
    H.n=H.g=H.j=0}
  let lastDraw=-1e9,lastCb=-1e9;
  const _loop=loop;
  loop=function(t){   // d.js: the game loop, called by requestAnimationFrame (its own last line asks for the next one by this name)
    const cb=t-lastCb;lastCb=t;if(cb>2)G.vs=cb<G.vs?G.vs*.7+cb*.3:Math.min(1000/60,G.vs*1.0005);   // the screen's refresh: the low edge of the callback gaps
    if(CAP&&t-lastDraw<CAP){requestAnimationFrame(loop);return}
    hookScene();const gap=t-lastDraw;lastDraw=t;const t0=performance.now();_loop(t);const js=performance.now()-t0;govern(gap,js,t);hudTick(gap,js,t)};
})();
