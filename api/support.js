
import lib from "./_lib.js";

const { admin, authUser } = lib;

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    // 1. Verify Firebase login
    const decoded = await authUser(req);

    // 2. Fetch trusted account details from Firebase Auth
    const account = await admin.auth().getUser(decoded.uid);

    if (account.disabled) {
      return res.status(403).json({ error: "Account disabled." });
    }

    const body = req.body || {};

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return res.status(400).json({ error: "Invalid request." });
    }

    const name = clean(account.displayName || body.name, 80);
    const email = clean(account.email, 120);
    const firebaseUid = decoded.uid;

    const telegram = clean(body.telegram, 64);
    const telegramUserId = clean(body.telegramUserId, 40);
    const category = clean(body.category, 80);
    const message = clean(body.message, 3000);

    if (!message) {
      return res.status(400).json({
        error: "Problem description required."
      });
    }

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({
        error: "Account email format invalid."
      });
    }

    let screenshotBytes = null;
    let screenshotType = "";

    if (body.screenshot) {
      if (
        typeof body.screenshot !== "string" ||
        body.screenshot.length > 4_300_000
      ) {
        return res.status(400).json({
          error: "Screenshot 3 MB se chhota hona chahiye."
        });
      }

      screenshotType = String(body.screenshotType || "").toLowerCase();

      const allowedTypes = [
        "image/jpeg",
        "image/png",
        "image/webp"
      ];

      if (!allowedTypes.includes(screenshotType)) {
        return res.status(400).json({
          error: "Only JPG, PNG and WEBP screenshots are allowed."
        });
      }

      const base64 = body.screenshot.replace(
        /^data:image\/[a-zA-Z0-9.+-]+;base64,/,
        ""
      );

      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) {
        return res.status(400).json({
          error: "Invalid screenshot format."
        });
      }

      screenshotBytes = Buffer.from(base64, "base64");

      if (
        !screenshotBytes.length ||
        screenshotBytes.length > 3 * 1024 * 1024
      ) {
        return res.status(400).json({
          error: "Screenshot 3 MB se chhota hona chahiye."
        });
      }

      // Verify actual image signature
      const isJpeg =
        screenshotBytes[0] === 0xff &&
        screenshotBytes[1] === 0xd8 &&
        screenshotBytes[2] === 0xff;

      const isPng =
        screenshotBytes.subarray(0, 8).equals(
          Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
        );

      const isWebp =
        screenshotBytes.toString("ascii", 0, 4) === "RIFF" &&
        screenshotBytes.toString("ascii", 8, 12) === "WEBP";

      const validImage =
        (screenshotType === "image/jpeg" && isJpeg) ||
        (screenshotType === "image/png" && isPng) ||
        (screenshotType === "image/webp" && isWebp);

      if (!validImage) {
        return res.status(400).json({
          error: "Screenshot file is not a valid image."
        });
      }
    }

    // 3. Prepare Telegram message
    const text = [
      "🎧 SSC PrepX — New Support Request",
      "",
      `👤 Name: ${name || "Not provided"}`,
      `🆔 Telegram User ID: ${telegramUserId || "Not linked / unavailable"}`,
      `📨 Telegram Username: ${telegram || "Not provided"}`,
      `📧 Email: ${email || "Not available"}`,
      `🔐 Firebase UID: ${firebaseUid}`,
      `📂 Category: ${category || "Other"}`,
      "",
      "📝 Problem:",
      message
    ].join("\n");

    const token = process.env.SUPPORT_BOT_TOKEN;
    const chatId = process.env.SUPPORT_CHAT_ID;

    if (!token || !chatId) {
      return res.status(500).json({
        error: "Support system abhi configure nahi hua hai."
      });
    }

    const base = `https://api.telegram.org/bot${token}`;

    let tgResponse;

    // 4. Send message or screenshot
    if (screenshotBytes) {
      const form = new FormData();

      form.append("chat_id", chatId);
      form.append("caption", text.slice(0, 1024));

      form.append(
        "photo",
        new Blob([screenshotBytes], { type: screenshotType }),
        clean(body.screenshotName, 100) || "screenshot"
      );

      tgResponse = await fetch(`${base}/sendPhoto`, {
        method: "POST",
        body: form
      });
    } else {
      tgResponse = await fetch(`${base}/sendMessage`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          chat_id: chatId,
          text
        })
      });
    }

    const result = await tgResponse.json();

    if (!tgResponse.ok || !result.ok) {
      console.error("Telegram API error:", result);
      return res.status(502).json({
        error: "Telegram par message nahi pahunch saka. Baad mein try karein."
      });
    }

    return res.status(200).json({ ok: true });

  } catch (error) {
    if (error.status === 401) {
      return res.status(401).json({
        error: "Login required. Please login again."
      });
    }

    console.error("Support API error:", error);

    return res.status(error.status || 500).json({
      error: error.status ? error.message : "Server error. Baad mein dobara try karein."
    });
  }
}

function clean(value, max) {
  if (typeof value !== "string") return "";

  return value
    .replace(/[<>]/g, "")
    .trim()
    .slice(0, max);
}
