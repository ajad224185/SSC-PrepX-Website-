/* SSC PrepX — branded alert(): browser ka "xyz.vercel.app says" ki jagah "SSC PrepX" dikhata hai */
(function () {
  if (window.__sscDialog) return;
  window.__sscDialog = true;
  var queue = [], open = false;
  function esc(s) { return String(s == null ? "" : s); }
  function next() {
    if (open || !queue.length) return;
    if (!document.body) { document.addEventListener("DOMContentLoaded", next, { once: true }); return; }
    open = true;
    var msg = queue.shift();
    var ov = document.createElement("div");
    ov.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:24px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif";
    var box = document.createElement("div");
    box.style.cssText = "width:100%;max-width:340px;background:#1b1733;color:#f4f1ff;border:1px solid rgba(255,255,255,.14);border-radius:20px;padding:20px 20px 14px;box-shadow:0 20px 60px rgba(0,0,0,.5)";
    var t = document.createElement("div");
    t.style.cssText = "font-weight:800;font-size:17px;margin-bottom:10px;color:#fb923c";
    t.textContent = "SSC PrepX";
    var m = document.createElement("div");
    m.style.cssText = "font-size:14.5px;line-height:1.5;white-space:pre-wrap;word-break:break-word;opacity:.95;margin-bottom:16px";
    m.textContent = esc(msg);
    var b = document.createElement("button");
    b.type = "button"; b.textContent = "OK";
    b.style.cssText = "display:block;margin-left:auto;border:0;border-radius:12px;padding:9px 26px;font-weight:700;font-size:14px;color:#fff;background:linear-gradient(135deg,#fb923c,#f97316)";
    function close() { ov.remove(); open = false; next(); }
    b.addEventListener("click", close);
    ov.addEventListener("click", function (e) { if (e.target === ov) close(); });
    box.appendChild(t); box.appendChild(m); box.appendChild(b); ov.appendChild(box);
    document.body.appendChild(ov);
  }
  window.alert = function (msg) { queue.push(msg); next(); };
})();
