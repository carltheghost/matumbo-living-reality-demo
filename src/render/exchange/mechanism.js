import * as THREE from '../../../vendor/three-r179.1/build/three.module.js';

const TAU = Math.PI * 2;
const { clamp } = THREE.MathUtils;

// A small linear HDR studio, reflected in the brass but invisible behind it.
function studio() {
  const data = new Uint16Array(256 * 128 * 4);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 256; x++) {
      const panel = (u,v,w,h) => Math.exp(-(((x-u)/w)**6 + ((y-v)/h)**6));
      const warm = panel(157,78,9,37)*6 + panel(216,70,5,50)*9 +
        panel(185,46,42,5)*3 + panel(110,84,23,16)*4 + panel(52,57,15,22)*2;
      const cool = panel(237,89,11,26)*6 + panel(64,96,22,20)*3;
      const fill = .025 + (y>101 ? .38 : y>65 ? .12 : .04) + panel(181,65,13,21)*.56;
      const rgb = [warm + cool*.52 + fill, warm*.91 + cool*.78 + fill, warm*.8 + cool + fill*1.32, 1];
      for (let i=0; i<4; i++) data[(y*256+x)*4+i] = THREE.DataUtils.toHalfFloat(rgb[i]);
    }
  }
  const texture = new THREE.DataTexture(data,256,128,THREE.RGBAFormat,THREE.HalfFloatType);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.needsUpdate = true;
  return texture;
}

function glowTexture() {
  const texture = document.createElement('canvas');
  texture.width = texture.height = 96;
  const ctx = texture.getContext('2d');
  const light = ctx.createRadialGradient(48,48,0,48,48,48);
  light.addColorStop(0,'white');
  light.addColorStop(.3,'rgba(255,255,255,.45)');
  light.addColorStop(1,'rgba(255,255,255,0)');
  ctx.fillStyle = light;
  ctx.fillRect(0,0,96,96);
  return new THREE.CanvasTexture(texture);
}

// Coordinates are relative to a ten-unit-wide beam. Y is up, Z faces the viewer.
function assembly(world, glow) {
  const metal = (color, metalness=.94, roughness=.21) =>
    new THREE.MeshStandardMaterial({color,metalness,roughness});
  const gold = metal(0xfab546), pale = metal(0xffd37a,.9,.17), bronze = metal(0xba6521,.88,.3);
  const navy = metal(0x0a1138,.31,.28), teal = metal(0x063346,.57,.26), ink = metal(0x060923,.33,.29);
  const light = color => new THREE.MeshBasicMaterial({color,toneMapped:false});
  const aqua = light(0x89ffff), turquoise = light(0x11ccd2);
  const ball = new THREE.SphereGeometry(1,22,16);
  const box = new THREE.BoxGeometry();
  const mesh = (parent,geometry,material,x=0,y=0,z=0) => {
    const part = new THREE.Mesh(geometry, material);
    part.position.set(x,y,z);
    parent.add(part);
    return part;
  };
  function pearl(parent,x,y,z,r,m=pale) {
    const p = mesh(parent,ball,m,x,y,z);
    p.scale.setScalar(r);
    return p;
  }
  function rod(parent,m,x,y,z,r,h,t=r) {
    return mesh(parent,new THREE.CylinderGeometry(t,r,h,r>1?112:36),m,x,y,z);
  }
  function hoop(parent,m,r,w,x,y,z,flat=false) {
    const h = mesh(parent,new THREE.TorusGeometry(r,w,10,r>1?112:48),m,x,y,z);
    if(flat) h.rotation.x = Math.PI/2;
    return h;
  }
  function edge(parent,m,x1,y1,x2,y2,z,r) {
    const beam = rod(parent,m,(x1+x2)/2,(y1+y2)/2,z,r,Math.hypot(x2-x1,y2-y1));
    beam.rotation.z = Math.atan2(x1-x2,y2-y1);
  }
  function halo(parent,x,y,z,size,color,opacity) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map:glow,color,opacity,transparent:true,depthWrite:false,
      blending:THREE.AdditiveBlending,toneMapped:false
    }));
    sprite.position.set(x,y,z);
    sprite.scale.setScalar(size);
    parent.add(sprite);
  }
  // Repeated engraved indices. Each dial is one draw, including its longer hour marks.
  function indices(r,y,z,n,length,width,height,flat,m) {
    const dial = new THREE.InstancedMesh(box,m,n);
    const tool = new THREE.Object3D();
    for(let i=0;i<n;i++) {
      const a = i*TAU/n;
      tool.position.set(Math.sin(a)*r, Math.cos(a)*r, 0);
      tool.rotation.z = -a;
      tool.scale.set(width, length*(i%6?1:1.95),height);
      tool.updateMatrix();
      dial.setMatrixAt(i,tool.matrix);
    }
    dial.position.set(0,y,z);
    if(flat) dial.rotation.x = -Math.PI/2;
    world.add(dial);
  }
  // Stepped enamel plinth with turned brass mouldings.
  const tier = (m,y,r,h,t=r) => rod(world,m,0,y,0,r,h,t);
  const band = (m,y,r,w) => hoop(world,m,r,w,0,y,0,true);
  tier(ink,-3.56,3.58,.46,4.09);
  tier(bronze,-3.33,4.09,.19,4.21);
  tier(navy,-3.1,4.19,.36);
  tier(gold,-2.84,4.22,.16,4.07);
  tier(ink,-2.735,4.04,.09);
  tier(teal,-2.59,3.74,.22,3.62);
  tier(navy,-2.44,3.65,.14,3.49);
  tier(teal,-2.31,3.02,.15,2.89);
  tier(ink,-2.19,2.9,.1,2.8);
  tier(navy,-2.05,2.05,.23,1.83);
  tier(teal,-1.91,1.64,.13,1.57);
  tier(gold,-1.77,1.18,.17,.91);
  tier(ink,-1.58,.89,.21,.75);
  for(const [y,r,w,m] of [
    [-3.78,3.59,.042,gold],[-3.67,3.84,.027,turquoise],[-3.52,3.97,.06,pale],
    [-3.29,4.18,.064,gold],[-3.19,4.2,.014,turquoise],[-3.08,4.2,.026,aqua],
    [-2.95,4.2,.038,pale],[-2.71,4.04,.04,pale],[-2.68,3.8,.02,gold],
    [-2.57,3.7,.032,turquoise],[-2.42,3.6,.056,gold],[-2.36,3.37,.019,aqua],
    [-2.36,3.12,.022,gold],[-2.21,2.89,.05,pale],[-2.14,2.63,.026,teal],
    [-2.13,2.37,.03,gold],[-2.12,2.16,.036,aqua],[-1.96,1.87,.053,gold],
    [-1.84,1.57,.031,aqua],[-1.83,1.33,.048,gold],[-1.49,.76,.055,pale]
  ]) band(m,y,r,w);
  indices(3.22,-2.363,0,144,.1,.026,.017,true,pale);
  indices(2.52,-2.13,0,96,.115,.035,.019,true,gold);
  for(let i=0;i<12;i++) {
    const a=i*TAU/12;
    pearl(world,4.2*Math.sin(a),-3.08,4.2*Math.cos(a),.115,gold);
    pearl(world,4.28*Math.sin(a),-3.08,4.28*Math.cos(a),.067,aqua);
    halo(world,4.35*Math.sin(a),-3.08,4.35*Math.cos(a),.75,0x03f8ff,.57);
  }
  // A graduated dial, captured behind the central pivot.
  for(const [r,w,z,m] of [
    [2.59,.053,-.48,pale],[2.45,.113,-.5,gold],[2.315,.035,-.45,pale],
    [2.12,.023,-.43,gold],[2.055,.014,-.46,teal]
  ]) hoop(world,m,r,w,0,2.23,z);
  indices(2.215,2.23,-.444,120,.089,.022,.026,false,pale);
  for(let i=0;i<12;i++) {
    const a=i*TAU/12, x=2.46*Math.sin(a),y=2.23+2.46*Math.cos(a);
    pearl(world,x,y,-.403,.091,bronze);
    pearl(world,x,y,-.344,.07,pale);
  }
  // Turned shaft and lantern crown.
  tier(gold,-.875,.632,1.19,.225);
  tier(teal,-.54,.38,.46,.255);
  tier(pale,1.8,.18,4.56,.121);
  for(const [y,r,h] of [[-1.4,.62,.16],[-1.19,.51,.08],[-.77,.394,.099],
    [-.3,.305,.12],[1.89,.26,.1],[2.55,.285,.121],[3.29,.245,.109],
    [3.43,.305,.09],[3.91,.263,.084]]) {
    tier(gold,y,r,h);
    band(pale,y+h*.5,r,.031);
  }
  tier(teal,3.68,.242,.44,.18);
  tier(gold,4.045,.239,.19,.081);
  pearl(world,0,4.19,0,.11);
  for(let i=0;i<8;i++) {
    const a=i*TAU/8;
    rod(world,pale,.222*Math.sin(a),3.68,.222*Math.cos(a),.036,.41);
  }
  const axis = 2.27, depth = .46;
  edge(world,gold,-4.66,axis,4.66,axis,depth,.141);
  edge(world,pale,-4.65,axis+.14,4.65,axis+.14,depth,.032);
  edge(world,bronze,-4.63,axis-.145,4.63,axis-.145,depth,.036);
  for(const side of [-1,1]) {
    pearl(world,side*4.66,axis,depth,.182);
    for(const d of [.48,.595,4.22,4.36,4.49]) {
      const collar = rod(world,d===4.36?teal:gold,side*d,axis,depth,.188,.1);
      collar.rotation.z=Math.PI/2;
    }
    edge(world,gold,side*.12,3.33,side*1.52,axis+.12,depth-.1,.046);
    pearl(world,side*1.52,axis+.13,depth-.08,.09);
  }
  rod(world,gold,0,axis,.19,.419,1.47).rotation.x=Math.PI/2;
  hoop(world,pale,.36,.055,0,axis,.91);
  rod(world,teal,0,axis,.942,.306,.043).rotation.x=Math.PI/2;
  hoop(world,gold,.205,.026,0,axis,.982);
  pearl(world,0,axis,.98,.147,aqua);
  halo(world,0,axis,1.18,.93,0x19ffff,.69);

  // Nested bevels keep the sides and reverse finished when rotated.
  function tablet(parent,w,h,r,z,d,m) {
    const s = new THREE.Shape(), x=w/2,y=h/2;
    s.moveTo(-x+r,-y);
    s.lineTo(x-r,-y); s.quadraticCurveTo(x,-y,x,-y+r);
    s.lineTo(x,y-r); s.quadraticCurveTo(x,y,x-r,y);
    s.lineTo(-x+r,y); s.quadraticCurveTo(-x,y,-x,y-r);
    s.lineTo(-x,-y+r); s.quadraticCurveTo(-x,-y,-x+r,-y);
    const bevel = Math.min(.046,d*.38);
    const geometry = new THREE.ExtrudeGeometry(s,{
      depth:d,curveSegments:5,bevelSize:bevel,bevelThickness:bevel,bevelSegments:3
    });
    mesh(parent,geometry,m,0,0,z-d/2);
  }
  // Two offset cuts around a diamond girdle catch different light on each facet.
  const jewel = new THREE.BufferGeometry(), tint = [], vertices = [];
  const colors = [0xc6ffff,0x25e4ee,0x0385bd,0x53f6ff,0xfbffff,0x078498,0x32bbb9,0x6bfff5];
  const cut = i => [Math.cos(i*TAU/8),0,Math.sin(i*TAU/8)];
  for(let i=0;i<8;i++) {
    for(const sign of [-1,1]) {
      const a = cut(i), b = cut(i+1);
      vertices.push(0,sign,0,...(sign>0?b:a),...(sign>0?a:b));
      const color = new THREE.Color(colors[(i*5+(sign>0?0:3))%8]);
      tint.push(...color.toArray(),...color.toArray(),...color.toArray());
    }
  }
  jewel.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  jewel.setAttribute('color',new THREE.Float32BufferAttribute(tint,3));
  const opal = new THREE.MeshBasicMaterial({vertexColors:true,toneMapped:false});
  const card = new THREE.Group();
  card.name = 'left carriage';
  tablet(card,2.18,2.5,.195,0,.188,gold);
  tablet(card,2.04,2.36,.132,0,.248,navy);
  tablet(card,1.93,2.25,.108,0,.263,pale);
  tablet(card,1.887,2.204,.105,0,.281,navy);
  for(const s of [-1,1]) {
    for(const x of [-.873,.873]) pearl(card,x,s*1.019,.19,.038,pale);
    const hinge = rod(card,gold,s*.659,1.716,-.12,.159,.333);
    hinge.rotation.z = Math.PI/2;
    rod(card,pale,s*.659,1.425,-.03,.048,.37).rotation.x = -.48;
    rod(card,gold,s*.659,1.25,0,.095,.144);
    edge(card,pale,0,.848,s*.759,-.59,.218,.056);
    edge(card,gold,s*.315,.29,s*.773,.29,.235,.032);
    for(const direction of [-1,1]) {
      edge(card,gold,s*.743,.29,s*.743+direction*.19,-.102,.235,.017);
    }
    const dish = pearl(card,s*.743,-.111,.233,.189,gold);
    dish.scale.y = .058;
    pearl(card,s*.743,.293,.235,.05);
    pearl(card,s*.76,-.59,.22,.067);
  }
  pearl(card,0,.841,.22,.079);
  edge(card,gold,-.778,-.59,.778,-.59,.219,.059);
  edge(card,pale,-.49,-.761,.49,-.761,.23,.021);
  const crystal = mesh(card,jewel,opal,0,-.159,.254);
  crystal.scale.set(.302,.387,.258);
  crystal.rotation.y=.17;
  halo(card,0,-.15,.49,1.19,0x09edff,.53);
  const right = card.clone();
  right.name='right carriage';
  world.add(card,right);
  return value => {
    for(const side of [-1,1]) {
      const carriage = side<0 ? card : right;
      carriage.position.set(side*(1.204+2.167*value),axis-1.716,depth+.12);
    }
  };
}

export function mountMechanism(canvas) {
  const renderer = new THREE.WebGLRenderer({canvas,alpha:true,antialias:true});
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = .86;
  const scene = new THREE.Scene(), world = new THREE.Group();
  const camera = new THREE.PerspectiveCamera(24,1,.1,90);
  const glow = glowTexture();
  const pose = assembly(world,glow);
  scene.environment = studio();
  scene.add(world,new THREE.HemisphereLight(0xffebda,0x85b6f9,.84));
  for(const [color,intensity,x,y,z] of [
    [0xffe8bb,2.7,-5,7,4],[0xd4eeff,1.5,7,2,4],[0xffd182,3.4,1,6,-4]
  ]) {
    const spot = new THREE.DirectionalLight(color,intensity);
    spot.position.set(x,y,z);
    scene.add(spot);
  }
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const abort = new AbortController();
  let zoom = 1, yaw = 0, pitch = .162, open = 0, goal = 0;
  let drag, spin = false, frame = 0, previous = 0, visible = true;
  function draw(time) {
    frame = 0;
    if(!visible || document.hidden || abort.signal.aborted) return;
    const dt = previous ? Math.min(.3,(time-previous)/1000) : .016;
    previous = time;
    if(spin && !drag) yaw += Math.min(dt,.08)*.41;
    open = Math.abs(open-goal)<.001 || motion.matches ? goal : THREE.MathUtils.damp(open,goal,9,dt);
    pose(open);
    world.rotation.set(pitch,yaw,0,'XYZ');
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    renderer.render(scene,camera);
    if((spin && !drag) || open!==goal) invalidate();
    else previous=0;
  }
  function invalidate() {
    if(!frame && !abort.signal.aborted) frame = requestAnimationFrame(draw);
  }
  function resize() {
    const w=canvas.clientWidth, h=canvas.clientHeight;
    if(!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.65,1450/Math.max(w,h)));
    renderer.setSize(w,h,false);
    camera.aspect=w/h;
    camera.position.set(0,0,25.7/Math.min(camera.aspect,1));
    invalidate();
  }
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas);
  const view = new IntersectionObserver(([entry])=>{ visible=entry.isIntersecting; invalidate(); });
  view.observe(canvas);
  const original = canvas.style.touchAction;
  canvas.style.touchAction='none';
  function listen(el,name,fn,options) {
    el.addEventListener(name,fn,{...options,signal:abort.signal});
  }
  function toggle() {
    goal=goal<.5?1:0;
    canvas.dispatchEvent(new CustomEvent('aperture',{detail:goal}));
    invalidate();
  }
  function scale(factor) {
    if(Number.isFinite(factor) && factor>0) zoom=clamp(zoom*factor,.65,2.6);
    invalidate();
  }
  listen(document,'visibilitychange',invalidate);
  listen(canvas,'webglcontextrestored',invalidate);
  listen(canvas,'pointerdown',e=>{
    if(e.button!==0 || drag) return;
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,yaw,pitch,moved:false};
    canvas.setPointerCapture(e.pointerId);
  });
  listen(canvas,'pointermove',e=>{
    if(drag?.id!==e.pointerId) return;
    const dx=e.clientX-drag.x, dy=e.clientY-drag.y;
    if(!drag.moved && Math.hypot(dx,dy)<5) return;
    drag.moved=true;
    yaw=drag.yaw+dx*.009;
    pitch=clamp(drag.pitch+dy*.008,-1.28,1.28);
    invalidate();
  });
  function release(e) {
    if(drag?.id!==e.pointerId) return;
    const tap=!drag.moved && e.type==='pointerup';
    drag=null;
    if(tap) toggle();
    invalidate();
  }
  for(const event of ['pointerup','pointercancel','lostpointercapture']) listen(canvas,event,release);
  listen(canvas,'wheel',e=>{
    e.preventDefault();
    scale(Math.exp(-clamp(e.deltaY*(e.deltaMode?16:1),-180,180)*.0015));
  },{passive:false});
  listen(canvas,'keydown',e=>{
    if((e.key==='Enter'||e.key===' ') && !e.repeat) {e.preventDefault();toggle();}
  });
  resize();
  return {
    setOpen(value) {
      if(Number.isFinite(value)) goal=open=clamp(value,0,1);
      invalidate();
    },
    setSpin(enabled) { spin=Boolean(enabled); invalidate(); },
    zoom:scale,
    reset() {
      yaw=0; pitch=.162; zoom=1; spin=false; goal=open=0;
      invalidate();
    },
    dispose() {
      if(abort.signal.aborted) return;
      abort.abort();
      cancelAnimationFrame(frame);
      view.disconnect();
      resizeObserver.disconnect();
      canvas.style.touchAction=original;
      const resources = new Set([glow,scene.environment]);
      world.traverse(obj=>{
        if(obj.isInstancedMesh) obj.dispose();
        if(obj.isMesh) resources.add(obj.geometry);
        if(obj.material) resources.add(obj.material);
      });
      for(const resource of resources) resource.dispose();
      renderer.dispose();
    }
  };
}
