import type { Phase, PluginSettings, TimerSnapshot } from "./config";
import { dateKey, hhmm } from "./utils";

export type TimerEvent =
	| { type: "focusDone"; minutes: number }
	| { type: "breakDone"; phase: Phase }
	| { type: "tooShort" };

export interface TimerHost {
	settings: PluginSettings;
	persist(): void;
	onEvent(e: TimerEvent): void;
}

type Listener = (kind: "tick" | "state") => void;

const PHASES: Phase[] = ["focus", "short", "long"];

/** نمایش میلی‌ثانیه به‌صورت mm:ss (یا h:mm:ss) */
export function formatClock(ms: number): string {
	const total = Math.max(0, Math.ceil(ms / 1000));
	const h = Math.floor(total / 3600);
	const m = Math.floor((total % 3600) / 60);
	const s = total % 60;
	const mm = String(m).padStart(2, "0");
	const ss = String(s).padStart(2, "0");
	return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * تایمر پومودورو بر پایه‌ی زمان پایان (endsAt) تا حتی با کند شدن setInterval دقیق بماند
 * و پس از بستن/باز کردن Obsidian هم ادامه پیدا کند.
 */
export class PomodoroTimer {
	state: TimerSnapshot;
	private listeners = new Set<Listener>();

	constructor(private host: TimerHost) {
		this.state = this.fresh();
	}

	// ---------- کمکی‌ها ----------
	private minutesOf(p: Phase): number {
		const s = this.host.settings;
		const m = p === "focus" ? s.pomMinutes : p === "short" ? s.shortBreakMinutes : s.longBreakMinutes;
		return Math.max(1, Math.round(m));
	}

	private durMs(p: Phase): number {
		return this.minutesOf(p) * 60000;
	}

	private fresh(): TimerSnapshot {
		const d = this.durMs("focus");
		return {
			phase: "focus",
			status: "idle",
			endsAt: 0,
			remainingMs: d,
			totalMs: d,
			cycle: 0,
			focusStartedAt: 0,
			pending: null,
		};
	}

	private emit(kind: "tick" | "state"): void {
		for (const l of [...this.listeners]) l(kind);
	}

	private changed(): void {
		this.host.persist();
		this.emit("state");
	}

	/** اشتراک در تغییرها؛ تابع لغو اشتراک را برمی‌گرداند */
	on(cb: Listener): () => void {
		this.listeners.add(cb);
		return () => this.listeners.delete(cb);
	}

	snapshot(): TimerSnapshot {
		return { ...this.state, pending: this.state.pending ? { ...this.state.pending } : null };
	}

	/** بازیابی وضعیت ذخیره‌شده (پس از راه‌اندازی دوباره‌ی Obsidian) */
	restore(snap: TimerSnapshot | null | undefined): void {
		const ok =
			snap &&
			PHASES.includes(snap.phase) &&
			["idle", "running", "paused"].includes(snap.status) &&
			[snap.endsAt, snap.remainingMs, snap.totalMs, snap.cycle, snap.focusStartedAt].every(
				(n) => typeof n === "number" && Number.isFinite(n)
			);
		if (!snap || !ok) {
			this.state = this.fresh();
			return;
		}
		this.state = { ...snap, pending: snap.pending ? { ...snap.pending } : null };
		if (this.state.status === "idle") {
			this.state.totalMs = this.state.remainingMs = this.durMs(this.state.phase);
		}
		this.tick();
	}

	// ---------- خواندن وضعیت ----------
	remaining(now = Date.now()): number {
		const st = this.state;
		return st.status === "running" ? Math.max(0, st.endsAt - now) : st.remainingMs;
	}

	elapsedMs(now = Date.now()): number {
		return this.state.status === "idle" ? 0 : Math.max(0, this.state.totalMs - this.remaining(now));
	}

	/** دقایق گذشته از جلسه‌ی تمرکز جاری (گرد شده) */
	elapsedMinutes(): number {
		return Math.round(this.elapsedMs() / 60000);
	}

	canFinishEarly(): boolean {
		return this.state.phase === "focus" && this.state.status !== "idle" && this.elapsedMs() >= 60000;
	}

	// ---------- کنترل ----------
	tick(): void {
		if (this.state.status !== "running") return;
		if (Date.now() >= this.state.endsAt) this.complete();
		else this.emit("tick");
	}

	start(): void {
		const st = this.state;
		if (st.status === "running") return;
		const now = Date.now();
		if (st.status === "idle") {
			st.totalMs = st.remainingMs = this.durMs(st.phase);
			if (st.phase === "focus") st.focusStartedAt = now;
		}
		st.status = "running";
		st.endsAt = now + st.remainingMs;
		this.changed();
	}

	pause(): void {
		const st = this.state;
		if (st.status !== "running") return;
		st.remainingMs = Math.max(0, st.endsAt - Date.now());
		st.status = "paused";
		this.changed();
	}

	toggle(): void {
		if (this.state.status === "running") this.pause();
		else this.start();
	}

	reset(): void {
		const st = this.state;
		st.status = "idle";
		st.totalMs = st.remainingMs = this.durMs(st.phase);
		this.changed();
	}

	/** انتخاب دستی مرحله (فقط وقتی تایمر ایستاده است) */
	setPhase(p: Phase): void {
		const st = this.state;
		if (st.status !== "idle") return;
		st.phase = p;
		st.totalMs = st.remainingMs = this.durMs(p);
		this.changed();
	}

	/** رد کردن مرحله‌ی جاری بدون ثبت: تمرکز ← استراحت، استراحت ← تمرکز */
	skip(): void {
		const st = this.state;
		st.phase = st.phase === "focus" ? "short" : "focus";
		st.status = "idle";
		st.totalMs = st.remainingMs = this.durMs(st.phase);
		this.changed();
	}

	/** پایان زودهنگام تمرکز؛ مدت واقعی ثبت می‌شود (حداقل یک دقیقه) */
	finishEarly(): void {
		if (this.state.phase !== "focus" || this.state.status === "idle") return;
		if (this.elapsedMs() < 60000) {
			this.host.onEvent({ type: "tooShort" });
			return;
		}
		this.completeFocus(Math.max(1, this.elapsedMinutes()));
	}

	clearPending(): void {
		if (!this.state.pending) return;
		this.state.pending = null;
		this.changed();
	}

	/** پس از تغییر تنظیمات مدت‌ها، اگر تایمر ایستاده است مقدارها را به‌روز کن */
	onSettingsChanged(): void {
		const st = this.state;
		if (st.status !== "idle") return;
		st.totalMs = st.remainingMs = this.durMs(st.phase);
		this.emit("state");
	}

	// ---------- پایان مرحله ----------
	private complete(): void {
		const st = this.state;
		if (st.phase === "focus") this.completeFocus(Math.max(1, Math.round(st.totalMs / 60000)));
		else this.completeBreak();
	}

	private completeFocus(minutes: number): void {
		const st = this.state;
		const s = this.host.settings;
		const started = new Date(st.focusStartedAt || Date.now() - minutes * 60000);
		st.cycle++;
		st.pending = { minutes, time: hhmm(started), dateKey: dateKey(started) };
		st.phase = st.cycle % Math.max(1, s.longBreakEvery) === 0 ? "long" : "short";
		st.status = "idle";
		st.totalMs = st.remainingMs = this.durMs(st.phase);
		this.host.onEvent({ type: "focusDone", minutes });
		if (s.autoStartBreak) this.start();
		else this.changed();
	}

	private completeBreak(): void {
		const st = this.state;
		const was = st.phase;
		st.phase = "focus";
		st.status = "idle";
		st.totalMs = st.remainingMs = this.durMs("focus");
		this.host.onEvent({ type: "breakDone", phase: was });
		this.changed();
	}
}
