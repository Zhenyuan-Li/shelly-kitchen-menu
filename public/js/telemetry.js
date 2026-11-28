import { localServer } from "./runtime.js";

// Keep local editing and static localhost previews out of production metrics.
const hostname = window.location.hostname;
const localHost =
  hostname === "localhost" ||
  hostname.endsWith(".localhost") ||
  hostname === "[::1]" ||
  hostname.startsWith("127.");

if (!localServer && !localHost && window.location.protocol === "https:") {
  window.va =
    window.va ||
    function (...args) {
      (window.vaq = window.vaq || []).push(args);
    };
  window.si =
    window.si ||
    function (...args) {
      (window.siq = window.siq || []).push(args);
    };

  // Only page views and performance metrics; never send menu fields or dishes.
  for (const src of [
    "/_vercel/insights/script.js",
    "/_vercel/speed-insights/script.js",
  ]) {
    const script = document.createElement("script");
    script.src = src;
    script.defer = true;
    document.head.appendChild(script);
  }
}
