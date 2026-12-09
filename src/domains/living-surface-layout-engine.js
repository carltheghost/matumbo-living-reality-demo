import {REALITY_TAB_FORMS, REALITY_TAB_GAP, REALITY_NATIVE_READING_FACETS, realityTabRadius, resolveRealityTabPosition, waveTabContour, waveTabEnvelopeHeight} from './reality-tab-layout.js?v=20261204-reviewed-backlog1';

/**
 * Geometry and layout rules for Reality Lens living objects.
 *
 * The body owns its readable surfaces.  Content length can make a surface
 * scroll, but it must never make a sphere, cylinder, or card body grow into
 * an empty wall.  All functions are pure so the same rules work in the scene,
 * the CSS3D surface renderer, tests, and future XR adapters.
 */

const FACE_IDS=Object.freeze(['front','back','left','right','top','bottom']);
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const round=value=>Math.round(value*10000)/10000;
const freeze=value=>{
  if(value&&typeof value==='object'){
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};

function formFor(shape){return REALITY_TAB_FORMS[shape]??REALITY_TAB_FORMS.rectangle;}
function finitePositive(value,name){
  if(!Number.isFinite(value)||value<=0)throw Error(`${name} must be finite and positive`);
  return value;
}
function normalized(vector,fallback=[1,0,0]){
  const length=Math.hypot(...vector);
  if(length<1e-7)return [...fallback];
  return vector.map(value=>value/length);
}
function stableDirection(a,b,axis=null){
  const text=[String(a),String(b)].sort().join('\u0000');
  let hash=2166136261;
  for(const char of text){hash^=char.charCodeAt(0);hash=Math.imul(hash,16777619);}
  const angle=(hash>>>0)/4294967296*Math.PI*2;
  let vector=[Math.cos(angle),Math.sin(angle)*.42,Math.sin(angle)];
  if(axis){
    const unit=normalized(axis);
    const dot=vector[0]*unit[0]+vector[1]*unit[1]+vector[2]*unit[2];
    vector=vector.map((value,index)=>value-unit[index]*dot);
  }
  return normalized(vector);
}
function makeFace(id,width,height,position,rotation,{kind='plane',curvature=0,readable=true}={}){
  return freeze({
    id,
    width:round(width),
    height:round(height),
    position:position.map(round),
    rotation:rotation.map(round),
    kind,
    curvature:round(curvature),
    readable:Boolean(readable),
  });
}

const percent=value=>`${round(value)}%`;
function waveSurfaceClipPath(){
  const height=waveTabEnvelopeHeight(1);
  const points=waveTabContour(1,1).map(([x,y])=>
    `${percent((x+.5)*100)} ${percent((.5-y/height)*100)}`);
  return `polygon(${points.join(',')})`;
}

/** CSS silhouette for the same physical body used by the Three.js tab. */
export function livingSurfaceClipPath(shape='rectangle',profile){
  if(profile){
    const {wrapper}=surfaceLayout({id:'clip-profile',shape,profile});
    if(wrapper.contour==='polygon')return `polygon(${wrapper.outline.map(([x,y])=>`${percent((x+.5)*100)} ${percent((.5-y)*100)}`).join(',')})`;
    if(wrapper.contour==='circle')return 'ellipse(50% 50% at 50% 50%)';
    if(wrapper.contour==='cylinder')return 'inset(0 round 48% / 15%)';
    if(wrapper.contour==='wave')return waveSurfaceClipPath();
    return `inset(0 round ${percent(wrapper.cornerRadius/wrapper.width*100)})`;
  }
  const resolved=REALITY_TAB_FORMS[shape]?shape:'rectangle';
  // Native volume silhouettes come from the mesh. These already-inscribed
  // rectangular control areas must not be clipped a second time into a hole
  // or a triangle that would cut off an action button.
  if(REALITY_NATIVE_READING_FACETS[resolved])return 'inset(0 round 2%)';
  if(resolved==='wave')return waveSurfaceClipPath();
  if(resolved==='sphere')return 'ellipse(50% 50% at 50% 50%)';
  if(resolved==='cylinder')return 'inset(0 round 48% / 15%)';
  if(resolved==='phone')return 'inset(0 round 9%)';
  if(resolved==='square'||resolved==='cube')return 'inset(0 round 2.5%)';
  return 'inset(0 round 7%)';
}

function planarSurfaceLayout(shape,{clearance=.018,depthRatio=.42}={}){
  const form=formFor(shape),width=form.width,height=form.height;
  const depth=form.depth;
  // Extruded forms are authored from z=0 to z=depth. The skin belongs to
  // that front wall, not to an invented thicker, disconnected box.
  const z=depth+clearance;
  // The readable skin IS the front of the body, not a smaller browser card
  // pasted inside it. A wave includes the crest/trough envelope of its mesh.
  const frontWidth=width,frontHeight=shape==='wave'?waveTabEnvelopeHeight(height):height;
  return [
    makeFace('front',frontWidth,frontHeight,[0,0,z],[0,0,0],{kind:'front'}),
    makeFace('back',width*.82,height*.82,[0,0,-z],[0,Math.PI,0],{kind:'back',readable:false}),
    makeFace('left',depth*.82,height*.76,[-width/2-clearance,0,0],[0,-Math.PI/2,0],{kind:'edge',readable:false}),
    makeFace('right',depth*.82,height*.76,[width/2+clearance,0,0],[0,Math.PI/2,0],{kind:'edge',readable:false}),
    makeFace('top',width*.74,depth*.74,[0,height/2+clearance,0],[-Math.PI/2,0,0],{kind:'edge',readable:false}),
    makeFace('bottom',width*.74,depth*.74,[0,-height/2-clearance,0],[Math.PI/2,0,0],{kind:'edge',readable:false}),
  ];
}

function cylinderSurfaceLayout({clearance=.018,depthRatio=.42,form=formFor('cylinder')}={}){
  const radius=Math.max(form.radius,form.depth/2,form.width/2*.94),height=form.height;
  const arc=Math.PI*.64;
  // A chord is deliberately smaller than the cylinder wall. The primary
  // reading face lives on the front arc rather than filling its whole height.
  const aspect=form.width/form.height,maxHeight=height*.76;
  const frontWidth=Math.min(form.width*.9,2*radius*Math.sin(arc/2)*.98,maxHeight*aspect);
  const frontHeight=frontWidth/aspect;
  const sideWidth=Math.max(.42,frontWidth*.58),sideHeight=Math.min(height*.64,frontHeight*.82);
  const cap=Math.min(radius*1.26,frontWidth*.92);
  return [
    makeFace('front',frontWidth,frontHeight,[0,0,Math.sqrt(radius*radius-(frontWidth/2)**2)+clearance],[0,0,0],{kind:'arc',curvature:arc}),
    makeFace('back',frontWidth*.78,frontHeight*.76,[0,0,-radius-clearance],[0,Math.PI,0],{kind:'arc',curvature:arc,readable:false}),
    makeFace('left',sideWidth,sideHeight,[-radius-clearance,0,0],[0,-Math.PI/2,0],{kind:'arc',curvature:arc*.58,readable:false}),
    makeFace('right',sideWidth,sideHeight,[radius+clearance,0,0],[0,Math.PI/2,0],{kind:'arc',curvature:arc*.58,readable:false}),
    makeFace('top',cap,cap,[0,height/2+clearance,0],[-Math.PI/2,0,0],{kind:'cap',readable:false}),
    makeFace('bottom',cap,cap,[0,-height/2-clearance,0],[Math.PI/2,0,0],{kind:'cap',readable:false}),
  ];
}

function sphereSurfaceLayout({clearance=.018,depthRatio=.42,form=formFor('sphere')}={}){
  const radius=Math.max(form.radius,Math.min(form.width,form.height,form.depth)/2);
  // Keep text on the front hemisphere. The other tangent segments exist for
  // atmosphere and short metadata, not as duplicate browser windows.
  const primary=radius*1.62,side=radius*.88,cap=radius*1.08;
  return [
    makeFace('front',primary,primary,[0,0,Math.sqrt(radius*radius-(primary/2)**2)+clearance],[0,0,0],{kind:'hemisphere',curvature:Math.PI*.58}),
    makeFace('back',primary*.68,primary*.68,[0,0,-radius-clearance],[0,Math.PI,0],{kind:'hemisphere',curvature:Math.PI*.42,readable:false}),
    makeFace('left',side,side,[-radius*.86-clearance,0,radius*.16],[0,-Math.PI/2.55,0],{kind:'hemisphere',curvature:Math.PI*.34,readable:false}),
    makeFace('right',side,side,[radius*.86+clearance,0,radius*.16],[0,Math.PI/2.55,0],{kind:'hemisphere',curvature:Math.PI*.34,readable:false}),
    makeFace('top',cap,cap,[0,radius*.86+clearance,0],[-Math.PI/2.55,0,0],{kind:'hemisphere',curvature:Math.PI*.3,readable:false}),
    makeFace('bottom',cap,cap,[0,-radius*.86-clearance,0],[Math.PI/2.55,0,0],{kind:'hemisphere',curvature:Math.PI*.3,readable:false}),
  ];
}

function cubeSurfaceLayout({clearance=.018,depthRatio=.42}={}){
  const form=formFor('cube'),edge=Math.min(form.width,form.height,form.depth),half=edge/2+clearance;
  const primary=edge*.88,side=edge*.7;
  return [
    makeFace('front',primary,primary,[0,0,half],[0,0,0],{kind:'face'}),
    makeFace('back',side,side,[0,0,-half],[0,Math.PI,0],{kind:'face',readable:false}),
    makeFace('left',side,side,[-half,0,0],[0,-Math.PI/2,0],{kind:'face',readable:false}),
    makeFace('right',side,side,[half,0,0],[0,Math.PI/2,0],{kind:'face',readable:false}),
    makeFace('top',side,side,[0,half,0],[-Math.PI/2,0,0],{kind:'face',readable:false}),
    makeFace('bottom',side,side,[0,-half,0],[Math.PI/2,0,0],{kind:'face',readable:false}),
  ];
}

function nativeFacetSurfaceLayout(shape,{clearance=.018}={}){
  const form=formFor(shape),facet=REALITY_NATIVE_READING_FACETS[shape];
  return [
    makeFace('front',facet.width,facet.height,[facet.x,facet.y,facet.z+clearance],[0,0,0],{kind:'native-facet'}),
    makeFace('back',facet.width,facet.height,[0,0,-form.depth/2-clearance],[0,Math.PI,0],{kind:'context',readable:false}),
    makeFace('left',form.depth*.5,form.height*.4,[-form.width/2-clearance,0,0],[0,-Math.PI/2,0],{kind:'context',readable:false}),
    makeFace('right',form.depth*.5,form.height*.4,[form.width/2+clearance,0,0],[0,Math.PI/2,0],{kind:'context',readable:false}),
    makeFace('top',form.width*.4,form.depth*.5,[0,form.height/2+clearance,0],[-Math.PI/2,0,0],{kind:'context',readable:false}),
    makeFace('bottom',form.width*.4,form.depth*.5,[0,-form.height/2-clearance,0],[Math.PI/2,0,0],{kind:'context',readable:false}),
  ];
}

/** Return six bounded, outward-facing content anchors for one shape. */
export function createLivingSurfaceMap(shape='rectangle',options={}){
  const {depthRatio=.42,clearance=.018,profile}=options;
  finitePositive(depthRatio,'Living surface depth ratio');
  if(!Number.isFinite(clearance)||clearance<0)throw Error('Living surface clearance must be finite and non-negative');
  if(profile){
    const layout=surfaceLayout({id:'profiled-surface',shape,profile});
    const form={...layout.bodyBounds,radius:layout.wrapper.radius??layout.wrapper.cornerRadius};
    const byId=new Map([layout.primarySurface,...layout.secondarySurfaces].map(face=>[face.id,face]));
    if(!byId.has('top'))byId.set('top',surface('top',form.width*.74,form.depth*.74,[0,form.height/2+clearance,0],[-Math.PI/2,0,0],[0,1,0]));
    if(!byId.has('bottom'))byId.set('bottom',surface('bottom',form.width*.74,form.depth*.74,[0,-form.height/2-clearance,0],[Math.PI/2,0,0],[0,-1,0]));
    const faces=FACE_IDS.map(id=>{const face=byId.get(id);return makeFace(id,face.width,face.height,face.position,face.rotation,{kind:id==='front'?'front':'edge',readable:id==='front'});});
    return freeze({shape,body:form,primary:faces[0],faces,profileLayout:layout});
  }
  const resolved=REALITY_TAB_FORMS[shape]?shape:'rectangle';
  const faces=REALITY_NATIVE_READING_FACETS[resolved]
    ?nativeFacetSurfaceLayout(resolved,{clearance})
    :resolved==='cylinder'
    ?cylinderSurfaceLayout({depthRatio,clearance})
    :resolved==='sphere'
      ?sphereSurfaceLayout({depthRatio,clearance})
      :resolved==='cube'
        ?cubeSurfaceLayout({depthRatio,clearance})
        :planarSurfaceLayout(resolved,{depthRatio,clearance});
  return freeze({shape:resolved,body:freeze({...formFor(resolved)}),primary:faces[0],faces});
}

/**
 * Optical layout, not texture resolution. One CSS pixel should project to
 * approximately one screen pixel when reading. A fixed 320px/unit raster
 * made 16px text microscopic on phone/cylinder bodies. Quantization plus a
 * caller-side hysteresis prevents continuous layout while approaching.
 */
export function composeLivingSurface({shape='rectangle',profile,worldScale=1,verticalScale=worldScale,distance=9,viewportWidth=1280,viewportHeight=900,fov=60,faceCosine=1}={}){
  for(const [value,name] of [[worldScale,'World scale'],[distance,'Surface distance'],[viewportWidth,'Viewport width'],[viewportHeight,'Viewport height'],[fov,'Camera field of view']])finitePositive(value,name);
  if(fov>=179||!Number.isFinite(faceCosine)||faceCosine<-1||faceCosine>1)throw Error('Invalid readable projection');
  finitePositive(verticalScale,'Vertical world scale');
  const map=createLivingSurfaceMap(shape,{profile}),face=map.primary;
  const pixelsPerUnit=viewportHeight*worldScale/(2*distance*Math.tan(fov*Math.PI/360));
  const density=Math.max(8,Math.round(pixelsPerUnit/8)*8);
  const densityY=Math.max(8,Math.round(pixelsPerUnit*verticalScale/worldScale/8)*8);
  const width=Math.max(1,Math.round(face.width*density)),height=Math.max(1,Math.round(face.height*densityY));
  const actualWidth=face.width*pixelsPerUnit*Math.max(0,faceCosine),actualHeight=face.height*pixelsPerUnit*verticalScale/worldScale;
  const inset=!profile&&REALITY_NATIVE_READING_FACETS[shape]?6:shape==='sphere'?Math.round(width*.15):shape==='cylinder'?Math.round(width*.07):16;
  return freeze({shape:map.shape,width,height,pixelsPerUnit:density,pixelsPerUnitY:densityY,cssScale:1/density,cssScaleY:1/densityY,
    actualWidth,actualHeight,columns:width-inset*2>=620?2:1,inset,
    textPx:16,touchPx:44,readable:actualWidth>=160&&actualHeight>=160&&faceCosine>=.72,
    needsTurn:faceCosine<.92,mode:width<220?'compact':width<620?'reading':'expanded',
    // No letter shrinking and no silhouette stretching to fit long content.
    overflow:'scroll',bodyMutation:false,source:'owning-object-projection'});
}

/** A device projection may reflow the whole body, never the canonical entity.
 * Wide forms unfold vertically on a portrait phone; tall forms broaden in
 * landscape. Corners, cut facets, wave edges and volume travel together. */
export function livingReadingProjection({shape='rectangle',profile,viewportWidth=1280,viewportHeight=900}={}){
  finitePositive(viewportWidth,'Viewport width');finitePositive(viewportHeight,'Viewport height');
  const face=createLivingSurfaceMap(shape,{profile}).primary;
  const landscape=viewportHeight<=600&&viewportWidth>viewportHeight;
  const portrait=!landscape&&viewportWidth<=700;
  const aspect=face.width/face.height;
  // A narrow reading facet does not turn its entire ring or polyhedron into
  // a stretched card on phones. The same bounded skin scrolls at normal text
  // and touch sizes while the native volume retains its proportions.
  const targetAspect=!profile&&REALITY_NATIVE_READING_FACETS[shape]?aspect:landscape?Math.max(aspect,1.7):portrait?Math.min(aspect,.78):aspect;
  const stretch=targetAspect>aspect?[targetAspect/aspect,1,1]:[1,aspect/targetAspect,1];
  return freeze({shape:createLivingSurfaceMap(shape,{profile}).shape,stretch,
    mode:landscape?'landscape':portrait?'portrait':'desktop',
    safeTop:landscape?60:portrait?182:112,safeBottom:landscape?72:portrait?186:142,safeSide:landscape?28:portrait?20:48,
    targetAspect,canonicalShapeUnchanged:true,authority:'projection-only'});
}

/** Fit the body and its reading skin. Small native facets use an intentional
 * close reading view of their own body, so phone controls never shrink to
 * the annulus thickness or a triangle tip. Overview still frames the body. */
export function readingFrameForLivingObject({shape='rectangle',profile,size=1,approachScale=1,stretch=[1,1,1],viewportWidth=1280,viewportHeight=900,fov=60,safeTop=110,safeBottom=150,safeSide=20,maxDistance=190}={}){
  for(const [value,name] of [[size,'Object size'],[approachScale,'Approach scale'],[viewportWidth,'Viewport width'],[viewportHeight,'Viewport height'],[fov,'Camera field of view']])finitePositive(value,name);
  if([safeTop,safeBottom,safeSide].some(value=>!Number.isFinite(value)||value<0)||fov>=179)throw Error('Invalid reading frame');
  if(!Array.isArray(stretch)||stretch.length!==3||stretch.some(value=>!Number.isFinite(value)||value<=0))throw Error('Invalid reading stretch');
  const {body,primary}=createLivingSurfaceMap(shape,{profile}),scale=size*approachScale;
  const nativeFacet=!profile&&Boolean(REALITY_NATIVE_READING_FACETS[shape]);
  if(nativeFacet)safeTop=safeBottom=Math.max(safeTop,safeBottom);
  const availableWidth=Math.max(80,viewportWidth-safeSide*2),availableHeight=Math.max(100,viewportHeight-safeTop-safeBottom);
  const tangent=Math.tan(fov*Math.PI/360),unit=viewportHeight/(2*tangent);
  // Account for the skin being forward of the center. Looking at just the
  // center-distance allowed sphere surfaces to leap over the header.
  const skinDistance=Math.max(primary.width*stretch[0]*unit/availableWidth,primary.height*stretch[1]*unit/availableHeight)*scale;
  const bodyDistance=Math.max(body.width*stretch[0]*unit/availableWidth,body.height*stretch[1]*unit/availableHeight)*scale;
  const wanted=(nativeFacet?skinDistance+primary.position[2]*stretch[2]*scale:
    Math.max(skinDistance+primary.position[2]*stretch[2]*scale,bodyDistance))*1.025;
  const distance=clamp(wanted,.7,maxDistance);
  return freeze({distance,unclampedDistance:wanted,capped:distance!==wanted,
    targetYOffset:(safeBottom-safeTop)/2/viewportHeight*2*distance*tangent,
    availableWidth,availableHeight,occupancy:availableHeight/viewportHeight,
    framing:nativeFacet?'native-reading-facet':'whole-body',
    bodyRadius:(profile?surfaceLayout({id:'radius',shape,size,profile}).radius:realityTabRadius({shape,size}))*approachScale});
}

/** The readable primary surface, not the whole body, projected into pixels. */
export function projectLivingSurface({shape='rectangle',profile,size=1,distance=9,approachScale=1,viewportHeight=900,fov=60}={}){
  for(const [value,name] of [[size,'Object size'],[distance,'Camera distance'],[approachScale,'Approach scale'],[viewportHeight,'Viewport height'],[fov,'Camera field of view']])finitePositive(value,name);
  const surface=createLivingSurfaceMap(shape,{profile}).primary;
  const pixelsPerUnit=viewportHeight/(2*distance*Math.tan(fov*Math.PI/360));
  const scale=size*approachScale;
  const body=profile?createLivingSurfaceMap(shape,{profile}).body:formFor(shape);
  return freeze({
    shape:createLivingSurfaceMap(shape,{profile}).shape,
    width:surface.width*scale*pixelsPerUnit,
    height:surface.height*scale*pixelsPerUnit,
    bodyWidth:body.width*scale*pixelsPerUnit,
    bodyHeight:body.height*scale*pixelsPerUnit,
    pixelsPerUnit,
    primary:surface,
  });
}

/**
 * Fit a live surface into a readable part of the viewport. It intentionally
 * clamps the panel, never the world object, so long content scrolls instead of
 * growing the geometry.
 */
export function fitLivingSurface({shape='rectangle',profile,size=1,distance=9,approachScale=1,viewportWidth=1280,viewportHeight=900,fov=60,safeWidth=32,safeHeight=176,inset=0,screenWidth=.64,screenHeight=.64}={}){
  for(const [value,name] of [[viewportWidth,'Viewport width'],[viewportHeight,'Viewport height']])finitePositive(value,name);
  if(!Number.isFinite(inset)||inset<0||inset>=.5)throw Error('Living surface inset must be between zero and one half');
  if(!Number.isFinite(screenWidth)||screenWidth<=0||screenWidth>1||!Number.isFinite(screenHeight)||screenHeight<=0||screenHeight>1)throw Error('Living surface screen limits must be between zero and one');
  const projected=projectLivingSurface({shape,profile,size,distance,approachScale,viewportHeight,fov});
  const availableWidth=Math.max(1,viewportWidth-safeWidth),availableHeight=Math.max(1,viewportHeight-safeHeight);
  const maxWidth=Math.max(1,availableWidth*screenWidth),maxHeight=Math.max(1,availableHeight*screenHeight);
  const scale=Math.min(1,maxWidth/projected.width,maxHeight/projected.height)*(1-inset*2);
  const width=Math.max(1,projected.width*scale),height=Math.max(1,projected.height*scale);
  return freeze({
    shape:projected.shape,
    width,
    height,
    objectWidth:Math.min(projected.bodyWidth,availableWidth),
    objectHeight:Math.min(projected.bodyHeight,availableHeight),
    aspectRatio:projected.width/projected.height,
    scale,
    maxWidth,
    maxHeight,
    scrollable:true,
    overflowed:scale<.999,
    primary:projected.primary,
  });
}

/** Calculate a camera distance that keeps a selected body readable but bounded. */
export function focusDistanceForLivingObject({shape='rectangle',profile,size=1,approachScale=1,viewportWidth=1280,viewportHeight=900,fov=60,occupancy=.54,minDistance=7.4,maxDistance=190}={}){
  for(const [value,name] of [[size,'Object size'],[approachScale,'Approach scale'],[viewportWidth,'Viewport width'],[viewportHeight,'Viewport height'],[fov,'Camera field of view'],[occupancy,'Focus occupancy'],[minDistance,'Minimum focus distance'],[maxDistance,'Maximum focus distance']])finitePositive(value,name);
  if(occupancy>=.9||minDistance>maxDistance)throw Error('Living focus bounds are invalid');
  const form=profile?createLivingSurfaceMap(shape,{profile}).body:formFor(shape),scale=size*approachScale,viewportAspect=viewportWidth/viewportHeight;
  // Preserve both vertical and horizontal breathing room. A wide wave uses
  // its width as the limiting dimension; a tall phone/cylinder uses height.
  const apparentHeight=Math.max(form.height,form.width/Math.max(.35,viewportAspect))*scale;
  const unclamped=apparentHeight/(2*occupancy*Math.tan(fov*Math.PI/360));
  const distance=clamp(unclamped,minDistance,maxDistance);
  return freeze({
    shape:profile||REALITY_TAB_FORMS[shape]?shape:'rectangle',
    distance,
    unclampedDistance:unclamped,
    occupancy,
    capped:Math.abs(distance-unclamped)>.0001,
    bodyRadius:(profile?surfaceLayout({id:'radius',shape,size,profile}).radius:realityTabRadius({shape,size}))*approachScale,
  });
}

/**
 * Relax a field of tabs without random motion.  Locked/anchor objects are
 * immovable; mutable neighbours receive the correction.  With an axis, the
 * solver prefers sideways motion so the Lens continues to read as a widening
 * cone rather than a flat pile.
 */
export function relaxLivingRealityLayout(objects,{gap=1.28,maxIterations=18,bounds=60,axis=null}={}){
  if(!Array.isArray(objects))throw Error('Living layout needs an object list');
  finitePositive(gap,'Living layout gap');
  if(!Number.isInteger(maxIterations)||maxIterations<1)throw Error('Living layout iterations must be a positive integer');
  finitePositive(bounds,'Living layout bounds');
  const axisUnit=axis?normalized(axis):null;
  const nodes=objects.map(object=>{
    if(!object?.id||!Array.isArray(object.position)||object.position.length!==3||object.position.some(value=>!Number.isFinite(value)))throw Error('Each living layout object needs an id and finite position');
    return {...object,position:[...object.position],radius:object.profile?surfaceLayout({id:object.id,shape:object.shape,size:object.size??1,profile:object.profile}).radius:realityTabRadius(object),fixed:Boolean(object.anchor||object.locked)};
  });
  let movedObjectCount=0;
  for(let iteration=0;iteration<maxIterations;iteration++){
    let moved=false;
    for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){
      const a=nodes[i],b=nodes[j],delta=a.position.map((value,index)=>value-b.position[index]);
      let distance=Math.hypot(...delta),direction;
      if(distance<1e-6){direction=stableDirection(a.id,b.id,axisUnit);distance=1e-6;}
      else direction=delta.map(value=>value/distance);
      if(axisUnit){
        const axisDot=direction[0]*axisUnit[0]+direction[1]*axisUnit[1]+direction[2]*axisUnit[2];
        const lateral=direction.map((value,index)=>value-axisUnit[index]*axisDot);
        if(Math.hypot(...lateral)>.08)direction=normalized(lateral);
        else direction=stableDirection(a.id,b.id,axisUnit);
      }
      const minimum=a.radius+b.radius+gap;
      if(distance>=minimum)continue;
      const correction=(minimum-distance+.012);
      const weights=a.fixed&&b.fixed?[0,0]:a.fixed?[0,1]:b.fixed?[1,0]:[.5,.5];
      for(const [node,weight,sign] of [[a,weights[0],1],[b,weights[1],-1]]){
        if(!weight)continue;
        node.position=node.position.map((value,index)=>clamp(value+direction[index]*correction*weight*sign,-bounds,bounds));
        moved=true;movedObjectCount++;
      }
    }
    if(!moved)break;
  }
  let collisionCount=0,minimumGap=Infinity;
  for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){
    const a=nodes[i],b=nodes[j],distance=Math.hypot(...a.position.map((value,index)=>value-b.position[index]));
    const clearance=distance-a.radius-b.radius;minimumGap=Math.min(minimumGap,clearance);
    if(clearance<gap-.002)collisionCount++;
  }
  return freeze({
    objects:nodes.map(({radius,fixed,...object})=>({...object,position:object.position.map(round)})),
    diagnostics:{collisionCount,minimumGap:Number.isFinite(minimumGap)?round(minimumGap):null,movedObjectCount},
  });
}

export function createLivingSurfaceLayoutEngine(){
  return freeze({
    faces:FACE_IDS,
    surfaceMap:createLivingSurfaceMap,
    project:projectLivingSurface,
    fit:fitLivingSurface,
    focusFrame:focusDistanceForLivingObject,
    readingFrame:readingFrameForLivingObject,
    compose:composeLivingSurface,
    readingProjection:livingReadingProjection,
    clipPath:livingSurfaceClipPath,
    relax:relaxLivingRealityLayout,
  });
}

export const livingSurfaceLayoutEngine=createLivingSurfaceLayoutEngine();

// Bounded Reality Lens placement and projection APIs used by the current renderer.
/**
 * Pure projection geometry for a Reality Lens object. Coordinates on a
 * surface are local to its root; the object's workspace position is applied
 * by the renderer exactly once. Nothing here changes the canonical object.
 */

const OFFSET=.018;
const TAU=Math.PI*2;
const ROUND=value=>Math.round(value*1e6)/1e6;
function stableHash(value){let hash=2166136261;for(const char of String(value)){hash^=char.charCodeAt(0);hash=Math.imul(hash,16777619);}return hash>>>0;}

function positive(value,name){
  if(!Number.isFinite(value)||value<=0)throw new RangeError(`${name} must be finite and positive`);
  return value;
}
function nonNegative(value,name){
  if(!Number.isFinite(value)||value<0)throw new RangeError(`${name} must be finite and nonnegative`);
  return value;
}
function formOf(shape){return REALITY_TAB_FORMS[shape]??REALITY_TAB_FORMS.rectangle;}
function shapeOf(shape){return REALITY_TAB_FORMS[shape]?shape:'rectangle';}
const WRAPPER_CONTOURS=new Set(['rounded-rectangle','circle','cylinder','wave','polygon']);
function polygonOutline(vertices){
  if(!Array.isArray(vertices)||vertices.length<3||vertices.length>24||vertices.some(point=>
    !Array.isArray(point)||point.length!==2||point.some(value=>!Number.isFinite(value)||Math.abs(value)>.5)))
    throw new RangeError('polygon outline needs 3–24 normalized [x,y] vertices within ±0.5');
  const outline=vertices.map(point=>[...point]);
  const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  let winding=0;
  for(let index=0;index<outline.length;index++){
    const a=outline[index],b=outline[(index+1)%outline.length],c=outline[(index+2)%outline.length];
    const bend=cross(a,b,c),center=cross(a,b,[0,0]);
    if(Math.abs(bend)<1e-6||Math.abs(center)<1e-6||winding&&bend*winding<0||bend*center<0)
      throw new RangeError('polygon outline must be convex, nondegenerate, and contain its center');
    winding=Math.sign(bend);
  }
  const xs=outline.map(point=>point[0]),ys=outline.map(point=>point[1]);
  if(Math.abs(Math.min(...xs)+.5)>.001||Math.abs(Math.max(...xs)-.5)>.001||
    Math.abs(Math.min(...ys)+.5)>.001||Math.abs(Math.max(...ys)-.5)>.001)
    throw new RangeError('polygon outline must span its declared body width and height');
  return outline;
}
function polygonContentBounds(outline,width,height,faceWidth,faceHeight){
  const inside=(x,y)=>outline.every((a,index)=>{
    const b=outline[(index+1)%outline.length],edgeX=(b[0]-a[0])*width,edgeY=(b[1]-a[1])*height;
    const pointX=x-a[0]*width,pointY=y-a[1]*height;
    const centerCross=edgeX*(-a[1]*height)-edgeY*(-a[0]*width);
    return (edgeX*pointY-edgeY*pointX)*centerCross>=-1e-9;
  });
  let low=0,high=1;
  for(let iteration=0;iteration<26;iteration++){
    const scale=(low+high)/2,x=faceWidth*scale/2,y=faceHeight*scale/2;
    if([[-x,-y],[-x,y],[x,-y],[x,y]].every(([px,py])=>inside(px,py)))low=scale;
    else high=scale;
  }
  return {width:ROUND(faceWidth*low*.96),height:ROUND(faceHeight*low*.96)};
}
function builtinWrapperProfile(shape){
  const form=formOf(shape),curved=shape==='sphere'||shape==='cylinder';
  return {body:{width:form.width,height:form.height,depth:form.depth},
    contour:shape==='sphere'?'circle':shape==='cylinder'?'cylinder':shape==='wave'?'wave':'rounded-rectangle',
    coverage:.9,cornerRadius:shape==='cube'?.07:form.radius,
    radius:curved?Math.min(form.width,form.depth)/2:undefined,
    centered:curved||shape==='cube'||Boolean(REALITY_NATIVE_READING_FACETS[shape])};
}
/** Profiles specify local physical dimensions, so one more object form can be
 * introduced without changing the renderer's placement algorithm. */
function wrapperProfile(shape,override){
  if(override!==undefined&&(override===null||typeof override!=='object'||Array.isArray(override)))
    throw new TypeError('wrapper profile must be an object');
  const base=builtinWrapperProfile(shape),input=override??{};
  const body={...base.body,...input.body};
  for(const axis of ['width','height','depth'])positive(body[axis],`profile body ${axis}`);
  const contour=input.contour??base.contour;
  if(!WRAPPER_CONTOURS.has(contour))throw new RangeError('profile contour must be rounded-rectangle, circle, cylinder, wave, or polygon');
  const outline=contour==='polygon'?polygonOutline(input.outline):null;
  const coverage=input.coverage??(input.inset===undefined?base.coverage:1-2*input.inset);
  if(!Number.isFinite(coverage)||coverage<=0||coverage>=1)
    throw new RangeError('profile coverage must be between zero and one');
  const cornerRadius=input.cornerRadius??base.cornerRadius;
  nonNegative(cornerRadius,'profile cornerRadius');
  const radius=input.radius??(contour==='circle'?Math.min(body.width,body.height,body.depth)/2:
    contour==='cylinder'?Math.min(body.width,body.depth)/2:undefined);
  if(radius!==undefined)positive(radius,'profile radius');
  if(contour==='circle'&&(
    Math.abs(body.width-body.height)>body.width*.001||
    Math.abs(body.width-body.depth)>body.width*.001||
    Math.abs(radius-body.width/2)>body.width*.001))
    throw new RangeError('circular sphere profile needs equal body dimensions and radius equal to half its diameter');
  if(contour==='cylinder'&&(
    Math.abs(body.width-body.depth)>body.width*.001||
    Math.abs(radius-body.width/2)>body.width*.001))
    throw new RangeError('cylinder profile needs equal width and depth and radius equal to half its diameter');
  const centered=input.centered??(contour==='circle'||contour==='cylinder'||shape==='cube'||Boolean(REALITY_NATIVE_READING_FACETS[shape]));
  const clearance=centered?OFFSET:.04;
  const defaultFront=(contour==='circle'||contour==='cylinder'?radius:
    centered?body.depth/2:body.depth)+clearance;
  const frontDepth=input.frontDepth??defaultFront;
  positive(frontDepth,'profile frontDepth');
  const physicalFront=contour==='circle'||contour==='cylinder'?radius:
    centered?body.depth/2:body.depth;
  if(frontDepth<physicalFront+.001)
    throw new RangeError('profile frontDepth must place the readable face outside its body');
  return {body,contour,outline,coverage,cornerRadius,radius,centered:Boolean(centered),frontDepth};
}
function positionOf(position){
  const coordinates=Array.isArray(position)?position:[position?.x,position?.y,position?.z];
  if(coordinates.length!==3||coordinates.some(value=>!Number.isFinite(value)))
    throw new TypeError('position must contain three finite coordinates');
  return [...coordinates];
}
function boundingRadius(shape,form,contour=shape){
  if(contour==='circle'||contour==='sphere')return Math.min(form.width,form.height,form.depth)/2;
  if(contour==='cylinder')return Math.hypot(Math.min(form.width,form.depth)/2,form.height/2);
  if(shape==='torus')return Math.min(form.width,form.height)/2;
  if(shape==='octahedron')return Math.max(form.width,form.height,form.depth)/2;
  return Math.hypot(form.width/2,form.height/2,form.depth/2);
}
function surface(id,width,height,position,rotation,normal,arcDegrees,curvatureRadius){
  const [pitch,yaw]=rotation,up=[Math.sin(yaw)*Math.sin(pitch),Math.cos(pitch),Math.cos(yaw)*Math.sin(pitch)];
  const result={id,width:ROUND(width),height:ROUND(height),
    position:position.map(ROUND),rotation:rotation.map(ROUND),normal:normal.map(ROUND),up:up.map(ROUND)};
  if(arcDegrees!==undefined)result.arcDegrees=arcDegrees;
  if(curvatureRadius!==undefined)result.curvatureRadius=ROUND(curvatureRadius);
  return result;
}

/**
 * Describe the native body and its readable face from the same profile.
 * size changes only the outer root scale and layout radius; copy density only
 * requests scrolling within the same face.
 */
export function surfaceLayout({id,shape='rectangle',size=1,contentDensity=0,position=[0,0,0],locked=false,profile}={}){
  if(id===undefined||id===null||String(id).length===0)throw new TypeError('object id is required');
  positive(size,'size');
  nonNegative(contentDensity,'contentDensity');
  const anchor=positionOf(position),name=profile?String(shape):shapeOf(shape);
  const selected=wrapperProfile(name,profile),form=selected.body;
  const {contour,coverage,frontDepth,centered}=selected;
  const bodyBounds={width:form.width,height:form.height,depth:form.depth};
  const radius=ROUND(boundingRadius(profile?null:name,form,contour)*size);
  // The face is the outer presentation area. A rectangular control viewport
  // inside a circular skin must fit its diagonal inside the circle; otherwise
  // its corners protrude past the object even when both are centered.
  const faceWidth=ROUND(form.width*coverage),faceHeight=ROUND(form.height*coverage);
  const polygonContent=contour==='polygon'?polygonContentBounds(selected.outline,form.width,form.height,faceWidth,faceHeight):null;
  let contentWidth=polygonContent?.width??faceWidth;
  let contentHeight=polygonContent?.height??faceHeight;
  let primarySurface,secondarySurfaces;
  if(!profile||contour==='cylinder'||contour==='circle'){
    // Existing curved bodies have a machined cap. Their profile API must use
    // that same cap, not the old tangent plane beyond the uncut sphere.
    const nativeForm={...form,radius:selected.radius};
    const faces=!profile?createLivingSurfaceMap(name).faces:contour==='cylinder'
      ?cylinderSurfaceLayout({form:nativeForm}):sphereSurfaceLayout({form:nativeForm});
    const converted=faces.map(face=>{
      const [pitch,yaw]=face.rotation;
      return surface(face.id,face.width,face.height,face.position,face.rotation,
        [Math.sin(yaw)*Math.cos(pitch),-Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)]);
    });
    [primarySurface,...secondarySurfaces]=converted;
    contentWidth=primarySurface.width;contentHeight=primarySurface.height;
    if(contour==='circle'){
      contentWidth=ROUND(contentWidth/Math.SQRT2*.96);
      contentHeight=ROUND(contentHeight/Math.SQRT2*.96);
    }
  }else{
    // Extruded flat forms occupy z=[0,depth]; the centered cube occupies
    // z=[-depth/2,+depth/2]. Never put the face inside the solid shell.
    const clearance=centered?OFFSET:.04;
    const back=(centered?-form.depth/2:0)-clearance,sideZ=centered?0:form.depth/2;
    primarySurface=surface('front',faceWidth,faceHeight,[0,0,frontDepth],[0,0,0],[0,0,1]);
    secondarySurfaces=[
      surface('back',faceWidth,faceHeight,[0,0,back],[0,Math.PI,0],[0,0,-1]),
      surface('left',form.depth*.72,faceHeight,[-form.width/2-clearance,0,sideZ],[0,-Math.PI/2,0],[-1,0,0]),
      surface('right',form.depth*.72,faceHeight,[form.width/2+clearance,0,sideZ],[0,Math.PI/2,0],[1,0,0]),
    ];
    if(centered)secondarySurfaces.push(
      surface('top',faceWidth,form.depth*.72,[0,form.height/2+OFFSET,0],[-Math.PI/2,0,0],[0,1,0]),
      surface('bottom',faceWidth,form.depth*.72,[0,-form.height/2-OFFSET,0],[Math.PI/2,0,0],[0,-1,0]));
  }
  const wrapper={shape:name,contour,width:ROUND(form.width),height:ROUND(form.height),depth:ROUND(form.depth),
    frontDepth:primarySurface.position[2],cornerRadius:ROUND(Math.min(selected.cornerRadius,form.width/2,form.height/2)),
    inset:ROUND((1-primarySurface.width/form.width)/2),coverage:ROUND(primarySurface.width/form.width),radius:selected.radius===undefined?null:ROUND(selected.radius),
    outline:selected.outline,
    frameBounds:{width:ROUND(form.width),height:ROUND(form.height)},
    contentBounds:{width:contentWidth,height:contentHeight}};
  return {objectId:String(id),primarySurface,secondarySurfaces,
    readableBounds:{width:contentWidth,height:contentHeight},bodyBounds,radius,wrapper,
    diagnostics:{shape:name,locked:Boolean(locked),anchorPosition:anchor,
      contentDensity,requiresScroll:contentDensity>1,geometryDependsOnContent:false}};
}

/** Inject more object forms without adding another shape-specific renderer
 * branch. A per-object profile may still override a registry entry. */
export function createLivingSurfaceComposer({profiles={}}={}){
  if(!profiles||typeof profiles!=='object'||Array.isArray(profiles))throw new TypeError('profiles must be an object');
  const registry=new Map(Object.entries(profiles).map(([shape,profile])=>{
    if(!shape)throw new TypeError('profile shape must have an id');
    return [shape,wrapperProfile(shape,profile)];
  }));
  return Object.freeze({
    profileFor(shape){return registry.has(shape)?structuredClone(registry.get(shape)):wrapperProfile(shape);},
    surfaceLayout(options={}){return surfaceLayout({...options,profile:options.profile??registry.get(options.shape)});},
    focusDistance(options={}){return focusDistance({...options,profile:options.profile??registry.get(options.shape)});},
    solveLivingLayout(items,options={}){return solveLivingLayout(items,{...options,profiles:Object.fromEntries(registry)});},
  });
}

/** Camera framing from the scaled body's actual projected width and height.
 * Content length never enters this calculation; it scrolls on the skin. */
export function focusDistance({shape='rectangle',profile,size=1,baseScale=1,approachScale=1,
  viewportWidth,viewportHeight,fov=60,occupancy=.5}={}){
  const width=positive(viewportWidth,'viewportWidth'),height=positive(viewportHeight,'viewportHeight');
  const scale=positive(size,'size')*positive(baseScale,'baseScale')*positive(approachScale,'approachScale');
  if(!Number.isFinite(fov)||fov<=0||fov>=170)throw new RangeError('fov must be between 0 and 170 degrees');
  if(!Number.isFinite(occupancy)||occupancy<=0||occupancy>1)
    throw new RangeError('occupancy must be between 0 and 1');
  const name=profile?String(shape):shapeOf(shape),selected=wrapperProfile(name,profile),form=selected.body;
  const radius=boundingRadius(profile?null:name,form,selected.contour)*scale;
  const tanVertical=Math.tan(fov*Math.PI/360),tanHorizontal=tanVertical*width/height;
  // The cube may present a diagonal when viewed from its side; the cylinder
  // and sphere retain their silhouettes as the observer moves around them.
  const box=selected.centered&&!['circle','cylinder'].includes(selected.contour);
  const projectedWidth=(box?Math.hypot(form.width,form.depth):form.width)*scale;
  const projectedHeight=(box?Math.hypot(form.height,form.depth):form.height)*scale;
  const frontDepth=selected.frontDepth*scale;
  const minimum=frontDepth+.1+Math.max(projectedWidth/(2*tanHorizontal*occupancy),
    projectedHeight/(2*tanVertical*occupancy));
  const distance=ROUND(Math.ceil(minimum*1e6)/1e6),nearestDistance=distance-frontDepth;
  const widthOccupancy=projectedWidth/(2*nearestDistance*tanHorizontal);
  const heightOccupancy=projectedHeight/(2*nearestDistance*tanVertical);
  const sphereOccupancy=radius/(nearestDistance*Math.min(tanHorizontal,tanVertical));
  const occupancyEstimate=ROUND(Math.max(widthOccupancy,heightOccupancy));
  return {distance,occupancyEstimate,
    widthOccupancy:ROUND(widthOccupancy),heightOccupancy:ROUND(heightOccupancy),
    sphereOccupancy:ROUND(sphereOccupancy),radius:ROUND(radius),scale:ROUND(scale),
    diagnostics:{focusedObjectScreenOccupancy:occupancyEstimate}};
}

function collides(a,b,gap){
  const dx=a.position[0]-b.position[0],dy=a.position[1]-b.position[1],dz=a.position[2]-b.position[2];
  return Math.hypot(dx,dy,dz)<a.radius+b.radius+gap-1e-7;
}
function free(candidate,placed,gap){return placed.every(other=>!collides(candidate,other,gap));}
function escape(candidate,placed,gap,maxRings){
  const origin=candidate.position;
  const phase=stableHash(candidate.id)/4294967296*TAU;
  for(const obstacle of placed){
    if(!collides(candidate,obstacle,gap))continue;
    const dz=origin[2]-obstacle.position[2],minimum=candidate.radius+obstacle.radius+gap;
    const planar=Math.sqrt(Math.max(0,minimum*minimum-dz*dz))+1e-5;
    let dx=origin[0]-obstacle.position[0],dy=origin[1]-obstacle.position[1],length=Math.hypot(dx,dy);
    if(length<1e-10){dx=Math.cos(phase);dy=Math.sin(phase);length=1;}
    const suggestion={...candidate,position:[obstacle.position[0]+dx/length*planar,
      obstacle.position[1]+dy/length*planar,origin[2]]};
    if(free(suggestion,placed,gap))return suggestion.position;
  }
  const largest=placed.reduce((value,other)=>Math.max(value,other.radius),candidate.radius);
  const step=Math.max(.1,(candidate.radius+largest+gap)/4);
  for(let ring=1;ring<=maxRings;ring++){
    const distance=ring*step,samples=48;
    for(let spoke=0;spoke<samples;spoke++){
      const angle=phase+TAU*spoke/samples;
      const suggestion={...candidate,position:[origin[0]+Math.cos(angle)*distance,
        origin[1]+Math.sin(angle)*distance,origin[2]]};
      if(free(suggestion,placed,gap))return suggestion.position;
    }
  }
  return null;
}

/** Preserve already clear locations and pinned objects, then place only
 * conflicting movable objects at deterministic nonintersecting locations. */
export function solveLivingLayout(items,{gap=.3,iterations=128,profiles={}}={}){
  if(!Array.isArray(items))throw new TypeError('items must be an array');
  nonNegative(gap,'gap');
  if(!Number.isInteger(iterations)||iterations<1)throw new RangeError('iterations must be a positive integer');
  if(!profiles||typeof profiles!=='object'||Array.isArray(profiles))throw new TypeError('profiles must be an object');
  const ids=new Set();
  const objects=items.map((item,index)=>{
    if(!item||item.id===undefined||item.id===null||String(item.id).length===0)
      throw new TypeError(`item ${index} needs an id`);
    const id=String(item.id);
    if(ids.has(id))throw new TypeError(`duplicate object id: ${id}`);
    ids.add(id);
    const profile=item.profile??profiles[item.shape];
    const shape=profile?String(item.shape??'rectangle'):shapeOf(item.shape),size=positive(item.size??1,'size');
    const selected=profile?wrapperProfile(shape,profile):null;
    return {...item,id,position:positionOf(item.position??[0,0,0]),
      radius:ROUND(selected?boundingRadius(null,selected.body,selected.contour)*size:
        realityTabRadius({...item,shape,size}))};
  });
  const fixed=object=>object.locked===true||object.pinned===true||object.pin===true||object.anchor===true;
  const collidedOriginally=objects.map((a,i)=>objects.some((b,j)=>i!==j&&collides(a,b,gap)));
  // Fixed objects and objects already clear in the input own their locations.
  const order=[...objects.keys()].sort((a,b)=>{
    const priority=i=>fixed(objects[i])?0:collidedOriginally[i]?2:1;
    return priority(a)-priority(b)||a-b;
  });
  const placed=[],moved=[];
  for(const index of order){
    const object=objects[index];
    if(!fixed(object)&&!free(object,placed,gap)){
      const location=escape(object,placed,gap,Math.max(iterations,16));
      if(location){object.position=location.map(ROUND);moved.push(object.id);}
    }
    placed.push(object);
  }
  const collisions=[];let minimumGap=Infinity;
  for(let i=0;i<objects.length;i++)for(let j=0;j<i;j++){
    const distance=Math.hypot(...objects[i].position.map((value,axis)=>value-objects[j].position[axis]));
    minimumGap=Math.min(minimumGap,distance-objects[i].radius-objects[j].radius);
    if(collides(objects[i],objects[j],gap))collisions.push({ids:[objects[j].id,objects[i].id],
      fixed:fixed(objects[i])&&fixed(objects[j])});
  }
  return {objects,diagnostics:{moved,collisions,unresolvedCollisions:collisions.length,
    collisionCount:collisions.length,movedObjectCount:moved.length,
    minimumGap:Number.isFinite(minimumGap)?ROUND(minimumGap):null,
    panelOverflowCount:objects.filter(object=>(object.contentDensity??0)>1).length,
    resolved:collisions.length===0,gap,iterations}};
}

/** The drag preview and recorded move use the same profile-aware resolver. */
export function resolveLivingTabPosition(id,proposed,objects,{shapeProfiles={}}={}){
  const profileFor=object=>shapeProfiles[object.id]?.[object.shape];
  if(!objects.some(object=>profileFor(object)))return resolveRealityTabPosition(id,proposed,objects);
  const packed=solveLivingLayout(objects.map(object=>({
    ...object,position:object.id===id?proposed:object.position,pinned:object.id!==id,
    ...(profileFor(object)?{profile:profileFor(object)}:{}),
  })),{gap:REALITY_TAB_GAP});
  const moving=packed.objects.find(object=>object.id===id);
  if(!moving)throw Error('Unknown object');
  if(packed.objects.some(object=>object.id!==id&&Math.hypot(...moving.position.map((value,axis)=>value-object.position[axis]))<
    moving.radius+object.radius+REALITY_TAB_GAP-.001))
    throw Error('No collision-free space is available here. Move a nearby tab first.');
  return moving.position.map(value=>Math.round(value*1000)/1000);
}

/** The same wheel gesture has one owner at a time. */
export function wheelIntent({overContent=false,overObject=false,mutable=true}={}){
  if(overContent)return 'scroll';
  if(overObject&&mutable)return 'resize';
  return 'travel';
}
