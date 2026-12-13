import { ItemView, WorkspaceLeaf } from "obsidian";
import type PomodoroPlugin from "../../main";
import { t } from "../i18n";
import { PomodoroForm } from "./form";

export const VIEW_TYPE = "pomodoro-study-logger-view";
export const TAB_VIEW_TYPE = "pomodoro-study-logger-tab";

/** نمای سایدبار */
export class PomodoroView extends ItemView {
	constructor(leaf: WorkspaceLeaf, protected plugin: PomodoroPlugin) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE;
	}
	getDisplayText(): string {
		return t("sidebarTitle");
	}
	getIcon(): string {
		return "timer";
	}

	async onOpen(): Promise<void> {
		this.contentEl.empty();
		this.contentEl.addClass("psl-view");
		const form = new PomodoroForm(this.plugin, this.contentEl.createDiv());
		form.attach(this);
		await form.render();
	}

	async onClose(): Promise<void> {
		this.contentEl.empty();
	}
}

/** نمای تب جداگانه در ناحیه‌ی اصلی (بدون ساخت یادداشت) */
export class PomodoroTabView extends PomodoroView {
	getViewType(): string {
		return TAB_VIEW_TYPE;
	}

	async onOpen(): Promise<void> {
		this.contentEl.empty();
		this.contentEl.addClass("psl-view", "psl-view-tab");
		const shell = this.contentEl.createDiv({ cls: "psl-shell" });
		const form = new PomodoroForm(this.plugin, shell);
		form.attach(this);
		await form.render();
	}
}
