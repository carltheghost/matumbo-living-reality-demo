// Never navigate to, attach or execute HTML supplied by a board export.
export async function readLimited(stream, limit) {
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return new Blob(chunks).text();
      size += value.byteLength;
      if (size > limit) throw new Error("Board exceeds the size limit");
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
}

const probability = n => Number.isFinite(n) && n >= 0 && n <= 1;
export async function decodeBoard(stream) {
  const html = await readLimited(stream, 16 * 1024 ** 2);
  const payload = html.match(/<script id="snapshot" type="application\/octet-stream">([\w+/=]+)<\/script>/);
  if (!payload) throw new Error("Missing snapshot");
  const bytes = Uint8Array.from(atob(payload[1]), c => c.charCodeAt(0));
  const expanded = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  const { now, leagues } = JSON.parse(await readLimited(expanded, 96 * 1024 ** 2));
  if (!Number.isFinite(now) || !Number.isFinite(new Date(now).getTime()) || !Array.isArray(leagues)) {
    throw new Error("Invalid board");
  }
  let questions = 0;
  const rows = leagues.flatMap(league => league.rows.map(row => {
    const p = row.probabilities;
    if (!Array.isArray(p) || p.length !== 3 || !p.every(probability) ||
        Math.abs(p[0] + p[1] + p[2] - 1) > .001 ||
        ![row.home,row.away,row.league,row.sport,row.startTime].every(v => typeof v === "string" && v) ||
        !Number.isFinite(Date.parse(row.startTime)) || !Array.isArray(row.markets) ||
        !row.markets.every(m => typeof m.question === "string" && probability(m.probability))) {
      throw new Error("Invalid fixture");
    }
    questions += 1 + row.markets.length;
    return { ...row, name: String(league.name || row.league), time: Date.parse(row.startTime) };
  }));
  rows.sort((a,b) => a.time - b.time);
  return { now, questions, rows, leagues: leagues.filter(l => l.rows.length).length };
}

export function filterRows(rows, sport, query) {
  const needle = query.trim().toLowerCase();
  return rows.filter(r => (!sport || sport === r.sport) &&
    (!needle || [r.home,r.away,r.league,r.name].join(" ").toLowerCase().includes(needle)));
}
