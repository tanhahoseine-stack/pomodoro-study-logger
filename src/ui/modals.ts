import { App, Component, Modal, Notice, Setting } from "obsidian";
import type PomodoroPlugin from "../../main";
import { createBook, listCategories } from "../books";
import { isRtl, t } from "../i18n";
import { num } from "../utils";
import { PomodoroForm } from "./form";

/** پنجره‌ی شناور فرم اصلی */
export class PomodoroModal extends Modal {
	private comp = new Component();

	constructor(app: App, private plugin: PomodoroPlugin) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass("psl-modal-shell");
		this.titleEl.setText("");
		this.comp.load();
		const form = new PomodoroForm(this.plugin, this.contentEl);
		form.attach(this.comp);
		void form.render();
	}

	onClose(): void {
		this.comp.unload();
		this.contentEl.empty();
	}
}

/** پنجره‌ی تأیید (مثلاً برای حذف) */
export class ConfirmModal extends Modal {
	constructor(
		app: App,
		private title: string,
		private body: string,
		private yes: string,
		private no: string,
		private onConfirm: () => void | Promise<void>
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.setAttr("dir", isRtl() ? "rtl" : "ltr");
		this.titleEl.setText(this.title);
		for (const line of this.body.split("\n")) contentEl.createEl("p", { text: line });
		const row = contentEl.createDiv({ cls: "psl-confirm-actions" });
		const ok = row.createEl("button", { cls: "mod-warning", text: this.yes });
		ok.addEventListener("click", () => {
			this.close();
			void this.onConfirm();
		});
		row.createEl("button", { text: this.no }).addEventListener("click", () => this.close());
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

/** افزودن کتاب جدید */
export class AddBookModal extends Modal {
	private name = "";
	private start = "1";
	private end = "";
	private group = "";
	private onDesk = true;

	constructor(app: App, private plugin: PomodoroPlugin, private onCreated: (name: string) => void) {
		super(app);
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.setAttr("dir", isRtl() ? "rtl" : "ltr");
		this.titleEl.setText(t("addBookTitle"));

		new Setting(contentEl)
			.setName(t("bookName"))
			.setDesc(t("bookNameDesc"))
			.addText((c) => c.onChange((v) => (this.name = v)));
		new Setting(contentEl).setName(t("startPage")).addText((c) => {
			c.setValue(this.start).onChange((v) => (this.start = v));
			c.inputEl.inputMode = "numeric";
		});
		new Setting(contentEl)
			.setName(t("endPage"))
			.setDesc(t("endPageDesc"))
			.addText((c) => {
				c.onChange((v) => (this.end = v));
				c.inputEl.inputMode = "numeric";
			});
		new Setting(contentEl)
			.setName(t("groupName"))
			.setDesc(t("groupNameDesc"))
			.addText((c) => {
				c.setPlaceholder(t("groupPlaceholder")).onChange((v) => (this.group = v));
				const dl = contentEl.createEl("datalist", { attr: { id: "psl-cat-dl" } });
				const opts = new Set([...listCategories(this.plugin), t("groupSuggest1"), t("groupSuggest2"), t("groupSuggest3")]);
				for (const o of opts) dl.createEl("option", { value: o });
				c.inputEl.setAttr("list", "psl-cat-dl");
			});
		new Setting(contentEl)
			.setName(t("onDesk"))
			.setDesc(t("onDeskDesc"))
			.addToggle((c) => c.setValue(this.onDesk).onChange((v) => (this.onDesk = v)));
		new Setting(contentEl).addButton((b) =>
			b
				.setButtonText(t("create"))
				.setCta()
				.onClick(() => void this.submit())
		);
	}

	private async submit(): Promise<void> {
		const name = this.name.replace(/[\\/:*?"<>|#^[\]]/g, "").trim();
		if (!name) return void new Notice(t("bookNameEmpty"));
		const start = num(this.start) ?? 0;
		const end = num(this.end);
		if (end != null && end <= start) return void new Notice(t("bookInvalidRange"));
		try {
			await createBook(this.plugin, { name, start, end, group: this.group.trim(), onDesk: this.onDesk });
			new Notice(t("bookCreated", { name }));
			this.close();
			this.onCreated(name);
		} catch (e) {
			if (e instanceof Error && e.message === "EXISTS") new Notice(t("bookExists"));
			else {
				console.error("PomodoroLogger:", e);
				new Notice(t("bookError", { msg: e instanceof Error ? e.message : String(e) }));
			}
		}
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
