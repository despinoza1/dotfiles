/**
 * Bloviating Extension
 *
 * Replaces pi's "Working" streaming message with a random word from a list,
 * re-rolled on every turn.
 *
 * Usage:
 *   Loaded automatically from ~/.pi/agent/extensions/
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const WORDS = [
	// Bloviating: talking in a pompous, boring, rambling way
	"Bloviating",
	// Grandstanding: behaving to attract attention or impress others
	"Grandstanding",
	// Haranguing: scolding or lecturing at length in an aggressive way
	"Haranguing",
	// Filibustering: using prolonged talk to delay or block progress
	"Filibustering",
	// Casuisting: using clever but unsound reasoning to justify questionable actions
	"Casuisting",
	// Declaiming: speaking dramatically or in a grandiose, declamatory manner
	"Declaiming",
	// Gasconading: bragging or boasting about oneself
	"Gasconading",
	// Waffling: talking or writing aimlessly, without saying anything meaningful
	"Waffling",
	// Posturing: adopting a deceptive or exaggerated attitude to impress others
	"Posturing",
	// Ratiocinating: reasoning in a formal, logical, or analytical way
	"Ratiocinating",
	// Confabulating: inventing stories or details that aren't true (often unintentionally)
	"Confabulating",
	// Hallucinating: experiencing or reporting perceptions without external stimuli
	"Hallucinating",
	// Bullshitting: speaking or writing at length with no regard for the truth
	"Bullshitting",
	// Speculating: forming theories about things without firm evidence
	"Speculating",
	// Guessing: estimating or concluding something without enough information
	"Guessing",
	// Vibing: relaxing and enjoying the moment, or sharing a general mood
	"Vibing",
];

export default function (pi: ExtensionAPI) {
	let last = "";

	function nextWord(): string {
		const pool = WORDS.filter((word) => word !== last);
		last = pool[Math.floor(Math.random() * pool.length)];
		return last;
	}

	pi.on("turn_start", async (_event, ctx) => {
		ctx.ui.setWorkingMessage(nextWord());
	});
}
