export const WEEKDAYS = [
  "星期日",
  "星期一",
  "星期二",
  "星期三",
  "星期四",
  "星期五",
  "星期六",
];

export function parseDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new Error("日期格式应为 YYYY-MM-DD");
  const date = new Date(`${value}T12:00:00Z`);
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value)
    throw new Error("日期不存在");
  if (+value.slice(0, 4) < 2000 || +value.slice(0, 4) > 2100)
    throw new Error("请选择 2000—2100 年内的日期");
  return date;
}

export function addDays(value, offset) {
  const date = parseDate(value);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function createMenu(startDate) {
  return {
    version: 1,
    title: "一周好好吃饭",
    startDate,
    days: Array.from({ length: 7 }, (_, index) => ({
      date: addDays(startDate, index),
      combined: false,
      lunch: [],
      dinner: [],
    })),
  };
}

export function validateMenu(input) {
  if (!input || typeof input !== "object") throw new Error("菜单内容无效");
  parseDate(input.startDate);
  if (
    typeof input.title !== "string" ||
    !input.title.trim() ||
    input.title.length > 30
  )
    throw new Error("标题需要 1—30 个字");
  if (!Array.isArray(input.days) || input.days.length !== 7)
    throw new Error("每份菜单需要连续七天");
  const cleanDishes = (value) => {
    if (
      !Array.isArray(value) ||
      value.length > 8 ||
      value.some((item) => typeof item !== "string" || item.length > 80)
    )
      throw new Error("每顿最多 8 道菜，每道菜最多 80 个字");
    return value.map((item) => item.trim()).filter(Boolean);
  };
  return {
    version: 1,
    title: input.title.trim(),
    startDate: input.startDate,
    days: input.days.map((day, index) => {
      if (!day || day.date !== addDays(input.startDate, index))
        throw new Error("菜单日期必须连续且与开始日期一致");
      if (typeof day.combined !== "boolean") throw new Error("餐次设置无效");
      return {
        date: day.date,
        combined: day.combined,
        lunch: cleanDishes(day.lunch),
        dinner: cleanDishes(day.dinner),
      };
    }),
  };
}

export function dayLabel(date) {
  return WEEKDAYS[parseDate(date).getUTCDay()];
}

export function splitDays(days) {
  const weekend = [];
  const weekdays = [];
  for (const day of days) {
    const weekday = parseDate(day.date).getUTCDay();
    (weekday === 0 || weekday === 6 ? weekend : weekdays).push(day);
  }
  return { weekend, weekdays };
}

export function periodLabel(menu) {
  const end = menu.days[6].date;
  return `${menu.startDate.replace("-", "年").replace("-", "月")}日 — ${end.slice(5).replace("-", "月")}日`;
}
