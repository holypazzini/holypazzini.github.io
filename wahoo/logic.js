/**
 * 와후 정비 계산.
 * 기본 주기는 2026-12에 확인한 Tesla Model Y 안내입니다.
 * 오너스 매뉴얼의 정비 주기가 우선이고, 앱의 숫자는 기억용입니다.
 */

export const STORAGE_KEY = "wahoo.v1";
export const APP_ID = "wahoo";
export const VERSION = 1;

const DEFAULTS = [
  {
    builtinKey: "tire-rotation",
    name: "타이어 위치 교환",
    intervalKm: 10000,
    intervalMonths: null,
    note: "10,000km마다, 또는 트레드 깊이 차이가 1.5mm 이상일 때. 로테이션입니다.",
  },
  {
    builtinKey: "cabin-filter",
    name: "실내 에어 필터",
    intervalKm: null,
    intervalMonths: 24,
    note: "Model Y는 2년마다 교체합니다.",
  },
  {
    builtinKey: "hepa-filter",
    name: "HEPA·카본 필터",
    intervalKm: null,
    intervalMonths: 36,
    note: "HEPA가 달린 차는 3년마다 교체합니다. 없으면 이 항목을 지우세요.",
  },
  {
    builtinKey: "brake-fluid",
    name: "브레이크액 점검",
    intervalKm: null,
    intervalMonths: 48,
    note: "4년마다 상태를 확인하고, 필요하면 교체합니다. 산길·견인·고성능 주행은 더 짧을 수 있습니다.",
  },
  {
    builtinKey: "ac-desiccant",
    name: "에어컨 건조제",
    intervalKm: null,
    intervalMonths: 48,
    note: "정기 일정은 없습니다. 열펌프 차는 냉매를 빼는 정비 때 4년이 지났으면 교체하라는 서비스 매뉴얼이 있습니다.",
  },
  {
    builtinKey: "brake-caliper",
    name: "브레이크 캘리퍼 세척·윤활",
    intervalKm: 20000,
    intervalMonths: 12,
    note: "겨울에 제설제를 뿌리는 지역은 1년 또는 20,000km마다. 2025년 2월 이후 생산분은 필요 없을 수 있습니다.",
  },
  {
    builtinKey: "wiper",
    name: "와이퍼 블레이드",
    intervalKm: null,
    intervalMonths: 12,
    note: "1년마다 교체합니다.",
  },
  {
    builtinKey: "washer",
    name: "워셔액",
    intervalKm: null,
    intervalMonths: 1,
    note: "매월 양을 확인하고 부족하면 보충합니다.",
  },
  {
    builtinKey: "lv-battery",
    name: "저전압 배터리 점검",
    intervalKm: null,
    intervalMonths: 12,
    note: "정해진 교체 주기는 없습니다. 12개월은 차의 경고를 확인하라는 알림이고, 경고가 나오면 교체합니다.",
  },
  {
    builtinKey: "tire-replace",
    name: "타이어 교체",
    intervalKm: null,
    intervalMonths: null,
    note: "트레드가 3mm 이하면 교체합니다. km나 개월 주기는 원하는 값으로 넣으세요.",
  },
  {
    builtinKey: "alignment",
    name: "휠 얼라인먼트",
    intervalKm: null,
    intervalMonths: null,
    note: "고정 주기는 없습니다. 쏠리거나 편마모가 있으면 점검하고, 원하면 주기를 넣으세요.",
  },
];

export function createId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function defaultItems() {
  return DEFAULTS.map((def) => ({
    id: def.builtinKey,
    name: def.name,
    intervalKm: def.intervalKm,
    intervalMonths: def.intervalMonths,
    lastDate: null,
    lastKm: null,
    lastLogId: null,
    note: def.note,
    builtinKey: def.builtinKey,
  }));
}

export function createState() {
  return {
    version: VERSION,
    app: APP_ID,
    vehicle: {
      nickname: "와후",
      model: "Model Y",
      odometerKm: null,
      odometerDate: null,
    },
    items: defaultItems(),
    logs: [],
    theme: "system",
  };
}

export function resetState(theme = "system") {
  const next = createState();
  next.theme = theme === "light" || theme === "dark" ? theme : "system";
  return next;
}

export function parseISODate(iso) {
  if (typeof iso !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

export function todayISO(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addMonths(iso, months) {
  const date = parseISODate(iso);
  if (!date || !Number.isInteger(months)) throw new Error("날짜를 확인해 주세요.");
  const target = date.getUTCMonth() + months;
  const year = date.getUTCFullYear() + Math.floor(target / 12);
  const month = ((target % 12) + 12) % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(date.getUTCDate(), last);
  return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
}

export function daysBetween(fromISO, toISO) {
  const from = parseISODate(fromISO);
  const to = parseISODate(toISO);
  if (!from || !to) throw new Error("날짜를 확인해 주세요.");
  return Math.round((to.getTime() - from.getTime()) / 86400000);
}

function assertDate(iso, message) {
  const date = parseISODate(iso);
  if (!date) throw new Error(message);
  const year = date.getUTCFullYear();
  if (year < 2015 || year > 2100) throw new Error(message);
  return iso;
}

function reqInt(value, min, max, message) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(message);
  }
  return value;
}

function optInt(value, min, max, message) {
  if (value == null || value === "") return null;
  return reqInt(value, min, max, message);
}

function reqText(value, max, emptyMessage, longMessage) {
  if (typeof value !== "string") throw new Error(emptyMessage);
  const text = value.trim();
  if (!text) throw new Error(emptyMessage);
  if (text.length > max) throw new Error(longMessage);
  return text;
}

function optText(value, max, message) {
  if (value == null) return "";
  if (typeof value !== "string") throw new Error(message);
  const text = value.trim();
  if (text.length > max) throw new Error(message);
  return text;
}

function optId(value, message) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(value)) throw new Error(message);
  return value;
}

function optKey(value) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !/^[a-z0-9-]{1,40}$/.test(value)) {
    throw new Error("항목 종류를 확인해 주세요.");
  }
  return value;
}

function sortLogs(logs) {
  return [...logs].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    if (a.odometerKm !== b.odometerKm) return b.odometerKm - a.odometerKm;
    if (a.id === b.id) return 0;
    return a.id < b.id ? -1 : 1;
  });
}

export function importState(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("파일 형식이 아닙니다.");
  }
  if (data.version !== VERSION) throw new Error("지원하지 않는 백업 버전입니다.");
  if (data.app != null && data.app !== APP_ID) throw new Error("와후 백업 파일이 아닙니다.");
  const vehicleIn = data.vehicle;
  if (!vehicleIn || typeof vehicleIn !== "object" || Array.isArray(vehicleIn)) {
    throw new Error("차량 정보가 없습니다.");
  }
  if (!Array.isArray(data.items)) throw new Error("정비 항목이 없습니다.");
  if (!Array.isArray(data.logs)) throw new Error("정비 기록이 없습니다.");
  if (data.items.length > 300) throw new Error("항목이 너무 많습니다.");
  if (data.logs.length > 5000) throw new Error("기록이 너무 많습니다.");

  const logs = data.logs.map((raw) => normalizeLog(raw));
  const logIds = new Set();
  for (const log of logs) {
    if (logIds.has(log.id)) throw new Error("기록 번호가 겹칩니다.");
    logIds.add(log.id);
  }

  const items = data.items.map((raw) => normalizeItem(raw, logs));
  const itemIds = new Set();
  for (const item of items) {
    if (itemIds.has(item.id)) throw new Error("항목 번호가 겹칩니다.");
    itemIds.add(item.id);
  }

  let theme = "system";
  if (data.theme != null) {
    if (data.theme !== "system" && data.theme !== "light" && data.theme !== "dark") {
      throw new Error("화면 설정을 확인해 주세요.");
    }
    theme = data.theme;
  }

  const nickname = optText(vehicleIn.nickname ?? "와후", 20, "차 이름을 확인해 주세요.") || "와후";
  const model = optText(vehicleIn.model ?? "Model Y", 40, "차종을 확인해 주세요.") || "Model Y";

  return {
    version: VERSION,
    app: APP_ID,
    vehicle: {
      nickname,
      model,
      odometerKm: optInt(vehicleIn.odometerKm, 0, 9999999, "주행거리를 확인해 주세요."),
      odometerDate: vehicleIn.odometerDate == null
        ? null
        : assertDate(vehicleIn.odometerDate, "주행거리 기준일을 확인해 주세요."),
    },
    items,
    logs: sortLogs(logs),
    theme,
  };
}

function normalizeItem(raw, logs) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("정비 항목을 확인해 주세요.");
  }
  const item = {
    id: optId(raw.id, "항목 번호를 확인해 주세요."),
    name: reqText(raw.name, 40, "항목 이름을 입력해 주세요.", "항목 이름이 너무 깁니다."),
    intervalKm: optInt(raw.intervalKm, 1, 1000000, "km 주기를 확인해 주세요."),
    intervalMonths: optInt(raw.intervalMonths, 1, 240, "개월 주기를 확인해 주세요."),
    lastDate: raw.lastDate == null ? null : assertDate(raw.lastDate, "마지막 정비일을 확인해 주세요."),
    lastKm: optInt(raw.lastKm, 0, 9999999, "마지막 주행거리를 확인해 주세요."),
    lastLogId: raw.lastLogId == null || raw.lastLogId === "" ? null : optId(raw.lastLogId, "기록 번호를 확인해 주세요."),
    note: optText(raw.note, 200, "메모가 너무 깁니다."),
    builtinKey: optKey(raw.builtinKey),
  };
  if (item.lastLogId) {
    const log = logs.find((entry) => entry.id === item.lastLogId && entry.itemIds.includes(item.id));
    if (!log) item.lastLogId = null;
    else {
      item.lastDate = log.date;
      item.lastKm = log.odometerKm;
    }
  }
  return item;
}

function normalizeLog(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("정비 기록을 확인해 주세요.");
  }
  if (!Array.isArray(raw.itemIds) || raw.itemIds.length === 0) {
    throw new Error("정비 항목을 하나 이상 선택해 주세요.");
  }
  const itemIds = [];
  for (const id of raw.itemIds) {
    const clean = optId(id, "항목 번호를 확인해 주세요.");
    if (!itemIds.includes(clean)) itemIds.push(clean);
  }
  if (itemIds.length > 40) throw new Error("한 기록에 항목이 너무 많습니다.");
  const namesIn = raw.itemNames && typeof raw.itemNames === "object" && !Array.isArray(raw.itemNames)
    ? raw.itemNames
    : {};
  const itemNames = {};
  for (const id of itemIds) {
    const name = namesIn[id];
    itemNames[id] = typeof name === "string" && name.trim()
      ? reqText(name, 40, "항목 이름을 입력해 주세요.", "항목 이름이 너무 깁니다.")
      : "삭제된 항목";
  }
  return {
    id: optId(raw.id, "기록 번호를 확인해 주세요."),
    date: assertDate(raw.date, "정비일을 확인해 주세요."),
    odometerKm: reqInt(raw.odometerKm, 0, 9999999, "기록의 주행거리를 확인해 주세요."),
    itemIds,
    itemNames,
    costKrw: reqInt(raw.costKrw ?? 0, 0, 100000000, "비용을 확인해 주세요."),
    place: optText(raw.place, 80, "정비소 이름이 너무 깁니다."),
    memo: optText(raw.memo, 500, "메모가 너무 깁니다."),
  };
}

export function exportState(state, exportedAt = new Date().toISOString()) {
  return {
    app: state.app,
    version: state.version,
    exportedAt,
    vehicle: {
      nickname: state.vehicle.nickname,
      model: state.vehicle.model,
      odometerKm: state.vehicle.odometerKm,
      odometerDate: state.vehicle.odometerDate,
    },
    items: state.items.map((item) => ({
      id: item.id,
      name: item.name,
      intervalKm: item.intervalKm,
      intervalMonths: item.intervalMonths,
      lastDate: item.lastDate,
      lastKm: item.lastKm,
      lastLogId: item.lastLogId,
      note: item.note,
      builtinKey: item.builtinKey,
    })),
    logs: state.logs.map((log) => ({
      id: log.id,
      date: log.date,
      odometerKm: log.odometerKm,
      itemIds: [...log.itemIds],
      itemNames: { ...log.itemNames },
      costKrw: log.costKrw,
      place: log.place,
      memo: log.memo,
    })),
    theme: state.theme,
  };
}

export function setOdometer(state, km, date) {
  reqInt(km, 0, 9999999, "주행거리는 0 이상의 정수로 입력해 주세요.");
  assertDate(date, "기준일을 확인해 주세요.");
  return {
    ...state,
    vehicle: { ...state.vehicle, odometerKm: km, odometerDate: date },
  };
}

export function setTheme(state, theme) {
  if (theme !== "system" && theme !== "light" && theme !== "dark") {
    throw new Error("화면 설정을 확인해 주세요.");
  }
  return { ...state, theme };
}

export function upsertItem(state, input) {
  const existing = input.id ? state.items.find((item) => item.id === input.id) : null;
  const name = reqText(input.name, 40, "항목 이름을 입력해 주세요.", "항목 이름이 너무 깁니다.");
  const intervalKm = optInt(input.intervalKm, 1, 1000000, "km 주기는 1 이상의 정수로 입력해 주세요.");
  const intervalMonths = optInt(input.intervalMonths, 1, 240, "개월 주기는 1 이상의 정수로 입력해 주세요.");
  const lastDate = input.lastDate ? assertDate(input.lastDate, "마지막 정비일을 확인해 주세요.") : null;
  const lastKm = optInt(input.lastKm, 0, 9999999, "마지막 주행거리는 0 이상의 정수로 입력해 주세요.");
  const note = optText(input.note, 200, "메모가 너무 깁니다.");
  let lastLogId = existing?.lastLogId ?? null;
  if (lastLogId) {
    const log = state.logs.find((entry) => entry.id === lastLogId);
    const same = log && log.date === lastDate && log.odometerKm === lastKm;
    if (!same) lastLogId = null;
  }
  const item = {
    id: existing?.id || createId(),
    name,
    intervalKm,
    intervalMonths,
    lastDate,
    lastKm,
    lastLogId,
    note,
    builtinKey: existing?.builtinKey ?? null,
  };
  const items = existing
    ? state.items.map((entry) => (entry.id === item.id ? item : entry))
    : [...state.items, item];
  const logs = state.logs.map((log) => {
    if (!log.itemIds.includes(item.id)) return log;
    return { ...log, itemNames: { ...log.itemNames, [item.id]: item.name } };
  });
  return { ...state, items, logs };
}

export function deleteItem(state, id) {
  if (!state.items.some((item) => item.id === id)) throw new Error("항목을 찾을 수 없습니다.");
  return { ...state, items: state.items.filter((item) => item.id !== id) };
}

export function missingDefaultItems(state) {
  const have = new Set(state.items.map((item) => item.builtinKey).filter(Boolean));
  return defaultItems().filter((item) => !have.has(item.builtinKey));
}

export function restoreMissingDefaults(state) {
  const add = missingDefaultItems(state);
  if (add.length === 0) return state;
  return { ...state, items: [...state.items, ...add] };
}

function isNewerOrEmpty(item, log) {
  if (!item.lastDate) return true;
  if (log.date > item.lastDate) return true;
  if (log.date === item.lastDate && (item.lastKm == null || log.odometerKm >= item.lastKm)) return true;
  return false;
}

function fallbackLast(item, logs) {
  const related = sortLogs(logs.filter((log) => log.itemIds.includes(item.id)));
  if (related.length === 0) {
    return { ...item, lastDate: null, lastKm: null, lastLogId: null };
  }
  const best = related[0];
  return { ...item, lastDate: best.date, lastKm: best.odometerKm, lastLogId: best.id };
}

export function saveLog(state, input) {
  const prev = input.id ? state.logs.find((log) => log.id === input.id) : null;
  const id = prev?.id || (input.id ? optId(input.id, "기록 번호를 확인해 주세요.") : createId());
  const date = assertDate(input.date, "정비일을 확인해 주세요.");
  const odometerKm = reqInt(input.odometerKm, 0, 9999999, "주행거리는 0 이상의 정수로 입력해 주세요.");
  const costKrw = reqInt(input.costKrw ?? 0, 0, 100000000, "비용은 0 이상의 정수로 입력해 주세요.");
  const place = optText(input.place, 80, "정비소 이름이 너무 깁니다.");
  const memo = optText(input.memo, 500, "메모가 너무 깁니다.");
  if (!Array.isArray(input.itemIds) || input.itemIds.length === 0) {
    throw new Error("정비 항목을 하나 이상 선택해 주세요.");
  }
  const itemIds = [];
  const itemNames = {};
  for (const itemId of input.itemIds) {
    if (itemIds.includes(itemId)) continue;
    const item = state.items.find((entry) => entry.id === itemId);
    if (item) {
      itemIds.push(itemId);
      itemNames[itemId] = item.name;
      continue;
    }
    if (prev?.itemIds.includes(itemId) && prev.itemNames[itemId]) {
      itemIds.push(itemId);
      itemNames[itemId] = prev.itemNames[itemId];
      continue;
    }
    throw new Error("선택한 항목을 찾을 수 없습니다.");
  }
  if (itemIds.length === 0) throw new Error("정비 항목을 하나 이상 선택해 주세요.");
  const log = {
    id,
    date,
    odometerKm,
    itemIds,
    itemNames,
    costKrw,
    place,
    memo,
  };
  const logs = sortLogs(prev
    ? state.logs.map((entry) => (entry.id === log.id ? log : entry))
    : [log, ...state.logs]);
  const items = state.items.map((item) => {
    const linked = item.lastLogId === log.id;
    const selected = log.itemIds.includes(item.id);
    if (linked && !selected) return fallbackLast(item, logs);
    if (linked && selected) {
      return { ...item, lastDate: log.date, lastKm: log.odometerKm, lastLogId: log.id };
    }
    if (input.updateItems && selected && isNewerOrEmpty(item, log)) {
      return { ...item, lastDate: log.date, lastKm: log.odometerKm, lastLogId: log.id };
    }
    return item;
  });
  const vehicle = input.updateOdometer
    ? { ...state.vehicle, odometerKm: log.odometerKm, odometerDate: log.date }
    : state.vehicle;
  return { ...state, vehicle, items, logs };
}

export function deleteLog(state, id) {
  if (!state.logs.some((log) => log.id === id)) throw new Error("기록을 찾을 수 없습니다.");
  const logs = state.logs.filter((log) => log.id !== id);
  const items = state.items.map((item) => (item.lastLogId === id ? fallbackLast(item, logs) : item));
  return { ...state, items, logs };
}

export function logLabels(state, log) {
  return log.itemIds.map((id) => {
    const item = state.items.find((entry) => entry.id === id);
    return item?.name || log.itemNames[id] || "삭제된 항목";
  });
}

export function yearlyTotals(logs) {
  const totals = new Map();
  for (const log of logs) {
    const year = log.date.slice(0, 4);
    totals.set(year, (totals.get(year) || 0) + log.costKrw);
  }
  return [...totals.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
}

export function computeStatus(item, odometerKm, today) {
  const { intervalKm, intervalMonths } = item;
  const base = {
    nextDate: null,
    nextKm: null,
    kmRemaining: null,
    daysRemaining: null,
    meter: 0,
  };
  if (intervalKm == null && intervalMonths == null) {
    return { ...base, key: "unset", label: "주기 없음", group: 5, rank: 0 };
  }

  let kmKey = null;
  if (intervalKm != null && item.lastKm != null && odometerKm != null) {
    base.nextKm = item.lastKm + intervalKm;
    base.kmRemaining = base.nextKm - odometerKm;
    if (base.kmRemaining < 0) kmKey = "overdue";
    else if (base.kmRemaining * 10 <= intervalKm) kmKey = "soon";
    else kmKey = "ok";
    base.meter = Math.max(base.meter, 1 - base.kmRemaining / intervalKm);
  }

  let dateKey = null;
  if (intervalMonths != null && item.lastDate) {
    base.nextDate = addMonths(item.lastDate, intervalMonths);
    base.daysRemaining = daysBetween(today, base.nextDate);
    if (base.daysRemaining < 0) dateKey = "overdue";
    else if (base.nextDate <= addMonths(today, 1)) dateKey = "soon";
    else dateKey = "ok";
    const span = Math.max(1, daysBetween(item.lastDate, base.nextDate));
    base.meter = Math.max(base.meter, (span - base.daysRemaining) / span);
  }

  if (!kmKey && !dateKey) {
    const needsOdo = intervalKm != null && item.lastKm != null && odometerKm == null;
    if (needsOdo && !(intervalMonths != null && item.lastDate)) {
      return { ...base, key: "need-odo", label: "주행거리 필요", group: 3, rank: 0 };
    }
    return { ...base, key: "unknown", label: "미기록", group: 4, rank: 0 };
  }

  const order = { overdue: 0, soon: 1, ok: 2 };
  const key = [kmKey, dateKey].filter(Boolean).sort((a, b) => order[a] - order[b])[0];
  const ratios = [];
  if (base.kmRemaining != null && intervalKm) ratios.push(base.kmRemaining / intervalKm);
  if (base.daysRemaining != null && intervalMonths) ratios.push(base.daysRemaining / (intervalMonths * 30.44));
  return {
    ...base,
    key,
    label: key === "overdue" ? "지남" : key === "soon" ? "곧 필요" : "여유",
    group: order[key],
    rank: ratios.length ? Math.min(...ratios) : 0,
  };
}

export function sortItems(items, odometerKm, today) {
  return items
    .map((item) => ({ item, status: computeStatus(item, odometerKm, today) }))
    .sort((a, b) => {
      if (a.status.group !== b.status.group) return a.status.group - b.status.group;
      if (a.status.rank !== b.status.rank) return a.status.rank - b.status.rank;
      return a.item.name.localeCompare(b.item.name, "ko");
    });
}

export function formatNumber(n) {
  const sign = n < 0 ? "-" : "";
  return sign + String(Math.abs(Math.trunc(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function formatKm(n) {
  return `${formatNumber(n)} km`;
}

export function formatKrw(n) {
  return `${formatNumber(n)}원`;
}

export function formatDate(iso) {
  if (!iso) return "";
  const [year, month, day] = iso.split("-");
  return `${year}. ${Number(month)}. ${Number(day)}.`;
}

export function formatDayDistance(days) {
  if (days === 0) return "오늘";
  const past = days < 0;
  const abs = Math.abs(days);
  let body;
  if (abs < 45) body = `${abs}일`;
  else if (abs < 365) body = `약 ${Math.max(1, Math.round(abs / 30.44))}개월`;
  else {
    const years = Math.floor(abs / 365);
    let months = Math.round((abs % 365) / 30.44);
    let yearCount = years;
    if (months >= 12) {
      yearCount += 1;
      months = 0;
    }
    body = months > 0 ? `${yearCount}년 ${months}개월` : `${yearCount}년`;
  }
  return past ? `${body} 지남` : `${body} 남음`;
}

export function intervalLabel(item) {
  const parts = [];
  if (item.intervalKm != null) parts.push(`${formatNumber(item.intervalKm)} km`);
  if (item.intervalMonths != null) parts.push(`${item.intervalMonths}개월`);
  return parts.length ? parts.join(" · ") : "주기 없음";
}
