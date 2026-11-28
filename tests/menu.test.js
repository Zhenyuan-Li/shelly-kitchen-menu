import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createMenu, validateMenu, addDays } from "../src/domain/menu.js";
import { MenuStore } from "../src/server/store.js";
import { escapeHtml } from "../src/server/render.js";

test("week dates cross month and year without timezone drift", () => {
  assert.equal(addDays("2026-12-28", 6), "2027-01-03");
  assert.equal(createMenu("2028-02-26").days[3].date, "2028-02-29");
  assert.throws(() => createMenu("2026-02-29"));
  assert.throws(() => createMenu("../secrets"));
});
test("validation preserves meals and rejects mismatched dates and excessive input", () => {
  const menu = createMenu("2026-12-05");
  menu.days[0].lunch = [" 茄子饭 ", ""];
  assert.deepEqual(validateMenu(menu).days[0].lunch, ["茄子饭"]);
  menu.days[1].date = "2026-12-09";
  assert.throws(() => validateMenu(menu));
  menu.days[1].date = "2026-12-06";
  menu.days[0].lunch = ["a".repeat(81)];
  assert.throws(() => validateMenu(menu));
});
test("atomic saves survive reload and reject stale concurrent writes", async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), "menu-test-"));
  try {
    const store = new MenuStore(folder);
    await store.init();
    const menu = createMenu("2026-12-05");
    const first = await store.save(menu, null);
    menu.days[0].lunch = ["米饭"];
    const results = await Promise.allSettled([
      store.save(menu, first.revision),
      store.save(menu, first.revision),
    ]);
    assert.equal(
      results.filter((result) => result.status === "fulfilled").length,
      1,
    );
    assert.equal(
      results.find((result) => result.status === "rejected").reason.status,
      409,
    );
    assert.deepEqual(
      (await new MenuStore(folder).get(menu.startDate)).menu.days[0].lunch,
      ["米饭"],
    );
    assert.deepEqual(await store.list(), ["2026-12-05"]);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
test("menu text cannot inject preview markup", () => {
  assert.equal(
    escapeHtml('<img onerror="x">'),
    "&lt;img onerror=&quot;x&quot;&gt;",
  );
});
