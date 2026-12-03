const admin = require("firebase-admin");

function getFirebaseAdmin() {
  if (admin.apps.length) return admin;

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error("Firebase service account missing");
  const serviceAccount = JSON.parse(raw);
  if (serviceAccount.private_key) serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, "\n");
  admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
  return admin;
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ success: false, message: "Method not allowed" });
  }

  let stage = "firebase-initialize";
  try {
    const firebase = getFirebaseAdmin();
    const db = firebase.firestore();

    stage = "verify-admin-token";
    const header = req.headers.authorization || "";
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      return res.status(401).json({ success: false, stage, errorCode: "MISSING_BEARER_TOKEN", message: "Admin login required" });
    }
    const decoded = await firebase.auth().verifyIdToken(match[1]);

    stage = "verify-admin-role";
    const userDoc = await db.collection("users").doc(decoded.uid).get();
    if (!userDoc.exists || userDoc.data().role !== "admin" || userDoc.data().isActive === false) {
      return res.status(403).json({ success: false, stage, errorCode: "ADMIN_ACCESS_DENIED", message: "Admin access denied" });
    }

    const title = String(req.body?.title || "").trim();
    const body = String(req.body?.body || "").trim();
    if (!title || !body || title.length > 100 || body.length > 1000) {
      return res.status(400).json({ success: false, stage: "validate-message", errorCode: "INVALID_MESSAGE", message: "Invalid title or body" });
    }

    stage = "read-android-tokens";
    const snapshot = await db.collectionGroup("deviceTokens")
      .where("platform", "==", "android")
      .get();
    const docs = snapshot.docs.filter(d => {
      const token = d.data().token;
      return typeof token === "string" && token.trim().length > 0;
    });

    if (!docs.length) {
      return res.status(200).json({
        success: false,
        stage,
        errorCode: "NO_ANDROID_TOKENS",
        message: "No registered Android device tokens were found",
        tokenCount: 0,
        sent: 0,
        failed: 0
      });
    }

    stage = "send-fcm";
    let sent = 0;
    let failed = 0;
    const invalidRefs = [];
    const failureCodes = {};

    for (let i = 0; i < docs.length; i += 500) {
      const batch = docs.slice(i, i + 500);
      const result = await firebase.messaging().sendEachForMulticast({
        tokens: batch.map(d => d.data().token),
        notification: { title, body },
        data: { title, body },
        android: {
          priority: "high",
          notification: { channelId: "ssc_prepx_notifications" }
        }
      });

      sent += result.successCount;
      failed += result.failureCount;
      result.responses.forEach((response, index) => {
        if (response.success) return;
        const code = response.error?.code || "messaging/unknown-error";
        failureCodes[code] = (failureCodes[code] || 0) + 1;
        if (code === "messaging/registration-token-not-registered" || code === "messaging/invalid-registration-token") {
          invalidRefs.push(batch[index].ref);
        }
      });
    }

    if (invalidRefs.length) {
      stage = "remove-invalid-tokens";
      for (let i = 0; i < invalidRefs.length; i += 450) {
        const writeBatch = db.batch();
        invalidRefs.slice(i, i + 450).forEach(ref => writeBatch.delete(ref));
        await writeBatch.commit();
      }
    }

    const success = sent > 0;
    return res.status(success ? 200 : 502).json({
      success,
      stage: "complete",
      errorCode: success ? null : (Object.keys(failureCodes)[0] || "FCM_SEND_FAILED"),
      message: success ? "Push notification processed" : "FCM could not deliver to any registered Android device",
      tokenCount: docs.length,
      sent,
      failed,
      failureCodes,
      removedInvalidTokens: invalidRefs.length
    });
  } catch (error) {
    console.error("Push API error:", {
      stage,
      code: error.code || "UNKNOWN",
      message: error.message,
      stack: error.stack
    });
    return res.status(500).json({
      success: false,
      stage,
      errorCode: error.code || "UNKNOWN",
      message: "Notification sending failed"
    });
  }
};
