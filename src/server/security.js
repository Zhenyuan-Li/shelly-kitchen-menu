import { timingSafeEqual } from "node:crypto";

export function checkHosting(env, host) {
  const hosted =
    env.NODE_ENV === "production" ||
    Boolean(env.VERCEL) ||
    !["127.0.0.1", "localhost", "::1"].includes(host);
  if (hosted && (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.trim().length < 20))
    throw new Error(
      "Hosted deployments require ADMIN_PASSWORD with at least 20 non-padding characters.",
    );
  if (env.VERCEL)
    throw new Error(
      "Running the local server on Vercel is not supported. Deploy public/ using vercel.json; no backend or database is needed.",
    );
}

export function authorized(header, password) {
  if (!password) return true;
  if (typeof header !== "string" || !header.startsWith("Basic ")) return false;
  const decoded = Buffer.from(header.slice(6), "base64").toString();
  const separator = decoded.indexOf(":");
  if (separator < 0) return false;
  const supplied = Buffer.from(decoded.slice(separator + 1));
  const expected = Buffer.from(password);
  return (
    supplied.length === expected.length && timingSafeEqual(supplied, expected)
  );
}
