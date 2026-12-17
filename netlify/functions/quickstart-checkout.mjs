// Starts the Quick Start payment in Stripe Checkout (one-time, paid in full).
// The new-client offer price applies until OFFER_ENDS; after that the list price is charged.
// Prices and the end time live here on the server, so the browser can't change what is charged.
import Stripe from "stripe";

export const QUICK_START = {
  name: "Quick Start website",
  list: 34900, // cents
  offer: 17450, // cents, launch price for new clients
  offerEnds: "2027-01-01T05:00:00Z", // Dec 31, 2026, 11:59 PM Eastern
  desc: "One-page website with your services, towns and starting prices, a quote request form, your own .com domain for the first year, and your Google review link with a QR card. Live in about 5 business days.",
};

export const priceNow = (now = Date.now()) => {
  const onOffer = now < Date.parse(QUICK_START.offerEnds);
  return { onOffer, amount: onOffer ? QUICK_START.offer : QUICK_START.list };
};

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const clip = (v, n) => String(v ?? "").trim().slice(0, n);
const usd = (cents) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents % 100 ? 2 : 0 });

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "Use POST." });
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return json(503, { error: "Online payment isn't switched on yet. Please contact Johnathan at jcaballero@ascension-crm.com to get started." });

  let body;
  try { body = await req.json(); } catch { return json(400, { error: "Bad request." }); }

  const email = clip(body.email, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(400, { error: "Please enter a valid email so Stripe can send your receipt." });
  const name = clip(body.name, 200);
  if (!name) return json(400, { error: "Please enter your name." });
  const business = clip(body.business, 200);
  if (!business) return json(400, { error: "Please enter your business name." });

  if (body.agreed !== true) return json(400, { error: "Please check the box to agree to the terms of service and refund policy." });

  const { onOffer, amount } = priceNow();
  const site = process.env.URL || new URL(req.url).origin;
  const meta = {
    package: QUICK_START.name,
    price_paid: usd(amount),
    list_price: usd(QUICK_START.list),
    offer: onOffer ? "Launch price for new clients (ends Dec 31, 2026)" : "none",
    agreed_to_terms: "yes",
    business,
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
        invoice_data: { description: `${QUICK_START.name} for ${business}. Paid in full.`, metadata: meta },
      },
      line_items: [{
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: amount,
          product_data: {
            name: onOffer ? `${QUICK_START.name}: launch price` : QUICK_START.name,
            description: (onOffer ? `Launch price for new clients through Dec 31, 2026. ` : "") + QUICK_START.desc,
          },
        },
      }],
      metadata: meta,
      payment_intent_data: { description: `Quick Start: ${business}`, metadata: meta },
      custom_text: {
        submit: { message: "Paid in full today. If you cancel before your kickoff call, you get a full refund." },
      },
      success_url: `${site}/quick-start/thanks.html?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${site}/quick-start/#pay`,
    });
    return json(200, { url: session.url });
  } catch (err) {
    console.error("Stripe error:", err?.type, err?.code, err?.message);
    return json(502, { error: "We couldn't open the payment page. Please try again, or contact Johnathan at jcaballero@ascension-crm.com." });
  }
};

export const config = { path: "/api/quickstart-checkout" };
