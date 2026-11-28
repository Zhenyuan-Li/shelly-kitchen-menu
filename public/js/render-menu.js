import { translator } from "./language.js";
import { dayLabel, periodLabel, splitDays } from "./menu.js";

export const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
const dishes = (items) =>
  items.map((item) => `<div class="dish">${escapeHtml(item)}</div>`).join("");

export function renderMenuHtml(menu, { css, image }, language = "zh") {
  const t = translator(language);
  const { weekend, weekdays } = splitDays(menu.days);
  const cards = weekend
    .map((day) => {
      const saturday = dayLabel(day.date) === "星期六";
      const content = day.combined
        ? `<span class="meal-name">${t("午晚饭")}</span>${dishes(day.lunch)}`
        : `<span class="meal-name">${t("午饭")}</span>${dishes(day.lunch)}<span class="meal-name dinner-label">${t("晚饭")}</span>${dishes(day.dinner)}`;
      return `<article class="weekend-card ${saturday ? "saturday" : "sunday"}"><div class="weekend-date"><strong>${day.date.slice(5).replace("-", ".")}</strong><span>${t(dayLabel(day.date))}</span><b aria-hidden="true">${saturday ? "✦" : "✿"}</b></div><div class="weekend-meals">${content}</div></article>`;
    })
    .join("");
  const rows = weekdays
    .map((day) => {
      const empty =
        !day.lunch.length && !(day.combined ? 0 : day.dinner.length);
      const content = empty
        ? '<div class="writing" aria-label="' + t("手写留白") + '"></div>'
        : day.combined
          ? `<div class="shared"><span class="meal-name">${t("午晚饭")}</span>${dishes(day.lunch)}</div>`
          : `<div class="meal"><span class="meal-name">${t("午饭")}</span>${dishes(day.lunch)}</div><div class="meal"><span class="meal-name">${t("晚饭")}</span>${dishes(day.dinner)}</div>`;
      return `<article class="day ${empty ? "empty" : ""}"><div class="date"><strong>${day.date.slice(5).replace("-", ".")}</strong><span>${t(dayLabel(day.date))}</span></div>${content}</article>`;
    })
    .join("");
  return `<!doctype html><html lang="${language === "en" ? "en" : "zh-CN"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(menu.title === "一周好好吃饭" ? t(menu.title) : menu.title)}</title><style>${css}</style></head><body><main class="paper"><header><div><div class="eyebrow">${t("家常有味 · 本周餐桌")}</div><span class="sticker">${t("本周的幸福，是热乎乎的")}</span><h1>${escapeHtml(menu.title === "一周好好吃饭" ? t(menu.title) : menu.title)}</h1><p class="period">${language === "en" ? `${menu.startDate} – ${menu.days[6].date}` : periodLabel(menu)}</p></div><img src="data:image/png;base64,${image}" alt="${t("微笑汤锅与蔬菜")}"></header><div class="section-title">🍲 ${t("周末 · 在家慢慢吃")}</div><section class="weekend-grid">${cards}</section><div class="section-title">${t("平日 · 午饭与晚饭")}</div><section>${rows}</section><footer>${t("把日子过成喜欢的味道")}</footer></main><script>
  async function fitPage() {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images, image => image.decode().catch(() => {})));
    const paper = document.querySelector('.paper');
    paper.style.zoom = 1;
    const ratio = Math.min(1, 1038 / paper.scrollHeight);
    paper.style.zoom = ratio;
    parent.postMessage({type:'menu-layout', ratio, height:document.documentElement.scrollHeight}, '*');
  }
  fitPage();
  window.addEventListener('beforeprint', fitPage);
</script></body></html>`;
}
