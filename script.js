// ARIDL frontend - Supabase REST + Edge Function
// Configure these two public values before deployment.
const SUPABASE_URL = "https://mmxwlpvginfsgpdpokie.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_TAL0_6diZKq05GYb55D1qQ_PKfm8Cm_";

const ADMIN_API_URL = `${SUPABASE_URL}/functions/v1/admin-api`;

let demons = [];
let changeLog = [];
let developerToken = null;

const loadingMessages = [
  "사이트 로딩중...",
  "글렁거스 쓰다듬는중...",
  "글렁거스 털 정리중...",
  "먼지 터는중...",
  "사이트 정리중...",
  "빗자루질중...",
];

const $ = (id) => document.getElementById(id);

let mapList;
let mapDetailsDiv;
let changeLogDiv;
let btnMain;
let btnList;
let btnChangelog;
let mainPage;
let listPage;
let developerPage;
let searchInput;
let loadingScreen;
let loadingText;
let leftPanel;
let toggleListBtn;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
}

function showLoading(message = null) {
  if (!loadingScreen || !loadingText) return;

  const text = message || loadingMessages[
    Math.floor(Math.random() * loadingMessages.length)
  ];

  loadingText.textContent = text;
  loadingScreen.classList.remove("hidden");
}

function hideLoading() {
  loadingScreen?.classList.add("hidden");
}

function showError(message, error) {
  console.error(error);
  alert(message);
}

async function readSupabase(table, query = "") {
  const response = await fetch(
    `${SUPABASE_URL}/rest/v1/${table}?${query}`,
    {
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
    },
  );

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(data?.message || data?.hint || `Supabase read failed (${response.status})`);
  }

  return data;
}

async function adminRequest(path, method = "GET", body = undefined) {
  if (!developerToken) {
    throw new Error("관리자 로그인이 필요합니다.");
  }

  const response = await fetch(`${ADMIN_API_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${developerToken}`,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    if (response.status === 401) {
      developerToken = null;
      if (developerPage) developerPage.style.display = "none";
    }

    throw new Error(data.error || `Request failed (${response.status})`);
  }

  return data;
}

async function loadLevels(showLoader = true) {
  if (showLoader) showLoading();

  try {
    demons = await readSupabase("levels", "select=*&order=rank.asc");
    buildLeftList();
  } catch (error) {
    showError("레벨 데이터를 불러오지 못했습니다. Supabase URL과 공개 키, RLS 정책을 확인해주세요.", error);
  } finally {
    if (showLoader) hideLoading();
  }
}

async function loadChangeLog() {
  try {
    changeLog = await readSupabase("changelog", "select=*&order=id.desc");
    renderChangeLog();
  } catch (error) {
    showError("Change Log를 불러오지 못했습니다.", error);
  }
}

function buildLeftList() {
  if (!mapList) return;

  mapList.replaceChildren();

  const keyword = searchInput?.value.trim().toLowerCase() || "";
  const filteredDemons = keyword
    ? demons.filter((level) => String(level.name).toLowerCase().includes(keyword))
    : demons;

  let firstItem = null;

  filteredDemons.forEach((demon) => {
    const rank = Number(demon.rank);

    if (!keyword) {
      let separator = null;

      if (rank === 1) separator = "Main List (#1 ~ #75)";
      else if (rank === 76) separator = "Extended List (#76 ~ #150)";
      else if (rank === 151) separator = "Legacy List (#151 ~)";

      if (separator) {
        const separatorItem = document.createElement("li");
        separatorItem.textContent = separator;
        separatorItem.classList.add("separator");
        mapList.appendChild(separatorItem);
      }
    }

    const item = document.createElement("li");
    const rankSpan = document.createElement("span");
    rankSpan.textContent = `#${rank} `;
    rankSpan.style.fontWeight = "bold";
    rankSpan.style.marginRight = "6px";

    const nameSpan = document.createElement("span");
    nameSpan.textContent = demon.name;
    nameSpan.classList.add("name");
    nameSpan.addEventListener("click", () => selectMap(demon, item));

    item.append(rankSpan, nameSpan);
    mapList.appendChild(item);

    if (!firstItem) firstItem = { demon, item };
  });

  if (firstItem) {
    selectMap(firstItem.demon, firstItem.item);
  } else if (mapDetailsDiv) {
    mapDetailsDiv.style.display = "none";
  }
}

function selectMap(demon, item) {
  if (!demon) return;

  if (mapDetailsDiv) mapDetailsDiv.style.display = "";
  if (changeLogDiv) changeLogDiv.style.display = "none";

  const setInfo = (element, label, value) => {
    if (!element) return;
    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = label;

    const content = document.createElement("span");
    content.className = "value";
    content.textContent = value ?? "";

    element.replaceChildren(tag, content);
  };

  $("map-rank") && ($("map-rank").textContent = `#${demon.rank}`);
  $("map-name") && ($("map-name").textContent = demon.name ?? "");
  setInfo($("map-publisher"), "PUBLISHER", demon.publisher);
  setInfo($("map-id"), "ID", demon.id);
  setInfo($("map-gddltier"), "GDDL Tier", demon.gddltier);
  setInfo($("map-idstier"), "IDS Tier", demon.idstier);

  const videoContainer = $("map-video");
  if (videoContainer) {
    videoContainer.replaceChildren();

    // Only allow HTTPS video embed URLs.
    try {
      const videoUrl = new URL(demon.video);
      if (videoUrl.protocol === "https:") {
        const iframe = document.createElement("iframe");
        iframe.src = videoUrl.href;
        iframe.allowFullscreen = true;
        iframe.title = `${demon.name} video`;
        videoContainer.appendChild(iframe);
      } else {
        videoContainer.textContent = "Invalid video URL";
      }
    } catch {
      videoContainer.textContent = "Invalid video URL";
    }
  }

  mapList?.querySelectorAll("li").forEach((element) => element.classList.remove("active"));
  item?.classList.add("active");

  btnList?.classList.add("active");
  btnChangelog?.classList.remove("active");
  btnList?.setAttribute("aria-pressed", "true");
  btnChangelog?.setAttribute("aria-pressed", "false");
}

function renderChangeLog() {
  if (!changeLogDiv) return;

  changeLogDiv.replaceChildren();

  changeLog.forEach((entry) => {
    const row = document.createElement("div");
    row.className = "change-log-entry";

    const date = document.createElement("div");
    date.className = "log-date";
    date.textContent = entry.date ?? "";

    const detail = document.createElement("div");
    detail.className = "log-detail";
    detail.textContent = entry.detail ?? "";

    row.append(date, detail);
    changeLogDiv.appendChild(row);
  });

  changeLogDiv.style.display = "block";
  if (mapDetailsDiv) mapDetailsDiv.style.display = "none";

  btnChangelog?.classList.add("active");
  btnList?.classList.remove("active");
  btnChangelog?.setAttribute("aria-pressed", "true");
  btnList?.setAttribute("aria-pressed", "false");
}

function showMain() {
  mainPage?.classList.add("active");
  listPage?.classList.remove("active");
  if (developerPage) developerPage.style.display = "none";

  btnMain?.classList.add("active");
  btnList?.classList.remove("active");
  btnChangelog?.classList.remove("active");

  btnMain?.setAttribute("aria-pressed", "true");
  btnList?.setAttribute("aria-pressed", "false");
  btnChangelog?.setAttribute("aria-pressed", "false");
}

function showList() {
  mainPage?.classList.remove("active");
  listPage?.classList.add("active");

  btnMain?.classList.remove("active");
  btnList?.classList.add("active");
  btnChangelog?.classList.remove("active");

  btnMain?.setAttribute("aria-pressed", "false");
  btnList?.setAttribute("aria-pressed", "true");
  btnChangelog?.setAttribute("aria-pressed", "false");

  buildLeftList();
}

function setChangeLog(text) {
  const input = $("log-detail");
  if (!input) return;

  input.value = text;
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

function getAdjacentLog(level) {
  const rank = Number(level.rank);
  const sorted = [...demons].sort((a, b) => Number(a.rank) - Number(b.rank));
  const above = sorted.find((item) => Number(item.rank) === rank - 1);
  const below = sorted.find((item) => Number(item.rank) === rank + 1);

  if (rank === 1 && below) {
    return `${level.name} has been placed at #${rank}, below ${below.name}.`;
  }

  if (!above && below) {
    return `${level.name} has been placed at #${rank}, above ${below.name}.`;
  }

  if (above && below) {
    return `${level.name} has been placed at #${rank}, above ${above.name} and below ${below.name}.`;
  }

  if (above) {
    return `${level.name} has been placed at #${rank}, above ${above.name}.`;
  }

  return "";
}

async function addAutomaticLog(detail) {
  if (!detail) return;

  const date = new Date().toISOString().slice(0, 10);

  try {
    await adminRequest("/changelog", "POST", { date, detail });
    await loadChangeLog();
  } catch (error) {
    console.error("Automatic changelog failed:", error);
    setChangeLog(detail);
    alert("레벨 변경은 완료됐지만 자동 Change Log 저장에 실패했습니다. 입력창에서 확인해주세요.");
  }
}

function readLevelForm(prefix, includeRank = true) {
  const level = {
    name: $(`${prefix}-name`)?.value.trim() ?? "",
    publisher: $(`${prefix}-publisher`)?.value.trim() ?? "",
    video: $(`${prefix}-video`)?.value.trim() ?? "",
    gddltier: $(`${prefix}-gddltier`)?.value.trim() ?? "",
    idstier: $(`${prefix}-idstier`)?.value.trim() ?? "",
  };

  if (includeRank) {
    const rankId = prefix === "edit" ? "editRank" : `${prefix}-rank`;
    level.rank = Number($(rankId)?.value);
  }

  if (prefix === "add") {
    level.id = $("add-id")?.value.trim() ?? "";
  }

  return level;
}

function validateLevel(level, includeId = false) {
  const required = [
    ...(includeId ? ["id"] : []),
    "name",
    "publisher",
    "video",
    "gddltier",
    "idstier",
  ];

  for (const key of required) {
    if (!level[key]) {
      alert(`${key} 항목을 입력해주세요.`);
      return false;
    }
  }

  if (!Number.isInteger(level.rank) || level.rank < 1) {
    alert("올바른 순위를 입력해주세요.");
    return false;
  }

  try {
    const url = new URL(level.video);
    if (url.protocol !== "https:") throw new Error("HTTPS required");
  } catch {
    alert("Video에는 올바른 HTTPS URL을 입력해주세요.");
    return false;
  }

  return true;
}

async function handleAdminLogin() {
  const passwordInput = $("developer-password");
  const errorElement = $("developer-login-error");
  const password = passwordInput?.value ?? "";

  if (!password) {
    if (errorElement) errorElement.textContent = "비밀번호를 입력해주세요.";
    return;
  }

  const loginButton = $("developer-login-button");
  if (loginButton) loginButton.disabled = true;

  try {
    const response = await fetch(`${ADMIN_API_URL}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.token) {
      throw new Error(data.error || "잘못된 비밀번호입니다.");
    }

    developerToken = data.token;
    if ($("developer-login")) $("developer-login").style.display = "none";
    if (passwordInput) passwordInput.value = "";
    if (errorElement) errorElement.textContent = "";

    if (developerPage) developerPage.style.display = "block";
    mainPage?.classList.remove("active");
    listPage?.classList.remove("active");
  } catch (error) {
    if (errorElement) errorElement.textContent =
      error.message || "로그인 서버에 연결할 수 없습니다.";
  } finally {
    if (loginButton) loginButton.disabled = false;
  }
}

function bindEvents() {
  $("developer-button")?.addEventListener("click", () => {
    const modal = $("developer-login");
    if (modal) modal.style.display = "flex";
    $("developer-password")?.focus();
  });

  $("developer-login-close")?.addEventListener("click", () => {
    if ($("developer-login")) $("developer-login").style.display = "none";
    if ($("developer-password")) $("developer-password").value = "";
    if ($("developer-login-error")) $("developer-login-error").textContent = "";
  });

  $("developer-login-button")?.addEventListener("click", handleAdminLogin);
  $("developer-password")?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") handleAdminLogin();
  });

  btnMain?.addEventListener("click", showMain);
  btnList?.addEventListener("click", showList);
  $("view-list-btn")?.addEventListener("click", showList);

  btnChangelog?.addEventListener("click", async () => {
    mainPage?.classList.remove("active");
    listPage?.classList.add("active");
    await loadChangeLog();
  });

  searchInput?.addEventListener("input", buildLeftList);

  $("add-level-button")?.addEventListener("click", async () => {
    const level = readLevelForm("add");

    if (!validateLevel(level, true)) return;

    showLoading("레벨 추가중...");

    try {
      await adminRequest("/levels", "POST", level);
      await loadLevels(false);

      const added = demons.find((item) => String(item.id) === String(level.id));
      if (added) await addAutomaticLog(getAdjacentLog(added));

      alert("Level added!");
    } catch (error) {
      showError(error.message || "레벨 추가 중 오류가 발생했습니다.", error);
    } finally {
      hideLoading();
    }
  });

  $("load-edit-level")?.addEventListener("click", async () => {
    const id = $("edit-id")?.value.trim();

    if (!id) {
      alert("Level ID를 입력하세요.");
      return;
    }

    try {
      const rows = await readSupabase(
        "levels",
        `select=*&id=eq.${encodeURIComponent(id)}&limit=1`,
      );

      const level = rows[0];
      if (!level) {
        alert("Level not found.");
        return;
      }

      $("editRank").value = level.rank ?? "";
      $("edit-name").value = level.name ?? "";
      $("edit-publisher").value = level.publisher ?? "";
      $("edit-video").value = level.video ?? "";
      $("edit-gddltier").value = level.gddltier ?? "";
      $("edit-idstier").value = level.idstier ?? "";
    } catch (error) {
      showError("레벨 정보를 불러오지 못했습니다.", error);
    }
  });

  $("edit-level-button")?.addEventListener("click", async () => {
    const id = $("edit-id")?.value.trim();
    const oldLevel = demons.find((item) => String(item.id) === String(id));

    if (!id || !oldLevel) {
      alert("수정할 레벨을 찾을 수 없습니다.");
      return;
    }

    const level = readLevelForm("edit");
    if (!validateLevel(level)) return;

    const oldRank = Number(oldLevel.rank);
    showLoading("레벨 업데이트중...");

    try {
      await adminRequest(`/levels/${encodeURIComponent(id)}`, "PUT", level);
      await loadLevels(false);

      const updated = demons.find((item) => String(item.id) === String(id));
      if (updated && oldRank !== Number(updated.rank)) {
        await addAutomaticLog(getAdjacentLog(updated));
      }

      alert("Level updated!");
    } catch (error) {
      showError(error.message || "레벨 수정 중 오류가 발생했습니다.", error);
    } finally {
      hideLoading();
    }
  });

  $("add-log-button")?.addEventListener("click", async () => {
    const log = {
      date: $("log-date")?.value.trim(),
      detail: $("log-detail")?.value.trim(),
    };

    if (!log.date || !log.detail) {
      alert("날짜와 내용을 모두 입력해주세요.");
      return;
    }

    try {
      await adminRequest("/changelog", "POST", log);
      $("log-date").value = "";
      $("log-detail").value = "";
      await loadChangeLog();
      alert("Change Log added!");
    } catch (error) {
      showError(error.message || "Change Log 저장에 실패했습니다.", error);
    }
  });

  $("developer-logout")?.addEventListener("click", () => {
    developerToken = null;
    if (developerPage) developerPage.style.display = "none";
    showMain();
  });

  $("delete-level-button")?.addEventListener("click", async () => {
    const id = $("delete-id")?.value.trim();

    if (!id) {
      alert("Level ID를 입력해주세요.");
      return;
    }

    const target = demons.find((item) => String(item.id) === String(id));
    if (!target) {
      alert("해당 레벨을 찾을 수 없습니다.");
      return;
    }

    if (!confirm(`정말 "${target.name}" (#${target.rank}) 레벨을 삭제하시겠습니까?`)) {
      return;
    }

    showLoading("레벨 제거중...");

    try {
      const deletedName = target.name;
      const deletedRank = Number(target.rank);

      await adminRequest(`/levels/${encodeURIComponent(id)}`, "DELETE");
      $("delete-id").value = "";

      await loadLevels(false);

      await addAutomaticLog(
        `${deletedName} has been removed from the list at #${deletedRank}.`,
      );

      alert(`"${deletedName}" 레벨이 삭제되었습니다.`);
    } catch (error) {
      showError(error.message || "레벨 삭제에 실패했습니다.", error);
    } finally {
      hideLoading();
    }
  });

  $("log-detail") &&
    document.querySelectorAll(".log-template").forEach((button) => {
      button.addEventListener("click", () => {
        const input = $("log-detail");
        input.value = button.dataset.template || "";
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      });
    });

  if (toggleListBtn && leftPanel) {
    const updateToggleButtonPosition = () => {
      if (leftPanel.classList.contains("list-hidden")) {
        toggleListBtn.style.left = "0px";
      } else {
        toggleListBtn.style.left = `${leftPanel.getBoundingClientRect().right}px`;
      }
    };

    toggleListBtn.addEventListener("click", () => {
      const hidden = leftPanel.classList.toggle("list-hidden");
      toggleListBtn.textContent = hidden ? "›" : "‹";
      toggleListBtn.setAttribute("aria-label", hidden ? "Show List" : "Hide List");
      requestAnimationFrame(updateToggleButtonPosition);
    });

    window.addEventListener("resize", updateToggleButtonPosition);

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(updateToggleButtonPosition);
      observer.observe(leftPanel);
    }

    window.addEventListener("load", () => {
      requestAnimationFrame(updateToggleButtonPosition);
    });

    requestAnimationFrame(updateToggleButtonPosition);
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  mapList = $("map-list");
  mapDetailsDiv = $("map-details");
  changeLogDiv = $("change-log");

  btnMain = $("btn-main");
  btnList = $("btn-list");
  btnChangelog = $("btn-changelog");

  mainPage = $("main-page");
  listPage = $("list-page");
  developerPage = $("developer-page");

  searchInput = $("search-input");
  loadingScreen = $("loading-screen");
  loadingText = $("loading-text");
  leftPanel = $("left-panel");
  toggleListBtn = $("toggle-list-btn");

  if (
    SUPABASE_URL.includes("YOUR_PROJECT_ID") ||
    SUPABASE_ANON_KEY.includes("YOUR_SUPABASE")
  ) {
    console.error("Set SUPABASE_URL and SUPABASE_ANON_KEY in script.js.");
    alert("script.js의 Supabase URL과 공개 키를 먼저 설정해주세요.");
    return;
  }

  bindEvents();
  showMain();

  await loadLevels();
});
