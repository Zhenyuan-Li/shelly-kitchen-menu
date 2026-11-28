import test from "node:test";
import assert from "node:assert/strict";
import { authorized, checkHosting } from "../src/server/security.js";
import { createMenu } from "../src/domain/menu.js";
import { renderMenu } from "../src/server/render.js";
import { exportDocx } from "../src/server/export-docx.js";
import { fileURLToPath } from "node:url";

test("production cannot bypass password checks through default loopback host", () => {
  assert.throws(
    () => checkHosting({ NODE_ENV: "production" }, "127.0.0.1"),
    /ADMIN_PASSWORD/,
  );
  assert.throws(
    () => checkHosting({ ADMIN_PASSWORD: "short" }, "0.0.0.0"),
    /ADMIN_PASSWORD/,
  );
  assert.doesNotThrow(() => checkHosting({}, "127.0.0.1"));
  assert.doesNotThrow(() =>
    checkHosting(
      { NODE_ENV: "production", ADMIN_PASSWORD: "a".repeat(24) },
      "127.0.0.1",
    ),
  );
  assert.throws(
    () =>
      checkHosting(
        { VERCEL: "1", ADMIN_PASSWORD: "a".repeat(24), DATA_DIR: "/tmp/menu" },
        "127.0.0.1",
      ),
    /not supported/,
  );
});

test("Basic authentication rejects missing, incorrect and malformed credentials", () => {
  const password = "secret:with:colons";
  const basic = (value) => `Basic ${Buffer.from(value).toString("base64")}`;
  assert.equal(authorized(undefined, password), false);
  assert.equal(authorized(basic("admin:wrong"), password), false);
  assert.equal(authorized(basic("admin:" + password), password), true);
  assert.equal(authorized(basic("password"), "password"), false);
});

test("both preview languages escape user text and preserve dishes", async () => {
  const menu = createMenu("2026-12-05");
  menu.title = "<script>alert(1)</script>";
  menu.days[0].lunch = ['<img src=x onerror="x">'];
  const publicDir = fileURLToPath(new URL("../public", import.meta.url));
  for (const language of ["zh", "en"]) {
    const html = await renderMenu(menu, publicDir, language);
    assert.ok(html.includes(language === "en" ? "Saturday" : "星期六"));
    assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert.ok(!html.includes("<img src=x"));
    const docx = await exportDocx(menu, publicDir, language);
    assert.equal(docx.subarray(0, 2).toString(), "PK");
  }
});

test("static deployment uses browser-safe shared rendering and disables local APIs", async () => {
  const { localServer } = await import("../public/js/runtime.js");
  const { renderMenuHtml } = await import("../public/js/render-menu.js");
  const { validateMenu: browserValidate } =
    await import("../public/js/menu.js");
  const { readFile } = await import("node:fs/promises");
  assert.equal(localServer, false);
  const menu = browserValidate(createMenu("2026-12-05"));
  menu.days[0].lunch = ["番茄炒蛋"];
  const html = renderMenuHtml(menu, { css: "", image: "" }, "en");
  assert.ok(html.includes("Saturday"));
  assert.ok(html.includes("番茄炒蛋"));
  assert.throws(() =>
    browserValidate({ ...menu, startDate: '<img onerror="x">' }),
  );
  const config = JSON.parse(
    await readFile(new URL("../vercel.json", import.meta.url)),
  );
  assert.equal(config.outputDirectory, "public");
  assert.equal(config.framework, null);
  assert.equal(config.buildCommand, "npm test");
  assert.equal(config.installCommand, "npm ci --include=dev");
  // All frontend module dependencies must stay within the static directory.
  const root = new URL("../public/", import.meta.url);
  const seen = new Set();
  async function inspect(url) {
    if (seen.has(url.href)) return;
    seen.add(url.href);
    const source = await readFile(url, "utf8");
    for (const match of source.matchAll(/from\s+["']([^"']+)["']/g)) {
      assert.ok(match[1].startsWith("."), `Non-browser import: ${match[1]}`);
      const dependency = new URL(match[1], url);
      assert.ok(dependency.href.startsWith(root.href));
      await inspect(dependency);
    }
  }
  await inspect(new URL("js/app.js", root));
  await inspect(new URL("js/telemetry.js", root));
});
