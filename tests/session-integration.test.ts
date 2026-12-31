import { describe, expect, it } from "vitest";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { applySurgery } from "../src/surgery/replay.js";
import { planSurgery } from "../src/surgery/planner.js";
import type { SessionEntryLike } from "../src/surgery/types.js";

function managerEntries(manager: SessionManager): SessionEntryLike[] {
  return manager.getEntries() as unknown as SessionEntryLike[];
}

describe("current Pi SessionManager integration", () => {
  it("reconstructs an edited context without changing source entries", async () => {
    const manager = SessionManager.inMemory("/tmp/pi-tree-editor-test");
    const userId = manager.appendMessage({
      role: "user",
      content: "old",
      timestamp: 1,
    });
    const assistantId = manager.appendMessage({
      role: "assistant",
      content: [{ type: "text", text: "answer" }],
      api: "openai",
      provider: "openai",
      model: "test",
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "stop",
      timestamp: 2,
    });
    const before = structuredClone(managerEntries(manager));
    const plan = planSurgery({
      entries: before,
      leafId: assistantId,
      operations: [{ kind: "edit-text", entryId: userId, text: "new" }],
    });
    const result = await applySurgery(manager as never, plan);
    const after = managerEntries(manager);
    expect(after.find((entry) => entry.id === userId)).toEqual(
      before.find((entry) => entry.id === userId),
    );
    expect(
      after.find((entry) => entry.id === result.oldToNew[userId])?.parentId,
    ).toBe(null);
    expect(manager.getLeafId()).toBe(result.auditEntryId);
    expect(
      manager
        .buildSessionContext()
        .messages.some((message) => JSON.stringify(message).includes("new")),
    ).toBe(true);
  });

  it("preserves interleaved custom messages while reconstructing a tool exchange", async () => {
    const manager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-interleaved-test",
    );
    const userId = manager.appendMessage({
      role: "user",
      content: "run",
      timestamp: 1,
    });
    const callId = manager.appendMessage({
      role: "assistant",
      content: [
        { type: "toolCall", id: "call-1", name: "bash", arguments: {} },
      ],
      api: "openai",
      provider: "openai",
      model: "test",
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "toolUse",
      timestamp: 2,
    });
    const noteId = manager.appendCustomMessageEntry(
      "inter-agent-message",
      "status",
      true,
    );
    const resultId = manager.appendMessage({
      role: "toolResult",
      toolCallId: "call-1",
      toolName: "bash",
      content: [{ type: "text", text: "ok" }],
      isError: false,
      timestamp: 3,
    });
    const leafId = manager.appendMessage({
      role: "assistant",
      content: [{ type: "text", text: "done" }],
      api: "openai",
      provider: "openai",
      model: "test",
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "stop",
      timestamp: 4,
    });
    const before = structuredClone(managerEntries(manager));
    const plan = planSurgery({
      entries: before,
      leafId,
      operations: [{ kind: "edit-text", entryId: userId, text: "changed" }],
    });
    await applySurgery(manager as never, plan);

    const active = manager.getBranch();
    const activeNote = active.find(
      (entry) => entry.type === "custom_message" && entry.content === "status",
    );
    const activeCall = active.find(
      (entry) =>
        entry.type === "message" &&
        (entry.message as { role?: string }).role === "assistant" &&
        Array.isArray((entry.message as { content?: unknown }).content) &&
        (entry.message as { content: Array<{ type?: string }> }).content[0]
          ?.type === "toolCall",
    );
    const activeResult = active.find(
      (entry) =>
        entry.type === "message" &&
        (entry.message as { role?: string }).role === "toolResult",
    );
    expect(active.find((entry) => entry.id === noteId)).toBeUndefined();
    expect(active.find((entry) => entry.id === callId)).toBeUndefined();
    expect(active.find((entry) => entry.id === resultId)).toBeUndefined();
    expect(activeNote?.parentId).toBe(activeCall?.id);
    expect(activeResult?.parentId).toBe(activeNote?.id);
    expect(
      manager
        .buildSessionContext()
        .messages.some((message) => JSON.stringify(message).includes("status")),
    ).toBe(true);
  });

  it("inserts a visible context note into the effective context", async () => {
    const manager = SessionManager.inMemory("/tmp/pi-tree-editor-note-test");
    const userId = manager.appendMessage({
      role: "user",
      content: "hello",
      timestamp: 1,
    });
    const before = managerEntries(manager);
    const plan = planSurgery({
      entries: before,
      leafId: userId,
      operations: [
        {
          kind: "insert-note",
          anchorUnitId: userId,
          position: "after",
          text: "remember this",
        },
      ],
    });
    const result = await applySurgery(manager as never, plan);
    expect(result.insertedNoteIds).toHaveLength(1);
    expect(
      manager
        .buildSessionContext()
        .messages.some((message) =>
          JSON.stringify(message).includes("remember this"),
        ),
    ).toBe(true);
  });

  it("keeps tool calls and results together when removing the exchange", async () => {
    const manager = SessionManager.inMemory("/tmp/pi-tree-editor-tool-test");
    const userId = manager.appendMessage({
      role: "user",
      content: "run",
      timestamp: 1,
    });
    const callId = manager.appendMessage({
      role: "assistant",
      content: [
        { type: "toolCall", id: "call-1", name: "bash", arguments: {} },
      ],
      api: "openai",
      provider: "openai",
      model: "test",
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "toolUse",
      timestamp: 2,
    });
    const resultId = manager.appendMessage({
      role: "toolResult",
      toolCallId: "call-1",
      toolName: "bash",
      content: [{ type: "text", text: "ok" }],
      isError: false,
      timestamp: 3,
    });
    const leafId = manager.appendMessage({
      role: "assistant",
      content: [{ type: "text", text: "done" }],
      api: "openai",
      provider: "openai",
      model: "test",
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "stop",
      timestamp: 4,
    });
    const before = managerEntries(manager);
    const plan = planSurgery({
      entries: before,
      leafId,
      operations: [{ kind: "remove-unit", unitId: callId }],
    });
    expect(plan.removedEntryIds).toEqual([callId, resultId]);
    await applySurgery(manager as never, plan);
    const active = manager.getBranch().map((entry) => entry.id);
    expect(active).not.toContain(callId);
    expect(active).not.toContain(resultId);
    expect(active).toContain(userId);
    expect(
      manager
        .buildSessionContext()
        .messages.some((message) => JSON.stringify(message).includes("done")),
    ).toBe(true);
  });

  describe("with edits of the model context", () => {
    const usage = {
      input: 1,
      output: 1,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 2,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 1 },
    };

    /** The second question and its answer are replaced with a summary. */
    function createEditedSession(thinkingSignature?: string) {
      const manager = SessionManager.inMemory("/tmp/pi-tree-editor-edits-test");
      const user = (content: string) =>
        manager.appendMessage({ role: "user", content, timestamp: 1 });
      const assistant = (text: string) =>
        manager.appendMessage({
          role: "assistant",
          content: [
            {
              type: "thinking",
              thinking: "old reasoning",
              ...(thinkingSignature && { thinkingSignature }),
            },
            { type: "text", text },
          ],
          api: "openai",
          provider: "openai",
          model: "test",
          usage,
          stopReason: "stop",
          timestamp: 1,
        });
      const ids = {
        firstQuestion: user("first question"),
        secondQuestion: user("second question"),
        secondAnswer: assistant("second answer"),
      };
      manager.appendUsage("subagent", "openai", "test", usage);
      manager.appendContextEdit(ids.secondQuestion, { content: "summary" });
      manager.appendContextEdit(ids.secondAnswer, null);
      user("third question");
      return { manager, ids };
    }

    async function apply(
      manager: SessionManager,
      operations: Parameters<typeof planSurgery>[0]["operations"],
    ): Promise<string[]> {
      const plan = planSurgery({
        entries: structuredClone(managerEntries(manager)),
        leafId: manager.getLeafId()!,
        operations,
      });
      await applySurgery(manager as never, plan);
      return manager
        .buildSessionContext()
        .messages.map((message) =>
          "content" in message
            ? typeof message.content === "string"
              ? message.content
              : JSON.stringify(message.content)
            : "",
        );
    }

    it("keeps them in the new branch", async () => {
      const { manager, ids } = createEditedSession();

      const context = await apply(manager, [
        { kind: "edit-text", entryId: ids.firstQuestion, text: "changed" },
      ]);

      expect(context).toEqual(["changed", "summary", "third question"]);
    });

    it("drops the edit of an entry that the user changes", async () => {
      const { manager, ids } = createEditedSession();

      const context = await apply(manager, [
        { kind: "edit-text", entryId: ids.secondQuestion, text: "changed" },
      ]);

      expect(context).toEqual(["first question", "changed", "third question"]);
    });

    it.each([
      {
        name: "reasoning",
        operation: { kind: "edit-reasoning", blockIndex: 0, thinking: "new" },
        kept: ["new", "second answer"],
      },
      {
        name: "a signed block",
        operation: {
          kind: "edit-unsigned",
          blockIndex: 0,
          blockType: "thinking",
          text: "new",
        },
        signature: "signed",
        kept: ["new", "second answer"],
      },
      {
        name: "a removed block",
        operation: {
          kind: "remove-block",
          blockIndex: 0,
          blockType: "thinking",
          signatureDetached: false,
          unsafe: false,
        },
        kept: ["second answer"],
      },
    ])(
      "drops the edit of an answer in which the user changes $name",
      async ({ operation, signature, kept }) => {
        const { manager, ids } = createEditedSession(signature);

        const context = await apply(manager, [
          { ...operation, entryId: ids.secondAnswer } as never,
        ]);

        // The hidden answer is back, with the user's change.
        expect(context).toHaveLength(4);
        for (const text of kept) expect(context[2]).toContain(text);
        expect(context[2]).not.toContain("old reasoning");
      },
    );

    it("drops the edit of an entry that the user removes", async () => {
      const { manager, ids } = createEditedSession();

      const context = await apply(manager, [
        { kind: "remove-unit", unitId: ids.secondQuestion },
      ]);

      expect(context).toEqual(["first question", "third question"]);
    });

    it("does not copy recorded usage, which would count twice", async () => {
      const { manager, ids } = createEditedSession();

      await apply(manager, [
        { kind: "edit-text", entryId: ids.firstQuestion, text: "changed" },
      ]);

      const recorded = managerEntries(manager).filter(
        (entry) => entry.type === "usage",
      );
      expect(recorded).toHaveLength(1);
    });
  });
});
