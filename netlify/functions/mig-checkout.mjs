// Starts the MIG Defense deposit in Stripe Checkout (one-time payment).
// MIG picks one or more packages; today's charge is 50% of each package.
// Prices live here on the server, so the browser can't change what is charged.
// A Care plan choice is recorded on the payment but not charged today:
// Care billing starts the month after launch.
import Stripe from "stripe";

const PACKAGES = {
  starter: {
    name: "Gov-Ready Starter",
    price: 75000,
    desc: "Buyer section on the current site (UEI, CAGE, NAICS, certifications, capability statement download), capability statement PDF refresh, LinkedIn page and Google Search Console.",
  },
  gov: {
    name: "Gov-Ready Foundation",
    price: 150000,
    desc: "Site refresh with buyer section, service pages, past performance, capability statement refresh, domain email, contact form, LinkedIn page and cleanup.",
  },
  hiring: {
    name: "Hiring Kit",
    price: 150000,
    desc: "Careers page and application form, AI-drafted job posts, candidate pipeline for up to five roles, resume summaries and candidate emails.",
  },
  win: {
    name: "Win More Work",
    price: 300000,
    desc: "Opportunity pipeline, relationship tracking, daily SAM.gov notice watcher with bid or no-bid summaries, dashboard and training.",
  },
};
const CARE = {
  none: { name: "No monthly care", monthly: 0 },
  care: { name: "Care", monthly: 14900 },
  plus: { name: "Care Plus", monthly: 29900 },
};

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const clip = (v, n) => String(v ?? "").trim().slice(0, n);
const usd = (cents) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "Use POST." });
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return json(503, { error: "Online payment isn't switched on yet. Please contact Johnathan at jcaballero@ascension-crm.com to pay your deposit." });

  let body;
  try { body = await req.json(); } catch { return json(400, { error: "Bad request." }); }

  let picked = [...new Set(Array.isArray(body.packages) ? body.packages : [])].filter((p) => PACKAGES[p]);
  // The Starter is a smaller version of the Foundation, so never charge for both.
  if (picked.includes("gov")) picked = picked.filter((p) => p !== "starter");
  if (!picked.length) return json(400, { error: "Please pick at least one package." });
  const careKey = CARE[body.care] ? body.care : "none";

  const email = clip(body.email, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(400, { error: "Please enter a valid email so Stripe can send your receipt." });
  const name = clip(body.name, 200);
  if (!name) return json(400, { error: "Please enter your name." });
  if (body.agreed !== true) return json(400, { error: "Please check the box to agree to the terms of service and refund policy." });

  const total = picked.reduce((s, p) => s + PACKAGES[p].price, 0);
  const deposit = picked.reduce((s, p) => s + PACKAGES[p].price / 2, 0);
  const site = process.env.URL || new URL(req.url).origin;
  const meta = {
    client: "Mission Infrastructure Group",
    packages: picked.map((p) => PACKAGES[p].name).join(", "),
    project_total: usd(total),
    deposit_today: usd(deposit),
    balance_at_launch: usd(total - deposit),
    care_plan: CARE[careKey].name,
    care_monthly: CARE[careKey].monthly ? usd(CARE[careKey].monthly) : "0",
    contact_name: name,
    agreed_to_terms: "yes",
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
        invoice_data: { description: "50% deposit for Mission Infrastructure Group. Balance due at launch.", metadata: meta },
      },
      line_items: picked.map((p) => ({
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: PACKAGES[p].price / 2,
          product_data: {
            name: `${PACKAGES[p].name}: 50% deposit`,
            description: `${usd(PACKAGES[p].price)} package. ${PACKAGES[p].desc}`,
          },
        },
      })),
      metadata: meta,
      payment_intent_data: { description: `MIG deposit: ${meta.packages}`, metadata: meta },
      custom_text: {
        submit: {
          message: `This is the 50% deposit. The ${usd(total - deposit)} balance is due at launch.` +
            (CARE[careKey].monthly ? ` ${CARE[careKey].name} (${usd(CARE[careKey].monthly)} a month) starts the month after launch, is month to month with cancel anytime, and isn't charged today.` : ""),
        },
      },
      success_url: `${site}/clients/mig/thanks.html?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${site}/clients/mig/#pick`,
    });
    return json(200, { url: session.url });
  } catch (err) {
    console.error("Stripe error:", err?.type, err?.code, err?.message);
    return json(502, { error: "We couldn't open the payment page. Please try again, or contact Johnathan at jcaballero@ascension-crm.com." });
  }
};

export const config = { path: "/api/mig-checkout" };
