// Razorpay webhook: Vercel body parsing is disabled below so the raw signed body is available.
const { crypto, safeEqual, grantAccess } = require("./_lib");

async function rawBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks);
}

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).end();
  }

  try {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!secret) return res.status(500).json({ error: "Webhook configuration missing" });

    const raw = await rawBody(req);
    if (!raw.length || raw.length > 1024 * 1024) return res.status(400).json({ error: "Invalid webhook body" });

    const signature = req.headers["x-razorpay-signature"] || "";
    const expected = crypto.createHmac("sha256", secret).update(raw).digest("hex");
    if (!safeEqual(expected, signature)) return res.status(400).json({ error: "Bad signature" });

    const event = JSON.parse(raw.toString("utf8"));
    if (event.event === "payment.captured" || event.event === "order.paid") {
      const payment = event.payload?.payment?.entity;
      if (payment?.order_id && payment?.id) {
        try {
          await grantAccess(payment.order_id, payment.id);
        } catch (e) {
          if (e.status !== 404) throw e;
          // Unknown order: acknowledge without granting access.
        }
      }
    }

    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error("razorpay-webhook error", e.status ? e.message : e);
    return res.status(500).json({ error: "Webhook processing failed" });
  }
};

module.exports.config = { api: { bodyParser: false } };
