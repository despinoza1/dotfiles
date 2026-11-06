/**
 * Bloviating Extension
 *
 * Replaces pi's "Working" streaming message with "Bloviating".
 *
 * Usage:
 *   Loaded automatically from ~/.pi/agent/extensions/
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
	pi.on("session_start", async (_event, ctx) => {
		ctx.ui.setWorkingMessage("Bloviating");
	});
}
