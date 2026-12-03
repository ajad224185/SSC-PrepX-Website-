const { db, DAYS, fail, authUser, body, rzpAuthHeader } = require("./_lib");

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "POST only" });
  }

  try {
    const user = await authUser(req);
    const userSnap = await db.collection("users").doc(user.uid).get();
    if (!userSnap.exists || userSnap.data().isActive === false) {
      throw fail(403, "Account is inactive or unavailable");
    }

    const { courseId, plan, productType = "home" } = body(req);
    if (typeof courseId !== "string" || !courseId.trim() || !Object.prototype.hasOwnProperty.call(DAYS, plan)) {
      throw fail(400, "Invalid request");
    }
    if (!["home", "fiesta"].includes(productType)) throw fail(400, "Invalid product type");

    const rawId = productType === "fiesta" ? courseId.replace(/^fiesta_/, "") : courseId;
    if (productType === "fiesta" && rawId === courseId) throw fail(400, "Invalid Fiesta batch id");
    if (!rawId || rawId.length > 180 || /[\/#]/.test(rawId)) throw fail(400, "Invalid course id");

    const collectionName = productType === "fiesta" ? "fiestaCourses" : "courses";
    const cSnap = await db.collection(collectionName).doc(rawId).get();
    if (!cSnap.exists) throw fail(404, "Course nahi mila");

    const course = cSnap.data();
    const price = Number(course.plans && course.plans[plan] && course.plans[plan].price);
    if (!Number.isFinite(price) || !(price > 0) || price > 10000000) throw fail(400, "Ye plan available nahi hai");
    if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) throw fail(500, "Payment gateway configuration missing");

    const r = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: { Authorization: rzpAuthHeader(), "Content-Type": "application/json" },
      body: JSON.stringify({
        amount: Math.round(price * 100), currency: "INR",
        receipt: ("c" + Date.now() + Math.random().toString(36).slice(2, 8)).slice(0, 40),
        notes: { uid: user.uid, courseId, plan, productType }
      })
    });
    const order = await r.json().catch(() => ({}));
    if (!r.ok || !order.id || order.amount !== Math.round(price * 100) || order.currency !== "INR") {
      console.error("Razorpay order creation failed", { status: r.status, code: order.error?.code });
      throw fail(502, "Razorpay order create nahi ho saka");
    }

    await db.collection("payments").doc(order.id).create({
      uid: user.uid,
      studentName: userSnap.data().name || user.name || "",
      email: user.email || "",
      courseId,
      productType,
      courseTitle: course.title || course.name || "",
      plan,
      amount: price,
      currency: "INR",
      status: "pending",
      method: "Razorpay",
      createdAt: Date.now()
    });

    return res.status(200).json({ orderId: order.id, amount: order.amount, keyId: process.env.RAZORPAY_KEY_ID, email: user.email || "" });
  } catch (e) {
    console.error("create-order error", e.status ? e.message : e);
    return res.status(e.status || 500).json({ error: e.status ? e.message : "Order create nahi ho saka" });
  }
};
