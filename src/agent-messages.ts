import {
  getAgentDir,
  SettingsManager,
  type ExtensionAPI,
  type ExtensionContext,
} from "@earendil-works/pi-coding-agent";

const SETTINGS_KEY = "pi-tree-editor";
/** What the user chose with the command. Kept here, it survives `/reload`. */
const CHOICE = Symbol.for("arcanemachine.pi-tree-editor.agent-messages-hidden");
const memory = globalThis as { [CHOICE]?: boolean };
const USAGE = "Usage: /tree-editor agent-messages [show|hide]";

let hidden = false;

/** Whether `/tree` leaves out messages that extensions send only to the agent. */
export function agentMessagesAreHidden(): boolean {
  return hidden;
}

export function setAgentMessagesHidden(next: boolean): void {
  hidden = next;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Off unless a setting turns it on. Trusted project settings come first. */
function readSetting(ctx: ExtensionContext): boolean {
  try {
    const projectTrusted = ctx.isProjectTrusted();
    const manager = SettingsManager.create(ctx.cwd, getAgentDir(), {
      projectTrusted,
    });
    const scopes: unknown[] = [
      ...(projectTrusted ? [manager.getProjectSettings()] : []),
      manager.getGlobalSettings(),
    ];
    for (const settings of scopes) {
      const own = isRecord(settings) ? settings[SETTINGS_KEY] : undefined;
      if (own === undefined) continue;
      if (!isRecord(own)) {
        ctx.ui.notify(
          `Ignoring the ${SETTINGS_KEY} settings: they must be an object.`,
          "warning",
        );
        continue;
      }
      const value = own.hideAgentMessages;
      if (typeof value === "boolean") return value;
      if (value !== undefined) {
        ctx.ui.notify(
          `Ignoring ${SETTINGS_KEY}.hideAgentMessages: it must be true or false.`,
          "warning",
        );
      }
    }
  } catch {
    // Pi reports broken settings itself.
  }
  return false;
}

export function registerAgentMessages(pi: ExtensionAPI): void {
  pi.on("session_start", (event, ctx) => {
    if (event.reason !== "reload") memory[CHOICE] = undefined;
    hidden = memory[CHOICE] ?? readSetting(ctx);
  });

  pi.registerCommand("tree-editor", {
    description: "Show or hide messages in /tree that are only for the agent",
    getArgumentCompletions: (prefix) => {
      const matches = [
        {
          value: "agent-messages",
          description: "Tell whether /tree hides messages for the agent",
        },
        {
          value: "agent-messages hide",
          description: "Hide messages for the agent in /tree",
        },
        {
          value: "agent-messages show",
          description: "Show messages for the agent in /tree",
        },
      ].filter(({ value }) => value.startsWith(prefix));
      return matches.length > 0
        ? matches.map((match) => ({ ...match, label: match.value }))
        : null;
    },
    handler: async (args, ctx) => {
      const [topic, choice, ...rest] = args.trim().toLowerCase().split(/\s+/);
      if (
        topic !== "agent-messages" ||
        rest.length > 0 ||
        (choice !== undefined && choice !== "show" && choice !== "hide")
      ) {
        ctx.ui.notify(USAGE, "error");
        return;
      }
      if (choice) {
        hidden = choice === "hide";
        memory[CHOICE] = hidden;
      }
      ctx.ui.notify(
        hidden
          ? "/tree hides messages that are only for the agent. Ctrl+A in /tree shows all entries."
          : "/tree shows messages that are only for the agent.",
        "info",
      );
    },
  });
}
