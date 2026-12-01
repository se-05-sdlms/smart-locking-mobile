const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function mountIncidentDetailScreen(detailOrGetter, options = {}) {
  const getDetail = typeof detailOrGetter === "function" ? detailOrGetter : () => detailOrGetter;
  const slots = [];
  const effects = [];
  let cursor = 0;
  let tree = null;
  let queued = false;
  let mounted = true;
  const intervals = [];
  const activeIntervals = new Set();
  let currentNowMs = options.nowMs ?? Date.now();
  const RealDate = Date;
  class ControlledDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(currentNowMs);
      else super(...args);
    }
    static now() {
      return currentNowMs;
    }
  }

  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const schedule = () => {
    if (!mounted || queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (mounted) render();
    });
  };
  const effect = (fn, deps) => {
    const i = cursor++;
    if (same(slots[i]?.deps, deps)) return;
    const prev = slots[i];
    const slot = { deps };
    slots[i] = slot;
    effects.push(() => {
      prev?.cleanup?.();
      slot.cleanup = fn();
    });
  };
  const react = {
    useState(initial) {
      const i = cursor++;
      slots[i] ??= { value: typeof initial === "function" ? initial() : initial };
      return [
        slots[i].value,
        (next) => {
          const val = typeof next === "function" ? next(slots[i].value) : next;
          if (!Object.is(val, slots[i].value)) {
            slots[i].value = val;
            schedule();
          }
        },
      ];
    },
    useCallback(fn, deps) {
      const i = cursor++;
      if (!same(slots[i]?.deps, deps)) slots[i] = { deps, value: fn };
      return slots[i].value;
    },
    useEffect: effect,
  };

  const component = (name) => Object.assign(() => {}, { displayName: name });
  const tag = (type, props) =>
    typeof type === "function" && !type.displayName ? type(props || {}) : { type, props: props || {} };

  const apiModule = { exports: {} };
  vm.runInNewContext(
    ts.transpileModule(readFileSync(path.join(__dirname, "../src/features/incidents/api.ts"), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      module: apiModule,
      exports: apiModule.exports,
      Date: ControlledDate,
      Intl,
      require: (id) => {
        if (id === "@/lib/api-client") return { apiRequest: async () => getDetail(), pageItems: (x) => x };
        throw new Error(`Unexpected api import ${id}`);
      },
    }
  );

  const imports = {
    react,
    "react/jsx-runtime": { jsx: tag, jsxs: tag, Fragment: "Fragment" },
    "expo-router": {
      useLocalSearchParams: () => ({ id: getDetail().id }),
      useFocusEffect: (fn) => effect(fn, [fn]),
    },
    "heroui-native": {
      Button: Object.assign(component("Button"), { Label: component("Button.Label") }),
      Card: Object.assign(component("Card"), { Body: component("Card.Body") }),
      Skeleton: component("Skeleton"),
      Typography: { Heading: component("Heading"), Paragraph: component("Paragraph") },
    },
    "react-native": {
      RefreshControl: component("RefreshControl"),
      ScrollView: component("ScrollView"),
      View: component("View"),
    },
    "@/components/ui/themed-safe-area-view": { SafeAreaView: component("SafeAreaView") },
    "@/components/icons/gravity-icon": { GravityIcon: component("GravityIcon") },
    "@/components/ui/parcel-image": { ParcelImage: component("ParcelImage") },
    "@/components/ui/resident-ui": { ScreenHeader: component("ScreenHeader") },
    "@/components/ui/status-badge": { StatusBadge: component("StatusBadge") },
    "@/features/support/locker-support-card": { LockerSupportCard: component("LockerSupportCard") },
    "@/features/notifications/data-sync": { useMobileDataRevision: () => 0 },
    "@/features/incidents/api": apiModule.exports,
  };

  const screenMod = { exports: {} };
  vm.runInNewContext(
    ts.transpileModule(
      readFileSync(path.join(__dirname, "../src/app/(resident)/incidents/[id].tsx"), "utf8"),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
        },
      }
    ).outputText,
    {
      module: screenMod,
      exports: screenMod.exports,
      Error,
      Date: ControlledDate,
      Intl,
      require: (name) => {
        if (name in imports) return imports[name];
        throw new Error(`Unexpected import ${name}`);
      },
      setInterval: (fn, ms) => {
        const handle = { fn, ms };
        intervals.push(handle);
        activeIntervals.add(handle);
        return handle;
      },
      clearInterval: (handle) => {
        activeIntervals.delete(handle);
      },
    }
  );

  function render() {
    cursor = 0;
    tree = screenMod.exports.default();
    while (effects.length) effects.shift()();
  }
  const nodes = (val, acc = []) => {
    if (Array.isArray(val)) val.forEach((c) => nodes(c, acc));
    else if (val && typeof val === "object") {
      acc.push(val);
      nodes(val.props?.children, acc);
      nodes(val.props?.refreshControl, acc);
    }
    return acc;
  };
  const text = (val) =>
    typeof val === "string" || typeof val === "number"
      ? String(val)
      : Array.isArray(val)
        ? val.map(text).join(" ")
        : val
          ? [text(val.props?.title), text(val.props?.detail), text(val.props?.value), text(val.props?.label), text(val.props?.children)]
              .filter(Boolean)
              .join(" ")
          : "";

  render();
  return {
    text: () => text(tree),
    progressText: () => {
      const section = nodes(tree).find(
        (n) => Array.isArray(n.props?.children) && n.props.children[0]?.props?.children === "Tiến độ xử lý"
      );
      return text(section);
    },
    intervals,
    activeIntervals,
    advanceAndTick(ms) {
      currentNowMs += ms;
      for (const handle of [...activeIntervals]) {
        handle.fn();
      }
    },
    async triggerRefresh() {
      const rc = nodes(tree).find((n) => n.type?.displayName === "RefreshControl");
      if (rc?.props?.onRefresh) {
        await rc.props.onRefresh();
      }
    },
    async flush() {
      for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r));
    },
    unmount() {
      mounted = false;
      slots.forEach((s) => s?.cleanup?.());
    },
  };
}

function mountIncidentListScreen(items, options = {}) {
  const slots = [];
  const effects = [];
  let cursor = 0;
  let tree = null;
  let queued = false;
  let mounted = true;
  const activeIntervals = new Set();
  let currentNowMs = options.nowMs ?? Date.now();
  const RealDate = Date;
  class ControlledDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(currentNowMs);
      else super(...args);
    }
    static now() {
      return currentNowMs;
    }
  }

  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const schedule = () => {
    if (!mounted || queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (mounted) render();
    });
  };
  const effect = (fn, deps) => {
    const i = cursor++;
    if (same(slots[i]?.deps, deps)) return;
    const prev = slots[i];
    const slot = { deps };
    slots[i] = slot;
    effects.push(() => {
      prev?.cleanup?.();
      slot.cleanup = fn();
    });
  };
  const react = {
    useState(initial) {
      const i = cursor++;
      slots[i] ??= { value: typeof initial === "function" ? initial() : initial };
      return [
        slots[i].value,
        (next) => {
          const val = typeof next === "function" ? next(slots[i].value) : next;
          if (!Object.is(val, slots[i].value)) {
            slots[i].value = val;
            schedule();
          }
        },
      ];
    },
    useCallback(fn, deps) {
      const i = cursor++;
      if (!same(slots[i]?.deps, deps)) slots[i] = { deps, value: fn };
      return slots[i].value;
    },
    useEffect: effect,
  };

  const component = (name) => Object.assign(() => {}, { displayName: name });
  const tag = (type, props) =>
    typeof type === "function" && !type.displayName ? type(props || {}) : { type, props: props || {} };

  const apiModule = { exports: {} };
  vm.runInNewContext(
    ts.transpileModule(readFileSync(path.join(__dirname, "../src/features/incidents/api.ts"), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      module: apiModule,
      exports: apiModule.exports,
      Date: ControlledDate,
      Intl,
      require: (id) => {
        if (id === "@/lib/api-client") return { apiRequest: async () => ({ items }), pageItems: (x) => x.items ?? x };
        throw new Error(`Unexpected api import ${id}`);
      },
    }
  );

  const imports = {
    react,
    "react/jsx-runtime": { jsx: tag, jsxs: tag, Fragment: "Fragment" },
    "expo-router": { router: { push: () => {} } },
    "heroui-native": {
      Button: Object.assign(component("Button"), { Label: component("Button.Label") }),
      PressableFeedback: component("PressableFeedback"),
      Typography: { Heading: component("Heading"), Paragraph: component("Paragraph") },
    },
    "react-native": { View: component("View") },
    "@/components/icons/gravity-icon": { GravityIcon: component("GravityIcon") },
    "@/components/ui/resident-ui": { ScreenHeader: component("ScreenHeader") },
    "@/components/ui/resident-feed": {
      ResidentFeed: ({ items: feedItems, renderItem }) => ({
        type: "ResidentFeed",
        props: { children: feedItems.map((item) => renderItem({ item })) },
      }),
    },
    "@/components/ui/status-badge": { StatusBadge: component("StatusBadge") },
    "@/features/navigation/use-resident-feed": {
      useResidentFeed: () => ({ items, refresh: () => {}, loadMore: () => {}, retryMore: () => {} }),
    },
    "@/features/incidents/api": apiModule.exports,
  };

  const listMod = { exports: {} };
  vm.runInNewContext(
    ts.transpileModule(
      readFileSync(path.join(__dirname, "../src/app/(resident)/incidents/index.tsx"), "utf8"),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
        },
      }
    ).outputText,
    {
      module: listMod,
      exports: listMod.exports,
      Error,
      Date: ControlledDate,
      Intl,
      require: (name) => {
        if (name in imports) return imports[name];
        throw new Error(`Unexpected import ${name}`);
      },
      setInterval: (fn, ms) => {
        const handle = { fn, ms };
        activeIntervals.add(handle);
        return handle;
      },
      clearInterval: (handle) => {
        activeIntervals.delete(handle);
      },
    }
  );

  function render() {
    cursor = 0;
    tree = listMod.exports.default();
    while (effects.length) effects.shift()();
  }
  const text = (val) =>
    typeof val === "string" || typeof val === "number"
      ? String(val)
      : Array.isArray(val)
        ? val.map(text).join(" ")
        : val
          ? [text(val.props?.label), text(val.props?.children)].filter(Boolean).join(" ")
          : "";

  render();
  return {
    text: () => text(tree),
    activeIntervals,
    advanceAndTick(ms) {
      currentNowMs += ms;
      for (const handle of [...activeIntervals]) handle.fn();
    },
    async flush() {
      for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r));
    },
    unmount() {
      mounted = false;
      slots.forEach((s) => s?.cleanup?.());
    },
  };
}

const baseDetail = (overrides = {}) => ({
  id: "inc-1",
  referenceCode: "INC-TEST0001",
  type: "Compartment",
  status: 1,
  workflowStage: 1,
  title: "Ngăn C01 kẹt",
  description: "Bấm mở không ra",
  lockerCode: "LK-01",
  lockerCompartmentCode: "C01",
  evidenceUrl: null,
  resolutionSummary: null,
  createdAt: "2026-11-28T09:00:00Z",
  updatedAt: "2026-11-28T09:05:00Z",
  acknowledgedAt: "2026-11-28T09:02:00Z",
  resolvedAt: null,
  requiresSiteVisit: false,
  assignedOperatorName: null,
  activeDispatch: null,
  actions: [],
  ...overrides,
});

test("remote acknowledged ticket shows acknowledged milestone without leaking operator identity", async (t) => {
  const h = mountIncidentDetailScreen(
    baseDetail({
      workflowStage: 1,
      assignedOperatorName: "Nguyễn Văn Hùng",
      actions: [
        {
          id: "a1",
          actionByUserId: "u1",
          actionByName: "Nguyễn Văn Hùng",
          actionType: "StatusChanged",
          fromStatus: 0,
          toStatus: 1,
          notes: "Nhân viên vận hành đã tiếp nhận",
          createdAt: "2026-11-28T09:02:00Z",
        },
      ],
    })
  );
  t.after(() => h.unmount());
  await h.flush();
  const rendered = h.text();
  assert.ok(rendered.includes("đã tiếp nhận"));
  assert.equal(rendered.includes("Đang chờ nhân viên tiếp nhận"), false);
  assert.equal(rendered.includes("Nguyễn Văn Hùng"), false);
});

test("queued site visit never claims operator already departed", async (t) => {
  const h = mountIncidentDetailScreen(
    baseDetail({
      workflowStage: 3,
      requiresSiteVisit: true,
      activeDispatch: {
        id: "disp-1",
        status: 0,
        operatorUserId: null,
        operatorName: null,
        estimatedMinutes: null,
        estimatedArrivalAt: null,
        departedAt: null,
        arrivedAt: null,
        affectedIncidentCount: 0,
      },
    })
  );
  t.after(() => h.unmount());
  await h.flush();
  const rendered = h.text();
  assert.equal(rendered.includes("Nhân viên đã di chuyển tới tủ"), false);
  assert.ok(rendered.includes("Chờ nhân viên xuất phát đến tủ") || rendered.includes("chờ điều phối"));
});

test("EnRoute shows ETA only when saved, OnSite shows arrived, WaitingMaintenance has own step, Resolved shows summary", async (t) => {
  const enRouteWithEta = mountIncidentDetailScreen(
    baseDetail({
      workflowStage: 4,
      requiresSiteVisit: true,
      activeDispatch: {
        id: "disp-1",
        status: 1,
        operatorUserId: null,
        operatorName: null,
        estimatedMinutes: 15,
        estimatedArrivalAt: "2026-11-28T09:30:00Z",
        departedAt: "2026-11-28T09:15:00Z",
        arrivedAt: null,
        affectedIncidentCount: 0,
      },
      actions: [
        { id: "a1", actionByUserId: "u", actionByName: "Hệ thống", actionType: "OperatorEnRoute", fromStatus: null, toStatus: null, notes: null, createdAt: "2026-11-28T09:15:00Z" },
      ],
    })
  );
  t.after(() => enRouteWithEta.unmount());
  await enRouteWithEta.flush();
  assert.ok(enRouteWithEta.text().includes("Dự kiến đến lúc") || enRouteWithEta.text().includes("dự kiến đến lúc"));

  const enRouteNoEta = mountIncidentDetailScreen(
    baseDetail({
      workflowStage: 4,
      requiresSiteVisit: true,
      activeDispatch: {
        id: "disp-1",
        status: 1,
        operatorUserId: null,
        operatorName: null,
        estimatedMinutes: null,
        estimatedArrivalAt: null,
        departedAt: "2026-11-28T09:15:00Z",
        arrivedAt: null,
        affectedIncidentCount: 0,
      },
    })
  );
  t.after(() => enRouteNoEta.unmount());
  await enRouteNoEta.flush();
  assert.equal(enRouteNoEta.text().includes("Dự kiến đến lúc"), false);
  assert.equal(enRouteNoEta.text().includes("dự kiến đến lúc"), false);

  const onSite = mountIncidentDetailScreen(
    baseDetail({
      workflowStage: 5,
      requiresSiteVisit: true,
      activeDispatch: {
        id: "disp-1",
        status: 2,
        operatorUserId: null,
        operatorName: null,
        estimatedMinutes: null,
        estimatedArrivalAt: null,
        departedAt: null,
        arrivedAt: "2026-11-28T09:25:00Z",
        affectedIncidentCount: 0,
      },
      actions: [
        { id: "a2", actionByUserId: "u", actionByName: "Hệ thống", actionType: "OperatorOnSite", fromStatus: null, toStatus: null, notes: null, createdAt: "2026-11-28T09:25:00Z" },
      ],
    })
  );
  t.after(() => onSite.unmount());
  await onSite.flush();
  assert.ok(onSite.text().includes("Nhân viên đã có mặt tại tủ"));

  const maint = mountIncidentDetailScreen(
    baseDetail({
      workflowStage: 6,
      requiresSiteVisit: true,
      actions: [
        { id: "a3", actionByUserId: "u", actionByName: "Hệ thống", actionType: "MaintenanceCreated", fromStatus: null, toStatus: null, notes: null, createdAt: "2026-11-28T09:40:00Z" },
      ],
    })
  );
  t.after(() => maint.unmount());
  await maint.flush();
  assert.ok(maint.text().includes("Chờ bảo trì kỹ thuật"));

  const resolved = mountIncidentDetailScreen(
    baseDetail({
      status: 2,
      workflowStage: 8,
      resolutionSummary: "Đã thay chốt khóa ngăn C01.",
    })
  );
  t.after(() => resolved.unmount());
  await resolved.flush();
  assert.ok(resolved.text().includes("Đã thay chốt khóa ngăn C01."));
});

test("queued onsite ticket preserves acknowledged step only when acknowledged, never on unacknowledged open ticket", async (t) => {
  const acknowledgedQueued = mountIncidentDetailScreen(
    baseDetail({
      status: 1,
      workflowStage: 3,
      requiresSiteVisit: true,
      acknowledgedAt: "2026-11-28T09:02:00Z",
      assignedOperatorName: "Nguyễn Văn Hùng",
      activeDispatch: {
        id: "disp-1",
        status: 0,
        operatorUserId: null,
        operatorName: null,
        estimatedMinutes: null,
        estimatedArrivalAt: null,
        departedAt: null,
        arrivedAt: null,
        affectedIncidentCount: 0,
      },
      actions: [],
    })
  );
  t.after(() => acknowledgedQueued.unmount());
  await acknowledgedQueued.flush();
  const ackText = acknowledgedQueued.text();
  assert.ok(ackText.includes("Nhân viên vận hành đã tiếp nhận"));
  assert.ok(ackText.includes("Đã xếp lịch kiểm tra tại tủ"));
  assert.ok(ackText.includes("Chờ nhân viên xuất phát đến tủ"));
  assert.equal(ackText.includes("Nhân viên vận hành sẽ tiếp nhận"), false);
  assert.equal(ackText.includes("Nguyễn Văn Hùng"), false);

  const openQueued = mountIncidentDetailScreen(
    baseDetail({
      status: 0,
      workflowStage: 3,
      requiresSiteVisit: true,
      acknowledgedAt: null,
      assignedOperatorName: "Nguyễn Văn Hùng",
      activeDispatch: {
        id: "disp-1",
        status: 0,
        operatorUserId: null,
        operatorName: null,
        estimatedMinutes: null,
        estimatedArrivalAt: null,
        departedAt: null,
        arrivedAt: null,
        affectedIncidentCount: 0,
      },
      actions: [],
    })
  );
  t.after(() => openQueued.unmount());
  await openQueued.flush();
  const openText = openQueued.text();
  assert.ok(openText.includes("Chờ nhân viên vận hành tiếp nhận"));
  assert.equal(openText.includes("Nhân viên vận hành đã tiếp nhận"), false);
  assert.equal(openText.includes("Nguyễn Văn Hùng"), false);
});

test("detail screen computes live remaining ETA minutes, updates over time, shows overdue, and stops countdown on arrival", async (t) => {
  let detailState = baseDetail({
    status: 1,
    workflowStage: 4,
    requiresSiteVisit: true,
    activeDispatch: {
      id: "disp-1",
      status: 1,
      operatorUserId: "op-1",
      operatorName: "Hùng",
      estimatedMinutes: 15,
      estimatedArrivalAt: "2026-11-28T09:15:00Z",
      departedAt: "2026-11-28T09:00:00Z",
      arrivedAt: null,
      affectedIncidentCount: 1,
    },
    actions: [
      { id: "a1", actionByUserId: "op-1", actionByName: "Nhân viên vận hành", actionType: "OperatorEnRoute", fromStatus: null, toStatus: null, notes: null, createdAt: "2026-11-28T09:00:00Z" },
    ],
  });

  // 5 minutes after 09:00 departure on a 15-minute ETA -> ~10 minutes remaining
  const h = mountIncidentDetailScreen(() => detailState, {
    nowMs: Date.parse("2026-11-28T09:05:00Z"),
  });
  t.after(() => h.unmount());
  await h.flush();

  assert.ok(h.text().includes("còn khoảng 10 phút"));
  assert.equal(h.activeIntervals.size, 2);

  // Advance 5 minutes via open-screen timer tick -> ~5 minutes remaining
  h.advanceAndTick(5 * 60_000);
  await h.flush();
  assert.ok(h.text().includes("còn khoảng 5 phút"));

  // Advance past estimatedArrivalAt while still EnRoute -> overdue message
  h.advanceAndTick(6 * 60_000);
  await h.flush();
  assert.ok(h.text().includes("Đã quá giờ dự kiến"));

  // Operator arrives -> countdown stops and overdue copy clears
  detailState = baseDetail({
    status: 1,
    workflowStage: 5,
    requiresSiteVisit: true,
    activeDispatch: {
      id: "disp-1",
      status: 2,
      operatorUserId: "op-1",
      operatorName: "Hùng",
      estimatedMinutes: 15,
      estimatedArrivalAt: "2026-11-28T09:15:00Z",
      departedAt: "2026-11-28T09:00:00Z",
      arrivedAt: "2026-11-28T09:16:00Z",
      affectedIncidentCount: 1,
    },
    actions: [
      { id: "a2", actionByUserId: "op-1", actionByName: "Nhân viên vận hành", actionType: "OperatorOnSite", fromStatus: null, toStatus: null, notes: null, createdAt: "2026-11-28T09:16:00Z" },
    ],
  });
  await h.triggerRefresh();
  await h.flush();

  assert.equal(h.text().includes("Đã quá giờ dự kiến"), false);
  assert.equal(h.text().includes("còn khoảng"), false);
  assert.ok(h.text().includes("Nhân viên đã có mặt tại tủ"));
  assert.equal(h.activeIntervals.size, 1);
});

test("incident list screen synchronizes live ETA countdown copy and no-ETA wording", async (t) => {
  const items = [
    {
      id: "inc-eta",
      referenceCode: "INC-ETA01",
      type: "Locker",
      category: "LockerMalfunction",
      status: 1,
      workflowStage: 4,
      title: "Tủ lỗi nguồn",
      lockerCode: "LK-01",
      createdAt: "2026-11-28T09:00:00Z",
      activeDispatch: {
        id: "disp-1",
        status: 1,
        operatorUserId: null,
        operatorName: null,
        estimatedMinutes: 15,
        estimatedArrivalAt: "2026-11-28T09:15:00Z",
        departedAt: "2026-11-28T09:00:00Z",
        arrivedAt: null,
        affectedIncidentCount: 0,
      },
    },
    {
      id: "inc-noeta",
      referenceCode: "INC-NOETA",
      type: "Locker",
      category: "LockerMalfunction",
      status: 1,
      workflowStage: 4,
      title: "Ngăn C02 kẹt",
      lockerCode: "LK-02",
      createdAt: "2026-11-28T09:00:00Z",
      activeDispatch: {
        id: "disp-2",
        status: 1,
        operatorUserId: null,
        operatorName: null,
        estimatedMinutes: null,
        estimatedArrivalAt: null,
        departedAt: "2026-11-28T09:00:00Z",
        arrivedAt: null,
        affectedIncidentCount: 0,
      },
    },
  ];

  const h = mountIncidentListScreen(items, {
    nowMs: Date.parse("2026-11-28T09:05:00Z"),
  });
  t.after(() => h.unmount());
  await h.flush();

  const initial = h.text();
  assert.ok(initial.includes("Dự kiến đến lúc"));
  assert.ok(initial.includes("còn khoảng 10 phút"));
  assert.equal(initial.includes("15 phút"), false);
  assert.ok(initial.includes("Đang đến, chưa có giờ dự kiến"));

  h.advanceAndTick(12 * 60_000);
  await h.flush();
  assert.ok(h.text().includes("Đã quá giờ dự kiến"));
});

test("stage 4 or stage 5 without real ticket acknowledgement evidence never marks acknowledged or shows ETA", async (t) => {
  const staleStage4Open = mountIncidentDetailScreen(
    baseDetail({
      status: 0,
      workflowStage: 4,
      requiresSiteVisit: true,
      acknowledgedAt: null,
      actions: [],
      activeDispatch: {
        id: "disp-1",
        status: 1,
        operatorUserId: null,
        operatorName: null,
        estimatedMinutes: 15,
        estimatedArrivalAt: "2026-11-28T09:15:00Z",
        departedAt: "2026-11-28T09:00:00Z",
        arrivedAt: null,
        affectedIncidentCount: 0,
      },
    }),
    { nowMs: Date.parse("2026-11-28T09:05:00Z") }
  );
  t.after(() => staleStage4Open.unmount());
  await staleStage4Open.flush();

  const text = staleStage4Open.text();
  assert.equal(text.includes("Nhân viên vận hành đã tiếp nhận"), false);
  assert.ok(text.includes("Chờ nhân viên vận hành tiếp nhận"));
  assert.ok(text.includes("Nhân viên vận hành sẽ tiếp nhận"));
  assert.equal(text.includes("còn khoảng"), false);
  assert.equal(text.includes("Nhân viên đang đến tủ"), false);

  const staleStage5Open = mountIncidentDetailScreen(
    baseDetail({
      status: 0,
      workflowStage: 5,
      requiresSiteVisit: true,
      acknowledgedAt: null,
      actions: [],
      activeDispatch: {
        id: "disp-1",
        status: 2,
        operatorUserId: null,
        operatorName: null,
        estimatedMinutes: null,
        estimatedArrivalAt: null,
        departedAt: "2026-11-28T09:00:00Z",
        arrivedAt: "2026-11-28T09:10:00Z",
        affectedIncidentCount: 0,
      },
    })
  );
  t.after(() => staleStage5Open.unmount());
  await staleStage5Open.flush();
  const stage5Text = staleStage5Open.text();
  assert.equal(stage5Text.includes("Nhân viên vận hành đã tiếp nhận"), false);
  assert.equal(stage5Text.includes("Nhân viên đã có mặt tại tủ"), false);
  assert.ok(stage5Text.includes("Chờ nhân viên vận hành tiếp nhận"));

  // When genuinely acknowledged (status=1, acknowledgedAt set), milestone and countdown still appear
  const validEnRoute = mountIncidentDetailScreen(
    baseDetail({
      status: 1,
      workflowStage: 4,
      requiresSiteVisit: true,
      acknowledgedAt: "2026-11-28T09:02:00Z",
      actions: [],
      activeDispatch: {
        id: "disp-1",
        status: 1,
        operatorUserId: null,
        operatorName: null,
        estimatedMinutes: 15,
        estimatedArrivalAt: "2026-11-28T09:15:00Z",
        departedAt: "2026-11-28T09:00:00Z",
        arrivedAt: null,
        affectedIncidentCount: 0,
      },
    }),
    { nowMs: Date.parse("2026-11-28T09:05:00Z") }
  );
  t.after(() => validEnRoute.unmount());
  await validEnRoute.flush();

  const validText = validEnRoute.text();
  assert.ok(validText.includes("Nhân viên vận hành đã tiếp nhận"));
  assert.ok(validText.includes("còn khoảng 10 phút"));
});

test("reopened ticket with new Queued, EnRoute, and OnSite dispatches ignores prior trip actions while keeping history", async (t) => {
  const priorActions = [
    { id: "a0", actionByUserId: "u", actionByName: "Hệ thống", actionType: "Created", fromStatus: null, toStatus: 0, notes: "Tạo báo cáo", createdAt: "2026-11-28T08:55:00Z" },
    { id: "a1", actionByUserId: "u", actionByName: "Hệ thống", actionType: "StatusChanged", fromStatus: 0, toStatus: 1, notes: "Tiếp nhận lần 1", createdAt: "2026-11-28T08:58:00Z" },
    { id: "a2", actionByUserId: "u", actionByName: "Hệ thống", actionType: "OperatorEnRoute", fromStatus: null, toStatus: null, notes: "Đi chuyến 1", createdAt: "2026-11-28T09:00:00Z" },
    { id: "a3", actionByUserId: "u", actionByName: "Hệ thống", actionType: "OperatorOnSite", fromStatus: null, toStatus: null, notes: "Tới chuyến 1", createdAt: "2026-11-28T09:10:00Z" },
    { id: "a4", actionByUserId: "u", actionByName: "Hệ thống", actionType: "StatusChanged", fromStatus: 1, toStatus: 3, notes: "Chuyển cấp", createdAt: "2026-11-28T09:15:00Z" },
    { id: "a5", actionByUserId: "u", actionByName: "Hệ thống", actionType: "StatusChanged", fromStatus: 3, toStatus: 1, notes: "Mở lại xử lý", createdAt: "2026-11-28T09:30:00Z" },
  ];

  // 1. New Queued trip after reopen MUST NOT mark EnRoute or OnSite done from trip #1
  const queued2 = mountIncidentDetailScreen(
    baseDetail({
      status: 1,
      workflowStage: 3,
      requiresSiteVisit: true,
      acknowledgedAt: "2026-11-28T08:58:00Z",
      activeDispatch: {
        id: "disp-2",
        status: 0,
        operatorUserId: null,
        operatorName: null,
        estimatedMinutes: null,
        estimatedArrivalAt: null,
        departedAt: null,
        arrivedAt: null,
        affectedIncidentCount: 0,
      },
      actions: priorActions,
    })
  );
  t.after(() => queued2.unmount());
  await queued2.flush();
  const q2Text = queued2.text();
  const q2Progress = queued2.progressText();
  assert.ok(q2Progress.includes("Chờ nhân viên xuất phát đến tủ"));
  assert.equal(q2Progress.includes("Nhân viên đang đến tủ"), false);
  assert.equal(q2Progress.includes("Ghi nhận lúc"), false);
  assert.equal(q2Progress.includes("Đã có mặt tại tủ lúc"), false);
  assert.equal(q2Text.includes("Ghi nhận lúc"), false);
  assert.equal(q2Text.includes("Đã có mặt tại tủ lúc"), false);
  // Prior history remains preserved in actions list
  assert.ok(q2Text.includes("Đi chuyến 1"));
  assert.ok(q2Text.includes("Tới chuyến 1"));

  // 2. New EnRoute trip #2 uses new departure time, NOT stale OnSite or old departure
  const enRoute2 = mountIncidentDetailScreen(
    baseDetail({
      status: 1,
      workflowStage: 4,
      requiresSiteVisit: true,
      acknowledgedAt: "2026-11-28T08:58:00Z",
      activeDispatch: {
        id: "disp-2",
        status: 1,
        operatorUserId: null,
        operatorName: null,
        estimatedMinutes: 20,
        estimatedArrivalAt: "2026-11-28T10:20:00Z",
        departedAt: "2026-11-28T10:00:00Z",
        arrivedAt: null,
        affectedIncidentCount: 0,
      },
      actions: [
        ...priorActions,
        { id: "a6", actionByUserId: "u", actionByName: "Hệ thống", actionType: "OperatorEnRoute", fromStatus: null, toStatus: null, notes: "Đi chuyến 2", createdAt: "2026-11-28T10:00:00Z" },
      ],
    }),
    { nowMs: Date.parse("2026-11-28T10:05:00Z") }
  );
  t.after(() => enRoute2.unmount());
  await enRoute2.flush();
  const e2Text = enRoute2.text();
  assert.ok(e2Text.includes("còn khoảng 15 phút"));
  assert.equal(e2Text.includes("Đã có mặt tại tủ lúc"), false);

  // 3. New OnSite trip #2 shows arrived without treating old trip #1 actions as current arrival
  const onSite2 = mountIncidentDetailScreen(
    baseDetail({
      status: 1,
      workflowStage: 5,
      requiresSiteVisit: true,
      acknowledgedAt: "2026-11-28T08:58:00Z",
      activeDispatch: {
        id: "disp-2",
        status: 2,
        operatorUserId: null,
        operatorName: null,
        estimatedMinutes: 20,
        estimatedArrivalAt: "2026-11-28T10:20:00Z",
        departedAt: "2026-11-28T10:00:00Z",
        arrivedAt: "2026-11-28T10:15:00Z",
        affectedIncidentCount: 0,
      },
      actions: [
        ...priorActions,
        { id: "a6", actionByUserId: "u", actionByName: "Hệ thống", actionType: "OperatorEnRoute", fromStatus: null, toStatus: null, notes: "Đi chuyến 2", createdAt: "2026-11-28T10:00:00Z" },
        { id: "a7", actionByUserId: "u", actionByName: "Hệ thống", actionType: "OperatorOnSite", fromStatus: null, toStatus: null, notes: "Tới chuyến 2", createdAt: "2026-11-28T10:15:00Z" },
      ],
    })
  );
  t.after(() => onSite2.unmount());
  await onSite2.flush();
  const o2Text = onSite2.text();
  assert.ok(o2Text.includes("Nhân viên đã có mặt tại tủ"));
  assert.ok(o2Text.includes("Tới chuyến 2"));
});

test("post-maintenance queue and direct OnSite merge never leak prior trip milestones in progress steps", async (t) => {
  const formatHm = (iso) =>
    new Date(iso).toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
    });

  const priorDepartIso = "2026-11-28T09:37:00Z";
  const priorArriveIso = "2026-11-28T09:42:00Z";
  const newArriveIso = "2026-11-28T11:10:00Z";
  const priorDepartHm = formatHm(priorDepartIso);
  const priorArriveHm = formatHm(priorArriveIso);
  const newArriveHm = formatHm(newArriveIso);

  const postMaintActions = [
    { id: "pm-1", actionByUserId: "u", actionByName: "Hệ thống", actionType: "OperatorEnRoute", fromStatus: null, toStatus: null, notes: "Đi chuyến bảo trì trước", createdAt: priorDepartIso },
    { id: "pm-2", actionByUserId: "u", actionByName: "Hệ thống", actionType: "OperatorOnSite", fromStatus: null, toStatus: null, notes: "Có mặt chuyến trước", createdAt: priorArriveIso },
    { id: "pm-3", actionByUserId: "u", actionByName: "Hệ thống", actionType: "MaintenanceCreated", fromStatus: null, toStatus: null, notes: "Tạo bảo trì", createdAt: "2026-11-28T09:45:00Z" },
    { id: "pm-4", actionByUserId: "u", actionByName: "Hệ thống", actionType: "MaintenanceClosed", fromStatus: null, toStatus: null, notes: "Đóng bảo trì", createdAt: "2026-11-28T10:50:00Z" },
  ];

  // 1. Ticket returns to QueuedForSiteVisit (workflowStage: 3, activeDispatch: null) after closing maintenance
  const queuedAfterMaint = mountIncidentDetailScreen(
    baseDetail({
      status: 1,
      workflowStage: 3,
      requiresSiteVisit: true,
      acknowledgedAt: "2026-11-28T09:30:00Z",
      activeDispatch: null,
      actions: postMaintActions,
    })
  );
  t.after(() => queuedAfterMaint.unmount());
  await queuedAfterMaint.flush();
  const qProgress = queuedAfterMaint.progressText();
  const qFull = queuedAfterMaint.text();
  assert.ok(qProgress.includes("Chờ nhân viên xuất phát đến tủ"));
  assert.equal(qProgress.includes("Ghi nhận lúc"), false);
  assert.equal(qProgress.includes("Đã có mặt tại tủ lúc"), false);
  assert.equal(qProgress.includes(priorDepartHm), false);
  assert.equal(qProgress.includes(priorArriveHm), false);
  // Prior trip history remains visible in timeline actions below
  assert.ok(qFull.includes("Đi chuyến bảo trì trước"));
  assert.ok(qFull.includes("Có mặt chuyến trước"));

  // 2. Direct OnSite merge on a new dispatch (departedAt: null, arrivedAt: newArriveIso)
  // never falls back to prior trip's departedAt in progress steps
  const directOnSiteAfterMaint = mountIncidentDetailScreen(
    baseDetail({
      status: 1,
      workflowStage: 5,
      requiresSiteVisit: true,
      acknowledgedAt: "2026-11-28T09:30:00Z",
      activeDispatch: {
        id: "disp-new-onsite",
        status: 2,
        operatorUserId: null,
        operatorName: null,
        estimatedMinutes: null,
        estimatedArrivalAt: null,
        departedAt: null,
        arrivedAt: newArriveIso,
        affectedIncidentCount: 0,
      },
      actions: postMaintActions,
    })
  );
  t.after(() => directOnSiteAfterMaint.unmount());
  await directOnSiteAfterMaint.flush();
  const osProgress = directOnSiteAfterMaint.progressText();
  const osFull = directOnSiteAfterMaint.text();
  assert.ok(osProgress.includes("Đã tiếp nhận trực tiếp tại tủ"));
  assert.ok(osProgress.includes(newArriveHm));
  assert.equal(osProgress.includes("Ghi nhận lúc"), false);
  assert.equal(osProgress.includes(priorDepartHm), false);
  assert.equal(osProgress.includes(priorArriveHm), false);
  assert.ok(osFull.includes("Đi chuyến bảo trì trước"));
});

test("resolved ticket after post-maintenance direct OnSite shows only 18:10 arrival in progress and preserves full history", async (t) => {
  const formatHm = (iso) =>
    new Date(iso).toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
    });

  const priorDepartIso = "2026-11-28T09:37:00Z";
  const priorArriveIso = "2026-11-28T09:42:00Z";
  const maintCreatedIso = "2026-11-28T09:45:00Z";
  const maintClosedIso = "2026-11-28T10:50:00Z";
  const newArriveIso = "2026-11-28T11:10:00Z";
  const resolvedIso = "2026-11-28T11:15:00Z";

  const priorDepartHm = formatHm(priorDepartIso);
  const priorArriveHm = formatHm(priorArriveIso);
  const newArriveHm = formatHm(newArriveIso);

  const buildResolvedActions = ({ includeMaintClosed }) => [
    { id: "r6-0", actionByUserId: "u", actionByName: "Hệ thống", actionType: "Created", fromStatus: null, toStatus: 0, notes: "Tạo", createdAt: "2026-11-28T09:30:00Z" },
    { id: "r6-1", actionByUserId: "u", actionByName: "Hệ thống", actionType: "StatusChanged", fromStatus: 0, toStatus: 1, notes: "Tiếp nhận", createdAt: "2026-11-28T09:32:00Z" },
    { id: "r6-2", actionByUserId: "u", actionByName: "Hệ thống", actionType: "OperatorEnRoute", fromStatus: null, toStatus: null, notes: "Đi chuyến cũ", createdAt: priorDepartIso },
    { id: "r6-3", actionByUserId: "u", actionByName: "Hệ thống", actionType: "OperatorOnSite", fromStatus: null, toStatus: null, notes: "Tới chuyến cũ", createdAt: priorArriveIso },
    { id: "r6-4", actionByUserId: "u", actionByName: "Hệ thống", actionType: "MaintenanceCreated", fromStatus: null, toStatus: null, notes: "Tạo phiếu bảo trì", createdAt: maintCreatedIso },
    ...(includeMaintClosed
      ? [{ id: "r6-5", actionByUserId: "u", actionByName: "Hệ thống", actionType: "MaintenanceClosed", fromStatus: null, toStatus: null, notes: "Đã hoàn tất bước bảo trì kỹ thuật.", createdAt: maintClosedIso }]
      : []),
    { id: "r6-6", actionByUserId: "u", actionByName: "Hệ thống", actionType: "DispatchSyncedOnSite", fromStatus: null, toStatus: null, notes: "Ghép thẳng OnSite", createdAt: newArriveIso },
    { id: "r6-7", actionByUserId: "u", actionByName: "Hệ thống", actionType: "StatusChanged", fromStatus: 1, toStatus: 2, notes: "Đã xử lý xong", createdAt: resolvedIso },
  ];

  for (const includeMaintClosed of [true, false]) {
    const resolvedScreen = mountIncidentDetailScreen(
      baseDetail({
        status: 2,
        workflowStage: 8,
        requiresSiteVisit: true,
        acknowledgedAt: "2026-11-28T09:32:00Z",
        resolvedAt: resolvedIso,
        resolutionSummary: "Đã xử lý xong",
        activeDispatch: null,
        actions: buildResolvedActions({ includeMaintClosed }),
      })
    );
    t.after(() => resolvedScreen.unmount());
    await resolvedScreen.flush();

    const progress = resolvedScreen.progressText();
    const full = resolvedScreen.text();

    assert.ok(progress.includes("Đã tiếp nhận trực tiếp tại tủ"));
    assert.ok(progress.includes(newArriveHm));
    assert.ok(progress.includes("Đã giải quyết"));
    assert.equal(progress.includes("Nhân viên đang đến tủ"), false);
    assert.equal(progress.includes("Ghi nhận lúc"), false);
    assert.equal(progress.includes(priorDepartHm), false);
    assert.equal(progress.includes(priorArriveHm), false);

    // Full history list preserves prior trip timestamps and public labels
    assert.ok(full.includes("Đi chuyến cũ"));
    assert.ok(full.includes("Tới chuyến cũ"));
    assert.ok(full.includes(priorDepartHm));
    assert.ok(full.includes(priorArriveHm));
    if (includeMaintClosed) {
      assert.ok(full.includes("Đã hoàn tất bảo trì"));
    }
  }
});

test("INC-49E1618A separates Created, Acknowledged, and Scheduled timestamps in chronological order and legacy missing schedule omits guessed time", async (t) => {
  const formatShort = (iso) =>
    new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));

  const createdIso = "2026-11-30T14:40:33Z";
  const ackIso = "2026-11-30T14:41:26Z";
  const scheduleIso = "2026-11-30T15:26:15Z";
  const assignIso = "2026-11-30T15:40:00Z";
  const createdLabel = formatShort(createdIso);
  const ackLabel = formatShort(ackIso);
  const scheduleLabel = formatShort(scheduleIso);
  const assignLabel = formatShort(assignIso);

  const separated = mountIncidentDetailScreen(
    baseDetail({
      referenceCode: "INC-49E1618A",
      status: 1,
      workflowStage: 3,
      requiresSiteVisit: true,
      createdAt: createdIso,
      acknowledgedAt: ackIso,
      activeDispatch: {
        id: "disp-49e",
        status: 0,
        operatorUserId: null,
        operatorName: null,
        estimatedMinutes: null,
        estimatedArrivalAt: null,
        departedAt: null,
        arrivedAt: null,
        affectedIncidentCount: 0,
      },
      actions: [
        { id: "c1", actionByUserId: "sys", actionByName: "Hệ thống", actionType: "Created", fromStatus: null, toStatus: 0, notes: "Hệ thống đã nhận báo cáo.", createdAt: createdIso },
        { id: "c2", actionByUserId: "sys", actionByName: "Hệ thống", actionType: "StatusChanged", fromStatus: 0, toStatus: 1, notes: "Nhân viên vận hành đã tiếp nhận và đang kiểm tra sự cố.", createdAt: ackIso },
        { id: "c3", actionByUserId: "sys", actionByName: "Hệ thống", actionType: "SiteVisitRequested", fromStatus: null, toStatus: null, notes: "Sự cố đã được xếp lịch hỗ trợ kiểm tra trực tiếp tại tủ.", createdAt: scheduleIso },
        { id: "c4", actionByUserId: "op1", actionByName: "Điều phối", actionType: "DispatchAssigned", fromStatus: null, toStatus: null, notes: "Đã phân công nhân viên đến tủ.", createdAt: assignIso },
      ],
    })
  );
  t.after(() => separated.unmount());
  await separated.flush();

  const fullText = separated.text().replace(/\s+/g, " ");
  const progress = separated.progressText().replace(/\s+/g, " ");

  // Status + Next step directly under referenceCode
  const refIdx = fullText.indexOf("Mã theo dõi: INC-49E1618A");
  const statusIdx = fullText.indexOf("Đã xếp lịch kiểm tra tại tủ", refIdx);
  const nextIdx = fullText.indexOf("Chờ nhân viên xuất phát đến tủ", statusIdx);
  assert.ok(refIdx >= 0 && statusIdx > refIdx && nextIdx > statusIdx);
  assert.equal(fullText.includes("Dự kiến đến lúc"), false);
  assert.equal(fullText.includes("Chưa có giờ đến dự kiến"), false);

  // Separate timestamps in chronological order: Created (21:40) -> Acknowledged (21:41) -> Scheduled (22:26), NOT 22:40
  const stepCreatedIdx = progress.indexOf(`Hệ thống đã nhận báo cáo ${createdLabel}`);
  const stepAckIdx = progress.indexOf(`Nhân viên vận hành đã tiếp nhận Tiếp nhận lúc ${ackLabel}`);
  const stepScheduleIdx = progress.indexOf(`Đã xếp lịch kiểm tra tại tủ Xếp lịch lúc ${scheduleLabel}`);
  assert.ok(stepCreatedIdx >= 0, `Expected created step with ${createdLabel} in: ${progress}`);
  assert.ok(stepAckIdx > stepCreatedIdx, `Expected ack step (${ackLabel}) after created in: ${progress}`);
  assert.ok(stepScheduleIdx > stepAckIdx, `Expected scheduled step (${scheduleLabel}) after ack in: ${progress}`);
  // Scheduled step must NOT reuse createdAt (21:40) or DispatchAssigned (22:40)
  assert.equal(progress.includes(`Xếp lịch lúc ${createdLabel}`), false);
  assert.equal(progress.includes(`Xếp lịch lúc ${assignLabel}`), false);
  // Assignment remains visible in full activity log
  assert.ok(fullText.includes("Đã phân công nhân viên đến tủ"));

  // Legacy data missing SiteVisitRequested/SiteVisitAutoQueued: leaves schedule time blank while preserving DispatchAssigned/Synced in log
  const legacy = mountIncidentDetailScreen(
    baseDetail({
      referenceCode: "INC-LEGACY",
      status: 1,
      workflowStage: 3,
      requiresSiteVisit: true,
      createdAt: createdIso,
      acknowledgedAt: ackIso,
      activeDispatch: null,
      actions: [
        { id: "l1", actionByUserId: "sys", actionByName: "Hệ thống", actionType: "Created", fromStatus: null, toStatus: 0, notes: "Hệ thống đã nhận báo cáo.", createdAt: createdIso },
        { id: "l2", actionByUserId: "sys", actionByName: "Hệ thống", actionType: "StatusChanged", fromStatus: 0, toStatus: 1, notes: "Nhân viên vận hành đã tiếp nhận.", createdAt: ackIso },
        { id: "l3", actionByUserId: "op1", actionByName: "Điều phối", actionType: "DispatchAssigned", fromStatus: null, toStatus: null, notes: "Đã phân công nhân viên đến tủ.", createdAt: assignIso },
        { id: "l4", actionByUserId: "op1", actionByName: "Điều phối", actionType: "DispatchSynced", fromStatus: null, toStatus: null, notes: "Đã ghép vào chuyến hỗ trợ hiện có.", createdAt: assignIso },
      ],
    })
  );
  t.after(() => legacy.unmount());
  await legacy.flush();
  const legacyProgress = legacy.progressText().replace(/\s+/g, " ");
  const legacyFullText = legacy.text().replace(/\s+/g, " ");
  assert.ok(legacyProgress.includes(`Hệ thống đã nhận báo cáo ${createdLabel}`));
  assert.ok(legacyProgress.includes("Đã xếp lịch kiểm tra tại tủ"));
  assert.equal(legacyProgress.includes(`Xếp lịch lúc ${createdLabel}`), false);
  assert.equal(legacyProgress.includes(`Xếp lịch lúc ${assignLabel}`), false);
  assert.equal(legacyProgress.includes("Xếp lịch lúc"), false);
  assert.ok(legacyFullText.includes("Đã phân công nhân viên đến tủ"));
  assert.ok(legacyFullText.includes("Đã ghép vào chuyến hỗ trợ hiện có"));
});

test("submitted open ticket and en-route without ETA render required status/next-step copy", async (t) => {
  const submitted = mountIncidentDetailScreen(
    baseDetail({
      referenceCode: "INC-OPEN1",
      status: 0,
      workflowStage: 0,
      acknowledgedAt: null,
      requiresSiteVisit: false,
      activeDispatch: null,
      actions: [
        { id: "o1", actionByUserId: "sys", actionByName: "Hệ thống", actionType: "Created", fromStatus: null, toStatus: 0, notes: "Hệ thống đã nhận báo cáo.", createdAt: "2026-11-30T17:30:00Z" },
      ],
    })
  );
  t.after(() => submitted.unmount());
  await submitted.flush();
  const subText = submitted.text();
  assert.ok(subText.includes("Đã gửi báo cáo"));
  assert.ok(subText.includes("Nhân viên vận hành sẽ tiếp nhận"));
  assert.ok(subText.includes("Hệ thống đã nhận báo cáo"));
  assert.equal(subText.includes("Nhân viên vận hành đã tiếp nhận"), false);
  assert.equal(subText.includes("Chưa có giờ đến dự kiến"), false);

  const enRouteNoEta = mountIncidentDetailScreen(
    baseDetail({
      referenceCode: "INC-NOETA2",
      status: 1,
      workflowStage: 4,
      requiresSiteVisit: true,
      acknowledgedAt: "2026-11-30T17:32:00Z",
      activeDispatch: {
        id: "disp-noeta",
        status: 1,
        operatorUserId: null,
        operatorName: null,
        estimatedMinutes: null,
        estimatedArrivalAt: null,
        departedAt: "2026-11-30T17:35:00Z",
        arrivedAt: null,
        affectedIncidentCount: 0,
      },
      actions: [],
    })
  );
  t.after(() => enRouteNoEta.unmount());
  await enRouteNoEta.flush();
  const etaText = enRouteNoEta.text();
  assert.ok(etaText.includes("Nhân viên đang đến tủ"));
  assert.ok(etaText.includes("Nhân viên kiểm tra tại tủ"));
  assert.ok(etaText.includes("Chưa có giờ đến dự kiến"));
});

test("resident new incident chips expose radio semantics and exclusive checked/selected state", async (t) => {
  const slots = [];
  const effects = [];
  let cursor = 0;
  let tree = null;
  let queued = false;
  let mounted = true;
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const schedule = () => {
    if (!mounted || queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (mounted) render();
    });
  };
  const react = {
    useState(initial) {
      const i = cursor++;
      slots[i] ??= { value: typeof initial === "function" ? initial() : initial };
      return [slots[i].value, (next) => {
        const val = typeof next === "function" ? next(slots[i].value) : next;
        if (!Object.is(val, slots[i].value)) { slots[i].value = val; schedule(); }
      }];
    },
    useRef(initial) { const i = cursor++; slots[i] ??= { current: initial }; return slots[i]; },
    useEffect(fn, deps) {
      const i = cursor++;
      if (same(slots[i]?.deps, deps)) return;
      const prev = slots[i];
      const slot = { deps };
      slots[i] = slot;
      effects.push(() => { prev?.cleanup?.(); slot.cleanup = fn(); });
    },
  };
  const component = (name) => Object.assign(() => {}, { displayName: name });
  const tag = (type, props) => (typeof type === "function" && !type.displayName ? type(props || {}) : { type, props: props || {} });
  const mod = { exports: {} };
  vm.runInNewContext(
    ts.transpileModule(readFileSync(path.join(__dirname, "../src/app/(resident)/incidents/new.tsx"), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    {
      module: mod,
      exports: mod.exports,
      require: (id) => {
        if (id === "react") return react;
        if (id === "react/jsx-runtime") return { jsx: tag, jsxs: tag, Fragment: "Fragment" };
        if (id === "expo-image-picker") return {};
        if (id === "expo-router") return { router: { replace: () => {} }, useLocalSearchParams: () => ({}) };
        if (id === "react-native") return { Linking: {}, ScrollView: component("ScrollView"), View: component("View") };
        if (id === "heroui-native") {
          return {
            Button: Object.assign(component("Button"), { Label: component("Button.Label") }),
            Card: Object.assign(component("Card"), { Body: component("Card.Body") }),
            Chip: component("Chip"),
            Label: component("Label"),
            Spinner: component("Spinner"),
            TextArea: component("TextArea"),
            TextField: component("TextField"),
            Typography: { Paragraph: component("Paragraph") },
          };
        }
        if (id === "@/components/ui/resident-form") return { ResidentForm: component("ResidentForm") };
        if (id === "@/components/ui/parcel-image") return { ParcelImage: component("ParcelImage") };
        if (id === "@/components/ui/themed-safe-area-view") return { SafeAreaView: component("SafeAreaView") };
        if (id === "@/components/icons/gravity-icon") return { GravityIcon: component("GravityIcon") };
        if (id === "@/components/ui/resident-ui") return { ScreenHeader: component("ScreenHeader") };
        if (id === "@/features/delivery-requests/api") return { deliveryRequestApi: { getProfile: async () => ({ registeredLockerId: "lkr-1" }) } };
        if (id === "@/features/incidents/api") return { incidentApi: { create: async () => ({ id: "inc-1" }) } };
        if (id === "@/features/returns/api") return { returnApi: { uploadImage: async () => "" } };
        throw new Error(`Unexpected import ${id}`);
      },
    }
  );
  function render() { cursor = 0; tree = mod.exports.default(); while (effects.length) effects.shift()(); }
  function collect(val, acc = []) {
    if (Array.isArray(val)) val.forEach((c) => collect(c, acc));
    else if (val && typeof val === "object") { acc.push(val); collect(val.props?.children, acc); }
    return acc;
  }
  render();
  t.after(() => { mounted = false; slots.forEach((s) => s?.cleanup?.()); });
  for (let i = 0; i < 6; i++) await Promise.resolve();

  const allNodes = () => collect(tree);
  const radioGroup = allNodes().find((n) => n.props?.accessibilityRole === "radiogroup");
  assert.equal(radioGroup?.props?.accessibilityLabel, "Loại vấn đề bạn đang gặp");

  const getChips = () => allNodes().filter((n) => n.type?.displayName === "Button" && n.props?.accessibilityRole === "radio");
  let chips = getChips();
  assert.equal(chips.length, 7);
  const initialDefault = chips.find((c) => c.props.accessibilityLabel === "Không mở được ngăn");
  assert.equal(initialDefault?.props.accessibilityState?.checked, true);
  assert.equal(initialDefault?.props.accessibilityState?.selected, true);
  assert.equal(chips.filter((c) => c.props.accessibilityState?.checked).length, 1);

  chips.find((c) => c.props.accessibilityLabel === "Vấn đề khác").props.onPress();
  for (let i = 0; i < 6; i++) await Promise.resolve();

  chips = getChips();
  const afterOther = chips.find((c) => c.props.accessibilityLabel === "Vấn đề khác");
  const afterDefault = chips.find((c) => c.props.accessibilityLabel === "Không mở được ngăn");
  assert.equal(afterOther?.props.accessibilityState?.checked, true);
  assert.equal(afterOther?.props.accessibilityState?.selected, true);
  assert.equal(afterDefault?.props.accessibilityState?.checked, false);
  assert.equal(afterDefault?.props.accessibilityState?.selected, false);
  assert.equal(chips.filter((c) => c.props.accessibilityState?.checked || c.props.accessibilityState?.selected).length, 1);
});
