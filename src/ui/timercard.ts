import { setIcon } from "obsidian";
import type PomodoroPlugin from "../../main";
import type { Phase } from "../config";
import { I18nKey, t } from "../i18n";
import { formatClock } from "../timer";
import { nf } from "../utils";

const R = 54;
const C = 2 * Math.PI * R;

const PHASE_LABEL: Record<Phase, I18nKey> = {
	focus: "phaseFocus",
	short: "phaseShort",
	long: "phaseLong",
};

/**
 * کارت تایمر با حلقه‌ی پیشرفت. با رویدادهای تایمر خودش را به‌روز می‌کند؛
 * در هر ثانیه فقط متن و حلقه عوض می‌شود (نه کل فرم)، پس ورودی‌های کاربر پاک نمی‌شوند.
 */
export class TimerCard {
	private off: (() => void) | null = null;
	private timeEl: HTMLElement | null = null;
	private ringEl: SVGElement | null = null;
	private finishBtn: HTMLButtonElement | null = null;
	private finishLabel: HTMLElement | null = null;

	constructor(private plugin: PomodoroPlugin, private host: HTMLElement) {}

	mount(): void {
		this.render();
		this.off = this.plugin.timer.on((kind) => {
			if (!this.host.isConnected) return this.destroy();
			if (kind === "state") this.render();
			else this.tick();
		});
	}

	destroy(): void {
		this.off?.();
		this.off = null;
	}

	private render(): void {
		const timer = this.plugin.timer;
		const st = timer.state;
		const s = this.plugin.settings;
		const host = this.host;
		host.empty();

		const card = host.createDiv({ cls: "psl-timer", attr: { "data-phase": st.phase, "data-status": st.status } });

		// انتخاب مرحله (فقط وقتی تایمر ایستاده است)
		const phases = card.createDiv({ cls: "psl-phases", attr: { role: "tablist" } });
		for (const p of ["focus", "short", "long"] as Phase[]) {
			const b = phases.createEl("button", {
				cls: "psl-phase" + (p === st.phase ? " is-on" : ""),
				text: t(PHASE_LABEL[p]),
				attr: { role: "tab", "aria-selected": String(p === st.phase) },
			});
			b.disabled = st.status !== "idle";
			b.addEventListener("click", () => timer.setPhase(p));
		}

		// حلقه‌ی زمان
		const wrap = card.createDiv({ cls: "psl-ring-wrap", attr: { role: "timer" } });
		const svg = wrap.createSvg("svg", { cls: "psl-ring", attr: { viewBox: "0 0 120 120" } });
		svg.createSvg("circle", { cls: "psl-ring-track", attr: { cx: 60, cy: 60, r: R } });
		this.ringEl = svg.createSvg("circle", {
			cls: "psl-ring-bar",
			attr: { cx: 60, cy: 60, r: R, "stroke-dasharray": C.toFixed(2), "stroke-dashoffset": 0 },
		});
		const center = wrap.createDiv({ cls: "psl-ring-center" });
		this.timeEl = center.createDiv({ cls: "psl-ring-time" });
		const every = Math.max(1, s.longBreakEvery);
		const inSet = st.cycle % every;
		center.createDiv({
			cls: "psl-ring-label",
			text:
				st.phase === "focus"
					? `${t(PHASE_LABEL.focus)} · ${t("timerRound", { n: nf(inSet + 1), m: nf(every) })}`
					: t(PHASE_LABEL[st.phase]),
		});

		// دکمه‌ها
		const actions = card.createDiv({ cls: "psl-timer-actions" });
		const btnReset = actions.createEl("button", { cls: "psl-icon-btn", attr: { "aria-label": t("timerReset"), title: t("timerReset") } });
		setIcon(btnReset, "rotate-ccw");
		btnReset.disabled = st.status === "idle";
		btnReset.addEventListener("click", () => timer.reset());

		const main = actions.createEl("button", { cls: "psl-primary" });
		const mainIcon = st.status === "running" ? "pause" : "play";
		const mainText = st.status === "running" ? t("timerPause") : st.status === "paused" ? t("timerResume") : t("timerStart");
		setIcon(main.createSpan({ cls: "psl-btn-ic" }), mainIcon);
		main.createSpan({ text: mainText });
		main.addEventListener("click", () => timer.toggle());

		const btnSkip = actions.createEl("button", { cls: "psl-icon-btn", attr: { "aria-label": t("timerSkip"), title: t("timerSkip") } });
		setIcon(btnSkip, "skip-forward");
		btnSkip.addEventListener("click", () => timer.skip());

		// پایان زودهنگام و ثبت (فقط در تمرکز، بعد از حداقل یک دقیقه)
		this.finishBtn = card.createEl("button", { cls: "psl-finish" });
		setIcon(this.finishBtn.createSpan({ cls: "psl-btn-ic" }), "check");
		this.finishLabel = this.finishBtn.createSpan();
		this.finishBtn.addEventListener("click", () => timer.finishEarly());

		// نقطه‌های دورهای مجموعه (تا استراحت بلند)
		const dots = card.createDiv({ cls: "psl-dots", attr: { "aria-hidden": "true" } });
		const filled = st.cycle > 0 && inSet === 0 && st.phase === "long" ? every : inSet;
		for (let i = 0; i < every; i++) dots.createSpan({ cls: "psl-dot" + (i < filled ? " is-on" : "") });

		this.tick();
	}

	private tick(): void {
		const timer = this.plugin.timer;
		const st = timer.state;
		const rem = timer.remaining();
		this.timeEl?.setText(formatClock(rem));
		const frac = st.totalMs > 0 ? Math.min(1, Math.max(0, rem / st.totalMs)) : 1;
		this.ringEl?.setAttribute("stroke-dashoffset", (C * (1 - frac)).toFixed(2));
		if (this.finishBtn) {
			const can = timer.canFinishEarly();
			this.finishBtn.toggleClass("psl-hide", !can);
			if (can) this.finishLabel?.setText(t("timerFinishEarly", { n: nf(timer.elapsedMinutes()) }));
		}
	}
}
