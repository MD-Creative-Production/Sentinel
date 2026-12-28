import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { handleScan } from "./lib/http.mjs";
import config from "./api/config.js";
const routes = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/index.html": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/styles.css": ["styles.css", "text/css; charset=utf-8"],
};
const server = createServer(async (req,res) => {
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Referrer-Policy","no-referrer");
  res.setHeader("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  try {
    const path = new URL(req.url,"http://localhost").pathname;
    if (path === "/api/scan") return await handleScan(req,res);
    if (path === "/api/config") return config(req,res);
    const file = routes[path];
    if (!file || !["GET","HEAD"].includes(req.method)) { res.statusCode=404; return res.end("Not found"); }
    res.setHeader("Content-Type",file[1]);
    res.end(req.method === "HEAD" ? undefined : await readFile(new URL("./public/" + file[0], import.meta.url)));
  } catch {
    res.statusCode=500; res.end("Internal error");
  }
});
const port=Number(process.env.PORT ?? 3000);
server.listen(port,process.env.HOST ?? "127.0.0.1",()=>console.log(`Sentinel Watchtower is listening on port ${port}`));
