/**
 * End-to-end check for the PTY path.
 *
 * Drives one bash call with usePTY=true through pi in RPC mode against the mock
 * provider, so no model server is involved.
 *
 *   node tests/verify-pty.ts
 *
 * The command redraws in place and then finishes on a shorter frame, which is
 * what catches a stale tail leaking into the transcript.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

// This file lives in tests/, so the extension is one directory up.
const EXT = join(import.meta.dirname, "..");
const AGENT_DIR = join(homedir(), ".pi", "agent");

const CMD =
	"printf '\\r[1/1] Compiling a very long target name'; " +
	"printf '\\r\\033[32mDone\\033[0m'; " +
	"printf '\\n'";

type Event = {
	type?: string;
	toolName?: string;
	args?: { usePTY?: boolean };
	toolResults?: { isError?: boolean; content?: { type?: string; text?: string }[] }[];
};

async function main() {
	const mock = join(import.meta.dirname, "mock-provider.ts");
	if (!existsSync(mock)) {
		console.log("FAIL: mock provider missing");
		return 1;
	}

	const pi = spawn(
		"pi",
		[
			"--mode", "rpc",
			"--no-session",
			"--no-extensions",
			"--extension", join(EXT, "index.ts"),
			"--extension", mock,
			"--model", "mock/mock-model",
		],
		{ cwd: AGENT_DIR, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, MOCK_COMMAND: CMD } },
	);

	const checks: Record<string, boolean> = {
		"tool call observed": false,
		"usePTY requested": false,
		"tool result produced": false,
		"final frame present": false,
		"no stale tail from the longer frame": false,
	};

	let stderr = "";
	pi.stderr.on("data", (chunk) => { stderr += chunk.toString(); });

	const lines = createInterface({ input: pi.stdout });
	const events = lines[Symbol.asyncIterator]();
	const closed = new Promise<void>((resolve) => lines.on("close", resolve));

	pi.stdin.write(`${JSON.stringify({ id: "r1", type: "prompt", message: "go" })}\n`);

	// Ends on agent_end, or when pi stops writing for a minute.
	let stalled = false;
	for (;;) {
		const { value: line, done } = await Promise.race([events.next(), wentSilent()]);
		if (done || line === undefined) {
			stalled = !done;
			break;
		}

		let event: Event;
		try {
			event = JSON.parse(line) as Event;
		} catch {
			continue;
		}

		// Match on the parsed event, not substrings of the raw line. The command
		// text appears in tool_execution_start, so a substring check for the stale
		// tail would see it there and report a false failure.
		if (event.type === "tool_execution_start") {
			checks["tool call observed"] = event.toolName === "bash";
			checks["usePTY requested"] = event.args?.usePTY === true;
		}

		if (event.type === "turn_end") {
			for (const toolResult of event.toolResults ?? []) {
				if (toolResult.isError) continue;
				const text = (toolResult.content ?? [])
					.filter((part) => part.type === "text")
					.map((part) => part.text ?? "")
					.join("");
				checks["tool result produced"] = text !== "";
				checks["final frame present"] = text.includes("Done");
				checks["no stale tail from the longer frame"] = !text.includes("Compiling");
			}
		}

		if (event.type === "agent_end") break;
	}

	lines.close();
	pi.kill();
	await closed;

	console.log("=== PTY path verification");
	let failed = 0;
	for (const [name, ok] of Object.entries(checks)) {
		console.log(`${ok ? "PASS" : "FAIL"}: ${name}`);
		if (!ok) failed++;
	}
	if (stderr.trim()) {
		console.log("--- stderr ---");
		console.log(stderr.trim().slice(0, 1200));
	}
	if (stalled) console.log("NOTE: pi stopped producing events before agent_end");
	console.log(failed === 0 ? "ALL PASS" : `${failed} FAILED`);
	return failed === 0 ? 0 : 1;
}

/** Ends the read loop when pi goes quiet, so a hung run does not block forever. */
function wentSilent() {
	return new Promise<{ value: undefined; done: true }>((resolve) => {
		setTimeout(() => resolve({ value: undefined, done: true }), 60_000);
	});
}

main().then(
	(code) => process.exit(code),
	(error) => {
		console.log(`FAIL: ${error instanceof Error ? error.message : String(error)}`);
		process.exit(1);
	},
);
