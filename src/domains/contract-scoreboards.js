// Contract Atelier discovery only. Keep the smaller 3D scoreboard and its
// detail-request allowlist independent. No reads occur until an explicit scan.
import {
  MULTI_SPORT_EVENTS_ENDPOINTS,
  MULTI_SPORT_EVENTS_FETCH_TIMEOUT_MS,
  normalizeMultiSportScoreboard,
} from "./multi-sport-events.js";

const leagues = [
  ...MULTI_SPORT_EVENTS_ENDPOINTS,
  ...[
    ["basketball", "mens-college-basketball", "Men's college basketball"],
    ["basketball", "womens-college-basketball", "Women's college basketball"],
    ["basketball", "wnba", "WNBA"],
    ["hockey", "nhl", "NHL"],
    ["football", "college-football", "College football"],
    ["baseball", "mlb", "MLB"],
    ["soccer", "esp.1", "La Liga"],
    ["soccer", "ger.1", "Bundesliga"],
    ["soccer", "ita.1", "Serie A"],
  ].map(([sport, league, leagueLabel]) => ({
    id: `espn-${sport}-${league}-scoreboard`,
    provider: "ESPN public web API · " + leagueLabel,
    sport, league, leagueLabel,
    endpoint: `https://site.web.api.espn.com/apis/site/v2/sports/${sport}/${league}/scoreboard`,
  })),
];
const eastern = new Intl.DateTimeFormat("en-CA", {
  year: "numeric", month: "2-digit", day: "2-digit", timeZone: "America/New_York",
});
const day = 86400000;
const maxEvents = 500;
const maxConcurrent = 4;

function schedule(now, knownIds) {
  // Move civil dates at UTC midnight so DST never repeats or skips a label.
  const midnight = Date.parse(eastern.format(now) + "T00:00:00Z");
  const stamp = offset => new Date(midnight + offset * day).toISOString().slice(0, 10).replaceAll("-", "");
  const requests = [];
  for (const league of leagues) {
    const {sport, league: code, endpoint} = league;
    const group = code.endsWith("college-basketball") ? "&groups=50" : code === "college-football" ? "&groups=80" : "";
    // Keep the original weekly NFL slate. Dated boards cover the other
    // sports and the next day's games. Prior results only need a lookback
    // in a league where someone already has a saved event.
    const days = code === "nfl" ? [null, 1] : [0, 1];
    if (knownIds.some(id => id.startsWith(`espn-multi-sport:${sport}:${code}:`))) days.push(-1);
    for (const offset of days) {
      const url = offset === null ? endpoint : endpoint + "?dates=" + stamp(offset) + "&limit=" + maxEvents + group;
      requests.push({...league, endpoint:url});
    }
  }
  return requests;
}

function observation(event, payload, source, retrievedAt) {
  const c = event.competitions?.[0];
  const t = c?.status?.type ?? event.status?.type;
  if (event.synthetic || c?.synthetic || event.competitions?.length !== 1 ||
      !/^\d+$/.test(c?.id) || c?.competitors?.length !== 2 || !t ||
      (event.status?.type?.state && event.status.type.state !== t.state)) return null;
  const scheduled = t.state === "pre" && !t.completed && /^STATUS_(SCHEDULED|PRE_GAME)$/.test(t.name);
  const final = t.state === "post" && t.completed === true && /^STATUS_(FINAL|FULL_TIME)$/.test(t.name);
  if (!(scheduled || final) || c.timeValid === false) return null;
  // Normalize one event at a time. The generic scoreboard's final ID
  // component is its array position and changes when the board reorders.
  const [record] = normalizeMultiSportScoreboard({leagues:payload.leagues, events:[event]}, source, retrievedAt, 1);
  if (!record || record.teams.length !== 2 || !record.eventTime) return null;
  const start = Date.parse(record.eventTime), read = Date.parse(retrievedAt);
  if (scheduled && (start <= read || start > read + 7*day || new Date(start).getUTCMinutes() === 59)) return null;
  if (final && start > read) return null;
  // Canonical outcome labels are bounded to 32 characters. A provider's
  // own short name can be checked again at grading. A sliced name cannot.
  for (const team of record.teams) {
    if (team.name?.length > 32) team.name = team.shortName;
  }
  const home = record.teams.find(team => team.homeAway === "home");
  const away = record.teams.find(team => team.homeAway === "away");
  if (!home || !away || !home.id || !away.id || home.id === away.id ||
      [home,away].some(({name}) => !name || name.length > 32 ||
        /^(?:TBD|TBA|unknown|winner of |loser of |to be determined)/i.test(name)) ||
      home.name.toUpperCase() === away.name.toUpperCase()) return null;
  return record;
}

function signature(record) {
  return JSON.stringify([record.competition.id, record.eventTime, record.statusDetail.state,
    ...record.teams.map(t => [t.homeAway,t.id,t.name,t.winner,t.scoreValue]).sort()]);
}

export async function fetchContractScoreboards({knownIds = [], now = new Date(), fetchImpl = globalThis.fetch} = {}) {
  const retrievedAt = new Date(now).toISOString();
  // Reuse the exact ID for an old held proposal, approved book or evidence
  // binding, even if the provider returned it at a different list position.
  const saved = new Map();
  for (const id of knownIds) {
    if (typeof id === "string" && id.length <= 160 && /^espn-multi-sport:[a-z]+:[a-z0-9.-]+:\d+:\d+:\d+$/.test(id)) {
      saved.set(id.replace(/:\d+$/, ":0"), id);
    }
  }
  const requests = schedule(new Date(now), [...saved.keys()]);
  const byId = new Map(), disputed = new Set(), errors = [];
  let next = 0, successful = 0;
  async function worker() {
    while (next < requests.length) {
      const source = requests[next++];
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), MULTI_SPORT_EVENTS_FETCH_TIMEOUT_MS);
      try {
        const response = await fetchImpl(source.endpoint, {
          method:"GET", credentials:"omit", redirect:"error", signal:controller.signal,
          headers:{accept:"application/json"},
        });
        if (!response.ok) throw new Error("HTTP " + response.status);
        const payload = await response.json();
        if (!Array.isArray(payload?.events)) throw new Error("Missing scoreboard");
        if (payload.events.length >= maxEvents) errors.push(source.league + " calendar may be truncated");
        for (const event of payload.events.slice(0,maxEvents)) {
          if (!/^\d+$/.test(event?.id)) continue;
          const key = [source.sport, source.league, event.id].join(":");
          const row = observation(event, payload, source, retrievedAt);
          const prev = byId.get(key);
          if (!row || (prev && signature(prev) !== signature(row))) disputed.add(key);
          else byId.set(key, row);
        }
        successful++;
      } catch (error) {
        errors.push(source.league + " · " + String(error.message || error).slice(0,100));
      } finally {
        clearTimeout(timer);
      }
    }
  }
  await Promise.all(Array.from({length:maxConcurrent}, worker));
  for (const key of disputed) byId.delete(key);
  const records = [...byId.values()].map(record => ({...record, id:saved.get(record.id) ?? record.id}))
    .sort((a,b) => Date.parse(a.eventTime) - Date.parse(b.eventTime) || a.id.localeCompare(b.id));
  return {records, coverage:{successful, requested:requests.length}, errors};
}
