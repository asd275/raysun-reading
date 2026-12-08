"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const ROOT = "C:\\dev\\raysun\\frontend";
const PORT = Number(process.env.PORT || 80);
const HOST = "0.0.0.0";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".ico": "image/x-icon"
};

function send(res, code, body, headers) {
  res.writeHead(code, Object.assign({
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin"
  }, headers || {}));
  res.end(body);
}

const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent((req.url || "/").split("?")[0]);

  // 无扩展名且不是已知文件 -> 交给 index.html（客户端路由）
  let filePath = path.join(ROOT, urlPath);
  if (urlPath === "/" ) filePath = path.join(ROOT, "index.html");

  fs.stat(filePath, (err, st) => {
    if (!err && st.isFile()) {
      const ext = path.extname(filePath).toLowerCase();
      const headers = { "Content-Type": MIME[ext] || "application/octet-stream" };
      if (ext === ".html" || path.basename(filePath) === "v.txt") {
        headers["Cache-Control"] = "no-store, no-cache, must-revalidate";
      } else {
        headers["Cache-Control"] = "public, max-age=2592000";
      }
      const accept = String(req.headers["accept-encoding"] || "");
      const compressible = /\.(html|css|js|json|svg|txt)$/i.test(filePath);
      if (compressible && /\bgzip\b/.test(accept)) {
        headers["Content-Encoding"] = "gzip";
        headers["Vary"] = "Accept-Encoding";
        res.writeHead(200, headers);
        fs.createReadStream(filePath).pipe(zlib.createGzip({ level: 6 })).pipe(res);
        return;
      }
      res.writeHead(200, headers);
      fs.createReadStream(filePath).pipe(res);
      return;
    }
    // 回退到 index.html
    const indexFile = path.join(ROOT, "index.html");
    fs.readFile(indexFile, (e2, buf) => {
      if (e2) { send(res, 404, "Not Found"); return; }
      send(res, 200, buf, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    });
  });
});

server.listen(PORT, HOST, () => {
  console.log("Raysun static server on http://" + HOST + ":" + PORT + " -> " + ROOT);
});
