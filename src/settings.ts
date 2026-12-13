import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import type PomodoroPlugin from "../main";
import { migrateLegacy } from "./books";
import { DEFAULT_SETTINGS, Language, OpenMode, PluginSettings } from "./config";
import { getLang, I18nKey, t } from "./i18n";
import { validateTemplate } from "./linefmt";
import { weekdayName } from "./utils";

export { DEFAULT_SETTINGS } from "./config";
export type { PluginSettings } from "./config";

type KeysOf<T> = Exclude<{ [K in keyof PluginSettings]: PluginSettings[K] extends T ? K : never }[keyof PluginSettings], never>;
type StringKey = Exclude<KeysOf<string>, "openMode" | "language" | "lineFormat">;
type NumberKey = Exclude<KeysOf<number>, "dataVersion" | "weekStart">;
type BoolKey = KeysOf<boolean>;

const d = (k: string): I18nKey => k as I18nKey;

export class PomodoroSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: PomodoroPlugin) {
		super(app, plugin);
	}

	private set(key: keyof PluginSettings, value: unknown): void {
		(this.plugin.settings as unknown as Record<string, unknown>)[key] = value;
	}

	private async save(): Promise<void> {
		await this.plugin.saveSettings();
	}

	display(): void {
		const { containerEl } = this;
		const p = this.plugin;
		const s = p.settings;
		containerEl.empty();
		containerEl.setAttr("dir", getLang() === "fa" ? "rtl" : "ltr");

		// ---- عمومی ----
		new Setting(containerEl).setName(t("sec_general")).setHeading();
		new Setting(containerEl)
			.setName(t("s_language"))
			.setDesc(t("s_language_d"))
			.addDropdown((c) =>
				c
					.addOption("auto", t("langAuto"))
					.addOption("fa", t("langFa"))
					.addOption("en", t("langEn"))
					.setValue(s.language)
					.onChange(async (v) => {
						this.set("language", v as Language);
						p.applyLanguage();
						await this.save();
						this.display();
					})
			);

		new Setting(containerEl).setName(t("sec_paths")).setHeading();
		this.text("journalRoot", "s_journalRoot", true);
		this.text("dailyFolder", "s_dailyFolder", true);
		this.text("dailyFileName", "s_dailyFileName", true);
		this.text("booksFolder", "s_booksFolder", true);
		this.text("templatePath", "s_templatePath", true);

		new Setting(containerEl).setName(t("sec_timer")).setHeading();
		this.number("pomMinutes", "s_pomMinutes", true, 1, 180);
		this.number("shortBreakMinutes", "s_shortBreak", false, 1, 60);
		this.number("longBreakMinutes", "s_longBreak", false, 1, 120);
		this.number("longBreakEvery", "s_longEvery", false, 1, 12);
		this.toggle("autoStartBreak", "s_autoBreak", true);
		this.toggle("autoOpenOnFinish", "s_autoOpen", true);
		this.toggle("soundOn", "s_sound", false);
		this.toggle("showStatusBar", "s_statusBar", false);

		new Setting(containerEl).setName(t("sec_goals")).setHeading();
		this.number("goalPomodoros", "s_goalDay", true, 1, 100);
		this.number("goalWeekPoms", "s_goalWeek", true, 0, 700);
		this.number("goalMonthPoms", "s_goalMonth", false, 0, 3000);

		new Setting(containerEl).setName(t("sec_books")).setHeading();
		this.text("bookTypeField", "s_bookTypeField", true);
		this.text("bookTypeValue", "s_bookTypeValue", true);
		this.text("deskField", "s_deskField", true);
		this.text("startField", "s_startField", false);
		this.text("endField", "s_endField", false);
		this.text("groupField", "s_groupField", true);
		this.toggle("autoRemoveFinished", "s_autoRemove", true);
		new Setting(containerEl)
			.setName(t("s_migrate"))
			.setDesc(t("s_migrate_d"))
			.addButton((b) =>
				b.setButtonText(t("s_migrateBtn")).onClick(async () => {
					try {
						new Notice(t("s_migrated", { n: await migrateLegacy(p) }));
					} catch (e) {
						console.error("PomodoroLogger:", e);
						new Notice(t("bookError", { msg: e instanceof Error ? e.message : String(e) }));
					}
				})
			);

		new Setting(containerEl).setName(t("sec_daily")).setHeading();
		this.text("pomCountField", "s_pomCountField", false);
		this.text("pagesField", "s_pagesField", false);
		this.text("minutesField", "s_minutesField", false);

		new Setting(containerEl).setName(t("sec_line")).setHeading();
		new Setting(containerEl)
			.setName(t("s_lineFormat"))
			.setDesc(t("s_lineFormat_d"))
			.addTextArea((c) => {
				c.setValue(s.lineFormat).onChange(async (v) => {
					if (!validateTemplate(v)) {
						new Notice(t("invalidTemplate"));
						return;
					}
					s.lineFormat = v.trim();
					await this.save();
				});
				c.inputEl.rows = 3;
				c.inputEl.addClass("psl-setting-wide");
			});
		new Setting(containerEl)
			.setName(t("s_upgradeLine"))
			.setDesc(t("s_upgradeLine_d"))
			.addButton((b) =>
				b.setButtonText(t("s_upgradeBtn")).onClick(async () => {
					const fa = getLang() === "fa";
					const L = fa ? { dur: "مدت", time: "ساعت", note: "نکته" } : { dur: "dur", time: "time", note: "note" };
					let tpl = s.lineFormat;
					let changed = false;
					for (const k of ["dur", "time", "note"] as const) {
						if (!tpl.includes(`{{${k}}}`)) {
							tpl += ` [${L[k]}:: {{${k}}}]`;
							changed = true;
						}
					}
					if (!changed) return void new Notice(t("s_upgradeNone"));
					s.lineFormat = tpl;
					await this.save();
					new Notice(t("s_upgraded"));
					this.display();
				})
			);
		this.text("reportHeading", "s_reportHeading", true);

		new Setting(containerEl).setName(t("sec_report")).setHeading();
		new Setting(containerEl)
			.setName(t("s_weekStart"))
			.setDesc(t("s_weekStart_d"))
			.addDropdown((c) =>
				c
					.addOption("6", weekdayName(6))
					.addOption("0", weekdayName(0))
					.addOption("1", weekdayName(1))
					.setValue(String(s.weekStart))
					.onChange(async (v) => {
						this.set("weekStart", parseInt(v, 10));
						await this.save();
					})
			);
		const rest = new Setting(containerEl).setName(t("s_restDays")).setDesc(t("s_restDays_d"));
		const order = [0, 1, 2, 3, 4, 5, 6].map((i) => (i + s.weekStart) % 7);
		for (const day of order) {
			const b = rest.controlEl.createEl("button", {
				cls: "psl-chip-btn" + (s.restDays.includes(day) ? " is-on" : ""),
				text: weekdayName(day, "short"),
			});
			b.addEventListener("click", async () => {
				const on = !s.restDays.includes(day);
				s.restDays = on ? [...s.restDays, day] : s.restDays.filter((x) => x !== day);
				b.toggleClass("is-on", on);
				await this.save();
			});
		}
		this.number("streakMinPoms", "s_streakMin", true, 1, 50);
		this.number("cupEveryDays", "s_cupEvery", true, 1, 60);
		this.number("heatmapWeeks", "s_heatWeeks", true, 4, 53);
		this.number("trendDays", "s_trendDays", true, 14, 90);

		new Setting(containerEl).setName(t("sec_calendar")).setHeading();
		this.toggle("useJalali", "s_useJalali", true);

		new Setting(containerEl).setName(t("sec_display")).setHeading();
		this.toggle("showProgress", "s_progress", false);
		new Setting(containerEl)
			.setName(t("s_openMode"))
			.setDesc(t("s_openMode_d"))
			.addDropdown((c) =>
				c
					.addOption("tab", t("openTab"))
					.addOption("modal", t("openModal"))
					.addOption("sidebar", t("openSidebar"))
					.addOption("codeblock", t("openCodeblock"))
					.setValue(s.openMode)
					.onChange(async (v) => {
						this.set("openMode", v as OpenMode);
						await this.save();
					})
			);
	}

	private text(key: StringKey, nameKey: string, hasDesc: boolean): void {
		const st = new Setting(this.containerEl).setName(t(d(nameKey)));
		if (hasDesc) st.setDesc(t(d(nameKey + "_d")));
		st.addText((c) =>
			c
				.setPlaceholder(DEFAULT_SETTINGS[key])
				.setValue(this.plugin.settings[key])
				.onChange(async (v) => {
					this.set(key, v.trim());
					await this.save();
				})
		);
	}

	private number(key: NumberKey, nameKey: string, hasDesc: boolean, min: number, max: number): void {
		const st = new Setting(this.containerEl).setName(t(d(nameKey)));
		if (hasDesc) st.setDesc(t(d(nameKey + "_d")));
		st.addText((c) => {
			c.setValue(String(this.plugin.settings[key])).onChange(async (v) => {
				const n = parseInt(v.replace(/[^0-9]/g, ""), 10);
				if (Number.isNaN(n) || n < min) return;
				this.set(key, Math.min(max, n));
				await this.save();
			});
			c.inputEl.inputMode = "numeric";
		});
	}

	private toggle(key: BoolKey, nameKey: string, hasDesc: boolean): void {
		const st = new Setting(this.containerEl).setName(t(d(nameKey)));
		if (hasDesc) st.setDesc(t(d(nameKey + "_d")));
		st.addToggle((c) =>
			c.setValue(this.plugin.settings[key]).onChange(async (v) => {
				this.set(key, v);
				await this.save();
			})
		);
	}
}
