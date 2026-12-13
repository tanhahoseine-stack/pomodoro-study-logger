import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../src/config";
import { LineFormat, validateTemplate } from "../src/linefmt";
import { setLang } from "../src/i18n";

const fmt = new LineFormat(DEFAULT_SETTINGS.lineFormat);
setLang("en");

describe("LineFormat", () => {
	it("renders and parses a full line", () => {
		const line = fmt.render("", "1", { book: "کتاب الف", from: 10, to: 25, dur: 25, time: "09:30", note: "ok" });
		expect(line).toBe("- [x] 🍅1 [کتاب:: کتاب الف] [از:: 10] [تا:: 25] [مدت:: 25] [ساعت:: 09:30] [نکته:: ok]");
		expect(fmt.parse(line)).toEqual({ book: "کتاب الف", from: 10, to: 25, dur: 25, time: "09:30", note: "ok" });
	});
	it("drops empty optional fields (free topic)", () => {
		const line = fmt.render("", "2", { book: "Review", from: null, to: null, dur: 15, time: null, note: null });
		expect(line).toBe("- [x] 🍅2 [کتاب:: Review] [مدت:: 15]");
		const p = fmt.parse(line)!;
		expect(p.from).toBeNull();
		expect(p.dur).toBe(15);
	});
	it("parses legacy lines without duration", () => {
		const p = fmt.parse("- [x] 🍅۳ [کتاب:: [[Books/X|X]]] [از:: ۱۰] [تا:: ۲۰]")!;
		expect(p).toMatchObject({ book: "X", from: 10, to: 20, dur: null, time: null });
	});
	it("sanitizes brackets in notes", () => {
		const line = fmt.render("", "1", { book: "B", from: 1, to: 2, dur: 5, time: null, note: "a [b]\nc::d" });
		expect(fmt.parse(line)!.note).toBe("a b c:d");
	});
	it("matches empty slots, including legacy templates", () => {
		expect(fmt.matchEmpty("- [ ] 🍅۱ [کتاب:: ] [از:: ] [تا:: ]")).toEqual({ indent: "", index: "۱" });
		expect(fmt.matchEmpty("  - [ ] 🍅۲ [کتاب:: ] [از:: ] [تا:: ] [مدت:: ] [ساعت:: ] [نکته:: ]")).toEqual({ indent: "  ", index: "۲" });
		expect(fmt.matchEmpty("- [ ] 🍅۱ [کتاب:: X] [از:: ] [تا:: ]")).toBeNull();
	});
	it("ignores pomodoro lines inside code fences", () => {
		const text = ["```", "- [x] 🍅1 [کتاب:: A] [از:: 1] [تا:: 2]", "```", "- [x] 🍅1 [کتاب:: B] [از:: 1] [تا:: 2]"].join("\n");
		expect(fmt.parseDocument(text).map((r) => r.p.book)).toEqual(["B"]);
	});
	it("validates templates", () => {
		expect(validateTemplate("- [x] {{book}} {{from}} {{to}}")).toBe(true);
		expect(validateTemplate("- [x] {{book}}")).toBe(false);
	});
});
