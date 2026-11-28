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
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  if (!response.ok) {
    let message = "请求失败，请检查服务是否运行";
    try {
      message = (await response.json()).error || message;
    } catch {}
    throw new Error(message);
  }
  return response;
}
function dirty() {
  state.dirty = true;
  $("#save-status").textContent = "有未保存的修改";
  schedulePreview();
}
function form() {
  const menu = state.menu;
  $("#title").value = menu.title;
  $("#start-date").value = menu.startDate;
  $("#date-range").textContent = `${menu.startDate} — ${menu.days[6].date}`;
  $("#days").innerHTML = menu.days
    .map((day, index) => {
      const weekday = new Date(`${day.date}T12:00:00Z`).getUTCDay();
      return `<article class="day-editor ${[0, 6].includes(weekday) ? "weekend" : ""}" data-index="${index}"><header><h3><span>${day.date.slice(5).replace("-", ".")}</span>${names[weekday]}</h3><label class="combine"><input type="checkbox" data-action="combined" ${day.combined ? "checked" : ""}>午晚饭合并</label></header><div class="meal-inputs ${day.combined ? "combined" : ""}"><label><span>${day.combined ? "午晚饭" : "午饭"}</span><textarea data-meal="lunch" aria-label="${day.date} ${day.combined ? "午晚饭" : "午饭"}" placeholder="每行一道菜，留空可手写">${escapeHtml(day.lunch.join("\n"))}</textarea></label>${day.combined ? "" : `<label><span>晚饭</span><textarea data-meal="dinner" aria-label="${day.date} 晚饭" placeholder="今天晚上想吃什么？">${escapeHtml(day.dinner.join("\n"))}</textarea></label>`}</div></article>`;
    })
    .join("");
  $("#save").disabled = false;
  $("#word").disabled = false;
}
async function history() {
  const { dates } = await (await request("/api/menus")).json();
  $("#history").innerHTML =
    '<option value="">选择已保存的一周</option>' +
    dates
      .map((date) => `<option value="${date}">${date} 开始的一周</option>`)
      .join("");
  if (dates.includes(state.menu?.startDate))
    $("#history").value = state.menu.startDate;
  return dates;
}
async function load(date, force = false) {
  if (state.saving) {
    toast("正在保存，请稍后切换周次");
    $("#start-date").value = state.menu.startDate;
    return;
  }
  if (
    !force &&
    state.dirty &&
    !confirm("当前菜单尚未保存。确定离开并放弃这些修改吗？")
  ) {
    $("#start-date").value = state.menu.startDate;
    $("#history").value = state.revision ? state.menu.startDate : "";
    return;
  }
  try {
    const record = await (
      await request(`/api/menu?start=${encodeURIComponent(date)}`)
    ).json();
    state.menu = record.menu;
    state.revision = record.revision;
    state.dirty = false;
    $("#save-status").textContent = record.revision
      ? "已保存到本机"
      : "新的一周 · 尚未保存";
    form();
    await history();
    schedulePreview();
  } catch (error) {
    toast(error.message);
    if (state.menu) $("#start-date").value = state.menu.startDate;
  }
}
async function save() {
  if (!state.menu || state.saving) return;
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
      ? "有未保存的修改"
      : "已保存到本机";
    await history();
    toast("菜单已保存");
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
async function preview() {
  const version = state.previewVersion;
  try {
    const html = await (
      await request("/api/preview", {
        method: "POST",
        body: JSON.stringify(state.menu),
      })
    ).text();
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
      ? "内容较多，打印会缩小；建议减少菜名长度或分成两份。"
      : "已按单页 A4 排版 · 空白区域可手写";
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
    if (!confirm("合并后，晚饭菜品会移到午晚饭里。继续吗？")) {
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
  $("#word").disabled = true;
  $("#word").textContent = "正在生成…";
  try {
    const response = await request("/api/export/docx", {
      method: "POST",
      body: JSON.stringify(state.menu),
    });
    download(await response.blob(), `菜单-${state.menu.startDate}.docx`);
  } catch (error) {
    toast(error.message);
  } finally {
    $("#word").disabled = false;
    $("#word").textContent = "下载 Word";
  }
};
$("#backup").onclick = () =>
  download(
    new Blob([JSON.stringify(state.menu, null, 2)], {
      type: "application/json",
    }),
    `菜单备份-${state.menu.startDate}.json`,
  );
$("#import").onclick = () => $("#import-file").click();
$("#import-file").onchange = async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 100000) throw new Error("备份文件过大");
    const input = JSON.parse(await file.text());
    const menu = input.menu || input;
    await request("/api/preview", {
      method: "POST",
      body: JSON.stringify(menu),
    });
    if (!confirm("将备份载入编辑区？保存后会更新对应周次的菜单。")) return;
    const current = await (
      await request(`/api/menu?start=${encodeURIComponent(menu.startDate)}`)
    ).json();
    state.menu = menu;
    state.revision = current.revision;
    form();
    dirty();
    toast("备份已载入，请检查后保存");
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
    save();
  }
});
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
    $("#save-status").textContent = "无法连接服务";
  }
})();
