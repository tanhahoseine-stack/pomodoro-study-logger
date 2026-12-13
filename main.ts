import { moment, Notice, Plugin, WorkspaceLeaf } from "obsidian";
import { CODEBLOCK_ID, registerCodeBlock } from "./src/codeblock";
import {
	DATA_VERSION,
	DEFAULT_SETTINGS,
	Language,
	localizedDefaults,
	OLD_DEFAULT_LINE,
	PluginSettings,
} from "./src/config";
import { HistoryService } from "./src/history";
import { getLang, Lang, setLang, t } from "./src/i18n";
import { LineFormat, validateTemplate } from "./src/linefmt";
import { PomodoroLogger } from "./src/logger";
import { PomodoroSettingTab } from "./src/settings";
import { computeStats, Snapshot, Tab } from "./src/stats";
import { formatClock, PomodoroTimer, TimerEvent } from "./src/timer";
import { PomodoroModal } from "./src/ui/modals";
import { PomodoroTabView, PomodoroView, TAB_VIEW_TYPE, VIEW_TYPE } from "./src/ui/view";
import { clamp, nf } from "./src/utils";

/** وضعیت فرم در حافظه‌ی نشست (برای حفظ ورودی هنگام رندر مجدد) */
export interface FormState {
	t: number;
	tab?: Tab;
	viewDate?: string; // روز انتخاب‌شده (YYYY-MM-DD)
	free?: boolean; // حالت «موضوع آزاد»
	book?: string;
	topic?: string;
	from?: string;
	to?: string;
	fromEdited?: boolean;
	dur?: string;
	time?: string;
	note?: string;
	trendDays?: number;
	msg?: { t: number; ok: boolean; text: string };
}

export default class PomodoroPlugin extends Plugin {
	settings: PluginSettings = { ...DEFAULT_SETTINGS, restDays: [] };
	fmt: LineFormat = new LineFormat(DEFAULT_SETTINGS.lineFormat);
	history!: HistoryService;
	logger!: PomodoroLogger;
	timer!: PomodoroTimer;
	formState: FormState = { t: 0 };
	/** فرم‌های بازِ فعلی (برای تصمیم‌گیری درباره‌ی باز شدن خودکار فرم) */
	activeForms = new Set<object>();

	private statusEl: HTMLElement | null = null;
	private audio: AudioContext | null = null;

	async onload(): Promise<void> {
		await this.loadSettings();
		this.history = new HistoryService(this);
		this.logger = new PomodoroLogger(this);

		const plugin = this;
		this.timer = new PomodoroTimer({
			get settings() {
				return plugin.settings;
			},
			persist: () => void plugin.saveTimerState(),
			onEvent: (e) => plugin.handleTimerEvent(e),
		});

		this.registerView(VIEW_TYPE, (leaf: WorkspaceLeaf) => new PomodoroView(leaf, this));
		this.registerView(TAB_VIEW_TYPE, (leaf: WorkspaceLeaf) => new PomodoroTabView(leaf, this));
		registerCodeBlock(this);
		this.addSettingTab(new PomodoroSettingTab(this.app, this));

		this.addRibbonIcon("timer", t("ribbon"), () => void this.openDefault());

		// فقط دو دستور: باز کردن و شروع/توقف تایمر (حالت باز شدن در تنظیمات است)
		this.addCommand({ id: "open-default", name: t("cmdOpen"), callback: () => void this.openDefault() });
		this.addCommand({ id: "timer-toggle", name: t("cmdTimerToggle"), callback: () => this.timer.toggle() });

		// نوار وضعیت
		this.statusEl = this.addStatusBarItem();
		this.statusEl.addClass("psl-status");
		this.statusEl.setAttr("title", t("statusTip"));
		this.statusEl.addEventListener("click", () => void this.openForm());
		this.register(this.timer.on(() => this.updateStatusBar()));
		this.registerInterval(window.setInterval(() => this.timer.tick(), 1000));
		this.updateStatusBar();

		// بازیابی تایمرِ نیمه‌کاره پس از اینکه محیط آماده شد (تا پیام‌ها و پنجره‌ها درست نمایش داده شوند)
		this.app.workspace.onLayoutReady(() => {
			this.timer.restore(this.settings.timerState);
			this.updateStatusBar();
		});
	}

	onunload(): void {
		void this.audio?.close();
		this.audio = null;
	}

	// ---------- زبان ----------
	resolveLang(l: Language): Lang {
		if (l === "fa" || l === "en") return l;
		const loc = String(moment.locale() ?? "en").toLowerCase();
		return loc.startsWith("fa") ? "fa" : "en";
	}

	applyLanguage(): void {
		setLang(this.resolveLang(this.settings.language));
	}

	// ---------- فرم و آمار ----------
	/** وضعیت فرم؛ پس از ۱۵ دقیقه بی‌استفاده‌بودن بازنشانی می‌شود (و روز نمایش‌داده‌شده به امروز برمی‌گردد) */
	getFormState(): FormState {
		const now = Date.now();
		if (!this.formState.t || now - this.formState.t > 15 * 60000) this.formState = { t: now };
		this.formState.t = now;
		return this.formState;
	}

	/** تاریخچه و آمار (روز مرجع، هفته، ماه، کل و زنجیره) در یک نمای واحد */
	async getSnapshot(ref: Date = new Date()): Promise<Snapshot> {
		const rows = await this.history.rows();
		const stats = computeStats(rows, this.settings, ref, new Date());
		return { rows, stats, refKey: `${ref.getFullYear()}-${String(ref.getMonth() + 1).padStart(2, "0")}-${String(ref.getDate()).padStart(2, "0")}` };
	}

	// ---------- تنظیمات ----------
	async loadSettings(): Promise<void> {
		const saved = (await this.loadData()) as Partial<PluginSettings> | null;
		const lang = this.resolveLang(saved?.language ?? (saved ? "fa" : "auto"));
		const base: PluginSettings = {
			...DEFAULT_SETTINGS,
			restDays: [...DEFAULT_SETTINGS.restDays],
			...(saved ? {} : localizedDefaults(lang)),
		};
		this.settings = Object.assign(base, saved);

		// مهاجرت از نسخه‌های قدیمی تنظیمات
		if (saved && (saved.dataVersion ?? 0) < DATA_VERSION) {
			if (this.settings.groupField === "هفته") this.settings.groupField = DEFAULT_SETTINGS.groupField;
			delete (this.settings as unknown as Record<string, unknown>)["activeField"];
			if (saved.language === undefined) this.settings.language = "fa";
			if (this.settings.lineFormat === OLD_DEFAULT_LINE) this.settings.lineFormat = DEFAULT_SETTINGS.lineFormat;
		}
		this.settings.dataVersion = DATA_VERSION;

		// پاک‌سازی مقادیر
		const s = this.settings;
		s.cupEveryDays = Math.max(1, Math.round(s.cupEveryDays) || 1);
		s.pomMinutes = Math.max(1, Math.round(s.pomMinutes) || 25);
		s.shortBreakMinutes = Math.max(1, Math.round(s.shortBreakMinutes) || 5);
		s.longBreakMinutes = Math.max(1, Math.round(s.longBreakMinutes) || 15);
		s.longBreakEvery = Math.max(1, Math.round(s.longBreakEvery) || 4);
		s.goalPomodoros = Math.max(1, Math.round(s.goalPomodoros) || 6);
		s.goalWeekPoms = Math.max(0, Math.round(s.goalWeekPoms) || 0);
		s.goalMonthPoms = Math.max(0, Math.round(s.goalMonthPoms) || 0);
		s.heatmapWeeks = clamp(Math.round(s.heatmapWeeks) || 20, 4, 53);
		s.restDays = Array.isArray(s.restDays) ? s.restDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [];
		if (![14, 30, 90].includes(s.trendDays)) s.trendDays = 30;

		this.applyLanguage();
		this.rebuildFormat();
	}

	async saveSettings(): Promise<void> {
		this.rebuildFormat();
		this.history?.reset();
		if (this.timer) {
			this.settings.timerState = this.timer.snapshot();
			this.timer.onSettingsChanged();
		}
		await this.saveData(this.settings);
		this.updateStatusBar();
	}

	/** ذخیره‌ی وضعیت تایمر (برای ادامه پس از بستن برنامه) */
	async saveTimerState(): Promise<void> {
		this.settings.timerState = this.timer.snapshot();
		await this.saveData(this.settings);
	}

	private rebuildFormat(): void {
		if (!validateTemplate(this.settings.lineFormat)) this.settings.lineFormat = DEFAULT_SETTINGS.lineFormat;
		this.fmt = new LineFormat(this.settings.lineFormat);
	}

	// ---------- تایمر: رویدادها، صدا و نوار وضعیت ----------
	private handleTimerEvent(e: TimerEvent): void {
		switch (e.type) {
			case "focusDone":
				new Notice(t("timerDone", { n: nf(e.minutes) }), 10000);
				this.alert(2);
				if (this.settings.autoOpenOnFinish && this.activeForms.size === 0) {
					void this.openForm();
				}
				break;
			case "breakDone":
				new Notice(t("timerBreakDone"), 8000);
				this.alert(1);
				break;
			case "tooShort":
				new Notice(t("timerTooShort"));
				break;
		}
	}

	/** بوق کوتاه با WebAudio (بدون فایل صوتی) و لرزش در موبایل */
	private alert(times: number): void {
		try {
			navigator.vibrate?.([180, 90, 180]);
		} catch {
			/* ignore */
		}
		if (!this.settings.soundOn) return;
		try {
			const Ctx =
				window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
			if (!Ctx) return;
			this.audio ??= new Ctx();
			const ctx = this.audio;
			void ctx.resume();
			for (let i = 0; i < times; i++) {
				const t0 = ctx.currentTime + i * 0.32;
				const osc = ctx.createOscillator();
				const gain = ctx.createGain();
				osc.type = "sine";
				osc.frequency.value = 880;
				gain.gain.setValueAtTime(0.0001, t0);
				gain.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02);
				gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.24);
				osc.connect(gain).connect(ctx.destination);
				osc.start(t0);
				osc.stop(t0 + 0.26);
			}
		} catch (err) {
			console.error("PomodoroLogger: sound failed", err);
		}
	}

	updateStatusBar(): void {
		const el = this.statusEl;
		if (!el || !this.timer) return;
		const st = this.timer.state;
		const show = this.settings.showStatusBar && (st.status !== "idle" || !!st.pending);
		el.toggleClass("psl-hide", !show);
		if (!show) return;
		if (st.status === "idle") {
			el.setText("🍅 ✍️");
			return;
		}
		const icon = st.phase === "focus" ? "🍅" : "☕";
		el.setText(`${st.status === "paused" ? "⏸ " : ""}${icon} ${formatClock(this.timer.remaining())}`);
	}

	// ---------- حالت‌های نمایش ----------
	async openDefault(): Promise<void> {
		if (this.settings.openMode === "codeblock") return this.insertCodeBlock();
		return this.openForm();
	}

	/** باز کردن فرم در حالت انتخاب‌شده (برای Code Block به‌جای درج، پنجره‌ی شناور باز می‌شود) */
	async openForm(): Promise<void> {
		switch (this.settings.openMode) {
			case "sidebar":
				return this.openSidebar();
			case "modal":
			case "codeblock":
				return this.openModal();
			default:
				return this.openTab();
		}
	}

	/** نمای تب جداگانه در ناحیه‌ی اصلی؛ اگر باز باشد همان را نشان می‌دهد */
	async openTab(): Promise<void> {
		const { workspace } = this.app;
		const existing = workspace.getLeavesOfType(TAB_VIEW_TYPE)[0];
		if (existing) return workspace.revealLeaf(existing);
		const leaf = workspace.getLeaf("tab");
		await leaf.setViewState({ type: TAB_VIEW_TYPE, active: true });
		await workspace.revealLeaf(leaf);
	}

	openModal(): void {
		new PomodoroModal(this.app, this).open();
	}

	async openSidebar(): Promise<void> {
		const { workspace } = this.app;
		let leaf: WorkspaceLeaf | null = workspace.getLeavesOfType(VIEW_TYPE)[0] ?? null;
		if (!leaf) {
			leaf = workspace.getRightLeaf(false);
			if (!leaf) return;
			await leaf.setViewState({ type: VIEW_TYPE, active: true });
		}
		await workspace.revealLeaf(leaf);
	}

	insertCodeBlock(): void {
		const editor = this.app.workspace.activeEditor?.editor;
		if (!editor) {
			new Notice(t("noEditor"));
			return;
		}
		editor.replaceSelection("```" + CODEBLOCK_ID + "\n```\n");
	}

	/** زبان فعلی رابط (برای کامپوننت‌ها) */
	get lang(): Lang {
		return getLang();
	}
}
