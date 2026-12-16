// Client portal API.
// GET  /api/portal               -> the signed-in client's record and requests
// GET  /api/portal?client=<slug> -> same, for admins
// POST /api/portal               -> a client sends a tweak or enhancement request
import {
  whoIs, loadClient, loadRequests, listClientSlugs, json, fail, clean, store, forwardToForms,
  REQUEST_TYPES, URGENCY, SLUG,
} from "../lib/portal-lib.mjs";

function pickSlug(who, asked) {
  if (asked) {
    if (!SLUG.test(asked)) return null;
    if (who.admin || who.slugs.includes(asked)) return asked;
    return null;
  }
  return who.slugs[0] || null;
}

export default async (req) => {
  const who = await whoIs(req);
  if (!who) return fail(401, "signin");
  const url = new URL(req.url);

  if (req.method === "GET") {
    const asked = url.searchParams.get("client") || "";
    let slug = pickSlug(who, asked);
    // An admin with no client role of their own lands on the first client.
    if (!slug && !asked && who.admin) slug = (await listClientSlugs())[0] || null;
    if (!slug) return fail(asked ? 403 : 404, asked ? "forbidden" : "not_linked");
    const client = await loadClient(slug);
    if (!client) return fail(404, "not_found");
    const requests = await loadRequests(slug);
    return json({ me: { email: who.email, admin: who.admin, clients: who.slugs }, client, requests });
  }

  if (req.method === "POST") {
    // Same-origin check: the portal page is the only place that posts here.
    const origin = req.headers.get("origin");
    if (origin && origin !== url.origin) return fail(403, "origin");
    let body;
    try { body = await req.json(); } catch { return fail(400, "bad_json"); }
    const slug = pickSlug(who, clean(body.client, 60));
    if (!slug) return fail(403, "forbidden");
    const client = await loadClient(slug);
    if (!client) return fail(404, "not_found");

    const type = REQUEST_TYPES.includes(body.type) ? body.type : "change";
    const urgency = URGENCY.includes(body.urgency) ? body.urgency : "whenever";
    const where = clean(body.where, 200);
    const details = clean(body.details, 3000);
    if (details.length < 5) return fail(400, "details");

    const s = store();
    // Simple flood guard: at most 20 requests per client per day.
    const today = new Date().toISOString().slice(0, 10);
    const existing = await loadRequests(slug);
    if (existing.filter((r) => String(r.created_at).startsWith(today)).length >= 20) return fail(429, "too_many");

    const now = new Date().toISOString();
    const id = `${now.replace(/[-:.TZ]/g, "").slice(0, 14)}-${Math.random().toString(36).slice(2, 7)}`;
    const request = {
      id, client: slug, type, urgency, where, details,
      status: "received", reply: "", created_at: now, updated_at: now,
      by: who.email, lang: body.lang === "es" ? "es" : "en",
    };
    await s.setJSON(`requests/${slug}/${id}`, request);
    const forwarded = await forwardToForms(url.origin, {
      request_id: id, client: slug, business: client.name || slug, email: who.email,
      type, urgency, where, details,
    });
    return json({ ok: true, request, forwarded }, 201);
  }

  return fail(405, "method");
};

export const config = { path: "/api/portal" };
