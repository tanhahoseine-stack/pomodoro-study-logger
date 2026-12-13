import { bookKey, escapeRegExp, num, sanitizeInline, toEn } from "./utils";

export const REQUIRED_PLACEHOLDERS = ["{{book}}", "{{from}}", "{{to}}"];

export function validateTemplate(tpl: string): boolean {
	return REQUIRED_PLACEHOLDERS.every((k) => tpl.includes(k));
}

/** مقدارهای یک خط پومودورو (فیلدهای اختیاری ممکن است null باشند) */
export interface PomValues {
	book: string;
	from: number | null;
	to: number | null;
	dur: number | null; // دقیقه
	time: string | null; // HH:MM
	note: string | null;
}

export type ParsedPom = PomValues;

type FieldName = "book" | "from" | "to" | "dur" | "time" | "note";

const FIELD_RE = "book|from|to|dur|time|note";
const DEFAULT_LABELS: Record<FieldName, string> = {
	book: "کتاب",
	from: "از",
	to: "تا",
	dur: "مدت",
	time: "ساعت",
	note: "نکته",
};

/** شاخص خط‌هایی که داخل بلوک کد (``` یا ~~~) هستند */
export function fenceMask(lines: string[]): boolean[] {
	let fence: string | null = null;
	return lines.map((ln) => {
		const m = ln.match(/^\s*(```|~~~)/);
		if (m) {
			if (fence === null) fence = m[1];
			else if (fence === m[1]) fence = null;
			return true;
		}
		return fence !== null;
	});
}

/**
 * قالب خط پومودورو را به الگوهای regex تبدیل می‌کند تا هم نوشتن و هم خواندن
 * (تاریخچه، آمار روزانه، پر کردن جای خالی) با یک منبع واحد انجام شود.
 */
export class LineFormat {
	private body: string;
	private labels: Record<FieldName, string> = { ...DEFAULT_LABELS };
	private doneRe: RegExp;
	private anyRe: RegExp;
	private emptyRe: RegExp;

	constructor(template: string) {
		this.body = template.replace(/^\s*[-*+]\s*\[.\]\s*/, "").trim();

		// نام برچسب فیلدها را از خود قالب بیرون می‌کشیم: [کتاب:: {{book}}]
		const re = new RegExp(`\\[([^[\\]:]+?)::\\s*\\{\\{(${FIELD_RE})\\}\\}\\s*\\]`, "g");
		let m: RegExpExecArray | null;
		while ((m = re.exec(this.body))) this.labels[m[2] as FieldName] = m[1].trim();

		const marker = escapeRegExp(this.body.split("{{")[0].trim());
		this.doneRe = new RegExp(`^\\s*[-*+]\\s*\\[[xX]\\]\\s*${marker}`);
		this.anyRe = new RegExp(`^\\s*[-*+]\\s*\\[.\\]\\s*${marker}`);

		// الگوی خطِ خالی: همان قالب با مقدارهای تهی و چک‌باکس خالی.
		// فیلدهای مدت/ساعت/نکته اختیاری‌اند تا الگوهای روزانه‌ی قدیمی هم کار کنند.
		const optSplit = /(\s*\[[^[\]:]+?::\s*\{\{(?:dur|time|note)\}\}\s*\])/;
		const optFull = /^\s*\[([^[\]:]+?)::\s*\{\{(?:dur|time|note)\}\}\s*\]$/;
		const pattern = this.body
			.split(optSplit)
			.map((chunk) => {
				const o = chunk.match(optFull);
				if (o) return `(?:\\s*\\[${escapeRegExp(o[1].trim())}::\\s*\\])?`;
				return chunk
					.split(/(\{\{\w+\}\})/)
					.map((part) => {
						const ph = part.match(/^\{\{(\w+)\}\}$/);
						if (ph) return ph[1] === "index" ? "(?<idx>\\S*)" : "\\s*";
						return escapeRegExp(part).replace(/\s+/g, "\\s*");
					})
					.join("");
			})
			.join("");
		this.emptyRe = new RegExp(`^(?<indent>\\s*)[-*+]\\s*\\[\\s\\]\\s*${pattern}\\s*$`);
	}

	/** آیا خط، پومودوروی انجام‌شده است؟ */
	isDone(line: string): boolean {
		return this.doneRe.test(line);
	}

	/** آیا خط، چک‌لیست پومودورو (انجام‌شده یا نه) است؟ */
	isAny(line: string): boolean {
		return this.anyRe.test(line);
	}

	/** اگر خط، جای خالی پومودورو باشد، تورفتگی و برچسب شماره را برمی‌گرداند */
	matchEmpty(line: string): { indent: string; index: string } | null {
		const m = line.match(this.emptyRe);
		if (!m) return null;
		return { indent: m.groups?.indent ?? "", index: m.groups?.idx ?? "" };
	}

	/** ساخت خط انجام‌شده؛ فیلدهای اختیاریِ خالی کلاً حذف می‌شوند */
	render(indent: string, index: string, v: PomValues): string {
		let body = this.body;
		const put = (name: FieldName, val: string | null, optional: boolean) => {
			const empty = val === null || val === "";
			if (empty && optional) {
				const seg = new RegExp(`\\s*\\[${escapeRegExp(this.labels[name])}::\\s*\\{\\{${name}\\}\\}\\s*\\]`, "g");
				body = body.replace(seg, "");
			}
			body = body.replace(new RegExp(`\\{\\{${name}\\}\\}`, "g"), () => val ?? "");
		};
		put("book", v.book, false);
		put("from", v.from == null ? null : String(v.from), true);
		put("to", v.to == null ? null : String(v.to), true);
		put("dur", v.dur == null ? null : String(v.dur), true);
		put("time", v.time, true);
		put("note", v.note ? sanitizeInline(v.note) : null, true);
		body = body.replace(/\{\{index\}\}/g, () => index);
		return `${indent}- [x] ${body}`.replace(/\s+$/, "");
	}

	private field(line: string, label: string): string | null {
		const re = new RegExp(`\\[${escapeRegExp(label)}::\\s*((?:\\[\\[.*?\\]\\]|[^\\]])*)\\]`);
		const m = line.match(re);
		return m ? m[1].trim() : null;
	}

	/** خواندن مقدارها از یک خط انجام‌شده */
	parse(line: string): ParsedPom | null {
		if (!this.isDone(line)) return null;
		const time = toEn(this.field(line, this.labels.time) ?? "").match(/(\d{1,2}):(\d{2})/);
		const note = this.field(line, this.labels.note);
		return {
			book: bookKey(this.field(line, this.labels.book)),
			from: num(this.field(line, this.labels.from)),
			to: num(this.field(line, this.labels.to)),
			dur: num(this.field(line, this.labels.dur)),
			time: time ? `${time[1].padStart(2, "0")}:${time[2]}` : null,
			note: note ? note : null,
		};
	}

	/** همه‌ی پومودوروهای انجام‌شده‌ی یک متن (بدون خط‌های داخل بلوک کد) */
	parseDocument(text: string): { i: number; p: ParsedPom }[] {
		const lines = text.split(/\r?\n/);
		const mask = fenceMask(lines);
		const out: { i: number; p: ParsedPom }[] = [];
		lines.forEach((ln, i) => {
			if (mask[i]) return;
			const p = this.parse(ln);
			if (p) out.push({ i, p });
		});
		return out;
	}
}
