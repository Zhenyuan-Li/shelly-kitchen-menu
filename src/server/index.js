import http from "node:http";
import cloudHandler from "./cloud.js";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { authorized, checkHosting } from "./security.js";
import { MenuStore } from "./store.js";
import { validateMenu } from "../domain/menu.js";
import { renderMenu } from "./render.js";
import { exportDocx } from "./export-docx.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const publicDir = path.join(root, "public");
const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || 3000);
const password = process.env.ADMIN_PASSWORD;
if (process.env.CLOUD_MODE !== "1") checkHosting(process.env, host);
const store = new MenuStore(process.env.DATA_DIR || path.join(root, "data"));
await store.init();

function reply(
  response,
  status,
  body,
  type = "application/json; charset=utf-8",
  extra = {},
) {
  response.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy":
      "frame-ancestors 'self'; object-src 'none'; base-uri 'none'",
    ...extra,
  });
  response.end(
    typeof body === "object" && !Buffer.isBuffer(body)
      ? JSON.stringify(body)
      : body,
  );
}
async function body(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 100000) {
      const error = new Error("菜单内容过大");
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error("请求格式无效");
  }
}
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon",
};
const server = http.createServer(async (request, response) => {
  try {
    if (
      process.env.CLOUD_MODE === "1" &&
      request.url.split("?")[0] === "/api/cloud"
    )
      return cloudHandler(request, response);
    if (
      process.env.CLOUD_MODE !== "1" &&
      !authorized(request.headers.authorization, password)
    )
      return reply(
        response,
        401,
        "请输入管理密码",
        "text/plain; charset=utf-8",
        { "WWW-Authenticate": 'Basic realm="Menu Studio", charset="UTF-8"' },
      );
    const url = new URL(request.url, "http://localhost");
    if (request.method === "GET" && url.pathname === "/js/runtime.js")
      return reply(
        response,
        200,
        `export const localServer = ${process.env.CLOUD_MODE !== "1"};`,
        "text/javascript; charset=utf-8",
      );
    if (process.env.CLOUD_MODE === "1" && url.pathname.startsWith("/api/"))
      return reply(response, 404, { error: "Not found" });
    if (["POST", "PUT"].includes(request.method)) {
      if (request.headers["sec-fetch-site"] === "cross-site")
        return reply(response, 403, { error: "请求来源不匹配" });
      if (
        request.headers.origin &&
        new URL(request.headers.origin).host !== request.headers.host
      )
        return reply(response, 403, { error: "请求来源不匹配" });
      if (
        !(request.headers["content-type"] || "").startsWith("application/json")
      )
        return reply(response, 415, { error: "需要 JSON 内容" });
    }
    if (request.method === "GET" && url.pathname === "/api/menus")
      return reply(response, 200, { dates: await store.list() });
    if (request.method === "GET" && url.pathname === "/api/menu")
      return reply(
        response,
        200,
        await store.get(url.searchParams.get("start")),
      );
    if (request.method === "PUT" && url.pathname === "/api/menu") {
      const input = await body(request);
      return reply(
        response,
        200,
        await store.save(input.menu, input.revision ?? null),
      );
    }
    if (request.method === "POST" && url.pathname === "/api/preview") {
      const menu = validateMenu(await body(request));
      return reply(
        response,
        200,
        await renderMenu(menu, publicDir, url.searchParams.get("lang")),
        "text/html; charset=utf-8",
      );
    }
    if (request.method === "POST" && url.pathname === "/api/export/docx") {
      const menu = validateMenu(await body(request));
      return reply(
        response,
        200,
        await exportDocx(menu, publicDir, url.searchParams.get("lang")),
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        {
          "Content-Disposition": `attachment; filename="menu-${menu.startDate}.docx"`,
        },
      );
    }
    if (request.method === "GET" && url.pathname === "/api/health")
      return reply(response, 200, { status: "ok" });
    if (request.method !== "GET" || url.pathname.startsWith("/api/"))
      return reply(response, 404, { error: "页面不存在" });
    const relative = decodeURIComponent(
      url.pathname === "/" ? "/index.html" : url.pathname,
    );
    const file = path.resolve(publicDir, "." + relative);
    if (!file.startsWith(publicDir + path.sep))
      return reply(response, 404, { error: "页面不存在" });
    try {
      return reply(
        response,
        200,
        await readFile(file),
        mime[path.extname(file)] || "application/octet-stream",
      );
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "EISDIR")
        return reply(response, 404, { error: "页面不存在" });
      throw error;
    }
  } catch (error) {
    console.error(error.message);
    const internal = Boolean(error.code) || error instanceof TypeError;
    reply(response, internal ? 500 : error.status || 400, {
      error: internal
        ? "服务暂时不可用，请稍后重试"
        : error.message || "操作失败",
    });
  }
});
server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(
      `Port ${port} is already in use. If Menu Studio is running, open http://${host}:${port}.\nStop the existing server with Ctrl+C, or choose another port: PORT=${port + 1} npm start`,
    );
  } else {
    console.error(`Unable to start Menu Studio: ${error.message}`);
  }
  process.exitCode = 1;
});

server.listen(port, host, () =>
  console.log(`Menu Studio: http://${host}:${port}\nData: ${store.root}`),
);
