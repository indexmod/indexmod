import { classifyTraffic } from "./traffic.js";

const DAY = 86400;
const WINDOW = 30 * 60;
const MAX_AGE = 30 * DAY;
export const gatewayMetricKeys = Object.freeze(["requests", "ai_requests", "opt_in_first", "opt_in_return", "proposed", "published"]);
const encoder = new TextEncoder();
const hex = data => Array.from(new Uint8Array(data), b => b.toString(16).padStart(2,"0")).join("");
const unhex = value => Uint8Array.from(value.match(/../g), part => parseInt(part, 16));

async function keyFor(env) {
  return crypto.subtle.importKey("raw", encoder.encode("indexmod:gateway-visit:v1:" + env.ADMIN_PASSWORD), {name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
}

function counter(env) {
  return env.TRAFFIC_COUNTS?.get(env.TRAFFIC_COUNTS.idFromName("indexmod-traffic-v1"));
}

export async function collectAgentMetrics(env, events) {
  if (!events.length) return;
  await counter(env)?.fetch("https://traffic.internal/agent-metrics", {
    method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(events)
  });
}

export async function readAgentMetrics(env) {
  try {
    const r = await counter(env)?.fetch("https://traffic.internal/agent-metrics");
    return r?.ok ? await r.json() : null;
  } catch { return null; }
}

export async function observeAgentRequest(req, env, ctx, response) {
  const events = ["requests"];
  if (classifyTraffic({cf:req.cf}) === "ai_agent") events.push("ai_requests");
  let output = response;
  if (req.method !== "HEAD" && env.ADMIN_PASSWORD && req.headers.get("Indexmod-Track-Visit") === "1") {
    try {
      output = new Response(response.body,{status:response.status,headers:response.headers});
      const now = Math.floor(Date.now()/1000);
      const old = req.headers.get("Indexmod-Visit-Token")?.match(/^(\d{10})\.([0-9a-f]{24})\.([0-9a-f]{64})$/);
      const key = await keyFor(env);
      const age = old ? now - Number(old[1]) : Infinity;
      const valid = old && age >= 0 && age < MAX_AGE &&
        await crypto.subtle.verify("HMAC",key,unhex(old[3]),encoder.encode(old[1]+"."+old[2]));
      if (!valid || age >= WINDOW) {
        events.push(valid ? "opt_in_return" : "opt_in_first");
        const raw = now + "." + hex(crypto.getRandomValues(new Uint8Array(12)));
        output.headers.set("Indexmod-Visit-Token",raw + "." + hex(await crypto.subtle.sign("HMAC",key,encoder.encode(raw))));
      }
      output.headers.set("Cache-Control", "no-store");
    } catch { /* Metrics never affect the response. */ }
  }
  ctx?.waitUntil?.(collectAgentMetrics(env, events).catch(() => {}));
  return output;
}
