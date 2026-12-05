/** Provider capabilities are explicit. A saved reference is never an entitlement. */
import {parseYouTubeInput, youtubeEmbedUrl, searchYoutubeVideos} from './youtube-source.js';

export const MUSIC_METADATA_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const MUSIC_PROVIDERS = Object.freeze({
  youtube: Object.freeze({name:'YouTube', mode:'visible-embed', canPlay:true}),
  audio: Object.freeze({name:'Authorized audio', mode:'html-audio', canPlay:true}),
  spotify: Object.freeze({name:'Spotify', mode:'external-link', canPlay:false}),
  apple: Object.freeze({name:'Apple Music', mode:'external-link', canPlay:false}),
});
const text = (value, limit=240) => String(value ?? '').trim().slice(0, limit);
const RIGHTS = new Set(['owned', 'licensed', 'public-domain', 'cc0', 'cc-by']);

export function safeMusicUrl(value, {localAudio=false}={}) {
  const raw = text(value, 2048);
  if (localAudio && /^\/(?!\/)/.test(raw) && !raw.includes('\\')) {
    const url = new URL(raw, 'https://local.invalid');
    if (url.origin !== 'https://local.invalid' || url.search || url.hash) throw Error('Use a permanent audio path without credentials or query tokens.');
    return url.pathname;
  }
  let url;
  try { url = new URL(raw); } catch { throw Error('Use a valid HTTPS source URL.'); }
  const local = localAudio && url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if ((!local && url.protocol !== 'https:') || url.username || url.password) throw Error('Only HTTPS sources without embedded credentials are accepted.');
  if (localAudio && (url.search || url.hash)) throw Error('Use a permanent audio URL without signed query tokens.');
  if (localAudio && /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|googlevideo\.com|spotify\.com|scdn\.co|music\.apple\.com)$/.test(url.hostname.replace(/\.$/,''))) {
    throw Error('Use the official provider adapter for this source; extracted provider audio is not supported.');
  }
  return url.href;
}

export function musicTrackFromInput(value) {
  const target = parseYouTubeInput(value);
  if (target) return {provider:'youtube', source:target, label:target.type === 'playlist' ? 'YouTube playlist' : 'YouTube video', provenance:'user'};
  let url;
  try { url = new URL(safeMusicUrl(value)); } catch { return null; }
  if (url.hostname === 'open.spotify.com' && /^\/(?:intl-[a-z]+\/)?(track|album|playlist)\/[A-Za-z0-9]+\/?$/.test(url.pathname)) {
    return {provider:'spotify', source:{url:url.origin + url.pathname}, label:'Spotify reference', provenance:'user'};
  }
  if (url.hostname === 'music.apple.com' && /^\/[a-z]{2}\/(album|playlist|song)\//.test(url.pathname)) {
    const song = url.searchParams.get('i');
    return {provider:'apple', source:{url:url.origin + url.pathname + (song && /^\d+$/.test(song) ? '?i=' + song : '')}, label:'Apple Music reference', provenance:'user'};
  }
  return null;
}

/** Normalize only supported, bounded fields; no tokens, streams or functions persist. */
export function normalizeMusicTrack(input, {now=Date.now()}={}) {
  if (!input || !Object.hasOwn(MUSIC_PROVIDERS,input.provider)) throw Error('Choose a supported music provider.');
  const provider = input.provider;
  const track = {provider, label:text(input.label) || MUSIC_PROVIDERS[provider].name, creator:text(input.creator), aiGenerated:input.aiGenerated === true, provenance:'user'};
  if (provider === 'youtube') {
    if (input.provenance === 'expired' || (input.provenance === 'search' && (!Number.isFinite(input.expiresAt) || input.expiresAt <= now))) {
      return {...track, label:'YouTube reference — refresh required', creator:'', aiGenerated:false, source:null, provenance:'expired'};
    }
    youtubeEmbedUrl(input.source); // Reuse the existing video/playlist validation.
    track.source = {type:input.source.type, id:input.source.id};
    if (input.provenance === 'search') {
      track.provenance = 'search';
      track.expiresAt = Math.min(input.expiresAt, now + MUSIC_METADATA_TTL_MS);
      track.label = 'YouTube search selection';
      track.creator = '';
      track.aiGenerated = false;
      track.cache = {title:text(input.cache?.title), channel:text(input.cache?.channel)};
    }
  } else if (provider === 'audio') {
    const rights = input.rights;
    if (rights?.confirmed !== true || !RIGHTS.has(rights.basis) || !text(rights.reference, 1000)) {
      throw Error('Declare your permission and its source before adding audio. AI provenance alone is not permission.');
    }
    track.source = {url:safeMusicUrl(input.source?.url, {localAudio:true})};
    track.rights = {confirmed:true, basis:rights.basis, reference:text(rights.reference, 1000), verification:'user-declared'};
  } else {
    const parsed = musicTrackFromInput(input.source?.url);
    if (!parsed || parsed.provider !== provider) throw Error('Use an official link for this provider.');
    track.source = parsed.source;
  }
  return track;
}

export function musicTrackLabel(track) { return track?.cache?.title || track?.label || 'Music item'; }
export function musicTrackUrl(track) {
  if (!track?.source) return null;
  if (track.provider === 'youtube') return track.source.type === 'playlist'
    ? 'https://www.youtube.com/playlist?list=' + track.source.id
    : 'https://www.youtube.com/watch?v=' + track.source.id;
  return track.source.url;
}

/**
 * Connect an authorized, SAME-ORIGIN backend implementing YouTube Data API search.
 * The server owns its credentials and must return {items:[{id:{videoId},snippet}]}.
 * No API key, OAuth token or arbitrary proxy URL is accepted by this browser adapter.
 */
export function createAuthorizedYouTubeSearch({endpoint='/api/music/youtube/search', origin=globalThis.location?.origin, fetchFn=globalThis.fetch}={}) {
  const base = new URL(endpoint, origin);
  if (base.origin !== origin || base.username || base.password || base.search || base.hash) throw Error('YouTube search must use an authorized same-origin endpoint.');
  return async (query, {signal, limit=8}={}) => {
    const url = new URL(base); url.searchParams.set('q', query); url.searchParams.set('maxResults', String(limit));
    const response = await fetchFn(url.href, {headers:{Accept:'application/json'}, credentials:'same-origin', signal});
    if (!response.ok) {
      let detail='';try{detail=text((await response.json()).error,240);}catch{}
      throw Error(detail || 'Authorized search is not connected (' + response.status + '). Use the YouTube search link or paste a provider link.');
    }
    return response.json();
  };
}

export function searchMusic(query, options={}) {
  return searchYoutubeVideos(query, {...options, providers:options.providers ?? []});
}
