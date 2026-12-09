// These exact read-only data endpoints can be unavailable without breaking the
// local Reality Lens. Images, scripts, textures, local bridges and other APIs
// are deliberately excluded. Keep failures in the browser proof artifact.
const OPTIONAL_PUBLIC_DATA = new Map([
  ['api.elections.kalshi.com', /^\/trade-api\/v2\/markets\/?$/],
  ['gamma-api.polymarket.com', /^\/markets\/?$/],
  ['site.web.api.espn.com', /^\/apis\/site\/v2\/sports\//],
  ['sports.core.api.espn.com', /^\/v2\/sports\//],
  ['api.coingecko.com', /^\/api\/v3\/coins\/markets\/?$/],
  ['commons.wikimedia.org', /^\/w\/api\.php$/],
  ['api.gdeltproject.org', /^\/api\/v2\/doc\/doc\/?$/],
  ['rss.nytimes.com', /^\/services\/xml\/rss\/nyt\/World\.xml$/],
  ['earthquake.usgs.gov', /^\/earthquakes\/feed\/v1\.0\/summary\/all_day\.geojson$/],
  ['eonet.gsfc.nasa.gov', /^\/api\/v3\/events\/?$/],
  ['api.reliefweb.int', /^\/v2\/reports\/?$/],
  ['api.unhcr.org', /^\/population\/v1\/population\/?$/],
  ['api.llama.fi', /^\/tvl\/(?:aave|uniswap|lido|makerdao)\/?$/],
]);

function absoluteUrl(value){
  if(typeof value!=='string'||!value)return null;
  try{return new URL(value);}catch{return null;}
}

export function isOptionalProviderRequest(value,pageUrl){
  const url=absoluteUrl(value),page=absoluteUrl(pageUrl);
  return Boolean(url&&page&&url.protocol==='https:'&&!url.username&&!url.password&&!url.port
    &&url.origin!==page.origin&&OPTIONAL_PUBLIC_DATA.get(url.hostname)?.test(url.pathname));
}

const RESOURCE_NETWORK_FAILURE=/^Failed to load resource: (?:net::ERR_[A-Z_]+\s*$|the server responded with a status of [45]\d\d(?:\s|\(|$))/;
const DOCUMENT_CORS_FAILURE=/^Access to (?:fetch|XMLHttpRequest) at '([^']+)' from origin '([^']+)' has been blocked by CORS policy:/;

function expectedProviderFailure(error,{pageUrl,providerFailures=[]}){
  const message=typeof error?.text==='string'?error.text:'';
  const location=absoluteUrl(error?.location?.url),page=absoluteUrl(pageUrl);
  if(!location||!page)return false;
  if(isOptionalProviderRequest(location.href,pageUrl)&&RESOURCE_NETWORK_FAILURE.test(message))return true;
  // Chromium attributes its own CORS diagnostic to the document, rather than
  // the failed resource. Admit only that exact browser message, on the current
  // document, for an allowlisted request also observed by requestfailed. An
  // application module logging a provider error never receives this exception.
  const cors=DOCUMENT_CORS_FAILURE.exec(message);
  location.hash='';page.hash='';
  return Boolean(cors&&location.href===page.href&&cors[2]===page.origin
    &&isOptionalProviderRequest(cors[1],pageUrl)
    &&providerFailures.some(failure=>failure.url===cors[1]));
}

export function reviewBrowserConsoleErrors(errors,options){
  const expectedProviderErrors=[],unexpectedErrors=[];
  for(const error of errors){
    (expectedProviderFailure(error,options)?expectedProviderErrors:unexpectedErrors).push(error);
  }
  return {expectedProviderErrors,unexpectedErrors};
}
