import { Component, debounce, setIcon } from "obsidian";
import type PomodoroPlugin from "../../main";
import { Book, finishIfDone, listBooks, nextStart, reopenIfUnfinished } from "../books";
import type { PomRow } from "../history";
import { I18nKey, isRtl, t } from "../i18n";
import type { EntryData } from "../logger";
import { lastPaceBefore, minutesOf, paceNorm, prevPaceRow, Snapshot, Tab } from "../stats";
import {
	addDaysKey,
	addMinutes,
	dateKey,
	fmtDate,
	hhmm,
	keyToDate,
	nf,
	num,
	sanitizeInline,
	weekdayName,
} from "../utils";
import { AddBookModal, ConfirmModal } from "./modals";
import { fmtMinutes, meter, paceDelta, renderBooks, renderStats, renderStreak } from "./reports";
import { TimerCard } from "./timercard";

const TABS: [Tab, I18nKey][] = [
	["log", "tabLog"],
	["stats", "tabStats"],
	["books", "tabBooks"],
	["streak", "tabStreak"],
];

/**
 * فرم اصلی؛ در مودال، سایدبار و Code Block مشترک است.
 * چهار تب دارد: ثبت (تایمر + فرم)، گزارش، کتاب‌ها، استمرار. وضعیت فرم در `plugin.formState` نگهداری می‌شود.
 * اگر `only` داده شود فقط همان تب (بدون نوار تب) نمایش داده می‌شود.
 */
export class PomodoroForm {
	private busy = false;
	private spin = false;
	private cleanups: (() => void)[] = [];

	constructor(private plugin: PomodoroPlugin, private root: HTMLElement, private only: Tab | null = null) {}

	/** اتصال به چرخه‌ی عمر یک Component (مودال، نما یا بلوک کد) برای تازه‌سازی خودکار و پاک‌سازی */
	attach(owner: Component): void {
		this.plugin.activeForms.add(this);
		owner.register(() => this.destroy());
		const refresh = debounce(
			() => {
				if (this.root.isConnected && !this.hasFocus()) void this.render();
			},
			800,
			true
		);
		owner.registerEvent(this.plugin.app.metadataCache.on("changed", refresh));
		owner.registerEvent(this.plugin.app.vault.on("delete", refresh));
	}

	destroy(): void {
		this.runCleanups();
		this.plugin.activeForms.delete(this);
	}

	private runCleanups(): void {
		for (const c of this.cleanups.splice(0)) c();
	}

	/** آیا فوکوس کاربر داخل فرم است؟ (برای جلوگیری از رندر مجدد حین تایپ) */
	hasFocus(): boolean {
		return this.root.contains(document.activeElement);
	}

	async render(): Promise<void> {
		try {
			await this.draw();
		} catch (e) {
			console.error("PomodoroLogger:", e);
			this.runCleanups();
			this.root.empty();
			this.root.createDiv({
				cls: "psl-bad",
				text: t("formError", { msg: e instanceof Error ? e.message : String(e) }),
			});
		}
	}

	private mountTimer(host: HTMLElement): void {
		const card = new TimerCard(this.plugin, host);
		card.mount();
		this.cleanups.push(() => card.destroy());
	}

	private async draw(): Promise<void> {
		const p = this.plugin;
		const s = p.settings;
		const st = p.getFormState();
		const nowKey = dateKey(new Date());
		let viewKey = st.viewDate ?? nowKey;
		if (viewKey > nowKey) viewKey = nowKey;
		const snap = await p.getSnapshot(keyToDate(viewKey));
		const tab: Tab = this.only ?? st.tab ?? "log";

		this.runCleanups();
		const root = this.root;
		root.empty();
		root.addClass("psl");
		root.setAttr("dir", isRtl() ? "rtl" : "ltr");

		// فقط تایمر (Code Block با tab: timer)
		if (tab === "timer") {
			this.mountTimer(root.createDiv());
			return;
		}

		// ---------- سرتیتر ----------
		const head = root.createDiv({ cls: "psl-head" });
		head.createDiv({ cls: "psl-title", text: t("formTitle") });
		const tools = head.createDiv({ cls: "psl-head-tools" });
		const addTop = tools.createEl("button", { cls: "psl-add-top", text: t("addBook") });
		addTop.addEventListener("click", () => {
			new AddBookModal(p.app, p, (name) => {
				st.free = false;
				st.tab = "log";
				st.book = name;
				st.fromEdited = false;
				st.from = undefined;
				st.to = "";
				void this.render();
			}).open();
		});
		const refreshBtn = tools.createEl("button", {
			cls: "psl-icon-btn psl-refresh" + (this.spin ? " is-spinning" : ""),
			attr: { "aria-label": t("refresh"), title: t("refresh") },
		});
		setIcon(refreshBtn, "refresh-cw");
		refreshBtn.addEventListener("click", () => {
			this.spin = true;
			p.history.reset();
			void this.render().then(() => window.setTimeout(() => (this.spin = false), 700));
		});
		this.spin = false;

		// ---------- نوار روز و خلاصه ----------
		if (tab === "log" || tab === "stats") this.renderDateBar(root, viewKey, nowKey);
		if (tab === "log" || tab === "stats") {
			const day = snap.stats.day;
			root.createDiv({
				cls: "psl-sub psl-daysum",
				text: t("daySummary", {
					poms: nf(day.poms),
					goal: nf(s.goalPomodoros),
					pages: nf(day.pages),
					time: fmtMinutes(day.minutes),
				}),
			});
			if (s.showProgress) meter(root, Math.min(100, (day.poms / s.goalPomodoros) * 100), day.poms >= s.goalPomodoros ? "is-done" : "");
		}

		// ---------- تب‌ها ----------
		if (!this.only) {
			const bar = root.createDiv({ cls: "psl-tabs", attr: { role: "tablist" } });
			for (const [id, label] of TABS) {
				const b = bar.createEl("button", {
					cls: "psl-tab" + (id === tab ? " is-on" : ""),
					text: t(label),
					attr: { role: "tab", "aria-selected": String(id === tab) },
				});
				b.addEventListener("click", () => {
					st.tab = id;
					void this.render();
				});
			}
		}

		const panel = root.createDiv({ cls: "psl-panel", attr: { role: "tabpanel" } });
		if (tab === "stats") {
			renderStats(panel, p, snap, st.trendDays ?? s.trendDays, (n) => {
				st.trendDays = n;
				void this.render();
			});
		} else if (tab === "books") renderBooks(panel, p, snap);
		else if (tab === "streak") renderStreak(panel, p, snap);
		else this.renderLog(panel, snap, viewKey, nowKey);
	}

	// ======================= نوار جابه‌جایی بین روزها =======================
	private renderDateBar(parent: HTMLElement, viewKey: string, nowKey: string): void {
		const p = this.plugin;
		const s = p.settings;
		const st = p.getFormState();
		const rtl = isRtl();

		const go = (key: string) => {
			st.viewDate = key > nowKey ? nowKey : key;
			st.fromEdited = false;
			st.from = undefined;
			st.to = "";
			st.dur = undefined;
			st.time = undefined;
			void this.render();
		};

		const bar = parent.createDiv({ cls: "psl-datebar" });
		const prev = bar.createEl("button", { cls: "psl-icon-btn", attr: { "aria-label": t("prevDay"), title: t("prevDay") } });
		setIcon(prev, rtl ? "chevron-right" : "chevron-left");
		prev.addEventListener("click", () => go(addDaysKey(viewKey, -1)));

		const d = keyToDate(viewKey);
		const rel = viewKey === nowKey ? t("today") : viewKey === addDaysKey(nowKey, -1) ? t("yesterday") : weekdayName(d.getDay());
		const mid = bar.createEl("label", { cls: "psl-date-mid", attr: { title: t("pickDate") } });
		mid.createSpan({ cls: "psl-date-rel", text: rel });
		mid.createSpan({ cls: "psl-date-main", text: fmtDate(d, s.useJalali) });
		const inp = mid.createEl("input", { cls: "psl-date-input", type: "date", attr: { max: nowKey, "aria-label": t("pickDate") } });
		inp.value = viewKey;
		inp.addEventListener("change", () => {
			if (inp.value) go(inp.value);
		});
		inp.addEventListener("click", () => {
			try {
				inp.showPicker();
			} catch {
				/* برخی پلتفرم‌ها پشتیبانی نمی‌کنند؛ خود input عمل می‌کند */
			}
		});

		const next = bar.createEl("button", { cls: "psl-icon-btn", attr: { "aria-label": t("nextDay"), title: t("nextDay") } });
		setIcon(next, rtl ? "chevron-left" : "chevron-right");
		next.disabled = viewKey >= nowKey;
		next.addEventListener("click", () => go(addDaysKey(viewKey, 1)));

		if (viewKey !== nowKey) {
			const today = bar.createEl("button", { cls: "psl-chip-btn", text: t("backToToday") });
			today.addEventListener("click", () => go(nowKey));
		}
	}

	// ======================= بنر جلسه‌ی تمام‌شده =======================
	private renderPending(panel: HTMLElement, viewKey: string): void {
		const p = this.plugin;
		const pend = p.timer.state.pending;
		if (!pend) return;
		const st = p.getFormState();
		const box = panel.createDiv({ cls: "psl-pending", attr: { role: "status" } });
		box.createEl("b", { text: t("pendingTitle", { n: nf(pend.minutes), time: nf(pend.time) }) });
		box.createDiv({ cls: "psl-sub", text: t("pendingBody") });
		const row = box.createDiv({ cls: "psl-pending-actions" });
		if (pend.dateKey !== viewKey) {
			const go = row.createEl("button", { text: t("pendingGo", { date: fmtDate(keyToDate(pend.dateKey), p.settings.useJalali) }) });
			go.addEventListener("click", () => {
				st.viewDate = pend.dateKey;
				void this.render();
			});
		}
		const dismiss = row.createEl("button", { text: t("pendingDismiss") });
		dismiss.addEventListener("click", () => {
			p.timer.clearPending();
			void this.render();
		});
	}

	// ======================= تب ثبت =======================
	private renderLog(panel: HTMLElement, snap: Snapshot, viewKey: string, nowKey: string): void {
		const p = this.plugin;
		const s = p.settings;
		const st = p.getFormState();
		const books = listBooks(p);
		const free = !!st.free;

		// تایمر
		this.mountTimer(panel.createDiv({ cls: "psl-timer-host" }));
		this.renderPending(panel, viewKey);

		// ---------- فرم ----------
		const form = panel.createDiv({ cls: "psl-form" });
		const seg = form.createDiv({ cls: "psl-seg", attr: { role: "tablist" } });
		const modes: [boolean, I18nKey][] = [
			[false, "modeBook"],
			[true, "modeFree"],
		];
		for (const [isFree, label] of modes) {
			const b = seg.createEl("button", {
				cls: "psl-seg-btn" + (isFree === free ? " is-on" : ""),
				text: t(label),
				attr: { role: "tab", "aria-selected": String(isFree === free) },
			});
			b.addEventListener("click", () => {
				if (st.free === isFree) return;
				st.free = isFree;
				void this.render();
			});
		}

		const grid = form.createDiv({ cls: "psl-grid" });
		let selB: HTMLSelectElement | null = null;
		let inTopic: HTMLInputElement | null = null;
		let inF: HTMLInputElement | null = null;
		let inT: HTMLInputElement | null = null;

		if (!free) {
			const lbBook = grid.createEl("label", { cls: "psl-field psl-wide" });
			lbBook.createSpan({ text: t("book") });
			selB = lbBook.createEl("select", { cls: "psl-input psl-book" });
			selB.createEl("option", { text: t("chooseBook"), value: "" });

			// گروه‌بندی بر اساس دسته‌بندی
			const groups = new Map<string, Book[]>();
			for (const b of books) {
				const g = b.group || "—";
				if (!groups.has(g)) groups.set(g, []);
				groups.get(g)!.push(b);
			}
			const sorted = [...groups.entries()].sort((a, b) => {
				const na = num(a[0]);
				const nb = num(b[0]);
				if (na != null && nb != null && na !== nb) return nb - na;
				return a[0].localeCompare(b[0], isRtl() ? "fa" : "en");
			});
			for (const [g, arr] of sorted) {
				const og = selB.createEl("optgroup", { attr: { label: g } });
				for (const b of arr) og.createEl("option", { text: b.name, value: b.name });
			}

			const lbFrom = grid.createEl("label", { cls: "psl-field" });
			lbFrom.createSpan({ text: t("fromLabel") });
			inF = lbFrom.createEl("input", { type: "text", cls: "psl-input psl-from", attr: { inputmode: "numeric", autocomplete: "off" } });

			const lbTo = grid.createEl("label", { cls: "psl-field" });
			lbTo.createSpan({ text: t("toLabel") });
			inT = lbTo.createEl("input", {
				type: "text",
				cls: "psl-input psl-to",
				attr: { inputmode: "numeric", autocomplete: "off", placeholder: t("toPlaceholder") },
			});
		} else {
			const lbTopic = grid.createEl("label", { cls: "psl-field psl-wide" });
			lbTopic.createSpan({ text: t("topicLabel") });
			inTopic = lbTopic.createEl("input", {
				type: "text",
				cls: "psl-input",
				attr: { autocomplete: "off", placeholder: t("topicPlaceholder"), list: "psl-topics-dl" },
			});
			const dl = lbTopic.createEl("datalist", { attr: { id: "psl-topics-dl" } });
			const seen = new Set<string>();
			for (let i = snap.rows.length - 1; i >= 0 && seen.size < 20; i--) {
				const r = snap.rows[i];
				if (r.name && r.from == null && r.to == null && !seen.has(r.name)) {
					seen.add(r.name);
					dl.createEl("option", { value: r.name });
				}
			}
			inTopic.value = st.topic ?? "";
		}

		// مدت و ساعت
		const pend = p.timer.state.pending;
		const defDur = pend ? pend.minutes : s.pomMinutes;
		const defTime = pend && pend.dateKey === viewKey ? pend.time : viewKey === nowKey ? hhmm(addMinutes(new Date(), -defDur)) : "";
		const lbDur = grid.createEl("label", { cls: "psl-field" });
		lbDur.createSpan({ text: t("durLabel") });
		const inD = lbDur.createEl("input", { type: "text", cls: "psl-input", attr: { inputmode: "numeric", autocomplete: "off" } });
		inD.value = st.dur ?? String(defDur);
		const lbTime = grid.createEl("label", { cls: "psl-field" });
		lbTime.createSpan({ text: t("timeLabel") });
		const inTm = lbTime.createEl("input", { type: "time", cls: "psl-input" });
		inTm.value = st.time ?? defTime;
		const lbNote = grid.createEl("label", { cls: "psl-field psl-wide" });
		lbNote.createSpan({ text: t("noteLabel") });
		const inN = lbNote.createEl("input", { type: "text", cls: "psl-input", attr: { autocomplete: "off", placeholder: t("notePlaceholder") } });
		inN.value = st.note ?? "";

		const info = form.createDiv({ cls: "psl-info", attr: { "aria-live": "polite" } });

		const act = form.createDiv({ cls: "psl-act" });
		const btn = act.createEl("button", { cls: "psl-go mod-cta", text: t("save") });
		const recentMsg = st.msg && Date.now() - st.msg.t < 15000 ? st.msg : null;
		const msg = form.createDiv({
			cls: "psl-msg" + (recentMsg ? (recentMsg.ok ? " psl-ok" : " psl-bad") : ""),
			text: recentMsg ? recentMsg.text : "",
			attr: { role: "status", "aria-live": "polite" },
		});

		if (!free && books.length === 0) form.createDiv({ cls: "psl-bad", text: t("noBooks") });

		this.renderEntries(panel, snap, viewKey, nowKey);

		// ---------- منطق ----------
		const cur = () => (selB ? books.find((b) => b.name === selB!.value) : undefined);
		const flash = (text: string, ok: boolean) => {
			msg.className = "psl-msg " + (ok ? "psl-ok" : "psl-bad");
			msg.setText(text);
		};
		const chip = (text: string, cls = "") => info.createSpan({ cls: ("psl-chip " + cls).trim(), text });

		const update = () => {
			st.dur = inD.value;
			st.time = inTm.value;
			st.note = inN.value;
			st.t = Date.now();
			info.empty();
			if (free) {
				st.topic = inTopic?.value ?? "";
				return;
			}
			const b = cur();
			const f = num(inF!.value);
			const to = num(inT!.value);
			st.book = selB!.value;
			st.from = inF!.value;
			st.to = inT!.value;
			if (!b) {
				info.createSpan({ cls: "psl-sub", text: t("pickBookHint") });
				return;
			}
			chip(t("range", { s: nf(b.start), e: b.end != null ? nf(b.end) : "؟" }));
			if (f != null && to != null) {
				if (to > f) chip(t("pagesChip", { n: nf(to - f) }), "psl-acc");
				else chip(t("endGtStart"), "psl-bad");
			}
			if (b.end != null) {
				const at = to ?? f ?? b.start;
				if (at > b.end) chip(t("overRange", { e: nf(b.end) }), "psl-bad");
				else chip(t("remaining", { n: nf(b.end - at) }));
			}
		};

		for (const el of [inD, inTm, inN]) el.addEventListener("input", update);
		inTopic?.addEventListener("input", update);

		if (selB && inF && inT) {
			const sel = selB;
			const fromEl = inF;
			const toEl = inT;
			sel.addEventListener("change", () => {
				const b = cur();
				st.fromEdited = false;
				fromEl.value = b ? String(nextStart(b, snap.rows, viewKey)) : "";
				toEl.value = "";
				update();
				if (b) toEl.focus();
			});
			fromEl.addEventListener("input", () => {
				st.fromEdited = true;
				update();
			});
			toEl.addEventListener("input", update);
			toEl.addEventListener("keydown", (e) => {
				if (e.key === "Enter") btn.click();
			});
		}
		inN.addEventListener("keydown", (e) => {
			if (e.key === "Enter") btn.click();
		});

		btn.addEventListener("click", () => {
			void (async () => {
				if (this.busy) return;
				const b = cur();
				const f = selB ? num(inF!.value) : null;
				const to = selB ? num(inT!.value) : null;
				const dur = num(inD.value);
				let name = "";
				if (free) {
					name = sanitizeInline(inTopic?.value ?? "");
					if (!name) return flash(t("needTopic"), false);
				} else {
					if (!b) return flash(t("needBook"), false);
					if (f == null || to == null) return flash(t("needPages"), false);
					if (to <= f) return flash(t("endGtStart"), false);
					name = b.name;
				}
				if (dur == null || dur < 1 || dur > 600) return flash(t("needDuration"), false);

				this.busy = true;
				btn.disabled = true;
				btn.setText(t("saving"));
				try {
					const before = snap.stats.streak;
					const entry: EntryData = {
						book: name,
						from: free ? null : f,
						to: free ? null : to,
						dur,
						time: inTm.value.trim() || null,
						note: inN.value.trim() || null,
					};
					const res = await p.logger.save(entry, keyToDate(viewKey));
					const finished = !free && b && to != null ? await finishIfDone(p, b, to) : false;
					if (p.timer.state.pending) p.timer.clearPending();
					const after = (await p.getSnapshot(keyToDate(viewKey))).stats.streak;

					let text = free
						? t("savedFree", { book: name, dur: nf(dur), p: nf(res.p), goal: nf(s.goalPomodoros) })
						: t("saved", {
								book: name,
								from: nf(f ?? 0),
								to: nf(to ?? 0),
								n: nf((to ?? 0) - (f ?? 0)),
								p: nf(res.p),
								goal: nf(s.goalPomodoros),
						  });
					if (!free && f != null && to != null) {
						const cur = ((to - f) * s.pomMinutes) / dur;
						const prevRow = lastPaceBefore(snap.rows, name, viewKey);
						const pv = prevRow ? paceNorm(prevRow, s) : null;
						text += " · " + t("paceChip", { n: nf(Math.round(cur * 10) / 10), m: nf(s.pomMinutes) });
						if (pv != null) text += " (" + paceDelta(cur, pv).text + ")";
					}
					if (res.p >= s.goalPomodoros) text += t("goalDone");
					if (finished && b) text += t("bookFinished", { book: b.name });
					if (after.current > before.current) {
						const cup = Math.max(1, s.cupEveryDays);
						if (after.current % cup === 0) text += t("cupEarned", { n: nf(after.current) });
						if (after.current > before.record && after.current > 1) text += t("recordNew", { n: nf(after.current) });
					}

					if (!free) {
						st.from = String(to);
						st.fromEdited = true;
						st.to = "";
						if (finished) st.book = "";
					}
					st.dur = undefined;
					st.time = undefined;
					st.note = "";
					st.msg = { t: Date.now(), ok: true, text };
				} catch (e) {
					console.error("PomodoroLogger:", e);
					st.msg = {
						t: Date.now(),
						ok: false,
						text: t("saveError", { msg: e instanceof Error ? e.message : String(e) }),
					};
				} finally {
					this.busy = false;
				}
				await this.render();
			})();
		});

		// ---------- بازگرداندن وضعیت ----------
		if (selB && inF && inT) {
			if (st.book && books.some((b) => b.name === st.book)) {
				selB.value = st.book;
				const b = cur()!;
				inF.value = st.fromEdited && st.from != null ? st.from : String(nextStart(b, snap.rows, viewKey));
				inT.value = st.to ?? "";
			}
		}
		update();
	}

	// ======================= ثبت‌های روز و حذف =======================
	private renderEntries(panel: HTMLElement, snap: Snapshot, viewKey: string, nowKey: string): void {
		const s = this.plugin.settings;
		const sec = panel.createDiv({ cls: "psl-recent" });
		sec.createDiv({ cls: "psl-section-title" }).createEl("b", { text: t("entriesTitle") });

		const rows = snap.rows.filter((r) => r.key === viewKey);
		if (rows.length === 0) {
			sec.createDiv({ cls: "psl-sub", text: t("entriesEmpty") });
			return;
		}
		sec.createDiv({ cls: "psl-sub", text: t("entriesHint") });

		const date = viewKey === nowKey ? t("today") : fmtDate(keyToDate(viewKey), s.useJalali);
		const ul = sec.createEl("ul", { cls: "psl-recent-list" });
		for (const r of [...rows].reverse()) {
			const desc = this.describe(r);
			const li = ul.createEl("li", { cls: "psl-entry" });
			const main = li.createDiv({ cls: "psl-entry-main" });
			if (r.time) main.createSpan({ cls: "psl-entry-time", text: nf(r.time) });
			main.createSpan({ cls: "psl-recent-text", text: desc });
			const meta = li.createDiv({ cls: "psl-entry-meta" });
			meta.createSpan({ cls: "psl-sub", text: fmtMinutes(minutesOf(r, s)) });
			const pace = paceNorm(r, s);
			if (pace != null) {
				const rounded = Math.round(pace * 10) / 10;
				meta.createSpan({ cls: "psl-chip psl-acc", text: t("paceChip", { n: nf(rounded), m: nf(s.pomMinutes) }) });
				const prev = prevPaceRow(snap.rows, r);
				const pv = prev ? paceNorm(prev, s) : null;
				if (pv != null) {
					const d = paceDelta(pace, pv);
					meta.createSpan({ cls: ("psl-chip " + d.cls).trim(), text: d.text });
				}
			}
			if (r.note) meta.createSpan({ cls: "psl-entry-note", text: r.note });
			const del = li.createEl("button", { cls: "psl-del", attr: { "aria-label": t("delAria", { desc }), title: t("del") } });
			setIcon(del, "trash-2");
			del.addEventListener("click", () => {
				new ConfirmModal(
					this.plugin.app,
					t("confirmTitle"),
					t("confirmBody", { desc, date }),
					t("confirmYes"),
					t("confirmNo"),
					() => this.removeRow(r, desc)
				).open();
			});
		}
	}

	private describe(r: PomRow): string {
		if (r.from == null && r.to == null) return t("entryFree", { book: r.name || "؟" });
		return t("entryBook", {
			book: r.name || "؟",
			from: r.from != null ? nf(r.from) : "؟",
			to: r.to != null ? nf(r.to) : "؟",
		});
	}

	/** حذف ثبت، به‌روزرسانی فراداده و در صورت لزوم برگرداندن کتاب به میز مطالعه */
	private async removeRow(r: PomRow, desc: string): Promise<void> {
		const p = this.plugin;
		const st = p.getFormState();
		try {
			await p.logger.remove(r);
			const rows = (await p.getSnapshot()).rows;
			let lastAfter: number | null = null;
			for (const x of rows) if (x.name === r.name && x.to != null) lastAfter = x.to;
			const reopened = await reopenIfUnfinished(p, r.name, r.to, lastAfter);

			if (st.book === r.name) {
				st.fromEdited = false;
				st.from = undefined;
				st.to = "";
			}
			st.msg = { t: Date.now(), ok: true, text: t("removed", { desc }) + (reopened ? t("removedReopen") : "") };
		} catch (e) {
			console.error("PomodoroLogger:", e);
			const code = e instanceof Error ? e.message : String(e);
			const reason = code === "CHANGED" ? t("removeChanged") : code === "FILE_MISSING" ? t("fileMissing") : code;
			st.msg = { t: Date.now(), ok: false, text: t("removeError", { msg: reason }) };
		}
		await this.render();
	}
}
