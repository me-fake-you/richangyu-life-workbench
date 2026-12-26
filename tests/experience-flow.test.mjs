import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import { readManualCalories } from "../lib/nutrition-entry.mjs";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const source = readFileSync(new URL("../app/life-desk.tsx", import.meta.url), "utf8");
const schedule = source.slice(source.indexOf("function ScheduleModal("), source.indexOf("function RowModal("));
const compile = (text) => ts.transpileModule(text, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React,
} }).outputText;
function nodes(tree) {
  if (!tree || typeof tree !== "object") return [];
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  return [tree, ...nodes(tree.props?.children)];
}
function mountSchedule({ mode = "single", repeat = "不重复", onSubmit = async () => {} } = {}) {
  const values = [], exports = {};
  let cursor = 0;
  const scope = {
    exports, Error, Date, Number, String, Object, FormData: class { constructor(form) { return form; } },
    crypto, Plus: "plus", Trash2: "trash", Modal: "modal",
    React: { createElement: (type, props, ...children) => ({ type, props: { ...props, children } }) },
    useMemo: (callback) => callback(),
    useState(initial) {
      const index = cursor++;
      if (!(index in values)) values[index] = initial === "single" ? mode : typeof initial === "function" ? initial() : initial;
      return [values[index], value => { values[index] = typeof value === "function" ? value(values[index]) : value; }];
    },
    dayKey: date => date.toISOString().slice(0, 10),
    localDateTime: date => date.toISOString().slice(0, 16),
    localDateTimeToIso(value) {
      const date = new Date(String(value));
      if (Number.isNaN(date.getTime())) throw new Error("请填写有效的时间。");
      return date.toISOString();
    },
    scheduleCategories: ["学习"], repeatRules: ["不重复", "每周", "自定义"],
  };
  vm.runInNewContext(compile("export " + schedule), scope);
  const props = { onClose() {}, onSubmit, ...(repeat === "不重复" ? {} : {
    initialSchedule: { title: "fixture", startAt: "2026-11-03T09:00:00Z", endAt: "2026-11-03T10:00:00Z", repeatRule: repeat },
  }) };
  const render = () => { cursor = 0; return exports.ScheduleModal(props); };
  return { render, form: () => nodes(render()).find(node => node.type === "form") };
}
function scheduleForm(fields = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries({ title: "体验 fixture", startAt: "2026-11-03T09:00", endAt: "2026-11-03T10:00", ...fields })) form.set(key, value);
  return form;
}
const submit = (fixture, form) => fixture.form().props.onSubmit({ preventDefault() {}, currentTarget: form });
const errorText = fixture => nodes(fixture.render()).find(node => node.props?.role === "alert")?.props.children.join("");

test("Invalid schedule window is shown inline without submission or an unhandled rejection", async () => {
  let calls = 0;
  const fixture = mountSchedule({ onSubmit: async () => { calls++; } });
  await submit(fixture, scheduleForm({ endAt: "2026-11-03T08:00" }));
  assert.equal(calls, 0);
  assert.match(errorText(fixture), /结束时间必须晚于开始时间/);
  const footer = nodes(fixture.render()).find(node => node.props?.className?.includes("flow-form-actions"));
  assert.ok(footer);
  assert.ok(nodes(footer).some(node => node.props?.role === "alert"), "The error must live inside the sticky save area");
  const button = nodes(fixture.render()).find(node => node.type === "button" && node.props?.className === "primary-button");
  assert.equal(button.props.disabled, false);
});
test("Blank schedule titles and empty batch rows show useful errors", async () => {
  const single = mountSchedule();
  await submit(single, scheduleForm({ title: "   " }));
  assert.match(errorText(single), /填写安排的标题/);
  const batch = mountSchedule({ mode: "batch" });
  await submit(batch, new FormData());
  assert.match(errorText(batch), /至少填写一项安排/);
  const footer = nodes(batch.render()).find(node => node.props?.className?.includes("flow-form-actions"));
  assert.ok(nodes(footer).some(node => node.props?.role === "alert"));
});
test("Schedule save failures retain an inline error, and a subsequent valid retry clears it", async () => {
  let calls = 0;
  const fixture = mountSchedule({ onSubmit: async () => { if (++calls === 1) throw new Error("fixture offline"); } });
  await submit(fixture, scheduleForm());
  assert.equal(errorText(fixture), "fixture offline");
  await submit(fixture, scheduleForm());
  assert.equal(errorText(fixture), undefined);
  assert.equal(calls, 2);
});
test("Recurrence-only fields are displayed only for the selected recurrence mode", () => {
  const names = fixture => nodes(fixture.render()).map(node => node.props?.name);
  assert.equal(names(mountSchedule()).includes("repeatUntil"), false);
  assert.equal(names(mountSchedule()).includes("customInterval"), false);
  assert.equal(names(mountSchedule({ repeat: "每周" })).includes("repeatUntil"), true);
  assert.equal(names(mountSchedule({ repeat: "每周" })).includes("customInterval"), false);
  assert.equal(names(mountSchedule({ repeat: "自定义" })).includes("customInterval"), true);
});

test("Explicit manual nutrition accepts zero, rejects empty/invalid input and preserves old positive overrides", () => {
  const form = new FormData(); form.set("estimateMode", "manual");
  assert.throws(() => readManualCalories(form), /不能留空/);
  for (const invalid of [" ", "NaN", "Infinity", "-1", "100001"]) {
    form.set("calories", invalid); assert.throws(() => readManualCalories(form));
  }
  form.set("calories", "0"); assert.equal(readManualCalories(form), 0);
  form.set("calories", "0.5"); assert.equal(readManualCalories(form), 0.5);
  form.delete("estimateMode"); form.set("calories", "120"); assert.equal(readManualCalories(form), 120);
  form.set("estimateMode", "estimate"); assert.equal(readManualCalories(form), null);
  form.set("estimateMode", "unknown"); assert.throws(() => readManualCalories(form));
});

const nutritionSource = compile(readFileSync(new URL("../app/api/nutrition/route.ts", import.meta.url), "utf8"));
function nutritionRoute() {
  const exports = {}, calls = { vision: 0, writes: 0 };
  const estimate = { provider: "local", source: "text", summary: "fixture", confidence: 0.5, calories: 10, proteinG: 0, carbsG: 0, fatG: 0, items: [] };
  const DB = {
    prepare() { return { bind() { return this; }, async run() { calls.writes++; }, async first() { return null; }, async all() { return { results: [] }; } }; },
    async batch(statements) { calls.writes += statements.length; return statements.map(() => ({ results: [] })); },
  };
  vm.runInNewContext(nutritionSource, { exports, Response, Request, File, Date, Error, Number, String, JSON, Map, Array, Promise, crypto,
    require(name) {
      if (name.includes("nutrition-entry")) return { readManualCalories };
      if (name.includes("advanced-store")) return { ensureAdvancedSchema: async () => {} };
      if (name.includes("life-store")) return { getLifeBindings: () => ({ DB, MEDIA: { put: async () => {} } }) };
      if (name.includes("ai-provider")) return {
        estimateMealFromDescription: () => ({ ...estimate }),
        analyzeMealWithVision: async () => { calls.vision++; return { ...estimate, source: "vision", provider: "fixture" }; },
      };
      throw new Error("Unexpected import " + name);
    },
  });
  return { ...exports, calls };
}
function mealForm(mode, calories) {
  const form = new FormData();
  if (mode !== undefined) form.set("estimateMode", mode);
  if (calories !== undefined) form.set("calories", calories);
  form.set("note", "Disposable fixture only");
  form.set("photo", new Blob([new Uint8Array([255, 216, 255, 217])], { type: "image/jpeg" }), "fixture.jpg");
  return new Request("https://example.com/api/nutrition", { method: "POST", body: form });
}
test("Manual zero with a photo records manual zero without calling image AI", async () => {
  const route = nutritionRoute(), response = await route.POST(mealForm("manual", "0"));
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.estimate.calories, 0); assert.equal(body.estimate.source, "manual");
  assert.equal(route.calls.vision, 0);
});
test("Invalid manual form never calls image AI or writes a meal", async () => {
  const route = nutritionRoute(), response = await route.POST(mealForm("manual"));
  assert.equal(response.status, 422); assert.equal(route.calls.vision, 0); assert.equal(route.calls.writes, 0);
});
test("Explicit estimate mode and legacy positive override retain their intended paths", async () => {
  const estimate = nutritionRoute();
  assert.equal((await estimate.POST(mealForm("estimate", "120"))).status, 201);
  assert.equal(estimate.calls.vision, 1);
  const legacy = nutritionRoute();
  assert.equal((await legacy.POST(mealForm(undefined, "120"))).status, 201);
  assert.equal(legacy.calls.vision, 0);
});
