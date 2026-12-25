/* =====================================================================
   バドミントン部 体組成・練習記録 (v2)
   タブ切り替え / タイミング絞り込み / 平均ライン＆横スクロール /
   タップ詳細 / カレンダー色分け＆即入力 / メニュー集計 / PWA対応
   ===================================================================== */

(() => {
  "use strict";

  // 既存データ互換のため同じキーを維持
  const STORAGE_KEY = "badminton_body_tracker_v1";
  const SETTINGS_KEY = "badminton_body_tracker_settings_v1";

  const TIMING_OPTIONS = ["朝", "練習前", "練習後", "夜（風呂前）", "夜（風呂後）"];
  const TIMING_FILTER_ALL = "__ALL__";
  const TIMING_FILTER_NONE = "__NONE__";

  const MENU_OPTIONS = [
    "基礎打ち",
    "フットワーク",
    "ノック",
    "パターン練習",
    "ゲーム練習",
    "体幹・筋トレ",
    "ランニング",
    "ストレッチ",
    "試合",
    "休養"
  ];

  const NONE_SORENESS = "特になし";
  const SORENESS_OPTIONS = [
    "特になし",
    "首・肩",
    "肘",
    "手首",
    "背中・腰",
    "股関節",
    "太もも",
    "膝",
    "ふくらはぎ",
    "足首・足裏"
  ];

  const FATIGUE_META = {
    1: { text: "1：元気・よく動ける", color: "#16a34a" },
    2: { text: "2：少し疲れあり", color: "#65a30d" },
    3: { text: "3：ふつう", color: "#ca8a04" },
    4: { text: "4：かなり疲れあり", color: "#ea580c" },
    5: { text: "5：強い疲れ（しっかり休もう）", color: "#dc2626" }
  };

  const METRICS = [
    { key: "weight", label: "体重", unit: "kg", decimals: 1, trendType: "neutral" },
    { key: "bmi", label: "BMI", unit: "", decimals: 1, trendType: "neutral" },
    { key: "muscle", label: "筋肉量", unit: "kg", decimals: 1, trendType: "neutral" },
    { key: "bone", label: "推定骨量", unit: "kg", decimals: 1, trendType: "neutral" },
    { key: "fat", label: "体脂肪率", unit: "%", decimals: 1, trendType: "neutral" },
    { key: "height", label: "身長", unit: "cm", decimals: 1, trendType: "neutral" },
    { key: "sleep", label: "睡眠時間", unit: "h", decimals: 1, trendType: "higherGood" },
    { key: "fatigue", label: "疲労度", unit: "", decimals: 0, trendType: "lowerGood" }
  ];

  const PERIOD_OPTIONS = [
    { key: "7", label: "7日", days: 7 },
    { key: "30", label: "30日", days: 30 },
    { key: "90", label: "90日", days: 90 },
    { key: "all", label: "全期間", days: null }
  ];

  const CAL_MODES = [
    { key: "activity", label: "練習/休養" },
    { key: "fatigue", label: "疲労度" },
    { key: "soreness", label: "体の張り" },
    { key: "count", label: "件数" }
  ];

  const TAB_SUBTITLES = {
    input: "今日の記録を追加・編集",
    analysis: "期間別まとめ・グラフ・メニュー",
    calendar: "色分けカレンダー・タップ即入力",
    list: "履歴検索・CSV・バックアップ"
  };

  // ---------- ユーティリティ ----------
  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function escapeHtml(str) {
    return String(str ?? "").replace(/[&<>"']/g, (s) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[s]));
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function formatLocalDate(dateObj) {
    return `${dateObj.getFullYear()}-${pad2(dateObj.getMonth() + 1)}-${pad2(dateObj.getDate())}`;
  }

  function parseLocalDate(str) {
    if (!str || !/^\d{4}-\d{2}-\d{2}$/.test(String(str))) return null;
    const [y, m, d] = String(str).split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function getTodayLocal() {
    return formatLocalDate(new Date());
  }

  function getDaysAgoLocal(daysOffset) {
    const now = new Date();
    return formatLocalDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysOffset));
  }

  function isValidNum(val) {
    return val !== null && val !== undefined && val !== "" && Number.isFinite(Number(val));
  }

  function formatSigned(val, decimals = 1, unit = "") {
    if (!Number.isFinite(val)) return "-";
    if (Math.abs(val) < Math.pow(10, -decimals) / 2) return `±0${decimals > 0 ? "." + "0".repeat(decimals) : ""}${unit}`;
    const sign = val > 0 ? "+" : "";
    return `${sign}${val.toFixed(decimals)}${unit}`;
  }

  function formatMetricVal(metric, val) {
    if (!isValidNum(val)) return "-";
    const num = Number(val);
    return `${metric.decimals === 0 ? Math.round(num) : num.toFixed(metric.decimals)}${metric.unit}`;
  }

  function classifyDayRecords(dayRecs) {
    let hasMatch = false;
    let hasPractice = false;
    let hasRest = false;
    let maxFatigue = null;
    let hasSoreIssue = false;
    let hasSoreNone = false;

    dayRecs.forEach((r) => {
      const mTags = Array.isArray(r.menuTags) ? r.menuTags : [];
      if (mTags.includes("試合")) hasMatch = true;
      if (mTags.some((t) => t !== "休養") || (r.menu && String(r.menu).trim() !== "")) {
        hasPractice = true;
      }
      if (mTags.includes("休養")) hasRest = true;

      if (isValidNum(r.fatigue)) {
        const f = Number(r.fatigue);
        if (maxFatigue === null || f > maxFatigue) maxFatigue = f;
      }

      const sTags = Array.isArray(r.soreness) ? r.soreness : [];
      if (sTags.some((t) => t !== NONE_SORENESS)) {
        hasSoreIssue = true;
      } else if (sTags.includes(NONE_SORENESS)) {
        hasSoreNone = true;
      }
    });

    let activity = "data";
    if (hasMatch) activity = "match";
    else if (hasPractice) activity = "practice";
    else if (hasRest) activity = "rest";

    let soreState = "none_selected";
    if (hasSoreIssue) soreState = "issue";
    else if (hasSoreNone) soreState = "ok";

    return { activity, maxFatigue, soreState, hasSoreIssue };
  }

  function normalizeRecord(raw) {
    const numOrNull = (v) => (isValidNum(v) ? Number(v) : null);
    return {
      id: raw.id !== undefined && raw.id !== null ? raw.id : Date.now() + Math.floor(Math.random() * 1000),
      date: typeof raw.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : getTodayLocal(),
      timing: typeof raw.timing === "string" ? raw.timing : "",
      height: numOrNull(raw.height),
      weight: numOrNull(raw.weight),
      bmi: numOrNull(raw.bmi),
      muscle: numOrNull(raw.muscle),
      bone: numOrNull(raw.bone),
      fat: numOrNull(raw.fat),
      sleep: numOrNull(raw.sleep),
      fatigue: numOrNull(raw.fatigue),
      soreness: Array.isArray(raw.soreness) ? raw.soreness.map(String) : [],
      menuTags: Array.isArray(raw.menuTags) ? raw.menuTags.map(String) : [],
      menu: typeof raw.menu === "string" ? raw.menu : "",
      note: typeof raw.note === "string" ? raw.note : ""
    };
  }

  function sortRecordsArray(arr) {
    arr.sort((a, b) => {
      const dateCmp = String(a.date || "").localeCompare(String(b.date || ""));
      if (dateCmp !== 0) return dateCmp;
      return Number(a.id || 0) - Number(b.id || 0);
    });
  }

  // ---------- 状態 ----------
  const rawLoaded = loadJson(STORAGE_KEY, []);
  let records = Array.isArray(rawLoaded) ? rawLoaded.map(normalizeRecord) : [];
  sortRecordsArray(records);

  let settings = Object.assign(
    {
      autoBmi: true,
      lastHeight: "",
      showAvgLine: true,
      chartWide: false,
      calMode: "activity",
      period: "30"
    },
    loadJson(SETTINGS_KEY, {})
  );

  let activeTab = "input";
  let editingId = null;

  // フォーム選択状態
  let selectedTiming = "";
  let selectedFatigue = null;
  let selectedMenus = new Set();
  let selectedSoreness = new Set();

  // 分析タブ状態
  let analysisPeriod = PERIOD_OPTIONS.some((p) => p.key === settings.period) ? settings.period : "30";
  let analysisTiming = TIMING_FILTER_ALL;
  let showAvgLine = Boolean(settings.showAvgLine);
  let chartWideMode = Boolean(settings.chartWide);
  let chartInstance = null;
  let lastChartPoints = [];
  let lastChartMetricKey = "weight";
  let lastChartAvg = null;

  // タップ vs 横スクロール判定
  let pointerStartX = 0;
  let pointerStartY = 0;
  let lastPointerMoved = 0;

  // カレンダータブ状態
  const todayObj = new Date();
  let calYear = todayObj.getFullYear();
  let calMonth = todayObj.getMonth(); // 0-indexed
  let calMode = CAL_MODES.some((m) => m.key === settings.calMode) ? settings.calMode : "activity";
  let selectedCalDate = null;

  // 一覧タブ状態
  let listSortDesc = true;

  // PWAインストールイベント
  let deferredInstallPrompt = null;

  // ---------- DOM参照 ----------
  const headerSubtitle = document.getElementById("headerSubtitle");
  const dateInput = document.getElementById("date");
  const heightInput = document.getElementById("height");
  const weightInput = document.getElementById("weight");
  const bmiInput = document.getElementById("bmi");
  const autoBmiToggle = document.getElementById("autoBmiToggle");
  const autoBmiBadge = document.getElementById("autoBmiBadge");
  const autoBmiHint = document.getElementById("autoBmiHint");
  const chartMetricSelect = document.getElementById("chartMetric");
  const avgLineToggleBtn = document.getElementById("avgLineToggle");
  const chartSpacingBtn = document.getElementById("chartSpacingBtn");
  const chartScrollWrap = document.getElementById("chartScrollWrap");
  const chartInner = document.getElementById("chartInner");
  const chartCanvas = document.getElementById("trendChart");
  const chartScrollHint = document.getElementById("chartScrollHint");
  const chartEmptyState = document.getElementById("chartEmptyState");
  const listSearchInput = document.getElementById("listSearch");
  const listTimingFilter = document.getElementById("listTimingFilter");
  const listMenuFilter = document.getElementById("listMenuFilter");
  const listSortBtn = document.getElementById("listSortBtn");
  const detailModal = document.getElementById("detailModal");
  const detailModalTitle = document.getElementById("detailModalTitle");
  const detailModalBody = document.getElementById("detailModalBody");
  const detailModalFooter = document.getElementById("detailModalFooter");

  // 初期値セット
  dateInput.value = getTodayLocal();
  if (settings.lastHeight !== "" && settings.lastHeight !== null && settings.lastHeight !== undefined) {
    heightInput.value = settings.lastHeight;
  }

  function saveRecords() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  }

  function saveSettings() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }

  let toastTimer = null;
  function showToast(message) {
    const toast = document.getElementById("toast");
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2300);
  }

  // ---------- ボトムシートモーダル ----------
  function openModal({ title, bodyEl, footerEl }) {
    detailModalTitle.textContent = title || "詳細";
    detailModalBody.innerHTML = "";
    detailModalFooter.innerHTML = "";
    if (bodyEl) detailModalBody.appendChild(bodyEl);
    if (footerEl) detailModalFooter.appendChild(footerEl);
    detailModal.classList.add("show");
  }

  function closeModal() {
    detailModal.classList.remove("show");
  }

  document.getElementById("detailModalClose").addEventListener("click", closeModal);
  detailModal.addEventListener("click", (e) => {
    if (e.target === detailModal) closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && detailModal.classList.contains("show")) closeModal();
  });

  // ---------- タブ切り替え ----------
  function switchTab(tabName, options = {}) {
    const valid = ["input", "analysis", "calendar", "list"];
    if (!valid.includes(tabName)) tabName = "input";
    activeTab = tabName;

    document.querySelectorAll(".nav-item").forEach((btn) => {
      const isAct = btn.dataset.tab === tabName;
      btn.classList.toggle("active", isAct);
      btn.setAttribute("aria-selected", isAct ? "true" : "false");
    });

    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.dataset.tab === tabName);
    });

    headerSubtitle.textContent = TAB_SUBTITLES[tabName] || "";

    if (!options.keepScroll) {
      window.scrollTo({ top: 0, behavior: "auto" });
    }

    if (tabName === "analysis") {
      requestAnimationFrame(() => renderAnalysisTab());
    } else if (tabName === "calendar") {
      renderCalendar();
    } else if (tabName === "list") {
      renderList();
    }

    if (window.history && window.history.replaceState) {
      window.history.replaceState(null, "", `#${tabName}`);
    }
  }

  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // ---------- フォーム（入力タブ） ----------
  function updateAutoBmiUI() {
    const on = Boolean(settings.autoBmi);
    autoBmiToggle.checked = on;
    autoBmiBadge.textContent = on ? "ON" : "OFF";
    autoBmiBadge.classList.toggle("on", on);
    autoBmiHint.textContent = on
      ? "体重・身長から自動で計算します（手動で上書きも可）"
      : "自動計算はオフです（体組成計の数字などを手入力してください）";
  }

  function calcBmiIfEnabled() {
    if (!settings.autoBmi) return;
    const w = parseFloat(weightInput.value);
    const h = parseFloat(heightInput.value);
    if (!isNaN(w) && w > 0 && !isNaN(h) && h > 0) {
      bmiInput.value = (w / Math.pow(h / 100, 2)).toFixed(1);
    }
  }

  autoBmiToggle.addEventListener("change", () => {
    settings.autoBmi = autoBmiToggle.checked;
    saveSettings();
    updateAutoBmiUI();
    if (settings.autoBmi) {
      calcBmiIfEnabled();
      showToast("BMIの自動計算をONにしました");
    } else {
      showToast("BMIの自動計算をOFFにしました");
    }
  });

  weightInput.addEventListener("input", calcBmiIfEnabled);
  heightInput.addEventListener("input", calcBmiIfEnabled);

  function renderInteractiveSelections() {
    // タイミング
    const timingWrap = document.getElementById("timingChips");
    timingWrap.innerHTML = "";
    TIMING_OPTIONS.forEach((opt) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn" + (selectedTiming === opt ? " active" : "");
      btn.textContent = opt;
      btn.addEventListener("click", () => {
        selectedTiming = selectedTiming === opt ? "" : opt;
        renderInteractiveSelections();
      });
      timingWrap.appendChild(btn);
    });

    // 疲労度
    const fatigueWrap = document.getElementById("fatigueButtons");
    fatigueWrap.innerHTML = "";
    for (let i = 1; i <= 5; i++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.level = String(i);
      btn.className = "fatigue-btn" + (selectedFatigue === i ? " active" : "");
      btn.textContent = String(i);
      btn.addEventListener("click", () => {
        selectedFatigue = selectedFatigue === i ? null : i;
        renderInteractiveSelections();
      });
      fatigueWrap.appendChild(btn);
    }
    document.getElementById("fatigueLabel").textContent = selectedFatigue
      ? FATIGUE_META[selectedFatigue].text
      : "未選択（もう一度タップすると解除できます）";

    // 体の張り・違和感
    const soreWrap = document.getElementById("sorenessChips");
    soreWrap.innerHTML = "";
    SORENESS_OPTIONS.forEach((opt) => {
      const isNone = opt === NONE_SORENESS;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        "chip-btn " +
        (isNone ? "sore-none" : "sore") +
        (selectedSoreness.has(opt) ? " active" : "");
      btn.textContent = opt;
      btn.addEventListener("click", () => {
        if (isNone) {
          if (selectedSoreness.has(NONE_SORENESS)) selectedSoreness.delete(NONE_SORENESS);
          else {
            selectedSoreness.clear();
            selectedSoreness.add(NONE_SORENESS);
          }
        } else {
          selectedSoreness.delete(NONE_SORENESS);
          if (selectedSoreness.has(opt)) selectedSoreness.delete(opt);
          else selectedSoreness.add(opt);
        }
        renderInteractiveSelections();
      });
      soreWrap.appendChild(btn);
    });

    // 練習メニュー
    const menuWrap = document.getElementById("menuChips");
    menuWrap.innerHTML = "";
    MENU_OPTIONS.forEach((opt) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn" + (selectedMenus.has(opt) ? " active" : "");
      btn.textContent = opt;
      btn.addEventListener("click", () => {
        if (selectedMenus.has(opt)) selectedMenus.delete(opt);
        else selectedMenus.add(opt);
        renderInteractiveSelections();
      });
      menuWrap.appendChild(btn);
    });
  }

  function updateEditUI(targetDate = "") {
    const card = document.getElementById("formCard");
    const title = document.getElementById("formTitle");
    const banner = document.getElementById("editBanner");
    const bannerText = document.getElementById("editBannerText");
    const submitBtn = document.getElementById("submitBtn");
    const cancelBottom = document.getElementById("cancelEditBtnBottom");
    const copyPrevBtn = document.getElementById("copyPrevBtn");

    if (editingId !== null) {
      card.classList.add("editing");
      title.textContent = "記録を編集・上書き";
      banner.classList.add("show");
      bannerText.textContent = `${targetDate} の記録を編集中`;
      submitBtn.textContent = "この記録を更新する";
      cancelBottom.classList.add("show");
      copyPrevBtn.style.display = "none";
    } else {
      card.classList.remove("editing");
      title.textContent = "今日の記録を追加";
      banner.classList.remove("show");
      submitBtn.textContent = "記録を保存する";
      cancelBottom.classList.remove("show");
      copyPrevBtn.style.display = "";
    }
  }

  function checkDuplicateDate() {
    const notice = document.getElementById("duplicateNotice");
    if (editingId !== null) {
      notice.classList.remove("show");
      return;
    }
    const d = dateInput.value;
    const matches = records.filter((r) => r.date === d);
    if (matches.length > 0) {
      document.getElementById("duplicateNoticeText").textContent =
        `${d} の記録がすでに ${matches.length}件 あります`;
      notice.classList.add("show");
    } else {
      notice.classList.remove("show");
    }
  }

  dateInput.addEventListener("change", checkDuplicateDate);

  document.getElementById("loadDuplicateBtn").addEventListener("click", () => {
    const matches = records
      .filter((r) => r.date === dateInput.value)
      .sort((a, b) => Number(a.id) - Number(b.id));
    if (matches.length > 0) {
      startEdit(matches[matches.length - 1].id);
    }
  });

  document.getElementById("copyPrevBtn").addEventListener("click", () => {
    if (records.length === 0) {
      showToast("まだコピーできる前回の記録がありません");
      return;
    }
    const last = records[records.length - 1];
    if (isValidNum(last.height)) heightInput.value = last.height;
    selectedTiming = last.timing || "";
    selectedMenus = new Set(Array.isArray(last.menuTags) ? last.menuTags : []);
    renderInteractiveSelections();
    calcBmiIfEnabled();
    showToast(`${last.date} の身長・タイミング・メニューをコピーしました`);
  });

  function clearFormInputs(keepDate = false, resetToToday = false) {
    if (resetToToday) dateInput.value = getTodayLocal();
    else if (!keepDate) dateInput.value = getTodayLocal();

    heightInput.value = settings.lastHeight !== "" && settings.lastHeight !== null && settings.lastHeight !== undefined
      ? settings.lastHeight
      : "";
    ["weight", "bmi", "muscle", "bone", "fat", "sleep", "menu", "note"].forEach((id) => {
      document.getElementById(id).value = "";
    });
    selectedTiming = "";
    selectedFatigue = null;
    selectedMenus.clear();
    selectedSoreness.clear();
    renderInteractiveSelections();
  }

  function openNewInputForDate(dateStr) {
    closeModal();
    editingId = null;
    updateEditUI();
    clearFormInputs(true, false);
    dateInput.value = dateStr;
    checkDuplicateDate();
    switchTab("input");
    showToast(`${dateStr} の入力画面を開きました`);
  }

  function startEdit(id) {
    const r = records.find((item) => String(item.id) === String(id));
    if (!r) return;
    closeModal();

    editingId = r.id;
    dateInput.value = r.date || getTodayLocal();
    heightInput.value = r.height ?? "";
    weightInput.value = r.weight ?? "";
    bmiInput.value = r.bmi ?? "";
    document.getElementById("muscle").value = r.muscle ?? "";
    document.getElementById("bone").value = r.bone ?? "";
    document.getElementById("fat").value = r.fat ?? "";
    document.getElementById("sleep").value = r.sleep ?? "";
    document.getElementById("menu").value = r.menu || "";
    document.getElementById("note").value = r.note || "";

    selectedTiming = r.timing || "";
    selectedFatigue = r.fatigue ?? null;
    selectedMenus = new Set(Array.isArray(r.menuTags) ? r.menuTags : []);
    selectedSoreness = new Set(Array.isArray(r.soreness) ? r.soreness : []);

    renderInteractiveSelections();
    updateEditUI(r.date);
    checkDuplicateDate();
    switchTab("input");
  }

  function cancelEdit() {
    editingId = null;
    updateEditUI();
    clearFormInputs(false, true);
    checkDuplicateDate();
  }

  document.getElementById("cancelEditBtn").addEventListener("click", cancelEdit);
  document.getElementById("cancelEditBtnBottom").addEventListener("click", cancelEdit);

  function parseNumInput(id) {
    const v = document.getElementById(id).value;
    if (v === "") return null;
    const n = parseFloat(v);
    return isNaN(n) ? null : n;
  }

  document.getElementById("recordForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const entryData = {
      date: dateInput.value,
      timing: selectedTiming,
      height: parseNumInput("height"),
      weight: parseNumInput("weight"),
      bmi: parseNumInput("bmi"),
      muscle: parseNumInput("muscle"),
      bone: parseNumInput("bone"),
      fat: parseNumInput("fat"),
      sleep: parseNumInput("sleep"),
      fatigue: selectedFatigue,
      soreness: Array.from(selectedSoreness),
      menuTags: Array.from(selectedMenus),
      menu: document.getElementById("menu").value.trim(),
      note: document.getElementById("note").value.trim()
    };

    if (editingId !== null) {
      const idx = records.findIndex((r) => String(r.id) === String(editingId));
      if (idx !== -1) {
        records[idx] = { ...records[idx], ...entryData };
        const isLatest = idx === records.length - 1;
        if (entryData.height !== null && (isLatest || settings.lastHeight === "")) {
          settings.lastHeight = entryData.height;
          saveSettings();
        }
      }
      sortRecordsArray(records);
      saveRecords();
      editingId = null;
      updateEditUI();
      clearFormInputs(false, true);
      refreshViews();
      showToast("記録を更新しました");
    } else {
      const newEntry = { id: Date.now(), ...entryData };
      records.push(newEntry);
      if (entryData.height !== null) {
        settings.lastHeight = entryData.height;
        saveSettings();
      }
      sortRecordsArray(records);
      saveRecords();
      clearFormInputs(true, false);
      refreshViews();
      showToast("記録を保存しました");
    }
  });

  function deleteRecord(id, onAfterDelete) {
    if (!confirm("この記録を削除しますか？")) return;
    records = records.filter((r) => String(r.id) !== String(id));
    if (editingId !== null && String(editingId) === String(id)) {
      editingId = null;
      updateEditUI();
      clearFormInputs(false, true);
    }
    saveRecords();
    refreshViews();
    showToast("記録を削除しました");
    if (typeof onAfterDelete === "function") onAfterDelete();
  }

  // ---------- 共通カード生成（一覧・詳細モーダル兼用） ----------
  function buildRecordCardEl(r, opts = {}) {
    const item = document.createElement("div");
    item.className = "record-item";

    const headerBadges = [];
    if (r.timing) {
      headerBadges.push(`<span class="tag tag-timing">${escapeHtml(r.timing)}</span>`);
    }
    if (isValidNum(r.fatigue) && FATIGUE_META[r.fatigue]) {
      headerBadges.push(
        `<span class="tag tag-fatigue" style="background:${FATIGUE_META[r.fatigue].color}">疲労 ${r.fatigue}/5</span>`
      );
    }

    const metricsHtml = METRICS
      .filter((m) => m.key !== "fatigue" && isValidNum(r[m.key]))
      .map((m) => `<span><strong>${m.label}:</strong> ${formatMetricVal(m, r[m.key])}</span>`)
      .join("");

    const menuTags = Array.isArray(r.menuTags) ? r.menuTags : [];
    const menuTagsHtml = menuTags
      .map((t) => {
        const cls = t === "休養" ? "tag-menu-rest" : t === "試合" ? "tag-menu-match" : "tag-menu";
        return `<span class="tag ${cls}">${escapeHtml(t)}</span>`;
      })
      .join("");

    const soreTags = Array.isArray(r.soreness) ? r.soreness : [];
    const soreTagsHtml = soreTags
      .map((t) => `<span class="tag ${t === NONE_SORENESS ? "tag-ok" : "tag-sore"}">${escapeHtml(t)}</span>`)
      .join("");

    const showActions = opts.showActions !== false;
    item.innerHTML = `
      <div class="record-header">
        <div class="record-date-wrap">
          <span class="record-date">${escapeHtml(r.date)}</span>
          ${headerBadges.join("")}
        </div>
        ${showActions ? `
          <div class="record-actions">
            <button type="button" class="btn-small btn-edit js-edit-btn">編集</button>
            <button type="button" class="btn-small btn-danger js-delete-btn">削除</button>
          </div>
        ` : ""}
      </div>
      <div class="record-metrics">${metricsHtml || "<span style='color:#64748b'>数値記録なし</span>"}</div>
      ${soreTagsHtml ? `<div class="record-tags">${soreTagsHtml}</div>` : ""}
      ${menuTagsHtml ? `<div class="record-tags">${menuTagsHtml}</div>` : ""}
      ${r.menu ? `<div class="record-text"><strong>メニュー補足:</strong> ${escapeHtml(r.menu)}</div>` : ""}
      ${r.note ? `<div class="record-text"><strong>メモ:</strong> ${escapeHtml(r.note)}</div>` : ""}
    `;

    if (showActions) {
      item.querySelector(".js-edit-btn").addEventListener("click", () => startEdit(r.id));
      item.querySelector(".js-delete-btn").addEventListener("click", () =>
        deleteRecord(r.id, opts.onDeleted)
      );
    }
    return item;
  }

  // ---------- 分析タブ（期間・タイミング・グラフ・平均ライン・メニュー集計） ----------
  function getAnalysisFilteredRecords() {
    const pObj = PERIOD_OPTIONS.find((p) => p.key === analysisPeriod) || PERIOD_OPTIONS[3];
    let cutoff = null;
    const todayStr = getTodayLocal();
    if (pObj.days !== null) {
      cutoff = getDaysAgoLocal(pObj.days - 1);
    }

    const filtered = records.filter((r) => {
      if (cutoff && String(r.date) < cutoff) return false;
      if (analysisTiming === TIMING_FILTER_NONE) {
        if (r.timing && r.timing !== "") return false;
      } else if (analysisTiming !== TIMING_FILTER_ALL) {
        if (r.timing !== analysisTiming) return false;
      }
      return true;
    });

    const rangeLabel = cutoff
      ? `${cutoff.replace(/-/g, "/")} 〜 ${todayStr.slice(5).replace("-", "/")}`
      : "全期間";

    return { filtered, rangeLabel };
  }

  function renderAnalysisFilters() {
    // 期間ボタン
    const pWrap = document.getElementById("periodChips");
    pWrap.innerHTML = "";
    PERIOD_OPTIONS.forEach((p) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "seg-btn" + (analysisPeriod === p.key ? " active" : "");
      btn.textContent = p.label;
      btn.addEventListener("click", () => {
        analysisPeriod = p.key;
        settings.period = p.key;
        saveSettings();
        renderAnalysisTab();
      });
      pWrap.appendChild(btn);
    });

    // タイミング絞り込みチップ
    const tWrap = document.getElementById("analysisTimingChips");
    tWrap.innerHTML = "";
    const timingList = [
      { key: TIMING_FILTER_ALL, label: "すべて" },
      ...TIMING_OPTIONS.map((t) => ({ key: t, label: t })),
      { key: TIMING_FILTER_NONE, label: "未設定" }
    ];
    timingList.forEach((t) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn" + (analysisTiming === t.key ? " active" : "");
      btn.textContent = t.label;
      btn.addEventListener("click", () => {
        analysisTiming = t.key;
        renderAnalysisTab();
      });
      tWrap.appendChild(btn);
    });

    // 平均ライン・間隔ボタン反映
    avgLineToggleBtn.classList.toggle("active", showAvgLine);
    avgLineToggleBtn.setAttribute("aria-pressed", showAvgLine ? "true" : "false");
    avgLineToggleBtn.textContent = showAvgLine ? "平均ライン ON" : "平均ライン OFF";

    chartSpacingBtn.classList.toggle("active", chartWideMode);
    chartSpacingBtn.textContent = chartWideMode ? "間隔: ゆったり" : "間隔: 標準";
  }

  avgLineToggleBtn.addEventListener("click", () => {
    showAvgLine = !showAvgLine;
    settings.showAvgLine = showAvgLine;
    saveSettings();
    renderAnalysisTab();
  });

  chartSpacingBtn.addEventListener("click", () => {
    chartWideMode = !chartWideMode;
    settings.chartWide = chartWideMode;
    saveSettings();
    renderAnalysisTab();
  });

  chartMetricSelect.addEventListener("change", () => {
    renderAnalysisTab();
  });

  // 平均ライン描画プラグイン（外部CDN不要）
  const averageLinePlugin = {
    id: "averageLinePlugin",
    afterDatasetsDraw(chart) {
      const opts = chart.options.plugins && chart.options.plugins.avgLine;
      if (!opts || !opts.enabled || !Number.isFinite(opts.value)) return;
      const { ctx, chartArea, scales } = chart;
      if (!chartArea || !scales || !scales.y) return;

      const yPos = scales.y.getPixelForValue(opts.value);
      if (yPos < chartArea.top - 10 || yPos > chartArea.bottom + 10) return;

      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 2;
      ctx.moveTo(chartArea.left, yPos);
      ctx.lineTo(chartArea.right, yPos);
      ctx.stroke();
      ctx.setLineDash([]);

      // 右端（最新側）にラベルピル
      const text = opts.label || `平均 ${opts.value.toFixed(1)}`;
      ctx.font = "700 11px -apple-system, BlinkMacSystemFont, 'Noto Sans JP', sans-serif";
      const tw = ctx.measureText(text).width;
      const padX = 7;
      const boxW = tw + padX * 2;
      const boxH = 19;
      const bx = Math.max(chartArea.left + 4, chartArea.right - boxW - 4);
      let by = yPos - boxH - 4;
      if (by < chartArea.top + 2) by = yPos + 4;
      if (by + boxH > chartArea.bottom - 2) by = chartArea.bottom - boxH - 2;

      ctx.fillStyle = "#f59e0b";
      roundRectPath(ctx, bx, by, boxW, boxH, 9);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.textBaseline = "middle";
      ctx.fillText(text, bx + padX, by + boxH / 2 + 0.5);
      ctx.restore();
    }
  };

  function roundRectPath(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  // グラフ上タップ vs 横スクロール判定
  chartCanvas.addEventListener("pointerdown", (e) => {
    pointerStartX = e.clientX;
    pointerStartY = e.clientY;
    lastPointerMoved = 0;
  }, { passive: true });

  chartCanvas.addEventListener("pointerup", (e) => {
    lastPointerMoved = Math.hypot(e.clientX - pointerStartX, e.clientY - pointerStartY);
  }, { passive: true });

  function openChartPointDetail(index) {
    const rec = lastChartPoints[index];
    if (!rec) return;
    const metric = METRICS.find((m) => m.key === lastChartMetricKey) || METRICS[0];
    const val = Number(rec[metric.key]);

    const body = document.createElement("div");
    body.style.display = "flex";
    body.style.flexDirection = "column";
    body.style.gap = "10px";

    const diff = Number.isFinite(lastChartAvg) ? val - lastChartAvg : null;
    const diffText = diff !== null
      ? `平均(${lastChartAvg.toFixed(1)})より ${formatSigned(diff, metric.decimals === 0 ? 1 : metric.decimals, metric.unit)}`
      : "";

    const hi = document.createElement("div");
    hi.className = "modal-highlight";
    hi.innerHTML = `
      <div>
        <div style="font-size:0.74rem;font-weight:700;color:#1e40af;">${escapeHtml(metric.label)}${rec.timing ? `（${escapeHtml(rec.timing)}）` : ""}</div>
        <div class="modal-highlight-val">${escapeHtml(formatMetricVal(metric, val))}</div>
      </div>
      ${diffText ? `<div class="modal-highlight-diff">${escapeHtml(diffText)}</div>` : ""}
    `;
    body.appendChild(hi);

    // 詳細カード
    body.appendChild(buildRecordCardEl(rec, { showActions: false }));

    // 前後ステッパー
    if (lastChartPoints.length > 1) {
      const stepRow = document.createElement("div");
      stepRow.className = "stepper-row";
      const prevBtn = document.createElement("button");
      prevBtn.type = "button";
      prevBtn.className = "btn-small";
      prevBtn.style.padding = "9px";
      prevBtn.textContent = "← 前の記録";
      prevBtn.disabled = index <= 0;
      prevBtn.style.opacity = index <= 0 ? "0.45" : "1";
      prevBtn.addEventListener("click", () => openChartPointDetail(index - 1));

      const nextBtn = document.createElement("button");
      nextBtn.type = "button";
      nextBtn.className = "btn-small";
      nextBtn.style.padding = "9px";
      nextBtn.textContent = "次の記録 →";
      nextBtn.disabled = index >= lastChartPoints.length - 1;
      nextBtn.style.opacity = index >= lastChartPoints.length - 1 ? "0.45" : "1";
      nextBtn.addEventListener("click", () => openChartPointDetail(index + 1));

      stepRow.appendChild(prevBtn);
      stepRow.appendChild(nextBtn);
      body.appendChild(stepRow);
    }

    const footer = document.createElement("div");
    footer.style.display = "grid";
    footer.style.gridTemplateColumns = "1fr auto";
    footer.style.gap = "8px";
    footer.style.width = "100%";

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn";
    editBtn.style.padding = "11px";
    editBtn.textContent = "この記録を編集する";
    editBtn.addEventListener("click", () => startEdit(rec.id));

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn-small";
    closeBtn.style.padding = "11px 16px";
    closeBtn.textContent = "閉じる";
    closeBtn.addEventListener("click", closeModal);

    footer.appendChild(editBtn);
    footer.appendChild(closeBtn);

    openModal({
      title: `${rec.date} の詳細（${index + 1}/${lastChartPoints.length}）`,
      bodyEl: body,
      footerEl: footer
    });
  }

  function renderChart(filteredRecords) {
    const selectedKey = chartMetricSelect.value;
    const metric = METRICS.find((m) => m.key === selectedKey) || METRICS[0];
    const points = filteredRecords.filter((r) => isValidNum(r[selectedKey]));

    lastChartPoints = points;
    lastChartMetricKey = selectedKey;

    const statsBar = document.getElementById("chartStatsBar");
    statsBar.innerHTML = "";

    if (chartInstance) {
      chartInstance.destroy();
      chartInstance = null;
    }

    if (typeof Chart === "undefined") {
      chartScrollWrap.style.display = "none";
      chartScrollHint.classList.remove("show");
      chartEmptyState.classList.add("show");
      chartEmptyState.innerHTML = `<div>グラフライブラリを読み込めませんでした。</div><div style="font-size:0.76rem;">ネット接続を確認してページを再読み込みしてください。</div>`;
      lastChartAvg = null;
      return;
    }

    if (points.length === 0) {
      chartScrollWrap.style.display = "none";
      chartScrollHint.classList.remove("show");
      chartEmptyState.classList.add("show");
      chartEmptyState.innerHTML = `
        <div>条件に合う「${escapeHtml(metric.label)}」の記録がありません。</div>
        <button type="button" class="btn-small btn-primary-small" id="emptyResetAnalysisBtn">絞り込みを戻す</button>
      `;
      const rstBtn = document.getElementById("emptyResetAnalysisBtn");
      if (rstBtn) {
        rstBtn.addEventListener("click", () => {
          analysisPeriod = "all";
          analysisTiming = TIMING_FILTER_ALL;
          renderAnalysisTab();
        });
      }
      lastChartAvg = null;
      return;
    }

    chartEmptyState.classList.remove("show");
    chartScrollWrap.style.display = "block";

    const vals = points.map((r) => Number(r[selectedKey]));
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    const latest = vals[vals.length - 1];
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    lastChartAvg = avg;

    // 統計ピル表示
    statsBar.innerHTML = `
      <span class="chart-pill"><span class="chart-pill-dot" style="background:#2563eb;"></span>最新 ${escapeHtml(formatMetricVal(metric, latest))}</span>
      <span class="chart-pill"><span class="chart-pill-dash"></span>平均 ${avg.toFixed(1)}${escapeHtml(metric.unit)}</span>
      <span class="chart-pill">範囲 ${escapeHtml(formatMetricVal(metric, minV))} 〜 ${escapeHtml(formatMetricVal(metric, maxV))}</span>
      <span class="chart-pill">${points.length}点</span>
    `;

    // 横スクロール幅計算（点がつぶれないように確保）
    const wrapWidth = Math.max(260, (chartScrollWrap.clientWidth || 320) - 14);
    const stepPx = chartWideMode ? 88 : 56;
    const needScroll = points.length >= (chartWideMode ? 4 : 7);
    const targetWidth = needScroll ? Math.max(wrapWidth, points.length * stepPx + 48) : wrapWidth;
    chartInner.style.width = `${targetWidth}px`;
    chartScrollHint.classList.toggle("show", targetWidth > wrapWidth + 8);

    // Y軸のゆとり計算（平均ラインが端にくっつかないように）
    let yScaleCfg;
    if (selectedKey === "fatigue") {
      yScaleCfg = {
        min: 0.7,
        max: 5.3,
        ticks: {
          stepSize: 1,
          callback: (val) => (Number.isInteger(val) && val >= 1 && val <= 5 ? String(val) : "")
        },
        grid: { color: "#e2e8f0" }
      };
    } else {
      const span = maxV - minV;
      const pad = span === 0 ? Math.max(0.5, Math.abs(avg) * 0.04) : span * 0.22;
      yScaleCfg = {
        beginAtZero: false,
        suggestedMin: Math.min(minV, avg) - pad,
        suggestedMax: Math.max(maxV, avg) + pad,
        ticks: {
          maxTicksLimit: 6
        },
        grid: { color: "#e2e8f0" }
      };
    }

    const labels = points.map((r) => {
      const md = String(r.date).slice(5).replace("-", "/");
      return r.timing ? [md, r.timing] : md;
    });

    const ctx = chartCanvas.getContext("2d");
    chartInstance = new Chart(ctx, {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: `${metric.label}${metric.unit ? ` (${metric.unit})` : ""}`,
            data: vals,
            borderColor: "#2563eb",
            backgroundColor: "rgba(37, 99, 235, 0.14)",
            borderWidth: 2.5,
            tension: 0.25,
            fill: true,
            pointRadius: points.length === 1 ? 7 : 5,
            pointHoverRadius: 8,
            pointHitRadius: 22,
            pointBackgroundColor: "#2563eb",
            pointBorderColor: "#ffffff",
            pointBorderWidth: 2
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 220 },
        interaction: {
          mode: "nearest",
          axis: "x",
          intersect: false
        },
        onClick(evt, _els, chart) {
          if (lastPointerMoved > 12) return;
          const hits = chart.getElementsAtEventForMode(
            evt,
            "nearest",
            { intersect: false, axis: "x" },
            true
          );
          if (hits && hits.length > 0) {
            openChartPointDetail(hits[0].index);
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            enabled: false // 点タップで専用ボトムシート詳細を表示するためスッキリさせる
          },
          avgLine: {
            enabled: showAvgLine,
            value: avg,
            label: `平均 ${avg.toFixed(1)}${metric.unit}`
          }
        },
        scales: {
          x: {
            ticks: {
              autoSkip: false,
              maxRotation: 0,
              font: { size: 10, weight: "600" },
              color: "#475569"
            },
            grid: { display: false }
          },
          y: yScaleCfg
        }
      },
      plugins: [averageLinePlugin]
    });

    // 最新の記録が見える右端へ自動スクロール
    requestAnimationFrame(() => {
      chartScrollWrap.scrollLeft = Math.max(0, chartScrollWrap.scrollWidth - chartScrollWrap.clientWidth);
    });
  }

  function renderSummary(filteredRecords) {
    const grid = document.getElementById("summaryGrid");
    grid.innerHTML = "";
    const activeMetric = chartMetricSelect.value;

    METRICS.forEach((m) => {
      const vals = filteredRecords
        .map((r) => r[m.key])
        .filter(isValidNum)
        .map(Number);

      const box = document.createElement("button");
      box.type = "button";
      box.className = "stat-box" + (activeMetric === m.key ? " selected" : "");

      if (vals.length === 0) {
        box.innerHTML = `
          <div class="stat-top"><span class="stat-title">${m.label}</span></div>
          <div class="stat-main">-</div>
          <div class="stat-sub">データなし</div>
        `;
      } else {
        const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
        const max = Math.max(...vals);
        const min = Math.min(...vals);
        let deltaHtml = "";
        if (vals.length >= 2) {
          const diff = vals[vals.length - 1] - vals[0];
          const dec = m.decimals === 0 ? 0 : 1;
          let cls = "up";
          if (m.trendType === "higherGood") cls = diff > 0 ? "down" : diff < 0 ? "warn-up" : "";
          if (m.trendType === "lowerGood") cls = diff < 0 ? "down" : diff > 0 ? "warn-up" : "";
          deltaHtml = `<span class="stat-delta ${cls}">${escapeHtml(formatSigned(diff, dec, m.unit))}</span>`;
        }
        box.innerHTML = `
          <div class="stat-top">
            <span class="stat-title">${m.label}</span>
            ${deltaHtml}
          </div>
          <div class="stat-main">${avg.toFixed(1)}${m.unit}</div>
          <div class="stat-sub">最大 ${escapeHtml(formatMetricVal(m, max))} / 最小 ${escapeHtml(formatMetricVal(m, min))}</div>
        `;
      }

      box.addEventListener("click", () => {
        chartMetricSelect.value = m.key;
        renderAnalysisTab();
        document.getElementById("chartCard").scrollIntoView({ behavior: "smooth", block: "start" });
      });

      grid.appendChild(box);
    });
  }

  function renderMenuAndSorenessBreakdown(filteredRecords) {
    const metaEl = document.getElementById("menuStatsMeta");
    const listEl = document.getElementById("menuBreakdownList");
    const soreWrap = document.getElementById("sorenessBreakdownWrap");

    // 日単位の練習・休養・試合カウント
    const byDate = new Map();
    filteredRecords.forEach((r) => {
      if (!byDate.has(r.date)) byDate.set(r.date, []);
      byDate.get(r.date).push(r);
    });

    let practiceDays = 0;
    let restDays = 0;
    let matchDays = 0;
    byDate.forEach((dayRecs) => {
      const c = classifyDayRecords(dayRecs);
      if (c.activity === "match") matchDays++;
      else if (c.activity === "practice") practiceDays++;
      else if (c.activity === "rest") restDays++;
    });

    metaEl.innerHTML = `
      <span class="tag tag-timing">記録 ${byDate.size}日（${filteredRecords.length}件）</span>
      <span class="tag tag-menu">練習 ${practiceDays}日</span>
      <span class="tag tag-menu-match">試合 ${matchDays}日</span>
      <span class="tag tag-menu-rest">休養 ${restDays}日</span>
    `;

    // メニュー別回数カウント
    const counts = new Map();
    let totalTags = 0;
    filteredRecords.forEach((r) => {
      (Array.isArray(r.menuTags) ? r.menuTags : []).forEach((t) => {
        counts.set(t, (counts.get(t) || 0) + 1);
        totalTags++;
      });
    });

    const sortedMenus = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    listEl.innerHTML = "";

    if (sortedMenus.length === 0) {
      listEl.innerHTML = `<div class="empty" style="padding:12px 0;">この期間の練習メニュー記録がありません。</div>`;
    } else {
      const maxCount = sortedMenus[0][1];
      sortedMenus.forEach(([tag, cnt]) => {
        const pct = Math.round((cnt / maxCount) * 100);
        const share = totalTags > 0 ? Math.round((cnt / totalTags) * 100) : 0;
        const fillClass = tag === "休養" ? "rest" : tag === "試合" ? "match" : "";

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "menu-bar-item";
        btn.innerHTML = `
          <div class="menu-bar-top">
            <span>${escapeHtml(tag)}</span>
            <span class="menu-bar-count">${cnt}回（${share}%）</span>
          </div>
          <div class="menu-bar-track">
            <div class="menu-bar-fill ${fillClass}" style="width:${pct}%"></div>
          </div>
        `;
        btn.addEventListener("click", () => {
          listMenuFilter.value = tag;
          listTimingFilter.value = analysisTiming === TIMING_FILTER_NONE ? TIMING_FILTER_ALL : analysisTiming;
          listSearchInput.value = "";
          switchTab("list");
          showToast(`「${tag}」を含む記録を表示しています`);
        });
        listEl.appendChild(btn);
      });
    }

    // 体の張り・違和感カウント
    const soreCounts = new Map();
    filteredRecords.forEach((r) => {
      (Array.isArray(r.soreness) ? r.soreness : []).forEach((s) => {
        soreCounts.set(s, (soreCounts.get(s) || 0) + 1);
      });
    });

    const sortedSore = Array.from(soreCounts.entries()).sort((a, b) => {
      if (a[0] === NONE_SORENESS) return 1;
      if (b[0] === NONE_SORENESS) return -1;
      return b[1] - a[1];
    });

    soreWrap.innerHTML = `<div class="sore-summary-title">体の張り・違和感の回数</div>`;
    if (sortedSore.length === 0) {
      const p = document.createElement("div");
      p.style.fontSize = "0.78rem";
      p.style.color = "#64748b";
      p.textContent = "この期間の記録はありません";
      soreWrap.appendChild(p);
    } else {
      const chips = document.createElement("div");
      chips.className = "chip-group";
      sortedSore.forEach(([label, cnt]) => {
        const span = document.createElement("span");
        span.className = "sore-chip-stat" + (label === NONE_SORENESS ? " ok" : "");
        span.textContent = `${label} ${cnt}回`;
        chips.appendChild(span);
      });
      soreWrap.appendChild(chips);
    }
  }

  function renderAnalysisTab() {
    renderAnalysisFilters();
    const { filtered, rangeLabel } = getAnalysisFilteredRecords();
    const uniqueDays = new Set(filtered.map((r) => r.date)).size;

    document.getElementById("periodRangeText").textContent = rangeLabel;
    document.getElementById("analysisCountBadge").textContent = `該当 ${filtered.length}件 / ${uniqueDays}日`;

    renderChart(filtered);
    renderSummary(filtered);
    renderMenuAndSorenessBreakdown(filtered);
  }

  // ---------- カレンダータブ（色分け・日付タップで即入力＆詳細） ----------
  function renderCalendarModeControls() {
    const modeWrap = document.getElementById("calModeChips");
    modeWrap.innerHTML = "";
    CAL_MODES.forEach((m) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn" + (calMode === m.key ? " active" : "");
      btn.textContent = m.label;
      btn.addEventListener("click", () => {
        calMode = m.key;
        settings.calMode = m.key;
        saveSettings();
        renderCalendar();
      });
      modeWrap.appendChild(btn);
    });

    const legend = document.getElementById("calLegend");
    const itemsMap = {
      activity: [
        { color: "#2563eb", label: "練習" },
        { color: "#7c3aed", label: "試合" },
        { color: "#10b981", label: "休養" },
        { color: "#e2e8f0", label: "数値のみ" },
        { color: "#ea580c", label: "左上の点: 張りあり", round: true }
      ],
      fatigue: [
        { color: "#16a34a", label: "1 元気" },
        { color: "#65a30d", label: "2 少し" },
        { color: "#eab308", label: "3 ふつう" },
        { color: "#f97316", label: "4 疲れ" },
        { color: "#dc2626", label: "5 強い疲れ" },
        { color: "#e2e8f0", label: "未選択" }
      ],
      soreness: [
        { color: "#ea580c", label: "張り・違和感あり" },
        { color: "#16a34a", label: "特になし" },
        { color: "#e2e8f0", label: "記録あり（未選択）" }
      ],
      count: [
        { color: "#bfdbfe", label: "1件" },
        { color: "#60a5fa", label: "2件" },
        { color: "#1d4ed8", label: "3件以上" }
      ]
    };

    legend.innerHTML = (itemsMap[calMode] || [])
      .map(
        (it) => `<span class="legend-item"><span class="legend-swatch" style="background:${it.color};${it.round ? "border-radius:999px;" : ""}"></span>${escapeHtml(it.label)}</span>`
      )
      .join("");
  }

  function openCalendarDateSheet(dateStr) {
    selectedCalDate = dateStr;
    const dayRecs = records.filter((r) => r.date === dateStr);
    if (dayRecs.length === 0) {
      openNewInputForDate(dateStr);
      return;
    }

    const body = document.createElement("div");
    body.style.display = "flex";
    body.style.flexDirection = "column";
    body.style.gap = "10px";

    [...dayRecs].reverse().forEach((rec) => {
      body.appendChild(
        buildRecordCardEl(rec, {
          showActions: true,
          onDeleted: () => {
            const left = records.filter((x) => x.date === dateStr);
            if (left.length === 0) closeModal();
            else openCalendarDateSheet(dateStr);
          }
        })
      );
    });

    const footer = document.createElement("div");
    footer.style.display = "grid";
    footer.style.gridTemplateColumns = "1fr auto";
    footer.style.gap = "8px";
    footer.style.width = "100%";

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn";
    addBtn.style.padding = "11px";
    addBtn.textContent = "＋ この日に追加記録する";
    addBtn.addEventListener("click", () => openNewInputForDate(dateStr));

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn-small";
    closeBtn.style.padding = "11px 16px";
    closeBtn.textContent = "閉じる";
    closeBtn.addEventListener("click", closeModal);

    footer.appendChild(addBtn);
    footer.appendChild(closeBtn);

    openModal({
      title: `${dateStr}（${dayRecs.length}件の記録）`,
      bodyEl: body,
      footerEl: footer
    });
  }

  function renderCalendar() {
    renderCalendarModeControls();

    const titleEl = document.getElementById("calMonthTitle");
    titleEl.textContent = `${calYear}年 ${calMonth + 1}月`;

    const grid = document.getElementById("calGrid");
    grid.innerHTML = "";

    const byDate = new Map();
    records.forEach((r) => {
      if (!byDate.has(r.date)) byDate.set(r.date, []);
      byDate.get(r.date).push(r);
    });

    const firstDay = new Date(calYear, calMonth, 1);
    const startWeekday = firstDay.getDay(); // 0=Sun
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const totalCells = Math.ceil((startWeekday + daysInMonth) / 7) * 7;
    const todayStr = getTodayLocal();

    let monthLoggedDays = 0;
    let monthPracticeDays = 0;
    let monthRestOrMatch = 0;
    const monthFatigues = [];

    for (let i = 0; i < totalCells; i++) {
      const cellDate = new Date(calYear, calMonth, 1 - startWeekday + i);
      const dateStr = formatLocalDate(cellDate);
      const isCurrentMonth = cellDate.getMonth() === calMonth;
      const dow = cellDate.getDay();
      const dayRecs = byDate.get(dateStr) || [];

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cal-cell";
      if (!isCurrentMonth) btn.classList.add("other-month");
      if (dateStr === todayStr) btn.classList.add("today");
      if (dateStr === selectedCalDate) btn.classList.add("selected");
      if (dow === 0) btn.classList.add("sun");
      if (dow === 6) btn.classList.add("sat");

      let miniLabel = "";
      let showSoreDot = false;

      if (dayRecs.length > 0) {
        const info = classifyDayRecords(dayRecs);
        showSoreDot = info.hasSoreIssue && calMode === "activity";

        if (isCurrentMonth) {
          monthLoggedDays++;
          if (info.activity === "practice") monthPracticeDays++;
          if (info.activity === "rest" || info.activity === "match") monthRestOrMatch++;
          if (info.maxFatigue !== null) monthFatigues.push(info.maxFatigue);
        }

        if (calMode === "activity") {
          if (info.activity === "match") {
            btn.classList.add("cal-match", "colored");
            miniLabel = "試合";
          } else if (info.activity === "practice") {
            btn.classList.add("cal-practice", "colored");
            miniLabel = "練習";
          } else if (info.activity === "rest") {
            btn.classList.add("cal-rest", "colored");
            miniLabel = "休養";
          } else {
            btn.classList.add("cal-data-only", "colored-dark");
            miniLabel = "記録";
          }
        } else if (calMode === "fatigue") {
          if (info.maxFatigue !== null) {
            const f = Math.min(5, Math.max(1, Math.round(info.maxFatigue)));
            btn.classList.add(`cal-fatigue-${f}`, f === 3 ? "colored-dark" : "colored");
            miniLabel = `疲${f}`;
          } else {
            btn.classList.add("cal-data-only", "colored-dark");
          }
        } else if (calMode === "soreness") {
          if (info.soreState === "issue") {
            btn.classList.add("cal-sore-yes", "colored");
            miniLabel = "張";
          } else if (info.soreState === "ok") {
            btn.classList.add("cal-sore-none", "colored");
            miniLabel = "OK";
          } else {
            btn.classList.add("cal-data-only", "colored-dark");
          }
        } else if (calMode === "count") {
          const c = dayRecs.length;
          if (c === 1) btn.classList.add("cal-count-1", "colored-dark");
          else if (c === 2) btn.classList.add("cal-count-2", "colored");
          else btn.classList.add("cal-count-3", "colored");
          miniLabel = `${c}件`;
        }
      }

      btn.innerHTML = `
        ${showSoreDot ? '<span class="cal-sore-dot" aria-hidden="true"></span>' : ""}
        ${dayRecs.length >= 2 ? `<span class="cal-badge-count">${dayRecs.length}</span>` : ""}
        <span class="cal-day-num">${cellDate.getDate()}</span>
        ${miniLabel ? `<span class="cal-mini-label">${miniLabel}</span>` : ""}
      `;

      btn.setAttribute("aria-label", `${dateStr} ${dayRecs.length > 0 ? `${dayRecs.length}件の記録あり` : "未記録、タップで入力"}`);
      btn.addEventListener("click", () => {
        if (dayRecs.length === 0) {
          openNewInputForDate(dateStr);
        } else {
          openCalendarDateSheet(dateStr);
        }
      });

      grid.appendChild(btn);
    }

    const avgFatText = monthFatigues.length > 0
      ? (monthFatigues.reduce((a, b) => a + b, 0) / monthFatigues.length).toFixed(1)
      : "-";

    document.getElementById("calMonthStats").innerHTML = `
      <div class="cal-stat-mini"><div class="val">${monthLoggedDays}日</div><div class="lbl">記録日数</div></div>
      <div class="cal-stat-mini"><div class="val">${monthPracticeDays}日</div><div class="lbl">練習日</div></div>
      <div class="cal-stat-mini"><div class="val">${monthRestOrMatch}日</div><div class="lbl">試合/休養</div></div>
      <div class="cal-stat-mini"><div class="val">${avgFatText}</div><div class="lbl">平均疲労度</div></div>
    `;
  }

  document.getElementById("calPrevBtn").addEventListener("click", () => {
    calMonth--;
    if (calMonth < 0) { calMonth = 11; calYear--; }
    renderCalendar();
  });

  document.getElementById("calNextBtn").addEventListener("click", () => {
    calMonth++;
    if (calMonth > 11) { calMonth = 0; calYear++; }
    renderCalendar();
  });

  document.getElementById("calTodayBtn").addEventListener("click", () => {
    const now = new Date();
    calYear = now.getFullYear();
    calMonth = now.getMonth();
    selectedCalDate = formatLocalDate(now);
    renderCalendar();
  });

  // ---------- 一覧タブ ----------
  function populateListFilterOptions() {
    TIMING_OPTIONS.forEach((t) => {
      const opt = document.createElement("option");
      opt.value = t;
      opt.textContent = t;
      listTimingFilter.appendChild(opt);
    });
    MENU_OPTIONS.forEach((m) => {
      const opt = document.createElement("option");
      opt.value = m;
      opt.textContent = m;
      listMenuFilter.appendChild(opt);
    });
  }

  function renderList() {
    const listEl = document.getElementById("recordList");
    const q = (listSearchInput.value || "").trim().toLowerCase();
    const timingVal = listTimingFilter.value;
    const menuVal = listMenuFilter.value;

    const filtered = records.filter((r) => {
      if (timingVal !== TIMING_FILTER_ALL && r.timing !== timingVal) return false;
      if (menuVal !== TIMING_FILTER_ALL) {
        const mTags = Array.isArray(r.menuTags) ? r.menuTags : [];
        if (!mTags.includes(menuVal)) return false;
      }
      if (q) {
        const hay = [
          r.date,
          r.timing,
          ...(Array.isArray(r.menuTags) ? r.menuTags : []),
          ...(Array.isArray(r.soreness) ? r.soreness : []),
          r.menu,
          r.note
        ].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const ordered = listSortDesc ? [...filtered].reverse() : filtered;
    document.getElementById("listCountBadge").textContent = `${ordered.length}件`;
    listSortBtn.textContent = listSortDesc ? "並び：新しい順" : "並び：古い順";

    listEl.innerHTML = "";
    if (ordered.length === 0) {
      const hasAny = records.length > 0;
      listEl.innerHTML = `
        <div class="empty">
          <div>${hasAny ? "条件に一致する記録がありません。" : "まだ記録がありません。最初の記録を入力してみましょう！"}</div>
          <button type="button" class="btn-small btn-primary-small" id="listEmptyCtaBtn">${hasAny ? "絞り込みリセット" : "入力画面へ"}</button>
        </div>
      `;
      document.getElementById("listEmptyCtaBtn").addEventListener("click", () => {
        if (hasAny) {
          listSearchInput.value = "";
          listTimingFilter.value = TIMING_FILTER_ALL;
          listMenuFilter.value = TIMING_FILTER_ALL;
          renderList();
        } else {
          switchTab("input");
        }
      });
      return;
    }

    ordered.forEach((r) => listEl.appendChild(buildRecordCardEl(r, { showActions: true })));
  }

  listSearchInput.addEventListener("input", renderList);
  listTimingFilter.addEventListener("change", renderList);
  listMenuFilter.addEventListener("change", renderList);
  listSortBtn.addEventListener("click", () => {
    listSortDesc = !listSortDesc;
    renderList();
  });
  document.getElementById("listResetBtn").addEventListener("click", () => {
    listSearchInput.value = "";
    listTimingFilter.value = TIMING_FILTER_ALL;
    listMenuFilter.value = TIMING_FILTER_ALL;
    renderList();
  });

  // ---------- CSV出力・JSONバックアップ＆復元 ----------
  function csvEscape(val) {
    return `"${String(val ?? "").replace(/"/g, '""')}"`;
  }

  function exportCsvFile() {
    if (records.length === 0) {
      showToast("書き出すデータがありません");
      return;
    }
    const header = [
      "日付",
      "測定タイミング",
      "身長(cm)",
      "体重(kg)",
      "BMI",
      "筋肉量(kg)",
      "推定骨量(kg)",
      "体脂肪率(%)",
      "睡眠時間(h)",
      "疲労度(1-5)",
      "体の張り・違和感",
      "練習メニュー",
      "体調・メモ"
    ];
    const rows = records.map((r) => {
      const menuParts = [];
      if (Array.isArray(r.menuTags) && r.menuTags.length > 0) menuParts.push(r.menuTags.join("・"));
      if (r.menu) menuParts.push(r.menu);
      const soreText = Array.isArray(r.soreness) ? r.soreness.join("・") : "";

      return [
        r.date ?? "",
        csvEscape(r.timing ?? ""),
        r.height ?? "",
        r.weight ?? "",
        r.bmi ?? "",
        r.muscle ?? "",
        r.bone ?? "",
        r.fat ?? "",
        r.sleep ?? "",
        r.fatigue ?? "",
        csvEscape(soreText),
        csvEscape(menuParts.join(" / ")),
        csvEscape(r.note ?? "")
      ];
    });

    const csv = "\uFEFF" + [header.join(","), ...rows.map((row) => row.join(","))].join("\n");
    downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8;" }), "badminton_records.csv");
    showToast("CSVを書き出しました（非公開で保管してね）");
  }

  function exportJsonBackup() {
    const payload = {
      app: "badminton-tracker",
      version: 2,
      exportedAt: new Date().toISOString(),
      records,
      settings
    };
    const filename = `badminton_backup_${getTodayLocal()}.json`;
    downloadBlob(
      new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8;" }),
      filename
    );
    showToast("バックアップを保存しました");
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  document.getElementById("exportCsv").addEventListener("click", exportCsvFile);
  document.getElementById("exportJsonBtn").addEventListener("click", exportJsonBackup);

  const importJsonInput = document.getElementById("importJsonInput");
  document.getElementById("importJsonBtn").addEventListener("click", () => {
    importJsonInput.value = "";
    importJsonInput.click();
  });

  importJsonInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ""));
        const incomingRaw = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed.records)
          ? parsed.records
          : null;

        if (!incomingRaw) {
          showToast("有効なバックアップファイルではありません");
          return;
        }
        const incoming = incomingRaw.map(normalizeRecord);
        const ok = confirm(
          `${incoming.length}件の記録を読み込みますか？\n（今の記録は残したまま統合し、同じIDの記録だけ更新します）`
        );
        if (!ok) return;

        const map = new Map();
        records.forEach((r) => map.set(String(r.id), r));
        incoming.forEach((r) => map.set(String(r.id), r));
        records = Array.from(map.values());
        sortRecordsArray(records);

        if (parsed && parsed.settings && typeof parsed.settings === "object") {
          settings = Object.assign({}, settings, parsed.settings);
          saveSettings();
          updateAutoBmiUI();
        }
        saveRecords();
        refreshViews();
        showToast(`${incoming.length}件を取り込みました`);
      } catch {
        showToast("ファイルの読み込みに失敗しました");
      }
    };
    reader.readAsText(file, "utf-8");
  });

  // ---------- PWA（アプリ風インストール & Service Worker） ----------
  function isStandaloneMode() {
    return (
      window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true
    );
  }

  async function triggerInstall() {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const res = await deferredInstallPrompt.userChoice;
    if (res && res.outcome === "accepted") {
      showToast("ホーム画面に追加されました！");
      document.getElementById("installBanner").classList.remove("show");
      document.getElementById("installAppBtn").style.display = "none";
    }
    deferredInstallPrompt = null;
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (!isStandaloneMode()) {
      document.getElementById("installBanner").classList.add("show");
      document.getElementById("installAppBtn").style.display = "inline-flex";
    }
  });

  document.getElementById("installBannerBtn").addEventListener("click", triggerInstall);
  document.getElementById("installAppBtn").addEventListener("click", triggerInstall);
  document.getElementById("installBannerDismiss").addEventListener("click", () => {
    document.getElementById("installBanner").classList.remove("show");
  });

  if (isStandaloneMode()) {
    document.getElementById("pwaStatusText").innerHTML =
      "<strong>アプリモードで起動中です！</strong> ホーム画面からそのまま快適に利用できます。";
  }

  // ヘッダー右上アイコンボタン（アプリ化・データクイックメニュー）
  document.getElementById("headerActionBtn").addEventListener("click", () => {
    const body = document.createElement("div");
    body.style.display = "flex";
    body.style.flexDirection = "column";
    body.style.gap = "10px";

    const uniqueDays = new Set(records.map((r) => r.date)).size;
    const summaryBox = document.createElement("div");
    summaryBox.className = "record-item";
    summaryBox.innerHTML = `
      <div style="font-size:0.84rem;font-weight:800;margin-bottom:4px;">保存データ状況</div>
      <div style="font-size:0.8rem;color:#475569;">合計 <strong>${records.length}件</strong>（${uniqueDays}日分）がこの端末のブラウザに保存されています。</div>
    `;
    body.appendChild(summaryBox);

    const pwaBox = document.createElement("div");
    pwaBox.className = "pwa-guide-box";
    pwaBox.style.marginTop = "0";
    pwaBox.innerHTML = isStandaloneMode()
      ? "<strong>アプリモードで起動中</strong>ホーム画面アイコンから快適に開けています。"
      : `<strong>ホーム画面に追加（アプリ化）</strong>
         Android（Chrome）：右上の「⋮」→「アプリをインストール」または「ホーム画面に追加」<br />
         iPhone（Safari）：共有ボタン（□↑）→「ホーム画面に追加」`;
    body.appendChild(pwaBox);

    const btns = document.createElement("div");
    btns.className = "data-btn-grid";
    btns.innerHTML = `
      <button type="button" class="btn-small" id="sheetCsvBtn" style="padding:11px;">CSV出力</button>
      <button type="button" class="btn-small btn-edit" id="sheetJsonBtn" style="padding:11px;">バックアップ保存</button>
    `;
    body.appendChild(btns);

    const note = document.createElement("p");
    note.className = "hint";
    note.style.marginTop = "0";
    note.textContent = "※書き出したCSV・バックアップJSONはGitHub（Public）には置かず、スマホ内など非公開の場所に保存してください。";
    body.appendChild(note);

    const footer = document.createElement("div");
    footer.style.display = "flex";
    footer.style.gap = "8px";
    footer.style.width = "100%";

    if (deferredInstallPrompt && !isStandaloneMode()) {
      const inst = document.createElement("button");
      inst.type = "button";
      inst.className = "btn";
      inst.style.padding = "11px";
      inst.textContent = "アプリをインストール";
      inst.addEventListener("click", () => {
        closeModal();
        triggerInstall();
      });
      footer.appendChild(inst);
    }

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn-small";
    closeBtn.style.padding = "11px 18px";
    closeBtn.style.marginLeft = "auto";
    closeBtn.textContent = "閉じる";
    closeBtn.addEventListener("click", closeModal);
    footer.appendChild(closeBtn);

    openModal({
      title: "バド記録・アプリ設定",
      bodyEl: body,
      footerEl: footer
    });

    document.getElementById("sheetCsvBtn").addEventListener("click", exportCsvFile);
    document.getElementById("sheetJsonBtn").addEventListener("click", exportJsonBackup);
  });

  // Service Worker登録
  if (
    "serviceWorker" in navigator &&
    (location.protocol === "https:" ||
      location.hostname === "localhost" ||
      location.hostname === "127.0.0.1")
  ) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {
        // オフラインやローカルファイル時は静かにスキップ
      });
    });
  }

  // ---------- 全体再描画 ----------
  function refreshViews() {
    checkDuplicateDate();
    if (activeTab === "analysis") renderAnalysisTab();
    else if (activeTab === "calendar") renderCalendar();
    else if (activeTab === "list") renderList();
  }

  // 初期化
  populateListFilterOptions();
  updateAutoBmiUI();
  renderInteractiveSelections();
  checkDuplicateDate();

  const initialHash = (location.hash || "").replace("#", "");
  if (["input", "analysis", "calendar", "list"].includes(initialHash)) {
    switchTab(initialHash, { keepScroll: true });
  } else {
    switchTab("input", { keepScroll: true });
  }
})();
