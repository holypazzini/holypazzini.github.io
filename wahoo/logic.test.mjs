import assert from "node:assert/strict";
import test from "node:test";
import {
  addMonths,
  computeStatus,
  createState,
  daysBetween,
  deleteItem,
  deleteLog,
  exportState,
  formatDate,
  formatDayDistance,
  formatKm,
  formatKrw,
  importState,
  logLabels,
  missingDefaultItems,
  restoreMissingDefaults,
  saveLog,
  setOdometer,
  sortItems,
  upsertItem,
  yearlyTotals,
} from "./logic.js";

const today = "2026-12-07";

test("adds months and clamps short months", () => {
  assert.equal(addMonths("2024-01-31", 1), "2024-02-29");
  assert.equal(addMonths("2025-01-31", 1), "2025-02-28");
  assert.equal(addMonths("2026-12-07", 1), "2027-01-07");
  assert.equal(addMonths("2026-12-07", 24), "2028-12-07");
  assert.equal(daysBetween("2026-12-07", "2026-12-07"), 0);
  assert.equal(daysBetween("2026-12-06", "2026-12-07"), 1);
});

test("default intervals follow the Model Y schedule", () => {
  const items = Object.fromEntries(createState().items.map((item) => [item.builtinKey, item]));
  assert.equal(items["tire-rotation"].intervalKm, 10000);
  assert.equal(items["tire-rotation"].intervalMonths, null);
  assert.equal(items["cabin-filter"].intervalMonths, 24);
  assert.equal(items["cabin-filter"].intervalKm, null);
  assert.equal(items["hepa-filter"].intervalMonths, 36);
  assert.equal(items["brake-fluid"].intervalMonths, 48);
  assert.equal(items["ac-desiccant"].intervalMonths, 48);
  assert.equal(items["brake-caliper"].intervalKm, 20000);
  assert.equal(items["brake-caliper"].intervalMonths, 12);
  assert.equal(items["wiper"].intervalMonths, 12);
  assert.equal(items["washer"].intervalMonths, 1);
  assert.equal(items["lv-battery"].intervalMonths, 12);
  assert.equal(items["tire-replace"].intervalKm, null);
  assert.equal(items["tire-replace"].intervalMonths, null);
  assert.equal(items.alignment.intervalKm, null);
  assert.equal(items.alignment.intervalMonths, null);
});

function item(partial) {
  return {
    id: partial.id || "x",
    name: partial.name || "항목",
    intervalKm: partial.intervalKm ?? null,
    intervalMonths: partial.intervalMonths ?? null,
    lastDate: partial.lastDate ?? null,
    lastKm: partial.lastKm ?? null,
    lastLogId: null,
    note: "",
    builtinKey: null,
  };
}

test("status uses 10 percent of km and one month", () => {
  const km = item({ intervalKm: 10000, lastKm: 0 });
  assert.equal(computeStatus(km, 8999, today).key, "ok");
  assert.equal(computeStatus(km, 9000, today).key, "soon");
  assert.equal(computeStatus(km, 10000, today).key, "soon");
  assert.equal(computeStatus(km, 10001, today).key, "overdue");
  assert.equal(computeStatus(km, 10001, today).label, "지남");

  const soonDate = item({ intervalMonths: 24, lastDate: "2025-01-07" });
  assert.equal(computeStatus(soonDate, null, today).key, "soon");
  assert.equal(computeStatus(soonDate, null, today).label, "곧 필요");
  const okDate = item({ intervalMonths: 24, lastDate: "2025-01-08" });
  assert.equal(computeStatus(okDate, null, today).key, "ok");
  const late = item({ intervalMonths: 24, lastDate: "2024-12-06" });
  assert.equal(computeStatus(late, null, today).key, "overdue");
});

test("the worse of km and date wins", () => {
  const both = item({
    intervalKm: 20000,
    intervalMonths: 12,
    lastKm: 40000,
    lastDate: "2025-12-20",
  });
  const status = computeStatus(both, 45000, today);
  assert.equal(status.key, "soon");
  assert.equal(status.nextKm, 60000);
  assert.ok(status.daysRemaining > 0);

  const lateKm = item({
    intervalKm: 10000,
    intervalMonths: 24,
    lastKm: 0,
    lastDate: today,
  });
  assert.equal(computeStatus(lateKm, 12000, today).key, "overdue");
});

test("missing history and missing intervals stay out of the due list", () => {
  const blank = item({ intervalMonths: 12 });
  assert.equal(computeStatus(blank, 1000, today).key, "unknown");
  assert.equal(computeStatus(blank, 1000, today).label, "미기록");
  const needsOdo = item({ intervalKm: 10000, lastKm: 1000 });
  assert.equal(computeStatus(needsOdo, null, today).key, "need-odo");
  const unset = item({});
  assert.equal(computeStatus(unset, 1000, today).key, "unset");
  assert.equal(computeStatus(unset, 1000, today).label, "주기 없음");
});

test("home order is overdue, soon, ok, then blanks", () => {
  const rows = sortItems([
    item({ id: "ok", name: "와이퍼", intervalMonths: 12, lastDate: "2026-08-01" }),
    item({ id: "blank", name: "얼라인먼트" }),
    item({ id: "soon", name: "타이어", intervalKm: 10000, lastKm: 0 }),
    item({ id: "late", name: "필터", intervalMonths: 12, lastDate: "2025-01-01" }),
    item({ id: "unknown", name: "히터", intervalMonths: 24 }),
  ], 9200, today);
  assert.deepEqual(rows.map((row) => row.item.id), ["late", "soon", "ok", "unknown", "blank"]);
});

test("a newer log updates last service and an older one does not", () => {
  let state = createState();
  state = saveLog(state, {
    id: "new",
    date: "2026-06-01",
    odometerKm: 20000,
    itemIds: ["wiper"],
    costKrw: 18000,
    place: "테슬라",
    memo: "",
    updateItems: true,
  });
  assert.equal(state.items.find((item) => item.id === "wiper").lastDate, "2026-06-01");
  assert.equal(state.items.find((item) => item.id === "wiper").lastKm, 20000);
  state = saveLog(state, {
    id: "old",
    date: "2025-01-01",
    odometerKm: 1000,
    itemIds: ["wiper"],
    costKrw: 0,
    place: "",
    memo: "",
    updateItems: true,
  });
  assert.equal(state.items.find((item) => item.id === "wiper").lastLogId, "new");
  state = saveLog(state, {
    id: "new",
    date: "2026-05-01",
    odometerKm: 19000,
    itemIds: ["wiper"],
    costKrw: 18000,
    place: "테슬라",
    memo: "날짜 수정",
    updateItems: false,
  });
  assert.equal(state.items.find((item) => item.id === "wiper").lastDate, "2026-05-01");
  assert.equal(state.items.find((item) => item.id === "wiper").lastKm, 19000);
});

test("deleting a log falls back, and a manual date stays", () => {
  let state = createState();
  state = saveLog(state, {
    id: "a",
    date: "2026-01-01",
    odometerKm: 1000,
    itemIds: ["wiper"],
    costKrw: 0,
    place: "",
    memo: "",
    updateItems: true,
  });
  state = saveLog(state, {
    id: "b",
    date: "2026-06-01",
    odometerKm: 5000,
    itemIds: ["wiper"],
    costKrw: 10000,
    place: "",
    memo: "",
    updateItems: true,
  });
  state = deleteLog(state, "b");
  assert.equal(state.items.find((item) => item.id === "wiper").lastLogId, "a");
  assert.equal(state.items.find((item) => item.id === "wiper").lastKm, 1000);
  state = upsertItem(state, {
    id: "wiper",
    name: "와이퍼 블레이드",
    intervalKm: null,
    intervalMonths: 12,
    lastDate: "2026-08-01",
    lastKm: 8000,
    note: "1년마다 교체합니다.",
  });
  state = deleteLog(state, "a");
  const wiper = state.items.find((item) => item.id === "wiper");
  assert.equal(wiper.lastDate, "2026-08-01");
  assert.equal(wiper.lastLogId, null);
});

test("deleted items keep their name on the log", () => {
  let state = createState();
  state = saveLog(state, {
    id: "wash",
    date: "2026-11-02",
    odometerKm: 41000,
    itemIds: ["washer"],
    costKrw: 5000,
    place: "동네 주유소",
    memo: "겨울용",
    updateItems: true,
    updateOdometer: true,
  });
  assert.equal(state.vehicle.odometerKm, 41000);
  state = deleteItem(state, "washer");
  assert.deepEqual(logLabels(state, state.logs[0]), ["워셔액"]);
});

test("export and import round-trip", () => {
  let state = setOdometer(createState(), 42800, "2026-12-01");
  state = { ...state, theme: "dark" };
  state = saveLog(state, {
    id: "log-1",
    date: "2026-11-02",
    odometerKm: 41000,
    itemIds: ["washer", "wiper"],
    costKrw: 23000,
    place: "강남 서비스",
    memo: "워셔액과 와이퍼",
    updateItems: true,
  });
  const imported = importState(JSON.parse(JSON.stringify(exportState(state, "2026-12-07T00:00:00.000Z"))));
  assert.deepEqual(imported.vehicle, state.vehicle);
  assert.deepEqual(imported.items, state.items);
  assert.deepEqual(imported.logs, state.logs);
  assert.equal(imported.theme, "dark");
  assert.equal(imported.app, "wahoo");
  assert.equal(imported.version, 1);
});

test("import rejects a file that is not this backup", () => {
  assert.throws(() => importState(null), /파일 형식/);
  assert.throws(() => importState({ version: 2, app: "wahoo", vehicle: {}, items: [], logs: [] }), /버전/);
  assert.throws(() => importState({ version: 1, app: "wallet", vehicle: {}, items: [], logs: [] }), /와후/);
  assert.throws(() => importState({
    version: 1,
    app: "wahoo",
    vehicle: {},
    items: [],
    logs: [{ id: "x", date: "2026-02-31", odometerKm: 1, itemIds: ["a"], costKrw: 0 }],
  }), /정비일/);
  const empty = importState({
    version: 1,
    app: "wahoo",
    vehicle: { odometerKm: null, odometerDate: null },
    items: [],
    logs: [],
    theme: "light",
  });
  assert.equal(empty.items.length, 0);
  assert.equal(empty.theme, "light");
});

test("yearly totals and formatting", () => {
  assert.deepEqual(yearlyTotals([
    { date: "2026-01-01", costKrw: 1000 },
    { date: "2026-05-01", costKrw: 2500 },
    { date: "2025-12-01", costKrw: 9 },
  ]), [["2026", 3500], ["2025", 9]]);
  assert.equal(formatKm(42800), "42,800 km");
  assert.equal(formatKrw(5000), "5,000원");
  assert.equal(formatDate("2026-12-07"), "2026. 12. 7.");
  assert.equal(formatDayDistance(0), "오늘");
  assert.equal(formatDayDistance(10), "10일 남음");
  assert.equal(formatDayDistance(-3), "3일 지남");
});

test("missing default items can be restored once", () => {
  let state = deleteItem(createState(), "cabin-filter");
  assert.equal(missingDefaultItems(state).length, 1);
  state = restoreMissingDefaults(state);
  assert.equal(state.items.filter((item) => item.builtinKey === "cabin-filter").length, 1);
  assert.equal(restoreMissingDefaults(state), state);
});

test("odometer rejects a bad reading", () => {
  assert.throws(() => setOdometer(createState(), -1, "2026-12-07"), /주행거리/);
  assert.throws(() => setOdometer(createState(), 10, "2010-01-01"), /기준일/);
});
