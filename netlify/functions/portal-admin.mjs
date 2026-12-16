// Client portal admin API. Only role "admin" (or the agent key) gets in.
// GET  /api/portal-admin                 -> clients and portal users
// POST /api/portal-admin {action: ...}
//   saveClient    {client: "<slug>", record: {...}}   create or replace a client record
//   updateRequest {client, id, status, reply}         change a request's status or answer it
//   assignUser    {userId, client: "<slug>" | ""}     link a signed-up user to one client
import { admin } from "@netlify/identity";
import {
  whoIs, loadClient, listClientSlugs, json, fail, clean, store, sanitizeClient,
  SLUG, REQUEST_STATUSES,
} from "../lib/portal-lib.mjs";

export default async (req) => {
  const who = await whoIs(req);
  if (!who) return fail(401, "signin");
  if (!who.admin) return fail(403, "forbidden");
  const url = new URL(req.url);

  if (req.method === "GET") {
    const slugs = await listClientSlugs();
    const clients = [];
    for (const slug of slugs) {
      const c = await loadClient(slug);
      if (c) clients.push({ slug, name: c.name, stage: c.stage });
    }
    let users = [];
    let usersError = "";
    try {
      users = (await admin.listUsers({ perPage: 200 })).map((u) => ({
        id: u.id, email: u.email, name: u.name || "", roles: u.roles || [],
        confirmed: Boolean(u.confirmedAt), lastSignIn: u.lastSignInAt || null,
      }));
    } catch (e) {
      usersError = "Could not list users. Is Netlify Identity turned on for this site?";
    }
    return json({ me: { email: who.email }, clients, users, usersError });
  }

  if (req.method !== "POST") return fail(405, "method");
  const origin = req.headers.get("origin");
  if (origin && origin !== url.origin) return fail(403, "origin");
  let body;
  try { body = await req.json(); } catch { return fail(400, "bad_json"); }
  const s = store();

  if (body.action === "saveClient") {
    const slug = clean(body.client, 60);
    if (!SLUG.test(slug)) return fail(400, "slug");
    const prev = (await s.get(`clients/${slug}`, { type: "json" })) || {};
    const record = sanitizeClient(slug, body.record || {}, prev);
    await s.setJSON(`clients/${slug}`, record);
    return json({ ok: true, client: record });
  }

  if (body.action === "updateRequest") {
    const slug = clean(body.client, 60);
    const id = clean(body.id, 40);
    if (!SLUG.test(slug) || !/^[0-9a-z-]+$/.test(id)) return fail(400, "id");
    const key = `requests/${slug}/${id}`;
    const r = await s.get(key, { type: "json" });
    if (!r) return fail(404, "not_found");
    if (body.status && REQUEST_STATUSES.includes(body.status)) r.status = body.status;
    if (typeof body.reply === "string") r.reply = clean(body.reply, 2000);
    r.updated_at = new Date().toISOString();
    r.updated_by = who.email;
    await s.setJSON(key, r);
    return json({ ok: true, request: r });
  }

  if (body.action === "assignUser") {
    if (who.kind !== "user") return fail(403, "people_only");
    const userId = clean(body.userId, 80);
    const slug = clean(body.client, 60);
    if (slug && !SLUG.test(slug)) return fail(400, "slug");
    try {
      const u = await admin.getUser(userId);
      const keep = (u.roles || []).filter((r) => !r.startsWith("client-"));
      const roles = slug ? [...keep, `client-${slug}`] : keep;
      await admin.updateUser(userId, { app_metadata: { roles } });
      // Roles ride in the sign-in token, so the change shows after the user's
      // next sign-in or token refresh (within an hour), not instantly.
      return json({ ok: true, roles });
    } catch {
      return fail(502, "identity");
    }
  }

  return fail(400, "action");
};

export const config = { path: "/api/portal-admin" };
