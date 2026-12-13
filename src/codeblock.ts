import { MarkdownRenderChild } from "obsidian";
import type PomodoroPlugin from "../main";
import type { Tab } from "./stats";
import { PomodoroForm } from "./ui/form";

export const CODEBLOCK_ID = "pomodoro-logger";
const TABS: Tab[] = ["log", "stats", "books", "streak", "timer"];

/** Code Block: ```pomodoro-logger  (اختیاری: tab: log | stats | books | streak | timer) */
export function registerCodeBlock(plugin: PomodoroPlugin): void {
	plugin.registerMarkdownCodeBlockProcessor(CODEBLOCK_ID, (source, el, ctx) => {
		const m = source.match(/tab\s*:\s*(\w+)/i);
		const only = m && TABS.includes(m[1].toLowerCase() as Tab) ? (m[1].toLowerCase() as Tab) : null;
		const child = new MarkdownRenderChild(el);
		ctx.addChild(child);
		const form = new PomodoroForm(plugin, el.createDiv(), only);
		form.attach(child);
		void form.render();
	});
}
