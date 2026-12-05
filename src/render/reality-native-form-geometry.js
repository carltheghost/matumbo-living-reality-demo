import {REALITY_TAB_FORMS,REALITY_NATIVE_READING_FACETS} from '../domains/reality-tab-layout.js?v=20261204-reviewed-backlog1';

/** Additional native bodies for the existing Assembly scene. These produce
 * geometry only: no canvas, camera, renderer, owner, or interaction loop. */
export function createRealityNativeFormGeometry(THREE,shape){
  const form=REALITY_TAB_FORMS[shape],facet=REALITY_NATIVE_READING_FACETS[shape];
  if(!form||!facet)return null;
  const {width,height,depth}=form;
  let geometry;
  if(shape==='triangular-prism'){
    const outline=new THREE.Shape();
    outline.moveTo(-width/2,-height/2);outline.lineTo(width/2,-height/2);outline.lineTo(0,height/2);outline.closePath();
    geometry=new THREE.ExtrudeGeometry(outline,{depth,bevelEnabled:false,steps:1,curveSegments:1});
    geometry.translate(0,0,-depth/2);
  }else if(shape==='torus'){
    const tube=depth/2,major=Math.min(width,height)/2-tube;
    geometry=new THREE.TorusGeometry(major,tube,24,48);
    // Machine the near annulus into a reading cap. The inside ring remains
    // open; no center disk or screen is added across its hole.
    const positions=geometry.getAttribute('position');
    for(let index=0;index<positions.count;index++)positions.setZ(index,Math.min(positions.getZ(index),facet.z));
    positions.needsUpdate=true;geometry.computeVertexNormals();
  }else if(shape==='octahedron'){
    // Clip four front facets at the declared reading plane, and close that
    // cut with one diamond cap. Retain the equator and four rear triangles.
    // A simple vertex clamp would leave four sloping triangles under the DOM.
    const halfDepth=depth/2,ratio=1-facet.z/halfDepth;
    const equator=[[-width/2,0,0],[0,-height/2,0],[width/2,0,0],[0,height/2,0]];
    const cap=equator.map(([x,y])=>[x*ratio,y*ratio,facet.z]);
    const positions=[],uv=[];
    const triangle=(a,b,c)=>{for(const point of [a,b,c]){positions.push(...point);uv.push(point[0]/width+.5,point[1]/height+.5);}};
    for(let index=0;index<4;index++){
      const next=(index+1)%4;
      triangle(equator[index],[0,0,-halfDepth],equator[next]);
      triangle(equator[index],equator[next],cap[next]);
      triangle(equator[index],cap[next],cap[index]);
    }
    const shellCount=positions.length/3;
    for(let index=0;index<4;index++)triangle([0,0,facet.z],cap[index],cap[(index+1)%4]);
    geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    geometry.addGroup(0,shellCount,1);geometry.addGroup(shellCount,positions.length/3-shellCount,0);
    geometry.computeVertexNormals();
  }
  geometry.computeBoundingBox();geometry.computeBoundingSphere();
  geometry.userData.nativeForm=shape;
  return geometry;
}
