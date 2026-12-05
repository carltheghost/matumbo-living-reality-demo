import http from "node:http";

const args = process.argv.slice(2);
const portIndex = args.indexOf("--port");
const port = Number(portIndex >= 0 ? args[portIndex + 1] : process.env.MATUMBO_API_PORT || 4174);
const records = new Map();
const send = (res, status, value) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  res.end(JSON.stringify(value));
};
const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/api/health") {
    return send(res, 200, { status: "ok", storage: "memory-demo", postgres: false, localOnly: true, simulation: true });
  }
  if (req.method === "GET" && req.url === "/api/memory") {
    return send(res, 200, { records: [...records.values()], count: records.size, storage: "memory-demo" });
  }
  if (req.method === "POST" && req.url === "/api/memory") {
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 16_384) { req.destroy(); return; }
    }
    try {
      const value = JSON.parse(body);
      if (!value || typeof value.id !== "string" || !value.id.trim() || value.id.length > 120 || typeof value.text !== "string" || value.text.length > 4000) {
        return send(res, 400, { error: "Expected a bounded id and text." });
      }
      const record = Object.freeze({ id: value.id, text: value.text, updatedAt: Date.now() });
      records.set(record.id, record);
      return send(res, 200, { record, storage: "memory-demo" });
    } catch {
      return send(res, 400, { error: "Invalid JSON." });
    }
  }
  res.setHeader("allow", "GET, POST");
  return send(res, 404, { error: "Not found", localOnly: true });
});
server.listen(port, "127.0.0.1", () => process.stdout.write("memory-demo listening on 127.0.0.1:" + port + "\n"));
