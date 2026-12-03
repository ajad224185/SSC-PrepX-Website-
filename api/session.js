const { getAdmin, parseBody, sameOrigin, readCookie } = require("./_auth");

const COOKIE = "__Host-sscprepx_session";
const EXPIRES_IN = 5 * 24 * 60 * 60 * 1000;

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Vary", "Origin, Cookie");

  if (!sameOrigin(req)) return res.status(403).json({ ok: false, error: "Origin rejected" });

  if (req.method === "GET") {
    const cookie = readCookie(req, COOKIE);
    if (!cookie) return res.status(401).json({ ok: false });
    try {
      const decoded = await getAdmin().auth().verifySessionCookie(cookie, true);
      return res.status(200).json({ ok: true, uid: decoded.uid });
    } catch (_) {
      return res.status(401).json({ ok: false });
    }
  }

  if (req.method === "DELETE") {
    res.setHeader("Set-Cookie", `${COOKIE}=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; HttpOnly; Secure; SameSite=Lax`);
    return res.status(200).json({ ok: true });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  try {
    const { idToken } = parseBody(req);
    if (typeof idToken !== "string" || !idToken) {
      return res.status(400).json({ ok: false, error: "Firebase ID token required" });
    }

    const admin = getAdmin();
    const decoded = await admin.auth().verifyIdToken(idToken, true);
    const authTime = Number(decoded.auth_time || 0);
    if (!authTime || Date.now() / 1000 - authTime > 5 * 60 || authTime > Date.now() / 1000 + 60) {
      return res.status(401).json({ ok: false, error: "Recent sign-in required" });
    }

    const sessionCookie = await admin.auth().createSessionCookie(idToken, { expiresIn: EXPIRES_IN });
    const maxAge = Math.floor(EXPIRES_IN / 1000);
    res.setHeader("Set-Cookie", `${COOKIE}=${sessionCookie}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=Lax`);
    return res.status(200).json({ ok: true, uid: decoded.uid, expiresIn: maxAge });
  } catch (error) {
    console.error("Session creation failed:", error && (error.code || error.message));
    return res.status(401).json({ ok: false, error: "Secure session could not be created" });
  }
};
