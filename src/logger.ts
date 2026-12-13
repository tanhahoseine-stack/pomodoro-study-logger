import { normalizePath, TFile } from "obsidian";
import type PomodoroPlugin from "../main";
import type { PomRow } from "./history";
import { fenceMask, PomValues } from "./linefmt";
import { t } from "./i18n";
import { dateKey, ensureFolder, jalaliYear, nf, pad } from "./utils";

export interface DayStats {
	p: number; // تعداد پومودورو
	g: number; // صفحات خوانده‌شده
	m: number; // دقایق مطالعه
}

/** مقدارهای یک ثبت جدید */
export type EntryData = PomValues;

/** جایگزینی توکن‌های تاریخ در الگوی مسیر/نام فایل */
function fillTokens(pattern: string, now: Date, useJalali: boolean): string {
	const y = String(now.getFullYear());
	return pattern
		.replace(/\{\{date\}\}/g, dateKey(now))
		.replace(/\{\{jyear\}\}/g, useJalali ? jalaliYear(now) : y)
		.replace(/\{\{year\}\}/g, y)
		.replace(/\{\{month\}\}/g, pad(now.getMonth() + 1))
		.replace(/\{\{day\}\}/g, pad(now.getDate()));
}

export class PomodoroLogger {
	constructor(private plugin: PomodoroPlugin) {}

	/** مسیر یادداشت روزانه‌ی تاریخ داده‌شده بر اساس تنظیمات */
	dailyPath(date: Date): { dir: string; path: string } {
		const s = this.plugin.settings;
		const dir = normalizePath(fillTokens(s.dailyFolder, date, s.useJalali));
		const name = fillTokens(s.dailyFileName, date, s.useJalali);
		return { dir, path: normalizePath(`${dir}/${name}.md`) };
	}

	/**
	 * درج خط پومودورو: اولین جای خالی؛ وگرنه بعد از آخرین پومودورو «داخل بخش گزارش»؛
	 * وگرنه زیر عنوان گزارش. خط‌های داخل بلوک کد نادیده گرفته می‌شوند.
	 */
	addPomLine(text: string, e: EntryData): string {
		const { fmt, settings } = this.plugin;
		const nl = text.includes("\r\n") ? "\r\n" : "\n";
		const lines = text.split(nl);
		const mask = fenceMask(lines);

		const emptyIdx = lines.findIndex((l, i) => !mask[i] && fmt.matchEmpty(l) !== null);
		if (emptyIdx >= 0) {
			const m = fmt.matchEmpty(lines[emptyIdx])!;
			lines[emptyIdx] = fmt.render(m.indent, m.index, e);
			return lines.join(nl);
		}

		// محدوده‌ی بخش گزارش
		const heading = settings.reportHeading.trim();
		const hIdx = lines.findIndex((l, i) => !mask[i] && l.trim() === heading);
		let lo = 0;
		let hi = lines.length;
		if (hIdx >= 0) {
			lo = hIdx + 1;
			const level = heading.match(/^#+/)?.[0].length ?? 0;
			for (let i = hIdx + 1; i < lines.length; i++) {
				if (mask[i]) continue;
				const hm = lines[i].match(/^(#{1,6})\s/);
				if (hm && level > 0 && hm[1].length <= level) {
					hi = i;
					break;
				}
			}
		}

		let lastPom = -1;
		let count = 0;
		for (let i = lo; i < hi; i++) {
			if (!mask[i] && fmt.isAny(lines[i])) {
				lastPom = i;
				count++;
			}
		}
		const line = fmt.render("", nf(count + 1), e);

		if (lastPom >= 0) {
			lines.splice(lastPom + 1, 0, line);
		} else if (hIdx >= 0) {
			if ((lines[hIdx + 1] ?? "").trim() === "") lines.splice(hIdx + 2, 0, line);
			else lines.splice(hIdx + 1, 0, "", line);
		} else {
			lines.push("", settings.reportHeading, "", line);
		}
		return lines.join(nl);
	}

	/** آمار روزانه از روی خطوط انجام‌شده */
	dayStats(text: string): DayStats {
		const { fmt, settings } = this.plugin;
		let p = 0;
		let g = 0;
		let m = 0;
		for (const { p: r } of fmt.parseDocument(text)) {
			p++;
			m += r.dur ?? settings.pomMinutes;
			if (r.from != null && r.to != null && r.to > r.from) g += r.to - r.from;
		}
		return { p, g, m };
	}

	private async writeMeta(file: TFile, st: DayStats): Promise<void> {
		const s = this.plugin.settings;
		await this.plugin.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
			fm[s.pomCountField] = st.p;
			fm[s.pagesField] = st.g;
			fm[s.minutesField] = st.m;
		});
	}

	/** ثبت پومودورو در یادداشت روزانه‌ی تاریخ داده‌شده (پیش‌فرض: امروز) و به‌روزرسانی فراداده */
	async save(entry: EntryData, date: Date = new Date()): Promise<DayStats> {
		const { app, settings: s } = this.plugin;
		const { dir, path } = this.dailyPath(date);

		const existing = app.vault.getAbstractFileByPath(path);
		let target: TFile;
		if (existing instanceof TFile) {
			target = existing;
		} else {
			await ensureFolder(app, dir);
			const tpl = app.vault.getAbstractFileByPath(normalizePath(s.templatePath));
			const body =
				tpl instanceof TFile
					? await app.vault.read(tpl)
					: `---\ntype: daily\ntags:\n  - ${t("dailyTag")}\n---\n\n${s.reportHeading}\n\n`;
			target = await app.vault.create(path, body);
		}

		let newText = "";
		await app.vault.process(target, (txt) => (newText = this.addPomLine(txt, entry)));
		const st = this.dayStats(newText);
		await this.writeMeta(target, st);
		this.plugin.history.invalidate(target.path);
		return st;
	}

	/**
	 * حذف یک پومودوروی ثبت‌شده. قبل از حذف بررسی می‌شود خط هنوز همان است
	 * (اگر کاربر یادداشت را ویرایش کرده باشد، خطای CHANGED می‌دهد).
	 */
	async remove(row: PomRow): Promise<DayStats> {
		const { app, fmt } = this.plugin;
		const file = app.vault.getAbstractFileByPath(row.path);
		if (!(file instanceof TFile)) throw new Error("FILE_MISSING");

		let newText = "";
		let removed = false as boolean;
		await app.vault.process(file, (text) => {
			const nl = text.includes("\r\n") ? "\r\n" : "\n";
			const lines = text.split(/\r?\n/);
			const ln = lines[row.i];
			const p = ln !== undefined ? fmt.parse(ln) : null;
			if (
				!p ||
				p.book !== row.name ||
				p.from !== row.from ||
				p.to !== row.to ||
				p.dur !== row.dur ||
				p.time !== row.time
			)
				return text;
			lines.splice(row.i, 1);
			removed = true;
			newText = lines.join(nl);
			return newText;
		});
		if (!removed) throw new Error("CHANGED");

		const st = this.dayStats(newText);
		await this.writeMeta(file, st);
		this.plugin.history.invalidate(file.path);
		return st;
	}
}
