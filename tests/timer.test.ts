import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../src/config";
import { formatClock, PomodoroTimer, TimerEvent } from "../src/timer";

function make(over = {}) {
	const events: TimerEvent[] = [];
	const settings = { ...DEFAULT_SETTINGS, ...over };
	const timer = new PomodoroTimer({ settings, persist: () => undefined, onEvent: (e) => events.push(e) });
	return { timer, events };
}

describe("PomodoroTimer", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it("formats clock", () => {
		expect(formatClock(25 * 60000)).toBe("25:00");
		expect(formatClock(61000)).toBe("01:01");
	});
	it("runs focus, creates pending session, starts break", () => {
		vi.setSystemTime(new Date(2026, 0, 5, 9, 0));
		const { timer, events } = make();
		timer.start();
		vi.setSystemTime(new Date(2026, 0, 5, 9, 25, 1));
		timer.tick();
		expect(events[0]).toEqual({ type: "focusDone", minutes: 25 });
		expect(timer.state.pending).toMatchObject({ minutes: 25, time: "09:00", dateKey: "2026-01-05" });
		expect(timer.state.phase).toBe("short");
		expect(timer.state.status).toBe("running"); // auto-start break
	});
	it("pauses and resumes keeping remaining time", () => {
		vi.setSystemTime(new Date(2026, 0, 5, 9, 0));
		const { timer } = make();
		timer.start();
		vi.setSystemTime(new Date(2026, 0, 5, 9, 10));
		timer.pause();
		expect(timer.remaining()).toBe(15 * 60000);
		vi.setSystemTime(new Date(2026, 0, 5, 10, 0));
		timer.start();
		expect(timer.remaining()).toBe(15 * 60000);
	});
	it("finish early records real minutes; too short is rejected", () => {
		vi.setSystemTime(new Date(2026, 0, 5, 9, 0));
		const { timer, events } = make({ autoStartBreak: false });
		timer.start();
		vi.setSystemTime(new Date(2026, 0, 5, 9, 0, 30));
		timer.finishEarly();
		expect(events[0]).toEqual({ type: "tooShort" });
		vi.setSystemTime(new Date(2026, 0, 5, 9, 12));
		timer.finishEarly();
		expect(events[1]).toEqual({ type: "focusDone", minutes: 12 });
		expect(timer.state.status).toBe("idle");
	});
	it("long break after N focus sessions", () => {
		const { timer } = make({ autoStartBreak: false, longBreakEvery: 2 });
		for (let i = 0; i < 2; i++) {
			vi.setSystemTime(new Date(2026, 0, 5, 9 + i, 0));
			timer.state.phase = "focus";
			timer.start();
			vi.setSystemTime(new Date(2026, 0, 5, 9 + i, 26));
			timer.tick();
		}
		expect(timer.state.phase).toBe("long");
	});
	it("restores a finished running session", () => {
		const { timer, events } = make({ autoStartBreak: false });
		timer.restore({ phase: "focus", status: "running", endsAt: Date.now() - 1000, remainingMs: 0, totalMs: 1500000, cycle: 0, focusStartedAt: Date.now() - 1600000, pending: null });
		expect(events[0]).toMatchObject({ type: "focusDone" });
		expect(timer.state.pending).not.toBeNull();
	});
});
