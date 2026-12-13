import { describe, expect, it } from "vitest";
import { getLang, setLang, t } from "../src/i18n";
import { fmtDate, nf, sanitizeInline } from "../src/utils";

describe("i18n & utils", () => {
	it("switches language and digits", () => {
		setLang("fa");
		expect(nf(25)).toBe("۲۵");
		expect(t("today")).toBe("امروز");
		setLang("en");
		expect(getLang()).toBe("en");
		expect(nf(25)).toBe("25");
		expect(t("today")).toBe("Today");
		expect(t("timerRound", { n: 1, m: 4 })).toBe("Round 1 of 4");
	});
	it("formats dates in both calendars", () => {
		setLang("en");
		expect(fmtDate(new Date(2026, 0, 5, 12), false)).toContain("2026");
		expect(fmtDate(new Date(2026, 0, 5, 12), true)).toMatch(/Dey|1404|1405/);
	});
	it("sanitizes inline text", () => {
		expect(sanitizeInline(" a [b]\n c::d ")).toBe("a b c:d");
	});
});
