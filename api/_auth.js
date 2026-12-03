const admin = require("firebase-admin");

function getAdmin() {
  if (!admin.apps.length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT environment variable is missing");
    let serviceAccount = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (serviceAccount.private_key) {
      serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, "\n");
    }
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
  }
  return admin;
}

function parseBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    try { return JSON.parse(req.body); } catch (_) { return {}; }
  }
  return {};
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  const host = req.headers.host || req.headers["x-forwarded-host"];
  // Some Android WebView versions omit Origin on same-origin requests.
  // The POST still requires a valid Firebase ID token and JSON body.
  if (!origin) return req.headers["sec-fetch-site"] !== "cross-site";
  if (!host) return false;
  try { return new URL(origin).host === host; } catch (_) { return false; }
}

function readCookie(req, name) {
  const raw = req.headers.cookie || "";
  for (const part of raw.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) {
      return decodeURIComponent(part.slice(index + 1).trim());
    }
  }
  return "";
}

module.exports = { getAdmin, parseBody, sameOrigin, readCookie };
