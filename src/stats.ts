import type { Book } from "./books";
import type { PluginSettings } from "./config";
import type { PomRow } from "./history";
import { addDays, dateKey, keyToDate, monthKey, weekStartOf } from "./utils";

export type Tab = "log" | "stats" | "books" | "streak" | "timer";

export interface Totals {
	poms: number;
	pages: number;
	minutes: number;
}

export interface DayInfo {
	poms: number;
	pages: number;
	minutes: number;
}

export interface StreakInfo {
	current: number; // زنجیره‌ی فعلی (روز مطالعه)
	record: number; // رکورد استمرار
	recordEnd: string | null; // تاریخ پایان رکورد (YYYY-MM-DD)
	cups: number; // تعداد کاپ‌های گرفته‌شده
	todayDone: boolean; // آیا امروز شرط حداقل پومودورو برقرار است؟
}

export interface Stats {
	day: Totals; // روز انتخاب‌شده
	week: Totals; // هفته‌ی روز انتخاب‌شده
	month: Totals; // ماه روز انتخاب‌شده
	total: Totals;
	days: Map<string, DayInfo>;
	streak: StreakInfo;
}

export interface Snapshot {
	rows: PomRow[];
	stats: Stats;
	refKey: string;
}

export const pagesOf = (r: PomRow): number => (r.from != null && r.to != null && r.to > r.from ? r.to - r.from : 0);

/** مدت واقعی یک ثبت؛ اگر ثبت قدیمی مدت نداشته باشد، مدت پیش‌فرض پومودورو */
export const minutesOf = (r: PomRow, s: Pick<PluginSettings, "pomMinutes">): number => r.dur ?? s.pomMinutes;

export const dayIndex = (key: string): number => {
	const [y, m, d] = key.split("-").map(Number);
	return Math.round(Date.UTC(y, m - 1, d) / 86400000);
};

const zero = (): Totals => ({ poms: 0, pages: 0, minutes: 0 });

/** سطح شدت (۰ تا ۴) برای رنگ‌آمیزی نقشه‌ی گرمایی نسبت به هدف روزانه */
export function levelOf(poms: number, goal: number): number {
	if (poms <= 0) return 0;
	return Math.min(4, Math.max(1, Math.ceil((poms / Math.max(1, goal)) * 4)));
}

/** تجمیع ثبت‌ها به‌ازای هر روز */
export function groupByDay(rows: PomRow[], s: Pick<PluginSettings, "pomMinutes">): Map<string, DayInfo> {
	const days = new Map<string, DayInfo>();
	for (const r of rows) {
		const d = days.get(r.key) ?? { poms: 0, pages: 0, minutes: 0 };
		d.poms++;
		d.pages += pagesOf(r);
		d.minutes += minutesOf(r, s);
		days.set(r.key, d);
	}
	return days;
}

/** زنجیره‌ی استمرار؛ روزهای استراحت (restDays) زنجیره را نمی‌شکنند */
export function computeStreak(days: Map<string, DayInfo>, s: PluginSettings, todayKey: string): StreakInfo {
	const cupEvery = Math.max(1, s.cupEveryDays);
	const rest = new Set(s.restDays);
	const isRest = (ix: number) => rest.has(new Date(ix * 86400000).getUTCDay());
	/** آیا همه‌ی روزهای بین a و b (بدون خود آن‌ها) استراحت‌اند؟ */
	const bridged = (a: number, b: number) => {
		for (let x = a + 1; x < b; x++) if (!isRest(x)) return false;
		return true;
	};

	const keys = [...days.entries()]
		.filter(([, v]) => v.poms >= s.streakMinPoms)
		.map(([k]) => k)
		.sort();

	let record = 0;
	let recordEnd: string | null = null;
	let cups = 0;
	let runLen = 0;
	let prevIdx = -1e9;
	let lastLen = 0;
	let lastEndIdx = -1e9;
	for (const key of keys) {
		const ix = dayIndex(key);
		runLen = prevIdx > -1e8 && bridged(prevIdx, ix) ? runLen + 1 : 1;
		prevIdx = ix;
		if (runLen % cupEvery === 0) cups++;
		if (runLen >= record) {
			record = runLen;
			recordEnd = key;
		}
		lastLen = runLen;
		lastEndIdx = ix;
	}
	// تا پایان امروز زنجیره نشکسته است؛ روزهای استراحتِ بین آخرین مطالعه و امروز هم آن را نمی‌شکنند
	const todayIdx = dayIndex(todayKey);
	const alive = lastEndIdx > -1e8 && (lastEndIdx >= todayIdx || bridged(lastEndIdx, todayIdx));
	const current = alive ? lastLen : 0;
	const todayDone = (days.get(todayKey)?.poms ?? 0) >= s.streakMinPoms;
	return { current, record, recordEnd, cups, todayDone };
}

/**
 * گزارش روز/هفته/ماه (نسبت به روز مرجع ref) و کل، به‌همراه زنجیره‌ی استمرار (نسبت به now).
 */
export function computeStats(rows: PomRow[], s: PluginSettings, ref: Date, now: Date): Stats {
	const days = groupByDay(rows, s);

	const refKey = dateKey(ref);
	const weekKey = dateKey(weekStartOf(ref, s.weekStart));
	const monthRef = monthKey(ref, s.useJalali);
	const day = zero();
	const week = zero();
	const month = zero();
	const total = zero();
	const add = (t: Totals, v: DayInfo) => {
		t.poms += v.poms;
		t.pages += v.pages;
		t.minutes += v.minutes;
	};
	for (const [key, v] of days) {
		add(total, v);
		if (key === refKey) add(day, v);
		const d = keyToDate(key);
		if (dateKey(weekStartOf(d, s.weekStart)) === weekKey) add(week, v);
		if (monthKey(d, s.useJalali) === monthRef) add(month, v);
	}

	return { day, week, month, total, days, streak: computeStreak(days, s, dateKey(now)) };
}

// ======================= روند و ساعت‌ها =======================

export interface TrendPoint {
	key: string;
	poms: number;
	minutes: number;
	pages: number;
	avg: number; // میانگین متحرک ۷ روزه‌ی دقایق
}

/** سری روزانه‌ی n روز منتهی به endKey (شامل خودش) */
export function trendSeries(days: Map<string, DayInfo>, endKey: string, n: number): TrendPoint[] {
	const end = keyToDate(endKey);
	const pts: TrendPoint[] = [];
	for (let i = n - 1; i >= 0; i--) {
		const key = dateKey(addDays(end, -i));
		const d = days.get(key);
		let sum = 0;
		for (let j = 0; j < 7; j++) sum += days.get(dateKey(addDays(end, -i - j)))?.minutes ?? 0;
		pts.push({ key, poms: d?.poms ?? 0, minutes: d?.minutes ?? 0, pages: d?.pages ?? 0, avg: sum / 7 });
	}
	return pts;
}

/** توزیع جلسه‌ها در ساعت‌های شبانه‌روز (فقط ثبت‌هایی که ساعت دارند) */
export function hourHistogram(rows: PomRow[]): { bins: number[]; best: number | null; counted: number } {
	const bins = new Array<number>(24).fill(0);
	let counted = 0;
	for (const r of rows) {
		if (!r.time) continue;
		const h = parseInt(r.time.slice(0, 2), 10);
		if (h >= 0 && h < 24) {
			bins[h]++;
			counted++;
		}
	}
	let best: number | null = null;
	bins.forEach((v, h) => {
		if (v > 0 && (best === null || v > bins[best])) best = h;
	});
	return { bins, best, counted };
}

// ======================= آمار کتاب‌ها =======================

export interface BookStat {
	name: string;
	poms: number;
	pages: number;
	minutes: number;
	lastPage: number | null;
	lastKey: string | null;
	pph: number | null; // صفحه در ساعت
	etaDays: number | null;
	percent: number | null;
	book: Book | null;
}

const PACE_DAYS = 14;

export function bookStats(rows: PomRow[], books: Book[], s: PluginSettings, now: Date): BookStat[] {
	const byName = new Map(books.map((b) => [b.name, b]));
	const recentFrom = dateKey(addDays(now, -(PACE_DAYS - 1)));
	interface Acc extends BookStat {
		pageMin: number;
		recentPages: number;
	}
	const map = new Map<string, Acc>();
	const get = (name: string): Acc => {
		let a = map.get(name);
		if (!a) {
			a = {
				name,
				poms: 0,
				pages: 0,
				minutes: 0,
				lastPage: null,
				lastKey: null,
				pph: null,
				etaDays: null,
				percent: null,
				book: byName.get(name) ?? null,
				pageMin: 0,
				recentPages: 0,
			};
			map.set(name, a);
		}
		return a;
	};

	for (const r of rows) {
		if (!r.name) continue;
		const a = get(r.name);
		const pg = pagesOf(r);
		const mins = minutesOf(r, s);
		a.poms++;
		a.pages += pg;
		a.minutes += mins;
		if (pg > 0) a.pageMin += mins;
		if (r.key >= recentFrom) a.recentPages += pg;
		if (r.to != null) a.lastPage = r.to;
		a.lastKey = r.key;
	}
	// کتاب‌های روی میز که هنوز ثبتی ندارند
	for (const b of books) if (b.onDesk) get(b.name);

	const out: BookStat[] = [];
	for (const a of map.values()) {
		const b = a.book;
		if (a.pageMin > 0) a.pph = (a.pages / a.pageMin) * 60;
		if (b && b.end != null && b.end > b.start) {
			const at = Math.max(b.start, a.lastPage ?? b.start);
			a.percent = Math.min(100, Math.max(0, ((at - b.start) / (b.end - b.start)) * 100));
			const left = b.end - at;
			const perDay = a.recentPages / PACE_DAYS;
			if (left > 0 && perDay > 0) a.etaDays = Math.ceil(left / perDay);
		}
		const { pageMin: _pm, recentPages: _rp, ...pub } = a;
		void _pm;
		void _rp;
		out.push(pub);
	}
	out.sort((x, y) => {
		const dx = x.book?.onDesk ? 0 : 1;
		const dy = y.book?.onDesk ? 0 : 1;
		if (dx !== dy) return dx - dy;
		return (y.lastKey ?? "").localeCompare(x.lastKey ?? "");
	});
	return out;
}

// ======================= سرعت مطالعه =======================

/** سرعت یک جلسه، نرمال‌شده به «صفحه در یک پومودورو» (مثلاً صفحه در ۲۵ دقیقه)؛ بدون صفحه → null */
export function paceNorm(r: PomRow, s: Pick<PluginSettings, "pomMinutes">): number | null {
	const pg = pagesOf(r);
	const m = minutesOf(r, s);
	return pg > 0 && m > 0 ? (pg * s.pomMinutes) / m : null;
}

/** جلسه‌ی صفحه‌دارِ قبلیِ همان کتاب (rows باید به ترتیب زمان باشد) */
export function prevPaceRow(rows: PomRow[], r: PomRow): PomRow | null {
	const idx = rows.findIndex((x) => x.path === r.path && x.i === r.i);
	for (let j = (idx < 0 ? rows.length : idx) - 1; j >= 0; j--) {
		if (rows[j].name === r.name && pagesOf(rows[j]) > 0) return rows[j];
	}
	return null;
}

/** آخرین جلسه‌ی صفحه‌دار از یک کتاب تا تاریخ key (برای مقایسه‌ی ثبت جدید) */
export function lastPaceBefore(rows: PomRow[], name: string, key: string): PomRow | null {
	for (let j = rows.length - 1; j >= 0; j--) {
		if (rows[j].name === name && rows[j].key <= key && pagesOf(rows[j]) > 0) return rows[j];
	}
	return null;
}

/** میانگین سرعت (صفحه در ساعت) روی ثبت‌های صفحه‌دار */
export function pagesPerHour(rows: PomRow[], s: Pick<PluginSettings, "pomMinutes">): number | null {
	let pages = 0;
	let min = 0;
	for (const r of rows) {
		const pg = pagesOf(r);
		if (pg > 0) {
			pages += pg;
			min += minutesOf(r, s);
		}
	}
	return min > 0 ? (pages / min) * 60 : null;
}

export interface PaceReport {
	day: number | null;
	week: number | null;
	month: number | null;
	total: number | null; // صفحه در ساعت
	change: number | null; // درصد تغییر ۷ روز اخیر نسبت به ۷ روز قبل از آن
	best: { row: PomRow; value: number } | null;
	recent: { row: PomRow; value: number }[]; // آخرین جلسه‌ها (حداکثر ۲۰) تا روز مرجع
}

export function paceReport(rows: PomRow[], s: PluginSettings, ref: Date): PaceReport {
	const refKey = dateKey(ref);
	const weekKey = dateKey(weekStartOf(ref, s.weekStart));
	const monthRef = monthKey(ref, s.useJalali);
	const from7 = dateKey(addDays(ref, -6));
	const from14 = dateKey(addDays(ref, -13));
	const to7prev = dateKey(addDays(ref, -7));

	const inDay: PomRow[] = [];
	const inWeek: PomRow[] = [];
	const inMonth: PomRow[] = [];
	const last7: PomRow[] = [];
	const prev7: PomRow[] = [];
	const upto: { row: PomRow; value: number }[] = [];
	let best: { row: PomRow; value: number } | null = null;
	for (const r of rows) {
		const d = keyToDate(r.key);
		if (r.key === refKey) inDay.push(r);
		if (dateKey(weekStartOf(d, s.weekStart)) === weekKey) inWeek.push(r);
		if (monthKey(d, s.useJalali) === monthRef) inMonth.push(r);
		if (r.key >= from7 && r.key <= refKey) last7.push(r);
		if (r.key >= from14 && r.key <= to7prev) prev7.push(r);
		const v = paceNorm(r, s);
		if (v != null) {
			if (!best || v > best.value) best = { row: r, value: v };
			if (r.key <= refKey) upto.push({ row: r, value: v });
		}
	}
	const a = pagesPerHour(last7, s);
	const b = pagesPerHour(prev7, s);
	return {
		day: pagesPerHour(inDay, s),
		week: pagesPerHour(inWeek, s),
		month: pagesPerHour(inMonth, s),
		total: pagesPerHour(rows, s),
		change: a != null && b != null && b > 0 ? (a / b - 1) * 100 : null,
		best,
		recent: upto.slice(-20),
	};
}
