// Shared code for the client portal functions (/api/portal, /api/portal-admin).
// Clients sign in with Netlify Identity. Access rules:
//   - role "client-<slug>" sees only the record for <slug>
//   - role "admin" sees and edits every client
//   - header x-portal-key equal to env PORTAL_AGENT_KEY (32+ chars) acts as admin
//     for agents; it does nothing until that variable is set in Netlify.
// Data lives in the Netlify Blobs store "portal", never in this public repo:
//   clients/<slug>            client record (JSON)
//   requests/<slug>/<id>      one tweak or enhancement request (JSON)
// The only client data in the repo is the seed file for the sample client,
// which repeats what is already public on that client's website.
import { getStore } from "@netlify/blobs";
import { getUser } from "@netlify/identity";
import { timingSafeEqual } from "node:crypto";
import justNCase from "./seed/just-n-case.mjs";

export const SEEDS = { "just-n-case": justNCase };
export const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;
export const STAGES = ["paid", "kickoff", "build", "review", "live", "domain", "grow"];
export const REQUEST_STATUSES = ["received", "in_progress", "needs_you", "quoted", "done", "declined"];
export const REQUEST_TYPES = ["change", "feature", "question", "problem"];
export const URGENCY = ["whenever", "this_week", "urgent"];

export const store = () => getStore({ name: "portal", consistency: "strong" });

export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store, private" },
  });

export const fail = (status, error) => json({ error }, status);

function agentKeyOk(req) {
  const want = process.env.PORTAL_AGENT_KEY || "";
  const got = req.headers.get("x-portal-key") || "";
  if (want.length < 32 || got.length !== want.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

// Who is calling, and which clients may they see?
export async function whoIs(req) {
  if (agentKeyOk(req)) return { kind: "agent", email: "agent", admin: true, slugs: [] };
  const user = await getUser();
  if (!user) return null;
  const roles = Array.isArray(user.roles) ? user.roles : [];
  const slugs = roles
    .filter((r) => typeof r === "string" && r.startsWith("client-"))
    .map((r) => r.slice(7))
    .filter((s) => SLUG.test(s));
  return { kind: "user", id: user.id, email: user.email || "", name: user.name || "", admin: roles.includes("admin"), slugs };
}

export async function loadClient(slug) {
  if (!SLUG.test(slug)) return null;
  const s = store();
  const rec = await s.get(`clients/${slug}`, { type: "json" });
  if (rec) return rec;
  const seed = SEEDS[slug];
  if (!seed) return null;
  const copy = { ...structuredClone(seed), slug, updated_at: new Date().toISOString() };
  await s.setJSON(`clients/${slug}`, copy, { onlyIfNew: true });
  return (await s.get(`clients/${slug}`, { type: "json" })) || copy;
}

export async function listClientSlugs() {
  const { blobs } = await store().list({ prefix: "clients/" });
  const set = new Set(blobs.map((b) => b.key.slice(8)).filter((s) => SLUG.test(s)));
  for (const k of Object.keys(SEEDS)) set.add(k);
  return [...set].sort();
}

export async function loadRequests(slug) {
  const s = store();
  const { blobs } = await s.list({ prefix: `requests/${slug}/` });
  const out = [];
  for (const b of blobs) {
    const r = await s.get(b.key, { type: "json" });
    if (r) out.push(r);
  }
  return out.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
}

export const clean = (v, max) =>
  String(v ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim()
    .slice(0, max);

// Shape a client record coming from the admin editor: keep known fields only.
export function sanitizeClient(slug, input, prev = {}) {
  const arr = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
  const url = (v) => {
    const s = clean(v, 300);
    return /^https:\/\/[^\s"<>]+$/.test(s) ? s : "";
  };
  const stage = STAGES.includes(input.stage) ? input.stage : prev.stage || "paid";
  return {
    slug,
    name: clean(input.name, 120) || prev.name || slug,
    stage,
    stage_note: clean(input.stage_note, 400),
    links: arr(input.links, 8).map((l) => ({ label: clean(l?.label, 60), url: url(l?.url) })).filter((l) => l.label && l.url),
    plan: clean(input.plan, 200),
    timeline: arr(input.timeline, 12).map((t) => ({
      key: STAGES.includes(t?.key) ? t.key : "build",
      label: clean(t?.label, 80),
      date: /^\d{4}-\d{2}-\d{2}$/.test(t?.date || "") ? t.date : "",
      note: clean(t?.note, 300),
    })),
    built: arr(input.built, 40).map((x) => clean(x, 200)).filter(Boolean),
    next_up: arr(input.next_up, 20).map((x) => clean(x, 200)).filter(Boolean),
    waiting_on_you: arr(input.waiting_on_you, 12).map((x) => clean(x, 240)).filter(Boolean),
    upgrades: arr(input.upgrades, 12).map((u) => ({
      id: clean(u?.id, 40),
      title: clean(u?.title, 80),
      priority: ["high", "medium", "low"].includes(u?.priority) ? u.priority : "medium",
      price: clean(u?.price, 40),
      what: clean(u?.what, 400),
      why: clean(u?.why, 400),
      url: url(u?.url),
      status: ["recommended", "purchased", "in_progress", "done", "hidden"].includes(u?.status) ? u.status : "recommended",
    })).filter((u) => u.title),
    updates: arr(input.updates, 60).map((u) => ({
      date: /^\d{4}-\d{2}-\d{2}$/.test(u?.date || "") ? u.date : new Date().toISOString().slice(0, 10),
      text: clean(u?.text, 600),
    })).filter((u) => u.text),
    contact: { email: clean(input.contact?.email, 120), phone: clean(input.contact?.phone, 40) },
    updated_at: new Date().toISOString(),
  };
}

// Copy a new request into Netlify Forms ("portal-request") so Johnathan's
// form alerts and the agent watches that read form entries see it too.
export async function forwardToForms(origin, fields) {
  try {
    const body = new URLSearchParams({ "form-name": "portal-request", ...fields });
    const r = await fetch(`${origin}/portal/`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
    });
    return r.ok;
  } catch {
    return false;
  }
}
