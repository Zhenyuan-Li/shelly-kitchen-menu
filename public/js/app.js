import { localServer } from "./runtime.js";
import { createMenu, validateMenu } from "./menu.js";
import { renderMenuHtml } from "./render-menu.js";
import { translator } from "./language.js";
let language = localStorage.getItem("menu-language") || "zh";
const t = (key) => translator(language)(key);
const $ = (selector) => document.querySelector(selector);
const state = {
  menu: null,
  revision: null,
  dirty: false,
  previewReady: false,
  previewVersion: 0,
  timer: null,
  saving: false,
};
const names = [
  "星期日",
  "星期一",
  "星期二",
  "星期三",
  "星期四",
  "星期五",
  "星期六",
];
const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
const offset = (value, days) => {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
function toast(message) {
  $("#toast").textContent = message;
  $("#toast").hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => ($("#toast").hidden = true), 6000);
}
async function request(url, options = {}) {
  if (!localServer) throw new Error("Local server is unavailable");
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  if (!response.ok) {
    let message = t("请求失败，请检查服务是否运行");
    try {
      message = (await response.json()).error || message;
    } catch {}
    throw new Error(message);
  }
  return response;
}
function updateSaveStatus() {
  $("#save-status").textContent = t(
    !localServer
      ? "不自动保存"
      : state.dirty
        ? "有未保存的修改"
        : state.revision
          ? "已保存到本机"
          : "新的一周 · 尚未保存",
  );
}
function dirty() {
  state.dirty = true;
  updateSaveStatus();
  schedulePreview();
}
function form() {
  const menu = state.menu;
  $("#title").value =
    menu.title === "一周好好吃饭" ? t(menu.title) : menu.title;
  $("#start-date").value = menu.startDate;
  $("#date-range").textContent = `${menu.startDate} — ${menu.days[6].date}`;
  $("#days").innerHTML = menu.days
    .map((day, index) => {
      const weekday = new Date(`${day.date}T12:00:00Z`).getUTCDay();
      return `<article class="day-editor ${[0, 6].includes(weekday) ? "weekend" : ""}" data-index="${index}"><header><h3><span>${day.date.slice(5).replace("-", ".")}</span>${t(names[weekday])}</h3><label class="combine"><input type="checkbox" data-action="combined" ${day.combined ? "checked" : ""}>${t("午晚饭合并")}</label></header><div class="meal-inputs ${day.combined ? "combined" : ""}"><label><span>${day.combined ? t("午晚饭") : t("午饭")}</span><textarea data-meal="lunch" aria-label="${day.date} ${day.combined ? t("午晚饭") : t("午饭")}" placeholder="${t("每行一道菜，留空可手写")}">${escapeHtml(day.lunch.join("\n"))}</textarea></label>${day.combined ? "" : `<label><span>${t("晚饭")}</span><textarea data-meal="dinner" aria-label="${day.date} ${t("晚饭")}" placeholder="${t("今天晚上想吃什么？")}">${escapeHtml(day.dinner.join("\n"))}</textarea></label>`}</div></article>`;
    })
    .join("");
  $("#save").disabled = false;
  $("#word").disabled = false;
}
async function history() {
  if (!localServer) return [];
  const { dates } = await (await request("/api/menus")).json();
  $("#history").innerHTML =
    '<option value="">' +
    t("选择已保存的一周") +
    "</option>" +
    dates
      .map(
        (date) => `<option value="${date}">${date} ${t("开始的一周")}</option>`,
      )
      .join("");
  if (dates.includes(state.menu?.startDate))
    $("#history").value = state.menu.startDate;
  return dates;
}
async function load(date, force = false) {
  if (state.saving) {
    toast(t("正在保存，请稍后切换周次"));
    $("#start-date").value = state.menu.startDate;
    return;
  }
  if (
    !force &&
    state.dirty &&
    !confirm(t("当前菜单尚未保存。确定离开并放弃这些修改吗？"))
  ) {
    $("#start-date").value = state.menu.startDate;
    $("#history").value = state.revision ? state.menu.startDate : "";
    return;
  }
  try {
    const record = localServer
      ? await (
          await request(`/api/menu?start=${encodeURIComponent(date)}`)
        ).json()
      : { menu: createMenu(date), revision: null };
    state.menu = record.menu;
    state.revision = record.revision;
    state.dirty = false;
    updateSaveStatus();
    form();
    await history();
    schedulePreview();
  } catch (error) {
    toast(error.message);
    if (state.menu) $("#start-date").value = state.menu.startDate;
  }
}
async function save() {
  if (!localServer || !state.menu || state.saving) return;
  state.saving = true;
  $("#save").disabled = true;
  const snapshot = JSON.stringify(state.menu);
  try {
    const result = await (
      await request("/api/menu", {
        method: "PUT",
        body: JSON.stringify({
          menu: JSON.parse(snapshot),
          revision: state.revision,
        }),
      })
    ).json();
    state.revision = result.revision;
    state.dirty = JSON.stringify(state.menu) !== snapshot;
    $("#save-status").textContent = state.dirty
      ? t("有未保存的修改")
      : t("已保存到本机");
    await history();
    toast(t("菜单已保存"));
  } catch (error) {
    toast(error.message);
  } finally {
    state.saving = false;
    $("#save").disabled = false;
  }
}
function schedulePreview() {
  clearTimeout(state.timer);
  state.previewVersion++;
  state.previewReady = false;
  $("#print").disabled = true;
  state.timer = setTimeout(preview, 300);
}
let assetsPromise;
function previewAssets() {
  return (assetsPromise ??= Promise.all([
    fetch("/css/menu.css").then((response) => {
      if (!response.ok) throw new Error(t("无法载入预览资源"));
      return response.text();
    }),
    fetch("/assets/food-friends.png").then(async (response) => {
      if (!response.ok) throw new Error(t("无法载入预览资源"));
      const bytes = new Uint8Array(await response.arrayBuffer());
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return btoa(binary);
    }),
  ])
    .then(([css, image]) => ({ css, image }))
    .catch((error) => {
      assetsPromise = null;
      throw error;
    }));
}
async function preview() {
  const version = state.previewVersion;
  try {
    const html = renderMenuHtml(
      validateMenu(state.menu),
      await previewAssets(),
      language,
    );
    if (version !== state.previewVersion) return;
    $("#preview").srcdoc = html;
    $("#preview").onload = () => {
      if (version === state.previewVersion) {
        state.previewReady = true;
        $("#print").disabled = false;
        resize();
      }
    };
  } catch (error) {
    if (version === state.previewVersion) {
      $("#layout-note").textContent = error.message;
      $("#print").disabled = true;
    }
  }
}
function resize() {
  const width =
    $(".preview-stage").clientWidth - (window.innerWidth < 540 ? 14 : 28);
  const scale = Math.min(1, width / 718.11);
  $("#preview").style.transform = `scale(${scale})`;
  $("#preview-sizer").style.width = `${718.11 * scale}px`;
  $("#preview-sizer").style.height = `${1048 * scale}px`;
}
window.addEventListener("message", (event) => {
  if (
    event.source !== $("#preview").contentWindow ||
    event.data?.type !== "menu-layout"
  )
    return;
  const ratio = event.data.ratio;
  $("#layout-note").textContent =
    ratio < 0.82
      ? t("内容较多，打印会缩小；建议减少菜名长度或分成两份。")
      : t("已按单页 A4 排版 · 空白区域可手写");
  resize();
});
$("#days").addEventListener("input", (event) => {
  const area = event.target.closest("textarea");
  if (!area) return;
  const day = state.menu.days[+area.closest("[data-index]").dataset.index];
  day[area.dataset.meal] = area.value
    .split("\n")
    .map((value) => value.trim())
    .filter(Boolean);
  dirty();
});
$("#days").addEventListener("change", (event) => {
  if (event.target.dataset.action !== "combined") return;
  const day =
    state.menu.days[+event.target.closest("[data-index]").dataset.index];
  if (event.target.checked && day.dinner.length) {
    if (!confirm(t("合并后，晚饭菜品会移到午晚饭里。继续吗？"))) {
      event.target.checked = false;
      return;
    }
    day.lunch.push(...day.dinner);
    day.dinner = [];
  }
  day.combined = event.target.checked;
  form();
  dirty();
});
$("#title").addEventListener("input", (event) => {
  state.menu.title = event.target.value;
  dirty();
});
$("#start-date").addEventListener("change", (event) => {
  if (event.target.value) load(event.target.value);
});
$("#history").addEventListener("change", (event) => {
  if (event.target.value) load(event.target.value);
});
$("#previous").onclick = () => load(offset(state.menu.startDate, -7));
$("#next").onclick = () => load(offset(state.menu.startDate, 7));
$("#save").onclick = save;
$("#print").onclick = () => {
  if (state.previewReady) {
    $("#preview").contentWindow.focus();
    $("#preview").contentWindow.print();
  }
};
function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$("#word").onclick = async () => {
  if (!localServer) return;
  $("#word").disabled = true;
  $("#word").textContent = t("正在生成…");
  try {
    const response = await request(`/api/export/docx?lang=${language}`, {
      method: "POST",
      body: JSON.stringify(state.menu),
    });
    download(
      await response.blob(),
      `${t("菜单")}-${state.menu.startDate}.docx`,
    );
  } catch (error) {
    toast(error.message);
  } finally {
    $("#word").disabled = false;
    $("#word").textContent = t("下载 Word");
  }
};
$("#backup").onclick = () =>
  download(
    new Blob([JSON.stringify(state.menu, null, 2)], {
      type: "application/json",
    }),
    `${t("菜单备份")}-${state.menu.startDate}.json`,
  );
$("#import").onclick = () => $("#import-file").click();
$("#import-file").onchange = async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 100000) throw new Error(t("备份文件过大"));
    const input = JSON.parse(await file.text());
    const menu = validateMenu(input.menu || input);
    if (
      !confirm(
        t(
          localServer
            ? "将备份载入编辑区？保存后会更新对应周次的菜单。"
            : "将备份载入编辑区？当前内容会被替换。",
        ),
      )
    )
      return;
    const current = localServer
      ? await (
          await request(`/api/menu?start=${encodeURIComponent(menu.startDate)}`)
        ).json()
      : { revision: null };
    state.menu = menu;
    state.revision = current.revision;
    form();
    dirty();
    toast(t(localServer ? "备份已载入，请检查后保存" : "备份已载入"));
  } catch (error) {
    toast(error.message);
  } finally {
    event.target.value = "";
  }
};
window.addEventListener("resize", resize);
window.addEventListener("beforeunload", (event) => {
  if (state.dirty) {
    event.preventDefault();
    event.returnValue = "";
  }
});
window.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key === "s") {
    event.preventDefault();
    if (localServer) save();
    else $("#backup").click();
  }
});
const labels = [];
const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
while (walker.nextNode()) {
  const node = walker.currentNode;
  if (
    node.textContent.trim() &&
    node.parentElement.closest("#language") === null
  )
    labels.push([node, node.textContent]);
}
const attributes = [
  ...document.querySelectorAll("[aria-label],[title],[alt]"),
].flatMap((el) =>
  ["aria-label", "title", "alt"]
    .filter((attr) => el.hasAttribute(attr))
    .map((attr) => [el, attr, el.getAttribute(attr)]),
);
function applyLanguage() {
  document.documentElement.lang = language === "en" ? "en" : "zh-CN";
  document.title = t("一周好好吃饭 · 菜单工作室");
  for (const [node, original] of labels)
    node.textContent = original.replace(original.trim(), t(original.trim()));
  for (const [el, attr, value] of attributes) el.setAttribute(attr, t(value));
  $("#language").value = language;
  for (const element of document.querySelectorAll("[data-local-only]"))
    element.hidden = !localServer;
  $("#storage-note").textContent = t("菜单保存在本机");
  if (!localServer) {
    $("#storage-note").textContent = t("菜单仅在当前页面，关闭前请下载备份");
    $("#save-status").textContent = t("不自动保存");
  }
}
applyLanguage();
$("#language").onchange = async (event) => {
  language = event.target.value;
  localStorage.setItem("menu-language", language);
  applyLanguage();
  if (state.menu) {
    form();
    updateSaveStatus();
    schedulePreview();
    await history();
  }
};
(async () => {
  try {
    const dates = await history();
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Australia/Brisbane",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    await load(dates[0] || today, true);
  } catch (error) {
    toast(error.message);
    $("#save-status").textContent = t("无法连接服务");
  }
})();
