import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createMenu } from "../src/domain/menu.js";

test("Postgres policies isolate accounts and archive only the last 20 versions", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
      grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;`);
    await db.exec(
      await readFile(
        new URL("../supabase/schema.sql", import.meta.url),
        "utf8",
      ),
    );
    const alice = "11111111-1111-1111-1111-111111111111";
    const bob = "22222222-2222-2222-2222-222222222222";
    await db.query("insert into auth.users values ($1),($2)", [alice, bob]);
    const asUser = async (id) => {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
        id,
      ]);
      await db.exec("set role authenticated");
    };
    await asUser(alice);
    const menu = createMenu("2026-12-05");
    await db.query("insert into public.menus(start_date,menu) values($1,$2)", [
      menu.startDate,
      JSON.stringify(menu),
    ]);
    await assert.rejects(
      db.query(
        "insert into public.menus(user_id,start_date,menu) values($1,$2,$3)",
        [bob, menu.startDate, JSON.stringify(menu)],
      ),
    );
    for (let i = 0; i < 22; i++) {
      menu.title = `Menu ${i}`;
      await db.query("update public.menus set menu=$1 where start_date=$2", [
        JSON.stringify(menu),
        menu.startDate,
      ]);
    }
    assert.equal(
      (await db.query("select * from public.menu_versions")).rows.length,
      20,
    );
    await assert.rejects(db.query("update public.menus set user_id=$1", [bob]));
    await assert.rejects(
      db.query("update public.menus set menu=$1", [JSON.stringify({})]),
    );
    await assert.rejects(db.query("delete from public.menu_versions"));
    await asUser(bob);
    assert.equal((await db.query("select * from public.menus")).rows.length, 0);
    assert.equal(
      (await db.query("select * from public.menu_versions")).rows.length,
      0,
    );
    assert.equal(
      (
        await db.query(
          "update public.menus set menu=menu where user_id=$1 returning *",
          [alice],
        )
      ).rows.length,
      0,
    );
    await db.query("insert into public.menus(start_date,menu) values($1,$2)", [
      menu.startDate,
      JSON.stringify(menu),
    ]);
    assert.equal((await db.query("select * from public.menus")).rows.length, 1);
    await db.exec("reset role; set role anon");
    await assert.rejects(db.query("select * from public.menus"));
  } finally {
    await db.close();
  }
});
