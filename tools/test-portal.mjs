// Local tests for the client portal. Run: npm run test:portal
// Bundles the two portal functions with fake Netlify Blobs and Identity, then
// checks who can see and change what. If jsdom can be imported (it is not a
// project dependency; set JSDOM_PATH to an install of it), it also runs the
// two portal pages against a fake API and checks they render without errors.
import { build } from "esbuild";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = mkdtempSync(join(tmpdir(), "portal-test-"));

// ---- fakes -------------------------------------------------------------
const fakeBlobs = `
const data = globalThis.__blobs ??= new Map();
export function getStore() {
  return {
    async get(key, opts) { const v = data.get(key); return v === undefined ? null : (opts?.type === "json" ? JSON.parse(v) : v); },
    async setJSON(key, value, opts) { if (opts?.onlyIfNew && data.has(key)) return { modified: false }; data.set(key, JSON.stringify(value)); return { modified: true }; },
    async list({ prefix = "" } = {}) { return { blobs: [...data.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
  };
}`;
const fakeIdentity = `
export async function getUser() { return globalThis.__user ?? null; }
export const admin = {
  async listUsers() { return globalThis.__users ?? []; },
  async getUser(id) { const u = (globalThis.__users ?? []).find((x) => x.id === id); if (!u) throw new Error("nope"); return u; },
  async updateUser(id, { app_metadata }) { const u = (globalThis.__users ?? []).find((x) => x.id === id); u.roles = app_metadata.roles; globalThis.__updated = { id, roles: app_metadata.roles }; return u; },
};`;
writeFileSync(join(out, "blobs.mjs"), fakeBlobs);
writeFileSync(join(out, "identity.mjs"), fakeIdentity);

const fakes = {
  name: "fakes",
  setup(b) {
    b.onResolve({ filter: /^@netlify\/blobs$/ }, () => ({ path: join(out, "blobs.mjs") }));
    b.onResolve({ filter: /^@netlify\/identity$/ }, () => ({ path: join(out, "identity.mjs") }));
  },
};
for (const name of ["portal", "portal-admin"]) {
  await build({
    entryPoints: [join(root, "netlify/functions", name + ".mjs")],
    bundle: true, platform: "node", format: "esm", outfile: join(out, name + ".mjs"),
    plugins: [fakes], logLevel: "error",
  });
}
const portal = (await import(pathToFileURL(join(out, "portal.mjs")))).default;
const portalAdmin = (await import(pathToFileURL(join(out, "portal-admin.mjs")))).default;

// Forms forwarding goes through fetch; record it instead of sending.
const forwarded = [];
globalThis.fetch = async (url, opts) => { forwarded.push({ url: String(url), body: String(opts?.body) }); return new Response("", { status: 200 }); };

const ORIGIN = "https://ascension-crm.netlify.app";
const call = async (fn, { method = "GET", path = "/api/portal", body, headers = {} } = {}) => {
  const init = { method, headers: { "content-type": "application/json", ...headers } };
  if (body !== undefined) init.body = typeof body === "string" ? body : JSON.stringify(body);
  const res = await fn(new Request(ORIGIN + path, init));
  return { status: res.status, body: await res.json(), cache: res.headers.get("cache-control") };
};
const as = (roles, email = "someone@example.com") => { globalThis.__user = { id: "u-" + email, email, roles }; };

let n = 0;
const test = async (name, fn) => { await fn(); n++; console.log("ok -", name); };

// ---- function tests ----------------------------------------------------
await test("signed out gets 401", async () => {
  globalThis.__user = null;
  assert.equal((await call(portal)).status, 401);
  assert.equal((await call(portalAdmin, { path: "/api/portal-admin" })).status, 401);
});

await test("client sees own record, seeded, never cached", async () => {
  as(["client-just-n-case"], "owner@example.com");
  const r = await call(portal);
  assert.equal(r.status, 200);
  assert.equal(r.body.client.name, "Just N Case LLC");
  assert.equal(r.body.client.slug, "just-n-case");
  assert.equal(r.body.me.admin, false);
  assert.deepEqual(r.body.requests, []);
  assert.match(r.cache, /no-store/);
});

await test("client cannot read another client", async () => {
  as(["admin"], "boss@example.com");
  await call(portalAdmin, { method: "POST", path: "/api/portal-admin", body: { action: "saveClient", client: "cinco-test", record: { name: "Other Co", stage: "build" } } });
  as(["client-just-n-case"]);
  assert.equal((await call(portal, { path: "/api/portal?client=cinco-test" })).status, 403);
  assert.equal((await call(portal, { path: "/api/portal?client=../clients" })).status, 403);
  const post = await call(portal, { method: "POST", body: { client: "cinco-test", details: "change their prices please" } });
  assert.equal(post.status, 403);
});

await test("signed-in person with no client role is told so", async () => {
  as([]);
  const r = await call(portal);
  assert.equal(r.status, 404);
  assert.equal(r.body.error, "not_linked");
});

await test("client sends a request; it is saved and copied to Netlify Forms", async () => {
  as(["client-just-n-case"], "owner@example.com");
  forwarded.length = 0;
  const r = await call(portal, { method: "POST", headers: { origin: ORIGIN }, body: { type: "change", urgency: "this_week", where: "Prices", details: "Change Saturday hours to 9 to 2\u0007", lang: "es" } });
  assert.equal(r.status, 201);
  assert.equal(r.body.request.status, "received");
  assert.equal(r.body.request.details, "Change Saturday hours to 9 to 2");
  assert.equal(r.body.request.by, "owner@example.com");
  assert.equal(r.body.request.lang, "es");
  assert.equal(forwarded.length, 1);
  assert.equal(forwarded[0].url, ORIGIN + "/portal/");
  assert.match(forwarded[0].body, /form-name=portal-request/);
  const list = await call(portal);
  assert.equal(list.body.requests.length, 1);
});

await test("request validation: too short, bad type, other origin", async () => {
  as(["client-just-n-case"]);
  assert.equal((await call(portal, { method: "POST", body: { details: "hi" } })).status, 400);
  assert.equal((await call(portal, { method: "POST", body: "not json" })).status, 400);
  assert.equal((await call(portal, { method: "POST", headers: { origin: "https://evil.example" }, body: { details: "hello there" } })).status, 403);
  const r = await call(portal, { method: "POST", body: { type: "<script>", urgency: "now!!", details: "hello there friend" } });
  assert.equal(r.body.request.type, "change");
  assert.equal(r.body.request.urgency, "whenever");
});

await test("flood guard stops at 20 a day", async () => {
  as(["client-just-n-case"]);
  let last;
  for (let i = 0; i < 20; i++) last = await call(portal, { method: "POST", body: { details: "request number " + i } });
  assert.equal(last.status, 429);
});

await test("non-admins cannot use the admin API", async () => {
  as(["client-just-n-case"]);
  assert.equal((await call(portalAdmin, { path: "/api/portal-admin" })).status, 403);
  assert.equal((await call(portalAdmin, { method: "POST", path: "/api/portal-admin", body: { action: "saveClient", client: "just-n-case", record: { name: "hacked" } } })).status, 403);
});

await test("admin edits a record; unknown fields and bad links are dropped", async () => {
  as(["admin"], "boss@example.com");
  const r = await call(portalAdmin, { method: "POST", path: "/api/portal-admin", body: { action: "saveClient", client: "just-n-case", record: {
    name: "Just N Case LLC", stage: "review", secret: "x", links: [{ label: "Bad", url: "javascript:alert(1)" }, { label: "Good", url: "https://example.com/" }],
    upgrades: [{ title: "Analytics", priority: "urgent!", status: "purchased" }],
  } } });
  assert.equal(r.status, 200);
  assert.equal(r.body.client.secret, undefined);
  assert.deepEqual(r.body.client.links, [{ label: "Good", url: "https://example.com/" }]);
  assert.equal(r.body.client.upgrades[0].priority, "medium");
  assert.equal(r.body.client.upgrades[0].status, "purchased");
  as(["client-just-n-case"]);
  assert.equal((await call(portal)).body.client.stage, "review");
});

await test("admin without a client role lands on the first client; can view any", async () => {
  as(["admin"], "boss@example.com");
  assert.equal((await call(portal)).body.client.slug, "cinco-test");
  const j = await call(portal, { path: "/api/portal?client=just-n-case" });
  assert.equal(j.body.me.admin, true);
  assert.ok(j.body.requests.length > 0);
});

await test("admin answers a request; the client sees the reply", async () => {
  as(["admin"], "boss@example.com");
  const { body } = await call(portal, { path: "/api/portal?client=just-n-case" });
  const id = body.requests.at(-1).id;
  const r = await call(portalAdmin, { method: "POST", path: "/api/portal-admin", body: { action: "updateRequest", client: "just-n-case", id, status: "done", reply: "Done, live now." } });
  assert.equal(r.status, 200);
  assert.equal((await call(portalAdmin, { method: "POST", path: "/api/portal-admin", body: { action: "updateRequest", client: "just-n-case", id: "../x", status: "done" } })).status, 400);
  as(["client-just-n-case"]);
  const mine = (await call(portal)).body.requests.find((x) => x.id === id);
  assert.equal(mine.status, "done");
  assert.equal(mine.reply, "Done, live now.");
});

await test("admin links a person to one client and keeps other roles", async () => {
  globalThis.__users = [{ id: "u1", email: "owner@example.com", roles: ["client-old", "vip"] }];
  as(["admin"], "boss@example.com");
  const list = await call(portalAdmin, { path: "/api/portal-admin" });
  assert.equal(list.body.users.length, 1);
  assert.ok(list.body.clients.some((c) => c.slug === "just-n-case"));
  const r = await call(portalAdmin, { method: "POST", path: "/api/portal-admin", body: { action: "assignUser", userId: "u1", client: "just-n-case" } });
  assert.equal(r.status, 200);
  assert.deepEqual(globalThis.__updated.roles, ["vip", "client-just-n-case"]);
});

await test("agent key: off unless PORTAL_AGENT_KEY is set; cannot change people", async () => {
  globalThis.__user = null;
  const key = "k".repeat(40);
  assert.equal((await call(portal, { path: "/api/portal?client=just-n-case", headers: { "x-portal-key": key } })).status, 401);
  process.env.PORTAL_AGENT_KEY = key;
  assert.equal((await call(portal, { path: "/api/portal?client=just-n-case", headers: { "x-portal-key": key } })).status, 200);
  assert.equal((await call(portal, { path: "/api/portal?client=just-n-case", headers: { "x-portal-key": "k".repeat(39) + "x" } })).status, 401);
  assert.equal((await call(portalAdmin, { method: "POST", path: "/api/portal-admin", headers: { "x-portal-key": key }, body: { action: "assignUser", userId: "u1", client: "" } })).status, 403);
  delete process.env.PORTAL_AGENT_KEY;
});

// ---- page tests (optional) -----------------------------------------------
let JSDOM;
try { ({ JSDOM } = await import(process.env.JSDOM_PATH ? pathToFileURL(process.env.JSDOM_PATH) : "jsdom")); } catch { JSDOM = null; }

async function runPage(file, { user, api, search = "" }) {
  const html = readFileSync(join(root, "public", file), "utf8");
  const errors = [];
  const dom = new JSDOM(html.replace(/<script type="module">[\s\S]*?<\/script>/, ""), { url: ORIGIN + "/" + dirname(file) + "/" + search, runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window;
  w.addEventListener("error", (e) => errors.push(e.message));
  w.__Auth = {
    getUser: async () => user, getSettings: async () => ({ providers: { google: true } }), logout: async () => {},
    login: async () => {}, oauthLogin: () => {}, handleAuthCallback: async () => null, acceptInvite: async () => {},
    requestPasswordRecovery: async () => {}, updateUser: async () => {}, refreshSession: async () => null,
  };
  w.fetch = async (url, opts) => { const r = await api(String(url), opts); return new Response(JSON.stringify(r.body), { status: r.status }); };
  w.__err = (e) => errors.push(String(e && e.stack || e));
  const code = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/import \* as Auth from "\/portal\/auth\.js";/, "const Auth = window.__Auth;");
  w.eval(`(async()=>{try{${code}}catch(e){window.__err(e)}})()`);
  await new Promise((r) => setTimeout(r, 300));
  return { w, errors };
}

if (JSDOM) {
  // Drive the pages with the real functions behind the fake fetch.
  const api = async (url, opts = {}) => {
    const u = new URL(url, ORIGIN);
    const fn = u.pathname === "/api/portal-admin" ? portalAdmin : portal;
    return call(fn, { method: opts.method || "GET", path: u.pathname + u.search, body: opts.body });
  };
  await test("client page: signed out shows the sign-in with Google", async () => {
    globalThis.__user = null;
    const { w, errors } = await runPage("portal/index.html", { user: null, api });
    assert.deepEqual(errors, []);
    assert.equal(w.document.getElementById("vSignin").hidden, false);
    assert.equal(w.document.getElementById("googleBox").hidden, false);
  });
  await test("client page: renders Just N Case and sends a request", async () => {
    as(["client-just-n-case"], "owner@example.com");
    globalThis.__blobs.forEach((_, k) => { if (k.startsWith("requests/")) globalThis.__blobs.delete(k); });
    const { w, errors } = await runPage("portal/index.html", { user: globalThis.__user, api });
    const d = w.document;
    assert.deepEqual(errors, []);
    assert.equal(d.getElementById("vApp").hidden, false);
    assert.equal(d.getElementById("cName").textContent, "Just N Case LLC");
    assert.equal(d.querySelectorAll("#timeline li").length, 7);
    assert.ok(d.querySelectorAll("#ups .up").length >= 1);
    assert.equal(d.getElementById("adminBar").hidden, true);
    d.getElementById("rqDetails").value = "Please add our holiday hours";
    d.getElementById("fReq").dispatchEvent(new w.Event("submit", { cancelable: true }));
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(d.getElementById("rqOk").hidden, false);
    assert.equal(d.querySelectorAll("#reqList li").length, 1);
    d.getElementById("langBtn").click();
    assert.equal(d.getElementById("rqH").textContent, "Pida un cambio");
    assert.equal(d.querySelector("#reqList .chip").textContent, "Recibido");
  });
  await test("client page: text from the record is never run as HTML", async () => {
    as(["admin"], "boss@example.com");
    await call(portalAdmin, { method: "POST", path: "/api/portal-admin", body: { action: "saveClient", client: "xss-test", record: { name: "<img src=x onerror=window.__pwned=1>", stage: "build", built: ["<b>bold</b>"] } } });
    as(["client-xss-test"]);
    const { w, errors } = await runPage("portal/index.html", { user: globalThis.__user, api });
    assert.deepEqual(errors, []);
    assert.equal(w.__pwned, undefined);
    assert.equal(w.document.querySelector("#cName img"), null);
  });
  await test("admin page: loads clients, requests and people for an admin", async () => {
    as(["admin"], "boss@example.com");
    const { w, errors } = await runPage("portal/admin/index.html", { user: globalThis.__user, api, search: "?client=just-n-case" });
    const d = w.document;
    assert.deepEqual(errors, []);
    assert.equal(d.getElementById("vApp").hidden, false);
    assert.equal(d.getElementById("qName").value, "Just N Case LLC");
    assert.ok(d.querySelectorAll("#reqs .req").length >= 1);
    assert.equal(d.querySelectorAll("#users tr").length, 1);
    d.getElementById("qUpdate").value = "Holiday hours added.";
    d.getElementById("fQuick").dispatchEvent(new w.Event("submit", { cancelable: true }));
    await new Promise((r) => setTimeout(r, 200));
    assert.match(d.getElementById("qMsg").textContent, /Saved/);
  });
  await test("admin page: a client account is told it is not an admin", async () => {
    as(["client-just-n-case"]);
    const { w, errors } = await runPage("portal/admin/index.html", { user: globalThis.__user, api });
    assert.deepEqual(errors, []);
    assert.equal(w.document.getElementById("vNoAdmin").hidden, false);
  });
} else {
  console.log("skip - page tests (jsdom not found; set JSDOM_PATH to run them)");
}

console.log(`\n${n} tests passed`);
