/**
 * Bash History Search - ctrl+r reverse incremental search for bash commands
 *
 * Maps ctrl+r to search through previous bash commands (those starting with !).
 * Behaves like shell ctrl+r: type to filter, tab/ctrl+r to cycle, enter to accept, escape to cancel.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { matchesKey, type Component } from "@earendil-works/pi-tui";

interface HistoryEntry {
	command: string;
	timestamp: number;
}

function collectBashHistory(branch: any[]): HistoryEntry[] {
	const entries: HistoryEntry[] = [];
	// Iterate in reverse (most recent first)
	for (let i = branch.length - 1; i >= 0; i--) {
		const entry = branch[i];
		if (entry.type === "message") {
			const msg = entry.message;
			// Bash commands are stored as bashExecution role messages
			if (msg.role === "bashExecution" && msg.command) {
				entries.push({ command: msg.command, timestamp: msg.timestamp ?? 0 });
			}
		}
	}
	return entries;
}

class HistorySearchComponent implements Component {
	private query: string = "";
	private matchIndex: number = 0;
	private matches: HistoryEntry[] = [];
	private history: HistoryEntry[];
	private onChange: () => void;
	private onDone: (selected: string | null) => void;
	private theme: any;
	private cachedLines: string[] | null = null;

	constructor(
		history: HistoryEntry[],
		theme: any,
		onChange: () => void,
		onDone: (selected: string | null) => void,
	) {
		this.history = history;
		this.theme = theme;
		this.onChange = onChange;
		this.onDone = onDone;
		this.updateMatches("");
	}

	private updateMatches(query: string) {
		this.matchIndex = 0;
		if (!query) {
			this.matches = this.history;
		} else {
			const q = query.toLowerCase();
			this.matches = this.history.filter((h) => h.command.toLowerCase().includes(q));
		}
	}

	private currentMatch(): HistoryEntry | null {
		if (this.matches.length === 0) return null;
		return this.matches[this.matchIndex % this.matches.length] ?? null;
	}

	handleInput(data: string): void {
		// Escape: cancel
		if (matchesKey(data, "escape")) {
			this.onDone(null);
			return;
		}

		// Enter: accept current match (or the query itself if no match)
		if (matchesKey(data, "enter") || matchesKey(data, "return")) {
			const match = this.currentMatch();
			if (match) {
				this.onDone(match.command);
			} else if (this.query) {
				this.onDone(this.query);
			} else {
				this.onDone(null);
			}
			return;
		}

		// Tab or Ctrl+r: cycle to next match (older)
		if (matchesKey(data, "tab") || matchesKey(data, "ctrl+r")) {
			if (this.matches.length > 0) {
				this.matchIndex = (this.matchIndex + 1) % this.matches.length;
			}
			this.cachedLines = null;
			this.onChange();
			return;
		}

		// Backspace
		if (matchesKey(data, "backspace") || matchesKey(data, "ctrl+h")) {
			if (this.query.length > 0) {
				this.query = this.query.slice(0, -1);
				this.updateMatches(this.query);
			}
			this.cachedLines = null;
			this.onChange();
			return;
		}

		// Ctrl+u: clear line
		if (matchesKey(data, "ctrl+u")) {
			this.query = "";
			this.updateMatches("");
			this.cachedLines = null;
			this.onChange();
			return;
		}

		// Ctrl+w: delete word backward
		if (matchesKey(data, "ctrl+w")) {
			const lastSpace = this.query.lastIndexOf(" ");
			if (lastSpace > 0) {
				this.query = this.query.slice(0, lastSpace);
			} else {
				this.query = "";
			}
			this.updateMatches(this.query);
			this.cachedLines = null;
			this.onChange();
			return;
		}

		// Regular printable characters
		if (data.length === 1 && data.charCodeAt(0) >= 32 && data.charCodeAt(0) !== 127) {
			this.query += data;
			this.updateMatches(this.query);
			this.cachedLines = null;
			this.onChange();
			return;
		}
	}

	render(width: number): string[] {
		if (this.cachedLines) return this.cachedLines;

		const lines: string[] = [];
		const t = this.theme;
		const match = this.currentMatch();

		// Header: (reverse-i-search)`query':
		const header = `(reverse-i-search)\`${this.query}\':`;
		lines.push(t.fg("accent", header));

		// Current match
		lines.push("");
		if (match) {
			lines.push(`  ${t.fg("success", match.command)}`);
		} else {
			lines.push(`  ${t.fg("warning", "(no match)")}`);
		}

		// Show nearby matches (up to 5)
		if (this.matches.length > 1) {
			lines.push("");
			const start = this.matchIndex % this.matches.length;
			const count = Math.min(5, this.matches.length);
			for (let i = 0; i < count; i++) {
				const idx = (start + i) % this.matches.length;
				const entry = this.matches[idx]!;
				const isCurrent = i === 0;
				const prefix = isCurrent ? t.fg("accent", "→ ") : "  ";
				lines.push(`${prefix}${t.fg(isCurrent ? "text" : "dim", entry.command)}`);
			}
			if (this.matches.length > count + 1) {
				lines.push(`  ${t.fg("dim", `... ${this.matches.length - count - 1} more`)}`);
			}
		}

		// Help text
		lines.push("");
		lines.push(t.fg("dim", "tab/ctrl+r: next · enter: accept · esc: cancel"));

		this.cachedLines = lines;
		return lines;
	}

	invalidate(): void {
		this.cachedLines = null;
	}
}

export default function (pi: ExtensionAPI) {
	// Live capture of all bash commands (! and !!)
	const liveHistory: HistoryEntry[] = [];

	function addEntry(command: string) {
		// Dedup: if the same command was just added (by both input and user_bash), skip
		if (liveHistory.length > 0 && liveHistory[0]!.command === command) return;
		liveHistory.unshift({ command, timestamp: Date.now() });
	}

	// Capture user bash commands (! and !!) via input event (fires before pi routes them)
	pi.on("input", (event, _ctx) => {
		const text = event.text?.trim();
		if (text && (text.startsWith("!!") || text.startsWith("!"))) {
			const command = text.startsWith("!!")
				? text.slice(2).trim()
				: text.slice(1).trim();
			if (command) addEntry(command);
		}
	});

	// Also capture via user_bash event (fires for both ! and !!)
	pi.on("user_bash", (event, _ctx) => {
		addEntry(event.command);
	});

	// Capture bash tool calls by the agent
	pi.on("tool_execution_start", (event, _ctx) => {
		if (event.toolName === "bash" && event.input?.command) {
			addEntry(event.input.command as string);
		}
	});

	// Rebuild history from session on start/resume (bashExecution entries)
	pi.on("session_start", (_event, ctx) => {
		liveHistory.length = 0;
		const branch = ctx.sessionManager.getBranch();
		const stored = collectBashHistory(branch);
		// stored is already most-recent-first
		liveHistory.push(...stored);
	});

	pi.registerShortcut("ctrl+r", {
		description: "Search bash history",
		handler: async (ctx) => {
			if (ctx.mode !== "tui") {
				ctx.ui.notify("Bash history search requires interactive mode", "error");
				return;
			}

			// Use live history (captures both ! and !! commands)
			const history = liveHistory;

			if (history.length === 0) {
				ctx.ui.notify("No bash commands found yet", "info");
				return;
			}

			// Save current editor text to restore on cancel
			const previousText = ctx.ui.getEditorText();

			const selected = await ctx.ui.custom<string | null>((tui, theme, _kb, done) => {
				const component = new HistorySearchComponent(
					history,
					theme,
					() => tui.requestRender(),
					(selected) => done(selected),
				);
				return component;
			});

			if (selected === null) {
				// Cancelled: restore previous text
				if (previousText) {
					ctx.ui.setEditorText(previousText);
				}
				return;
			}

			// Accept: insert command into editor (with ! prefix for bash execution)
			ctx.ui.setEditorText(`!${selected}`);
		},
	});
}
