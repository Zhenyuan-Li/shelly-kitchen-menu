import { readFile } from "node:fs/promises";
import { renderMenuHtml } from "../../public/js/render-menu.js";
export { escapeHtml } from "../../public/js/render-menu.js";

export async function renderMenu(menu, publicDir, language = "zh") {
  const [css, image] = await Promise.all([
    readFile(new URL("../../public/css/menu.css", import.meta.url), "utf8"),
    readFile(`${publicDir}/assets/food-friends.png`),
  ]);
  return renderMenuHtml(
    menu,
    { css, image: image.toString("base64") },
    language,
  );
}
