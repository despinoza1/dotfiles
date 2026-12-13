/**
 * Confirms the emulator collapses in-place redraws, so a build system's
 * progress bar does not flood the transcript.
 *
 *   node redraw-check.ts
 *
 * This exercises the byte stream a PTY produces, including the CR handling that
 * lives in the session, so it covers the case a bare-CR test misses: a frame
 * that is shorter than the one before it.
 */

import { spawn } from "node:child_process";
import { createTerminalEmulator, snapshotToAnsiContentLines } from "../vendored/terminal-emulator.ts";
import { expandCarriageReturns } from "../vendored/pty-session.ts";

/** Run a bash command the way the extension does and return the PTY byte stream. */
function ptyOutput(bashCommand: string): Promise<string> {
	// script -c runs its argument through bash -c, so the command is quoted once
	// here rather than relying on nested escaping in every case.
	const inner = `'${bashCommand.replace(/'/g, `'\\''`)}'`;
	return new Promise((resolve, reject) => {
		const child = spawn(
			"script",
			// The trailing /dev/null is the typescript file. Without it script(1)
			// logs to a file named `typescript` in the working directory.
			["-q", "-f", "-e", "-c", `/bin/bash -c ${inner}`, "/dev/null"],
			{ stdio: ["ignore", "pipe", "pipe"] },
		);
		let out = "";
		child.stdout.on("data", (chunk) => { out += chunk.toString(); });
		child.on("error", reject);
		child.on("exit", () => resolve(out));
	});
}

async function emulate(bytes: string) {
	const emu = createTerminalEmulator({ cols: 60, rows: 6, scrollback: 100 });
	await emu.consumeProcessStdout(expandCarriageReturns(bytes), { elapsedMs: 1 });
	await emu.whenIdle();
	return emu;
}

const cases: { name: string; script: string; expect: string; reject?: string[] }[] = [
	{
		name: "frames of equal length collapse",
		script: `printf '\\r[1/3] alpha'; printf '\\r[2/3] beta'; printf '\\r[3/3] gamma'; printf '\\n'`,
		expect: "[3/3] gamma",
		reject: ["[1/3]", "[2/3]"],
	},
	{
		name: "a shorter final frame leaves no tail",
		script: `printf '\\r[1/1] Compiling a very long target name'; printf '\\rDone'; printf '\\n'`,
		expect: "Done",
		reject: ["Compiling"],
	},
	{
		name: "plain lines are untouched",
		script: `printf 'a\\n'; printf 'b\\n'`,
		expect: "a\nb",
	},
	{
		name: "color survives the redraw",
		script: `printf '\\r[1/2] working'; printf '\\r\\033[32m[2/2] done\\033[0m'; printf '\\n'`,
		expect: "[2/2] done",
		reject: ["working"],
	},
];

let failed = 0;

for (const testCase of cases) {
	const emu = await emulate(await ptyOutput(testCase.script));
	const text = emu.getStrippedTextIncludingEntireScrollback().trim();

	const ok =
		text === testCase.expect &&
		(testCase.reject ?? []).every((gone) => !text.includes(gone));

	console.log(`${ok ? "PASS" : "FAIL"}: ${testCase.name}`);
	if (!ok) {
		console.log(`  expected: ${JSON.stringify(testCase.expect)}`);
		console.log(`  actual:   ${JSON.stringify(text)}`);
		failed++;
	}

	const viewport = snapshotToAnsiContentLines(emu.getViewportSnapshot())
		.map((line) => line.replace(/\x1b\[[0-9;]*m/g, ""))
		.filter((line) => line.trim())
		.join("\n");
	if (!viewport.includes(testCase.expect.split("\n").at(-1)!)) {
		console.log(`FAIL: ${testCase.name} (viewport disagrees with scrollback)`);
		failed++;
	}
}

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
