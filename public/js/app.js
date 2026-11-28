import { cloudRequest, setCloudAccount } from "./cloud.js";
import { localServer } from "./runtime.js";
import { createMenu, validateMenu } from "./menu.js";
import { renderMenuHtml } from "./render-menu.js";
import { translator } from "./language.js";
let language = localStorage.getItem("menu-language") || "zh";
const t = (key) => translator(language)(key);
const $ = (selector) => document.querySelector(selector);
const state = {
  user: null,
  cloudEnabled: false,
  records: [],
  shares: [],
  versions: [],
  epoch: 0,
  menu: null,
  revision: null,
  dirty: false,
  previewReady: false,
  previewVersion: 0,
  timer: null,
  saving: false,
  loading: false,
  loadVersion: 0,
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
const canStore = () => localServer || Boolean(state.user);
function updateSaveStatus() {
  $("#save-status").textContent = t(
    !canStore()
      ? "不自动保存"
      : state.dirty
        ? "有未保存的修改"
        : state.revision
          ? localServer
            ? "已保存到本机"
            : "已保存到云端"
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
  if (!canStore()) return [];
  const epoch = state.epoch;
  const result = localServer
    ? await (await request("/api/menus")).json()
    : await cloudRequest("menus");
  if (epoch !== state.epoch) return [];
  const { dates } = result;
  state.records = result.records || [];
  renderHistory();
  if (!localServer) await refreshShares();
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
  const loadVersion = ++state.loadVersion;
  state.loading = true;
  $("#days").inert = true;
  $("#title").disabled = true;
  try {
    const epoch = state.epoch;
    const record = localServer
      ? await (
          await request(`/api/menu?start=${encodeURIComponent(date)}`)
        ).json()
      : state.user
        ? await cloudRequest("menu", undefined, { start: date })
        : { menu: createMenu(date), revision: null };
    if (epoch !== state.epoch || loadVersion !== state.loadVersion) return;
    state.menu = record.menu;
    state.revision = record.revision;
    state.dirty = false;
    clearVersions();
    updateSaveStatus();
    form();
    await history();
    schedulePreview();
  } catch (error) {
    toast(error.message);
    if (state.menu) $("#start-date").value = state.menu.startDate;
  } finally {
    if (loadVersion === state.loadVersion) {
      state.loading = false;
      $("#days").inert = false;
      $("#title").disabled = false;
    }
  }
}
async function save() {
  if (
    !canStore() ||
    !state.menu ||
    state.saving ||
    state.loading ||
    accountBusy
  )
    return;
  state.saving = true;
  $("#save").disabled = true;
  const snapshot = JSON.stringify(state.menu);
  try {
    const epoch = state.epoch;
    const payload = {
      menu: validateMenu(JSON.parse(snapshot)),
      revision: state.revision,
    };
    const result = localServer
      ? await (
          await request("/api/menu", {
            method: "PUT",
            body: JSON.stringify(payload),
          })
        ).json()
      : await cloudRequest("save", payload);
    if (epoch !== state.epoch) return;
    state.revision = result.revision;
    state.dirty = JSON.stringify(state.menu) !== snapshot;
    updateSaveStatus();
    clearVersions();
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
  const epoch = state.epoch;
  if (state.loading || state.saving || accountBusy) return;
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
      : state.user
        ? await cloudRequest("menu", undefined, { start: menu.startDate })
        : { revision: null };
    if (epoch !== state.epoch) return;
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
    if (canStore()) save();
    else $("#backup").click();
  }
});
let signingUp = false;
let accountBusy = false;
let activePanel = null;
const panelButtons = {
  "account-panel": "account-panel-toggle",
  "cloud-history": "history-panel-toggle",
  "sharing-panel": "sharing-panel-toggle",
};
function updateToolPanels() {
  const cloud = state.cloudEnabled && !localServer;
  if (!cloud || (!state.user && activePanel !== "account-panel"))
    activePanel = null;
  $("#workspace-tools").hidden = !cloud;
  $("#guest-tools-hint").hidden = Boolean(state.user);
  $("#history-panel-toggle").hidden = !state.user;
  $("#sharing-panel-toggle").hidden = !state.user;
  $("#account-tool-label").textContent = state.user
    ? t("账户")
    : t("登录 / 注册");
  $("#close-tools").hidden = !activePanel;
  for (const [panel, button] of Object.entries(panelButtons)) {
    const open = cloud && activePanel === panel;
    $("#" + panel).hidden = !open;
    $("#" + button).setAttribute("aria-expanded", String(open));
  }
}
for (const [panel, button] of Object.entries(panelButtons)) {
  $("#" + button).onclick = () => {
    if (accountBusy || sharingBusy) return;
    activePanel = activePanel === panel ? null : panel;
    updateToolPanels();
  };
}
function closeToolPanel() {
  const button = panelButtons[activePanel];
  activePanel = null;
  updateToolPanels();
  if (button) $("#" + button).focus();
}
$("#close-tools").onclick = closeToolPanel;
$("#workspace-tools").addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeToolPanel();
});
for (const panel of Object.keys(panelButtons)) {
  $("#" + panel).addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !$("#shared-dialog").open) closeToolPanel();
  });
}
function updateAccount() {
  updateToolPanels();
  $("#account-guest").hidden = Boolean(state.user);
  $("#account-member").hidden = !state.user;

  if (!state.user) {
    state.shares = [];
    sharedMenu = null;
    $("#shared-dialog").close();
    $("#shared-content").replaceChildren();
    $("#share-form").reset();
    $("#share-message").textContent = "";
  }
  renderShares();
  $("#account-name").textContent = state.user?.username || "";
  $("#auth-submit").textContent = t(signingUp ? "创建账户" : "登录");
  $("#auth-toggle").textContent = t(signingUp ? "已有账户？登录" : "创建账户");
  $("#auth-confirm-label").hidden = !signingUp;
  $("#auth-confirm").required = signingUp;
  $("#auth-password").autocomplete = signingUp
    ? "new-password"
    : "current-password";
  renderHistory();
}
function clearVersions() {
  state.versions = [];
  $("#versions").hidden = true;
  $("#restore-version").hidden = true;
}
function renderHistory() {
  const query = $("#history-search").value.toLowerCase();
  const rows = state.records.filter((row) =>
    `${row.menu_title} ${row.start_date}`.toLowerCase().includes(query),
  );
  $("#history-list").replaceChildren();
  for (const row of rows) {
    const button = document.createElement("button");
    button.className = "history-card";
    const title = document.createElement("strong");
    title.textContent = row.menu_title;
    const date = document.createElement("span");
    date.textContent = row.start_date;
    const updated = document.createElement("small");
    updated.textContent = `${t("更新于")} ${new Date(row.updated_at).toLocaleString(language === "en" ? "en-AU" : "zh-CN")}`;
    button.append(title, date, updated);
    button.onclick = async () => {
      await load(row.start_date);
      if (state.menu.startDate === row.start_date && !state.dirty)
        closeToolPanel();
    };
    $("#history-list").append(button);
  }
  if (!rows.length)
    $("#history-list").textContent = t(
      "还没有匹配的菜单，保存第一份菜单后会显示在这里。",
    );
}
$("#history-search").oninput = renderHistory;
$("#account-open").onclick = () => {
  const open = $("#auth-details").hidden;
  $("#auth-details").hidden = !open;
  $("#account-open").setAttribute("aria-expanded", String(open));
  if (open) $("#auth-username").focus();
};
$("#auth-toggle").onclick = () => {
  signingUp = !signingUp;
  $("#auth-confirm").value = "";
  updateAccount();
};
async function accountOperation(operation) {
  if (accountBusy || state.saving) return;
  accountBusy = true;
  for (const button of document.querySelectorAll("#account-panel button"))
    button.disabled = true;
  $("#account-message").textContent = "";
  try {
    await operation();
  } catch (error) {
    $("#account-message").textContent = error.message;
  } finally {
    accountBusy = false;
    for (const button of document.querySelectorAll("#account-panel button"))
      button.disabled = false;
  }
}
function clearAccount() {
  activePanel = null;
  state.epoch++;
  state.user = null;
  setCloudAccount(null);
  state.records = [];
  state.revision = null;
  state.menu = createMenu(
    $("#start-date").value || new Date().toISOString().slice(0, 10),
  );
  state.dirty = false;
  $("#history").replaceChildren();
  $("#auth-details").hidden = true;
  $("#account-open").setAttribute("aria-expanded", "false");
  $("#password-form").reset();
  $("#password-form").hidden = true;
  clearVersions();
  form();
  applyLanguage();
  schedulePreview();
}
window.addEventListener("cloud-session-expired", () => {
  // Keep unsaved edits available for JSON backup, but detach them from any account.
  state.epoch++;
  state.user = null;
  setCloudAccount(null);
  state.revision = null;
  state.records = [];
  clearVersions();
  applyLanguage();
  toast(t("登录已过期，请备份未保存内容后重新登录"));
});
$("#auth-form").onsubmit = (event) => {
  event.preventDefault();
  accountOperation(async () => {
    if (signingUp && $("#auth-password").value !== $("#auth-confirm").value)
      throw new Error(t("两次密码不一致"));
    const draft = state.dirty ? structuredClone(state.menu) : null;
    const result = await cloudRequest(signingUp ? "signup" : "login", {
      username: $("#auth-username").value.trim(),
      password: $("#auth-password").value,
    });
    state.epoch++;
    state.user = result.user;
    setCloudAccount(result.user.id);
    state.revision = null;
    state.records = [];
    $("#auth-form").reset();
    state.dirty = Boolean(draft);
    state.menu = draft || createMenu($("#start-date").value);
    clearVersions();
    form();
    schedulePreview();
    applyLanguage();
    const dates = await history();
    if (!draft) await load(dates[0] || $("#start-date").value, true);
    closeToolPanel();
    $("#account-message").textContent = t(
      draft ? "登录成功，当前草稿已保留，请检查后保存" : "登录成功",
    );
  });
};
$("#logout").onclick = () =>
  accountOperation(async () => {
    if (
      state.dirty &&
      !confirm(t("退出会清除未保存内容，请先下载备份。继续吗？"))
    )
      return;
    await cloudRequest("logout", {});
    clearAccount();
  });
$("#password-toggle").onclick = () => {
  $("#password-form").hidden = !$("#password-form").hidden;
};
$("#password-form").onsubmit = (event) => {
  event.preventDefault();
  accountOperation(async () => {
    if ($("#new-password").value !== $("#new-password-confirm").value)
      throw new Error(t("两次密码不一致"));
    if (
      state.dirty &&
      !confirm(t("退出会清除未保存内容，请先下载备份。继续吗？"))
    )
      return;
    await cloudRequest("password", {
      currentPassword: $("#current-password").value,
      password: $("#new-password").value,
    });
    clearAccount();
    $("#account-message").textContent = t("密码已更新，请重新登录");
  });
};
$("#versions-button").onclick = async () => {
  if (!state.user || !state.menu) return;
  try {
    const epoch = state.epoch;
    const date = state.menu.startDate;
    const { versions } = await cloudRequest("versions", undefined, {
      start: date,
    });
    if (epoch !== state.epoch || date !== state.menu.startDate) return;
    state.versions = versions;
    $("#versions").replaceChildren();
    versions.forEach((version, index) => {
      const option = document.createElement("option");
      option.value = String(index);
      option.textContent = new Date(version.saved_at).toLocaleString();
      $("#versions").append(option);
    });
    $("#versions").hidden = !versions.length;
    $("#restore-version").hidden = !versions.length;
    if (!versions.length) toast(t("这周还没有旧版本"));
  } catch (error) {
    toast(error.message);
  }
};
$("#restore-version").onclick = () => {
  if (state.saving || state.loading || accountBusy) return;
  const version = state.versions[Number($("#versions").value)];
  if (!version || !confirm(t("载入旧版本替换编辑区？检查后保存才会更新云端。")))
    return;
  state.menu = validateMenu(structuredClone(version.menu));
  form();
  dirty();
};
let sharedMenu = null;
let sharingBusy = false;
async function refreshShares() {
  const epoch = state.epoch;
  try {
    const result = await cloudRequest("shares");
    if (epoch !== state.epoch) return;
    state.shares = result.shares;
    $("#share-message").textContent = "";
    renderShares();
  } catch (error) {
    if (epoch === state.epoch) $("#share-message").textContent = error.message;
  }
}
function renderShares() {
  $("#shares-list").replaceChildren();
  for (const row of state.shares) {
    const card = document.createElement("div");
    card.className = "share-card";
    const label = document.createElement("p");
    const outgoing = row.owner_id === state.user?.id;
    label.textContent = `${row.start_date} · ${t(outgoing ? "分享给" : "来自")} ${outgoing ? row.recipient_username : row.sender_username}`;
    const open = document.createElement("button");
    open.textContent = t("查看菜单");
    open.onclick = () =>
      sharingOperation(async () => {
        const { menu } = await cloudRequest("shared-menu", undefined, {
          id: row.id,
        });
        sharedMenu = { id: row.id, menu: validateMenu(menu) };
        $("#shared-title").textContent = menu.title;
        $("#shared-content").replaceChildren();
        for (const day of menu.days) {
          const section = document.createElement("section");
          const heading = document.createElement("h3");
          heading.textContent = day.date;
          section.append(heading);
          for (const [name, dishes] of day.combined
            ? [["午晚饭", day.lunch]]
            : [
                ["午饭", day.lunch],
                ["晚饭", day.dinner],
              ]) {
            const line = document.createElement("p");
            line.textContent = `${t(name)}: ${dishes.join(" · ") || "—"}`;
            section.append(line);
          }
          $("#shared-content").append(section);
        }
        $("#shared-dialog").showModal();
      });
    card.append(label, open);
    if (outgoing) {
      const revoke = document.createElement("button");
      revoke.textContent = t("撤回分享");
      revoke.onclick = () =>
        sharingOperation(async () => {
          if (!confirm(t("撤回这份分享？已保存的副本不会删除。"))) return;
          await cloudRequest("unshare", { id: row.id });
          await refreshShares();
        });
      card.append(revoke);
    }
    $("#shares-list").append(card);
  }
  if (!state.shares.length)
    $("#shares-list").textContent = t("还没有分享的菜单");
}
async function sharingOperation(operation) {
  if (
    sharingBusy ||
    accountBusy ||
    state.loading ||
    state.saving ||
    !state.user
  )
    return;
  sharingBusy = true;
  // Serialize account changes and week navigation while fetching a shared copy.
  state.loading = true;
  $("#sharing-panel").inert = true;
  $("#account-panel").inert = true;
  $(".editor").inert = true;
  const epoch = state.epoch;
  try {
    await operation();
  } catch (error) {
    if (epoch === state.epoch) toast(error.message);
  } finally {
    sharingBusy = false;
    state.loading = false;
    $("#sharing-panel").inert = false;
    $("#account-panel").inert = false;
    $(".editor").inert = false;
  }
}
$("#refresh-shares").onclick = () => sharingOperation(refreshShares);
$("#share-form").onsubmit = (event) => {
  event.preventDefault();
  sharingOperation(async () => {
    if (state.dirty || !state.revision)
      throw new Error(t("请先保存当前菜单再分享"));
    await cloudRequest("share", {
      start: state.menu.startDate,
      username: $("#share-username").value.trim(),
    });
    $("#share-form").reset();
    await refreshShares();
    toast(t("已分享，对方登录后刷新分享列表即可查看"));
  });
};
$("#close-shared").onclick = () => $("#shared-dialog").close();
$("#shared-dialog").addEventListener("close", () => {
  sharedMenu = null;
  $("#shared-content").replaceChildren();
});
$("#copy-shared").onclick = () =>
  sharingOperation(async () => {
    if (
      !sharedMenu ||
      !confirm(
        t("复制到编辑区？当前草稿将被替换，保存后会更新你对应周次的菜单。"),
      )
    )
      return;
    const epoch = state.epoch;
    const { menu } = await cloudRequest("shared-menu", undefined, {
      id: sharedMenu.id,
    });
    const current = await cloudRequest("menu", undefined, {
      start: menu.startDate,
    });
    if (epoch !== state.epoch) return;
    state.menu = validateMenu(menu);
    state.revision = current.revision;
    clearVersions();
    form();
    dirty();
    $("#shared-dialog").close();
    closeToolPanel();
    toast(t("副本已载入，可编辑后保存到自己的菜单"));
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
  for (const element of document.querySelectorAll("[data-storage-only]"))
    element.hidden = !canStore();
  $("#storage-note").textContent = t(
    localServer
      ? "菜单保存在本机"
      : state.user
        ? "菜单私密保存在云端"
        : "菜单仅在当前页面，关闭前请下载备份",
  );
  updateAccount();
  updateSaveStatus();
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
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Australia/Brisbane",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  // Guest editing renders immediately; account availability never blocks it.
  state.menu = createMenu(today);
  form();
  updateSaveStatus();
  schedulePreview();
  try {
    if (!localServer) {
      try {
        const session = await cloudRequest("session");
        state.cloudEnabled = session.enabled;
        state.user = session.user;
        setCloudAccount(session.user?.id || null);
      } catch {
        toast(t("云端暂时不可用，仍可离线编辑"));
      }
      applyLanguage();
    }
    const dates = await history();
    if (!state.dirty) await load(dates[0] || today, true);
  } catch (error) {
    toast(error.message);
  }
})();
