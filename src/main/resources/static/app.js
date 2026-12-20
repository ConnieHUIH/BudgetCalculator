const STORAGE_KEY = "exchange_budget_clean_v4";
const JAVA_API_URL = "/api/budget";

function getTodayDateStr() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function createUniqueId(usedSet, prefix, preferredId = "") {
  const base = String(preferredId || "").trim();
  if (base && !usedSet.has(base)) {
    usedSet.add(base);
    return base;
  }
  let candidate = "";
  do {
    candidate = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  } while (usedSet.has(candidate));
  usedSet.add(candidate);
  return candidate;
}

const DEFAULT_STATE = {
  rate: 33.13,
  summaryColor: "#5b74c2",
  chartsColor: "#4b7c96",
  ledgerColor: "#3f8a62",
  proofCurrency: "USD",
  proofAmount: 8387,
  scholarshipCurrency: "TWD",
  scholarshipAmount: 0,
  currencies: [],
  periodBudget: { period: "month", amount: 0, currency: "USD", includePaid: false },
  categories: [
    {
      id: "cat_proof",
      name: "財力證明涵蓋項目",
      color: "#5b74c2",
      groups: [
        {
          id: "grp_school",
          name: "學校費用與住宿餐飲",
          collapsed: false,
          items: [
            { id: "item_iship", name: "ISHIP", currency: "USD", amount: 500, maxBase: 2000, locked: false, metaCollapsed: true },
            { id: "item_housing", name: "宿舍", currency: "USD", amount: 4000, maxBase: 8000, locked: false, metaCollapsed: true },
          ]
        }
      ]
    },
    {
      id: "cat_extra",
      name: "財力門檻外／自付項目",
      color: "#5f9473",
      groups: [
        {
          id: "grp_flight",
          name: "交通與機票",
          collapsed: false,
          items: [
            { id: "item_flight", name: "機票", currency: "TWD", amount: 29000, maxBase: 100000, locked: false, metaCollapsed: true }
          ]
        }
      ]
    }
  ],
  ledger: [
    {
      id: "led_sample_1",
      date: getTodayDateStr(),
      billingType: "current_payment",
      kind: "expense",
      name: "校內餐卡首週午餐",
      currency: "USD",
      amount: 32,
      budgetItemId: "item_dining"
    },
    {
      id: "led_sample_2",
      date: getTodayDateStr(),
      billingType: "already_paid_expense",
      kind: "expense",
      name: "機票已刷卡紀錄",
      currency: "TWD",
      amount: 29000,
      budgetItemId: "item_flight"
    }
  ]
};

const BASE_CURRENCIES = [
  { code: "USD", symbol: "US$", name: "美元" },
  { code: "TWD", symbol: "NT$", name: "台幣" }
];

let state = null;
state = normalizeState(loadLocalState());
let pieChart = null;
let barChart = null;
let saveTimer = null;
let dragItemCtx = null;
let openSwipeId = null;

function normalizeState(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const rate = Number(src.rate) > 0 ? Number(src.rate) : 33.13;
  const customList = normalizeCustomCurrencies(src.currencies);
  const usedIds = new Set();

  const rawCats = Array.isArray(src.categories) ? src.categories : structuredClone(DEFAULT_STATE.categories);
  const cats = rawCats.map((cat, cIdx) => {
    const catId = createUniqueId(usedIds, "cat", cat.id);
    const rawGroups = Array.isArray(cat.groups)
      ? cat.groups
      : [{
          id: `grp_migrated_${cIdx}`,
          name: "一般群組",
          collapsed: false,
          items: Array.isArray(cat.items) ? cat.items : []
        }];

    const groups = rawGroups.map((grp) => {
      const grpId = createUniqueId(usedIds, "grp", grp.id);
      const items = (Array.isArray(grp.items) ? grp.items : []).map((it) => {
        const itemId = createUniqueId(usedIds, "item", it.id);
        const curr = normalizeCurrencyCode(it.currency, customList, "TWD");
        const amt = Number.isFinite(Number(it.amount))
          ? Number(it.amount)
          : (curr === "USD" ? fromTwd(it.valueTwd || 0, "USD", rate) : (Number(it.valueTwd) || 0));
        const defaultMax = curr === "USD" ? 8000 : (curr === "TWD" ? 150000 : Math.max(10, Math.ceil(amt * 2) || 1000));
        const maxBase = Math.max(Number(it.maxBase) || defaultMax, amt, 10);
        return {
          id: itemId,
          name: it.name || "未命名項目",
          currency: curr,
          amount: amt,
          maxBase,
          locked: Boolean(it.locked),
          metaCollapsed: it.metaCollapsed === undefined ? true : Boolean(it.metaCollapsed)
        };
      });
      return {
        id: grpId,
        name: grp.name || "預設群組",
        collapsed: Boolean(grp.collapsed),
        items
      };
    });

    return {
      id: catId,
      name: cat.name || "未命名分類",
      color: cat.color || "#5b74c2",
      groups
    };
  });

  const ledger = (Array.isArray(src.ledger) ? src.ledger : []).map((entry) => ({
    id: createUniqueId(usedIds, "led", entry.id),
    date: entry.date || getTodayDateStr(),
    billingType: entry.billingType === "already_paid_expense" ? "already_paid_expense" : "current_payment",
    kind: entry.kind === "income" ? "income" : "expense",
    name: entry.name || "未命名帳目",
    currency: normalizeCurrencyCode(entry.currency, customList, "TWD"),
    amount: Math.max(0, Number(entry.amount) || 0),
    budgetItemId: entry.budgetItemId || ""
  }));

  return {
    rate,
    summaryColor: src.summaryColor || "#5b74c2",
    chartsColor: src.chartsColor || "#4b7c96",
    ledgerColor: src.ledgerColor || "#3f8a62",
    currencies: customList,
    periodBudget: normalizePeriodBudget(src.periodBudget, customList),
    proofCurrency: normalizeCurrencyCode(src.proofCurrency, customList, "USD"),
    proofAmount: Number.isFinite(Number(src.proofAmount)) ? Number(src.proofAmount) : 8387,
    scholarshipCurrency: normalizeCurrencyCode(src.scholarshipCurrency, customList, "TWD"),
    scholarshipAmount: Number.isFinite(Number(src.scholarshipAmount)) ? Number(src.scholarshipAmount) : 0,
    categories: cats,
    ledger
  };
}

function getOrderedBudgetItems() {
  const list = [];
  state.categories.forEach((cat, cIdx) => {
    cat.groups.forEach((grp, gIdx) => {
      grp.items.forEach((item, iIdx) => {
        list.push({
          item,
          cat,
          grp,
          catIdx: cIdx,
          grpIdx: gIdx,
          itemIdx: iIdx,
          label: `${item.name}（${cat.name} / ${grp.name}）`
        });
      });
    });
  });
  return list;
}

function clearLedgerLinksForItemIds(removedItemIdsSet) {
  if (!removedItemIdsSet || removedItemIdsSet.size === 0) return;
  state.ledger.forEach((entry) => {
    if (entry.budgetItemId && removedItemIdsSet.has(entry.budgetItemId)) {
      entry.budgetItemId = "";
    }
  });
}

// ===== 幣別：預設 USD / TWD，另可自訂（匯率定義為 1 USD = ? 該幣別） =====
function normalizeCustomCurrencies(list) {
  const out = [];
  (Array.isArray(list) ? list : []).forEach((c) => {
    const code = String((c && c.code) || "").trim().toUpperCase();
    const rate = Number(c && c.rate);
    if (!/^[A-Z0-9]{2,6}$/.test(code) || code === "USD" || code === "TWD") return;
    if (!(rate > 0) || out.some((x) => x.code === code)) return;
    out.push({
      code,
      symbol: String((c && c.symbol) || "").trim().slice(0, 6) || code,
      name: String((c && c.name) || "").trim().slice(0, 12) || code,
      rate
    });
  });
  return out;
}

function normalizePeriodBudget(raw, customList) {
  const src = raw && typeof raw === "object" ? raw : {};
  const amt = Number(src.amount);
  return {
    period: src.period === "week" ? "week" : "month",
    amount: Number.isFinite(amt) && amt >= 0 ? amt : 0,
    currency: normalizeCurrencyCode(src.currency, customList, "USD"),
    includePaid: Boolean(src.includePaid)
  };
}

function getCustomCurrencies() {
  return state && Array.isArray(state.currencies) ? state.currencies : [];
}

function getAllCurrencies() {
  return [...BASE_CURRENCIES, ...getCustomCurrencies()];
}

function findCustomCurrency(code) {
  return getCustomCurrencies().find((c) => c.code === code) || null;
}

function isKnownCurrency(code, customList = getCustomCurrencies()) {
  return code === "USD" || code === "TWD" || customList.some((c) => c.code === code);
}

function normalizeCurrencyCode(code, customList, fallback) {
  const c = String(code || "").trim().toUpperCase();
  return isKnownCurrency(c, customList) ? c : fallback;
}

function currencyOptionsHtml(selected, long = false) {
  return getAllCurrencies().map((c) => {
    let label;
    if (c.code === "USD") label = long ? "US$ 美元" : "US$";
    else if (c.code === "TWD") label = long ? "NT$ 台幣" : "NT$";
    else label = long ? `${c.code} ${c.name || ""}`.trim() : c.code;
    return `<option value="${escapeAttr(c.code)}" ${c.code === selected ? "selected" : ""}>${escapeAttr(label)}</option>`;
  }).join("");
}

function roundForCurrency(code, n) {
  const v = Number(n) || 0;
  return code === "TWD" ? Math.round(v) : Number(v.toFixed(2));
}

function toTwd(amount, currency, rate) {
  const n = Number(amount) || 0;
  const r = Number(rate) || 33.13;
  if (currency === "USD") return Math.round(n * r);
  const c = findCustomCurrency(currency);
  if (c && Number(c.rate) > 0) return Math.round((n * r) / Number(c.rate));
  return Math.round(n);
}

function fromTwd(twd, currency, rate) {
  const n = Number(twd) || 0;
  const r = Number(rate) || 33.13;
  if (currency === "USD") return Number((n / r).toFixed(2));
  const c = findCustomCurrency(currency);
  if (c && Number(c.rate) > 0) return Number(((n * Number(c.rate)) / r).toFixed(2));
  return Math.round(n);
}

function fmtCurrency(code, n) {
  if (code === "USD") return fmtUsd(n);
  if (code === "TWD") return fmtTwd(n);
  const c = findCustomCurrency(code);
  const sym = (c && c.symbol) || code;
  return sym + " " + Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function fmtFromTwd(twd, code, rate) {
  return fmtCurrency(code, fromTwd(twd, code, rate));
}

// 以「另一側」幣別顯示換算結果：USD → NT$、TWD → US$、自訂幣別 → NT$ 與 US$
function altText(twd, code, rate) {
  if (code === "USD") return fmtTwd(twd);
  if (code === "TWD") return fmtUsd(fromTwd(twd, "USD", rate));
  return `${fmtTwd(twd)} · ${fmtUsd(fromTwd(twd, "USD", rate))}`;
}

function stepForCurrency(code) {
  if (code === "USD") return 1;
  if (code === "TWD") return 100;
  const c = findCustomCurrency(code);
  const twdPerUnit = c && Number(c.rate) > 0 ? (Number(state.rate) || 33.13) / Number(c.rate) : 1;
  return Math.max(1, Math.pow(10, Math.round(Math.log10(100 / twdPerUnit))));
}

function customDefaultMax(code, amount) {
  return Math.max(Math.round(fromTwd(100000, code, state.rate)), Math.ceil((Number(amount) || 0) * 2), 10);
}

function fmtTwd(n) {
  return "NT$ " + Math.round(Number(n) || 0).toLocaleString();
}

function fmtUsd(n) {
  return "US$ " + Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function loadLocalState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (_) {}
  return structuredClone(DEFAULT_STATE);
}

function scheduleSave() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (_) {}

  if (!JAVA_API_URL || window.location.protocol === "file:") return;

  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      const res = await fetch(JAVA_API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state)
      });
      if (res.ok) {
        setStatus(`已同步儲存至後端 JSON（${new Date().toLocaleTimeString()}）`);
      } else {
        setStatus(`已存至本機，後端回傳 HTTP ${res.status}`);
      }
    } catch (_) {
      setStatus(`已存至本機瀏覽器（${new Date().toLocaleTimeString()}）`);
    }
  }, 250);
}

async function syncFromJavaOnStart() {
  if (!JAVA_API_URL || window.location.protocol === "file:") {
    setStatus("已載入本機瀏覽器儲存狀態");
    return;
  }
  try {
    const res = await fetch(JAVA_API_URL);
    if (res.status === 200) {
      const serverData = await res.json();
      if (serverData && Array.isArray(serverData.categories)) {
        state = normalizeState(serverData);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        applyRegionColors();
        renderAll();
        updateSummaryAndCharts();
        setStatus("已載入後端儲存紀錄");
        return;
      }
    } else if (res.status === 204) {
      scheduleSave();
      return;
    }
  } catch (_) {}
  setStatus("本機模式運作中");
}

function setStatus(msg) {
  document.getElementById("statusBar").textContent = msg;
}

function applyRegionColors() {
  document.getElementById("summaryCard").style.setProperty("--summary-accent", state.summaryColor);
  document.getElementById("chartsCard").style.setProperty("--charts-accent", state.chartsColor);
  document.getElementById("ledgerCard").style.setProperty("--ledger-accent", state.ledgerColor);
  document.getElementById("summaryColorPicker").value = state.summaryColor;
  document.getElementById("chartsColorPicker").value = state.chartsColor;
  document.getElementById("ledgerColorPicker").value = state.ledgerColor;
}

function toggleItemLock(catIdx, grpIdx, itemIdx) {
  const item = state.categories[catIdx].groups[grpIdx].items[itemIdx];
  item.locked = !item.locked;
  if (item.locked && openSwipeId === item.id) {
    openSwipeId = null;
  }
  renderAll();
  updateSummaryAndCharts();
  scheduleSave();
}

function toggleItemMeta(catIdx, grpIdx, itemIdx) {
  const item = state.categories[catIdx].groups[grpIdx].items[itemIdx];
  if (item.locked) return;
  item.metaCollapsed = !item.metaCollapsed;
  renderAll();
  updateSummaryAndCharts();
  scheduleSave();
}

function updateItemAmount(catIdx, grpIdx, itemIdx, newAmt, sourceId) {
  const item = state.categories[catIdx].groups[grpIdx].items[itemIdx];
  if (item.locked) return;
  const num = Number(newAmt);
  const safeAmt = Number.isFinite(num) && num >= 0
    ? roundForCurrency(item.currency, num)
    : 0;

  item.amount = safeAmt;
  if (safeAmt > item.maxBase) item.maxBase = safeAmt;

  const rangeEl = document.getElementById(`range_${item.id}`);
  const maxEl = document.getElementById(`max_${item.id}`);
  const amtEl = document.getElementById(`amt_${item.id}`);

  if (rangeEl) {
    rangeEl.max = item.maxBase;
    rangeEl.value = safeAmt;
  }
  if (maxEl && document.activeElement !== maxEl) maxEl.value = item.maxBase;
  if (amtEl && document.activeElement !== amtEl && sourceId !== amtEl.id) amtEl.value = safeAmt;

  updateSummaryAndCharts();
  scheduleSave();
}

function changeItemCurrency(catIdx, grpIdx, itemIdx, nextCurr) {
  const item = state.categories[catIdx].groups[grpIdx].items[itemIdx];
  if (item.locked || item.currency === nextCurr) return;
  const currentTwd = toTwd(item.amount, item.currency, state.rate);
  item.currency = nextCurr;
  item.amount = fromTwd(currentTwd, nextCurr, state.rate);
  if (nextCurr === "USD") {
    item.maxBase = Math.max(2000, Math.ceil(item.amount * 2));
  } else if (nextCurr === "TWD") {
    item.maxBase = Math.max(100000, Math.ceil(item.amount * 2));
  } else {
    item.maxBase = customDefaultMax(nextCurr, item.amount);
  }
  renderAll();
  updateSummaryAndCharts();
  scheduleSave();
}

function addCategory(name, color) {
  const clean = (name || "").trim();
  if (!clean) return;
  const ts = Date.now();
  state.categories.push({
    id: "cat_" + ts + "_" + Math.floor(Math.random() * 1000),
    name: clean,
    color: color || "#8c7aa9",
    groups: [{ id: "grp_" + ts, name: "預設群組", collapsed: false, items: [] }]
  });
  renderAll();
  updateSummaryAndCharts();
  scheduleSave();
}

function removeCategory(catIdx) {
  const cat = state.categories[catIdx];
  if (!cat) return;
  if (!confirm(`確定刪除分類「${cat.name}」嗎？`)) return;

  const removedIds = new Set();
  cat.groups.forEach((grp) => grp.items.forEach((it) => removedIds.add(it.id)));

  state.categories.splice(catIdx, 1);
  clearLedgerLinksForItemIds(removedIds);
  renderAll();
  updateSummaryAndCharts();
  scheduleSave();
}

function addGroup(catIdx, name) {
  const clean = (name || "").trim();
  if (!clean) return;
  state.categories[catIdx].groups.push({
    id: "grp_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
    name: clean,
    collapsed: false,
    items: []
  });
  renderAll();
  updateSummaryAndCharts();
  scheduleSave();
}

function removeGroup(catIdx, grpIdx) {
  const grp = state.categories[catIdx]?.groups[grpIdx];
  if (!grp) return;
  if (!confirm(`確定刪除群組「${grp.name}」嗎？`)) return;

  const removedIds = new Set(grp.items.map((it) => it.id));
  state.categories[catIdx].groups.splice(grpIdx, 1);
  clearLedgerLinksForItemIds(removedIds);
  renderAll();
  updateSummaryAndCharts();
  scheduleSave();
}

function addItem(catIdx, grpIdx, name, amt, curr) {
  const clean = (name || "").trim();
  const num = Number(amt);
  if (!clean || !Number.isFinite(num) || num < 0) return;
  const currency = normalizeCurrencyCode(curr, getCustomCurrencies(), "USD");
  const safeAmt = roundForCurrency(currency, num);
  const defaultMax = currency === "USD" ? 5000 : (currency === "TWD" ? 100000 : customDefaultMax(currency, safeAmt));
  state.categories[catIdx].groups[grpIdx].collapsed = false;
  state.categories[catIdx].groups[grpIdx].items.push({
    id: "item_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
    name: clean,
    currency,
    amount: safeAmt,
    maxBase: Math.max(defaultMax, safeAmt * 2),
    locked: false,
    metaCollapsed: true
  });
  renderAll();
  updateSummaryAndCharts();
  scheduleSave();
}

function removeItem(catIdx, grpIdx, itemIdx) {
  const removed = state.categories[catIdx].groups[grpIdx].items[itemIdx];
  state.categories[catIdx].groups[grpIdx].items.splice(itemIdx, 1);
  if (removed) {
    clearLedgerLinksForItemIds(new Set([removed.id]));
  }
  openSwipeId = null;
  renderAll();
  updateSummaryAndCharts();
  scheduleSave();
}

function moveItemTo(fromCat, fromGrp, fromIdx, toCat, toGrp, toIdx = null) {
  const srcItem = state.categories[fromCat]?.groups[fromGrp]?.items[fromIdx];
  if (!srcItem || srcItem.locked) return;

  const srcList = state.categories[fromCat].groups[fromGrp].items;
  const [moved] = srcList.splice(fromIdx, 1);
  if (!moved) return;

  const dstList = state.categories[toCat].groups[toGrp].items;
  state.categories[toCat].groups[toGrp].collapsed = false;

  if (toIdx === null || toIdx === undefined) {
    dstList.push(moved);
  } else {
    const adjustedIdx = (fromCat === toCat && fromGrp === toGrp && fromIdx < toIdx) ? toIdx - 1 : toIdx;
    dstList.splice(Math.max(0, Math.min(adjustedIdx, dstList.length)), 0, moved);
  }

  renderAll();
  updateSummaryAndCharts();
  scheduleSave();
}

function addLedgerEntry(dateStr, billingType, kind, name, currency, amount, budgetItemId) {
  const cleanName = (name || "").trim();
  const num = Number(amount);
  if (!cleanName || !Number.isFinite(num) || num <= 0) return;
  const curr = normalizeCurrencyCode(currency, getCustomCurrencies(), "USD");
  const safeAmt = roundForCurrency(curr, num);

  state.ledger.unshift({
    id: "led_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
    date: dateStr || getTodayDateStr(),
    billingType: billingType === "already_paid_expense" ? "already_paid_expense" : "current_payment",
    kind: kind === "income" ? "income" : "expense",
    name: cleanName,
    currency: curr,
    amount: safeAmt,
    budgetItemId: budgetItemId || ""
  });

  renderLedgerAndTrackers();
  scheduleSave();
}

function removeLedgerEntry(entryId) {
  state.ledger = state.ledger.filter((e) => e.id !== entryId);
  renderLedgerAndTrackers();
  scheduleSave();
}

function attachSwipeDelete(wrapper, contentEl, itemId, onDelete) {
  let startX = 0;
  let startY = 0;
  let currentX = 0;
  let swiping = false;
  const deleteWidth = 84;

  const setTranslate = (x, animate = true) => {
    contentEl.classList.toggle("dragging-swipe", !animate);
    contentEl.style.transform = `translateX(${x}px)`;
  };

  if (openSwipeId === itemId) {
    setTranslate(-deleteWidth, false);
  }

  contentEl.addEventListener("pointerdown", (e) => {
    if (e.target.closest("input, select, button, .drag-handle")) return;
    startX = e.clientX;
    startY = e.clientY;
    swiping = false;
    currentX = openSwipeId === itemId ? -deleteWidth : 0;
    contentEl.setPointerCapture(e.pointerId);
  });

  contentEl.addEventListener("pointermove", (e) => {
    if (!contentEl.hasPointerCapture(e.pointerId)) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!swiping && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
      swiping = true;
    }
    if (!swiping) return;
    const nextX = Math.max(-deleteWidth, Math.min(0, currentX + dx));
    setTranslate(nextX, false);
  });

  const finishSwipe = (e) => {
    if (!contentEl.hasPointerCapture(e.pointerId)) return;
    contentEl.releasePointerCapture(e.pointerId);
    if (!swiping) return;
    const dx = e.clientX - startX;
    const finalX = currentX + dx;
    if (finalX < -deleteWidth * 0.45) {
      openSwipeId = itemId;
      setTranslate(-deleteWidth, true);
    } else {
      if (openSwipeId === itemId) openSwipeId = null;
      setTranslate(0, true);
    }
  };

  contentEl.addEventListener("pointerup", finishSwipe);
  contentEl.addEventListener("pointercancel", finishSwipe);

  wrapper.querySelector(".swipe-delete-bg").addEventListener("click", () => {
    onDelete();
  });
}

function renderAll() {
  const container = document.getElementById("categoriesContainer");
  container.innerHTML = "";

  document.getElementById("proofCurrSelect").innerHTML = currencyOptionsHtml(state.proofCurrency);
  document.getElementById("proofAmountInput").value = state.proofAmount;
  document.getElementById("schCurrSelect").innerHTML = currencyOptionsHtml(state.scholarshipCurrency);
  document.getElementById("schAmountInput").value = state.scholarshipAmount;
  const ledgerCurrEl = document.getElementById("ledgerCurrSelect");
  if (ledgerCurrEl) {
    const prevLedgerCurr = isKnownCurrency(ledgerCurrEl.value) ? ledgerCurrEl.value : "USD";
    ledgerCurrEl.innerHTML = currencyOptionsHtml(prevLedgerCurr, true);
  }
  document.getElementById("rateInput").value = state.rate;

  const allGroups = [];
  state.categories.forEach((c, cI) => {
    c.groups.forEach((g, gI) => {
      allGroups.push({
        cIdx: cI,
        gIdx: gI,
        label: `${c.name || "分類"} › ${g.name || "群組"}`
      });
    });
  });

  state.categories.forEach((cat, catIdx) => {
    const card = document.createElement("div");
    card.className = "card cat-card";
    card.style.setProperty("--cat-color", cat.color || "#5b74c2");

    card.innerHTML = `
      <div class="row-flex">
        <div style="flex:1; min-width:170px;">
          <div style="display:flex; align-items:center; gap:6px;">
            <input type="color" id="catColor_${cat.id}" value="${cat.color || "#5b74c2"}" title="自訂分類顏色" />
            <input type="text" class="cat-title-input" id="catTitle_${cat.id}" value="${escapeAttr(cat.name)}" />
          </div>
          <div class="cat-subtotal" id="catSub_${cat.id}"></div>
        </div>
        <div class="btn-group">
          <button type="button" class="add-btn" id="toggleGrpForm_${cat.id}">+ 群組</button>
          <button type="button" class="mini-btn" id="delCat_${cat.id}" style="color:var(--danger);">刪除</button>
        </div>
      </div>

      <div class="add-form" id="grpForm_${cat.id}">
        <input type="text" id="newGrpName_${cat.id}" placeholder="群組名稱（例如：住宿、交通）" style="flex:1; min-width:150px;" />
        <button type="button" class="add-btn" id="confirmGrp_${cat.id}">新增</button>
      </div>

      <div id="groupsArea_${cat.id}"></div>
    `;

    card.querySelector(`#catColor_${cat.id}`).addEventListener("input", (e) => {
      state.categories[catIdx].color = e.target.value;
      card.style.setProperty("--cat-color", e.target.value);
      updateSummaryAndCharts();
      scheduleSave();
    });
    card.querySelector(`#catTitle_${cat.id}`).addEventListener("input", (e) => {
      state.categories[catIdx].name = e.target.value;
      updateSummaryAndCharts();
      scheduleSave();
    });
    card.querySelector(`#delCat_${cat.id}`).addEventListener("click", () => removeCategory(catIdx));
    card.querySelector(`#toggleGrpForm_${cat.id}`).addEventListener("click", () => {
      card.querySelector(`#grpForm_${cat.id}`).classList.toggle("active");
      card.querySelector(`#newGrpName_${cat.id}`).focus();
    });
    card.querySelector(`#confirmGrp_${cat.id}`).addEventListener("click", () => {
      const inp = card.querySelector(`#newGrpName_${cat.id}`);
      addGroup(catIdx, inp.value);
      inp.value = "";
    });

    const groupsArea = card.querySelector(`#groupsArea_${cat.id}`);

    cat.groups.forEach((grp, grpIdx) => {
      const grpBox = document.createElement("div");
      grpBox.className = "group-box";
      grpBox.dataset.catIdx = catIdx;
      grpBox.dataset.grpIdx = grpIdx;

      grpBox.innerHTML = `
        <div class="group-header">
          <div style="display:flex; flex-wrap:wrap; align-items:center; gap:6px; flex:1;">
            <button type="button" class="mini-btn" id="collapseBtn_${grp.id}" title="折疊或展開群組">${grp.collapsed ? "▸ 展開" : "▾ 收合"}</button>
            <input type="text" class="group-title-input" id="grpTitle_${grp.id}" value="${escapeAttr(grp.name)}" />
            <span class="converted-hint" id="grpSub_${grp.id}" style="font-weight:700;"></span>
          </div>
          <div class="btn-group">
            <button type="button" class="add-btn" id="toggleItemForm_${grp.id}">+ 項目</button>
            <button type="button" class="mini-btn" id="delGrp_${grp.id}" style="color:var(--danger);">刪群組</button>
          </div>
        </div>

        <div class="add-form" id="itemForm_${grp.id}">
          <input type="text" id="newItemName_${grp.id}" placeholder="項目名稱" style="flex:1; min-width:130px;" />
          <select id="newItemCurr_${grp.id}">
            ${currencyOptionsHtml("USD", true)}
          </select>
          <input type="number" id="newItemAmt_${grp.id}" placeholder="金額" min="0" step="any" style="width:98px;" />
          <button type="button" class="add-btn" id="confirmItem_${grp.id}">加入</button>
        </div>

        <div class="group-body ${grp.collapsed ? "collapsed" : ""}" id="grpBody_${grp.id}"></div>
      `;

      grpBox.querySelector(`#collapseBtn_${grp.id}`).addEventListener("click", () => {
        state.categories[catIdx].groups[grpIdx].collapsed = !state.categories[catIdx].groups[grpIdx].collapsed;
        renderAll();
        scheduleSave();
      });
      grpBox.querySelector(`#grpTitle_${grp.id}`).addEventListener("input", (e) => {
        state.categories[catIdx].groups[grpIdx].name = e.target.value;
        scheduleSave();
      });
      grpBox.querySelector(`#delGrp_${grp.id}`).addEventListener("click", () => removeGroup(catIdx, grpIdx));
      grpBox.querySelector(`#toggleItemForm_${grp.id}`).addEventListener("click", () => {
        state.categories[catIdx].groups[grpIdx].collapsed = false;
        grpBox.querySelector(`#grpBody_${grp.id}`).classList.remove("collapsed");
        grpBox.querySelector(`#itemForm_${grp.id}`).classList.toggle("active");
        grpBox.querySelector(`#newItemName_${grp.id}`).focus();
      });
      grpBox.querySelector(`#confirmItem_${grp.id}`).addEventListener("click", () => {
        const nEl = grpBox.querySelector(`#newItemName_${grp.id}`);
        const cEl = grpBox.querySelector(`#newItemCurr_${grp.id}`);
        const aEl = grpBox.querySelector(`#newItemAmt_${grp.id}`);
        addItem(catIdx, grpIdx, nEl.value, aEl.value, cEl.value);
      });

      grpBox.addEventListener("dragover", (e) => {
        if (!dragItemCtx || dragItemCtx.locked) return;
        e.preventDefault();
        grpBox.classList.add("drag-over");
      });
      grpBox.addEventListener("dragleave", (e) => {
        if (!grpBox.contains(e.relatedTarget)) {
          grpBox.classList.remove("drag-over");
        }
      });
      grpBox.addEventListener("drop", (e) => {
        e.preventDefault();
        grpBox.classList.remove("drag-over");
        if (!dragItemCtx || dragItemCtx.locked) return;
        const { catIdx: fC, grpIdx: fG, itemIdx: fI } = dragItemCtx;
        dragItemCtx = null;
        moveItemTo(fC, fG, fI, catIdx, grpIdx, null);
      });

      const grpBody = grpBox.querySelector(`#grpBody_${grp.id}`);
      if (grp.items.length === 0) {
        grpBody.innerHTML = `<div class="group-empty">尚無項目（可點「+ 項目」或拖曳項目至此）</div>`;
      } else {
        grp.items.forEach((item, itemIdx) => {
          const wrapper = document.createElement("div");
          wrapper.className = `swipe-wrapper ${item.locked ? "is-locked" : ""}`;
          wrapper.dataset.catIdx = catIdx;
          wrapper.dataset.grpIdx = grpIdx;
          wrapper.dataset.itemIdx = itemIdx;

          const step = stepForCurrency(item.currency);
          const isLocked = Boolean(item.locked);
          const disAttr = isLocked ? "disabled" : "";
                    const optionsHtml = allGroups.map((g) => {
            const sel = g.cIdx === catIdx && g.gIdx === grpIdx ? "selected" : "";
            return `<option value="${g.cIdx}:${g.gIdx}" ${sel}>${escapeAttr(g.label)}</option>`;
          }).join("");

          wrapper.innerHTML = `
            <div class="swipe-delete-bg">刪除</div>
            <div class="swipe-content" draggable="${isLocked ? "false" : "true"}">
              <div class="item-top">
                <span class="drag-handle" title="${isLocked ? "已鎖定無法拖曳" : "拖曳調整順序"}" style="${isLocked ? "opacity:0.35; cursor:not-allowed;" : ""}">⋮⋮</span>
                <input type="text" class="inline-edit-name" id="name_${item.id}" value="${escapeAttr(item.name)}" ${disAttr} />
                <select id="curr_${item.id}" title="固定計價幣別" ${disAttr}>
                  ${currencyOptionsHtml(item.currency)}
                </select>
                <input type="number" class="base-input" id="amt_${item.id}" value="${item.amount}" min="0" step="any" ${disAttr} />
                <span class="converted-hint" id="conv_${item.id}"></span>
                <button type="button" class="lock-btn ${isLocked ? "is-locked" : ""}" id="lock_${item.id}" title="${isLocked ? "點擊解鎖以編輯" : "點擊鎖定已確認項目"}">
                  ${isLocked ? "已鎖定" : "鎖定"}
                </button>
              </div>

              <input type="range" id="range_${item.id}" min="0" max="${item.maxBase}" step="${step}" value="${item.amount}" ${disAttr} />

              <div class="item-sub">
                <button type="button" class="mini-btn" id="metaToggle_${item.id}" ${disAttr}>
                  ${item.metaCollapsed ? "▸ 群組與上限" : "▾ 收合群組與上限"}
                </button>
                <span class="converted-hint">${isLocked ? "已確認鎖定（僅可解鎖或左滑刪除）" : ""}</span>
              </div>

              <div class="item-sub-controls ${item.metaCollapsed ? "collapsed" : ""}" id="metaBox_${item.id}">
                <label style="display:flex; align-items:center; gap:4px;">
                  群組：
                  <select id="move_${item.id}" style="padding:2px 6px; font-size:11.5px;" ${disAttr}>${optionsHtml}</select>
                </label>
                <label style="display:flex; align-items:center; gap:4px;">
                  上限 (${item.currency})
                  <input type="number" class="max-input" id="max_${item.id}" value="${item.maxBase}" min="10" step="${step}" ${disAttr} />
                </label>
              </div>
            </div>
          `;

          const contentEl = wrapper.querySelector(".swipe-content");
          const handleEl = wrapper.querySelector(".drag-handle");

          wrapper.querySelector(`#lock_${item.id}`).addEventListener("click", () => {
            toggleItemLock(catIdx, grpIdx, itemIdx);
          });

          wrapper.querySelector(`#metaToggle_${item.id}`).addEventListener("click", () => {
            toggleItemMeta(catIdx, grpIdx, itemIdx);
          });

          handleEl.addEventListener("pointerdown", () => {
            if (!item.locked) contentEl.setAttribute("draggable", "true");
          });
          contentEl.addEventListener("dragstart", (e) => {
            if (item.locked) {
              e.preventDefault();
              return;
            }
            dragItemCtx = { catIdx, grpIdx, itemIdx, locked: false };
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", item.id);
          });
          contentEl.addEventListener("dragend", () => {
            dragItemCtx = null;
            document.querySelectorAll(".drag-target-top").forEach((el) => el.classList.remove("drag-target-top"));
            document.querySelectorAll(".group-box.drag-over").forEach((el) => el.classList.remove("drag-over"));
          });
          wrapper.addEventListener("dragover", (e) => {
            if (!dragItemCtx || dragItemCtx.locked) return;
            e.preventDefault();
            e.stopPropagation();
            wrapper.classList.add("drag-target-top");
          });
          wrapper.addEventListener("dragleave", () => {
            wrapper.classList.remove("drag-target-top");
          });
          wrapper.addEventListener("drop", (e) => {
            e.preventDefault();
            e.stopPropagation();
            wrapper.classList.remove("drag-target-top");
            if (!dragItemCtx || dragItemCtx.locked) return;
            const { catIdx: fC, grpIdx: fG, itemIdx: fI } = dragItemCtx;
            dragItemCtx = null;
            moveItemTo(fC, fG, fI, catIdx, grpIdx, itemIdx);
          });

          attachSwipeDelete(wrapper, contentEl, item.id, () => removeItem(catIdx, grpIdx, itemIdx));

          wrapper.querySelector(`#name_${item.id}`).addEventListener("input", (e) => {
            if (item.locked) return;
            state.categories[catIdx].groups[grpIdx].items[itemIdx].name = e.target.value;
            renderLedgerSelectOptions();
            renderLedgerAndTrackers();
            scheduleSave();
          });
          wrapper.querySelector(`#curr_${item.id}`).addEventListener("change", (e) => {
            changeItemCurrency(catIdx, grpIdx, itemIdx, e.target.value);
          });
          wrapper.querySelector(`#amt_${item.id}`).addEventListener("input", (e) => {
            updateItemAmount(catIdx, grpIdx, itemIdx, e.target.value, e.target.id);
          });
          wrapper.querySelector(`#range_${item.id}`).addEventListener("input", (e) => {
            updateItemAmount(catIdx, grpIdx, itemIdx, e.target.value, e.target.id);
          });
          wrapper.querySelector(`#max_${item.id}`).addEventListener("change", (e) => {
            if (item.locked) return;
            const m = Math.max(10, Number(e.target.value) || 10);
            state.categories[catIdx].groups[grpIdx].items[itemIdx].maxBase = m;
            wrapper.querySelector(`#range_${item.id}`).max = m;
            if (state.categories[catIdx].groups[grpIdx].items[itemIdx].amount > m) {
              updateItemAmount(catIdx, grpIdx, itemIdx, m, e.target.id);
            } else {
              updateSummaryAndCharts();
              scheduleSave();
            }
          });
          wrapper.querySelector(`#move_${item.id}`).addEventListener("change", (e) => {
            if (item.locked) return;
            const [toC, toG] = e.target.value.split(":").map(Number);
            moveItemTo(catIdx, grpIdx, itemIdx, toC, toG, null);
          });

          grpBody.appendChild(wrapper);
        });
      }

      groupsArea.appendChild(grpBox);
    });

    container.appendChild(card);
  });

  syncPeriodControls();
  renderLedgerSelectOptions();
  renderLedgerAndTrackers();
}

function renderLedgerSelectOptions() {
  const sel = document.getElementById("ledgerBudgetItemSelect");
  if (!sel) return;
  const prevVal = sel.value;
  const items = getOrderedBudgetItems();
  sel.innerHTML = `<option value="">-- 不關聯特定預算項目 --</option>` +
    items.map((x) => `<option value="${escapeAttr(x.item.id)}">${escapeAttr(x.label)}</option>`).join("");
  if (items.some((x) => x.item.id === prevVal)) {
    sel.value = prevVal;
  } else {
    sel.value = "";
  }
}

function renderLedgerAndTrackers() {
  renderPeriodBudget();
  const rate = state.rate || 33.13;
  const orderedItems = getOrderedBudgetItems();
  const itemMap = new Map(orderedItems.map((x) => [x.item.id, x]));

  const spentByItemTwd = new Map();
  orderedItems.forEach((x) => spentByItemTwd.set(x.item.id, 0));

  const tbody = document.getElementById("ledgerTableBody");
  if (tbody) {
    if (state.ledger.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:var(--muted); padding:16px;">尚無記帳紀錄，上方輸入後按「新增記帳」即可開始追蹤。</td></tr>`;
    } else {
      tbody.innerHTML = state.ledger.map((entry) => {
        const entryTwd = toTwd(entry.amount, entry.currency, rate);
        const affectsBalance = entry.billingType !== "already_paid_expense";

        if (affectsBalance && entry.budgetItemId && spentByItemTwd.has(entry.budgetItemId)) {
          const delta = entry.kind === "income" ? -entryTwd : entryTwd;
          spentByItemTwd.set(
            entry.budgetItemId,
            (spentByItemTwd.get(entry.budgetItemId) || 0) + delta
          );
        }

        const linked = entry.budgetItemId ? itemMap.get(entry.budgetItemId) : null;
        const amtText = `${fmtCurrency(entry.currency, entry.amount)}（${altText(entryTwd, entry.currency, rate)}）`;

        const billingBadge = entry.billingType === "already_paid_expense"
          ? `<span class="badge-billing badge-already">已付款項目的支出（不扣餘額）</span>`
          : `<span class="badge-billing badge-current">本次付款</span>`;

        return `
          <tr>
            <td>${escapeAttr(entry.date || "")}</td>
            <td>${billingBadge}</td>
            <td><span class="badge-kind ${entry.kind === "income" ? "badge-income" : "badge-expense"}">${entry.kind === "income" ? "收入" : "開支"}</span></td>
            <td><strong>${escapeAttr(entry.name)}</strong></td>
            <td>${amtText}</td>
            <td>${linked ? escapeAttr(linked.item.name) : "<span style=\"color:var(--muted);\">未指定</span>"}</td>
            <td><button type="button" class="mini-btn" style="color:var(--danger);" data-del-led="${escapeAttr(entry.id)}">刪除</button></td>
          </tr>
        `;
      }).join("");

      tbody.querySelectorAll("[data-del-led]").forEach((btn) => {
        btn.addEventListener("click", () => removeLedgerEntry(btn.dataset.delLed));
      });
    }
  }

  const trackerCols = document.getElementById("budgetTrackerColumns");
  if (!trackerCols) return;

  if (state.categories.length === 0) {
    trackerCols.innerHTML = `<div class="converted-hint">尚無預算分類可對比。</div>`;
    return;
  }

  const renderSingleTrackerCard = ({ item, grp }) => {
    const budgetTwd = toTwd(item.amount, item.currency, rate);
    const usedTwd = spentByItemTwd.get(item.id) || 0;
    const remainTwd = budgetTwd - usedTwd;

    const budgetMain = fmtCurrency(item.currency, item.amount);
    const usedMain = fmtFromTwd(usedTwd, item.currency, rate);

    let remainText = "";
    let remainClass = "under";
    let remainSub = "";

    if (remainTwd >= 0) {
      remainText = `剩餘餘額：${fmtFromTwd(remainTwd, item.currency, rate)}`;
      remainClass = "under";
      remainSub = `約 ${altText(remainTwd, item.currency, rate)}`;
    } else {
      const overTwd = Math.abs(remainTwd);
      remainText = `已超過預算：+${fmtFromTwd(overTwd, item.currency, rate)}`;
      remainClass = "over";
      remainSub = `超出約 ${altText(overTwd, item.currency, rate)}`;
    }

    return `
      <div class="tracker-card">
        <div class="tracker-title">
          <span>${escapeAttr(item.name)}${item.locked ? "（已鎖定）" : ""}</span>
          <span class="converted-hint">${escapeAttr(grp.name)} · ${item.currency}</span>
        </div>
        <div class="tracker-row"><span>項目預算</span><strong>${budgetMain}</strong></div>
        <div class="tracker-row"><span>本次付款淨開支</span><strong>${usedMain}</strong></div>
        <div class="tracker-remain ${remainClass}">${remainText}</div>
        <div class="converted-hint" style="margin-top:2px;">${remainSub}</div>
      </div>
    `;
  };

  trackerCols.innerHTML = state.categories.map((cat, cIdx) => {
    const colItems = [];
    cat.groups.forEach((grp, gIdx) => {
      grp.items.forEach((item, iIdx) => {
        colItems.push({ item, cat, grp, catIdx: cIdx, grpIdx: gIdx, itemIdx: iIdx });
      });
    });

    const sideTag = cIdx === 0 ? "（財務證明範圍內）" : (cIdx === 1 ? "（範圍外）" : "");
    const bodyHtml = colItems.length > 0
      ? colItems.map(renderSingleTrackerCard).join("")
      : `<div class="group-empty">此側尚無預算項目</div>`;

    return `
      <div class="tracker-col" style="--col-color:${escapeAttr(cat.color || "#5b74c2")};">
        <div class="tracker-col-title">${escapeAttr(cat.name || "未命名分類")} ${sideTag}</div>
        ${bodyHtml}
      </div>
    `;
  }).join("");
}

function createSmoothBlueStripePattern(ctx, {
  bgColor = "#a0a2d6",      // 斜線底色（可自行修改）
  stripeColor = "#5a5c8b",  // 斜線線條色（可自行修改）
  lineWidth = 1.4
} = {}) {
  const size = 16;
  const pCanvas = document.createElement("canvas");
  pCanvas.width = size;
  pCanvas.height = size;
  const pCtx = pCanvas.getContext("2d");

  pCtx.fillStyle = bgColor;
  pCtx.fillRect(0, 0, size, size);

  pCtx.strokeStyle = stripeColor;
  pCtx.lineWidth = lineWidth;
  pCtx.lineCap = "round";

  const offsets = [-16, 0, 16];
  pCtx.beginPath();
  offsets.forEach((off) => {
    pCtx.moveTo(off, size);
    pCtx.lineTo(off + size, 0);
  });
  pCtx.stroke();

  return ctx.createPattern(pCanvas, "repeat");
}

function updateSummaryAndCharts() {
  const rate = Number(document.getElementById("rateInput").value) || 33.13;
  state.rate = rate;

  const proofTwd = toTwd(state.proofAmount, state.proofCurrency, rate);
  const schTwd = toTwd(state.scholarshipAmount, state.scholarshipCurrency, rate);

  document.getElementById("proofConvertedEl").textContent =
    `(${altText(proofTwd, state.proofCurrency, rate)})`;
  document.getElementById("schConvertedEl").textContent =
    `(${altText(schTwd, state.scholarshipCurrency, rate)})`;

  let totalTwd = 0;
  const catLabels = [];
  const catTotals = [];
  const catColors = [];

  state.categories.forEach((cat) => {
    let catSumTwd = 0;
    cat.groups.forEach((grp) => {
      let grpSumTwd = 0;
      grp.items.forEach((item) => {
        const itemTwd = toTwd(item.amount, item.currency, rate);
        grpSumTwd += itemTwd;
        catSumTwd += itemTwd;
        totalTwd += itemTwd;

        const convEl = document.getElementById(`conv_${item.id}`);
        if (convEl) {
          convEl.textContent = `≈ ${altText(itemTwd, item.currency, rate)}`;
        }
      });
      const grpSubEl = document.getElementById(`grpSub_${grp.id}`);
      if (grpSubEl) grpSubEl.textContent = `${fmtTwd(grpSumTwd)} · ${fmtUsd(fromTwd(grpSumTwd, "USD", rate))}`;
    });

    const catSubEl = document.getElementById(`catSub_${cat.id}`);
    if (catSubEl) catSubEl.textContent = `小計：${fmtTwd(catSumTwd)}（${fmtUsd(fromTwd(catSumTwd, "USD", rate))}）`;

    catLabels.push(cat.name || "未命名分類");
    catTotals.push(catSumTwd);
    catColors.push(cat.color || "#5b74c2");
  });

  const totalUsd = fromTwd(totalTwd, "USD", rate);
  document.getElementById("totalPriceEl").textContent = fmtTwd(totalTwd);
  document.getElementById("totalPriceUsdEl").textContent = `約 ${fmtUsd(totalUsd)}`;

  const diffTwd = totalTwd - proofTwd;
  const diffEl = document.getElementById("proofDiffEl");
  const diffUsdEl = document.getElementById("proofDiffUsdEl");
  if (diffTwd > 0) {
    diffEl.textContent = `+${fmtTwd(diffTwd)}`;
    diffEl.className = "value over";
    diffUsdEl.textContent = `高於門檻 +${fmtUsd(fromTwd(diffTwd, "USD", rate))}`;
  } else if (diffTwd < 0) {
    const absTwd = Math.abs(diffTwd);
    diffEl.textContent = `-${fmtTwd(absTwd)}`;
    diffEl.className = "value under";
    diffUsdEl.textContent = `低於門檻 -${fmtUsd(fromTwd(absTwd, "USD", rate))}`;
  } else {
    diffEl.textContent = "持平 NT$ 0";
    diffEl.className = "value";
    diffUsdEl.textContent = "與門檻相同";
  }

  const netTwd = Math.max(0, totalTwd - schTwd);
  const netEl = document.getElementById("afterScholarshipEl");
  if (totalTwd - schTwd > 0) {
    netEl.textContent = fmtTwd(netTwd);
    netEl.className = "value over";
    document.getElementById("afterScholarshipUsdEl").textContent = `約 ${fmtUsd(fromTwd(netTwd, "USD", rate))}`;
  } else {
    netEl.textContent = "NT$ 0";
    netEl.className = "value under";
    document.getElementById("afterScholarshipUsdEl").textContent = "獎學金已覆蓋";
  }

  const proofAfterTwd = Math.max(0, proofTwd - schTwd);
  document.getElementById("proofAfterSchEl").textContent = fmtTwd(proofAfterTwd);
  document.getElementById("proofAfterSchUsdEl").textContent = `約 ${fmtUsd(fromTwd(proofAfterTwd, "USD", rate))}`;

  updateCharts(catLabels, catTotals, catColors, totalTwd, proofTwd, netTwd, proofAfterTwd);
  renderLedgerAndTrackers();
}

function updateCharts(catLabels, catTotals, catColors, totalTwd, proofTwd, netTwd, proofAfterTwd) {
  if (typeof Chart === "undefined") return;

  const isOverProof = totalTwd > proofTwd;
  const overTwd = Math.max(0, totalTwd - proofTwd);
  const withinProofTwd = Math.min(totalTwd, proofTwd);

  const pieCanvas = document.getElementById("categoryPieChart");
  const pieCtx = pieCanvas.getContext("2d");
  const pieStripe = createSmoothBlueStripePattern(pieCtx);

  const pieLabels = isOverProof ? [...catLabels, "超出財力證明範圍"] : catLabels;
  const pieData = isOverProof ? [...catTotals, overTwd] : catTotals;
  const pieBg = isOverProof ? [...catColors, pieStripe] : catColors;
  const pieBorderColor = isOverProof ? [...catLabels.map(() => "#ffffff"), "#ffffff"] : catLabels.map(() => "#ffffff");

  if (pieChart) {
    pieChart.data.labels = pieLabels;
    pieChart.data.datasets[0].data = pieData;
    pieChart.data.datasets[0].backgroundColor = pieBg;
    pieChart.data.datasets[0].borderColor = pieBorderColor;
    pieChart.options.layout = { padding: isOverProof ? 14 : 4 };
    pieChart.update("none");
  } else {
    pieChart = new Chart(pieCtx, {
      type: "doughnut",
      data: {
        labels: pieLabels,
        datasets: [{ data: pieData, backgroundColor: pieBg, borderColor: pieBorderColor, borderWidth: 2 }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: isOverProof ? 14 : 4 },
        plugins: {
          legend: { position: "bottom" },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const val = Number(ctx.raw) || 0;
                const denom = isOverProof ? totalTwd + overTwd : totalTwd;
                const pct = denom > 0 ? ((val / denom) * 100).toFixed(1) : "0.0";
                return ` ${ctx.label}: ${fmtTwd(val)} (${pct}%)`;
              }
            }
          }
        }
      }
    });
  }

  const barCtx = document.getElementById("comparisonBarChart").getContext("2d");
  const barStripe = createSmoothBlueStripePattern(barCtx);
  const barLabels = ["實際總價", "財力門檻", "總價扣獎學金", "門檻扣獎學金"];

  const baseDatasetVals = isOverProof
    ? [withinProofTwd, proofTwd, netTwd, proofAfterTwd]
    : [totalTwd, proofTwd, netTwd, proofAfterTwd];
  const baseDatasetColors = [state.summaryColor, "#7d95b7", "#c94a4a", state.chartsColor];

  const overDatasetVals = isOverProof ? [overTwd, 0, 0, 0] : [0, 0, 0, 0];
  const overDatasetColors = [barStripe, "transparent", "transparent", "transparent"];

  if (barChart) {
    barChart.data.labels = barLabels;
    barChart.data.datasets[0].data = baseDatasetVals;
    barChart.data.datasets[0].backgroundColor = baseDatasetColors;

    if (!barChart.data.datasets[1]) {
      barChart.data.datasets.push({
        label: "超出財力範圍",
        data: overDatasetVals,
        backgroundColor: overDatasetColors,
        borderColor: ["#22499c", "transparent", "transparent", "transparent"],
        borderWidth: isOverProof ? 1.5 : 0,
        borderRadius: 6
      });
    } else {
      barChart.data.datasets[1].data = overDatasetVals;
      barChart.data.datasets[1].backgroundColor = overDatasetColors;
      barChart.data.datasets[1].borderColor = ["#22499c", "transparent", "transparent", "transparent"];
      barChart.data.datasets[1].borderWidth = isOverProof ? 1.5 : 0;
    }

    barChart.options.scales.x = { stacked: true };
    barChart.options.scales.y = { stacked: true, beginAtZero: true, ticks: { callback: (v) => fmtTwd(v) } };
    barChart.update("none");
  } else {
    barChart = new Chart(barCtx, {
      type: "bar",
      data: {
        labels: barLabels,
        datasets: [
          { label: "範圍內 / 基準金額", data: baseDatasetVals, backgroundColor: baseDatasetColors, borderRadius: 6 },
          {
            label: "超出財力範圍",
            data: overDatasetVals,
            backgroundColor: overDatasetColors,
            borderColor: ["#22499c", "transparent", "transparent", "transparent"],
            borderWidth: isOverProof ? 1 : 0,
            borderRadius: 6
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const v = Number(ctx.raw) || 0;
                if (ctx.datasetIndex === 1 && v <= 0) return null;
                if (isOverProof && ctx.dataIndex === 0 && ctx.datasetIndex === 0) {
                  return ` 財力範圍內：${fmtTwd(v)}（總計 ${fmtTwd(totalTwd)}）`;
                }
                if (isOverProof && ctx.dataIndex === 0 && ctx.datasetIndex === 1) {
                  return ` 超出財力範圍：+${fmtTwd(v)}`;
                }
                return ` ${ctx.label || ""}：${fmtTwd(v)}`;
              }
            }
          }
        },
        scales: {
          x: { stacked: true },
          y: { stacked: true, beginAtZero: true, ticks: { callback: (v) => fmtTwd(v) } }
        }
      }
    });
  }
}

function escapeAttr(str) {
  return String(str || "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function parseCsvLine(line) {
  const res = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else {
      if (c === '"') q = true;
      else if (c === ",") { res.push(cur); cur = ""; }
      else cur += c;
    }
  }
  res.push(cur);
  return res;
}

const ledgerDateEl = document.getElementById("ledgerDateInput");
if (ledgerDateEl && !ledgerDateEl.value) {
  ledgerDateEl.value = getTodayDateStr();
}

document.getElementById("addLedgerBtn")?.addEventListener("click", () => {
  const dateEl = document.getElementById("ledgerDateInput");
  const billingEl = document.getElementById("ledgerBillingTypeSelect");
  const kindEl = document.getElementById("ledgerKindSelect");
  const nameEl = document.getElementById("ledgerNameInput");
  const currEl = document.getElementById("ledgerCurrSelect");
  const amtEl = document.getElementById("ledgerAmtInput");
  const linkEl = document.getElementById("ledgerBudgetItemSelect");

  if (!nameEl.value.trim()) {
    alert("請輸入帳目名稱");
    nameEl.focus();
    return;
  }
  if (!(Number(amtEl.value) > 0)) {
    alert("請輸入大於 0 的價格");
    amtEl.focus();
    return;
  }

  addLedgerEntry(dateEl.value, billingEl.value, kindEl.value, nameEl.value, currEl.value, amtEl.value, linkEl.value);
  nameEl.value = "";
  amtEl.value = "";
  nameEl.focus();
});

document.getElementById("summaryColorPicker")?.addEventListener("input", (e) => {
  state.summaryColor = e.target.value;
  applyRegionColors();
  updateSummaryAndCharts();
  scheduleSave();
});

document.getElementById("chartsColorPicker")?.addEventListener("input", (e) => {
  state.chartsColor = e.target.value;
  applyRegionColors();
  updateSummaryAndCharts();
  scheduleSave();
});

document.getElementById("ledgerColorPicker")?.addEventListener("input", (e) => {
  state.ledgerColor = e.target.value;
  applyRegionColors();
  scheduleSave();
});

document.getElementById("toggleNewCatBtn")?.addEventListener("click", () => {
  document.getElementById("newCategoryForm").classList.toggle("active");
  document.getElementById("newCatName").focus();
});

document.getElementById("confirmNewCatBtn")?.addEventListener("click", () => {
  const nEl = document.getElementById("newCatName");
  const cEl = document.getElementById("newCatColor");
  addCategory(nEl.value, cEl.value);
  nEl.value = "";
  document.getElementById("newCategoryForm").classList.remove("active");
});

document.getElementById("proofCurrSelect")?.addEventListener("change", (e) => {
  const nextCurr = e.target.value;
  const curTwd = toTwd(state.proofAmount, state.proofCurrency, state.rate);
  state.proofCurrency = nextCurr;
  state.proofAmount = fromTwd(curTwd, nextCurr, state.rate);
  document.getElementById("proofAmountInput").value = state.proofAmount;
  updateSummaryAndCharts();
  scheduleSave();
});

document.getElementById("proofAmountInput")?.addEventListener("input", (e) => {
  const v = Number(e.target.value);
  state.proofAmount = Number.isFinite(v) && v >= 0 ? v : 0;
  updateSummaryAndCharts();
  scheduleSave();
});

document.getElementById("schCurrSelect")?.addEventListener("change", (e) => {
  const nextCurr = e.target.value;
  const curTwd = toTwd(state.scholarshipAmount, state.scholarshipCurrency, state.rate);
  state.scholarshipCurrency = nextCurr;
  state.scholarshipAmount = fromTwd(curTwd, nextCurr, state.rate);
  document.getElementById("schAmountInput").value = state.scholarshipAmount;
  updateSummaryAndCharts();
  scheduleSave();
});

document.getElementById("schAmountInput")?.addEventListener("input", (e) => {
  const v = Number(e.target.value);
  state.scholarshipAmount = Number.isFinite(v) && v >= 0 ? v : 0;
  updateSummaryAndCharts();
  scheduleSave();
});

document.getElementById("rateInput")?.addEventListener("input", (e) => {
  const r = Number(e.target.value);
  if (Number.isFinite(r) && r > 0) {
    state.rate = r;
    updateSummaryAndCharts();
    scheduleSave();
  }
});

document.getElementById("resetBtn")?.addEventListener("click", () => {
  if (!confirm("確定重設為預設預算、項目與記帳資料嗎？")) return;
  state = normalizeState(structuredClone(DEFAULT_STATE));
  applyRegionColors();
  renderAll();
  updateSummaryAndCharts();
  scheduleSave();
});

function buildBudgetRows() {
  const rows = [
    ["類型", "ID", "所屬ID", "名稱", "顏色/帳目類型", "折疊/收支", "鎖定/關聯項目ID", "幣別", "金額", "上限", "日期"]
  ];
  rows.push(["META", "RATE", "", "", "", "", "", "", state.rate, "", ""]);
  state.currencies.forEach((c) => {
    rows.push(["META", "CURRENCY", c.code, c.name, c.symbol, "", "", "", c.rate, "", ""]);
  });
  rows.push(["META", "COLORS", "", "", state.summaryColor, state.chartsColor, state.ledgerColor, "", "", "", ""]);
  rows.push(["META", "PROOF", "", "", "", "", "", state.proofCurrency, state.proofAmount, "", ""]);
  rows.push(["META", "SCHOLARSHIP", "", "", "", "", "", state.scholarshipCurrency, state.scholarshipAmount, "", ""]);
  rows.push(["META", "PERIOD", "", state.periodBudget.period, "", state.periodBudget.includePaid ? "1" : "0", "", state.periodBudget.currency, state.periodBudget.amount, "", ""]);

  state.categories.forEach((cat) => {
    rows.push(["CAT", cat.id, "", cat.name, cat.color, "", "", "", "", "", ""]);
    cat.groups.forEach((grp) => {
      rows.push(["GRP", grp.id, cat.id, grp.name, "", grp.collapsed ? "1" : "0", "", "", "", "", ""]);
      grp.items.forEach((it) => {
        rows.push(["ITEM", it.id, grp.id, it.name, "", "", it.locked ? "1" : "0", it.currency, it.amount, it.maxBase, ""]);
      });
    });
  });

  state.ledger.forEach((entry) => {
    rows.push(["LEDGER", entry.id, "", entry.name, entry.billingType, entry.kind, entry.budgetItemId || "", entry.currency, entry.amount, "", entry.date || ""]);
  });

  return rows;
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 100);
}

// 1. 獨立綁定：匯出 CSV
document.getElementById("exportCsvBtn")?.addEventListener("click", () => {
  const rows = buildBudgetRows();
  const csv = "\uFEFF" + rows
    .map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))
    .join("\r\n");

  triggerDownload(
    new Blob([csv], { type: "text/csv;charset=utf-8;" }),
    `exchange_budget_${getTodayDateStr()}.csv`
  );
});

// 2. 獨立綁定：匯出 Excel（.xls SpreadsheetML，支援多工作表與中文）
// 2. 獨立綁定：匯出 Excel（.xlsx，依照 App 資訊架構製作）
document.getElementById("exportExcelBtn")?.addEventListener("click", async () => {
  if (typeof ExcelJS === "undefined") {
    alert("Excel 匯出元件尚未載入，請確認 index.html 已載入 ExcelJS 4.4.0。");
    return;
  }

  const btn = document.getElementById("exportExcelBtn");
  const originalText = btn?.textContent;
  if (btn) {
    btn.disabled = true;
    btn.textContent = "正在整理 Excel…";
  }

  try {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Exchange Budget Planner";
    workbook.subject = "交換學生預算與記帳資料";
    workbook.title = "交換學生預算規劃";
    workbook.created = new Date();
    workbook.modified = new Date();

    const rate = Number(state.rate) || 33.13;
    const proofTwd = toTwd(state.proofAmount, state.proofCurrency, rate);
    const scholarshipTwd = toTwd(
      state.scholarshipAmount,
      state.scholarshipCurrency,
      rate
    );

    const items = getOrderedBudgetItems();

    const totalTwd = items.reduce(
      (sum, x) => sum + toTwd(x.item.amount, x.item.currency, rate),
      0
    );

    const netTwd = Math.max(0, totalTwd - scholarshipTwd);
    const proofAfterTwd = Math.max(0, proofTwd - scholarshipTwd);
    const overTwd = Math.max(0, totalTwd - proofTwd);
    const diffTwd = totalTwd - proofTwd;

    const itemLabelById = new Map(
      items.map((x) => [
        x.item.id,
        `${x.item.name}（${x.cat.name} / ${x.grp.name}）`
      ])
    );

    // Excel 配色：與 App 的藍、綠、灰色系保持一致
    const palette = {
      navy: "24364B",
      blue: "5B74C2",
      blueLight: "EAF0FF",
      teal: "4B7C96",
      green: "5F9473",
      greenLight: "EAF4EE",
      red: "C94A4A",
      redLight: "FCECEC",
      ink: "263445",
      muted: "6B7788",
      line: "DCE3EC",
      pale: "F4F6F9",
      white: "FFFFFF",
      stripe: "DCE8FF",
      gold: "D8A84E",
      goldLight: "FFF5DF"
    };

    const hex = (value, fallback = palette.blue) =>
      String(value || fallback).replace("#", "").toUpperCase();

    const fill = (color) => ({
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: `FF${hex(color)}` }
    });

    const borderBottom = {
      bottom: {
        style: "thin",
        color: { argb: `FF${palette.line}` }
      }
    };

    const titleStyle = {
      font: {
        name: "Aptos",
        size: 18,
        bold: true,
        color: { argb: `FF${palette.navy}` }
      },
      alignment: { vertical: "middle" }
    };

    const subtitleStyle = {
      font: {
        name: "Aptos",
        size: 10,
        color: { argb: `FF${palette.muted}` }
      },
      alignment: { vertical: "middle" }
    };

    const headerStyle = {
      font: {
        name: "Aptos",
        size: 10,
        bold: true,
        color: { argb: `FF${palette.white}` }
      },
      fill: fill(palette.navy),
      alignment: {
        vertical: "middle",
        horizontal: "center",
        wrapText: true
      },
      border: {
        bottom: {
          style: "medium",
          color: { argb: `FF${palette.blue}` }
        }
      }
    };

    const moneyFmt = '"NT$" #,##0;[Red]-"NT$" #,##0';
    const numberFmt = '#,##0.00;[Red]-#,##0.00';
    const excelMoneyFmt = (code) => {
      if (code === "USD") return '"US$" #,##0.00';
      if (code === "TWD") return moneyFmt;
      const cur = state.currencies.find((x) => x.code === code);
      const sym = String((cur && cur.symbol) || code).replace(/"/g, "");
      return `"${sym}" #,##0.00;[Red]-"${sym}" #,##0.00`;
    };

    // 表頭格式
    const applyHeader = (ws, rowNum, startCol, endCol) => {
      const row = ws.getRow(rowNum);
      row.height = 30;

      for (let c = startCol; c <= endCol; c++) {
        Object.assign(row.getCell(c), headerStyle);
      }
    };

    // 工作表標題與副標題
    const addTitle = (ws, title, subtitle, lastCol) => {
      ws.mergeCells(1, 1, 1, lastCol);
      ws.getCell(1, 1).value = title;
      ws.getCell(1, 1).style = titleStyle;
      ws.getRow(1).height = 34;

      ws.mergeCells(2, 1, 2, lastCol);
      ws.getCell(2, 1).value = subtitle;
      ws.getCell(2, 1).style = subtitleStyle;
      ws.getRow(2).height = 22;
    };

    // 一般資料列格式
    const styleBody = (ws, startRow, endRow, startCol, endCol) => {
      for (let r = startRow; r <= endRow; r++) {
        const row = ws.getRow(r);
        row.height = 22;

        for (let c = startCol; c <= endCol; c++) {
          const cell = row.getCell(c);

          cell.font = {
            name: "Aptos",
            size: 10,
            color: { argb: `FF${palette.ink}` }
          };

          cell.alignment = { vertical: "middle" };
          cell.border = borderBottom;

          if (r % 2 === 0) {
            cell.fill = fill("F8FAFC");
          }
        }
      }
    };

    // ==========================================
    // 工作表一：總覽
    // ==========================================

    const overview = workbook.addWorksheet("總覽", {
      properties: { tabColor: palette.blue }
    });

    overview.views = [{ state: "frozen", ySplit: 4 }];

    overview.columns = [
      { width: 30 },
      { width: 24 },
      { width: 24 },
      { width: 46 }
    ];

    addTitle(
      overview,
      "交換學生預算總覽",
      `資料匯出日期：${getTodayDateStr()}　｜　金額以新台幣換算，美元匯率：1 USD = ${rate.toFixed(4)} TWD`,
      4
    );

    overview.mergeCells("A4:D4");
    overview.getCell("A4").value = "一、財務概況";
    overview.getCell("A4").font = {
      bold: true,
      size: 12,
      color: { argb: `FF${palette.navy}` }
    };
    overview.getCell("A4").fill = fill(palette.blueLight);
    overview.getRow(4).height = 25;

    const summaryRows = [
      ["指標", "金額（TWD）", "換算／狀態", "說明"],
      ["預算總額", totalTwd, "預算項目合計", "所有分類、群組內項目的目前預算金額。"],
      [
        "財力證明門檻",
        proofTwd,
        `${state.proofCurrency} ${Number(state.proofAmount).toLocaleString()}`,
        "依設定的財力證明幣別、金額及匯率換算。"
      ],
      [
        diffTwd > 0
          ? "超出財力證明門檻"
          : diffTwd < 0
            ? "低於財力證明門檻"
            : "與財力證明門檻持平",
        Math.abs(diffTwd),
        diffTwd > 0
          ? "超出"
          : diffTwd < 0
            ? "尚有額度"
            : "持平",
        "以預算總額與財力證明門檻比較；此處顯示差額絕對值。"
      ],
      [
        "獎學金",
        scholarshipTwd,
        `${state.scholarshipCurrency} ${Number(state.scholarshipAmount).toLocaleString()}`,
        "依設定的獎學金幣別、金額及匯率換算。"
      ],
      [
        "扣除獎學金後預算",
        netTwd,
        "預算總額 − 獎學金（最低為 0）",
        "用於估算獎學金抵扣後的預算需求。"
      ],
      [
        "財力門檻扣除獎學金",
        proofAfterTwd,
        "財力證明門檻 − 獎學金（最低為 0）",
        "作為門檻扣除獎學金後的比較基準。"
      ],
      [
        "超出門檻金額",
        overTwd,
        overTwd > 0 ? "需要額外自付／資金安排" : "未超出",
        "僅當預算總額高於財力證明門檻時產生。"
      ]
    ];

    summaryRows.forEach((row) => overview.addRow(row));

    applyHeader(overview, 5, 1, 4);
    styleBody(overview, 6, 12, 1, 4);

    [6, 7, 8, 9, 10, 11, 12].forEach((r) => {
      overview.getCell(r, 2).numFmt = moneyFmt;
      overview.getCell(r, 2).alignment = {
        horizontal: "right",
        vertical: "middle"
      };
    });

    overview.getRow(8).getCell(1).font = {
      bold: true,
      color: {
        argb: `FF${diffTwd > 0 ? palette.red : palette.green}`
      }
    };

    overview.getRow(8).getCell(2).fill = fill(
      diffTwd > 0 ? palette.redLight : palette.greenLight
    );

    overview.getRow(12).getCell(2).fill = fill(
      overTwd > 0 ? palette.redLight : palette.greenLight
    );

    overview.mergeCells("A14:D14");
    overview.getCell("A14").value = "二、參數設定";
    overview.getCell("A14").font = {
      bold: true,
      size: 12,
      color: { argb: `FF${palette.navy}` }
    };
    overview.getCell("A14").fill = fill(palette.blueLight);
    overview.getRow(14).height = 25;

    const paramRows = [
      ["設定項目", "目前值", "", "備註"],
      ["美元兌新台幣匯率", rate, "TWD / USD", "修改 App 匯率後，匯出時會依此數值換算。"],
      ["財力證明金額", Number(state.proofAmount) || 0, state.proofCurrency, "原始設定值，非台幣換算值。"],
      ["獎學金金額", Number(state.scholarshipAmount) || 0, state.scholarshipCurrency, "原始設定值，非台幣換算值。"],
      ["總覽預算項目數", items.length, "項", "不包含記帳紀錄。"],
      ["記帳紀錄筆數", state.ledger.length, "筆", "包含本次付款與已付款項目的支出紀錄。"],
      [
        "每月／每週預算",
        Number(state.periodBudget.amount) || 0,
        `${state.periodBudget.currency} / ${state.periodBudget.period === "week" ? "每週" : "每月"}`,
        "記帳區設定的期間預算（原始設定值）。"
      ]
    ];
    state.currencies.forEach((c) => {
      paramRows.push([
        `自訂幣別 ${c.code}（${c.name}）`,
        Number(c.rate),
        `${c.code} / USD`,
        `1 USD = ${c.rate} ${c.code}；匯出時依此換算為新台幣。`
      ]);
    });
    paramRows.forEach((row) => overview.addRow(row));

    applyHeader(overview, 15, 1, 4);
    styleBody(overview, 16, 21 + state.currencies.length, 1, 4);

    overview.getCell("B16").numFmt = "0.0000";
    overview.getCell("B17").numFmt = numberFmt;
    overview.getCell("B18").numFmt = numberFmt;

    overview.autoFilter = {
      from: "A5",
      to: "D12"
    };
    // ==========================================
    // 工作表二：分類彙總——保留分類 > 群組層級
    // ==========================================

    const categorySheet = workbook.addWorksheet("分類彙總", {
      properties: { tabColor: palette.green }
    });

    categorySheet.views = [{ state: "frozen", ySplit: 4 }];
    categorySheet.columns = [
      { width: 30 },
      { width: 34 },
      { width: 18 },
      { width: 20 },
      { width: 18 },
      { width: 16 }
    ];

    addTitle(
      categorySheet,
      "分類與群組彙總",
      "依照 App 目前的分類與群組結構排列；各金額以目前匯率換算為新台幣。",
      6
    );

    categorySheet.addRow([
      "分類",
      "群組",
      "項目數",
      "群組小計（TWD）",
      "占總預算比",
      "分類顏色"
    ]);

    applyHeader(categorySheet, 3, 1, 6);

    let categoryTotalRow = 4;
    const categoryRowsStart = categoryTotalRow;
    const categoryColorRows = [];
    const categorySubtotalRows = [];

    state.categories.forEach((cat) => {
      cat.groups.forEach((grp) => {
        const groupTotal = grp.items.reduce(
          (sum, item) =>
            sum + toTwd(item.amount, item.currency, rate),
          0
        );

        categorySheet.addRow([
          cat.name,
          grp.name,
          grp.items.length,
          groupTotal,
          totalTwd > 0 ? groupTotal / totalTwd : 0,
          hex(cat.color)
        ]);

        categoryColorRows.push({
          row: categoryTotalRow,
          color: hex(cat.color)
        });

        const row = categorySheet.getRow(categoryTotalRow);
        row.getCell(4).numFmt = moneyFmt;
        row.getCell(5).numFmt = "0.0%";

        categoryTotalRow++;
      });

      const catTotal = cat.groups.reduce(
        (sum, grp) =>
          sum +
          grp.items.reduce(
            (s, item) =>
              s + toTwd(item.amount, item.currency, rate),
            0
          ),
        0
      );

      categorySheet.addRow([
        `${cat.name}｜分類小計`,
        "",
        cat.groups.reduce(
          (sum, grp) => sum + grp.items.length,
          0
        ),
        catTotal,
        totalTwd > 0 ? catTotal / totalTwd : 0,
        hex(cat.color)
      ]);

      categorySubtotalRows.push(categoryTotalRow);

      const subtotal = categorySheet.getRow(categoryTotalRow);
      subtotal.getCell(4).numFmt = moneyFmt;
      subtotal.getCell(5).numFmt = "0.0%";

      categoryTotalRow++;
    });

    categorySheet.addRow([
      "全部分類合計",
      "",
      items.length,
      totalTwd,
      totalTwd > 0 ? 1 : 0,
      ""
    ]);

    const catGrand = categorySheet.getRow(categoryTotalRow);
    catGrand.font = {
      bold: true,
      color: { argb: `FF${palette.white}` }
    };

    for (let c = 1; c <= 6; c++) {
      catGrand.getCell(c).fill = fill(palette.navy);
    }

    catGrand.getCell(4).numFmt = moneyFmt;
    catGrand.getCell(5).numFmt = "0.0%";

    styleBody(
      categorySheet,
      categoryRowsStart,
      categoryTotalRow - 1,
      1,
      6
    );

    categoryColorRows.forEach(({ row: rowNum, color }) => {
      categorySheet.getRow(rowNum).getCell(1).fill = fill(color);
      categorySheet.getRow(rowNum).getCell(1).font = {
        bold: true,
        color: { argb: "FFFFFFFF" }
      };
    });

    categorySubtotalRows.forEach((rowNum) => {
      const row = categorySheet.getRow(rowNum);
      row.font = {
        bold: true,
        color: { argb: `FF${palette.navy}` }
      };

      for (let c = 1; c <= 6; c++) {
        row.getCell(c).fill = fill(palette.blueLight);
      }
    });

    categorySheet.getRow(categoryTotalRow).height = 25;

    categorySheet.autoFilter = {
      from: "A3",
      to: `F${categoryTotalRow - 1}`
    };


    // ==========================================
    // 工作表三：預算明細
    // 與 App 中的分類、群組、項目欄位一一對應
    // ==========================================

    const detail = workbook.addWorksheet("預算明細", {
      properties: { tabColor: palette.teal }
    });

    detail.views = [{ state: "frozen", ySplit: 4 }];

    detail.columns = [
      { width: 28 },
      { width: 30 },
      { width: 28 },
      { width: 12 },
      { width: 17 },
      { width: 17 },
      { width: 20 },
      { width: 13 },
      { width: 15 },
      { width: 18 }
    ];

    addTitle(
      detail,
      "預算項目明細",
      "保留 App 的分類／群組／項目階層、原始幣別與金額、換算金額、項目上限及鎖定狀態。",
      10
    );

    detail.addRow([
      "分類",
      "群組",
      "預算項目",
      "幣別",
      "目前預算",
      "項目上限",
      "折合台幣（TWD）",
      "鎖定狀態",
      "群組狀態",
      "分類顏色"
    ]);

    applyHeader(detail, 3, 1, 10);

    const detailColorRows = [];
    const detailLockedRows = [];

    items.forEach(({ item, cat, grp }) => {
      const row = detail.addRow([
        cat.name,
        grp.name,
        item.name,
        item.currency,
        Number(item.amount) || 0,
        Number(item.maxBase) || 0,
        toTwd(item.amount, item.currency, rate),
        item.locked ? "已鎖定" : "未鎖定",
        grp.collapsed ? "已收合" : "展開中",
        hex(cat.color)
      ]);

      detailColorRows.push({
        row: row.number,
        color: hex(cat.color)
      });

      if (item.locked) {
        detailLockedRows.push(row.number);
      }

      row.getCell(5).numFmt = excelMoneyFmt(item.currency);
      row.getCell(6).numFmt = excelMoneyFmt(item.currency);

      row.getCell(7).numFmt = moneyFmt;
    });

    styleBody(
      detail,
      4,
      Math.max(4, detail.rowCount),
      1,
      10
    );

    detailColorRows.forEach(({ row: rowNum, color }) => {
      detail.getRow(rowNum).getCell(1).fill = fill(color);
      detail.getRow(rowNum).getCell(1).font = {
        bold: true,
        color: { argb: "FFFFFFFF" }
      };
    });

    detailLockedRows.forEach((rowNum) => {
      detail.getRow(rowNum).getCell(8).fill = fill(palette.goldLight);
    });

    detail.autoFilter = {
      from: "A3",
      to: `J${Math.max(3, detail.rowCount)}`
    };


    // ==========================================
    // 工作表四：記帳紀錄
    // 區分本次付款與已付款項目的支出
    // ==========================================

    const ledger = workbook.addWorksheet("記帳紀錄", {
      properties: { tabColor: palette.gold }
    });

    ledger.views = [{ state: "frozen", ySplit: 4 }];

    ledger.columns = [
      { width: 15 },
      { width: 24 },
      { width: 12 },
      { width: 30 },
      { width: 12 },
      { width: 17 },
      { width: 20 },
      { width: 42 }
    ];

    addTitle(
      ledger,
      "收支與付款紀錄",
      "依照 App 記帳區資料匯出；已付款項目的支出不扣減預算追蹤餘額，本次付款則納入追蹤。",
      8
    );

    ledger.addRow([
      "日期",
      "付款類型",
      "收支",
      "帳目名稱",
      "幣別",
      "金額",
      "折合台幣（TWD）",
      "關聯預算項目"
    ]);

    applyHeader(ledger, 3, 1, 8);

    const ledgerPaidRows = [];
    const ledgerIncomeRows = [];
    const ledgerExpenseRows = [];

    state.ledger.forEach((entry) => {
      const row = ledger.addRow([
        entry.date || "",
        entry.billingType === "already_paid_expense"
          ? "已付款項目的支出（不扣餘額）"
          : "本次付款",
        entry.kind === "income" ? "收入" : "開支",
        entry.name,
        entry.currency,
        Number(entry.amount) || 0,
        toTwd(entry.amount, entry.currency, rate),
        entry.budgetItemId
          ? (
              itemLabelById.get(entry.budgetItemId) ||
              "原關聯項目已不存在"
            )
          : "未指定"
      ]);

      row.getCell(6).numFmt = excelMoneyFmt(entry.currency);

      row.getCell(7).numFmt = moneyFmt;

      if (entry.billingType === "already_paid_expense") {
        ledgerPaidRows.push(row.number);
      }

      if (entry.kind === "income") {
        ledgerIncomeRows.push(row.number);
      } else {
        ledgerExpenseRows.push(row.number);
      }
    });

    styleBody(
      ledger,
      4,
      Math.max(4, ledger.rowCount),
      1,
      8
    );

    ledgerPaidRows.forEach((rowNum) => {
      ledger.getRow(rowNum).getCell(2).fill = fill(palette.goldLight);
    });

    ledgerIncomeRows.forEach((rowNum) => {
      ledger.getRow(rowNum).getCell(3).font = {
        bold: true,
        color: { argb: `FF${palette.green}` }
      };
    });

    ledgerExpenseRows.forEach((rowNum) => {
      ledger.getRow(rowNum).getCell(3).font = {
        bold: true,
        color: { argb: `FF${palette.red}` }
      };
    });

    ledger.autoFilter = {
      from: "A3",
      to: `H${Math.max(3, ledger.rowCount)}`
    };


    // ==========================================
    // 各工作表共通列印與檢視設定
    // ==========================================

    [overview, categorySheet, detail, ledger].forEach((ws) => {
      ws.eachRow((row) =>
        row.eachCell((cell) => {
          cell.alignment = {
            ...(cell.alignment || {}),
            vertical: "middle",
            wrapText: true
          };
        })
      );

      ws.pageSetup = {
        orientation: "landscape",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        paperSize: 9
      };

      ws.headerFooter = {
        oddFooter:
          "&L交換學生預算規劃&C&P / &N&R匯出日期：" +
          getTodayDateStr()
      };
    });


    // ==========================================
    // 產生並下載 Excel
    // ==========================================

    const buffer = await workbook.xlsx.writeBuffer();

    triggerDownload(
      new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      }),
      `exchange_budget_${getTodayDateStr()}.xlsx`
    );

  } catch (err) {
    console.error("Excel 匯出失敗", err);

    alert(
      "Excel 匯出失敗：" +
      (err?.message || "未知錯誤") +
      "。請確認 ExcelJS 已正確載入後再試一次。"
    );

  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = originalText || "匯出 Excel";
    }
  }
});

document.getElementById("importCsvBtn")?.addEventListener("click", () => document.getElementById("csvFileInput").click());

document.getElementById("csvFileInput")?.addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      const text = String(ev.target.result || "").replace(/^\uFEFF/, "");
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      if (lines.length < 2) throw new Error("CSV 無效");

      const next = normalizeState(state);
      next.currencies = [];
      const usedIds = new Set();
      const catById = new Map();
      const grpById = new Map();
      const itemIdMap = new Map();
      const importedCats = [];
      const importedLedger = [];

      for (let i = 1; i < lines.length; i++) {
        const cols = parseCsvLine(lines[i]);
        const type = cols[0];

        if (type === "META") {
          const metaKey = cols[1];
          if (metaKey === "RATE" && Number(cols[8]) > 0) next.rate = Number(cols[8]);
          if (metaKey === "CURRENCY") {
            const code = String(cols[2] || "").trim().toUpperCase();
            const cRate = Number(cols[8]);
            if (/^[A-Z0-9]{2,6}$/.test(code) && code !== "USD" && code !== "TWD" && cRate > 0 && !next.currencies.some((c) => c.code === code)) {
              next.currencies.push({ code, name: cols[3] || code, symbol: cols[4] || code, rate: cRate });
            }
          }
          if (metaKey === "COLORS") {
            if (cols[4]) next.summaryColor = cols[4];
            if (cols[5]) next.chartsColor = cols[5];
            if (cols[6]) next.ledgerColor = cols[6];
          }
          if (metaKey === "PROOF") {
            next.proofCurrency = normalizeCurrencyCode(cols[7], next.currencies, "USD");
            next.proofAmount = Number(cols[8]) || 0;
          }
          if (metaKey === "SCHOLARSHIP") {
            next.scholarshipCurrency = normalizeCurrencyCode(cols[7], next.currencies, "TWD");
            next.scholarshipAmount = Number(cols[8]) || 0;
          }
          if (metaKey === "PERIOD") {
            next.periodBudget = {
              period: cols[3] === "week" ? "week" : "month",
              includePaid: cols[5] === "1",
              currency: normalizeCurrencyCode(cols[7], next.currencies, "USD"),
              amount: Math.max(0, Number(cols[8]) || 0)
            };
          }
        } else if (type === "CAT") {
          const oldCatId = cols[1] || "";
          const newCatId = createUniqueId(usedIds, "cat", oldCatId);
          const catObj = { id: newCatId, name: cols[3] || "未命名分類", color: cols[4] || "#5b74c2", groups: [] };
          catById.set(oldCatId || newCatId, catObj);
          importedCats.push(catObj);
        } else if (type === "GRP") {
          const oldGrpId = cols[1] || "";
          const parentOldCatId = cols[2] || "";
          const parentCat = catById.get(parentOldCatId) || importedCats[importedCats.length - 1];
          if (!parentCat) continue;

          const newGrpId = createUniqueId(usedIds, "grp", oldGrpId);
          const grpObj = { id: newGrpId, name: cols[3] || "預設群組", collapsed: cols[5] === "1", items: [] };
          grpById.set(oldGrpId || newGrpId, grpObj);
          parentCat.groups.push(grpObj);
        } else if (type === "ITEM") {
          const oldItemId = cols[1] || "";
          const parentOldGrpId = cols[2] || "";
          let targetGrp = grpById.get(parentOldGrpId);
          if (!targetGrp) {
            if (!importedCats.length) {
              const fallbackCat = { id: createUniqueId(usedIds, "cat"), name: "匯入分類", color: "#5b74c2", groups: [] };
              importedCats.push(fallbackCat);
            }
            const lastCat = importedCats[importedCats.length - 1];
            if (!lastCat.groups.length) {
              lastCat.groups.push({ id: createUniqueId(usedIds, "grp"), name: "預設群組", collapsed: false, items: [] });
            }
            targetGrp = lastCat.groups[lastCat.groups.length - 1];
          }

          const newItemId = createUniqueId(usedIds, "item", oldItemId);
          if (oldItemId) itemIdMap.set(oldItemId, newItemId);

          const curr = normalizeCurrencyCode(cols[7], next.currencies, "USD");
          const amt = Number(cols[8]) || 0;
          const defaultMax = curr === "USD" ? 5000 : (curr === "TWD" ? 100000 : Math.max(10, Math.ceil(amt * 2) || 1000));
          const maxBase = Math.max(Number(cols[9]) || defaultMax, amt, 10);

          const itemObj = {
            id: newItemId,
            name: cols[3] || "項目",
            currency: curr,
            amount: amt,
            maxBase,
            locked: cols[6] === "1",
            metaCollapsed: true
          };
          targetGrp.items.push(itemObj);
        } else if (type === "LEDGER") {
          const oldLedId = cols[1] || "";
          const newLedId = createUniqueId(usedIds, "led", oldLedId);
          const rawLinkedId = cols[6] || "";
          const mappedItemId = rawLinkedId ? (itemIdMap.get(rawLinkedId) || "") : "";

          importedLedger.push({
            id: newLedId,
            name: cols[3] || "帳目",
            billingType: cols[4] === "already_paid_expense" ? "already_paid_expense" : "current_payment",
            kind: cols[5] === "income" ? "income" : "expense",
            budgetItemId: mappedItemId,
            currency: normalizeCurrencyCode(cols[7], next.currencies, "USD"),
            amount: Math.max(0, Number(cols[8]) || 0),
            date: cols[10] || getTodayDateStr()
          });
        }
      }

      next.proofCurrency = normalizeCurrencyCode(next.proofCurrency, next.currencies, "USD");
      next.scholarshipCurrency = normalizeCurrencyCode(next.scholarshipCurrency, next.currencies, "TWD");
      next.periodBudget.currency = normalizeCurrencyCode(next.periodBudget.currency, next.currencies, "USD");
      if (!importedCats.length) throw new Error("找不到分類資料");
      next.categories = importedCats;
      next.ledger = importedLedger;
      state = next;
      applyRegionColors();
      renderAll();
      updateSummaryAndCharts();
      scheduleSave();
      setStatus("已匯入 CSV（保留 ID、折疊狀態與記帳關聯）");
    } catch (err) {
      alert("匯入失敗：" + err.message);
    } finally {
      e.target.value = "";
    }
  };
  reader.readAsText(file, "UTF-8");
});

// ===== 「更多」選單 =====
function setMoreMenu(open) {
  const menu = document.getElementById("moreMenu");
  const btn = document.getElementById("moreMenuBtn");
  if (!menu || !btn) return;
  menu.hidden = !open;
  btn.setAttribute("aria-expanded", String(open));
}

document.getElementById("moreMenuBtn")?.addEventListener("click", (e) => {
  e.stopPropagation();
  setMoreMenu(document.getElementById("moreMenu").hidden);
});
document.addEventListener("click", (e) => {
  if (!e.target.closest(".more-wrap")) setMoreMenu(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") setMoreMenu(false);
});
document.getElementById("resetBtn")?.addEventListener("click", () => setMoreMenu(false));

// ===== 每月／每週預算 =====
let periodOffset = 0; // 0 = 本期，-1 = 上一期，+1 = 下一期（僅檢視，不儲存）

function pad2(n) {
  return String(n).padStart(2, "0");
}

function dateToStr(dt) {
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

function getPeriodRange(period, offset) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let start;
  let end;
  if (period === "week") {
    const dow = (today.getDay() + 6) % 7; // 週一 = 0
    start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - dow + offset * 7);
    end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  } else {
    start = new Date(today.getFullYear(), today.getMonth() + offset, 1);
    end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
  }
  return { start, end, today };
}

function syncPeriodControls() {
  const currEl = document.getElementById("periodCurrSelect");
  if (!currEl) return;
  const pb = state.periodBudget;
  currEl.innerHTML = currencyOptionsHtml(pb.currency);
  document.getElementById("periodAmountInput").value = pb.amount > 0 ? pb.amount : "";
  document.getElementById("periodIncludePaid").checked = pb.includePaid;
  document.getElementById("periodMonthBtn").classList.toggle("active", pb.period === "month");
  document.getElementById("periodWeekBtn").classList.toggle("active", pb.period === "week");
}

function renderPeriodBudget() {
  const rangeEl = document.getElementById("periodRangeEl");
  const statsEl = document.getElementById("periodStatsEl");
  const barEl = document.getElementById("periodBarEl");
  if (!rangeEl || !statsEl || !barEl) return;

  const pb = state.periodBudget;
  const rate = state.rate || 33.13;
  const isWeek = pb.period === "week";
  const { start, end, today } = getPeriodRange(pb.period, periodOffset);
  const startStr = dateToStr(start);
  const endStr = dateToStr(end);

  rangeEl.textContent = (isWeek
    ? `${startStr} ~ ${endStr}`
    : `${start.getFullYear()} 年 ${start.getMonth() + 1} 月（${startStr} ~ ${endStr}）`)
    + (periodOffset === 0 ? "　本期" : "");

  let netTwd = 0;
  let count = 0;
  state.ledger.forEach((entry) => {
    if (!entry.date || entry.date < startStr || entry.date > endStr) return;
    if (entry.billingType === "already_paid_expense" && !pb.includePaid) return;
    const t = toTwd(entry.amount, entry.currency, rate);
    netTwd += entry.kind === "income" ? -t : t;
    count++;
  });

  const budgetTwd = toTwd(pb.amount, pb.currency, rate);
  const hasBudget = budgetTwd > 0;
  const remainTwd = budgetTwd - netTwd;
  const pct = hasBudget ? Math.max(0, Math.min(100, (netTwd / budgetTwd) * 100)) : 0;

  barEl.style.width = pct + "%";
  barEl.className = hasBudget && remainTwd < 0 ? "over" : "";

  const box = (label, num, sub, numClass = "") => `
    <div class="period-stat">
      <div class="label">${label}</div>
      <div class="num ${numClass}">${num}</div>
      ${sub ? `<div class="converted-hint">${sub}</div>` : ""}
    </div>`;

  const parts = [];
  if (hasBudget) {
    const derived = isWeek
      ? `約每月 ${fmtCurrency(pb.currency, roundForCurrency(pb.currency, (pb.amount * 52) / 12))}`
      : `約每週 ${fmtCurrency(pb.currency, roundForCurrency(pb.currency, (pb.amount * 12) / 52))}`;
    parts.push(box(isWeek ? "每週預算" : "每月預算", fmtCurrency(pb.currency, pb.amount), derived));
  }
  parts.push(box(`本期淨開支（${count} 筆）`, fmtFromTwd(netTwd, pb.currency, rate), altText(netTwd, pb.currency, rate)));

  if (hasBudget) {
    if (remainTwd >= 0) {
      parts.push(box("剩餘額度", fmtFromTwd(remainTwd, pb.currency, rate), altText(remainTwd, pb.currency, rate), "under"));
    } else {
      parts.push(box("已超支", "+" + fmtFromTwd(-remainTwd, pb.currency, rate), altText(-remainTwd, pb.currency, rate), "over"));
    }
    if (periodOffset === 0 && remainTwd > 0) {
      const daysLeft = Math.round((end - today) / 86400000) + 1;
      if (daysLeft > 0) {
        parts.push(box(`剩餘 ${daysLeft} 天，每日可用`, fmtFromTwd(remainTwd / daysLeft, pb.currency, rate), altText(remainTwd / daysLeft, pb.currency, rate)));
      }
    }
  } else {
    parts.push(`<div class="converted-hint" style="align-self:center;">尚未設定預算金額；輸入後即可追蹤剩餘額度。</div>`);
  }
  statsEl.innerHTML = parts.join("");
}

function setPeriodType(type) {
  state.periodBudget.period = type;
  periodOffset = 0;
  syncPeriodControls();
  renderPeriodBudget();
  scheduleSave();
}

document.getElementById("periodMonthBtn")?.addEventListener("click", () => setPeriodType("month"));
document.getElementById("periodWeekBtn")?.addEventListener("click", () => setPeriodType("week"));
document.getElementById("periodCurrSelect")?.addEventListener("change", (e) => {
  const pb = state.periodBudget;
  const twd = toTwd(pb.amount, pb.currency, state.rate);
  pb.currency = e.target.value;
  pb.amount = fromTwd(twd, pb.currency, state.rate);
  syncPeriodControls();
  renderPeriodBudget();
  scheduleSave();
});
document.getElementById("periodAmountInput")?.addEventListener("input", (e) => {
  const v = Number(e.target.value);
  state.periodBudget.amount = Number.isFinite(v) && v >= 0 ? v : 0;
  renderPeriodBudget();
  scheduleSave();
});
document.getElementById("periodIncludePaid")?.addEventListener("change", (e) => {
  state.periodBudget.includePaid = e.target.checked;
  renderPeriodBudget();
  scheduleSave();
});
document.getElementById("periodPrevBtn")?.addEventListener("click", () => {
  periodOffset -= 1;
  renderPeriodBudget();
});
document.getElementById("periodNextBtn")?.addEventListener("click", () => {
  periodOffset += 1;
  renderPeriodBudget();
});
document.getElementById("periodTodayBtn")?.addEventListener("click", () => {
  periodOffset = 0;
  renderPeriodBudget();
});

// ===== 幣別設定視窗 =====
function openCurrencyModal() {
  renderCurrencyList();
  document.getElementById("currencyModal").hidden = false;
}

function closeCurrencyModal() {
  document.getElementById("currencyModal").hidden = true;
}

function renderCurrencyList() {
  const box = document.getElementById("currencyList");
  if (!box) return;
  const rows = [
    `<div class="currency-row"><span class="curr-label">US$ 美元 <small>（USD，預設）</small></span><span class="converted-hint">匯率請在主畫面「匯率」欄調整</span></div>`,
    `<div class="currency-row"><span class="curr-label">NT$ 台幣 <small>（TWD，預設）</small></span><span class="converted-hint">基準幣別</span></div>`
  ];
  state.currencies.forEach((c, i) => {
    rows.push(`
      <div class="currency-row">
        <span class="curr-label">${escapeAttr(c.symbol)} ${escapeAttr(c.name)} <small>（${escapeAttr(c.code)}）</small></span>
        <label class="converted-hint">1 USD =
          <input type="number" class="curr-rate-input" data-idx="${i}" value="${c.rate}" min="0" step="any" style="width:100px;" />
          ${escapeAttr(c.code)}
        </label>
        <button type="button" class="mini-btn" data-del-curr="${i}" style="color:var(--danger);">刪除</button>
      </div>`);
  });
  box.innerHTML = rows.join("");

  box.querySelectorAll(".curr-rate-input").forEach((inp) => {
    inp.addEventListener("input", (e) => {
      const v = Number(e.target.value);
      const cur = state.currencies[Number(e.target.dataset.idx)];
      if (cur && Number.isFinite(v) && v > 0) {
        cur.rate = v;
        updateSummaryAndCharts();
        scheduleSave();
      }
    });
  });
  box.querySelectorAll("[data-del-curr]").forEach((btn) => {
    btn.addEventListener("click", () => removeCurrency(Number(btn.dataset.delCurr)));
  });
}

function addCurrency(code, symbol, name, rate) {
  const c = String(code || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{2,6}$/.test(c)) {
    alert("幣別代碼請輸入 2–6 個英文字母或數字（例如 JPY）");
    return false;
  }
  if (isKnownCurrency(c, state.currencies)) {
    alert(`幣別 ${c} 已存在`);
    return false;
  }
  const r = Number(rate);
  if (!(r > 0)) {
    alert("請輸入大於 0 的匯率（1 USD 等於多少該幣別）");
    return false;
  }
  state.currencies.push({
    code: c,
    symbol: String(symbol || "").trim().slice(0, 6) || c,
    name: String(name || "").trim().slice(0, 12) || c,
    rate: r
  });
  renderCurrencyList();
  renderAll();
  updateSummaryAndCharts();
  scheduleSave();
  return true;
}

function removeCurrency(idx) {
  const cur = state.currencies[idx];
  if (!cur) return;
  const code = cur.code;

  let usage = 0;
  state.categories.forEach((cat) => cat.groups.forEach((grp) => grp.items.forEach((it) => {
    if (it.currency === code) usage++;
  })));
  state.ledger.forEach((e) => { if (e.currency === code) usage++; });
  if (state.proofCurrency === code) usage++;
  if (state.scholarshipCurrency === code) usage++;
  if (state.periodBudget.currency === code) usage++;

  const msg = usage > 0
    ? `幣別 ${code} 目前被 ${usage} 處使用（項目、記帳、財力門檻或獎學金）。刪除後這些金額會依目前匯率轉為 NT$。要繼續嗎？`
    : `確定刪除幣別 ${code} 嗎？`;
  if (!confirm(msg)) return;

  const rate = state.rate;
  state.categories.forEach((cat) => cat.groups.forEach((grp) => grp.items.forEach((it) => {
    if (it.currency !== code) return;
    const twd = toTwd(it.amount, code, rate);
    it.currency = "TWD";
    it.amount = twd;
    it.maxBase = Math.max(100000, Math.ceil(it.amount * 2));
  })));
  state.ledger.forEach((e) => {
    if (e.currency !== code) return;
    e.amount = toTwd(e.amount, code, rate);
    e.currency = "TWD";
  });
  if (state.proofCurrency === code) {
    state.proofAmount = toTwd(state.proofAmount, code, rate);
    state.proofCurrency = "TWD";
  }
  if (state.scholarshipCurrency === code) {
    state.scholarshipAmount = toTwd(state.scholarshipAmount, code, rate);
    state.scholarshipCurrency = "TWD";
  }
  if (state.periodBudget.currency === code) {
    state.periodBudget.amount = toTwd(state.periodBudget.amount, code, rate);
    state.periodBudget.currency = "TWD";
  }

  state.currencies.splice(idx, 1);
  renderCurrencyList();
  renderAll();
  updateSummaryAndCharts();
  scheduleSave();
}

document.getElementById("currencySettingsBtn")?.addEventListener("click", () => {
  setMoreMenu(false);
  openCurrencyModal();
});
document.getElementById("closeCurrencyModalBtn")?.addEventListener("click", closeCurrencyModal);
document.getElementById("currencyModal")?.addEventListener("click", (e) => {
  if (e.target.id === "currencyModal") closeCurrencyModal();
});
document.addEventListener("keydown", (e) => {
  const modal = document.getElementById("currencyModal");
  if (e.key === "Escape" && modal && !modal.hidden) closeCurrencyModal();
});
document.getElementById("addCurrencyBtn")?.addEventListener("click", () => {
  const codeEl = document.getElementById("newCurrCode");
  const symEl = document.getElementById("newCurrSymbol");
  const nameEl = document.getElementById("newCurrName");
  const rateEl = document.getElementById("newCurrRate");
  if (addCurrency(codeEl.value, symEl.value, nameEl.value, rateEl.value)) {
    codeEl.value = "";
    symEl.value = "";
    nameEl.value = "";
    rateEl.value = "";
    codeEl.focus();
  }
});

applyRegionColors();
renderAll();
updateSummaryAndCharts();
syncFromJavaOnStart();