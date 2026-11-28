import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createMenu, parseDate, validateMenu } from "../domain/menu.js";

export class MenuStore {
  constructor(root) {
    this.root = root;
    this.queue = Promise.resolve();
  }
  async init() {
    await mkdir(path.join(this.root, "menus"), { recursive: true });
  }
  file(date) {
    parseDate(date);
    return path.join(this.root, "menus", `${date}.json`);
  }
  async get(date) {
    try {
      return JSON.parse(await readFile(this.file(date), "utf8"));
    } catch (error) {
      if (error.code === "ENOENT")
        return { menu: createMenu(date), revision: null };
      throw error;
    }
  }
  async list() {
    const names = await readdir(path.join(this.root, "menus"));
    return names
      .filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/.test(name))
      .map((name) => name.slice(0, 10))
      .sort()
      .reverse();
  }
  save(input, revision) {
    const operation = this.queue.then(async () => {
      const menu = validateMenu(input);
      const previous = await this.get(menu.startDate);
      if (previous.revision !== revision) {
        const error = new Error(
          "这周的菜单已在其他页面修改，请先备份当前内容，再重新加载。",
        );
        error.status = 409;
        throw error;
      }
      if (previous.revision) {
        const folder = path.join(this.root, "backups");
        await mkdir(folder, { recursive: true });
        await writeFile(
          path.join(folder, `${menu.startDate}-${previous.revision}.json`),
          JSON.stringify(previous, null, 2),
        );
      }
      const record = {
        menu,
        revision: randomUUID(),
        updatedAt: new Date().toISOString(),
      };
      const temporary = `${this.file(menu.startDate)}.${record.revision}.tmp`;
      await writeFile(temporary, JSON.stringify(record, null, 2) + "\n");
      await rename(temporary, this.file(menu.startDate));
      return record;
    });
    this.queue = operation.catch(() => {});
    return operation;
  }
}
