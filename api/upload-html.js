const { db, fail, authUser, body } = require("./_lib");

function json(res, status, payload) {
  return res.status(status).setHeader("Content-Type", "application/json").end(JSON.stringify(payload));
}

function cleanSegment(value, fallback) {
  const s = String(value || "").trim().replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 100);
  return s || fallback;
}

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return json(res, 405, { error: "Method not allowed" });
  }

  try {
    const user = await authUser(req);
    const me = await db.collection("users").doc(user.uid).get();
    if (!me.exists || me.data().role !== "admin" || me.data().isActive === false) {
      throw fail(403, "Active admin access required");
    }

    const b = body(req);
    const courseId = cleanSegment(b.courseId, "course");
    const fileName = String(b.fileName || "index.html").trim();
    const contentBase64 = String(b.contentBase64 || "");

    if (!/^.+\.html?$/i.test(fileName) || fileName.length > 180) throw fail(400, "Sirf valid HTML file upload karein");
    if (!contentBase64 || contentBase64.length > 4_000_000) throw fail(contentBase64 ? 413 : 400, "HTML content missing ya bahut badi hai");
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(contentBase64)) throw fail(400, "Invalid base64 HTML content");

    const owner = process.env.GITHUB_OWNER || "ajad224185";
    const repo = process.env.GITHUB_REPO || "SSC-PrepX-Website-";
    const branch = process.env.GITHUB_BRANCH || "main";
    const githubToken = process.env.GITHUB_TOKEN;
    if (!githubToken) throw fail(500, "GITHUB_TOKEN Vercel Environment Variables me set nahi hai");

    const path = `course-html/${courseId}/index.html`;
    const encodedPath = path.split("/").map(encodeURIComponent).join("/");
    const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`;
    const headers = {
      Authorization: `Bearer ${githubToken}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "SSC-PrepX"
    };

    const old = await fetch(`${base}?ref=${encodeURIComponent(branch)}`, { headers });
    let sha;
    if (old.ok) sha = (await old.json()).sha;
    else if (old.status !== 404) throw fail(502, "GitHub file check failed");

    const putBody = { message: `${sha ? "Update" : "Add"} course HTML: ${courseId}`, content: contentBase64, branch };
    if (sha) putBody.sha = sha;
    const put = await fetch(base, {
      method: "PUT",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(putBody)
    });
    const result = await put.json().catch(() => ({}));
    if (!put.ok) {
      console.error("GitHub upload failed", { status: put.status, message: result.message });
      throw fail(502, "GitHub upload failed");
    }

    const host = String(req.headers.host || "").replace(/[^a-zA-Z0-9.:-]/g, "");
    if (!host) throw fail(500, "Request host unavailable");
    return json(res, 200, {
      ok: true,
      url: `https://${host}/${path}`,
      path,
      commit: result.commit?.sha || ""
    });
  } catch (e) {
    const status = Number(e.status) || 500;
    console.error("upload-html error", e.status ? e.message : e);
    return json(res, status, { error: e.status ? e.message : "Upload failed" });
  }
};
