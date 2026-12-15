const SITE = "https://indexmod.press";
export const TRAFFIC_GROUPS = Object.freeze(["owner", "human", "ai_agent", "crawler", "unknown"]);
const COOKIE = "__Host-indexmod-owner";
const LIFETIME = 365 * 86400;
const encoding = new TextEncoder();
const known = new Set(TRAFFIC_GROUPS);
const series = new Set(["edge", "browser"]);
const gatewayMetricKeys = new Set(["requests", "ai_requests", "opt_in_first", "opt_in_return", "proposed", "published"]);
const responses = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
const hex = data => Array.from(new Uint8Array(data), x => x.toString(16).padStart(2, "0")).join("");
const unhex = s => Uint8Array.from(s.match(/../g), n => parseInt(n, 16));

function key(secret) {
  // Domain-separate this signature from auth and other code. It grants no permissions.
  return crypto.subtle.importKey("raw", encoding.encode("indexmod:traffic-owner:v1:" + secret),
    { name:"HMAC", hash:"SHA-256" }, false, ["sign", "verify"]);
}

function cookieValue(req) {
  for (const pair of (req.headers.get("Cookie") || "").split(";")) {
    const value = pair.trim();
    if (value.startsWith(COOKIE + "=")) return value.slice(COOKIE.length + 1);
  }
  return "";
}

export async function isTrafficOwner(req, secret, now = Date.now()) {
  const match = cookieValue(req).match(/^(\d{10})\.([0-9a-f]{32})\.([0-9a-f]{64})$/);
  if (!secret || !match || Number(match[1]) <= Math.floor(now / 1000)) return false;
  return crypto.subtle.verify("HMAC", await key(secret), unhex(match[3]), encoding.encode(match[1] + "." + match[2]));
}

export async function trafficOwnerCookie(enabled, secret, now = Date.now()) {
  let token = "";
  if (enabled) {
    const tag = Math.floor(now / 1000) + LIFETIME + "." + hex(crypto.getRandomValues(new Uint8Array(16)));
    const signature = hex(await crypto.subtle.sign("HMAC", await key(secret), encoding.encode(tag)));
    token = tag + "." + signature;
  }
  return COOKIE + "=" + token + "; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=" + (enabled ? LIFETIME : 0);
}

export function classifyTraffic({ owner = false, cf = {}, interaction = false } = {}) {
  if (owner) return "owner";
  const category = typeof cf?.verifiedBotCategory === "string" ? cf.verifiedBotCategory.trim().toLowerCase() : "";
  if (category === "ai assistant" || category === "ai agent") return "ai_agent";
  // This is trusted Worker metadata, never a request header or user-agent string.
  if ((category && !["none", "unknown"].includes(category)) || cf?.botManagement?.verifiedBot === true) return "crawler";
  return interaction ? "human" : "unknown";
}

export function isTrafficDocument(req, response, url) {
  return url.origin === SITE && req.method === "GET" && response.status === 200 &&
    /^text\/html(?:;|$)/i.test(response.headers.get("Content-Type") || "") &&
    !/^\/(?:admin(?:\/|$)|_|cdn-cgi\/)/.test(url.pathname);
}

function counter(env) {
  return env.TRAFFIC_COUNTS?.get(env.TRAFFIC_COUNTS.idFromName("indexmod-traffic-v1"));
}

async function count(env, kind, group) {
  const object = counter(env);
  if (!object) return;
  await object.fetch("https://traffic.internal/" + kind + "/" + group, { method:"POST" });
}

export function queueEdgeTraffic(req, env, ctx, response, url) {
  if (!ctx?.waitUntil || !env.TRAFFIC_COUNTS || !isTrafficDocument(req, response, url)) return;
  ctx.waitUntil((async () => {
    const owner = await isTrafficOwner(req, env.ADMIN_PASSWORD);
    await count(env, "edge", classifyTraffic({ owner, cf:req.cf }));
  })().catch(() => {}));
}

function sameOrigin(req, url) {
  const fetchSite = req.headers.get("Sec-Fetch-Site");
  return req.headers.get("Origin") === url.origin && url.origin === SITE &&
    (!fetchSite || fetchSite === "same-origin");
}

export async function browserTraffic(req, env, ctx, url) {
  const signal = req.headers.get("X-Indexmod-Interaction");
  if (req.method !== "POST") return new Response(null, {status:405, headers:{ ...responses, Allow:"POST" }});
  if (!sameOrigin(req, url) || !["0", "1"].includes(signal)) {
    return new Response(null, {status:403, headers:responses});
  }
  const owner = await isTrafficOwner(req, env.ADMIN_PASSWORD).catch(() => false);
  const group = classifyTraffic({ owner, cf:req.cf, interaction:signal === "1" });
  if (ctx?.waitUntil) ctx.waitUntil(count(env, "browser", group).catch(() => {}));
  return Response.json({ group }, { headers:responses });
}

export async function markTrafficOwner(req, env, url) {
  if (req.method !== "POST") return new Response(null, {status:405, headers:{ ...responses, Allow:"POST" }});
  if (!sameOrigin(req, url) || !["1", "0"].includes(url.searchParams.get("enabled"))) {
    return new Response(null, {status:403, headers:responses});
  }
  return new Response(null, {status:303, headers:{
    ...responses, Location:"/admin/traffic",
    "Set-Cookie":await trafficOwnerCookie(url.searchParams.get("enabled") === "1", env.ADMIN_PASSWORD)
  }});
}

export async function readTraffic(env) {
  try {
    const object = counter(env);
    const response = object && await object.fetch("https://traffic.internal/report");
    if (response?.ok) return await response.json();
  } catch {}
  return null;
}

function dayAt(timestamp) {
  return new Date(timestamp).toISOString().slice(0, 10);
}

function dates(size, now) {
  return Array.from({length:size}, (_, i) => dayAt(now - i * 86400000));
}

export function trafficWindows(records, now = Date.now()) {
  const days = dates(30, now);
  const sections = Object.fromEntries([...series].map(kind => [kind, {}]));
  for (const kind of series) {
    for (const group of TRAFFIC_GROUPS) {
      sections[kind][group] = dates(30, now).map(() => 0);
    }
  }
  for (const record of records) {
    const i = days.indexOf(record.day);
    if (i >= 0 && series.has(record.kind) && known.has(record.group_id) && Number.isSafeInteger(record.count) && record.count >= 0) {
      sections[record.kind][record.group_id][i] += record.count;
    }
  }
  return { days, sections };
}

export class TrafficCounts {
  constructor(state) {
    this.sql = state.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS counts (day TEXT NOT NULL, kind TEXT NOT NULL, group_id TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (day, kind, group_id)) WITHOUT ROWID");
    this.lastPruned = "";
  }

  async fetch(req) {
    const path = new URL(req.url).pathname;
    const now = Date.now();
    const [day, ...prior] = dates(30, now);
    const earliest = prior.at(-1);
    if (this.lastPruned !== day) {
      this.sql.exec("DELETE FROM counts WHERE day < ?", earliest);
      this.lastPruned = day;
    }
    if (path === "/agent-metrics") {
      if (req.method === "GET") {
        return Response.json(this.sql.exec("SELECT day, group_id AS metric, count FROM counts WHERE kind = 'gateway' AND day >= ? ORDER BY day DESC", earliest).toArray());
      }
      if (req.method === "POST") {
        const metrics = await req.json();
        if (!Array.isArray(metrics) || metrics.length > gatewayMetricKeys.size || !metrics.every(x => gatewayMetricKeys.has(x))) {
          return new Response(null, {status:400});
        }
        // No per-client identifiers are persisted, only one integer per UTC day and metric.
        for (const metric of new Set(metrics)) {
          this.sql.exec("INSERT INTO counts VALUES (?, 'gateway', ?, 1) ON CONFLICT(day, kind, group_id) DO UPDATE SET count = count + 1", day, metric);
        }
        return new Response(null, {status:204});
      }
    }
    if (path === "/report" && req.method === "GET") {
      const rows = this.sql.exec("SELECT * FROM counts WHERE day >= ?", earliest).toArray();
      return Response.json(trafficWindows(rows, now));
    }
    const [, kind, group, extra] = path.split("/");
    if (req.method !== "POST" || extra !== undefined || !series.has(kind) || !known.has(group)) {
      return new Response(null, {status:404});
    }
    this.sql.exec("INSERT INTO counts VALUES (?, ?, ?, 1) ON CONFLICT(day, kind, group_id) DO UPDATE SET count = count + 1",
      day, kind, group);
    return new Response(null, {status:204});
  }
}
