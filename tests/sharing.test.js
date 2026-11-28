import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createMenu } from "../src/domain/menu.js";

test("sharing snapshots are private, read-only, revocable and independently copyable", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated;
      create schema auth; create table auth.users(id uuid primary key, email text);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema auth to authenticated;`);
    for (const file of ["schema.sql", "sharing.sql", "sharing.sql"])
      await db.exec(
        await readFile(new URL("../supabase/" + file, import.meta.url), "utf8"),
      );
    const alice = "11111111-1111-1111-1111-111111111111";
    const bob = "22222222-2222-2222-2222-222222222222";
    const eve = "33333333-3333-3333-3333-333333333333";
    await db.query(
      "insert into auth.users values ($1,'alice@menu-users.invalid'),($2,'bob@menu-users.invalid'),($3,'eve@menu-users.invalid')",
      [alice, bob, eve],
    );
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
      db.query("select public.share_menu($1,'nobody')", [menu.startDate]),
    );
    await assert.rejects(
      db.query("select public.share_menu($1,'alice')", [menu.startDate]),
    );
    const id = (
      await db.query("select public.share_menu($1,'BoB') as id", [
        menu.startDate,
      ])
    ).rows[0].id;
    menu.title = "Changed original";
    await db.query("update public.menus set menu=$1", [JSON.stringify(menu)]);
    await asUser(bob);
    const shared = (await db.query("select * from public.menu_shares")).rows[0];
    assert.equal(shared.sender_username, "alice");
    assert.notEqual(shared.menu.title, menu.title);
    assert.equal((await db.query("select * from public.menus")).rows.length, 0);
    assert.equal(
      (await db.query("select * from public.menu_versions")).rows.length,
      0,
    );
    await assert.rejects(
      db.query("update public.menu_shares set sender_username='bob'"),
    );
    await assert.rejects(
      db.query(
        "insert into public.menu_shares select * from public.menu_shares",
      ),
    );
    assert.equal(
      (await db.query("delete from public.menu_shares returning id")).rows
        .length,
      0,
    );
    await db.query("insert into public.menus(start_date,menu) values($1,$2)", [
      shared.start_date,
      JSON.stringify(shared.menu),
    ]);
    await assert.rejects(
      db.query("select public.share_menu('2026-12-06','eve')"),
    );
    await asUser(eve);
    assert.equal(
      (await db.query("select * from public.menu_shares")).rows.length,
      0,
    );
    assert.equal(
      (await db.query("delete from public.menu_shares returning id")).rows
        .length,
      0,
    );
    await asUser(alice);
    assert.equal(
      (
        await db.query("select public.share_menu($1,'bob') as id", [
          menu.startDate,
        ])
      ).rows[0].id,
      id,
    );
    await db.query("delete from public.menu_shares where id=$1", [id]);
    await asUser(bob);
    assert.equal(
      (await db.query("select * from public.menu_shares")).rows.length,
      0,
    );
    assert.equal((await db.query("select * from public.menus")).rows.length, 1);
    await db.exec("reset role; set role anon");
    await assert.rejects(db.query("select * from public.menu_shares"));
    await assert.rejects(
      db.query("select public.share_menu('2026-12-05','bob')"),
    );
  } finally {
    await db.close();
  }
});
