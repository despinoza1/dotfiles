import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function piNocd(pi: ExtensionAPI): void {
  pi.on("before_agent_start", (event, ctx) => {
    event.systemPromptOptions.sections["working_directory"] = (
      `Shell commands already execute in \`${ctx.cwd}\`. ` +
      "Never prefix a command with `cd` into the current working directory -- " +
      `neither \`cd ${ctx.cwd} &&\` nor \`cd $(pwd) &&\`. ` +
      "Just run the command directly."
    )
  });
}
