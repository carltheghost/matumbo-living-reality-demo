import test from 'node:test';
import assert from 'node:assert/strict';
import {REALITY_TAB_FORMS,REALITY_TAB_GAP,realityTabRadius,resolveRealityTabPosition} from '../src/domains/reality-tab-layout.js';
import {surfaceLayout,createLivingSurfaceComposer,focusDistance,solveLivingLayout,wheelIntent,
  createLivingSurfaceMap,projectLivingSurface} from '../src/domains/living-surface-layout-engine.js';

test('the profile API shares every existing native face and retains physical body bounds',()=>{
  for(const [shape,form] of Object.entries(REALITY_TAB_FORMS)){
    const layout=surfaceLayout({id:shape,shape,size:1.5,position:[30,50,-80]});
    const native=createLivingSurfaceMap(shape);
    assert.deepEqual(layout.bodyBounds,{width:form.width,height:form.height,depth:form.depth});
    assert.equal(layout.primarySurface.width,native.primary.width);
    assert.equal(layout.primarySurface.height,native.primary.height);
    assert.deepEqual(layout.primarySurface.position,native.primary.position);
    assert.equal(layout.wrapper.frontDepth,native.primary.position[2]);
    assert.deepEqual(layout.diagnostics.anchorPosition,[30,50,-80]);
    assert.ok(layout.radius>0);
    assert.equal(layout.secondarySurfaces.length,5);
    for(const face of [layout.primarySurface,...layout.secondarySurfaces])
      assert.ok(Math.abs(face.normal.reduce((sum,value,index)=>sum+value*face.up[index],0))<1e-5);
  }
});

test('builtin profiles retain machined curved caps and the current full wave envelope',()=>{
  for(const shape of ['sphere','cylinder']){
    const layout=surfaceLayout({id:shape,shape});
    assert.ok(layout.primarySurface.position[2]<layout.bodyBounds.depth/2);
    assert.ok(layout.primarySurface.width<layout.bodyBounds.width);
  }
  const sphere=surfaceLayout({id:'sphere',shape:'sphere'});
  assert.ok(Math.hypot(sphere.readableBounds.width,sphere.readableBounds.height)<sphere.primarySurface.width);
  const wave=surfaceLayout({id:'wave',shape:'wave'});
  assert.ok(wave.primarySurface.height>wave.bodyBounds.height);
  assert.equal(wave.primarySurface.position[2],.198);
});

test('custom object profiles compose a new shape without a shape-specific branch',()=>{
  const profile={body:{width:2,height:1.5,depth:.2},contour:'rounded-rectangle',coverage:.88,
    cornerRadius:.22,frontDepth:.26};
  const composer=createLivingSurfaceComposer({profiles:{'hex-diary':profile}});
  const registered=composer.surfaceLayout({id:'diary',shape:'hex-diary',size:3,contentDensity:10});
  const direct=surfaceLayout({id:'diary',shape:'hex-diary',size:3,contentDensity:10,profile});
  assert.deepEqual(registered,direct);
  assert.equal(registered.wrapper.shape,'hex-diary');
  assert.deepEqual(registered.bodyBounds,{width:2,height:1.5,depth:.2});
  assert.deepEqual(registered.wrapper.contentBounds,{width:1.76,height:1.32});
  assert.equal(registered.wrapper.frontDepth,.26);
  assert.equal(registered.primarySurface.position[2],.26);
  assert.equal(registered.wrapper.cornerRadius,.22);
  assert.equal(registered.wrapper.inset,.06);
  assert.equal(registered.diagnostics.requiresScroll,true);
  assert.deepEqual(composer.profileFor('hex-diary').body,profile.body);
  const map=createLivingSurfaceMap('hex-diary',{profile});
  assert.equal(map.primary.width,registered.primarySurface.width);
  assert.equal(projectLivingSurface({shape:'hex-diary',profile}).primary.height,registered.primarySurface.height);
  assert.throws(()=>surfaceLayout({id:'bad',shape:'hex-diary',profile:{...profile,coverage:1}}),/coverage/);
  assert.throws(()=>surfaceLayout({id:'buried',shape:'hex-diary',profile:{...profile,frontDepth:.1}}),/frontDepth/);
  assert.throws(()=>createLivingSurfaceComposer({profiles:{bad:{...profile,contour:'unknown'}}}),/contour/);
});

test('custom profile drives focus framing and deterministic spacing at its physical size',()=>{
  const composer=createLivingSurfaceComposer({profiles:{'long-diary':{
    body:{width:7,height:1.5,depth:.3},contour:'rounded-rectangle',coverage:.88,frontDepth:.34,
  }}});
  const lens={shape:'long-diary',size:2,viewportWidth:960,viewportHeight:720,occupancy:.5};
  const customFocus=composer.focusDistance(lens);
  assert.ok(customFocus.distance>focusDistance({...lens,shape:'rectangle'}).distance*2);
  assert.ok(customFocus.widthOccupancy<=.5);
  const input=[{id:'fixed',shape:'long-diary',size:2,position:[0,0,0],locked:true},
    {id:'moving',shape:'long-diary',size:2,position:[0,0,0]}];
  const packed=composer.solveLivingLayout(input,{gap:.5});
  assert.equal(packed.diagnostics.collisionCount,0);
  assert.deepEqual(input[0].position,[0,0,0]);
  assert.deepEqual(packed.objects[0].position,[0,0,0]);
  assert.ok(packed.objects[0].radius>7);
  assert.ok(Math.hypot(...packed.objects[1].position)>=packed.objects[0].radius*2+.5-.01);
  assert.throws(()=>surfaceLayout({id:'bad-sphere',shape:'spherical',profile:{
    body:{width:2,height:2,depth:.2},contour:'circle',radius:1,
  }}),/circular sphere profile/);
  assert.throws(()=>surfaceLayout({id:'bad-cylinder',shape:'cylindrical',profile:{
    body:{width:2,height:3,depth:1},contour:'cylinder',radius:1,
  }}),/cylinder profile/);
});

test('a new convex polygon uses one profile for its frame, safe controls, focus, and spacing',()=>{
  const outline=[[-.5,0],[-.25,.5],[.25,.5],[.5,0],[.25,-.5],[-.25,-.5]];
  const profile={body:{width:2,height:1.6,depth:.25},contour:'polygon',outline,coverage:.9};
  const composer=createLivingSurfaceComposer({profiles:{'hex-archive':profile}});
  const {wrapper,primarySurface}=composer.surfaceLayout({id:'archive',shape:'hex-archive'});
  assert.deepEqual(wrapper.outline,outline);
  assert.equal(wrapper.shape,'hex-archive');
  assert.equal(wrapper.contour,'polygon');
  assert.equal(primarySurface.width,1.8);
  assert.ok(wrapper.contentBounds.width<primarySurface.width);
  assert.ok(wrapper.contentBounds.height<primarySurface.height);
  const frame=composer.focusDistance({shape:'hex-archive',viewportWidth:390,viewportHeight:844,occupancy:.55});
  assert.ok(frame.widthOccupancy<=.55&&frame.heightOccupancy<=.55);
  const packed=composer.solveLivingLayout([{id:'archive',shape:'hex-archive',position:[0,0,0],pinned:true},
    {id:'archive-2',shape:'hex-archive',position:[0,0,0]}],{gap:1});
  assert.equal(packed.diagnostics.collisionCount,0);
  assert.throws(()=>surfaceLayout({id:'bad',shape:'hex-archive',profile:{...profile,
    outline:[[-.5,0],[.5,0],[0,.5],[0,-.5]]}}),/convex/);
});

test('copy density never changes body or surface geometry and size only changes radius',()=>{
  const options={id:'same',shape:'cylinder',position:[9,8,7]};
  const low=surfaceLayout({...options,size:1,contentDensity:0});
  const high=surfaceLayout({...options,size:3,contentDensity:100});
  assert.deepEqual(high.bodyBounds,low.bodyBounds);
  assert.deepEqual(high.readableBounds,low.readableBounds);
  assert.deepEqual(high.primarySurface,low.primarySurface);
  assert.deepEqual(high.secondarySurfaces,low.secondarySurfaces);
  assert.equal(high.radius,low.radius*3);
  assert.equal(high.diagnostics.requiresScroll,true);
});

test('focus distance includes physical size, growth and both viewport axes',()=>{
  const basic={shape:'cylinder',viewportWidth:1280,viewportHeight:720,fov:60,occupancy:.4};
  const initial=focusDistance(basic);
  const scaled=focusDistance({...basic,size:1.5,baseScale:1.2,approachScale:1.8});
  const narrow=focusDistance({...basic,viewportWidth:375});
  assert.ok(initial.distance>initial.radius+.1);
  assert.ok(initial.occupancyEstimate<=.4);
  assert.ok(scaled.distance>initial.distance*2);
  assert.ok(scaled.occupancyEstimate<=.4);
  assert.ok(narrow.distance>initial.distance);
  assert.ok(narrow.widthOccupancy<=.4);
  assert.ok(focusDistance({...basic,shape:'cube'}).distance>0);
});

test('clear locations and original input are preserved',()=>{
  const items=[{id:'a',shape:'sphere',position:[0,0,0]},
    {id:'b',shape:'cylinder',position:[9,0,0]},
    {id:'c',shape:'phone',position:[-7,3,-2]}];
  const before=structuredClone(items),result=solveLivingLayout(items,{gap:.75});
  assert.deepEqual(items,before);
  assert.deepEqual(result.objects.map(object=>object.position),items.map(object=>object.position));
  assert.deepEqual(result.diagnostics.moved,[]);
  assert.equal(result.diagnostics.unresolvedCollisions,0);
});

test('20 mixed shapes separate deterministically while pinned coordinates remain fixed',()=>{
  const shapes=Object.keys(REALITY_TAB_FORMS);
  const items=Array.from({length:20},(_,index)=>({
    id:`object-${index}`,shape:shapes[index%shapes.length],size:1+(index%4)*.2,
    position:[0,0,0],locked:index===0,pinned:index===1,
  }));
  items[1].position=[5,0,0];
  const snapshot=structuredClone(items);
  const a=solveLivingLayout(items,{gap:.35});
  const b=solveLivingLayout(items,{gap:.35});
  assert.deepEqual(a,b);
  assert.deepEqual(items,snapshot);
  assert.deepEqual(a.objects[0].position,[0,0,0]);
  assert.deepEqual(a.objects[1].position,[5,0,0]);
  assert.equal(a.diagnostics.unresolvedCollisions,0);
  assert.equal(a.diagnostics.collisionCount,0);
  assert.equal(a.diagnostics.movedObjectCount,a.diagnostics.moved.length);
  assert.ok(a.diagnostics.minimumGap>=.35-1e-6);
  assert.ok(a.diagnostics.moved.length>=18);
  for(let i=0;i<a.objects.length;i++)for(let j=0;j<i;j++){
    const first=a.objects[i],second=a.objects[j];
    const distance=Math.hypot(...first.position.map((value,axis)=>value-second.position[axis]));
    assert.ok(distance>=first.radius+second.radius+.35-1e-6,
      `${first.id} and ${second.id} intersect by ${first.radius+second.radius+.35-distance}`);
  }
});

test('unresolvable locked pair is reported and never moved',()=>{
  const items=[{id:'fixed-a',shape:'cube',position:[0,0,0],locked:true},
    {id:'fixed-b',shape:'sphere',position:[0,0,0],pinned:true},
    {id:'moving',shape:'phone',position:[0,0,0]}];
  const result=solveLivingLayout(items);
  assert.deepEqual(result.objects[0].position,[0,0,0]);
  assert.deepEqual(result.objects[1].position,[0,0,0]);
  assert.equal(result.diagnostics.unresolvedCollisions,1);
  assert.deepEqual(result.diagnostics.collisions[0],{ids:['fixed-a','fixed-b'],fixed:true});
  assert.ok(!result.diagnostics.collisions.some(item=>item.ids.includes('moving')));
});

test('the wheel gives content, mutable object and travel their own priority',()=>{
  assert.equal(wheelIntent({overContent:true,overObject:true,mutable:true}),'scroll');
  assert.equal(wheelIntent({overObject:true,mutable:true}),'resize');
  assert.equal(wheelIntent({overObject:true,mutable:false}),'travel');
  assert.equal(wheelIntent({}),'travel');
});

test('reject invalid geometry and duplicate identities',()=>{
  assert.throws(()=>surfaceLayout({shape:'cube'}),/object id/);
  assert.throws(()=>surfaceLayout({id:'x',size:0}),/size/);
  assert.throws(()=>focusDistance({viewportWidth:0,viewportHeight:720}),/viewportWidth/);
  assert.throws(()=>solveLivingLayout([{id:'x'},{id:'x'}]),/duplicate/);
});

test('a packed location remains valid for the manual move guard at the same gap',()=>{
  for(const size of [1,24]){
    const input=[
      {id:'fixed',shape:'sphere',size,position:[0,0,0],locked:true},
      {id:'moved',shape:'sphere',size,position:[0,0,0]},
    ];
    const layout=solveLivingLayout(input,{gap:REALITY_TAB_GAP});
    assert.equal(layout.diagnostics.collisionCount,0);
    const packed=layout.objects.find(object=>object.id==='moved').position;
    const manual=resolveRealityTabPosition('moved',packed,layout.objects);
    assert.ok(Math.hypot(...manual.map((coordinate,index)=>coordinate-packed[index]))<.002,
      `manual movement should accept a packed sphere of size ${size}`);
    assert.ok(Math.hypot(...packed)<size*1.6+REALITY_TAB_GAP+.1,
      'a large sphere should use its physical radius rather than its bounding cube');
  }
});
