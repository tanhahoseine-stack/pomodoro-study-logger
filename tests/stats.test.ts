import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../src/config";
import type { PomRow } from "../src/history";
import { bookStats, computeStats, computeStreak, groupByDay, hourHistogram, lastPaceBefore, paceNorm, paceReport, prevPaceRow, trendSeries } from "../src/stats";

const s = { ...DEFAULT_SETTINGS, restDays: [] as number[], cupEveryDays: 3, useJalali: false, weekStart: 1 };
const row = (key: string, extra: Partial<PomRow> = {}): PomRow => ({
	key, path: key, i: 0, name: "B", from: 1, to: 11, dur: 25, time: null, note: null, ...extra,
});

describe("stats", () => {
	it("uses real durations with fallback", () => {
		const d = groupByDay([row("2026-01-05", { dur: 50 }), row("2026-01-05", { dur: null })], s);
		expect(d.get("2026-01-05")).toEqual({ poms: 2, pages: 20, minutes: 75 });
	});
	it("computes day/week/month relative to a reference day", () => {
		const rows = [row("2026-01-05"), row("2026-01-06"), row("2026-01-20"), row("2025-12-31")];
		const st = computeStats(rows, s, new Date(2026, 0, 6, 12), new Date(2026, 0, 6, 12));
		expect(st.day.poms).toBe(1);
		expect(st.week.poms).toBe(2); // Mon 5 – Sun 11
		expect(st.month.poms).toBe(3);
		expect(st.total.poms).toBe(4);
	});
	it("streak counts consecutive days and cups", () => {
		const days = groupByDay(["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04"].map((k) => row(k)), s);
		const r = computeStreak(days, s, "2026-01-04");
		expect(r).toMatchObject({ current: 4, record: 4, cups: 1, todayDone: true });
	});
	it("streak stays alive until end of today but breaks after a gap", () => {
		const days = groupByDay([row("2026-01-01"), row("2026-01-02")], s);
		expect(computeStreak(days, s, "2026-01-03").current).toBe(2);
		expect(computeStreak(days, s, "2026-01-04").current).toBe(0);
	});
	it("rest days do not break the streak", () => {
		// 2026-01-02 is Friday (5); rest on Friday
		const withRest = { ...s, restDays: [5] };
		const days = groupByDay([row("2026-01-01"), row("2026-01-03")], withRest); // Thu, Sat
		expect(computeStreak(days, withRest, "2026-01-03").current).toBe(2);
		expect(computeStreak(days, s, "2026-01-03").current).toBe(1);
	});
	it("builds trend series with 7-day average", () => {
		const days = groupByDay([row("2026-01-10", { dur: 70 })], s);
		const pts = trendSeries(days, "2026-01-12", 3);
		expect(pts.map((p) => p.key)).toEqual(["2026-01-10", "2026-01-11", "2026-01-12"]);
		expect(pts[0].avg).toBeCloseTo(10);
		expect(pts[2].minutes).toBe(0);
	});
	it("histograms hours", () => {
		const h = hourHistogram([row("2026-01-01", { time: "09:10" }), row("2026-01-01", { time: "09:50" }), row("2026-01-01", { time: "21:00" }), row("2026-01-01")]);
		expect(h.best).toBe(9);
		expect(h.counted).toBe(3);
	});
	it("book stats: percent, pace, eta", () => {
		const now = new Date(2026, 0, 14, 12);
		const book = { name: "B", path: "B.md", start: 1, end: 101, group: "", onDesk: true };
		const rows = [row("2026-01-13", { from: 1, to: 31, dur: 60 }), row("2026-01-14", { from: 31, to: 51, dur: 30 })];
		const [b] = bookStats(rows, [book], s, now);
		expect(b.percent).toBe(50);
		expect(b.pph).toBeCloseTo((50 / 90) * 60);
		expect(b.etaDays).toBe(Math.ceil(50 / (50 / 14)));
	});
	it("normalizes pace per pomodoro length and compares sessions", () => {
		const a = row("2026-01-05", { from: 1, to: 11, dur: 25 }); // 10 pages / 25 min
		const b = row("2026-01-05", { from: 11, to: 23, dur: 25, i: 1 }); // 12 pages / 25 min
		expect(paceNorm(a, s)).toBe(10);
		expect(paceNorm(b, s)).toBe(12);
		expect(paceNorm(row("2026-01-05", { from: 1, to: 11, dur: 50 }), s)).toBe(5);
		expect(paceNorm(row("2026-01-05", { from: null, to: null }), s)).toBeNull();
		expect(prevPaceRow([a, b], b)).toBe(a);
		expect(prevPaceRow([a, b], a)).toBeNull();
		expect(lastPaceBefore([a, b], "B", "2026-01-05")).toBe(b);
	});
	it("pace report: averages, weekly change and best session", () => {
		const rows = [
			row("2026-01-02", { from: 1, to: 11, dur: 60 }), // prev week: 10 p/h
			row("2026-01-10", { from: 11, to: 41, dur: 60 }), // this week: 30 p/h
			row("2026-01-10", { from: 41, to: 71, dur: 30, i: 1 }), // 60 p/h, best
		];
		const rep = paceReport(rows, s, new Date(2026, 0, 10, 12));
		expect(rep.day).toBeCloseTo(40); // 60 pages / 90 min * 60
		expect(rep.total).toBeCloseTo((70 / 150) * 60);
		expect(rep.change).toBeCloseTo((40 / 10 - 1) * 100);
		expect(rep.best?.value).toBeCloseTo(25); // 30 pages / 30 min * 25 min
		expect(rep.recent).toHaveLength(3);
	});
});
