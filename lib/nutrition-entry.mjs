// Explicit modes must never silently fall through to a paid or remote estimate.
// Old clients without a mode retain the historical positive-calorie override.
export function readManualCalories(form) {
  const mode = form.get("estimateMode");
  if (mode !== null && mode !== "manual" && mode !== "estimate") {
    throw new Error("请选择手动记录或营养估算。");
  }
  if (mode === "estimate") return null;
  const raw = form.get("calories");
  if (mode === "manual") {
    if (typeof raw !== "string" || !raw.trim()) {
      throw new Error("请填写手动热量；0 千卡也可以，不能留空。");
    }
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0 || value > 100000) {
      throw new Error("手动热量需为 0 至 100000 之间的有效数值。");
    }
    return value;
  }
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.min(100000, value) : null;
}
