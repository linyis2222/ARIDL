// ARIDL frontend - Supabase REST + Edge Function
// Configure these public values before deployment.
const SUPABASE_URL = "https://mmxwlpvginfsgpdpokie.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_TAL0_6diZKq05GYb55D1qQ_PKfm8Cm_";
const ADMIN_API_URL = `${SUPABASE_URL}/functions/v1/admin-api`;

let demons = [];
let changeLog = [];
let developerToken = null;

const loadingMessages = [
  "사이트 로딩중...", "글렁거스 쓰다듬는중...", "글렁거스 털 정리중...",
  "먼지 터는중...", "사이트 정리중...", "빗자루질중...",
];
const $ = (id) => document.getElementById(id);

let mapList, mapDetailsDiv, changeLogDiv;
let btnMain, btnList, btnChangelog, mainPage, listPage, developerPage;
let searchInput, loadingScreen, loadingText, leftPanel, toggleListBtn;

let selectedLevelId = null;
const pendingLevelChanges = new Map();
let editModal = null;
let saveModal = null;
let saveBar = null;

// GDDL API cache
const gddlCache = new Map();
const gddlRequests = new Map();

async function fetchGddlInfo(id) {
    if (gddlCache.has(id)) {
        return gddlCache.get(id);
    }

    if (gddlRequests.has(id)) {
        return gddlRequests.get(id);
    }

    const request = (async () => {
        try {
            const response = await fetch(
                `${SUPABASE_URL}/functions/v1/gddl-proxy/${id}`,
                {
                    method: "GET",
                    headers: {
                        apikey: SUPABASE_ANON_KEY,
                    },
                }
            );

            if (!response.ok) {
                const error = await response.json().catch(() => ({}));

                throw new Error(
                    error.details ||
                    error.error ||
                    `HTTP ${response.status}`
                );
            }

            const data = await response.json();

            if (
                !data?.Meta ||
                Number(data.Meta.ID) !== Number(id) ||
                typeof data.Rating !== "number"
            ) {
                throw new Error("Invalid GDDL response");
            }

            const result = {
                tier: Math.round(data.Rating),
                rating: data.Rating,
                enjoyment: data.Enjoyment,
                ratingCount: data.RatingCount,
                enjoymentCount: data.EnjoymentCount,
                difficulty: data.Meta.Difficulty,
            };

            gddlCache.set(id, result);

            return result;
        } catch (error) {
            console.error("GDDL API error:", error);
            throw error;
        } finally {
            gddlRequests.delete(id);
        }
    })();

    gddlRequests.set(id, request);

    return request;
}

async function updateGddlInfo(levelId) {
  const tierElement = $("map-gddltier");
  const enjoymentElement = $("map-gddl-enjoyment");

  if (!tierElement) return;

  setGddlInfoText(tierElement, "GDDL TIER", "Loading...");
  if (enjoymentElement) {
    setGddlInfoText(enjoymentElement, "ENJOYMENT", "Loading...");
  }

  try {
    const info = await fetchGddlInfo(levelId);

    // Prevent an old request from overwriting the newly selected level.
    if (String(selectedLevelId) !== String(levelId)) return;

    setGddlInfoText(
      tierElement,
      "GDDL TIER",
      `Tier ${info.tier} (${info.rating.toFixed(2)})`
    );

    if (enjoymentElement) {
      const enjoyment = Number.isFinite(info.enjoyment)
        ? info.enjoyment.toFixed(2)
        : "N/A";

      setGddlInfoText(
        enjoymentElement,
        "ENJOYMENT",
        `${enjoyment} (${info.enjoymentCount ?? 0} ratings)`
      );
    }
  } catch (error) {
    console.error("GDDL API error:", error);

    if (String(selectedLevelId) !== String(levelId)) return;

    setGddlInfoText(tierElement, "GDDL TIER", "Unavailable");

    if (enjoymentElement) {
      setGddlInfoText(enjoymentElement, "ENJOYMENT", "Unavailable");
    }
  }
}

function setGddlInfoText(element, label, value) {
  if (!element) return;

  const tag = document.createElement("span");
  tag.className = "tag";
  tag.textContent = label;

  const content = document.createElement("span");
  content.className = "value";
  content.textContent = value;

  element.replaceChildren(tag, content);
}

function getEffectiveLevel(level) {
  if (!level) return null;
  const changes = pendingLevelChanges.get(String(level.id));
  return changes ? { ...level, ...changes } : level;
}

function localDateString() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

function showLoading(message = null) {
  if (!loadingScreen || !loadingText) return;
  loadingText.textContent = message || loadingMessages[Math.floor(Math.random() * loadingMessages.length)];
  loadingScreen.classList.remove("hidden");
}
function hideLoading() { loadingScreen?.classList.add("hidden"); }
function showError(message, error) { console.error(error); alert(message); }

async function readSupabase(table, query = "") {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.message || data?.hint || `Supabase read failed (${response.status})`);
  return data;
}

async function adminRequest(path, method = "GET", body = undefined) {
  if (!developerToken) throw new Error("관리자 로그인이 필요합니다.");
  const response = await fetch(`${ADMIN_API_URL}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${developerToken}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) expireAdminSession();
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}

function expireAdminSession() {
  developerToken = null;
  pendingLevelChanges.clear();
  saveBar?.remove();
  editModal?.remove();
  saveModal?.remove();
  if (developerPage) developerPage.style.display = "none";
  renderLevelEditButton(getSelectedOriginalLevel());
}

function getSelectedOriginalLevel() {
  return demons.find((level) => String(level.id) === String(selectedLevelId)) || null;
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
  const filtered = keyword
    ? demons.filter((level) => String(level.name).toLowerCase().includes(keyword))
    : demons;

  const selectedStillVisible = filtered.some((level) => String(level.id) === String(selectedLevelId));
  let firstItem = null;
  let selectedItem = null;

  filtered.forEach((original) => {
    const level = getEffectiveLevel(original);
    const rank = Number(level.rank);

    if (!keyword) {
      const label = rank === 1 ? "Main List (#1 ~ #75)" : rank === 76 ? "Extended List (#76 ~ #150)" : rank === 151 ? "Legacy List (#151 ~)" : null;
      if (label) {
        const separator = document.createElement("li");
        separator.textContent = label;
        separator.classList.add("separator");
        mapList.appendChild(separator);
      }
    }

    const item = document.createElement("li");
    item.dataset.levelId = String(level.id);
    const rankSpan = document.createElement("span");
    rankSpan.textContent = `#${rank}`;
    rankSpan.className = "rank";
    const nameSpan = document.createElement("span");
    nameSpan.textContent = level.name ?? "";
    nameSpan.className = "name";
    nameSpan.addEventListener("click", () => selectMap(original, item));
    item.append(rankSpan, nameSpan);
    item.addEventListener("click", (event) => {
      if (event.target !== nameSpan) selectMap(original, item);
    });
    mapList.appendChild(item);

    if (!firstItem) firstItem = { original, item };
    if (String(level.id) === String(selectedLevelId)) selectedItem = { original, item };
  });

  const choice = selectedStillVisible && selectedItem ? selectedItem : firstItem;
  if (choice) selectMap(choice.original, choice.item);
  else {
    selectedLevelId = null;
    if (mapDetailsDiv) mapDetailsDiv.style.display = "none";
    if (mapList) mapList.querySelectorAll("li").forEach((item) => item.classList.remove("active"));
  }
  renderSaveBar();
}

function renderLevelEditButton(level) {
  $("map-edit-button")?.remove();
  if (!developerToken || !level) return;
  const button = document.createElement("button");
  button.id = "map-edit-button";
  button.type = "button";
  button.textContent = "변경";
  button.addEventListener("click", () => openLevelEditor(level));
  $("map-name")?.insertAdjacentElement("afterend", button);
}

function openLevelEditor(originalLevel) {
  if (!developerToken) return;
  const level = getEffectiveLevel(originalLevel);
  const fields = [
    { key: "rank", label: "Rank", type: "number" },
    { key: "name", label: "Level Name" },
    { key: "publisher", label: "Publisher" },
    { key: "video", label: "YouTube Embed URL (optional)" },
    { key: "idstier", label: "IDS Tier" },
  ];

  editModal?.remove();
  editModal = document.createElement("div");
  editModal.className = "aridl-modal-overlay";
  const panel = document.createElement("div");
  panel.className = "aridl-modal";
  const title = document.createElement("h2");
  title.textContent = `Edit ${level.name}`;
  const description = document.createElement("p");
  description.textContent = "변경사항은 최종 저장 전까지 서버에 반영되지 않습니다.";
  const form = document.createElement("form");
  form.className = "aridl-edit-form";

  fields.forEach(({ key, label, type = "text" }) => {
    const wrapper = document.createElement("label");
    wrapper.className = "aridl-field";
    const caption = document.createElement("span");
    caption.textContent = label;
    const input = document.createElement("input");
    input.name = key;
    input.type = type;
    input.value = level[key] ?? "";
    if (key === "rank") { input.min = "1"; input.step = "1"; }
    wrapper.append(caption, input);
    form.appendChild(wrapper);
  });

  const actions = document.createElement("div");
  actions.className = "aridl-modal-actions";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "취소";
  cancel.className = "aridl-secondary-button";
  cancel.addEventListener("click", () => editModal?.remove());
  const apply = document.createElement("button");
  apply.type = "submit";
  apply.textContent = "적용";
  apply.className = "aridl-primary-button";
  actions.append(cancel, apply);
  form.appendChild(actions);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());
    data.rank = Number(data.rank);
    data.name = data.name.trim();
    data.publisher = data.publisher.trim();
    data.video = data.video.trim();
    data.idstier = data.idstier.trim();

    if (!data.name || !data.publisher) return alert("이름과 제작자를 입력해주세요.");
    if (!Number.isSafeInteger(data.rank) || data.rank < 1 || data.rank > demons.length) return alert(`순위는 1부터 ${demons.length} 사이로 입력해주세요.`);
    if (data.video && !isHttpsUrl(data.video)) return alert("영상 URL은 올바른 HTTPS 주소여야 합니다.");

    const original = demons.find((item) => String(item.id) === String(level.id));
    if (!original) return alert("원본 레벨을 찾을 수 없습니다.");
    const normalizedOriginal = normalizeEditableLevel(original);
    const normalizedUpdated = normalizeEditableLevel(data);
    const changed = Object.keys(normalizedUpdated).some((key) => normalizedUpdated[key] !== normalizedOriginal[key]);

    if (changed) pendingLevelChanges.set(String(level.id), normalizedUpdated);
    else pendingLevelChanges.delete(String(level.id));

    editModal?.remove();
    buildLeftList();
  });

  panel.append(title, description, form);
  editModal.appendChild(panel);
  document.body.appendChild(editModal);
}

function normalizeEditableLevel(level) {
  return {
    rank: Number(level.rank),
    name: String(level.name ?? "").trim(),
    publisher: String(level.publisher ?? "").trim(),
    video: String(level.video ?? "").trim(),
    idstier: String(level.idstier ?? "").trim(),
  };
}

function isHttpsUrl(value) {
  try { return new URL(value).protocol === "https:"; } catch { return false; }
}

function renderSaveBar() {
  saveBar?.remove();
  saveBar = null;
  if (!developerToken || pendingLevelChanges.size === 0) return;
  saveBar = document.createElement("div");
  saveBar.id = "aridl-save-bar";
  const info = document.createElement("span");
  info.textContent = `${pendingLevelChanges.size}개의 레벨 변경사항`;
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "변경사항 저장";
  button.addEventListener("click", openSaveModal);
  saveBar.append(info, button);
  document.body.appendChild(saveBar);
}

function openSaveModal() {
  if (!developerToken || pendingLevelChanges.size === 0) return;
  saveModal?.remove();
  saveModal = document.createElement("div");
  saveModal.className = "aridl-modal-overlay";
  const panel = document.createElement("div");
  panel.className = "aridl-modal aridl-save-modal";
  const title = document.createElement("h2");
  title.textContent = "변경사항 저장";
  const description = document.createElement("p");
  description.textContent = "아래 변경사항을 확인한 뒤 한 번에 저장합니다.";
  const listTitle = document.createElement("h3");
  listTitle.textContent = "수정된 레벨";
  const list = document.createElement("div");
  list.className = "aridl-pending-list";

  for (const [id, changes] of pendingLevelChanges) {
    const original = demons.find((level) => String(level.id) === id);
    const item = document.createElement("div");
    item.className = "aridl-pending-item";
    const name = document.createElement("strong");
    name.textContent = original?.name ?? id;
    const details = document.createElement("span");
    details.textContent = `→ ${changes.name} (#${changes.rank})`;
    item.append(name, details);
    list.appendChild(item);
  }

  const logTitle = document.createElement("h3");
  logTitle.textContent = "Changelog 추가 (선택)";
  const date = document.createElement("input");
  date.type = "date";
  date.value = localDateString();
  date.className = "aridl-input";
  const detail = document.createElement("textarea");
  detail.placeholder = "이번 변경사항에 대한 설명 (선택 사항)";
  detail.className = "aridl-textarea";
  const hint = document.createElement("p");
  hint.className = "aridl-hint";
  hint.textContent = "Changelog를 작성하지 않으면 레벨 정보만 저장됩니다.";
  const actions = document.createElement("div");
  actions.className = "aridl-modal-actions";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "취소";
  cancel.className = "aridl-secondary-button";
  cancel.addEventListener("click", () => saveModal?.remove());
  const confirmButton = document.createElement("button");
  confirmButton.type = "button";
  confirmButton.textContent = "최종 저장";
  confirmButton.className = "aridl-primary-button";

  confirmButton.addEventListener("click", async () => {
    if (!developerToken || pendingLevelChanges.size === 0) return;
    const logDetail = detail.value.trim();
    if (logDetail && !date.value) return alert("Changelog 날짜를 입력해주세요.");
    confirmButton.disabled = true;
    cancel.disabled = true;
    confirmButton.textContent = "저장 중...";

    try {
      const changes = [...pendingLevelChanges.entries()].map(([id, fields]) => ({ id, ...fields }));
      // The Edge Function delegates this entire operation to one PostgreSQL transaction.
      await adminRequest("/levels/batch", "POST", {
        changes,
        changelog: logDetail ? { date: date.value, detail: logDetail } : null,
      });

      pendingLevelChanges.clear();
      saveModal?.remove();
      saveModal = null;
      await loadLevels(false);
      if (logDetail) await loadChangeLog();
      renderSaveBar();
      alert("변경사항이 모두 저장되었습니다!");
    } catch (error) {
      console.error("Batch save failed:", error);
      alert(`저장에 실패했습니다. 서버의 변경사항은 트랜잭션으로 처리되어 전체 취소됩니다.\n${error.message}`);
      confirmButton.disabled = false;
      cancel.disabled = false;
      confirmButton.textContent = "다시 저장";
    }
  });

  actions.append(cancel, confirmButton);
  panel.append(title, description, listTitle, list, logTitle, date, detail, hint, actions);
  saveModal.appendChild(panel);
  document.body.appendChild(saveModal);
}

function selectMap(originalLevel, item) {
  if (!originalLevel) return;
  selectedLevelId = String(originalLevel.id);
  const level = getEffectiveLevel(originalLevel);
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

  if ($("map-rank")) $("map-rank").textContent = `#${level.rank}`;
  if ($("map-name")) $("map-name").textContent = level.name ?? "";
  renderLevelEditButton(level);
  setInfo($("map-publisher"), "PUBLISHER", level.publisher);
  setInfo($("map-id"), "ID", level.id);
  setInfo($("map-idstier"), "IDS Tier", level.idstier);
  updateGddlInfo(level.id);
  const videoContainer = $("map-video");
  if (videoContainer) {
    videoContainer.replaceChildren();
    if (level.video && isHttpsUrl(level.video)) {
      const iframe = document.createElement("iframe");
      iframe.src = new URL(level.video).href;
      iframe.allowFullscreen = true;
      iframe.title = `${level.name} video`;
      iframe.referrerPolicy = "strict-origin-when-cross-origin";
      videoContainer.appendChild(iframe);
    } else if (level.video) {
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
  if (rank === 1 && below) return `${level.name} has been placed at #${rank}, above ${below.name}.`;
  if (!above && below) return `${level.name} has been placed at #${rank}, above ${below.name}.`;
  if (above && below) return `${level.name} has been placed at #${rank}, above ${above.name} and below ${below.name}.`;
  if (above) return `${level.name} has been placed at #${rank}, above ${above.name}.`;
  return "";
}
async function addAutomaticLog(detail) {
  if (!detail) return;
  try {
    await adminRequest("/changelog", "POST", { date: localDateString(), detail });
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
    idstier: $(`${prefix}-idstier`)?.value.trim() ?? "",
  };

  if (includeRank) {
    level.rank = Number(
      $(prefix === "edit" ? "editRank" : `${prefix}-rank`)?.value
    );
  }

  if (prefix === "add") {
    level.id = $("add-id")?.value.trim() ?? "";
  }

  return level;
}

function validateLevel(level, includeId = false) {
  if (includeId && !level.id) return alert("ID 항목을 입력해주세요."), false;
  if (!level.name || !level.publisher) return alert("이름과 제작자를 입력해주세요."), false;
  if (!Number.isSafeInteger(level.rank) || level.rank < 1) return alert("올바른 순위를 입력해주세요."), false;
  if (level.video && !isHttpsUrl(level.video)) return alert("Video에는 올바른 HTTPS URL을 입력해주세요."), false;
  return true;
}

async function handleAdminLogin() {
  const passwordInput = $("developer-password");
  const errorElement = $("developer-login-error");
  const password = passwordInput?.value ?? "";
  if (!password) { if (errorElement) errorElement.textContent = "비밀번호를 입력해주세요."; return; }
  const loginButton = $("developer-login-button");
  if (loginButton) loginButton.disabled = true;
  try {
    const response = await fetch(`${ADMIN_API_URL}/login`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.token) throw new Error(data.error || "잘못된 비밀번호입니다.");
    developerToken = data.token;
    if ($("developer-login")) $("developer-login").style.display = "none";
    if (passwordInput) passwordInput.value = "";
    if (errorElement) errorElement.textContent = "";
    if (developerPage) developerPage.style.display = "none";
    renderLevelEditButton(getSelectedOriginalLevel());
    renderSaveBar();
    alert("관리자 로그인에 성공했습니다. 레벨 목록에서 '변경' 버튼을 사용할 수 있습니다.");
  } catch (error) {
    if (errorElement) errorElement.textContent = error.message || "로그인 서버에 연결할 수 없습니다.";
  } finally {
    if (loginButton) loginButton.disabled = false;
  }
}

function bindEvents() {
  $("developer-button")?.addEventListener("click", () => {
    if (developerToken) {
      if (developerPage) {
        const isVisible = developerPage.style.display === "block";
        developerPage.style.display = isVisible ? "none" : "block";
        if (!isVisible) developerPage.scrollIntoView({ behavior: "smooth" });
      }
      return;
    }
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
  $("developer-password")?.addEventListener("keydown", (event) => { if (event.key === "Enter") handleAdminLogin(); });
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
    } catch (error) { showError(error.message || "레벨 추가 중 오류가 발생했습니다.", error); }
    finally { hideLoading(); }
  });

  $("load-edit-level")?.addEventListener("click", async () => {
    const id = $("edit-id")?.value.trim();
    if (!id) return alert("Level ID를 입력하세요.");
    try {
      const rows = await readSupabase("levels", `select=*&id=eq.${encodeURIComponent(id)}&limit=1`);
      const level = rows[0];
      if (!level) return alert("Level not found.");
      $("editRank").value = level.rank ?? "";
      $("edit-name").value = level.name ?? "";
      $("edit-publisher").value = level.publisher ?? "";
      $("edit-video").value = level.video ?? "";
      $("edit-idstier").value = level.idstier ?? "";
    } catch (error) { showError("레벨 정보를 불러오지 못했습니다.", error); }
  });

  $("edit-level-button")?.addEventListener("click", async () => {
    const id = $("edit-id")?.value.trim();
    const oldLevel = demons.find((item) => String(item.id) === String(id));
    if (!id || !oldLevel) return alert("수정할 레벨을 찾을 수 없습니다.");
    const level = readLevelForm("edit");
    if (!validateLevel(level)) return;
    showLoading("레벨 업데이트중...");
    try {
      await adminRequest(`/levels/${encodeURIComponent(id)}`, "PUT", level);
      await loadLevels(false);
      const updated = demons.find((item) => String(item.id) === String(id));
      if (updated) await addAutomaticLog(getAdjacentLog(updated));
      alert("Level updated!");
    } catch (error) { showError(error.message || "레벨 수정 중 오류가 발생했습니다.", error); }
    finally { hideLoading(); }
  });

  $("add-log-button")?.addEventListener("click", async () => {
    const log = { date: $("log-date")?.value.trim(), detail: $("log-detail")?.value.trim() };
    if (!log.date || !log.detail) return alert("날짜와 내용을 모두 입력해주세요.");
    try {
      await adminRequest("/changelog", "POST", log);
      $("log-date").value = "";
      $("log-detail").value = "";
      await loadChangeLog();
      alert("Change Log added!");
    } catch (error) { showError(error.message || "Change Log 저장에 실패했습니다.", error); }
  });

  $("developer-logout")?.addEventListener("click", () => {
    developerToken = null;
    pendingLevelChanges.clear();
    saveBar?.remove(); saveBar = null;
    editModal?.remove(); saveModal?.remove();
    if (developerPage) developerPage.style.display = "none";
    renderLevelEditButton(getSelectedOriginalLevel());
    buildLeftList();
    showMain();
  });

  $("delete-level-button")?.addEventListener("click", async () => {
    const id = $("delete-id")?.value.trim();
    if (!id) return alert("Level ID를 입력해주세요.");
    const target = demons.find((item) => String(item.id) === String(id));
    if (!target) return alert("해당 레벨을 찾을 수 없습니다.");
    if (!confirm(`정말 "${target.name}" (#${target.rank}) 레벨을 삭제하시겠습니까?`)) return;
    showLoading("레벨 제거중...");
    try {
      await adminRequest(`/levels/${encodeURIComponent(id)}`, "DELETE");
      $("delete-id").value = "";
      pendingLevelChanges.delete(String(id));
      await loadLevels(false);
      await addAutomaticLog(`${target.name} has been removed from the list at #${target.rank}.`);
      alert(`"${target.name}" 레벨이 삭제되었습니다.`);
    } catch (error) { showError(error.message || "레벨 삭제에 실패했습니다.", error); }
    finally { hideLoading(); }
  });

  document.querySelectorAll(".log-template").forEach((button) => {
    button.addEventListener("click", () => setChangeLog(button.dataset.template || ""));
  });

  if (toggleListBtn && leftPanel) {
    const updatePosition = () => {
      toggleListBtn.style.left = leftPanel.classList.contains("list-hidden") ? "0px" : `${leftPanel.getBoundingClientRect().right}px`;
    };
    toggleListBtn.addEventListener("click", () => {
      const hidden = leftPanel.classList.toggle("list-hidden");
      toggleListBtn.textContent = hidden ? "›" : "‹";
      toggleListBtn.setAttribute("aria-label", hidden ? "Show List" : "Hide List");
      requestAnimationFrame(updatePosition);
    });
    window.addEventListener("resize", updatePosition);
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(updatePosition).observe(leftPanel);
    requestAnimationFrame(updatePosition);
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  mapList = $("map-list");
  mapDetailsDiv = $("map-details");
  changeLogDiv = $("change-log");
  btnMain = $("btn-main"); btnList = $("btn-list"); btnChangelog = $("btn-changelog");
  mainPage = $("main-page"); listPage = $("list-page"); developerPage = $("developer-page");
  searchInput = $("search-input"); loadingScreen = $("loading-screen"); loadingText = $("loading-text");
  leftPanel = $("left-panel"); toggleListBtn = $("toggle-list-btn");

  if (!SUPABASE_URL.startsWith("https://") || !SUPABASE_ANON_KEY || SUPABASE_ANON_KEY.includes("PASTE_YOUR_EXISTING")) {
    alert("script.js의 Supabase URL과 공개 키를 설정해주세요.");
    return;
  }
  bindEvents();
  showMain();
  await loadLevels();
});
