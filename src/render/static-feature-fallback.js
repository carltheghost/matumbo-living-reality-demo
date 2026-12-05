/** Reopen only the two existing DOM-only destinations after a renderer fails.
 * The failed 3D runtime supplies no authority, provider or persistence handle. */
export function openStaticFeatureRouteOnWebglFailure({documentRoot,windowRoot,createWebAi,createYoutube}={}){
  const feature=new URLSearchParams(windowRoot?.location?.search??'').get('feature');
  if(feature!=='web-ai'&&feature!=='youtube')return false;
  if(feature==='youtube')createYoutube({documentRoot}).open();
  else{
    const volatileStorage={getItem:()=>null,setItem:()=>{}};
    const transientWindow={
      get innerWidth(){return windowRoot.innerWidth;},
      get innerHeight(){return windowRoot.innerHeight;},
      navigator:windowRoot.navigator,
      open:(url,target)=>windowRoot.open(url,target),
      addEventListener:(...args)=>windowRoot.addEventListener(...args),
      removeEventListener:(...args)=>windowRoot.removeEventListener(...args),
    };
    createWebAi({documentRoot,windowRoot:transientWindow,storage:volatileStorage}).open('webgl-fallback');
  }
  documentRoot.body.dataset.staticFeatureRoute=feature;
  const style=documentRoot.createElement('style');
  style.textContent='body[data-static-feature-route] #matumbo-command-deck{display:none!important}';
  documentRoot.head.append(style);
  return true;
}
