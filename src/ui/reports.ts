import type PomodoroPlugin from "../../main";
import { listAllBooks } from "../books";
import { I18nKey, isRtl, t } from "../i18n";
import { bookStats, hourHistogram, levelOf, paceReport, Snapshot, trendSeries, Totals } from "../stats";
import { addDays, dateKey, fmtDate, keyToDate, nf, weekdayName, weekStartOf } from "../utils";

/** نمایش دقیقه به‌صورت «۲ ساعت و ۱۵ دقیقه» */
export function fmtMinutes(min: number): string {
	min = Math.round(min);
	if (min < 60) return t("minutes", { n: nf(min) });
	const h = Math.floor(min / 60);
	const m = min % 60;
	return m ? t("hoursMinutes", { h: nf(h), m: nf(m) }) : t("hours", { h: nf(h) });
}

/** نوار پیشرفت باریک */
export function meter(parent: HTMLElement, pct: number, cls = ""): HTMLElement {
	const m = parent.createDiv({
		cls: ("psl-meter " + cls).trim(),
		attr: { role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(pct)) },
	});
	const fill = m.createDiv({ cls: "psl-meter-fill" });
	fill.setCssProps({ "--w": "0%" });
	window.requestAnimationFrame(() => fill.setCssProps({ "--w": `${Math.min(100, Math.max(0, pct))}%` }));
	return m;
}

// ======================= تب «گزارش» =======================
export function renderStats(
	panel: HTMLElement,
	p: PomodoroPlugin,
	snap: Snapshot,
	trendDays: number,
	onTrendDays: (n: number) => void
): void {
	const s = p.settings;
	const st = snap.stats;

	const head = panel.createDiv({ cls: "psl-section-title" });
	head.createEl("b", { text: t("statsTitle") });

	const table = panel.createEl("table", { cls: "psl-table" });
	const thead = table.createEl("thead").createEl("tr");
	thead.createEl("th");
	for (const k of ["colPoms", "colTime", "colPages"] as I18nKey[]) thead.createEl("th", { text: t(k) });
	const body = table.createEl("tbody");
	const rows: [I18nKey, Totals][] = [
		["rowDay", st.day],
		["rowWeek", st.week],
		["rowMonth", st.month],
		["rowTotal", st.total],
	];
	for (const [label, v] of rows) {
		const tr = body.createEl("tr");
		tr.createEl("th", { text: t(label), attr: { scope: "row" } });
		tr.createEl("td", { text: nf(v.poms) });
		tr.createEl("td", { text: fmtMinutes(v.minutes) });
		tr.createEl("td", { text: nf(v.pages) });
	}

	// هدف‌های هفتگی و ماهانه
	const goals: [I18nKey, number, number][] = [
		["goalWeek", st.week.poms, s.goalWeekPoms],
		["goalMonth", st.month.poms, s.goalMonthPoms],
	];
	const active = goals.filter((g) => g[2] > 0);
	if (active.length) {
		const box = panel.createDiv({ cls: "psl-goals" });
		for (const [label, done, goal] of active) {
			const row = box.createDiv({ cls: "psl-goal" });
			const top = row.createDiv({ cls: "psl-goal-top" });
			top.createSpan({ text: t(label) });
			top.createSpan({ cls: "psl-sub", text: t("goalOf", { a: nf(done), b: nf(goal) }) });
			meter(row, (done / goal) * 100, done >= goal ? "is-done" : "");
		}
	}

	renderTrend(panel, p, snap, trendDays, onTrendDays);
	renderPace(panel, p, snap);
	renderHours(panel, snap);
}

function renderTrend(
	panel: HTMLElement,
	p: PomodoroPlugin,
	snap: Snapshot,
	trendDays: number,
	onTrendDays: (n: number) => void
): void {
	const s = p.settings;
	const head = panel.createDiv({ cls: "psl-section-title" });
	head.createEl("b", { text: t("trendTitle") });
	const chips = head.createDiv({ cls: "psl-chips" });
	for (const n of [14, 30, 90]) {
		const b = chips.createEl("button", { cls: "psl-chip-btn" + (n === trendDays ? " is-on" : ""), text: t("trendDays", { n: nf(n) }) });
		b.addEventListener("click", () => onTrendDays(n));
	}

	const series = trendSeries(snap.stats.days, snap.refKey, trendDays);
	const goalMin = s.goalPomodoros * s.pomMinutes;
	const maxVal = Math.max(goalMin, ...series.map((x) => Math.max(x.minutes, x.avg)), 1) * 1.1;
	const W = 320;
	const H = 120;
	const padT = 6;
	const padB = 2;
	const scale = (H - padT - padB) / maxVal;
	const n = series.length;
	const slot = W / n;
	const bw = Math.max(1.5, slot * 0.66);
	const rtl = isRtl();

	const box = panel.createDiv({ cls: "psl-chart" });
	const svg = box.createSvg("svg", {
		cls: "psl-trend",
		attr: { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", role: "img", "aria-label": t("trendTitle") },
	});
	const xAt = (i: number) => (rtl ? n - 1 - i : i) * slot;
	series.forEach((pt, i) => {
		const h = Math.max(pt.minutes > 0 ? 2 : 0, pt.minutes * scale);
		const rect = svg.createSvg("rect", {
			cls: pt.key === snap.refKey ? ["psl-trend-bar", "is-ref"] : ["psl-trend-bar"],
			attr: { x: (xAt(i) + (slot - bw) / 2).toFixed(2), y: (H - padB - h).toFixed(2), width: bw.toFixed(2), height: h.toFixed(2), rx: 1.5 },
		});
		const date = fmtDate(keyToDate(pt.key), s.useJalali);
		rect.createSvg("title").textContent = `${date}: ${t("colPoms")} ${nf(pt.poms)} · ${fmtMinutes(pt.minutes)}`;
	});
	const gy = (H - padB - goalMin * scale).toFixed(2);
	svg.createSvg("line", { cls: "psl-goal-line", attr: { x1: 0, x2: W, y1: gy, y2: gy } });
	const pts = series.map((pt, i) => `${(xAt(i) + slot / 2).toFixed(2)},${(H - padB - pt.avg * scale).toFixed(2)}`).join(" ");
	svg.createSvg("polyline", { cls: "psl-avg-line", attr: { points: pts } });

	const legend = box.createDiv({ cls: "psl-legend psl-legend-wrap" });
	legend.createSpan({ cls: "psl-key psl-key-bar", text: t("colTime") });
	legend.createSpan({ cls: "psl-key psl-key-avg", text: t("trendAvg") });
	legend.createSpan({ cls: "psl-key psl-key-goal", text: t("trendGoal") });

	const total = series.reduce((a, x) => a + x.minutes, 0);
	panel.createDiv({ cls: "psl-sub", text: t("trendTotal", { time: fmtMinutes(total), avg: fmtMinutes(total / n) }) });
}

function renderHours(panel: HTMLElement, snap: Snapshot): void {
	const head = panel.createDiv({ cls: "psl-section-title" });
	head.createEl("b", { text: t("hourTitle") });
	const { bins, best, counted } = hourHistogram(snap.rows);
	if (!counted) {
		panel.createDiv({ cls: "psl-sub", text: t("hourNone") });
		return;
	}
	const max = Math.max(...bins);
	const box = panel.createDiv({ cls: "psl-hours", attr: { role: "img", "aria-label": t("hourTitle") } });
	bins.forEach((v, h) => {
		const col = box.createDiv({ cls: "psl-hour" + (h === best ? " is-best" : ""), attr: { title: `${nf(String(h).padStart(2, "0"))}:${nf("00")} — ${nf(v)}` } });
		const bar = col.createDiv({ cls: "psl-hour-bar" });
		bar.setCssProps({ "--h": `${v ? Math.max(8, (v / max) * 100) : 0}%` });
	});
	const axis = panel.createDiv({ cls: "psl-hours-axis" });
	for (const h of [0, 6, 12, 18, 23]) axis.createSpan({ text: nf(h) });
	if (best != null) panel.createDiv({ cls: "psl-sub", text: t("hourBest", { h: `${nf(String(best).padStart(2, "0"))}:${nf("00")}` }) });
}

/** گرد کردن تا یک رقم اعشار */
const r1 = (x: number): number => Math.round(x * 10) / 10;

/** متن مقایسه‌ی سرعت با جلسه‌ی قبل (هر دو بر حسب صفحه در یک پومودورو)؛ cls برای رنگ */
export function paceDelta(cur: number, prev: number): { text: string; cls: string } {
	const d = r1(cur - prev);
	if (Math.abs(d) < 0.1) return { text: t("paceSame"), cls: "" };
	return d > 0 ? { text: t("paceUp", { n: nf(d) }), cls: "psl-pace-up" } : { text: t("paceDown", { n: nf(Math.abs(d)) }), cls: "psl-pace-down" };
}

/** سرعت مطالعه: میانگین‌ها، روند هفتگی، بهترین جلسه و نمودار آخرین جلسه‌ها */
function renderPace(panel: HTMLElement, p: PomodoroPlugin, snap: Snapshot): void {
	const s = p.settings;
	panel.createDiv({ cls: "psl-section-title" }).createEl("b", { text: t("paceTitle") });
	const rep = paceReport(snap.rows, s, keyToDate(snap.refKey));
	if (rep.total == null) {
		panel.createDiv({ cls: "psl-sub", text: t("paceNone") });
		return;
	}

	const cards = panel.createDiv({ cls: "psl-cards psl-pace-cards" });
	const cell = (label: string, v: number | null) => {
		const c = cards.createDiv({ cls: "psl-card" });
		c.createDiv({ cls: "psl-card-label", text: label });
		c.createDiv({ cls: "psl-card-value", text: v == null ? "—" : nf(r1(v)) });
		c.createDiv({ cls: "psl-sub", text: t("perHour", { n: "" }).trim() });
	};
	cell(t("rowDay"), rep.day);
	cell(t("rowWeek"), rep.week);
	cell(t("rowMonth"), rep.month);
	cell(t("rowTotal"), rep.total);

	if (rep.change != null) {
		const up = rep.change >= 0;
		const d = `${up ? "▲" : "▼"} ${nf(Math.round(Math.abs(rep.change)))}${isRtl() ? "٪" : "%"}`;
		const line = panel.createDiv({ cls: "psl-sub" });
		line.createSpan({ text: t("paceChange", { d: "" }) });
		line.createSpan({ cls: up ? "psl-pace-up" : "psl-pace-down", text: d });
	} else {
		panel.createDiv({ cls: "psl-sub", text: t("paceChangeNone") });
	}

	if (rep.best) {
		const b = rep.best;
		panel.createDiv({
			cls: "psl-sub",
			text: t("paceBest", {
				n: nf(r1(b.value)),
				m: nf(s.pomMinutes),
				book: b.row.name,
				date: fmtDate(keyToDate(b.row.key), s.useJalali),
			}),
		});
	}

	if (rep.recent.length > 1) {
		panel.createDiv({ cls: "psl-sub", text: t("paceRecent", { m: nf(s.pomMinutes) }) });
		const max = Math.max(...rep.recent.map((x) => x.value), 0.1);
		const box = panel.createDiv({ cls: "psl-pace-bars", attr: { role: "img", "aria-label": t("paceTitle") } });
		rep.recent.forEach((x, i) => {
			const col = box.createDiv({
				cls: i === rep.recent.length - 1 ? ["psl-pace-col", "is-last"] : ["psl-pace-col"],
				attr: { title: `${fmtDate(keyToDate(x.row.key), s.useJalali)} — ${x.row.name}: ${nf(r1(x.value))}` },
			});
			col.createDiv({ cls: "psl-pace-val", text: nf(r1(x.value)) });
			const bar = col.createDiv({ cls: "psl-pace-bar" });
			bar.setCssProps({ "--h": `${Math.max(6, (x.value / max) * 100)}%` });
		});
	}
}

// ======================= تب «کتاب‌ها» =======================
export function renderBooks(panel: HTMLElement, p: PomodoroPlugin, snap: Snapshot): void {
	const s = p.settings;
	const books = listAllBooks(p);
	const all = bookStats(snap.rows, books, s, new Date());
	const withBook = all.filter((b) => b.book);
	const topics = all.filter((b) => !b.book);

	panel.createDiv({ cls: "psl-section-title" }).createEl("b", { text: t("booksTitle") });
	if (all.length === 0) {
		panel.createDiv({ cls: "psl-sub", text: t("booksEmpty") });
		return;
	}

	const list = panel.createDiv({ cls: "psl-books" });
	for (const b of withBook) {
		const bk = b.book!;
		const card = list.createDiv({ cls: "psl-book-card" + (bk.onDesk ? "" : " is-off") });
		const top = card.createDiv({ cls: "psl-book-top" });
		top.createEl("b", { text: b.name });
		top.createSpan({ cls: "psl-badge" + (bk.onDesk ? " is-on" : ""), text: bk.onDesk ? t("bookOnDesk") : t("bookOff") });

		if (b.percent != null) {
			const row = card.createDiv({ cls: "psl-book-row" });
			meter(row, b.percent, b.percent >= 100 ? "is-done" : "");
			row.createSpan({ cls: "psl-pct", text: `${nf(Math.round(b.percent))}${isRtl() ? "٪" : "%"}` });
			const at = Math.max(bk.start, b.lastPage ?? bk.start);
			card.createDiv({
				cls: "psl-sub",
				text: b.percent >= 100 ? t("bookDone") : `${t("range", { s: nf(bk.start), e: nf(bk.end ?? 0) })} · ${t("bookLeft", { n: nf((bk.end ?? at) - at) })}`,
			});
		} else {
			card.createDiv({ cls: "psl-sub", text: t("bookNoRange") });
		}

		card.createDiv({ cls: "psl-sub", text: t("bookStats", { poms: nf(b.poms), time: fmtMinutes(b.minutes), pages: nf(b.pages) }) });
		if (b.pph != null) card.createDiv({ cls: "psl-sub", text: t("bookPace", { n: nf(Math.round(b.pph * 10) / 10) }) });
		if (b.percent != null && b.percent < 100) {
			card.createDiv({
				cls: "psl-sub psl-eta",
				text:
					b.etaDays != null
						? t("bookEta", { n: nf(b.etaDays), date: fmtDate(addDays(new Date(), b.etaDays), s.useJalali) })
						: t("bookEtaNone"),
			});
		}
	}

	if (topics.length) {
		panel.createDiv({ cls: "psl-section-title" }).createEl("b", { text: t("topicsTitle") });
		const ul = panel.createEl("ul", { cls: "psl-topics" });
		for (const b of topics) {
			const li = ul.createEl("li");
			li.createSpan({ cls: "psl-topic-name", text: b.name });
			li.createSpan({ cls: "psl-sub", text: `${nf(b.poms)} · ${fmtMinutes(b.minutes)}${b.pages ? ` · ${nf(b.pages)} ${t("colPages")}` : ""}` });
		}
	}
}

// ======================= تب «استمرار» =======================
function card(parent: HTMLElement, icon: string, label: string, value: string, sub = ""): void {
	const c = parent.createDiv({ cls: "psl-card" });
	c.createDiv({ cls: "psl-card-label", text: `${icon} ${label}` });
	c.createDiv({ cls: "psl-card-value", text: value });
	if (sub) c.createDiv({ cls: "psl-sub", text: sub });
}

export function renderStreak(panel: HTMLElement, p: PomodoroPlugin, snap: Snapshot): void {
	const s = p.settings;
	const st = snap.stats.streak;
	const cupEvery = Math.max(1, s.cupEveryDays);

	const cards = panel.createDiv({ cls: "psl-cards" });
	card(cards, "🔥", t("streakCurrent"), t("days", { n: nf(st.current) }));
	card(
		cards,
		"🏆",
		t("streakRecord"),
		t("days", { n: nf(st.record) }),
		st.recordEnd ? t("recordOn", { date: fmtDate(keyToDate(st.recordEnd), s.useJalali) }) : ""
	);
	card(
		cards,
		"🥇",
		t("cups"),
		st.cups ? "🏆".repeat(Math.min(st.cups, 8)) + (st.cups > 8 ? ` ×${nf(st.cups)}` : "") : t("cupsNone"),
		t("cupsHint", { n: nf(cupEvery) })
	);

	// پیشرفت تا کاپ بعدی
	const into = st.current % cupEvery;
	const full = st.current > 0 && into === 0;
	const filled = full ? cupEvery : into;
	const chain = panel.createDiv({ cls: "psl-chain", attr: { role: "img", "aria-label": `${filled}/${cupEvery}` } });
	for (let i = 0; i < cupEvery; i++) chain.createSpan({ cls: "psl-dot" + (i < filled ? " is-on" : "") });
	chain.createSpan({ cls: "psl-chain-cup", text: "🏆" });

	let hint: string;
	if (st.current === 0) hint = t("streakNone");
	else if (full) hint = t("cupJustEarned");
	else hint = t("nextCup", { n: nf(cupEvery - into) });
	if (st.current > 0 && !st.todayDone) hint += " " + t("keepChain");
	panel.createDiv({ cls: "psl-sub", text: hint, attr: { "aria-live": "polite" } });

	if (s.restDays.length) {
		const names = [...s.restDays].sort((a, b) => ((a - s.weekStart + 7) % 7) - ((b - s.weekStart + 7) % 7)).map((d) => weekdayName(d));
		panel.createDiv({ cls: "psl-sub", text: t("restNote", { d: names.join(isRtl() ? "، " : ", ") }) });
	}

	renderHeatmap(panel, p, snap);
}

/** نقشه‌ی گرمایی؛ هر ستون یک هفته، هر ردیف یک روز هفته (جهت ستون‌ها از جهت صفحه پیروی می‌کند) */
function renderHeatmap(panel: HTMLElement, p: PomodoroPlugin, snap: Snapshot): void {
	const s = p.settings;
	const weeks = Math.min(53, Math.max(4, s.heatmapWeeks));
	panel.createDiv({ cls: "psl-section-title" }).createEl("b", { text: t("heatTitle") });

	const grid = panel.createDiv({ cls: "psl-heat", attr: { role: "img", "aria-label": t("heatTitle") } });
	grid.setCssProps({ "--psl-weeks": String(weeks) });

	const now = new Date();
	now.setHours(12, 0, 0, 0);
	const todayKey = dateKey(now);
	const start = addDays(weekStartOf(now, s.weekStart), -(weeks - 1) * 7);

	for (let i = 0; i < weeks * 7; i++) {
		const d = addDays(start, i);
		const key = dateKey(d);
		if (key > todayKey) {
			grid.createDiv({ cls: "psl-cell psl-future" });
			continue;
		}
		const poms = snap.stats.days.get(key)?.poms ?? 0;
		const date = fmtDate(d, s.useJalali);
		const tip = poms ? t("cellTip", { date, n: nf(poms) }) : t("cellTipNone", { date });
		grid.createDiv({
			cls: `psl-cell psl-lv${levelOf(poms, s.goalPomodoros)}`,
			attr: { title: tip, "aria-label": tip },
		});
	}

	const legend = panel.createDiv({ cls: "psl-legend" });
	legend.createSpan({ cls: "psl-sub", text: t("legendLess") });
	for (let lv = 0; lv <= 4; lv++) legend.createSpan({ cls: `psl-cell psl-lv${lv}` });
	legend.createSpan({ cls: "psl-sub", text: t("legendMore") });
}
