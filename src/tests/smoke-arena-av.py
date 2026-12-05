"""Exercise audio loading, background recovery, archer blending and particle uploads in Solo."""
from pathlib import Path
import runpy
import shutil

from playwright.sync_api import sync_playwright

bench = runpy.run_path(str(Path(__file__).with_name('bench-arena.py')))
site = Path(__file__).resolve().parents[2] / 'app/src/main/assets'

AUDIO = """async () => {
  let active=0,peak=0;
  const proto=AudioContext.prototype, original=proto.decodeAudioData;
  proto.decodeAudioData=function(bytes,ok,fail){
    peak=Math.max(peak,++active);
    return original.call(this,bytes,b=>{active--;ok(b)},e=>{active--;fail(e)});
  };
  try {
    AU.init();
    const deadline=performance.now()+30000;
    while(!AU.ready && performance.now()<deadline)await new Promise(r=>setTimeout(r,10));
  } finally {proto.decodeAudioData=original}
  const total=Object.values(SFX_PACK).reduce((n,a)=>n+a.length,0);
  const loaded=Object.values(AU.buf).reduce((n,a)=>n+a.length,0);
  const delays=[];
  AU.schedule.call({ctx:{state:'running',currentTime:100},nextT:40,beat:0,mode:0,
    pad:(f,d,t)=>delays.push(t),tone:(f,d,type,vol,f2,t)=>delays.push(t),noiseM(){},noise(){}});
  // Play a real positioned sample and wait for the normal source-ended cleanup.
  const key=Object.keys(AU.buf).find(k=>AU.buf[k].length && !SND[k]?.use);
  const played=AU.smp(key,.7,-.6,.8,0);
  const pending=AU.nv, deadline=performance.now()+15000;
  while(AU.nv && performance.now()<deadline)await new Promise(r=>setTimeout(r,20));
  return {peak,total,loaded,delays,played,pending,remaining:AU.nv};
}"""

VISUAL = """() => {
  const unit={...ME(),wk:'bow',wt:0,id:-123456}, o=R3.p5Hero(unit);
  if(!o?.bowP)throw Error('Archer rig unavailable');
  const weights=[30,60,120].map(hz=>{
    o.bT=o.bAim=0;
    for(let i=0;i<hz/10;i++){o.mixer.update(1/hz);R3.p5BowPose(o,unit,1/hz)}
    return o.bAim;
  });
  const pool=R3.PA, scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera(45,1,1,1000);
  camera.position.z=200;
  const target=new THREE.WebGLRenderTarget(32,32), renderer=R3.renderer;
  const gl=renderer.getContext(), upload=gl.bufferSubData, oldTarget=renderer.getRenderTarget();
  const bytes=[];
  try {
    scene.add(pool.mesh);renderer.setRenderTarget(target);pool.list.length=0;
    for(let i=0;i<64;i++)R3.sp(true,{x:i-32,y:0,z:0,l:.1});
    R3.stepP(pool,0);renderer.render(scene,camera); // Allocate GPU storage first.
    gl.bufferSubData=function(target,offset,array,srcOffset,length){
      bytes[bytes.length-1]+=(length??array.length)*array.BYTES_PER_ELEMENT;
      return upload.apply(this,arguments);
    };
    for(const dt of [1/60,.2,1/60]){
      bytes.push(0);R3.stepP(pool,dt);renderer.render(scene,camera);
    }
  } finally {
    gl.bufferSubData=upload;renderer.setRenderTarget(oldTarget);target.dispose();
    R3.scene.add(pool.mesh);R3.scene.remove(o.root);R3.objs.delete(unit.id);
  }
  return {weights,bytes};
}"""

if __name__ == '__main__':
    with bench['serve'](site) as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which('chromium'),
                                     args=['--no-sandbox', '--enable-unsafe-swiftshader',
                                           '--autoplay-policy=no-user-gesture-required'])
        page, errors = bench['boot'](browser, url)
        page.wait_for_function('!!window.SFX_PACK', polling=100)
        audio = page.evaluate(AUDIO)
        assert 0 < audio['peak'] <= 4 and audio['loaded'] == audio['total'] > 0, audio
        assert audio['delays'] and all(0 <= t < .61 for t in audio['delays']), audio
        assert audio['played'] and audio['pending'] == 1 and audio['remaining'] == 0, audio
        page.locator('#soloBtn').click()
        page.wait_for_function("state==='play'&&$('loading').classList.contains('hidden')", polling=100)
        page.evaluate('__game.skipDrop()')
        page.wait_for_function("R3.p5Ready('archer')", polling=100)
        visual = page.evaluate(VISUAL)
        assert max(visual['weights']) - min(visual['weights']) < 1e-9, visual
        assert visual['bytes'] == [2560, 0, 0], visual
        assert not errors, errors
        print('PASS', audio, visual)
        browser.close()
