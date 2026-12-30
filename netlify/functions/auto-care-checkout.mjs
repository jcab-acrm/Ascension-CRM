// Starts the Auto Care Center page payment in Stripe Checkout (one-time, paid in full).
// Prices live here on the server, so the browser can't change what is charged.
// GET tells the page whether online payment is open (true once STRIPE_SECRET_KEY is set).
import Stripe from "stripe";

export const ITEMS = {
  start: {
    name: "Inspection page and alignment page",
    price: 11800, // cents
    desc: "State inspection page, alignment and tire page, and small fixes to details that are out of date online.",
  },
  usedcar: {
    name: "Used-car check page",
    price: 5900,
    desc: "One page on what you check before someone buys a used car and what the buyer gets.",
  },
};

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const clip = (v, n) => String(v ?? "").trim().slice(0, n);
const usd = (cents) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents % 100 ? 2 : 0 });

export default async (req) => {
  const key = process.env.STRIPE_SECRET_KEY;
  if (req.method === "GET") return json(200, { open: Boolean(key) });
  if (req.method !== "POST") return json(405, { error: "Use POST." });
  if (!key) return json(503, { error: "Online payment isn't open yet. Please contact Johnathan at jcaballero@ascension-crm.com or (804) 223-4480 to get started." });

  let body;
  try { body = await req.json(); } catch { return json(400, { error: "Bad request." }); }

  const picked = [...new Set(Array.isArray(body?.items) ? body.items : [])].filter((k) => Object.hasOwn(ITEMS, k));
  if (!picked.length) return json(400, { error: "Please pick at least one page." });
  const name = clip(body.name, 200);
  if (!name) return json(400, { error: "Please enter your name." });
  const email = clip(body.email, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(400, { error: "Please enter a valid email so Stripe can send your receipt." });
  if (body.agreed !== true) return json(400, { error: "Please check the box to agree to the terms of service and refund policy." });

  const total = picked.reduce((s, k) => s + ITEMS[k].price, 0);
  const site = process.env.URL || new URL(req.url).origin;
  const meta = {
    business: "Auto Care Center of Fredericksburg",
    items: picked.map((k) => ITEMS[k].name).join(", "),
    price_paid: usd(total),
    agreed_to_terms: "yes",
    contact_name: name,
  };

  try {
    const stripe = new Stripe(key);
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer_email: email,
      customer_creation: "always",
      phone_number_collection: { enabled: true },
      billing_address_collection: "required",
      invoice_creation: {
        enabled: true,
        invoice_data: { description: "Web pages for Auto Care Center of Fredericksburg. Paid in full.", metadata: meta },
      },
      line_items: picked.map((k) => ({
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: ITEMS[k].price,
          product_data: { name: ITEMS[k].name, description: ITEMS[k].desc },
        },
      })),
      metadata: meta,
      payment_intent_data: { description: `Auto Care Center: ${meta.items}`, metadata: meta },
      custom_text: {
        submit: { message: "Paid in full today. If you cancel before your kickoff call, you get a full refund." },
      },
      success_url: `${site}/clients/auto-care-center/thanks.html?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${site}/clients/auto-care-center/#start`,
    });
    return json(200, { url: session.url });
  } catch (err) {
    console.error("Stripe error:", err?.type, err?.code, err?.message);
    return json(502, { error: "We couldn't open the payment page. Please try again, or contact Johnathan at jcaballero@ascension-crm.com or (804) 223-4480." });
  }
};

export const config = { path: "/api/auto-care-checkout" };
