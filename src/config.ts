/**
 * تنظیمات و نوع‌های «خالص» (بدون وابستگی به Obsidian) تا در تست‌ها هم قابل استفاده باشند.
 * Pure settings/types (no Obsidian runtime dependency) so they can be unit-tested.
 */

export type OpenMode = "tab" | "modal" | "sidebar" | "codeblock";
export type Language = "auto" | "fa" | "en";
export type Phase = "focus" | "short" | "long";
export type TimerStatus = "idle" | "running" | "paused";

/** جلسه‌ی تمام‌شده‌ای که هنوز در یادداشت ثبت نشده است */
export interface PendingSession {
	minutes: number;
	time: string; // HH:MM شروع
	dateKey: string; // YYYY-MM-DD شروع
}

export interface TimerSnapshot {
	phase: Phase;
	status: TimerStatus;
	endsAt: number;
	remainingMs: number;
	totalMs: number;
	cycle: number;
	focusStartedAt: number;
	pending: PendingSession | null;
}

/** نسخه‌ی ساختار تنظیمات (برای مهاجرت از نسخه‌های قدیمی) */
export const DATA_VERSION = 3;

/** قالب پیش‌فرض نسخه‌های ۱٫۰ (برای مهاجرت خودکار) */
export const OLD_DEFAULT_LINE = "- [x] 🍅{{index}} [کتاب:: {{book}}] [از:: {{from}}] [تا:: {{to}}]";

export interface PluginSettings {
	dataVersion: number;
	language: Language;
	// مسیرها
	journalRoot: string;
	dailyFolder: string;
	dailyFileName: string;
	booksFolder: string;
	templatePath: string;
	// تایمر
	pomMinutes: number; // مدت تمرکز
	shortBreakMinutes: number;
	longBreakMinutes: number;
	longBreakEvery: number;
	autoStartBreak: boolean;
	autoOpenOnFinish: boolean;
	soundOn: boolean;
	showStatusBar: boolean;
	// هدف‌ها
	goalPomodoros: number;
	goalWeekPoms: number; // ۰ = غیرفعال
	goalMonthPoms: number; // ۰ = غیرفعال
	// فراداده‌ی کتاب
	bookTypeField: string;
	bookTypeValue: string;
	deskField: string; // میز مطالعه
	startField: string;
	endField: string;
	groupField: string; // دسته‌بندی
	autoRemoveFinished: boolean;
	// فراداده‌ی روزانه
	pomCountField: string;
	pagesField: string;
	minutesField: string;
	// خط پومودورو
	lineFormat: string;
	reportHeading: string;
	// گزارش و استمرار
	weekStart: number;
	restDays: number[]; // روزهای هفته‌ای که زنجیره را نمی‌شکنند (۰ = یکشنبه … ۶ = شنبه)
	streakMinPoms: number;
	cupEveryDays: number;
	heatmapWeeks: number;
	trendDays: number;
	// تقویم و نمایش
	useJalali: boolean;
	showProgress: boolean;
	openMode: OpenMode;
	// وضعیت تایمر (برای ادامه پس از بستن برنامه)
	timerState: TimerSnapshot | null;
}

export const DEFAULT_SETTINGS: PluginSettings = {
	dataVersion: DATA_VERSION,
	language: "auto",
	journalRoot: "Journal",
	dailyFolder: "Journal/{{jyear}}/Daily",
	dailyFileName: "{{date}}",
	booksFolder: "03 مطالعه/کتاب‌ها",
	templatePath: "00 الگو/الگوی روزانه.md",
	pomMinutes: 25,
	shortBreakMinutes: 5,
	longBreakMinutes: 15,
	longBreakEvery: 4,
	autoStartBreak: true,
	autoOpenOnFinish: true,
	soundOn: true,
	showStatusBar: true,
	goalPomodoros: 6,
	goalWeekPoms: 30,
	goalMonthPoms: 120,
	bookTypeField: "type",
	bookTypeValue: "کتاب",
	deskField: "میز_مطالعه",
	startField: "ص_ابتدا",
	endField: "ص_انتها",
	groupField: "دسته_بندی",
	autoRemoveFinished: true,
	pomCountField: "پومودورو",
	pagesField: "صفحات_خوانده",
	minutesField: "مطالعه_دقیقه",
	lineFormat:
		"- [x] 🍅{{index}} [کتاب:: {{book}}] [از:: {{from}}] [تا:: {{to}}] [مدت:: {{dur}}] [ساعت:: {{time}}] [نکته:: {{note}}]",
	reportHeading: "## گزارش مطالعه",
	weekStart: 6,
	restDays: [],
	streakMinPoms: 1,
	cupEveryDays: 5,
	heatmapWeeks: 20,
	trendDays: 30,
	useJalali: true,
	showProgress: true,
	openMode: "tab",
	timerState: null,
};

/** مقادیر پیش‌فرض برای نصب تازه با رابط انگلیسی */
export function localizedDefaults(lang: "fa" | "en"): Partial<PluginSettings> {
	if (lang === "fa") return {};
	return {
		dailyFolder: "Journal/{{year}}/Daily",
		booksFolder: "Study/Books",
		templatePath: "Templates/Daily note.md",
		bookTypeValue: "book",
		deskField: "on_desk",
		startField: "page_start",
		endField: "page_end",
		groupField: "category",
		pomCountField: "pomodoros",
		pagesField: "pages_read",
		minutesField: "study_minutes",
		lineFormat:
			"- [x] 🍅{{index}} [book:: {{book}}] [from:: {{from}}] [to:: {{to}}] [dur:: {{dur}}] [time:: {{time}}] [note:: {{note}}]",
		reportHeading: "## Study log",
		weekStart: 1,
		useJalali: false,
	};
}
