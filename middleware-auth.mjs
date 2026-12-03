import { importX509, jwtVerify } from "jose";

const PROJECT_ID = "sscprepx";
const CERTS_URL = "https://www.googleapis.com/identitytoolkit/v3/relyingparty/publicKeys";
const MAX_SESSION_AGE_SECONDS = 5 * 24 * 60 * 60;

let cachedCertificates = null;
let certificatesExpireAt = 0;
let certificatesPromise = null;

function decodeJsonPart(part) {
  const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(padded), c => c.charCodeAt(0))));
}

async function getCertificates(forceRefresh = false) {
  if (!forceRefresh && cachedCertificates && Date.now() < certificatesExpireAt) {
    return cachedCertificates;
  }
  if (certificatesPromise) return certificatesPromise;

  certificatesPromise = (async () => {
    const response = await fetch(CERTS_URL, { cache: "no-store" });
    if (!response.ok) throw new Error("Firebase signing keys unavailable");
    const data = await response.json();
    if (!data || typeof data !== "object" || !Object.keys(data).length) {
      throw new Error("Firebase signing keys invalid");
    }
    const cacheControl = response.headers.get("cache-control") || "";
    const match = cacheControl.match(/max-age=(\d+)/i);
    const maxAge = match ? Math.max(60, Number(match[1])) : 3600;
    cachedCertificates = data;
    certificatesExpireAt = Date.now() + maxAge * 1000;
    return cachedCertificates;
  })();

  try {
    return await certificatesPromise;
  } finally {
    certificatesPromise = null;
  }
}

export async function verifyFirebaseSessionCookie(token) {
  if (typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;

  try {
    const header = decodeJsonPart(parts[0]);
    if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) return false;

    let certificates = await getCertificates(false);
    let certificate = certificates[header.kid];
    if (!certificate) {
      certificates = await getCertificates(true);
      certificate = certificates[header.kid];
    }
    if (typeof certificate !== "string" || !certificate.includes("BEGIN CERTIFICATE")) return false;

    const publicKey = await importX509(certificate, "RS256");
    const verified = await jwtVerify(token, publicKey, {
      issuer: `https://session.firebase.google.com/${PROJECT_ID}`,
      audience: PROJECT_ID,
      algorithms: ["RS256"],
      clockTolerance: 5
    });

    const claims = verified.payload;
    const now = Math.floor(Date.now() / 1000);
    if (typeof claims.sub !== "string" || !claims.sub) return false;
    if (typeof claims.exp !== "number" || claims.exp <= now) return false;
    if (typeof claims.iat !== "number" || claims.iat > now + 60 || now - claims.iat > MAX_SESSION_AGE_SECONDS + 60) return false;
    if (typeof claims.auth_time !== "number" || claims.auth_time > now + 60) return false;
    if (claims.firebase && claims.firebase.sign_in_provider === "anonymous") return false;
    return true;
  } catch (_) {
    return false;
  }
}
