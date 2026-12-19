const STORAGE_KEY = "exchange_budget_clean_v3";
const JAVA_API_URL = "/api/budget";

function getTodayDateStr() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const DEFAULT_STATE = {
  rate: 33.13,
  summaryColor: "#5b74c2",
  chartsColor: "#4b7c96",
  ledgerColor: "#3f8a62",
  proofCurrency: "USD",
  proofAmount: 8387,
  scholarshipCurrency: "TWD",
  scholarshipAmount: 15000,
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
            { id: "item_iship", name: "ISHIP", currency: "USD", amount: 537, maxBase: 2000, locked: false, metaCollapsed: true },
            { id: "item_housing", name: "宿舍", currency: "USD", amount: 3592, maxBase: 8000, locked: false, metaCollapsed: true },
            { id: "item_dining", name: "DiningPlan", currency: "USD", amount: 1303, maxBase: 5000, locked: false, metaCollapsed: true }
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

let state = normalizeState(loadLocalState());
let pieChart = null;
let barChart = null;
let saveTimer = null;
let dragItemCtx = null;
let openSwipeId = null;

function normalizeState(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const rate = Number(src.rate) > 0 ? Number(src.rate) : 33.13;
  const cats = Array.isArray(src.categories) ? src.categories : structuredClone(DEFAULT_STATE.categories);

  cats.forEach((cat, cIdx) => {
    if (!Array.isArray(cat.groups)) {
      cat.groups = [{
        id: `grp_migrated_${cIdx}`,
        name: "一般群組",
        collapsed: false,
        items: Array.isArray(cat.items) ? cat.items : []
      }];
      delete cat.items;
    }
    cat.groups.forEach((grp) => {
      grp.collapsed = Boolean(grp.collapsed);
      grp.items = (Array.isArray(grp.items) ? grp.items : []).map((it) => {
        const curr = it.currency === "USD" ? "USD" : "TWD";
        const amt = Number.isFinite(Number(it.amount))
          ? Number(it.amount)
          : (curr === "USD" ? fromTwd(it.valueTwd || 0, "USD", rate) : (Number(it.valueTwd) || 0));
        const defaultMax = curr === "USD" ? 8000 : 150000;
        const maxBase = Math.max(Number(it.maxBase) || defaultMax, amt, 10);
        return {
          id: it.id || ("it_" + Math.random().toString(36).slice(2, 8)),
          name: it.name || "未命名項目",
          currency: curr,
          amount: amt,
          maxBase,
          locked: Boolean(it.locked),
          metaCollapsed: it.metaCollapsed === undefined ? true : Boolean(it.metaCollapsed)
        };
      });
    });
  });

  const ledger = (Array.isArray(src.ledger) ? src.ledger : []).map((entry) => ({
    id: entry.id || ("led_" + Math.random().toString(36).slice(2, 8)),
    date: entry.date || getTodayDateStr(),
    billingType: entry.billingType === "already_paid_expense" ? "already_paid_expense" : "current_payment",
    kind: entry.kind === "income" ? "income" : "expense",
    name: entry.name || "未命名帳目",
    currency: entry.currency === "USD" ? "USD" : "TWD",
    amount: Math.max(0, Number(entry.amount) || 0),
    budgetItemId: entry.budgetItemId || ""
  }));

  return {
    rate,
    summaryColor: src.summaryColor || "#5b74c2",
    chartsColor: src.chartsColor || "#4b7c96",
    ledgerColor: src.ledgerColor || "#3f8a62",
    proofCurrency: src.proofCurrency === "TWD" ? "TWD" : "USD",
    proofAmount: Number.isFinite(Number(src.proofAmount)) ? Number(src.proofAmount) : 8387,
    scholarshipCurrency: src.scholarshipCurrency === "USD" ? "USD" : "TWD",
    scholarshipAmount: Number.isFinite(Number(src.scholarshipAmount)) ? Number(src.scholarshipAmount) : 15000,
    categories: cats,
    ledger
  };
}

// 依目前分類與群組的實際順序回傳所有預算項目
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

function toTwd(amount, currency, rate) {
  const n = Number(amount) || 0;
  const r = Number(rate) || 33.13;
  return currency === "USD" ? Math.round(n * r) : Math.round(n);
}

function fromTwd(twd, currency, rate) {
  const n = Number(twd) || 0;
  const r = Number(rate) || 33.13;
  return currency === "USD" ? Number((n / r).toFixed(2)) : Math.round(n);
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
    ? (item.currency === "USD" ? Number(num.toFixed(2)) : Math.round(num))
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
  item.maxBase = nextCurr === "USD"
    ? Math.max(2000, Math.ceil(item.amount * 2))
    : Math.max(100000, Math.ceil(item.amount * 2));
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
  if (!confirm(`確定刪除分類「${cat.name}」嗎？`)) return;
  state.categories.splice(catIdx, 1);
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
  const grp = state.categories[catIdx].groups[grpIdx];
  if (!confirm(`確定刪除群組「${grp.name}」嗎？`)) return;
  state.categories[catIdx].groups.splice(grpIdx, 1);
  renderAll();
  updateSummaryAndCharts();
  scheduleSave();
}

function addItem(catIdx, grpIdx, name, amt, curr) {
  const clean = (name || "").trim();
  const num = Number(amt);
  if (!clean || !Number.isFinite(num) || num < 0) return;
  const currency = curr === "TWD" ? "TWD" : "USD";
  const safeAmt = currency === "USD" ? Number(num.toFixed(2)) : Math.round(num);
  state.categories[catIdx].groups[grpIdx].collapsed = false;
  state.categories[catIdx].groups[grpIdx].items.push({
    id: "item_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
    name: clean,
    currency,
    amount: safeAmt,
    maxBase: Math.max(currency === "USD" ? 5000 : 100000, safeAmt * 2),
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
    state.ledger.forEach((entry) => {
      if (entry.budgetItemId === removed.id) entry.budgetItemId = "";
    });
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
  const curr = currency === "TWD" ? "TWD" : "USD";
  const safeAmt = curr === "USD" ? Number(num.toFixed(2)) : Math.round(num);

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

  document.getElementById("proofCurrSelect").value = state.proofCurrency;
  document.getElementById("proofAmountInput").value = state.proofAmount;
  document.getElementById("schCurrSelect").value = state.scholarshipCurrency;
  document.getElementById("schAmountInput").value = state.scholarshipAmount;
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
            <option value="USD">US$ 美元</option>
            <option value="TWD">NT$ 台幣</option>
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

          const step = item.currency === "USD" ? 1 : 100;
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
                  <option value="USD" ${item.currency === "USD" ? "selected" : ""}>US$</option>
                  <option value="TWD" ${item.currency === "TWD" ? "selected" : ""}>NT$</option>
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
  const rate = state.rate || 33.13;
  const orderedItems = getOrderedBudgetItems();
  const itemMap = new Map(orderedItems.map((x) => [x.item.id, x]));

  // 僅「本次付款」會影響預算餘額；「已付款項目的支出」不扣錢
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
        const amtText = entry.currency === "USD"
          ? `${fmtUsd(entry.amount)}（${fmtTwd(entryTwd)}）`
          : `${fmtTwd(entry.amount)}（${fmtUsd(fromTwd(entryTwd, "USD", rate))}）`;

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

  // 左欄：財務證明範圍內（索引 0）；右欄：範圍外（索引 1）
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

    const budgetMain = item.currency === "USD" ? fmtUsd(item.amount) : fmtTwd(budgetTwd);
    const usedMain = item.currency === "USD" ? fmtUsd(fromTwd(usedTwd, "USD", rate)) : fmtTwd(usedTwd);

    let remainText = "";
    let remainClass = "under";
    let remainSub = "";

    if (remainTwd >= 0) {
      remainText = `剩餘餘額：${item.currency === "USD" ? fmtUsd(fromTwd(remainTwd, "USD", rate)) : fmtTwd(remainTwd)}`;
      remainClass = "under";
      remainSub = item.currency === "USD" ? `約 ${fmtTwd(remainTwd)}` : `約 ${fmtUsd(fromTwd(remainTwd, "USD", rate))}`;
    } else {
      const overTwd = Math.abs(remainTwd);
      remainText = `已超過預算：+${item.currency === "USD" ? fmtUsd(fromTwd(overTwd, "USD", rate)) : fmtTwd(overTwd)}`;
      remainClass = "over";
      remainSub = item.currency === "USD" ? `超出約 ${fmtTwd(overTwd)}` : `超出約 ${fmtUsd(fromTwd(overTwd, "USD", rate))}`;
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

function updateSummaryAndCharts() {
  const rate = Number(document.getElementById("rateInput").value) || 33.13;
  state.rate = rate;

  const proofTwd = toTwd(state.proofAmount, state.proofCurrency, rate);
  const schTwd = toTwd(state.scholarshipAmount, state.scholarshipCurrency, rate);

  document.getElementById("proofConvertedEl").textContent =
    state.proofCurrency === "USD" ? `(${fmtTwd(proofTwd)})` : `(${fmtUsd(fromTwd(proofTwd, "USD", rate))})`;
  document.getElementById("schConvertedEl").textContent =
    state.scholarshipCurrency === "TWD" ? `(${fmtUsd(fromTwd(schTwd, "USD", rate))})` : `(${fmtTwd(schTwd)})`;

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
          convEl.textContent = item.currency === "USD"
            ? `≈ ${fmtTwd(itemTwd)}`
            : `≈ ${fmtUsd(fromTwd(itemTwd, "USD", rate))}`;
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
  const pieCtx = document.getElementById("categoryPieChart").getContext("2d");
  if (pieChart) {
    pieChart.data.labels = catLabels;
    pieChart.data.datasets[0].data = catTotals;
    pieChart.data.datasets[0].backgroundColor = catColors;
    pieChart.update("none");
  } else {
    pieChart = new Chart(pieCtx, {
      type: "doughnut",
      data: {
        labels: catLabels,
        datasets: [{ data: catTotals, backgroundColor: catColors, borderWidth: 2, borderColor: "#fff" }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "bottom" },
          tooltip: { callbacks: { label: (ctx) => ` ${ctx.label}: ${fmtTwd(ctx.raw)}` } }
        }
      }
    });
  }

  const barCtx = document.getElementById("comparisonBarChart").getContext("2d");
  const barVals = [totalTwd, proofTwd, netTwd, proofAfterTwd];
  if (barChart) {
    barChart.data.datasets[0].data = barVals;
    barChart.update("none");
  } else {
    barChart = new Chart(barCtx, {
      type: "bar",
      data: {
        labels: ["實際總價", "財力門檻", "總價扣獎學金", "門檻扣獎學金"],
        datasets: [{
          data: barVals,
          backgroundColor: [state.summaryColor, "#94a3b8", "#c94a4a", state.chartsColor],
          borderRadius: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (ctx) => ` ${fmtTwd(ctx.raw)}` } }
        },
        scales: {
          y: { beginAtZero: true, ticks: { callback: (v) => fmtTwd(v) } }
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

// ==========================================
// ExcelJS 樣式工具與排版匯出
// ==========================================
function hexToArgb(hex, fallback = "FF5B74C2") {
  const clean = String(hex || "").replace("#", "").trim();
  if (/^[0-9A-Fa-f]{6}$/.test(clean)) {
    return "FF" + clean.toUpperCase();
  }
  return fallback;
}

function getSoftTintArgb(hex, fallback = "FFF1F5F9") {
  const clean = String(hex || "").replace("#", "").trim();
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) return fallback;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const mix = (c) => Math.round(c * 0.14 + 255 * 0.86);
  const toHex = (n) => n.toString(16).padStart(2, "0").toUpperCase();
  return `FF${toHex(mix(r))}${toHex(mix(g))}${toHex(mix(b))}`;
}

function applyThinBorder(cell, borderColor = "FFCBD5E1") {
  cell.border = {
    top: { style: "thin", color: { argb: borderColor } },
    left: { style: "thin", color: { argb: borderColor } },
    bottom: { style: "thin", color: { argb: borderColor } },
    right: { style: "thin", color: { argb: borderColor } }
  };
}

function styleBannerRow(sheet, rowNumber, text, argbColor) {
  const row = sheet.getRow(rowNumber);
  row.height = 26;
  row.getCell(1).value = text;
  row.getCell(1).font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
  row.getCell(1).alignment = { vertical: "middle", horizontal: "left" };
  for (let c = 1; c <= 8; c++) {
    row.getCell(c).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: argbColor }
    };
  }
}

document.getElementById("exportExcelBtn")?.addEventListener("click", async () => {
  if (typeof ExcelJS === "undefined") {
    alert("ExcelJS 尚未載入完成，請確認網路連線或 index.html 已加入 ExcelJS CDN。");
    return;
  }

  const rate = Number(state.rate) || 33.13;
  const proofTwd = toTwd(state.proofAmount, state.proofCurrency, rate);
  const proofUsd = state.proofCurrency === "USD" ? state.proofAmount : fromTwd(proofTwd, "USD", rate);
  const schTwd = toTwd(state.scholarshipAmount, state.scholarshipCurrency, rate);

  let totalTwd = 0;
  state.categories.forEach((cat) => {
    cat.groups.forEach((grp) => {
      grp.items.forEach((it) => {
        totalTwd += toTwd(it.amount, it.currency, rate);
      });
    });
  });
  const totalUsd = fromTwd(totalTwd, "USD", rate);
  const diffTwd = totalTwd - proofTwd;
  const diffUsd = fromTwd(diffTwd, "USD", rate);
  const netTwd = Math.max(0, totalTwd - schTwd);
  const netUsd = fromTwd(netTwd, "USD", rate);
  const proofAfterTwd = Math.max(0, proofTwd - schTwd);
  const proofAfterUsd = fromTwd(proofAfterTwd, "USD", rate);

  const wb = new ExcelJS.Workbook();
  wb.creator = "交換預算試算器";
  wb.created = new Date();

  const summaryArgb = hexToArgb(state.summaryColor, "FF5B74C2");
  const ledgerArgb = hexToArgb(state.ledgerColor, "FF3F8A62");

  // Sheet 1: 預算總覽與明細
  const ws1 = wb.addWorksheet("預算總覽與明細", {
    views: [{ state: "frozen", ySplit: 2 }]
  });
  ws1.columns = [
    { width: 16 },
    { width: 26 },
    { width: 12 },
    { width: 16 },
    { width: 18 },
    { width: 16 },
    { width: 16 },
    { width: 22 }
  ];

  ws1.mergeCells("A1:H1");
  styleBannerRow(ws1, 1, "交換預算試算器 — 總覽與階層明細", summaryArgb);

  const paramRow = ws1.addRow([
    "參數設定",
    `匯率：1 USD = ${rate} TWD`,
    "財力門檻",
    state.proofAmount,
    `TWD ${proofTwd.toLocaleString()}`,
    `USD ${Number(proofUsd).toLocaleString()}`,
    "獎學金",
    `${state.scholarshipCurrency} ${Number(state.scholarshipAmount).toLocaleString()}`
  ]);
  paramRow.height = 22;
  paramRow.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
    cell.font = { size: 10.5, color: { argb: "FF334155" } };
    applyThinBorder(cell);
  });

  const sumHeader = ws1.addRow([
    "彙總指標",
    "實際預估總價",
    "實際 vs. 財力門檻",
    "扣獎學金後需備",
    "財力扣獎學金參考",
    "",
    "",
    ""
  ]);
  sumHeader.font = { bold: true, size: 10.5, color: { argb: "FF1E293B" } };
  sumHeader.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
    applyThinBorder(cell);
  });

  const sumValRow = ws1.addRow([
    "TWD / USD",
    `${fmtTwd(totalTwd)} (${fmtUsd(totalUsd)})`,
    `${diffTwd >= 0 ? "+" : "-"}${fmtTwd(Math.abs(diffTwd))} (${diffUsd >= 0 ? "+" : "-"}${fmtUsd(Math.abs(diffUsd))})`,
    `${fmtTwd(netTwd)} (${fmtUsd(netUsd)})`,
    `${fmtTwd(proofAfterTwd)} (${fmtUsd(proofAfterUsd)})`,
    "",
    "",
    ""
  ]);
  sumValRow.height = 22;
  sumValRow.eachCell((cell, colNumber) => {
    cell.font = { bold: true, size: 10.5 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
    applyThinBorder(cell);
    if (colNumber === 3) {
      cell.font = { bold: true, color: { argb: diffTwd > 0 ? "FFC94A4A" : "FF3F8A62" } };
    }
  });

  ws1.addRow([]);

  const detailHeader = ws1.addRow([
    "狀態 / 層級",
    "分類 / 群組 / 項目名稱",
    "計價幣別",
    "原幣金額",
    "折合台幣 (NT$)",
    "折合美元 (US$)",
    "滑桿上限",
    "說明"
  ]);
  detailHeader.height = 22;
  detailHeader.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10.5 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF334155" } };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    applyThinBorder(cell);
  });

  state.categories.forEach((cat) => {
    const catArgb = hexToArgb(cat.color, "FF5B74C2");
    const catTint = getSoftTintArgb(cat.color, "FFEEF2FF");

    let catSumTwd = 0;
    cat.groups.forEach((grp) => grp.items.forEach((it) => { catSumTwd += toTwd(it.amount, it.currency, rate); }));

    const catRow = ws1.addRow(["分類", cat.name, "", "", catSumTwd, fromTwd(catSumTwd, "USD", rate), "", "分類小計"]);
    catRow.height = 22;
    catRow.eachCell((cell, colIdx) => {
      cell.font = { bold: true, size: 11, color: { argb: colIdx <= 2 ? "FFFFFFFF" : "FF1E293B" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: colIdx <= 2 ? catArgb : catTint } };
      applyThinBorder(cell);
      if (colIdx === 5) cell.numFmt = "#,##0";
      if (colIdx === 6) cell.numFmt = "#,##0.00";
    });

    cat.groups.forEach((grp) => {
      let grpSumTwd = 0;
      grp.items.forEach((it) => { grpSumTwd += toTwd(it.amount, it.currency, rate); });

      const grpRow = ws1.addRow([
        grp.collapsed ? "群組（已收合）" : "群組",
        grp.name,
        "",
        "",
        grpSumTwd,
        fromTwd(grpSumTwd, "USD", rate),
        "",
        "群組小計"
      ]);
      grpRow.height = 20;
      grpRow.eachCell((cell, colIdx) => {
        cell.font = { bold: true, size: 10, color: { argb: "FF334155" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
        applyThinBorder(cell);
        if (colIdx === 5) cell.numFmt = "#,##0";
        if (colIdx === 6) cell.numFmt = "#,##0.00";
      });

      grp.items.forEach((it) => {
        const itTwd = toTwd(it.amount, it.currency, rate);
        const itUsd = it.currency === "USD" ? it.amount : fromTwd(itTwd, "USD", rate);
        const isLocked = Boolean(it.locked);

        const itemRow = ws1.addRow([
          isLocked ? "已鎖定" : "未確認",
          it.name,
          it.currency,
          it.amount,
          itTwd,
          itUsd,
          it.maxBase,
          isLocked ? "已確認鎖定（防誤改）" : ""
        ]);
        itemRow.height = 20;
        itemRow.eachCell((cell, colIdx) => {
          cell.font = { size: 10, color: { argb: isLocked ? "FF475569" : "FF1E293B" } };
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: isLocked ? "FFF1F5F9" : "FFFFFFFF" } };
          applyThinBorder(cell);
          if (colIdx === 1 || colIdx === 3) cell.alignment = { horizontal: "center", vertical: "middle" };
          if (colIdx === 4) { cell.alignment = { horizontal: "right", vertical: "middle" }; cell.numFmt = it.currency === "USD" ? "#,##0.00" : "#,##0"; }
          if (colIdx === 5) { cell.alignment = { horizontal: "right", vertical: "middle" }; cell.numFmt = "#,##0"; }
          if (colIdx === 6) { cell.alignment = { horizontal: "right", vertical: "middle" }; cell.numFmt = "#,##0.00"; }
          if (colIdx === 7) { cell.alignment = { horizontal: "right", vertical: "middle" }; cell.numFmt = it.currency === "USD" ? "#,##0.00" : "#,##0"; }
        });
      });
    });
  });

  // Sheet 2: 記帳明細
  const ws2 = wb.addWorksheet("記帳明細", {
    views: [{ state: "frozen", ySplit: 2 }]
  });
  ws2.columns = [
    { width: 14 },
    { width: 26 },
    { width: 10 },
    { width: 26 },
    { width: 12 },
    { width: 15 },
    { width: 16 },
    { width: 24 }
  ];
  ws2.mergeCells("A1:H1");
  styleBannerRow(ws2, 1, "實際記帳明細", ledgerArgb);

  const ledHeader = ws2.addRow(["日期", "帳目類型", "收支", "名稱", "幣別", "原幣金額", "折合台幣 (NT$)", "關聯預算項目"]);
  ledHeader.height = 22;
  ledHeader.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10.5 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF334155" } };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    applyThinBorder(cell);
  });

  const orderedItems = getOrderedBudgetItems();
  const itemNameMap = new Map(orderedItems.map((x) => [x.item.id, x.item.name]));

  state.ledger.forEach((entry) => {
    const entryTwd = toTwd(entry.amount, entry.currency, rate);
    const billingLabel = entry.billingType === "already_paid_expense"
      ? "已付款項目的支出（不扣餘額）"
      : "本次付款";
    const kindLabel = entry.kind === "income" ? "收入" : "開支";
    const linkedName = entry.budgetItemId ? (itemNameMap.get(entry.budgetItemId) || "已刪除項目") : "未指定";

    const r = ws2.addRow([entry.date || "", billingLabel, kindLabel, entry.name, entry.currency, entry.amount, entryTwd, linkedName]);
    r.height = 20;
    r.eachCell((cell, colIdx) => {
      cell.font = { size: 10, color: { argb: "FF1E293B" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
      applyThinBorder(cell);
      if (colIdx === 1 || colIdx === 3 || colIdx === 5) cell.alignment = { horizontal: "center", vertical: "middle" };
      if (colIdx === 6) { cell.alignment = { horizontal: "right", vertical: "middle" }; cell.numFmt = entry.currency === "USD" ? "#,##0.00" : "#,##0"; }
      if (colIdx === 7) { cell.alignment = { horizontal: "right", vertical: "middle" }; cell.numFmt = "#,##0"; }
    });
  });

  // Sheet 3: 項目餘額追蹤（左：財務證明範圍內 ／ 右：範圍外）
  const ws3 = wb.addWorksheet("項目餘額追蹤", {
    views: [{ state: "frozen", ySplit: 2 }]
  });
  ws3.columns = [
    { width: 18 },
    { width: 15 },
    { width: 15 },
    { width: 20 },
    { width: 18 },
    { width: 15 },
    { width: 15 },
    { width: 20 }
  ];
  ws3.mergeCells("A1:H1");
  styleBannerRow(ws3, 1, "各預算項目餘額／超支追蹤（左：財務證明範圍內 ／ 右：範圍外）", ledgerArgb);

  const trHeader = ws3.addRow([
    "範圍內項目", "項目預算", "本次付款淨開支", "剩餘餘額 / 已超支",
    "範圍外項目", "項目預算", "本次付款淨開支", "剩餘餘額 / 已超支"
  ]);
  trHeader.height = 22;
  trHeader.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10.5 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF334155" } };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    applyThinBorder(cell);
  });

  const spentByItemTwd = new Map();
  orderedItems.forEach((x) => spentByItemTwd.set(x.item.id, 0));
  state.ledger.forEach((entry) => {
    if (entry.billingType === "already_paid_expense") return;
    if (!entry.budgetItemId || !spentByItemTwd.has(entry.budgetItemId)) return;
    const t = toTwd(entry.amount, entry.currency, rate);
    spentByItemTwd.set(entry.budgetItemId, (spentByItemTwd.get(entry.budgetItemId) || 0) + (entry.kind === "income" ? -t : t));
  });

  const buildTrackerEntries = (cat) => {
    if (!cat) return [];
    const arr = [];
    cat.groups.forEach((grp) => {
      grp.items.forEach((item) => {
        const budgetTwd = toTwd(item.amount, item.currency, rate);
        const usedTwd = spentByItemTwd.get(item.id) || 0;
        const remainTwd = budgetTwd - usedTwd;
        const budgetDisp = item.currency === "USD" ? fmtUsd(item.amount) : fmtTwd(budgetTwd);
        const usedDisp = item.currency === "USD" ? fmtUsd(fromTwd(usedTwd, "USD", rate)) : fmtTwd(usedTwd);
        const remainDisp = remainTwd >= 0
          ? `剩餘 ${item.currency === "USD" ? fmtUsd(fromTwd(remainTwd, "USD", rate)) : fmtTwd(remainTwd)}`
          : `超支 +${item.currency === "USD" ? fmtUsd(fromTwd(Math.abs(remainTwd), "USD", rate)) : fmtTwd(Math.abs(remainTwd))}`;
        arr.push({ name: `${item.name}${item.locked ? "（已鎖定）" : ""}`, budgetDisp, usedDisp, remainDisp, isOver: remainTwd < 0 });
      });
    });
    return arr;
  };

  const leftList = buildTrackerEntries(state.categories[0]);
  const rightList = buildTrackerEntries(state.categories[1]);
  const maxRows = Math.max(leftList.length, rightList.length, 1);

  for (let i = 0; i < maxRows; i++) {
    const l = leftList[i];
    const r = rightList[i];
    const row = ws3.addRow([
      l ? l.name : "", l ? l.budgetDisp : "", l ? l.usedDisp : "", l ? l.remainDisp : "",
      r ? r.name : "", r ? r.budgetDisp : "", r ? r.usedDisp : "", r ? r.remainDisp : ""
    ]);
    row.height = 20;
    row.eachCell((cell, colIdx) => {
      cell.font = { size: 10, color: { argb: "FF1E293B" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
      applyThinBorder(cell);
      if (colIdx === 4 && l) cell.font = { bold: true, color: { argb: l.isOver ? "FFC94A4A" : "FF3F8A62" } };
      if (colIdx === 8 && r) cell.font = { bold: true, color: { argb: r.isOver ? "FFC94A4A" : "FF3F8A62" } };
    });
  }

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `exchange_budget_${getTodayDateStr()}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
});

// 初始化記帳日期預設值為今天
const ledgerDateEl = document.getElementById("ledgerDateInput");
if (ledgerDateEl && !ledgerDateEl.value) {
  ledgerDateEl.value = getTodayDateStr();
}

// 記帳表單提交
document.getElementById("addLedgerBtn").addEventListener("click", () => {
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

document.getElementById("summaryColorPicker").addEventListener("input", (e) => {
  state.summaryColor = e.target.value;
  applyRegionColors();
  if (barChart) {
    barChart.data.datasets[0].backgroundColor[0] = state.summaryColor;
    barChart.update("none");
  }
  scheduleSave();
});

document.getElementById("chartsColorPicker").addEventListener("input", (e) => {
  state.chartsColor = e.target.value;
  applyRegionColors();
  if (barChart) {
    barChart.data.datasets[0].backgroundColor[3] = state.chartsColor;
    barChart.update("none");
  }
  scheduleSave();
});

document.getElementById("ledgerColorPicker").addEventListener("input", (e) => {
  state.ledgerColor = e.target.value;
  applyRegionColors();
  scheduleSave();
});

document.getElementById("toggleNewCatBtn").addEventListener("click", () => {
  document.getElementById("newCategoryForm").classList.toggle("active");
  document.getElementById("newCatName").focus();
});

document.getElementById("confirmNewCatBtn").addEventListener("click", () => {
  const nEl = document.getElementById("newCatName");
  const cEl = document.getElementById("newCatColor");
  addCategory(nEl.value, cEl.value);
  nEl.value = "";
  document.getElementById("newCategoryForm").classList.remove("active");
});

document.getElementById("proofCurrSelect").addEventListener("change", (e) => {
  const nextCurr = e.target.value;
  const curTwd = toTwd(state.proofAmount, state.proofCurrency, state.rate);
  state.proofCurrency = nextCurr;
  state.proofAmount = fromTwd(curTwd, nextCurr, state.rate);
  document.getElementById("proofAmountInput").value = state.proofAmount;
  updateSummaryAndCharts();
  scheduleSave();
});

document.getElementById("proofAmountInput").addEventListener("input", (e) => {
  const v = Number(e.target.value);
  state.proofAmount = Number.isFinite(v) && v >= 0 ? v : 0;
  updateSummaryAndCharts();
  scheduleSave();
});

document.getElementById("schCurrSelect").addEventListener("change", (e) => {
  const nextCurr = e.target.value;
  const curTwd = toTwd(state.scholarshipAmount, state.scholarshipCurrency, state.rate);
  state.scholarshipCurrency = nextCurr;
  state.scholarshipAmount = fromTwd(curTwd, nextCurr, state.rate);
  document.getElementById("schAmountInput").value = state.scholarshipAmount;
  updateSummaryAndCharts();
  scheduleSave();
});

document.getElementById("schAmountInput").addEventListener("input", (e) => {
  const v = Number(e.target.value);
  state.scholarshipAmount = Number.isFinite(v) && v >= 0 ? v : 0;
  updateSummaryAndCharts();
  scheduleSave();
});

document.getElementById("rateInput").addEventListener("input", (e) => {
  const r = Number(e.target.value);
  if (Number.isFinite(r) && r > 0) {
    state.rate = r;
    updateSummaryAndCharts();
    scheduleSave();
  }
});

document.getElementById("resetBtn").addEventListener("click", () => {
  if (!confirm("確定重設為預設預算、項目與記帳資料嗎？")) return;
  state = structuredClone(DEFAULT_STATE);
  applyRegionColors();
  renderAll();
  updateSummaryAndCharts();
  scheduleSave();
});

document.getElementById("exportCsvBtn").addEventListener("click", () => {
  const rows = [["類型", "分類/日期", "分類色/帳目類型", "群組/關聯項目ID", "折疊鎖定/收支", "項目/帳目名稱", "幣別", "金額", "上限"]];
  rows.push(["META", "RATE", "", "", "", "", "", state.rate, ""]);
  rows.push(["META", "COLORS", state.summaryColor, state.chartsColor, state.ledgerColor, "", "", "", ""]);
  rows.push(["META", "PROOF", "", "", "", "", state.proofCurrency, state.proofAmount, ""]);
  rows.push(["META", "SCHOLARSHIP", "", "", "", "", state.scholarshipCurrency, state.scholarshipAmount, ""]);

  state.categories.forEach((cat) => {
    cat.groups.forEach((grp) => {
      if (!grp.items.length) {
        rows.push(["EMPTY_GRP", cat.name, cat.color, grp.name, grp.collapsed ? "1" : "0", "", "", "", ""]);
      } else {
        grp.items.forEach((it) => {
          rows.push(["ITEM", cat.name, cat.color, grp.name, it.locked ? "1" : "0", it.name, it.currency, it.amount, it.maxBase]);
        });
      }
    });
  });

  state.ledger.forEach((entry) => {
    rows.push(["LEDGER", entry.date || "", entry.billingType, entry.budgetItemId || "", entry.kind, entry.name, entry.currency, entry.amount, ""]);
  });

  const csv = "\uFEFF" + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "exchange_budget.csv";
  a.click();
  URL.revokeObjectURL(url);
});

document.getElementById("importCsvBtn").addEventListener("click", () => document.getElementById("csvFileInput").click());

document.getElementById("csvFileInput").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      const text = String(ev.target.result || "").replace(/^\uFEFF/, "");
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      if (lines.length < 2) throw new Error("CSV 無效");

      const next = normalizeState(state);
      const catMap = new Map();
      const importedLedger = [];

      for (let i = 1; i < lines.length; i++) {
        const cols = parseCsvLine(lines[i]);
        const type = cols[0];
        if (type === "META") {
          if (cols[1] === "RATE" && Number(cols[7]) > 0) next.rate = Number(cols[7]);
          if (cols[1] === "COLORS") {
            if (cols[2]) next.summaryColor = cols[2];
            if (cols[3]) next.chartsColor = cols[3];
            if (cols[4]) next.ledgerColor = cols[4];
          }
          if (cols[1] === "PROOF") {
            next.proofCurrency = cols[6] === "TWD" ? "TWD" : "USD";
            next.proofAmount = Number(cols[7]) || 0;
          }
          if (cols[1] === "SCHOLARSHIP") {
            next.scholarshipCurrency = cols[6] === "USD" ? "USD" : "TWD";
            next.scholarshipAmount = Number(cols[7]) || 0;
          }
        } else if (type === "EMPTY_GRP" || type === "ITEM") {
          const cName = cols[1] || "未命名分類";
          const cColor = cols[2] || "#5b74c2";
          const gName = cols[3] || "預設群組";
          const isLocked = cols[4] === "1";

          if (!catMap.has(cName)) {
            catMap.set(cName, { id: "cat_" + Date.now() + "_" + catMap.size, name: cName, color: cColor, groups: [] });
          }
          const catObj = catMap.get(cName);
          let grpObj = catObj.groups.find((g) => g.name === gName);
          if (!grpObj) {
            grpObj = { id: "grp_" + Date.now() + "_" + catObj.groups.length + "_" + i, name: gName, collapsed: false, items: [] };
            catObj.groups.push(grpObj);
          }
          if (type === "ITEM") {
            const curr = cols[6] === "TWD" ? "TWD" : "USD";
            const amt = Number(cols[7]) || 0;
            const maxBase = Math.max(Number(cols[8]) || 5000, amt, 10);
            grpObj.items.push({
              id: "item_" + Date.now() + "_" + i,
              name: cols[5] || "項目",
              currency: curr,
              amount: amt,
              maxBase,
              locked: isLocked,
              metaCollapsed: true
            });
          }
        } else if (type === "LEDGER") {
          importedLedger.push({
            id: "led_" + Date.now() + "_" + i,
            date: cols[1] || getTodayDateStr(),
            billingType: cols[2] === "already_paid_expense" ? "already_paid_expense" : "current_payment",
            budgetItemId: cols[3] || "",
            kind: cols[4] === "income" ? "income" : "expense",
            name: cols[5] || "帳目",
            currency: cols[6] === "TWD" ? "TWD" : "USD",
            amount: Math.max(0, Number(cols[7]) || 0)
          });
        }
      }

      if (!catMap.size) throw new Error("找不到分類資料");
      next.categories = Array.from(catMap.values());
      next.ledger = importedLedger;
      state = next;
      applyRegionColors();
      renderAll();
      updateSummaryAndCharts();
      scheduleSave();
      setStatus("已匯入 CSV 並同步存檔");
    } catch (err) {
      alert("匯入失敗：" + err.message);
    } finally {
      e.target.value = "";
    }
  };
  reader.readAsText(file, "UTF-8");
});

applyRegionColors();
renderAll();
updateSummaryAndCharts();
syncFromJavaOnStart();
