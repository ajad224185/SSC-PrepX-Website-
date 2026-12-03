const { db, crypto, fail, authUser, body, safeEqual, rzpAuthHeader, grantAccess } = require("./_lib");

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "POST only" });
  }

  try {
    const user = await authUser(req);
    const { razorpay_order_id: orderId, razorpay_payment_id: payId, razorpay_signature: sig } = body(req);
    if (![orderId, payId, sig].every(v => typeof v === "string" && v.length > 0 && v.length <= 200)) {
      throw fail(400, "Invalid request");
    }

    if (!process.env.RAZORPAY_KEY_SECRET || !process.env.RAZORPAY_KEY_ID) throw fail(500, "Payment gateway configuration missing");
    const expected = crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(orderId + "|" + payId).digest("hex");
    if (!safeEqual(expected, sig)) throw fail(400, "Payment signature match nahi hui");

    const pSnap = await db.collection("payments").doc(orderId).get();
    if (!pSnap.exists || pSnap.data().uid !== user.uid) throw fail(403, "Ye order aapka nahi hai");
    const paymentRecord = pSnap.data();
    if (paymentRecord.status === "success") {
      if (paymentRecord.razorpayPaymentId === payId) return res.status(200).json({ ok: true, alreadyVerified: true });
      throw fail(409, "Order already verified with another payment");
    }
    if (paymentRecord.status !== "pending") throw fail(409, "Order is not pending");

    // Verify directly with Razorpay; a valid checkout signature alone is not treated as proof of capture.
    const gatewayResponse = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(payId)}`, {
      method: "GET",
      headers: { Authorization: rzpAuthHeader(), "Accept": "application/json" }
    });
    const gatewayPayment = await gatewayResponse.json().catch(() => ({}));
    if (!gatewayResponse.ok) {
      console.error("Razorpay payment lookup failed", { status: gatewayResponse.status, code: gatewayPayment.error?.code });
      throw fail(502, "Payment status verify nahi ho saka; thodi der baad try karein");
    }

    const expectedAmount = Math.round(Number(paymentRecord.amount) * 100);
    if (
      gatewayPayment.id !== payId ||
      gatewayPayment.order_id !== orderId ||
      gatewayPayment.status !== "captured" ||
      gatewayPayment.currency !== (paymentRecord.currency || "INR") ||
      gatewayPayment.amount !== expectedAmount
    ) {
      throw fail(400, "Payment captured nahi hua ya order amount match nahi karta");
    }

    await grantAccess(orderId, payId);
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error("verify-payment error", e.status ? e.message : e);
    return res.status(e.status || 500).json({ error: e.status ? e.message : "Payment verify nahi ho saka" });
  }
};
