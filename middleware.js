// SSC PrepX best-effort anti-scraping middleware for Vercel.
// Known automated clients receive a warning page for HTML documents.
// This is a deterrent only; User-Agent values can be spoofed.

import { next } from "@vercel/functions";

const BOT_UA = /bot|crawler|spider|scraper|archive|wget|curl|python-requests|python-urllib|httpx|scrapy|go-http-client|node-fetch|axios|libwww|java\/|gptbot|ccbot|claudebot|bytespider|facebookexternalhit|ahrefsbot|semrushbot|mj12bot|dotbot|petalbot|bingbot|googlebot|yandexbot|baiduspider/i;

const WARNING_HTML = `<!doctype html>
<html lang="hi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="robots" content="noindex,nofollow,noarchive">
  <title>SSC PrepX</title>
  <style>
    *{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;
    padding:24px;background:#0e0b1f;color:#fff;font-family:Arial,sans-serif}
    main{max-width:520px;text-align:center;padding:34px 26px;border:1px solid #ffffff22;
    border-radius:20px;background:#17132b;box-shadow:0 18px 60px #0008}
    h1{font-size:clamp(21px,5vw,30px);margin:0 0 12px;color:#ffb347}
    p{font-size:16px;line-height:1.7;color:#e8e3f5;margin:0}
  </style>
</head>
<body><main><h1>SSC PrepX</h1>
<p>Content abhi available nahi hai. Official site se kholein.</p>
</main></body></html>`;

export default function middleware(request) {
  try {
    const url = new URL(request.url);
    const path = url.pathname.toLowerCase();

    // Login and API requests must continue normally.
    if (path === "/ssc-prepx-login.html" || path.startsWith("/api/")) {
      return next();
    }

    const isHtmlDocument =
      path === "/" || path.endsWith(".html") || path.endsWith(".htm");

    if (!isHtmlDocument) return next();

    const userAgent = request.headers.get("user-agent") || "";
    if (BOT_UA.test(userAgent) || !userAgent.trim()) {
      return new Response(WARNING_HTML, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store, no-cache, must-revalidate",
          "x-robots-tag": "noindex, nofollow, noarchive",
          "vary": "user-agent"
        }
      });
    }

    // Critical: pass normal browser requests to the website.
    return next();
  } catch (error) {
    // Never let an unexpected middleware error take down the whole site.
    console.error("SSC PrepX middleware error:", error);
    return next();
  }
}

export const config = {
  matcher: ["/:path*"]
};
