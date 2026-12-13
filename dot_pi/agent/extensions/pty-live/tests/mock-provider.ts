/**
 * Mock provider that runs one bash call with usePTY set from an env var, so a
 * single command can be driven through the PTY path for debugging.
 */

import { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
	const faux = fauxProvider({
		provider: "mock",
		models: [{ id: "mock-model", name: "Mock", contextWindow: 128000, maxTokens: 4096 }],
	});

	pi.registerProvider(faux.provider);

	pi.on("session_start", async () => {
		const command = process.env.MOCK_COMMAND ?? "printf 'line1\nline2\nline3\n'";
		const usePTY = process.env.MOCK_USEPTY !== "false";
		faux.setResponses([
			fauxAssistantMessage(
				[fauxToolCall("bash", { command, usePTY }, { id: "call-1" })],
				{ stopReason: "toolUse" },
			),
			fauxAssistantMessage([fauxText("done")], { stopReason: "stop" }),
		]);
	});
}
