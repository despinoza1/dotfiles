/**
 * PTY Live
 *
 * Runs bash commands in a pseudo-terminal and renders their output through a
 * headless VT emulator, so build systems and other TTY-aware programs draw
 * their progress the way they would in a terminal.
 *
 * Two surfaces, one emulator:
 *
 * - Agent `bash` calls with "usePTY": true stream into a bordered widget above
 *   the editor while they run, then settle to their final output in the tool
 *   row.
 * - Interactive `!` / `!!` commands run through the same emulator via
 *   `user_bash` operations, which keeps them in the normal inline bash output
 *   rather than a fullscreen overlay.
 *
 * The emulator, not raw byte streaming, is what makes redraw-in-place work. A
 * progress bar rewrites the same screen line hundreds of times a second;
 * appending those bytes would scroll the transcript forever and show fragments
 * of every frame. Feeding them to a terminal instead means each frame replaces
 * the previous one.
 *
 * Commands run under `script(1)`, because pi is a Bun binary and node-pty's
 * native read does not work under Bun.
 *
 * See README.md for the design notes and the gotchas.
 */

import {
	createBashTool,
	type ExtensionAPI,
	type ExtensionCommandContext,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { createPtyBashOperations, executePtyCommand } from "./vendored/pty-execute.ts";

const bashParams = Type.Object({
	command: Type.String({ description: "Command to execute" }),
	timeout: Type.Optional(Type.Number({ description: "Timeout in seconds" })),
	usePTY: Type.Optional(
		Type.Boolean({
			description:
				"Run inside a PTY with a live terminal view. Use this when the program has interesting ANSI progress output, like a build system.",
		}),
	),
});

async function runFromPrompt(args: string, ctx: ExtensionCommandContext) {
	const command = args.trim();
	if (!command) {
		ctx.ui.notify("Usage: /bash-pty <command>", "error");
		return;
	}
	const result = await executePtyCommand(
		`slash-${Date.now()}`,
		{ command },
		new AbortController().signal,
		ctx,
	);
	const text = result.content[0]?.type === "text" ? result.content[0].text : "(no output)";
	ctx.ui.notify(text.slice(0, 4000), "info");
}

export default function (pi: ExtensionAPI) {
	const originalBash = createBashTool(process.cwd());

	pi.registerTool({
		name: originalBash.name,
		label: originalBash.label,
		description: `${originalBash.description} Supports optional usePTY=true for live terminal rendering of programs with ANSI progress output.`,
		promptSnippet: originalBash.promptSnippet,
		promptGuidelines: originalBash.promptGuidelines,
		parameters: bashParams,
		outputSchema: originalBash.outputSchema,
		constrainedSampling: originalBash.constrainedSampling,

		async execute(toolCallId, params, signal, onUpdate, ctx) {
			if (params.usePTY !== true) {
				return originalBash.execute(toolCallId, params, signal, onUpdate, ctx);
			}
			return executePtyCommand(toolCallId, params, signal, ctx);
		},
	});

	// Hand the built-in interactive bash path PTY operations. Returning
	// operations, not a result, keeps ! / !! in the inline bash output instead
	// of taking over the screen.
	pi.on("user_bash", (_event, ctx) => {
		return {
			operations: createPtyBashOperations(ctx),
		};
	});

	pi.registerCommand("bash-pty", {
		description: "Run a command through the PTY-backed live view",
		handler: runFromPrompt,
	});
}
