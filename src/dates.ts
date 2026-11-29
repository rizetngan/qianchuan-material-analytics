import type { DateRange } from './types.js';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function parseConfirmedDateRange(start: string, end: string): DateRange {
  if (!ISO.test(start) || !ISO.test(end)) throw new Error('日期必须使用 YYYY-MM-DD 格式');
  const startDate = new Date(`${start}T00:00:00+08:00`);
  const endDate = new Date(`${end}T00:00:00+08:00`);
  if (Number.isNaN(startDate.valueOf()) || Number.isNaN(endDate.valueOf())) throw new Error('日期无效');
  if (startDate > endDate) throw new Error('开始日期不能晚于结束日期');
  return { start, end, timezone: 'Asia/Shanghai' };
}

export function isWithinRefreshWindow(endDate: string, now = new Date(), refreshDays = 7): boolean {
  const end = new Date(`${endDate}T23:59:59+08:00`);
  const ageMs = now.valueOf() - end.valueOf();
  return ageMs >= 0 && ageMs <= refreshDays * 86_400_000;
}
