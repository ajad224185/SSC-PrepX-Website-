import { next } from "@vercel/functions";

const COOKIE = "__Host-sscprepx_session";
const BOT_UA = /bot|crawler|spider|scraper|archive|wget|curl|python-requests|python-urllib|httpx|scrapy|go-http-client|node-fetch|axios|libwww|java\/|gptbot|ccbot|claudebot|bytespider|facebookexternalhit|ahrefsbot|semrushbot|mj12bot|dotbot|petalbot|bingbot|googlebot|yandexbot|baiduspider/i;

const WARNING_HTML = `<!doctype html>
<html lang="hi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive"><title>SSC PrepX</title>
<style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#0e0b1f;color:#fff;font-family:Arial,sans-serif}main{max-width:520px;text-align:center;padding:34px 26px;border:1px solid #ffffff22;border-radius:20px;background:#17132b;box-shadow:0 18px 60px #0008}h1{font-size:clamp(21px,5vw,30px);margin:0 0 12px;color:#ffb347}p{font-size:16px;line-height:1.7;color:#e8e3f5;margin:0}</style>
</head><body><main><h1>SSC PrepX</h1><p>Content abhi available nahi hai. Official site se kholein.</p></main></body></html>`;

function isProtectedPath(path) {
  const p = path.toLowerCase();
  return p === "/" || p === "/index.html" || p === "/fiesta-hub.html" || p === "/tools.html" ||
    p.startsWith("/course-html/") || p.startsWith("/mock-tests/");
}

function getCookie(request, name) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return "";
}

function clearSessionCookie() {
  return `${COOKIE}=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; HttpOnly; Secure; SameSite=Lax`;
}

export default async function middleware(request) {
  const url = new URL(request.url);
  const path = url.pathname;

  // Login page and APIs must stay reachable without the protected-site cookie.
  if (path === "/ssc-prepx-login.html" || path.startsWith("/api/")) return next();
  if (!isProtectedPath(path)) return next();

  const userAgent = request.headers.get("user-agent") || "";
  if (BOT_UA.test(userAgent) || !userAgent.trim()) {
    return new Response(WARNING_HTML, {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store, no-cache, must-revalidate",
        "x-robots-tag": "noindex, nofollow, noarchive",
        "vary": "user-agent, cookie"
      }
    });
  }

  const cookie = getCookie(request, COOKIE);

  if (cookie) {
    try {
      const { verifyFirebaseSessionCookie } = await import("./middleware-auth.mjs");
      if (await verifyFirebaseSessionCookie(cookie)) return next();
    } catch (error) {
      console.error("SSC PrepX session verification failed:", error);
    }
  }

  const login = new URL("/ssc-prepx-login.html", url.origin);
  login.searchParams.set("returnTo", path + url.search);

  const headers = new Headers({
    "location": login.toString(),
    "cache-control": "no-store, no-cache, must-revalidate",
    "vary": "cookie, user-agent"
  });

  if (cookie) headers.set("set-cookie", clearSessionCookie());

  return new Response(null, { status: 302, headers });
}

export const config = { matcher: ["/:path*"] };

