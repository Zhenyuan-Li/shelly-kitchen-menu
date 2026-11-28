import test from "node:test";
import assert from "node:assert/strict";
import {
  createCloudHandler,
  identity,
  checkPassword,
  config,
} from "../src/server/cloud.js";
import { createMenu } from "../src/domain/menu.js";
const env = {
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  APP_ORIGIN: "https://menu.example",
  VERCEL: "1",
};
const user = {
  id: "11111111-1111-1111-1111-111111111111",
  email: "alice@menu-users.invalid",
};
function mockResponse(status, value) {
  return { ok: status < 400, status, json: async () => value };
}
async function call(
  handler,
  action,
  { method = "GET", body, cookie, origin = env.APP_ORIGIN, params = "" } = {},
) {
  let output;
  const headers = {};
  const res = {
    setHeader(name, value) {
      headers[name] = value;
    },
    end(value) {
      output = JSON.parse(value);
    },
  };
  const req = {
    url: `/api/cloud?action=${action}${params}`,
    method,
    body,
    headers: {
      host: "menu.example",
      "x-menu-user": user.id,
      origin,
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
  };
  await handler(req, res);
  return { status: res.statusCode, body: output, headers };
}
test("username normalization, password bounds and privileged key rejection", () => {
  assert.equal(identity("Alice_1"), "alice_1@menu-users.invalid");
  for (const bad of [
    "a",
    "alice@example.com",
    "../admin",
    "a b",
    "a".repeat(25),
  ])
    assert.throws(() => identity(bad));
  assert.throws(() => checkPassword("short"));
  assert.throws(() =>
    config({ ...env, SUPABASE_PUBLISHABLE_KEY: "sb_secret_bad" }),
  );
  const adminKey = `e30.${Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url")}.x`;
  assert.throws(() => config({ ...env, SUPABASE_PUBLISHABLE_KEY: adminKey }));
});
test("anonymous, cross-origin, malformed and oversized requests cannot write menus", async () => {
  let calls = 0;
  const handler = createCloudHandler({
    env,
    fetcher: async () => {
      calls++;
      throw new Error();
    },
  });
  assert.equal(
    (await call(handler, "save", { method: "POST", body: {} })).status,
    401,
  );
  assert.equal(
    (
      await call(handler, "signup", {
        method: "POST",
        body: {},
        origin: "https://evil.example",
      })
    ).status,
    403,
  );
  assert.equal(
    (await call(handler, "signup", { method: "POST", body: {}, origin: "" }))
      .status,
    403,
  );
  assert.equal(
    (await call(handler, "signup", { method: "POST", body: "not json" }))
      .status,
    400,
  );
  assert.equal(
    (
      await call(handler, "signup", {
        method: "POST",
        body: { data: "x".repeat(100001) },
      })
    ).status,
    413,
  );
  assert.equal(calls, 0);
});
test("login keeps tokens in secure HttpOnly cookies, not response JSON", async () => {
  const handler = createCloudHandler({
    env,
    fetcher: async (url, options) => {
      assert.ok(url.endsWith("/token?grant_type=password"));
      assert.equal(JSON.parse(options.body).email, "alice@menu-users.invalid");
      return mockResponse(200, {
        access_token: "access-secret",
        refresh_token: "refresh-secret",
        user,
      });
    },
  });
  const result = await call(handler, "login", {
    method: "POST",
    body: { username: "Alice", password: "a-long-password" },
  });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.user, { id: user.id, username: "alice" });
  assert.ok(!JSON.stringify(result.body).includes("secret"));
  for (const cookie of result.headers["Set-Cookie"])
    assert.match(cookie, /HttpOnly; SameSite=Strict; Secure/);
  assert.equal(result.headers["Cache-Control"], "private, no-store");
});
test("expired access is refreshed and verified before using owner-scoped queries", async () => {
  const calls = [];
  const handler = createCloudHandler({
    env,
    fetcher: async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith("/user"))
        return options.headers.Authorization === "Bearer expired"
          ? mockResponse(401, {})
          : mockResponse(200, user);
      if (url.includes("grant_type=refresh_token"))
        return mockResponse(200, {
          access_token: "fresh",
          refresh_token: "rotated",
        });
      assert.match(url, new RegExp(`user_id=eq.${user.id}`));
      assert.equal(options.headers.Authorization, "Bearer fresh");
      return mockResponse(200, []);
    },
  });
  const result = await call(handler, "menus", {
    cookie: "menu_access=expired; menu_refresh=old",
  });
  assert.equal(result.status, 200);
  assert.equal(calls.length, 4);
  assert.match(result.headers["Set-Cookie"][1], /rotated/);
});
test("save ignores supplied owner and rejects stale revisions without overwriting", async () => {
  const handler = createCloudHandler({
    env,
    fetcher: async (url, options) => {
      if (url.endsWith("/user")) return mockResponse(200, user);
      assert.equal(JSON.parse(options.body).user_id, user.id);
      assert.match(url, /revision=eq.22222222/);
      return mockResponse(200, []);
    },
  });
  const result = await call(handler, "save", {
    method: "POST",
    cookie: "menu_access=valid",
    body: {
      menu: createMenu("2026-12-05"),
      revision: "22222222-2222-2222-2222-222222222222",
      user_id: "someone-else",
    },
  });
  assert.equal(result.status, 409);
});
test("unconfigured cloud degrades to guest mode, upstream errors never disclose secrets", async () => {
  assert.deepEqual(
    (await call(createCloudHandler({ env: {} }), "session")).body,
    { enabled: false, user: null },
  );
  const handler = createCloudHandler({
    env,
    fetcher: async () => {
      throw new Error("database password secret");
    },
  });
  const result = await call(handler, "session", {
    cookie: "menu_access=valid",
  });
  assert.equal(result.status, 503);
  assert.ok(!JSON.stringify(result.body).includes("secret"));
});

test("stale tabs cannot read or save under a switched cookie account", async () => {
  let dbCalls = 0;
  const handler = createCloudHandler({
    env,
    fetcher: async (url) => {
      if (url.endsWith("/user"))
        return mockResponse(200, {
          ...user,
          id: "22222222-2222-2222-2222-222222222222",
        });
      dbCalls++;
      return mockResponse(200, []);
    },
  });
  const result = await call(handler, "save", {
    method: "POST",
    cookie: "menu_access=other-user",
    body: { menu: createMenu("2026-12-05"), revision: null },
  });
  assert.equal(result.status, 409);
  assert.equal(dbCalls, 0);
});

test("password changes require correct current password before updating", async () => {
  let updates = 0;
  const handler = createCloudHandler({
    env,
    fetcher: async (url, options) => {
      if (url.endsWith("/user") && options.method === "GET")
        return mockResponse(200, user);
      if (url.includes("grant_type=password")) return mockResponse(400, {});
      updates++;
      return mockResponse(200, {});
    },
  });
  const result = await call(handler, "password", {
    method: "POST",
    cookie: "menu_access=valid",
    body: {
      currentPassword: "incorrect-password",
      password: "new-password-long",
    },
  });
  assert.equal(result.status, 400);
  assert.equal(updates, 0);
});

test("sign-up maps username and requires Supabase confirmation to be disabled", async () => {
  const handler = createCloudHandler({
    env,
    fetcher: async (url, options) => {
      assert.ok(url.endsWith("/signup"));
      assert.deepEqual(JSON.parse(options.body), {
        email: "new_user@menu-users.invalid",
        password: "a-long-password",
      });
      return mockResponse(200, { user });
    },
  });
  const result = await call(handler, "signup", {
    method: "POST",
    body: { username: "New_User", password: "a-long-password" },
  });
  assert.equal(result.status, 503);
  assert.equal(result.headers["Set-Cookie"], undefined);
});

test("sharing API requires login, forwards user token and scopes revocation", async () => {
  const requests = [];
  const handler = createCloudHandler({
    env,
    fetcher: async (url, options) => {
      if (url.endsWith("/auth/v1/user")) return mockResponse(200, user);
      requests.push({ url, options });
      return mockResponse(
        200,
        url.includes("/rpc/") ? "22222222-2222-2222-2222-222222222222" : [],
      );
    },
  });
  assert.equal((await call(handler, "shares")).status, 401);
  const auth = { cookie: "menu_access=test-token" };
  assert.equal(
    (
      await call(handler, "share", {
        ...auth,
        method: "POST",
        body: { start: "2026-12-05", username: "BoB", owner_id: "spoof" },
      })
    ).status,
    200,
  );
  assert.deepEqual(JSON.parse(requests[0].options.body), {
    week: "2026-12-05",
    username: "bob",
  });
  assert.equal(requests[0].options.headers.Authorization, "Bearer test-token");
  assert.equal(
    (
      await call(handler, "shared-menu", {
        ...auth,
        params: "&id=bad&owner_id=spoof",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call(handler, "shared-menu", {
        ...auth,
        params: "&id=22222222-2222-2222-2222-222222222222",
      })
    ).status,
    404,
  );
  await call(handler, "unshare", {
    ...auth,
    method: "POST",
    body: { id: "22222222-2222-2222-2222-222222222222" },
  });
  assert.ok(requests.at(-1).url.includes("owner_id=eq." + user.id));
  assert.equal(requests.at(-1).options.method, "DELETE");
});
