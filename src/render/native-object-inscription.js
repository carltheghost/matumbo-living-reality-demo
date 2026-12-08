// Geometry-owned public inscriptions. Do not pass live contract records,
// personal memory, account identifiers, or decrypted content to this renderer.
const SHAPE_SYMBOLS=Object.freeze({phone:'▯',square:'▦',rectangle:'▭',sphere:'◉',cylinder:'◍',cube:'⬡',wave:'∿','triangular-prism':'△',torus:'◎',octahedron:'◇'});
export function publicInscription(label,shape,{token=false}={}){
  const name=token?'TUMBO TOKEN':String(label??'').trim().replace(/\s+/g,' ');
  return Object.freeze({name,symbol:token?'':SHAPE_SYMBOLS[shape]??'◇',token});
}
export function inscriptionBounds({min,max},facet=null){
  const w=max.x-min.x,h=max.y-min.y;
  if(!Number.isFinite(w)||!Number.isFinite(h)||w<=0||h<=0)throw Error('Inscription requires finite body bounds');
  return facet?{x:facet.x??0,y:facet.y??0,width:facet.width*.94,height:facet.height*.94}:{x:(max.x+min.x)/2,y:(max.y+min.y)/2,width:w*.88,height:h*.56};
}
// Texture contains only the public name and a generic shape symbol; the live
// ObjectSpace controller remains the sole owner of protected reading content.
export function createInscriptionTexture(THREE,descriptor){
  const canvas=globalThis.document?.createElement?.('canvas');if(!canvas)return null;
  canvas.width=512;canvas.height=descriptor.token?512:256;
  const ctx=canvas.getContext('2d');if(!ctx)return null;
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#f6df9e';ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.shadowColor='#100b04';ctx.shadowBlur=3;ctx.shadowOffsetY=1;
  if(descriptor.token){
    // Circular lettering follows the existing specialist specimen. The center
    // stays empty for the original raised T, rather than replacing its face.
    const chars=Array.from(descriptor.name),step=.13;
    for(let i=0;i<chars.length;i++){
      const a=(i-(chars.length-1)/2)*step;
      ctx.save();ctx.translate(256+Math.sin(a)*190,256-Math.cos(a)*190);ctx.rotate(a);
      ctx.font='700 29px system-ui,sans-serif';ctx.fillText(chars[i],0,0);ctx.restore();
    }
  }else{
    ctx.font='700 56px system-ui,sans-serif';ctx.fillText(descriptor.symbol,256,61);
    // Fit full words rather than silently truncating an object name.
    const words=descriptor.name.split(' '),lines=[];
    let line='';ctx.font='700 46px system-ui,sans-serif';
    for(const word of words){const next=line?line+' '+word:word;if(line&&ctx.measureText(next).width>460){lines.push(line);line=word;}else line=next;}
    if(line)lines.push(line);
    const fontSize=Math.min(46,Math.floor(112/Math.max(1,lines.length)));
    ctx.font='700 '+fontSize+'px system-ui,sans-serif';
    const step=fontSize*1.12;
    lines.forEach((value,i)=>ctx.fillText(value,256,159+(i-(lines.length-1)/2)*step,460));
  }
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;return texture;
}
// This is a projected material inscription, not a plane, sprite, billboard,
// second mesh, DOM caption, or additional raycast target. The body retains its
// own geometry, transforms, original material behavior and interaction identity.
export function bindInscriptionMaterial(material,texture,bounds,{side='both'}={}){
  if(!material||!texture)return false;
  const prior=material.onBeforeCompile,cacheKey=material.customProgramCacheKey();
  texture.userData??={};const enabled=texture.userData.nativeInscriptionEnabled??={value:1};
  const mode=side==='front'?1:side==='back'?-1:0;
  material.onBeforeCompile=function(shader,renderer){
    prior.call(this,shader,renderer);
    shader.uniforms.nativeInscriptionMap={value:texture};
    shader.uniforms.nativeInscriptionEnabled=enabled;
    shader.uniforms.nativeInscriptionBounds={value:[bounds.x,bounds.y,bounds.width,bounds.height]};
    shader.uniforms.nativeInscriptionSide={value:mode};
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vNativeInscriptionPosition;\nvarying vec3 vNativeInscriptionNormal;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvNativeInscriptionPosition = position;\nvNativeInscriptionNormal = normal;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nuniform sampler2D nativeInscriptionMap;\nuniform float nativeInscriptionEnabled;\nuniform vec4 nativeInscriptionBounds;\nuniform float nativeInscriptionSide;\nvarying vec3 vNativeInscriptionPosition;\nvarying vec3 vNativeInscriptionNormal;')
      .replace('#include <map_fragment>',`#include <map_fragment>
      float nativeFacing = normalize(vNativeInscriptionNormal).z;
      vec2 nativeUV = (vNativeInscriptionPosition.xy - nativeInscriptionBounds.xy) / nativeInscriptionBounds.zw + 0.5;
      if (nativeFacing < 0.0) nativeUV.x = 1.0 - nativeUV.x;
      float nativeSideGate = nativeInscriptionSide == 0.0 ? 1.0 : step(0.0, nativeFacing * nativeInscriptionSide);
      float nativeInBounds = step(0.0,nativeUV.x)*step(nativeUV.x,1.0)*step(0.0,nativeUV.y)*step(nativeUV.y,1.0);
      vec4 nativeInk = texture2D(nativeInscriptionMap, clamp(nativeUV,0.0,1.0));
      float nativeAlpha = nativeInscriptionEnabled * nativeInk.a * smoothstep(0.35,0.70,abs(nativeFacing)) * nativeSideGate * nativeInBounds;
      diffuseColor.rgb = mix(diffuseColor.rgb,nativeInk.rgb,nativeAlpha);`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance += nativeInk.rgb * nativeAlpha * 0.60;');
  };
  material.customProgramCacheKey=()=>cacheKey+'|native-inscription-v1';
  material.needsUpdate=true;return true;
}
export function attachNativeInscription(THREE,mesh,descriptor,{facet=null,side='both'}={}){
  const texture=createInscriptionTexture(THREE,descriptor);if(!texture)return null;
  mesh.geometry.computeBoundingBox();
  const box=mesh.geometry.boundingBox;
  const bounds=descriptor.token?{x:(box.min.x+box.max.x)/2,y:(box.min.y+box.max.y)/2,width:box.max.x-box.min.x,height:box.max.y-box.min.y}:inscriptionBounds(box,facet);
  for(const material of new Set(Array.isArray(mesh.material)?mesh.material:[mesh.material]))bindInscriptionMaterial(material,texture,bounds,{side});
  return texture;
}
