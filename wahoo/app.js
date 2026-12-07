import {
  STORAGE_KEY,
  computeStatus,
  createState,
  deleteItem,
  deleteLog,
  exportState,
  formatDate,
  formatDayDistance,
  formatKm,
  formatKrw,
  importState,
  intervalLabel,
  logLabels,
  missingDefaultItems,
  parseISODate,
  resetState,
  restoreMissingDefaults,
  saveLog,
  setOdometer,
  setTheme,
  sortItems,
  todayISO,
  upsertItem,
  yearlyTotals,
} from "./logic.js";

const FILTERS = [
  ["overdue", "지남"],
  ["soon", "곧 필요"],
  ["ok", "여유"],
  ["need-odo", "주행거리 필요"],
  ["unknown", "미기록"],
  ["unset", "주기 없음"],
];

let state = createState();
let corruptRaw = null;
let statusFilter = "all";
let lastRoute = "";
let sheetTrigger = null;
let toastTimer = 0;

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key === "value") node.value = String(value);
    else if (key === "checked") node.checked = Boolean(value);
    else if (typeof value === "function" && key.startsWith("on")) {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value === false) continue;
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function field(label, control, hint) {
  return el("label", { class: "field" }, [
    el("span", { class: "field-label", text: label }),
    control,
    hint ? el("span", { class: "hint", text: hint }) : null,
  ]);
}

function checkRow(name, value, label, checked) {
  return el("label", { class: "check" }, [
    el("input", { type: "checkbox", name, value, checked: Boolean(checked) }),
    el("span", {}, label),
  ]);
}

function fieldValue(form, name) {
  const node = form.querySelector(`[name="${name}"]`);
  return node ? node.value : "";
}

function parseDigits(raw, { allowEmpty = false, emptyAs = null, empty, invalid, min, max, range }) {
  const text = String(raw ?? "").trim().replace(/,/g, "");
  if (text === "") {
    if (allowEmpty) return emptyAs;
    throw new Error(empty);
  }
  if (!/^\d+$/.test(text)) throw new Error(invalid);
  const number = Number(text);
  if (number < min || number > max) throw new Error(range);
  return number;
}

function toast(message) {
  const node = document.getElementById("toast");
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    node.hidden = true;
  }, 2600);
}

function downloadText(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function applyTheme(theme) {
  const mode = theme || "system";
  document.documentElement.dataset.theme = mode;
  const dark = mode === "dark" || (mode !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", dark ? "#0e1116" : "#f3f4f6");
}

function guard() {
  if (!corruptRaw) return true;
  toast("먼저 저장된 데이터를 정리해 주세요.");
  return false;
}

function commit(next, message) {
  corruptRaw = null;
  state = next;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  applyTheme(state.theme);
  render();
  if (message) toast(message);
}

function currentRoute() {
  const hash = location.hash.replace(/^#\/?/, "");
  if (hash === "log" || hash === "items" || hash === "settings") return hash;
  return "home";
}

function go(route) {
  const next = route === "home" ? "#/" : `#/${route}`;
  if (location.hash !== next) location.hash = next;
  else render();
}

function closeSheet() {
  document.getElementById("sheet").close();
}

function finish(next, message, route) {
  closeSheet();
  commit(next, message);
  if (route) go(route);
}

function openSheet(opts) {
  const dialog = document.getElementById("sheet");
  if (!dialog.open) sheetTrigger = document.activeElement;
  const error = el("p", { class: "form-error", role: "alert", hidden: true });
  const body = el("div", { class: "sheet-body" });
  const form = el("form", { class: "sheet-form", novalidate: true });
  const bar = el("div", { class: "sheet-bar" }, [
    el("button", { type: "button", class: "bar-btn", text: "취소", onclick: closeSheet }),
    el("h2", { id: "sheet-title", text: opts.title }),
    opts.onSubmit
      ? el("button", { type: "submit", class: "bar-btn strong", text: opts.submitLabel || "저장" })
      : el("span", { class: "bar-spacer", "aria-hidden": "true" }),
  ]);
  dialog.setAttribute("aria-labelledby", "sheet-title");
  if (opts.onSubmit) {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      try {
        opts.onSubmit(form);
      } catch (err) {
        error.textContent = err.message || "저장하지 못했습니다.";
        error.hidden = false;
      }
    });
  }
  body.append(error);
  opts.build(body, form);
  form.append(bar, body);
  dialog.replaceChildren(form);
  if (!dialog.open) dialog.showModal();
  const first = body.querySelector("input, textarea");
  if (first) first.focus();
}

function lastSummary(item) {
  if (!item.lastDate && item.lastKm == null) return "마지막 기록 없음";
  const parts = [];
  if (item.lastDate) parts.push(formatDate(item.lastDate));
  if (item.lastKm != null) parts.push(formatKm(item.lastKm));
  return `마지막 ${parts.join(" · ")}`;
}

function nextLines(status) {
  const lines = [];
  if (status.nextKm != null) {
    const remaining = status.kmRemaining;
    const tail = remaining < 0
      ? `${formatKm(Math.abs(remaining))} 초과`
      : remaining === 0
        ? "지금"
        : `${formatKm(remaining)} 남음`;
    lines.push(`다음 ${formatKm(status.nextKm)} · ${tail}`);
  }
  if (status.nextDate) {
    lines.push(`다음 ${formatDate(status.nextDate)} · ${formatDayDistance(status.daysRemaining)}`);
  }
  return lines;
}

function statusHint(status) {
  if (status.key === "unknown") return "마지막 정비를 입력해 주세요.";
  if (status.key === "need-odo") return "현재 주행거리를 입력해 주세요.";
  if (status.key === "unset") return "주기를 입력하면 다음 시점을 계산합니다.";
  return "";
}

function meterNode(status) {
  if (status.key === "unknown" || status.key === "unset" || status.key === "need-odo") return null;
  const pct = Math.max(0, Math.min(100, Math.round(status.meter * 20) * 5));
  return el("span", { class: "meter", "aria-hidden": "true" }, [
    el("span", { "data-p": String(pct) }),
  ]);
}

function renderHeader() {
  const km = state.vehicle.odometerKm;
  const date = state.vehicle.odometerDate;
  document.getElementById("nickname").textContent = state.vehicle.nickname || "와후";
  const value = document.getElementById("odo-value");
  const when = document.getElementById("odo-date");
  const button = document.getElementById("odo-btn");
  if (corruptRaw) {
    value.textContent = "확인";
    when.textContent = "데이터 오류";
    button.setAttribute("aria-label", "저장된 데이터를 정리해 주세요");
    return;
  }
  if (km == null) {
    value.textContent = "입력";
    when.textContent = "아직 없음";
    button.setAttribute("aria-label", "주행거리 입력");
    return;
  }
  value.textContent = formatKm(km);
  when.textContent = date ? `${formatDate(date)} 기준` : "";
  button.setAttribute("aria-label", `주행거리 ${formatKm(km)}${date ? `, ${formatDate(date)} 기준` : ""}. 수정`);
}

function updateTabs(route) {
  for (const button of document.querySelectorAll(".tabs button")) {
    if (!corruptRaw && button.dataset.route === route) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
}

function renderCorrupt(main) {
  main.append(
    el("h2", { class: "screen-title", text: "데이터를 읽지 못했습니다" }),
    el("p", { text: "이 기기에 저장된 정비 기록이 손상되었습니다. 백업 파일이 있으면 불러오고, 없으면 새로 시작할 수 있습니다." }),
    el("button", { type: "button", class: "primary", "data-action": "pick-import", text: "백업 불러오기" }),
    el("button", { type: "button", class: "ghost", "data-action": "export-corrupt", text: "손상된 원본 받기" }),
    el("button", { type: "button", class: "danger", "data-action": "discard-corrupt", text: "지우고 새로 시작" }),
  );
}

function renderHome(main) {
  const today = todayISO();
  const rows = sortItems(state.items, state.vehicle.odometerKm, today);
  if (statusFilter !== "all" && !rows.some((row) => row.status.key === statusFilter)) statusFilter = "all";
  main.append(el("h2", { class: "sr", text: "정비 현황" }));
  if (state.vehicle.odometerKm == null) {
    main.append(el("button", { type: "button", class: "card callout", "data-action": "edit-odo" }, [
      el("strong", {}, "주행거리를 입력해 주세요"),
      el("span", { class: "muted", text: "km 주기는 현재 주행거리가 있어야 계산됩니다." }),
    ]));
  }
  const counts = new Map();
  for (const row of rows) counts.set(row.status.key, (counts.get(row.status.key) || 0) + 1);
  const pills = el("div", { class: "pills", role: "group", "aria-label": "상태 필터" }, [
    el("button", {
      type: "button",
      "data-action": "filter",
      "data-status": "all",
      "aria-pressed": statusFilter === "all" ? "true" : "false",
      text: `전체 ${rows.length}`,
    }),
  ]);
  for (const [key, label] of FILTERS) {
    const count = counts.get(key) || 0;
    if (!count) continue;
    pills.append(el("button", {
      type: "button",
      "data-action": "filter",
      "data-status": key,
      "aria-pressed": statusFilter === key ? "true" : "false",
      text: `${label} ${count}`,
    }));
  }
  if (rows.length) main.append(pills);
  const shown = statusFilter === "all" ? rows : rows.filter((row) => row.status.key === statusFilter);
  if (!rows.length) {
    main.append(el("p", { class: "empty", text: "정비 항목이 없습니다. 항목 화면에서 추가하거나 기본 항목을 되돌리세요." }));
  } else if (!shown.length) {
    main.append(el("p", { class: "empty", text: "이 상태의 항목이 없습니다." }));
  } else {
    const list = el("div", { class: "list" });
    for (const { item, status } of shown) {
      const lines = nextLines(status);
      const hint = lines.length ? "" : statusHint(status);
      list.append(el("button", {
        type: "button",
        class: "card item-card",
        "data-action": "open-item",
        "data-id": item.id,
        "data-status": status.key,
      }, [
        el("span", { class: "card-head" }, [
          el("span", { class: `badge ${status.key}`, text: status.label }),
          el("span", { class: "card-name", text: item.name }),
        ]),
        el("span", { class: "muted", text: lastSummary(item) }),
        ...lines.map((line) => el("span", { class: "next", text: line })),
        hint ? el("span", { class: "muted", text: hint }) : null,
        meterNode(status),
      ]));
    }
    main.append(list);
  }
  main.append(el("button", { type: "button", class: "primary page-action", "data-action": "add-log", text: "정비 기록 추가" }));
  main.append(el("p", { class: "fine" }, [
    "기본 주기는 Tesla 권장입니다. 차의 정비 화면을 확인하세요. ",
    el("a", { href: "#/settings" }, "안내"),
  ]));
}

function renderLogs(main) {
  main.append(el("h2", { class: "screen-title", text: "정비 기록" }));
  main.append(el("button", { type: "button", class: "primary", "data-action": "add-log", text: "기록 추가" }));
  if (!state.logs.length) {
    main.append(el("p", { class: "empty", text: "아직 기록이 없습니다. 날짜, 주행거리, 항목, 비용을 남겨 두세요." }));
    return;
  }
  const totals = new Map(yearlyTotals(state.logs));
  let year = "";
  for (const log of state.logs) {
    const logYear = log.date.slice(0, 4);
    if (logYear !== year) {
      year = logYear;
      main.append(el("div", { class: "year" }, [
        el("h3", { text: `${year}년` }),
        el("strong", { text: formatKrw(totals.get(year) || 0) }),
      ]));
    }
    main.append(el("button", {
      type: "button",
      class: "card log-card",
      "data-action": "edit-log",
      "data-id": log.id,
    }, [
      el("span", { class: "log-top" }, [
        el("span", { class: "log-date", text: formatDate(log.date) }),
        el("span", { class: "log-cost", text: formatKrw(log.costKrw) }),
      ]),
      el("span", { class: "muted", text: formatKm(log.odometerKm) }),
      el("span", { class: "log-items", text: logLabels(state, log).join(" · ") }),
      log.place ? el("span", { class: "muted", text: log.place }) : null,
      log.memo ? el("span", { class: "memo", text: log.memo }) : null,
    ]));
  }
}

function renderItems(main) {
  main.append(el("h2", { class: "screen-title", text: "정비 항목" }));
  main.append(el("button", { type: "button", class: "primary", "data-action": "add-item", text: "항목 추가" }));
  const list = el("div", { class: "list page-action" });
  if (!state.items.length) {
    list.append(el("p", { class: "empty", text: "항목이 없습니다." }));
  }
  for (const item of state.items) {
    const status = computeStatus(item, state.vehicle.odometerKm, todayISO());
    list.append(el("button", {
      type: "button",
      class: "card",
      "data-action": "edit-item",
      "data-id": item.id,
    }, [
      el("span", { class: "card-head" }, [
        el("span", { class: `badge ${status.key}`, text: status.label }),
        el("span", { class: "card-name", text: item.name }),
      ]),
      el("span", { class: "muted", text: intervalLabel(item) }),
      el("span", { class: "muted", text: lastSummary(item) }),
    ]));
  }
  main.append(list);
}

function externalLink(href, text) {
  return el("a", { href, target: "_blank", rel: "noopener noreferrer" }, text);
}

function renderSettings(main) {
  const section = el("section", { class: "settings" });
  section.append(el("h2", { class: "screen-title", text: "설정" }));
  section.append(el("h3", { text: "화면" }));
  const themes = el("div", { class: "segment", role: "radiogroup", "aria-label": "화면 모드" });
  for (const [value, label] of [["system", "시스템"], ["light", "라이트"], ["dark", "다크"]]) {
    themes.append(el("button", {
      type: "button",
      role: "radio",
      "aria-checked": state.theme === value ? "true" : "false",
      "data-action": "theme",
      "data-theme": value,
      text: label,
    }));
  }
  section.append(themes);
  section.append(el("h3", { text: "백업" }));
  section.append(el("p", { class: "hint", text: "기록은 이 기기에만 있습니다. 폰을 바꾸거나 홈 화면 앱으로 옮길 때 파일을 보내 두세요." }));
  section.append(el("button", { type: "button", class: "primary", "data-action": "backup", text: "백업 보내기" }));
  section.append(el("button", { type: "button", class: "ghost", "data-action": "pick-import", text: "백업 불러오기" }));
  section.append(el("h3", { text: "항목" }));
  section.append(el("button", { type: "button", class: "ghost", "data-action": "restore", text: "빠진 기본 항목 복구" }));
  section.append(el("button", { type: "button", class: "danger", "data-action": "reset", text: "모두 지우기" }));
  section.append(el("h3", { text: "홈 화면에 추가" }));
  section.append(el("p", { text: "Safari에서 공유 버튼을 누른 뒤 홈 화면에 추가를 누르면 앱처럼 열립니다. 홈 화면 아이콘과 Safari 탭은 저장 공간이 따로일 수 있어, 옮길 때는 백업 파일을 사용하세요." }));
  section.append(el("h3", { text: "안내" }));
  section.append(el("p", { text: "기본 주기는 2026년 12월에 확인한 Tesla Model Y 안내를 넣었습니다. 연식, 옵션, 주행 환경에 따라 다르므로 차량 터치스크린의 컨트롤 > 정비와 공식 문서가 이 앱보다 우선입니다." }));
  section.append(el("ul", { class: "guide" }, [
    el("li", {}, "타이어 위치 교환: 10,000km, 또는 트레드 깊이 차이가 1.5mm 이상일 때"),
    el("li", {}, "실내 에어 필터: 2년"),
    el("li", {}, "HEPA 필터와 카본 필터: 3년. 달린 차만 해당합니다"),
    el("li", {}, "브레이크액 점검: 4년. 필요하면 교체합니다"),
    el("li", {}, "와이퍼 블레이드: 1년"),
    el("li", {}, "브레이크 캘리퍼 세척·윤활: 겨울에 제설제를 쓰는 지역에서 1년 또는 20,000km. 2025년 2월 이후 생산분은 필요 없을 수 있습니다"),
    el("li", {}, "워셔액: 매월 양을 확인하고 보충"),
  ]));
  section.append(el("p", { text: "아래 항목은 공식 정기 주기가 없어서, 직접 관리하도록 넣어 두었습니다. 주기를 바꾸거나 지워도 됩니다." }));
  section.append(el("ul", { class: "guide" }, [
    el("li", {}, "에어컨 건조제: 정기 교체 일정은 없습니다. 열펌프 차는 냉매를 빼는 정비 때 4년이 지났으면 바꾸라는 서비스 매뉴얼이 있어 4년으로 넣어 두었습니다."),
    el("li", {}, "저전압 배터리: 정해진 교체 주기가 없습니다. 차에서 경고가 나오면 교체합니다. 12개월은 그 경고를 살펴보라는 알림입니다."),
    el("li", {}, "타이어 교체: 트레드가 3mm 이하면 교체합니다. km 주기는 비어 있습니다."),
    el("li", {}, "휠 얼라인먼트: 고정 주기가 없습니다. 쏠리거나 편마모가 있으면 점검하세요."),
  ]));
  section.append(el("p", { text: "이 앱은 Tesla가 만들지 않았습니다. 정비 기록은 이 브라우저에만 저장되고, 서버로 보내지 않습니다." }));
  section.append(el("p", {}, [
    externalLink(
      "https://service.tesla.com/docs/Public/diy/modely/ko_kr/GUID-A84FDD77-7A8C-42F6-9385-E3F9CEE245A4.html",
      "Tesla 차량 정비 주기",
    ),
  ]));
  section.append(el("p", {}, [
    externalLink("https://www.tesla.com/support/vehicle-maintenance", "Tesla 차량 정비 안내"),
  ]));
  main.append(section);
}

function render() {
  const route = currentRoute();
  renderHeader();
  updateTabs(route);
  const main = document.getElementById("main");
  main.replaceChildren();
  if (corruptRaw) {
    renderCorrupt(main);
    lastRoute = "corrupt";
    return;
  }
  if (route !== lastRoute) {
    statusFilter = "all";
    window.scrollTo(0, 0);
    lastRoute = route;
  }
  if (route === "log") renderLogs(main);
  else if (route === "items") renderItems(main);
  else if (route === "settings") renderSettings(main);
  else renderHome(main);
}

function openOdometer() {
  if (!guard()) return;
  const vehicle = state.vehicle;
  openSheet({
    title: "주행거리",
    onSubmit(form) {
      const km = parseDigits(fieldValue(form, "km"), {
        empty: "주행거리를 입력해 주세요.",
        invalid: "주행거리는 숫자로 입력해 주세요.",
        min: 0,
        max: 9999999,
        range: "주행거리가 너무 큽니다.",
      });
      const date = fieldValue(form, "date");
      if (!parseISODate(date)) throw new Error("기준일을 확인해 주세요.");
      const next = setOdometer(state, km, date);
      finish(next, "주행거리를 저장했습니다.");
    },
    build(body) {
      const kmInput = el("input", {
        type: "text",
        name: "km",
        inputmode: "numeric",
        autocomplete: "off",
        enterkeyhint: "done",
        value: vehicle.odometerKm == null ? "" : String(vehicle.odometerKm),
      });
      const warn = el("p", {
        class: "form-warn",
        hidden: true,
        text: "이전 주행거리보다 적습니다. 맞으면 그대로 저장하세요.",
      });
      kmInput.addEventListener("input", () => {
        const number = Number(kmInput.value.replace(/,/g, "").trim());
        warn.hidden = !(vehicle.odometerKm != null && Number.isInteger(number) && number < vehicle.odometerKm);
      });
      body.append(
        field("현재 주행거리 (km)", kmInput, "계기판의 km를 그대로 입력합니다."),
        warn,
        field("기준일", el("input", {
          type: "date",
          name: "date",
          value: vehicle.odometerDate || todayISO(),
        })),
        el("button", { type: "submit", class: "primary", text: "저장" }),
      );
    },
  });
}

function openItemDetail(id) {
  const item = state.items.find((entry) => entry.id === id);
  if (!item) return;
  const status = computeStatus(item, state.vehicle.odometerKm, todayISO());
  const lines = nextLines(status);
  openSheet({
    title: "정비 항목",
    build(body) {
      const remove = el("button", { type: "button", class: "danger", text: "항목 삭제" });
      remove.addEventListener("click", () => {
        remove.hidden = true;
        body.append(el("div", { class: "confirm" }, [
          el("p", { text: "이 항목을 지울까요? 이미 남긴 정비 기록은 그대로 둡니다." }),
          el("button", {
            type: "button",
            class: "danger-fill",
            text: "삭제",
            onclick: () => finish(deleteItem(state, item.id), "항목을 지웠습니다."),
          }),
        ]));
      });
      body.append(
        el("p", { class: "detail-name" }, [
          el("span", { class: `badge ${status.key}`, text: status.label }),
          el("span", {}, item.name),
        ]),
        el("p", { class: "detail-line", text: lastSummary(item) }),
        ...lines.map((line) => el("p", { class: "detail-line next", text: line })),
        lines.length ? null : el("p", { class: "hint", text: statusHint(status) }),
        el("p", { class: "hint", text: `주기 ${intervalLabel(item)}` }),
        item.note ? el("p", { class: "note", text: item.note }) : null,
        el("button", {
          type: "button",
          class: "primary",
          text: "정비했다고 기록",
          onclick: () => openLogForm({ itemIds: [item.id] }),
        }),
        el("button", {
          type: "button",
          class: "ghost",
          text: "내용 수정",
          onclick: () => openItemForm(item.id),
        }),
        remove,
      );
    },
  });
}

function openItemForm(id) {
  if (!guard()) return;
  const existing = id ? state.items.find((item) => item.id === id) : null;
  if (id && !existing) return;
  openSheet({
    title: existing ? "항목 수정" : "항목 추가",
    onSubmit(form) {
      const next = upsertItem(state, {
        id: existing?.id,
        name: fieldValue(form, "name"),
        intervalKm: parseDigits(fieldValue(form, "intervalKm"), {
          allowEmpty: true,
          empty: "",
          invalid: "km 주기는 숫자로 입력해 주세요.",
          min: 1,
          max: 1000000,
          range: "km 주기는 1 이상으로 입력해 주세요.",
        }),
        intervalMonths: parseDigits(fieldValue(form, "intervalMonths"), {
          allowEmpty: true,
          empty: "",
          invalid: "개월 주기는 숫자로 입력해 주세요.",
          min: 1,
          max: 240,
          range: "개월 주기는 1에서 240 사이로 입력해 주세요.",
        }),
        lastDate: fieldValue(form, "lastDate"),
        lastKm: parseDigits(fieldValue(form, "lastKm"), {
          allowEmpty: true,
          empty: "",
          invalid: "마지막 주행거리는 숫자로 입력해 주세요.",
          min: 0,
          max: 9999999,
          range: "마지막 주행거리를 확인해 주세요.",
        }),
        note: fieldValue(form, "note"),
      });
      finish(next, existing ? "항목을 수정했습니다." : "항목을 추가했습니다.");
    },
    build(body) {
      body.append(
        field("이름", el("input", {
          type: "text",
          name: "name",
          maxlength: "40",
          autocomplete: "off",
          required: true,
          value: existing?.name || "",
        })),
        field("주기 (km)", el("input", {
          type: "text",
          name: "intervalKm",
          inputmode: "numeric",
          autocomplete: "off",
          value: existing?.intervalKm ?? "",
        }), "비우면 km로 계산하지 않습니다."),
        field("주기 (개월)", el("input", {
          type: "text",
          name: "intervalMonths",
          inputmode: "numeric",
          autocomplete: "off",
          value: existing?.intervalMonths ?? "",
        }), "비우면 날짜로 계산하지 않습니다. 둘 다 있으면 먼저 도달하는 쪽으로 상태가 바뀝니다."),
        field("마지막 정비일", el("input", {
          type: "date",
          name: "lastDate",
          value: existing?.lastDate || "",
        })),
        field("마지막 주행거리 (km)", el("input", {
          type: "text",
          name: "lastKm",
          inputmode: "numeric",
          autocomplete: "off",
          value: existing?.lastKm ?? "",
        })),
        field("메모", el("textarea", {
          name: "note",
          rows: "3",
          maxlength: "200",
          value: existing?.note || "",
        })),
        el("button", { type: "submit", class: "primary", text: "저장" }),
      );
      if (!existing) return;
      const remove = el("button", { type: "button", class: "danger", text: "항목 삭제" });
      remove.addEventListener("click", () => {
        remove.hidden = true;
        body.append(el("div", { class: "confirm" }, [
          el("p", { text: "이 항목을 지울까요? 이미 남긴 정비 기록은 그대로 둡니다." }),
          el("button", {
            type: "button",
            class: "danger-fill",
            text: "삭제",
            onclick: () => finish(deleteItem(state, existing.id), "항목을 지웠습니다."),
          }),
        ]));
      });
      body.append(remove);
    },
  });
}

function openLogForm({ id, itemIds } = {}) {
  if (!guard()) return;
  const existing = id ? state.logs.find((log) => log.id === id) : null;
  if (id && !existing) return;
  if (!existing && state.items.length === 0) {
    toast("먼저 정비 항목을 추가해 주세요.");
    return;
  }
  const selected = new Set(existing ? existing.itemIds : itemIds || []);
  openSheet({
    title: existing ? "기록 수정" : "정비 기록",
    onSubmit(form) {
      const chosen = [...form.querySelectorAll('input[name="item"]:checked')].map((node) => node.value);
      const next = saveLog(state, {
        id: existing?.id,
        date: fieldValue(form, "date"),
        odometerKm: parseDigits(fieldValue(form, "odometerKm"), {
          empty: "주행거리를 입력해 주세요.",
          invalid: "주행거리는 숫자로 입력해 주세요.",
          min: 0,
          max: 9999999,
          range: "주행거리를 확인해 주세요.",
        }),
        itemIds: chosen,
        costKrw: parseDigits(fieldValue(form, "costKrw"), {
          allowEmpty: true,
          emptyAs: 0,
          empty: "",
          invalid: "비용은 숫자로 입력해 주세요.",
          min: 0,
          max: 100000000,
          range: "비용을 확인해 주세요.",
        }),
        place: fieldValue(form, "place"),
        memo: fieldValue(form, "memo"),
        updateItems: Boolean(form.querySelector('input[name="updateItems"]')?.checked),
        updateOdometer: Boolean(form.querySelector('input[name="updateOdometer"]')?.checked),
      });
      finish(next, existing ? "기록을 수정했습니다." : "기록을 저장했습니다.");
    },
    build(body) {
      const kmInput = el("input", {
        type: "text",
        name: "odometerKm",
        inputmode: "numeric",
        autocomplete: "off",
        value: existing ? String(existing.odometerKm) : state.vehicle.odometerKm ?? "",
      });
      const checks = el("div", { class: "checks" });
      for (const item of state.items) {
        checks.append(checkRow("item", item.id, item.name, selected.has(item.id)));
      }
      for (const oldId of existing?.itemIds || []) {
        if (state.items.some((item) => item.id === oldId)) continue;
        checks.append(checkRow("item", oldId, `${existing.itemNames[oldId] || "삭제된 항목"} (지워진 항목)`, true));
      }
      const updateOdo = checkRow("updateOdometer", "1", "현재 주행거리도 이 값으로 바꿉니다", !existing);
      const warn = el("p", {
        class: "form-warn",
        hidden: true,
        text: "지금 저장된 주행거리보다 적습니다.",
      });
      const syncWarn = () => {
        const box = updateOdo.querySelector("input");
        const number = Number(kmInput.value.replace(/,/g, "").trim());
        warn.hidden = !(
          box.checked &&
          state.vehicle.odometerKm != null &&
          Number.isInteger(number) &&
          number < state.vehicle.odometerKm
        );
      };
      kmInput.addEventListener("input", syncWarn);
      updateOdo.querySelector("input").addEventListener("change", syncWarn);
      body.append(
        field("날짜", el("input", {
          type: "date",
          name: "date",
          value: existing?.date || todayISO(),
        })),
        field("주행거리 (km)", kmInput),
        el("span", { class: "field-label", text: "항목" }),
        checks,
        field("비용 (원)", el("input", {
          type: "text",
          name: "costKrw",
          inputmode: "numeric",
          autocomplete: "off",
          value: existing ? String(existing.costKrw) : "",
          placeholder: "0",
        }), "없으면 비워 두세요."),
        field("정비소", el("input", {
          type: "text",
          name: "place",
          maxlength: "80",
          autocomplete: "off",
          value: existing?.place || "",
          placeholder: "서비스센터, 정비소",
        })),
        field("메모", el("textarea", {
          name: "memo",
          rows: "3",
          maxlength: "500",
          value: existing?.memo || "",
        })),
        checkRow("updateItems", "1", "이 날짜가 더 최근이면 마지막 정비로 기록합니다", true),
        updateOdo,
        warn,
        el("button", { type: "submit", class: "primary", text: "저장" }),
      );
      if (!existing) return;
      const remove = el("button", { type: "button", class: "danger", text: "기록 삭제" });
      remove.addEventListener("click", () => {
        remove.hidden = true;
        body.append(el("div", { class: "confirm" }, [
          el("p", { text: "이 기록을 지울까요? 이 기록으로 갱신된 마지막 정비는 이전 기록으로 돌아갑니다." }),
          el("button", {
            type: "button",
            class: "danger-fill",
            text: "삭제",
            onclick: () => finish(deleteLog(state, existing.id), "기록을 지웠습니다."),
          }),
        ]));
      });
      body.append(remove);
    },
  });
}

function openReset() {
  openSheet({
    title: "모두 지우기",
    build(body) {
      body.append(
        el("p", { text: "이 기기의 주행거리, 정비 항목, 기록을 지우고 기본 항목으로 돌아갑니다. 다른 곳에 저장한 백업 파일은 지워지지 않습니다." }),
        el("button", {
          type: "button",
          class: "danger-fill",
          text: "지우고 새로 시작",
          onclick: () => finish(resetState(state.theme), "기본 상태로 되돌렸습니다.", "home"),
        }),
      );
    },
  });
}

function openImportConfirm(next) {
  const km = next.vehicle.odometerKm;
  openSheet({
    title: "백업 불러오기",
    build(body) {
      body.append(
        el("p", { text: "이 기기의 주행거리, 항목, 기록을 파일 내용으로 바꿉니다." }),
        el("ul", { class: "guide" }, [
          el("li", {}, `주행거리 ${km == null ? "없음" : formatKm(km)}`),
          el("li", {}, `항목 ${next.items.length}개`),
          el("li", {}, `기록 ${next.logs.length}개`),
        ]),
        el("button", {
          type: "button",
          class: "primary",
          text: "이 내용으로 바꾸기",
          onclick: () => finish(next, "백업을 불러왔습니다.", "home"),
        }),
      );
    },
  });
}

async function backup() {
  if (!guard()) return;
  const json = JSON.stringify(exportState(state), null, 2);
  const filename = `wahoo-${todayISO()}.json`;
  const file = new File([json], filename, { type: "application/json" });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: "와후 정비 백업" });
      toast("백업 파일을 보냈습니다.");
      return;
    }
  } catch (err) {
    if (err && err.name === "AbortError") return;
  }
  downloadText(filename, json);
  toast("백업 파일을 저장했습니다.");
}

async function onImportFile(event) {
  const input = event.target;
  const file = input.files && input.files[0];
  input.value = "";
  if (!file) return;
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    toast("JSON 파일이 아닙니다.");
    return;
  }
  try {
    openImportConfirm(importState(data));
  } catch (err) {
    toast(err.message || "불러오지 못했습니다.");
  }
}

function onMainClick(event) {
  const button = event.target.closest("[data-action]");
  if (!button || !document.getElementById("main").contains(button)) return;
  const { action, id } = button.dataset;
  if (action === "filter") {
    statusFilter = button.dataset.status;
    render();
    return;
  }
  if (action === "open-item") return openItemDetail(id);
  if (action === "add-log") return openLogForm();
  if (action === "add-item") return openItemForm();
  if (action === "edit-item") return openItemForm(id);
  if (action === "edit-log") return openLogForm({ id });
  if (action === "edit-odo") return openOdometer();
  if (action === "theme") {
    if (!guard()) return;
    commit(setTheme(state, button.dataset.theme));
    return;
  }
  if (action === "backup") return backup();
  if (action === "pick-import") {
    document.getElementById("import-file").click();
    return;
  }
  if (action === "restore") {
    if (!guard()) return;
    const missing = missingDefaultItems(state);
    if (!missing.length) {
      toast("기본 항목이 이미 있습니다.");
      return;
    }
    commit(restoreMissingDefaults(state), `기본 항목 ${missing.length}개를 넣었습니다.`);
    return;
  }
  if (action === "reset") return openReset();
  if (action === "export-corrupt") return downloadText("wahoo-corrupt.json", corruptRaw || "");
  if (action === "discard-corrupt") {
    corruptRaw = null;
    commit(resetState("system"), "새로 시작했습니다.");
  }
}

function boot() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    state = createState();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return;
  }
  try {
    state = importState(JSON.parse(raw));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    corruptRaw = raw;
    state = createState();
  }
}

function init() {
  boot();
  applyTheme(corruptRaw ? "system" : state.theme);
  document.getElementById("odo-btn").addEventListener("click", openOdometer);
  document.getElementById("main").addEventListener("click", onMainClick);
  document.querySelector(".tabs").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-route]");
    if (!button) return;
    if (corruptRaw) {
      toast("먼저 저장된 데이터를 정리해 주세요.");
      return;
    }
    go(button.dataset.route);
  });
  document.getElementById("import-file").addEventListener("change", onImportFile);
  document.getElementById("sheet").addEventListener("close", () => {
    if (sheetTrigger instanceof HTMLElement && sheetTrigger.isConnected) sheetTrigger.focus();
    sheetTrigger = null;
  });
  document.getElementById("sheet").addEventListener("focusin", (event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      setTimeout(() => target.scrollIntoView({ block: "center" }), 120);
    }
  });
  window.addEventListener("hashchange", render);
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (!corruptRaw && state.theme === "system") applyTheme("system");
  });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
  render();
}

init();
