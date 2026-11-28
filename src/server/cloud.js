import { randomUUID } from "node:crypto";
import { createMenu, parseDate, validateMenu } from "../domain/menu.js";

const fail = (status, message) => Object.assign(new Error(message), { status });
export function identity(username) {
  if (typeof username !== "string" || !/^[a-zA-Z0-9_]{3,24}$/.test(username))
    throw fail(
      400,
      "用户名需为 3–24 位字母、数字或下划线 / Use 3–24 letters, numbers or underscores",
    );
  return `${username.toLowerCase()}@menu-users.invalid`;
}
export function checkPassword(password) {
  if (
    typeof password !== "string" ||
    password.length < 12 ||
    password.length > 128
  )
    throw fail(
      400,
      "密码需为 12–128 个字符 / Password must contain 12–128 characters",
    );
  return password;
}
export function config(env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return null;
  const url = new URL(env.SUPABASE_URL);
  if (
    url.protocol !== "https:" ||
    url.pathname !== "/" ||
    url.username ||
    url.password
  )
    throw fail(503, "云端配置无效 / Invalid cloud configuration");
  const key = env.SUPABASE_PUBLISHABLE_KEY;
  // Privileged keys must never bypass RLS, even if accidentally configured.
  if (key.startsWith("sb_secret_"))
    throw fail(503, "Use a publishable key, not a secret key");
  if (!key.startsWith("sb_publishable_")) {
    let role;
    try {
      role = JSON.parse(Buffer.from(key.split(".")[1], "base64url")).role;
    } catch {}
    if (role !== "anon")
      throw fail(503, "Use a publishable or legacy anon key");
  }
  return { url: url.origin, key };
}
export async function readBody(req) {
  let text;
  if (req.body !== undefined) {
    text = typeof req.body === "string" ? req.body : JSON.stringify(req.body);
  } else {
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 100000) throw fail(413, "Request too large");
      chunks.push(chunk);
    }
    text = Buffer.concat(chunks).toString("utf8");
  }
  if (Buffer.byteLength(text || "") > 100000)
    throw fail(413, "Request too large");
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error();
    return value;
  } catch {
    throw fail(400, "Invalid JSON request");
  }
}
export function checkOrigin(req, env) {
  if (req.headers["sec-fetch-site"] === "cross-site")
    throw fail(403, "Invalid request origin");
  const origin = req.headers.origin;
  const expected =
    env.APP_ORIGIN ||
    (env.VERCEL ? `https://${req.headers.host}` : `http://${req.headers.host}`);
  if (!origin || origin !== new URL(expected).origin)
    throw fail(403, "Invalid request origin");
  if (!(req.headers["content-type"] || "").startsWith("application/json"))
    throw fail(415, "JSON required");
}
function cookies(req) {
  return Object.fromEntries(
    (req.headers.cookie || "").split(";").map((item) => {
      const at = item.indexOf("=");
      return at < 0 ? ["", ""] : [item.slice(0, at).trim(), item.slice(at + 1)];
    }),
  );
}
function setSession(res, session, env) {
  const secure =
    env.VERCEL ||
    env.NODE_ENV === "production" ||
    env.APP_ORIGIN?.startsWith("https:");
  const options = `; Path=/api; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`;
  const age = session ? 60 * 60 * 24 * 7 : 0;
  res.setHeader("Set-Cookie", [
    `menu_access=${session?.access_token || ""}; Max-Age=${age}${options}`,
    `menu_refresh=${session?.refresh_token || ""}; Max-Age=${age}${options}`,
  ]);
}
function publicUser(user) {
  return { id: user.id, username: user.email?.split("@")[0] || "user" };
}
export function createCloudHandler({
  env = process.env,
  fetcher = fetch,
} = {}) {
  return async function handler(req, res) {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    const send = (status, value) => {
      res.statusCode = status;
      res.end(JSON.stringify(value));
    };
    try {
      const url = new URL(req.url, "http://localhost");
      const action = url.searchParams.get("action") || "session";
      if (!["GET", "POST"].includes(req.method))
        throw fail(405, "Method not allowed");
      if (req.method === "POST") checkOrigin(req, env);
      const cfg = config(env);
      if (!cfg) {
        if (action === "session" && req.method === "GET")
          return send(200, { enabled: false, user: null });
        throw fail(
          503,
          "云端尚未配置 / Cloud account service is not configured",
        );
      }
      async function upstream(
        route,
        { method = "GET", body, token, prefer } = {},
      ) {
        const response = await fetcher(cfg.url + route, {
          method,
          headers: {
            apikey: cfg.key,
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            "Content-Type": "application/json",
            ...(prefer ? { Prefer: prefer } : {}),
          },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
          signal: AbortSignal.timeout(15000),
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          const error = fail(response.status, "Cloud request failed");
          error.upstream = true;
          error.code = data?.code;
          throw error;
        }
        return data;
      }
      const auth = (route, options) => upstream(`/auth/v1/${route}`, options);
      const input = req.method === "POST" ? await readBody(req) : {};
      if (["login", "signup"].includes(action) && req.method === "POST") {
        const email = identity(input.username);
        const password = checkPassword(input.password);
        let result;
        try {
          result = await auth(
            action === "login" ? "token?grant_type=password" : "signup",
            {
              method: "POST",
              body: { email, password },
            },
          );
        } catch (error) {
          if (error.status === 429)
            throw fail(
              429,
              "尝试过于频繁，请稍后重试 / Too many attempts; try again later",
            );
          if (error.status >= 500 || !error.upstream) throw error;
          throw fail(
            400,
            action === "login"
              ? "用户名或密码不正确 / Incorrect username or password"
              : "无法注册，请换一个用户名或稍后重试 / Unable to sign up; try another username or try later",
          );
        }
        if (!result?.access_token || !result?.refresh_token)
          throw fail(
            503,
            "请管理员关闭 Supabase 邮箱确认 / Owner must disable Supabase email confirmation",
          );
        setSession(res, result, env);
        return send(200, { enabled: true, user: publicUser(result.user) });
      }
      let { menu_access: token, menu_refresh: refresh } = cookies(req);
      let user = null;
      if (token) {
        try {
          user = await auth("user", { token });
        } catch (error) {
          if (![401, 403].includes(error.status)) throw error;
        }
      }
      if (!user && refresh) {
        try {
          const session = await auth("token?grant_type=refresh_token", {
            method: "POST",
            body: { refresh_token: refresh },
          });
          token = session.access_token;
          user = await auth("user", { token });
          setSession(res, session, env);
        } catch (error) {
          if (![400, 401, 403].includes(error.status)) throw error;
          setSession(res, null, env);
        }
      }
      if (action === "session" && req.method === "GET")
        return send(200, {
          enabled: true,
          user: user ? publicUser(user) : null,
        });
      if (action === "logout" && req.method === "POST") {
        if (user && req.headers["x-menu-user"] !== user.id)
          throw fail(
            409,
            "账户已在其他页面切换，请重新加载 / Account changed in another tab; reload this page",
          );
        if (user) await auth("logout?scope=local", { method: "POST", token });
        setSession(res, null, env);
        return send(200, { ok: true });
      }
      if (!user) throw fail(401, "请先登录 / Please sign in");
      if (req.headers["x-menu-user"] !== user.id)
        throw fail(
          409,
          "账户已在其他页面切换，请重新加载 / Account changed in another tab; reload this page",
        );
      if (action === "password" && req.method === "POST") {
        checkPassword(input.password);
        try {
          await auth("token?grant_type=password", {
            method: "POST",
            body: {
              email: user.email,
              password: checkPassword(input.currentPassword),
            },
          });
        } catch {
          throw fail(400, "当前密码不正确 / Current password is incorrect");
        }
        await auth("user", {
          method: "PUT",
          token,
          body: { password: input.password },
        });
        await auth("logout?scope=global", { method: "POST", token }).catch(
          () => {},
        );
        setSession(res, null, env);
        return send(200, { ok: true });
      }
      const db = (route, options = {}) =>
        upstream(`/rest/v1/${route}`, { ...options, token });
      const owner = `user_id=eq.${encodeURIComponent(user.id)}`;
      if (action === "shares" && req.method === "GET") {
        return send(200, {
          shares: await db(
            "menu_shares?select=id,owner_id,sender_username,recipient_username,start_date,shared_at&order=shared_at.desc&limit=200",
          ),
        });
      }
      if (action === "share" && req.method === "POST") {
        identity(input.username);
        try {
          parseDate(input.start);
        } catch {
          throw fail(400, "Invalid date");
        }
        try {
          const id = await db("rpc/share_menu", {
            method: "POST",
            body: { week: input.start, username: input.username.toLowerCase() },
          });
          return send(200, { id });
        } catch (error) {
          if (error.code === "P0001")
            throw fail(
              400,
              "请先保存菜单，确认对方用户名且不是自己；最多分享100份 / Save the menu, check the recipient username (not yourself), and keep under 100 shares",
            );
          throw error;
        }
      }
      if (["shared-menu", "unshare"].includes(action)) {
        const id =
          req.method === "POST" ? input.id : url.searchParams.get("id");
        if (
          typeof id !== "string" ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            id,
          )
        )
          throw fail(400, "Invalid share");
        if (action === "shared-menu" && req.method === "GET") {
          const rows = await db(`menu_shares?id=eq.${id}&select=menu`);
          if (!rows.length)
            throw fail(404, "分享已撤回或不存在 / Share unavailable");
          return send(200, rows[0]);
        }
        if (action === "unshare" && req.method === "POST") {
          await db(
            `menu_shares?id=eq.${id}&owner_id=eq.${encodeURIComponent(user.id)}`,
            { method: "DELETE" },
          );
          return send(200, { ok: true });
        }
      }
      if (action === "menus" && req.method === "GET") {
        const rows = await db(
          `menus?${owner}&select=start_date,menu_title,updated_at,revision&order=start_date.desc&limit=200`,
        );
        return send(200, {
          dates: rows.map((row) => row.start_date),
          records: rows,
        });
      }
      if (action === "menu" && req.method === "GET") {
        const date = url.searchParams.get("start");
        try {
          parseDate(date);
        } catch (error) {
          throw fail(400, error.message);
        }
        const rows = await db(
          `menus?${owner}&start_date=eq.${date}&select=menu,revision,updated_at`,
        );
        return send(200, rows[0] || { menu: createMenu(date), revision: null });
      }
      if (action === "save" && req.method === "POST") {
        let menu;
        try {
          menu = validateMenu(input.menu);
        } catch (error) {
          throw fail(400, error.message);
        }
        const revision = input.revision ?? null;
        if (
          revision !== null &&
          (typeof revision !== "string" || !/^[0-9a-f-]{36}$/i.test(revision))
        )
          throw fail(400, "Invalid revision");
        const record = {
          user_id: user.id,
          start_date: menu.startDate,
          menu,
          revision: randomUUID(),
        };
        let rows;
        try {
          rows =
            revision === null
              ? await db("menus", {
                  method: "POST",
                  body: record,
                  prefer: "return=representation",
                })
              : await db(
                  `menus?${owner}&start_date=eq.${menu.startDate}&revision=eq.${revision}`,
                  {
                    method: "PATCH",
                    body: record,
                    prefer: "return=representation",
                  },
                );
        } catch (error) {
          if (error.status === 409)
            throw fail(
              409,
              "菜单已更新，请备份后重新载入 / Menu changed; back up your edits and reload",
            );
          throw error;
        }
        if (!rows?.length)
          throw fail(
            409,
            "菜单已更新，请备份后重新载入 / Menu changed; back up your edits and reload",
          );
        return send(200, rows[0]);
      }
      if (action === "versions" && req.method === "GET") {
        const date = url.searchParams.get("start");
        try {
          parseDate(date);
        } catch (error) {
          throw fail(400, error.message);
        }
        return send(200, {
          versions: await db(
            `menu_versions?${owner}&start_date=eq.${date}&select=revision,menu,saved_at&order=saved_at.desc&limit=20`,
          ),
        });
      }
      throw fail(404, "Not found");
    } catch (error) {
      const known = error.status && !error.upstream;
      send(known ? error.status : 503, {
        error: known
          ? error.message
          : "云端暂时不可用，请稍后重试 / Cloud service unavailable; try again later",
      });
    }
  };
}
export default createCloudHandler();
