import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  agentMessagesAreHidden,
  registerAgentMessages,
} from "../src/agent-messages.js";

describe("messages that are only for the agent", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "pi-tree-editor-"));
    vi.stubEnv("PI_CODING_AGENT_DIR", join(dir, "agent"));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  function writeSetting(folder: string, value: unknown): void {
    writeSettings(folder, { hideAgentMessages: value });
  }

  function writeSettings(folder: string, own: unknown): void {
    mkdirSync(join(dir, folder), { recursive: true });
    writeFileSync(
      join(dir, folder, "settings.json"),
      JSON.stringify({ "pi-tree-editor": own }),
    );
  }

  function start(trusted = true) {
    const notify = vi.fn();
    const ctx = {
      cwd: dir,
      isProjectTrusted: () => trusted,
      ui: { notify },
    };
    let command: any;
    let onStart: any;
    registerAgentMessages({
      registerCommand: (_name: string, options: unknown) => (command = options),
      on: (_name: string, handler: unknown) => (onStart = handler),
    } as never);
    const begin = (reason: string): void => onStart({ reason }, ctx);
    begin("startup");
    return {
      begin,
      run: async (args: string) => {
        await command.handler(args, ctx);
        return notify.mock.calls.at(-1);
      },
      notify,
      complete: (prefix: string) => command.getArgumentCompletions(prefix),
    };
  }

  it("shows them by default, and follows the settings", () => {
    start();
    expect(agentMessagesAreHidden()).toBe(false);
    writeSetting("agent", true);
    start();
    expect(agentMessagesAreHidden()).toBe(true);
    writeSetting(".pi", false);
    start();
    expect(agentMessagesAreHidden()).toBe(false);
    start(false);
    expect(agentMessagesAreHidden()).toBe(true);
  });

  it("warns about a wrong setting", () => {
    writeSetting("agent", "yes");
    const { notify } = start();
    expect(agentMessagesAreHidden()).toBe(false);
    expect(notify).toHaveBeenCalledWith(
      expect.stringContaining("must be true or false"),
      "warning",
    );
    writeSettings("agent", true);
    expect(start().notify).toHaveBeenCalledWith(
      expect.stringContaining("must be an object"),
      "warning",
    );
    expect(agentMessagesAreHidden()).toBe(false);
  });

  it("follows the command until the session ends, also after a reload", async () => {
    writeSetting("agent", true);
    const { run, begin } = start();
    expect((await run("agent-messages show"))?.[0]).toContain("/tree shows");
    expect(agentMessagesAreHidden()).toBe(false);
    begin("reload");
    expect(agentMessagesAreHidden()).toBe(false);
    expect((await run("agent-messages hide"))?.[0]).toContain("/tree hides");
    expect(agentMessagesAreHidden()).toBe(true);
    await run("agent-messages show");
    begin("resume");
    expect(agentMessagesAreHidden()).toBe(true);
    begin("reload");
    expect(agentMessagesAreHidden()).toBe(true);
  });

  it("only tells the state without a choice", async () => {
    const { run } = start();
    expect(await run("agent-messages")).toEqual([
      "/tree shows messages that are only for the agent.",
      "info",
    ]);
    expect(agentMessagesAreHidden()).toBe(false);
    for (const args of ["", "agent-messages maybe", "agent-messages hide x"]) {
      expect((await run(args))?.[1]).toBe("error");
    }
    expect(agentMessagesAreHidden()).toBe(false);
  });

  it("completes its arguments", () => {
    const { complete } = start();
    expect(complete("agent-messages h")).toHaveLength(1);
    expect(complete("")).toHaveLength(3);
    expect(complete("x")).toBeNull();
  });
});
