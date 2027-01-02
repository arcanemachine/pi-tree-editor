import { setAgentMessagesHidden } from "../src/agent-messages.js";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { installNativeHooks } from "../src/native/internal-imports.js";
import { activePath } from "../src/surgery/active-path.js";
import type { SessionEntryLike } from "../src/surgery/types.js";
import {
  getHookStatus,
  selectorState,
  setActiveMode,
  setExtensionContext,
} from "../src/native/patch-state.js";

describe("native tree editor interaction", () => {
  it("can hide messages that extensions send only to the agent", async () => {
    await installNativeHooks();
    const base = await import.meta.resolve("@earendil-works/pi-coding-agent");
    const { initTheme } = await import(
      new URL("./modes/interactive/theme/theme.js", base).href
    );
    initTheme("dark", false);
    const { TreeSelectorComponent } = await import(
      new URL("./modes/interactive/components/tree-selector.js", base).href
    );
    const manager = SessionManager.inMemory("/tmp/pi-tree-editor-ui-test");
    const labeled = manager.appendCustomMessageEntry("x", "labeled", false);
    manager.appendLabelChange(labeled, "keep");
    manager.appendCustomMessageEntry("x", "shown in the chat", true);
    const userId = manager.appendMessage({
      role: "user",
      content: "my question",
      timestamp: 1,
    });
    const leafId = manager.appendCustomMessageEntry("x", "for agents", false);
    setActiveMode({ sessionManager: manager } as never);
    setExtensionContext({ hasUI: true, ui: { notify: () => {} } } as never);
    const picked: string[] = [];
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      leafId,
      30,
      (id: string) => picked.push(id),
      () => undefined,
    );
    const screen = (): string => selector.render(100).join("\n");

    // Off by default.
    expect(screen()).toContain("for agents");
    setAgentMessagesHidden(true);
    onTestFinished(() => setAgentMessagesHidden(false));
    expect(screen()).toContain("my question");
    expect(screen()).toContain("shown in the chat");
    expect(screen()).toContain("labeled");
    expect(screen()).not.toContain("for agents");
    selector.handleInput("\r");
    expect(picked).toEqual([userId]);

    // The filter for all entries still has it, also after a search.
    const list = selector.getTreeList();
    const setFilter = (mode: string): void => {
      list.filterMode = mode;
      list.applyFilter();
    };
    setFilter("all");
    expect(screen()).toContain("for agents");
    setFilter("no-tools");
    expect(screen()).not.toContain("for agents");
    setFilter("default");
    expect(screen()).not.toContain("for agents");

    // A search that only finds hidden messages does not move the selection.
    list.selectedIndex = 0;
    const first = list.getSelectedNode().entry.id;
    for (const key of "agents") selector.handleInput(key);
    expect(screen()).not.toContain("for agents");
    expect(list.getSelectedNode()).toBeUndefined();
    selector.handleInput("\x1b");
    expect(list.getSelectedNode().entry.id).toBe(first);
  });

  it("uses selector-local input for inserting a note", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { initTheme } = await import(
      new URL(
        "./modes/interactive/theme/theme.js",
        await import.meta.resolve("@earendil-works/pi-coding-agent"),
      ).href
    );
    initTheme("dark", false);
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory("/tmp/pi-tree-editor-ui-test");
    const leafId = manager.appendMessage({
      role: "user",
      content: "hello",
      timestamp: 1,
    });
    setActiveMode({ sessionManager: manager } as never);
    const notifications: string[] = [];
    setExtensionContext({
      hasUI: true,
      isIdle: () => true,
      ui: {
        notify: (message: string) => notifications.push(message),
        select: async () => undefined,
        editor: async () => {
          throw new Error("modal editor should not be used");
        },
      },
    } as never);
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      leafId,
      30,
      () => undefined,
      () => undefined,
    );
    expect(selector.render(100).join("\n")).toContain("Tab edit mode");
    selector.handleInput("\t");
    expect(selector.render(100).join("\n")).toContain(
      "Tree editor ON: ctrl+s save · e edit · d remove · a/Shift+A insert · u unstage",
    );
    expect(notifications.at(-1)).toContain(
      "Tree editor mode: ctrl+s save, e edit, d remove, a insert, u unstage",
    );
    selector.handleInput("a");
    expect(selectorState(selector).flow).toBe("role-choice");
    expect(selector.render(100).join("\n")).toContain("User");
    selector.handleInput("\r");
    selector.handleInput("n");
    selector.handleInput("o");
    selector.handleInput("t");
    selector.handleInput("e");
    selector.handleInput("\r");
    const state = selectorState(selector);
    expect(state.inlineInput).toBeUndefined();
    expect(state.operations).toEqual([
      {
        kind: "insert",
        anchorUnitId: leafId,
        position: "after",
        role: "user",
        text: "note",
      },
    ]);

    selector.handleInput("\x13");
    expect(selectorState(selector).flow).toBe("save-review");
    expect(selector.render(100).join("\n")).toContain(
      "Tree editor save: ctrl+s · Yes apply and reopen tree · Cancel keep staged",
    );
    expect(selector.render(100).join("\n")).toContain("Save 1 staged item?");
    selector.handleInput("\u001b");
    expect(selectorState(selector).flow).toBeUndefined();
    expect(selectorState(selector).operations).toHaveLength(1);

    selector.handleInput("\u001b");
    expect(selectorState(selector).flow).toBe("exit-confirm");
    expect(selector.render(100).join("\n")).toContain(
      "Save changes to 1 staged item?",
    );
    expect(selector.render(100).join("\n")).toContain(
      "→ Yes. Return to conversation",
    );
    expect(selector.render(100).join("\n")).toContain(
      "No. Return to tree and continue making changes",
    );
    expect(selector.render(100).join("\n")).toContain(
      "No. Return to conversation and abandon staged changes",
    );
    selector.handleInput("\u001b");
    expect(selectorState(selector).flow).toBeUndefined();
    expect(selectorState(selector).operations).toHaveLength(1);
  });

  it("pauses native tree search while editor mode is active", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-search-pause-test",
    );
    manager.appendMessage({
      role: "user",
      content: "hello searchable entry",
      timestamp: 1,
    });
    const leafId = manager.appendMessage({
      role: "user",
      content: "different entry",
      timestamp: 2,
    });
    setActiveMode({ sessionManager: manager } as never);
    setExtensionContext({
      hasUI: true,
      isIdle: () => true,
      ui: { notify: () => undefined },
    } as never);
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      leafId,
      30,
      () => undefined,
      () => undefined,
    );
    const list = selector.getTreeList();

    selector.handleInput("hello");
    expect(list.getSearchQuery()).toBe("hello");
    selector.handleInput("\t");
    expect(selector.render(100).join("\n")).toContain(
      "Search paused in tree editor mode: hello",
    );

    selector.handleInput("x");
    selector.handleInput("\x7f");
    expect(list.getSearchQuery()).toBe("hello");

    selector.handleInput("\t");
    expect(selector.render(100).join("\n")).not.toContain(
      "Search paused in tree editor mode",
    );
    selector.handleInput("x");
    expect(list.getSearchQuery()).toBe("hellox");
  });

  it("keeps long-message tree rendering bounded while navigating", async () => {
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-overflow-test",
    );
    let parent: string | null = null;
    for (let index = 0; index < 12; index += 1) {
      parent = manager.appendMessage({
        role: "user",
        content: `${index}: ${"long message content ".repeat(20)}`,
        timestamp: index,
      });
    }
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      parent,
      24,
      () => undefined,
      () => undefined,
    );
    const list = selector.getTreeList();
    const initialCount = list.render(48).length;
    for (let index = 0; index < 20; index += 1) {
      selector.handleInput(index % 2 === 0 ? "\u001b[B" : "\u001b[A");
      const lines = list.render(48);
      expect(lines).toHaveLength(initialCount);
      expect(lines.every((line: string) => visibleWidth(line) <= 48)).toBe(
        true,
      );
    }
    selector.handleInput("\t");
    expect(list.render(48)).toHaveLength(initialCount);
    expect(
      selector.render(48).every((line: string) => visibleWidth(line) <= 48),
    ).toBe(true);
  });

  it("exits directly with no staged changes", async () => {
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory("/tmp/pi-tree-editor-exit-test");
    const leafId = manager.appendMessage({
      role: "user",
      content: "hello",
      timestamp: 1,
    });
    setActiveMode({ sessionManager: manager } as never);
    const notifications: string[] = [];
    setExtensionContext({
      hasUI: true,
      isIdle: () => true,
      ui: { notify: (message: string) => notifications.push(message) },
    } as never);
    let exited = false;
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      leafId,
      30,
      () => undefined,
      () => {
        exited = true;
      },
    );
    selector.handleInput("\t");
    expect(selector.render(100).join("\n")).toContain("Tree editor ON");
    selector.handleInput("\r");
    expect(notifications.at(-1)).toBe("Press Tab to exit tree editor mode");
    selector.handleInput("\u001b");
    expect(selectorState(selector).flow).toBeUndefined();
    expect(selectorState(selector).editMode).toBe(false);
    expect(exited).toBe(true);
  });

  it("navigates confirmation menus and preserves staged work", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory("/tmp/pi-tree-editor-menu-test");
    const leafId = manager.appendMessage({
      role: "user",
      content: "hello",
      timestamp: 1,
    });
    setActiveMode({
      sessionManager: manager,
      ui: { terminal: { rows: 40 }, requestRender: () => undefined },
    } as never);
    const menuNotifications: string[] = [];
    setExtensionContext({
      hasUI: true,
      isIdle: () => true,
      ui: { notify: (message: string) => menuNotifications.push(message) },
    } as never);
    let exited = false;
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      leafId,
      30,
      () => undefined,
      () => {
        exited = true;
      },
    );
    selector.handleInput("\t");
    selector.handleInput("a");
    selector.handleInput("n");
    selector.handleInput("o");
    selector.handleInput("t");
    selector.handleInput("e");
    selector.handleInput("\r");
    selector.handleInput("\x13");
    expect(selector.render(48).join("\n")).toContain("→ Yes");
    selector.handleInput("\u001b[B");
    expect(selector.render(48).join("\n")).toContain("→ Cancel");
    selector.handleInput("\r");
    expect(selectorState(selector).flow).toBeUndefined();
    expect(selectorState(selector).operations).toHaveLength(1);
    expect(exited).toBe(false);

    selector.handleInput("\x13");
    selector.handleInput("\r");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(selectorState(selector).operations).toHaveLength(0);
    expect(selectorState(selector).editMode).toBe(false);
    expect(exited).toBe(true);
    expect(menuNotifications.at(-1)).toContain("/tree could not be reopened");

    const exitManager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-menu-exit-test",
    );
    const exitLeafId = exitManager.appendMessage({
      role: "user",
      content: "hello",
      timestamp: 1,
    });
    let exitTreeReopened = 0;
    setActiveMode({
      sessionManager: exitManager,
      showTreeSelector: () => {
        exitTreeReopened += 1;
      },
      ui: { terminal: { rows: 40 }, requestRender: () => undefined },
    } as never);
    let exitDiscarded = false;
    const exitSelector = new TreeSelectorComponent(
      exitManager.getTree(),
      exitLeafId,
      30,
      () => undefined,
      () => {
        exitDiscarded = true;
      },
    );
    exitSelector.handleInput("\t");
    exitSelector.handleInput("a");
    exitSelector.handleInput("x");
    exitSelector.handleInput("\r");
    exitSelector.handleInput("\u001b");
    expect(selectorState(exitSelector).flow).toBe("exit-confirm");
    exitSelector.handleInput("\u001b[B");
    exitSelector.handleInput("\u001b[B");
    expect(exitSelector.render(48).join("\n")).toContain("→ No");
    exitSelector.handleInput("\r");
    expect(selectorState(exitSelector).operations).toHaveLength(0);
    expect(selectorState(exitSelector).editMode).toBe(false);
    expect(exitDiscarded).toBe(true);
    expect(exitTreeReopened).toBe(0);

    const applyManager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-menu-exit-apply-test",
    );
    const applyLeafId = applyManager.appendMessage({
      role: "user",
      content: "hello",
      timestamp: 1,
    });
    let applyTreeReopened = 0;
    let conversationClears = 0;
    let conversationRenders = 0;
    setActiveMode({
      sessionManager: applyManager,
      showTreeSelector: () => {
        applyTreeReopened += 1;
      },
      chatContainer: {
        clear: () => {
          conversationClears += 1;
        },
      },
      renderInitialMessages: () => {
        conversationRenders += 1;
      },
      ui: { terminal: { rows: 40 }, requestRender: () => undefined },
    } as never);
    let exitApplied = false;
    const applySelector = new TreeSelectorComponent(
      applyManager.getTree(),
      applyLeafId,
      30,
      () => undefined,
      () => {
        exitApplied = true;
      },
    );
    applySelector.handleInput("\t");
    applySelector.handleInput("a");
    applySelector.handleInput("x");
    applySelector.handleInput("\r");
    applySelector.handleInput("\u001b");
    expect(applySelector.render(48).join("\n")).toContain(
      "→ Yes. Return to conversation",
    );
    applySelector.handleInput("\r");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(selectorState(applySelector).operations).toHaveLength(0);
    expect(exitApplied).toBe(true);
    expect(applyTreeReopened).toBe(0);
    expect(conversationClears).toBe(1);
    expect(conversationRenders).toBe(1);
  });

  it("reopens a fresh tree after Ctrl+S saves", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-save-tree-test",
    );
    const originalValue = "original tree value";
    const editedValue = "updated tree value";
    const leafId = manager.appendMessage({
      role: "user",
      content: originalValue,
      timestamp: 1,
    });
    let reopened = 0;
    let reopenedLeaf: string | null = null;
    let reopenedEntryCount = 0;
    let exited = 0;
    const callOrder: string[] = [];
    const conversationMessagesAtRender: string[][] = [];
    let conversationClears = 0;
    let conversationRenders = 0;
    const activePathMessages = () =>
      activePath(
        manager.getEntries() as unknown as SessionEntryLike[],
        manager.getLeafId(),
      ).flatMap((entry) => {
        if (
          entry.type !== "message" ||
          !entry.message ||
          typeof entry.message !== "object"
        ) {
          return [];
        }
        const content = (entry.message as { content?: unknown }).content;
        return typeof content === "string" ? [content] : [];
      });
    setActiveMode({
      sessionManager: manager,
      showTreeSelector: () => {
        callOrder.push("fresh-tree-open");
        reopened += 1;
        reopenedLeaf = manager.getLeafId();
        reopenedEntryCount = manager.getEntries().length;
      },
      chatContainer: {
        clear: () => {
          callOrder.push("conversation-clear");
          conversationClears += 1;
        },
      },
      renderInitialMessages: () => {
        callOrder.push("conversation-render");
        conversationRenders += 1;
        conversationMessagesAtRender.push(activePathMessages());
      },
      showStatus: () => {
        callOrder.push("status");
      },
      ui: {
        requestRender: () => {
          callOrder.push("request-render");
        },
      },
    } as never);
    setExtensionContext({
      hasUI: true,
      isIdle: () => true,
      ui: { notify: () => undefined },
    } as never);
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      leafId,
      30,
      () => undefined,
      () => {
        callOrder.push("old-tree-close");
        exited += 1;
      },
    );
    selector.handleInput("\t");
    selector.handleInput("e");
    selector.handleInput("\x05");
    for (const _ of originalValue) selector.handleInput("\x7f");
    selector.handleInput(editedValue);
    selector.handleInput("\r");
    selector.handleInput("\u0013");
    expect(selectorState(selector).flow).toBe("save-review");
    selector.handleInput("\r");
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(selectorState(selector).operations).toHaveLength(0);
    expect(selectorState(selector).editMode).toBe(false);
    expect(exited).toBe(1);
    expect(reopened).toBe(1);
    expect(reopenedLeaf).not.toBe(leafId);
    expect(reopenedEntryCount).toBe(manager.getEntries().length);
    expect(conversationClears).toBe(1);
    expect(conversationRenders).toBe(1);
    expect(conversationMessagesAtRender).toEqual([[editedValue]]);
    expect(callOrder.indexOf("old-tree-close")).toBeLessThan(
      callOrder.indexOf("conversation-clear"),
    );
    expect(callOrder.indexOf("conversation-clear")).toBeLessThan(
      callOrder.indexOf("conversation-render"),
    );
    expect(callOrder.indexOf("conversation-render")).toBeLessThan(
      callOrder.indexOf("fresh-tree-open"),
    );
    expect(
      manager
        .getEntries()
        .some(
          (entry) =>
            entry.type === "custom" &&
            entry.customType === "pi-tree-editor.surgery",
        ),
    ).toBe(true);
  });

  it("saves changes staged while a tool was running, and keeps what arrived", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory("/tmp/pi-tree-editor-busy-test");
    const userId = manager.appendMessage({
      role: "user",
      content: "question",
      timestamp: 1,
    });
    manager.appendMessage({
      role: "assistant",
      content: [{ type: "toolCall", id: "call", name: "bash", arguments: {} }],
      timestamp: 2,
    } as never);
    setActiveMode({ sessionManager: manager } as never);
    let idle = false;
    const notices: string[] = [];
    setExtensionContext({
      hasUI: true,
      isIdle: () => idle,
      ui: { notify: (message: string) => notices.push(message) },
    } as never);
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      userId,
      30,
      () => undefined,
      () => undefined,
    );
    selector.handleInput("\t");
    selector.handleInput("e");
    selector.handleInput("\x05");
    selector.handleInput(" edited");
    selector.handleInput("\r");
    selector.handleInput("\u0013");
    expect(selectorState(selector).flow).toBeUndefined();
    expect(notices.at(-1)).toBe(
      "Wait for the current response to finish, then save again",
    );
    expect(selectorState(selector).operations).toHaveLength(1);

    manager.appendMessage({
      role: "toolResult",
      toolCallId: "call",
      toolName: "bash",
      content: [{ type: "text", text: "result" }],
      isError: false,
      timestamp: 3,
    } as never);
    manager.appendMessage({
      role: "user",
      content: "arrived meanwhile",
      timestamp: 4,
    });
    idle = true;
    selector.handleInput("\u0013");
    expect(selectorState(selector).flow).toBe("save-review");
    selector.handleInput("\r");
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(selectorState(selector).operations).toHaveLength(0);
    const messages = activePath(
      manager.getEntries() as never,
      manager.getLeafId(),
    ).flatMap((entry) => {
      const message = entry.message as
        | { role: string; content: unknown }
        | undefined;
      if (!message) return [];
      return [
        typeof message.content === "string" ? message.content : message.role,
      ];
    });
    expect(messages).toEqual([
      "question edited",
      "assistant",
      "toolResult",
      "arrived meanwhile",
    ]);
  });

  it("keeps staged operations when save planning fails", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-menu-planning-failure-test",
    );
    const leafId = manager.appendMessage({
      role: "user",
      content: "hello",
      timestamp: 1,
    });
    setActiveMode({ sessionManager: manager } as never);
    setExtensionContext({
      hasUI: true,
      isIdle: () => true,
      ui: { notify: () => undefined },
    } as never);
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      leafId,
      30,
      () => undefined,
      () => undefined,
    );
    selector.handleInput("\t");
    selector.handleInput("a");
    selector.handleInput("x");
    selector.handleInput("\r");
    const state = selectorState(selector);
    state.operations.push({
      kind: "edit-text",
      entryId: "missing-entry",
      blockIndex: 0,
      text: "invalid",
    });
    selector.handleInput("\x13");
    expect(state.flow).toBeUndefined();
    expect(state.operations).toHaveLength(2);
    expect(state.editMode).toBe(true);
  });

  it("keeps native selector height while editor states replace its content", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const nativeUrl = `${treeSelectorUrl}?native-height-regression`;
    const [
      { TreeSelectorComponent },
      { TreeSelectorComponent: NativeSelector },
    ] = await Promise.all([import(treeSelectorUrl), import(nativeUrl)]);
    const manager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-height-regression",
    );
    const leafId = manager.appendMessage({
      role: "user",
      content: "long initial message\nwith multiple lines\n".repeat(4),
      timestamp: 1,
    });
    setActiveMode({ sessionManager: manager } as never);
    setExtensionContext({
      hasUI: true,
      isIdle: () => true,
      ui: {
        notify: () => undefined,
        select: async () => undefined,
        editor: async () => {
          throw new Error("modal editor should not be used");
        },
      },
    } as never);
    const widths = [100, 48, 24, 18, 12, 4, 1];
    const createSelector = (Selector: typeof TreeSelectorComponent) =>
      new Selector(
        manager.getTree(),
        leafId,
        30,
        () => undefined,
        () => undefined,
      );
    const selector = createSelector(TreeSelectorComponent);
    const native = createSelector(NativeSelector);
    const helpOf = (candidate: typeof selector) =>
      (
        candidate.children as Array<{
          constructor: { name?: string };
          render(width: number): string[];
        }>
      ).find((child) => child.constructor.name === "TreeHelp")!;
    const help = helpOf(selector);
    const nativeHelp = helpOf(native);
    const expectNativeHeight = () => {
      for (const width of widths) {
        const rendered = selector.render(width);
        const nativeRendered = native.render(width);
        const replacementRows = help.render(width);
        const nativeHelpRows = nativeHelp.render(width);
        expect(rendered).toHaveLength(nativeRendered.length);
        expect(replacementRows).toHaveLength(nativeHelpRows.length);
        expect(
          replacementRows.every((line: string) => visibleWidth(line) <= width),
          `replacement overflow at width ${width}`,
        ).toBe(true);
      }
    };

    expectNativeHeight();
    expect(selector.render(100).join("\n")).toContain(
      "Tree editor: Tab edit mode",
    );
    selector.handleInput("\t");
    expectNativeHeight();
    expect(selector.render(100).join("\n")).toContain("Tree editor ON");

    selector.handleInput("a");
    expect(selectorState(selector).flow).toBe("role-choice");
    expect(selector.render(100).join("\n")).toContain("Context note");
    selector.handleInput("\r");
    expect(selectorState(selector).inlineInput).toBeDefined();
    expect(selector.render(100).join("\n")).toContain("Tree editor input");
    native.treeContainer.clear();
    native.labelInputContainer.clear();
    native.labelInputContainer.addChild(
      selector.labelInputContainer.children[0],
    );
    expectNativeHeight();

    selector.handleInput("x");
    selector.handleInput("\r");
    selector.handleInput("\x13");
    expect(selectorState(selector).flow).toBe("save-review");
    expect(selector.render(100).join("\n")).toContain("Tree editor save");
    native.treeContainer.clear();
    native.labelInputContainer.clear();
    native.treeContainer.addChild(selector.labelInputContainer.children[0]);
    expectNativeHeight();

    selector.handleInput("\u001b");
    selector.handleInput("\u001b");
    expect(selectorState(selector).flow).toBe("exit-confirm");
    expect(selector.render(100).join("\n")).toContain(
      "Exit menu: Yes save · No keep editing · No abandon",
    );
    native.treeContainer.clear();
    native.labelInputContainer.clear();
    native.treeContainer.addChild(selector.labelInputContainer.children[0]);
    expectNativeHeight();
  });

  it("keeps multiline inline edits stable and round-trips newlines", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-multiline-input-regression",
    );
    const text = "Quiet morning dew—\na single leaf catches the light.";
    const leafId = manager.appendMessage({
      role: "user",
      content: text,
      timestamp: 1,
    });
    setActiveMode({
      sessionManager: manager,
      ui: { terminal: { rows: 40 }, requestRender: () => undefined },
    } as never);
    setExtensionContext({
      hasUI: true,
      isIdle: () => true,
      ui: { notify: () => undefined },
    } as never);
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      leafId,
      30,
      () => undefined,
      () => undefined,
    );
    selector.handleInput("\t");
    selector.handleInput("e");
    expect(selectorState(selector).inlineInput).toBeDefined();

    const width = 32;
    const render = () => {
      const lines = selector.render(width);
      expect(
        lines.every(
          (line: string) =>
            !line.includes("\n") &&
            !line.includes("\r") &&
            visibleWidth(line) <= width,
        ),
      ).toBe(true);
      return lines;
    };
    const initialLines = render();
    for (let index = 0; index < 24; index += 1) {
      selector.handleInput(index % 2 === 0 ? "\u001b[D" : "\u001b[C");
      expect(render()).toHaveLength(initialLines.length);
    }

    selector.handleInput("\r");
    expect(selectorState(selector).inlineInput).toBeUndefined();
    expect(selectorState(selector).operations).toEqual([
      {
        kind: "edit-text",
        entryId: leafId,
        blockIndex: 0,
        text,
      },
    ]);

    selector.handleInput("e");
    expect(selectorState(selector).inlineInput).toBeDefined();
    selector.handleInput("\u001b");
    expect(selectorState(selector).inlineInput).toBeUndefined();
    expect(selectorState(selector).operations).toHaveLength(1);
  });

  it("preserves multiline whitespace and newline forms", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const texts = [
      "  leading space\r\ntrailing space  ",
      "  leading carriage\rtrailing carriage  ",
    ];
    for (const text of texts) {
      const manager = SessionManager.inMemory(
        "/tmp/pi-tree-editor-multiline-whitespace-regression",
      );
      const leafId = manager.appendMessage({
        role: "user",
        content: text,
        timestamp: 1,
      });
      setActiveMode({
        sessionManager: manager,
        ui: { terminal: { rows: 40 }, requestRender: () => undefined },
      } as never);
      setExtensionContext({
        hasUI: true,
        isIdle: () => true,
        ui: { notify: () => undefined },
      } as never);
      const selector = new TreeSelectorComponent(
        manager.getTree(),
        leafId,
        30,
        () => undefined,
        () => undefined,
      );
      selector.handleInput("\t");
      selector.handleInput("e");
      const lines = selector.render(32);
      expect(
        lines.every(
          (line: string) =>
            !line.includes("\n") &&
            !line.includes("\r") &&
            visibleWidth(line) <= 32,
        ),
      ).toBe(true);
      selector.handleInput("\r");
      expect(selectorState(selector).operations[0]).toMatchObject({
        kind: "edit-text",
        text,
      });
    }

    const changedText = "  keep leading\nkeep trailing  ";
    const changedManager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-multiline-changed-regression",
    );
    const changedLeafId = changedManager.appendMessage({
      role: "user",
      content: changedText,
      timestamp: 1,
    });
    setActiveMode({
      sessionManager: changedManager,
      ui: { terminal: { rows: 40 }, requestRender: () => undefined },
    } as never);
    const changedSelector = new TreeSelectorComponent(
      changedManager.getTree(),
      changedLeafId,
      30,
      () => undefined,
      () => undefined,
    );
    changedSelector.handleInput("\t");
    changedSelector.handleInput("e");
    changedSelector.handleInput("\n");
    changedSelector.handleInput("!");
    changedSelector.handleInput("\r");
    expect(selectorState(changedSelector).operations[0]).toMatchObject({
      kind: "edit-text",
      text: `${changedText}\n!`,
    });

    const revertedText = "  revert leading\r\nrevert trailing  ";
    const revertedManager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-multiline-revert-regression",
    );
    const revertedLeafId = revertedManager.appendMessage({
      role: "user",
      content: revertedText,
      timestamp: 1,
    });
    setActiveMode({
      sessionManager: revertedManager,
      ui: { terminal: { rows: 40 }, requestRender: () => undefined },
    } as never);
    const revertedSelector = new TreeSelectorComponent(
      revertedManager.getTree(),
      revertedLeafId,
      30,
      () => undefined,
      () => undefined,
    );
    revertedSelector.handleInput("\t");
    revertedSelector.handleInput("e");
    revertedSelector.handleInput("!");
    revertedSelector.handleInput("\x7f");
    revertedSelector.handleInput("\r");
    expect(selectorState(revertedSelector).operations[0]).toMatchObject({
      kind: "edit-text",
      text: revertedText,
    });
  });

  it("previews staged rows and markers without changing tree geometry", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-staged-display-regression",
    );
    manager.appendMessage({
      role: "user",
      content: "first entry",
      timestamp: 1,
    });
    manager.appendMessage({
      role: "user",
      content: "second entry",
      timestamp: 2,
    });
    const leafId = manager.appendMessage({
      role: "user",
      content: "editable entry",
      timestamp: 3,
    });
    setActiveMode({
      sessionManager: manager,
      ui: { terminal: { rows: 40 }, requestRender: () => undefined },
    } as never);
    setExtensionContext({
      hasUI: true,
      isIdle: () => true,
      ui: { notify: () => undefined },
    } as never);
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      leafId,
      30,
      () => undefined,
      () => undefined,
    );
    const render = (width: number) => {
      const lines = selector.render(width);
      expect(lines.every((line: string) => visibleWidth(line) <= width)).toBe(
        true,
      );
      return lines;
    };
    const normalHeight = render(48).length;

    selector.handleInput("\t");
    selector.handleInput("e");
    selector.handleInput("!");
    selector.handleInput("\r");
    const editedLines = render(48).join("\n");
    expect(editedLines).toContain("[edit]");
    expect(editedLines).toContain("editable entry!");
    const editedEntry = manager
      .getEntries()
      .find((entry) => entry.id === leafId) as
      | { message?: { content?: unknown } }
      | undefined;
    expect(editedEntry?.message?.content).toBe("editable entry");
    expect(render(48)).toHaveLength(normalHeight);

    selector.handleInput("u");
    const restoredLines = render(48).join("\n");
    expect(restoredLines).not.toContain("[edit]");
    expect(restoredLines).toContain("editable entry");

    selector.handleInput("d");
    expect(render(48).join("\n")).toContain("[remove]");
    selector.handleInput("u");
    expect(render(48).join("\n")).not.toContain("[remove]");

    selector.handleInput("a");
    selector.handleInput("n");
    selector.handleInput("o");
    selector.handleInput("t");
    selector.handleInput("e");
    selector.handleInput("\r");
    expect(render(48).join("\n")).toContain("[insert after]");
    selector.handleInput("u");
    expect(render(48).join("\n")).not.toContain("[insert after]");

    selector.handleInput("A");
    selector.handleInput("b");
    selector.handleInput("e");
    selector.handleInput("f");
    selector.handleInput("o");
    selector.handleInput("r");
    selector.handleInput("e");
    selector.handleInput("\r");
    expect(render(48).join("\n")).toContain("[insert before]");
    selector.handleInput("u");
    expect(render(48).join("\n")).not.toContain("[insert before]");

    for (const width of [100, 48, 24, 12, 4]) {
      const widthHeight = render(width).length;
      selector.handleInput("\u001b[A");
      expect(render(width)).toHaveLength(widthHeight);
      selector.handleInput("\u001b[B");
      expect(render(width)).toHaveLength(widthHeight);
    }
  });

  it("keeps distinct staged block edits per entry without mutating it", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-multi-block-preview-regression",
    );
    const content = [
      { type: "text" as const, text: "first block" },
      { type: "text" as const, text: "second block" },
    ];
    const leafId = manager.appendMessage({
      role: "user",
      content,
      timestamp: 1,
    });
    setActiveMode({
      sessionManager: manager,
      ui: { terminal: { rows: 40 }, requestRender: () => undefined },
    } as never);
    setExtensionContext({
      hasUI: true,
      isIdle: () => true,
      ui: { notify: () => undefined },
    } as never);
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      leafId,
      30,
      () => undefined,
      () => undefined,
    );
    selector.handleInput("\t");
    selector.handleInput("e");
    selector.handleInput("1");
    selector.handleInput("A");
    selector.handleInput("\r");
    selector.handleInput("e");
    selector.handleInput("2");
    selector.handleInput("B");
    selector.handleInput("\r");
    expect(selectorState(selector).operations).toHaveLength(2);
    expect(selectorState(selector).operations).toEqual([
      {
        kind: "edit-text",
        entryId: leafId,
        blockIndex: 0,
        text: "first blockA",
      },
      {
        kind: "edit-text",
        entryId: leafId,
        blockIndex: 1,
        text: "second blockB",
      },
    ]);
    const rendered = selector.render(80).join("\n");
    expect(rendered).toContain("[edit]");
    expect(rendered).toContain("first blockAsecond blockB");
    const entry = manager
      .getEntries()
      .find((candidate) => candidate.id === leafId) as
      | { message?: { content?: unknown } }
      | undefined;
    expect(entry?.message?.content).toEqual(content);
  });

  it("replaces staged actions and unstages the selected unit", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const themeUrl = new URL(
      "./modes/interactive/theme/theme.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { initTheme } = await import(themeUrl);
    initTheme("dark", false);
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-latest-wins-regression",
    );
    const leafId = manager.appendMessage({
      role: "user",
      content: "selected",
      timestamp: 1,
    });
    setActiveMode({
      sessionManager: manager,
      ui: { terminal: { rows: 40 }, requestRender: () => undefined },
    } as never);
    const notifications: string[] = [];
    setExtensionContext({
      hasUI: true,
      isIdle: () => true,
      ui: { notify: (message: string) => notifications.push(message) },
    } as never);
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      leafId,
      30,
      () => undefined,
      () => undefined,
    );
    selector.handleInput("\t");
    const staged = () => selectorState(selector).operations;
    const render = () => selector.render(80).join("\n");
    const markerCount = () =>
      (render().match(/\[(?:edit|remove|insert before|insert after)\]/g) ?? [])
        .length;

    selector.handleInput("e");
    selector.handleInput("X");
    selector.handleInput("\r");
    expect(staged()).toHaveLength(1);
    expect(staged()[0]).toMatchObject({ kind: "edit-text", text: "selectedX" });
    expect(markerCount()).toBe(1);

    selector.handleInput("d");
    expect(staged()).toEqual([{ kind: "remove-unit", unitId: leafId }]);
    expect(render()).toContain("[remove]");
    expect(render()).not.toContain("[edit]");

    selector.handleInput("e");
    selector.handleInput("Y");
    selector.handleInput("\r");
    expect(staged()).toHaveLength(1);
    expect(staged()[0]).toMatchObject({ kind: "edit-text", text: "selectedY" });

    selector.handleInput("e");
    selector.handleInput("\r");
    expect(staged()[0]).toMatchObject({ kind: "edit-text", text: "selectedY" });

    selector.handleInput("a");
    selector.handleInput("n");
    selector.handleInput("\r");
    expect(staged()).toHaveLength(1);
    expect(staged()[0]).toMatchObject({
      kind: "insert-note",
      position: "after",
    });
    expect(render()).toContain("[insert after]");
    expect(markerCount()).toBe(1);

    selector.handleInput("e");
    selector.handleInput("Z");
    selector.handleInput("\r");
    expect(staged()[0]).toMatchObject({ kind: "edit-text", text: "selectedZ" });
    expect(render()).not.toContain("[insert after]");

    selector.handleInput("d");
    expect(staged()).toEqual([{ kind: "remove-unit", unitId: leafId }]);
    selector.handleInput("A");
    selector.handleInput("b");
    selector.handleInput("\r");
    expect(staged()[0]).toMatchObject({
      kind: "insert-note",
      position: "before",
    });
    expect(render()).toContain("[insert before]");
    selector.handleInput("a");
    selector.handleInput("a");
    selector.handleInput("\r");
    expect(staged()[0]).toMatchObject({
      kind: "insert-note",
      position: "after",
    });
    expect(render()).not.toContain("[insert before]");
    expect(markerCount()).toBe(1);

    selector.handleInput("u");
    expect(staged()).toHaveLength(0);
    expect(render()).not.toMatch(
      /\[(?:edit|remove|insert before|insert after)\]/,
    );
    selector.handleInput("u");
    expect(notifications.at(-1)).toContain("No staged action");
    const entry = manager.getEntries().find((item) => item.id === leafId) as
      | { message?: { content?: unknown } }
      | undefined;
    expect(entry?.message?.content).toBe("selected");
  });

  it("does not go through the session again on every redraw", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory("/tmp/pi-tree-editor-redraws");
    const append = (content: string) =>
      manager.appendMessage({ role: "user", content, timestamp: 1 });
    append("first");
    append("second");
    setActiveMode({ sessionManager: manager } as never);
    setExtensionContext({
      hasUI: true,
      isIdle: () => true,
      ui: { notify: () => undefined },
    } as never);
    const open = () =>
      new TreeSelectorComponent(
        manager.getTree(),
        manager.getLeafId(),
        30,
        () => undefined,
        () => undefined,
      );

    const selector = open();
    selector.handleInput("\t");
    selector.handleInput("d");
    selector.render(100);
    const getEntries = vi.spyOn(manager, "getEntries");
    selector.handleInput("\u001b[A");
    expect(selector.render(100).join("\n")).toContain("[remove]");
    expect(getEntries).not.toHaveBeenCalled();

    // Entries added later are known, too: the result belongs to its call.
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
    manager.appendMessage({
      role: "toolResult",
      toolCallId: "call-1",
      toolName: "bash",
      content: [{ type: "text", text: "result" }],
      isError: false,
      timestamp: 3,
    });
    const reopened = open();
    reopened.handleInput("\t");
    reopened.handleInput("d");
    expect(selectorState(reopened).operations).toEqual([
      { kind: "remove-unit", unitId: callId },
    ]);
    expect(reopened.render(100).join("\n")).toContain("[remove]");
  });

  it("unstages only the selected unit when several units are staged", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-selected-unstage-regression",
    );
    const firstId = manager.appendMessage({
      role: "user",
      content: "first",
      timestamp: 1,
    });
    const secondId = manager.appendMessage({
      role: "user",
      content: "second",
      timestamp: 2,
    });
    setActiveMode({ sessionManager: manager } as never);
    setExtensionContext({
      hasUI: true,
      isIdle: () => true,
      ui: { notify: () => undefined },
    } as never);
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      secondId,
      30,
      () => undefined,
      () => undefined,
    );
    selector.handleInput("\t");
    selector.handleInput("d");
    selector.handleInput("\u001b[A");
    selector.handleInput("d");
    expect(selectorState(selector).operations).toEqual([
      { kind: "remove-unit", unitId: secondId },
      { kind: "remove-unit", unitId: firstId },
    ]);
    selector.handleInput("\u001b[B");
    selector.handleInput("u");
    expect(selectorState(selector).operations).toEqual([
      { kind: "remove-unit", unitId: firstId },
    ]);
  });

  it("unstages a selected tool logical unit as one action", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-tool-unit-unstage-regression",
    );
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
      timestamp: 1,
    });
    const resultId = manager.appendMessage({
      role: "toolResult",
      toolCallId: "call-1",
      toolName: "bash",
      content: [{ type: "text", text: "result" }],
      isError: false,
      timestamp: 2,
    });
    const before = structuredClone(manager.getEntries());
    setActiveMode({ sessionManager: manager } as never);
    setExtensionContext({
      hasUI: true,
      isIdle: () => true,
      ui: { notify: () => undefined },
    } as never);
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      resultId,
      30,
      () => undefined,
      () => undefined,
    );
    selector.handleInput("\t");
    selector.handleInput("d");
    expect(selectorState(selector).operations).toEqual([
      { kind: "remove-unit", unitId: callId },
    ]);
    expect(selector.render(80).join("\n")).toContain("[remove]");
    selector.handleInput("u");
    expect(selectorState(selector).operations).toHaveLength(0);
    expect(manager.getEntries()).toEqual(before);
  });

  it("keeps legacy plain-string assistant text editable", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-legacy-assistant-regression",
    );
    const leafId = manager.appendMessage({
      role: "assistant",
      content: "legacy answer" as never,
      api: "openai",
      provider: "openai",
      model: "test",
      usage: {
        input: 1,
        output: 1,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 2,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "stop",
      timestamp: 1,
    });
    setActiveMode({
      sessionManager: manager,
      ui: { terminal: { rows: 40 }, requestRender: () => undefined },
    } as never);
    setExtensionContext({
      hasUI: true,
      isIdle: () => true,
      ui: { notify: () => undefined },
    } as never);
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      leafId,
      30,
      () => undefined,
      () => undefined,
    );
    selector.handleInput("\t");
    selector.handleInput("e");
    expect(selectorState(selector).inlineInput).toBeDefined();
    selector.handleInput("!");
    selector.handleInput("\r");
    expect(selectorState(selector).operations[0]).toMatchObject({
      kind: "edit-text",
      entryId: leafId,
    });
  });

  it("refuses to remove an assistant's sole reasoning block", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const themeUrl = new URL(
      "./modes/interactive/theme/theme.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { initTheme } = await import(themeUrl);
    initTheme("dark", false);
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-sole-reasoning-regression",
    );
    const leafId = manager.appendMessage({
      role: "assistant",
      content: [{ type: "thinking", thinking: "only thought" }],
      api: "openai",
      provider: "openai",
      model: "test",
      usage: {
        input: 1,
        output: 1,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 2,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "stop",
      timestamp: 1,
    });
    const notifications: string[] = [];
    setActiveMode({
      sessionManager: manager,
      ui: { terminal: { rows: 40 }, requestRender: () => undefined },
    } as never);
    setExtensionContext({
      hasUI: true,
      isIdle: () => true,
      ui: { notify: (message: string) => notifications.push(message) },
    } as never);
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      leafId,
      30,
      () => undefined,
      () => undefined,
    );
    selector.handleInput("\t");
    selector.handleInput("e");
    const input = selectorState(selector).inlineInput!.input as unknown as {
      setText?: (value: string) => void;
      setValue?: (value: string) => void;
    };
    if (input.setText) input.setText("");
    else input.setValue!("");
    selector.handleInput("\r");
    expect(selectorState(selector).operations).toHaveLength(0);
    expect(selectorState(selector).inlineInput).toBeDefined();
    expect(notifications.at(-1)).toContain("only content block");
    selector.handleInput("\u001b");
  });

  it("shows and stages safe reasoning without mutating the source entry", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const themeUrl = new URL(
      "./modes/interactive/theme/theme.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { initTheme } = await import(themeUrl);
    initTheme("dark", false);
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-reasoning-ui-regression",
    );
    const leafId = manager.appendMessage({
      role: "assistant",
      content: [
        { type: "thinking", thinking: "inspect the repository" },
        { type: "text", text: "answer" },
      ],
      api: "openai",
      provider: "openai",
      model: "test",
      usage: {
        input: 1,
        output: 1,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 2,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "stop",
      timestamp: 1,
    });
    const original = structuredClone(manager.getEntries());
    setActiveMode({
      sessionManager: manager,
      ui: { terminal: { rows: 40 }, requestRender: () => undefined },
    } as never);
    const notifications: string[] = [];
    setExtensionContext({
      hasUI: true,
      isIdle: () => true,
      ui: { notify: (message: string) => notifications.push(message) },
    } as never);
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      leafId,
      30,
      () => undefined,
      () => undefined,
    );
    const normalRender = selector.render(80);
    selector.handleInput("\t");
    const firstReasonRender = selector.render(80);
    expect(firstReasonRender).toHaveLength(normalRender.length);
    expect(firstReasonRender.join("\n")).not.toContain(
      "[reasoning: inspect the repository]",
    );
    expect(selectorState(selector).reasoningPreviewsVisible).toBe(false);
    expect(selector.render(160).join("\n")).toContain("r reasoning");
    selector.handleInput("r");
    expect(selectorState(selector).reasoningPreviewsVisible).toBe(true);
    expect(selector.render(80).join("\n")).toContain(
      "[reasoning: inspect the repository]",
    );
    expect(notifications.at(-1)).toBe("Reasoning previews shown");
    selector.handleInput("R");
    expect(selectorState(selector).reasoningPreviewsVisible).toBe(false);
    expect(selector.render(80).join("\n")).not.toContain(
      "[reasoning: inspect the repository]",
    );
    expect(notifications.at(-1)).toBe("Reasoning previews hidden");
    selector.handleInput("e");
    expect(selector.render(80).join("\n")).toContain(
      "Reasoning — inspect the repository",
    );
    selector.handleInput("1");
    expect(selectorState(selector).inlineInput).toBeDefined();
    const setInlineText = (text: string) => {
      const input = selectorState(selector).inlineInput!.input as unknown as {
        setText?: (value: string) => void;
        setValue?: (value: string) => void;
      };
      if (input.setText) input.setText(text);
      else input.setValue!(text);
    };
    setInlineText("new thought");
    selector.handleInput("\r");
    expect(selectorState(selector).operations).toEqual([
      {
        kind: "edit-reasoning",
        entryId: leafId,
        blockIndex: 0,
        thinking: "new thought",
      },
    ]);
    const staged = selector.render(80).join("\n");
    expect(staged).toContain("[edit reasoning]");
    expect(staged).not.toContain("[reasoning: new thought]");
    selector.handleInput("r");
    expect(selector.render(80).join("\n")).toContain(
      "[reasoning: new thought]",
    );
    selector.handleInput("R");
    expect(selector.render(80).join("\n")).toContain("[edit reasoning]");
    expect(selector.render(80).join("\n")).not.toContain(
      "[reasoning: new thought]",
    );
    expect(manager.getEntries()).toEqual(original);

    selector.handleInput("e");
    selector.handleInput("1");
    selector.handleInput("\r");
    expect(selectorState(selector).operations[0]).toMatchObject({
      kind: "edit-reasoning",
      thinking: "new thought",
    });
    selector.handleInput("u");
    selector.handleInput("e");
    selector.handleInput("1");
    setInlineText("");
    selector.handleInput("\r");
    expect(selectorState(selector).operations[0]).toMatchObject({
      kind: "edit-reasoning",
      thinking: "",
    });
    expect(selector.render(80).join("\n")).not.toContain(
      "[reasoning: removed]",
    );
    selector.handleInput("r");
    expect(selector.render(80).join("\n")).toContain("[reasoning: removed]");
    selector.handleInput("R");
    selector.handleInput("d");
    selector.handleInput("3");
    expect(selectorState(selector).operations).toEqual([
      { kind: "remove-unit", unitId: leafId },
    ]);
    selector.handleInput("e");
    selector.handleInput("1");
    setInlineText("restored thought");
    selector.handleInput("\r");
    expect(selectorState(selector).operations[0]).toMatchObject({
      kind: "edit-reasoning",
      thinking: "restored thought",
    });
    expect(
      selector.render(24).every((line: string) => visibleWidth(line) <= 24),
    ).toBe(true);
    selector.handleInput("u");
    selector.handleInput("\u001b");
    expect(selectorState(selector).editMode).toBe(false);
    selector.handleInput("\t");
    expect(selectorState(selector).editMode).toBe(true);
    expect(selectorState(selector).reasoningPreviewsVisible).toBe(false);
  });

  it("offers reasoning-first partial deletion with safe and signed paths", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { initTheme } = await import(
      new URL(
        "./modes/interactive/theme/theme.js",
        await import.meta.resolve("@earendil-works/pi-coding-agent"),
      ).href
    );
    initTheme("dark", false);
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-partial-delete-ui",
    );
    const leafId = manager.appendMessage({
      role: "assistant",
      content: [
        { type: "thinking", thinking: "remove thought" },
        { type: "text", text: "remove answer" },
        { type: "text", text: "keep answer" },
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
      stopReason: "stop",
      timestamp: 1,
    });
    setActiveMode({
      sessionManager: manager,
      ui: { terminal: { rows: 40 }, requestRender: () => undefined },
    } as never);
    setExtensionContext({
      hasUI: true,
      isIdle: () => true,
      ui: { notify: () => undefined },
    } as never);
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      leafId,
      30,
      () => undefined,
      () => undefined,
    );
    selector.handleInput("\t");
    selector.handleInput("d");
    const menu = selector.render(100).join("\n");
    expect(menu).toContain("Delete:");
    expect(menu).toContain("1: Reasoning — remove thought");
    expect(menu).toContain("2: Answer text — remove answer");
    expect(menu).toContain("3: Answer text — keep answer");
    expect(menu).toContain("4: Entire assistant message");
    selector.handleInput("\u001b");
    expect(selectorState(selector).operations).toHaveLength(0);

    selector.handleInput("d");
    selector.handleInput("1");
    selector.handleInput("d");
    selector.handleInput("2");
    expect(selectorState(selector).operations).toEqual([
      {
        kind: "remove-block",
        entryId: leafId,
        blockIndex: 0,
        blockType: "thinking",
        signatureDetached: false,
        unsafe: false,
      },
      {
        kind: "remove-block",
        entryId: leafId,
        blockIndex: 1,
        blockType: "text",
        signatureDetached: false,
        unsafe: false,
      },
    ]);
    expect(selector.render(100).join("\n")).toContain("[remove reasoning]");
    expect(selector.render(100).join("\n")).toContain("[remove answer]");
    expect(selector.render(100).join("\n")).not.toContain(
      "[reasoning: removed]",
    );
    selector.handleInput("r");
    expect(selector.render(100).join("\n")).toContain("[reasoning: removed]");
    selector.handleInput("R");
    selector.handleInput("d");
    selector.handleInput("3");
    expect(selectorState(selector).operations).toHaveLength(2);
    selector.handleInput("d");
    selector.handleInput("4");
    expect(selectorState(selector).operations).toEqual([
      { kind: "remove-unit", unitId: leafId },
    ]);

    const signedManager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-signed-partial-delete-ui",
    );
    const signedLeafId = signedManager.appendMessage({
      role: "assistant",
      content: [
        {
          type: "thinking",
          thinking: "signed thought",
          thinkingSignature: "s",
        },
        { type: "text", text: "answer" },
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
      stopReason: "stop",
      timestamp: 1,
    });
    setActiveMode({ sessionManager: signedManager } as never);
    const signedSelector = new TreeSelectorComponent(
      signedManager.getTree(),
      signedLeafId,
      30,
      () => undefined,
      () => undefined,
    );
    signedSelector.handleInput("\t");
    signedSelector.handleInput("d");
    signedSelector.handleInput("1");
    expect(selectorState(signedSelector).flow).toBe("signed-removal");
    expect(signedSelector.render(100).join("\n")).toContain(
      "This block is provider-signed and cannot be removed safely. Remove it anyways?",
    );
    expect(signedSelector.render(100).join("\n")).toContain(
      "→ No. Return to previous menu",
    );
    signedSelector.handleInput("\u001b");
    expect(selectorState(signedSelector).flow).toBe("block-choice");
    expect(signedSelector.render(100).join("\n")).toContain("Delete:");
    signedSelector.handleInput("1");
    signedSelector.handleInput("\r");
    expect(selectorState(signedSelector).flow).toBe("block-choice");
    signedSelector.handleInput("\u001b");
    expect(selectorState(signedSelector).flow).toBeUndefined();
    signedSelector.handleInput("d");
    signedSelector.handleInput("1");
    signedSelector.handleInput("\u001b[B");
    signedSelector.handleInput("\r");
    expect(selectorState(signedSelector).flow).toBeUndefined();
    expect(selectorState(signedSelector).operations).toEqual([
      {
        kind: "remove-block",
        entryId: signedLeafId,
        blockIndex: 0,
        blockType: "thinking",
        signatureDetached: true,
        unsafe: true,
      },
    ]);
  });

  it("shows unsafe reasoning as read-only with a concise reason", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-unsafe-reasoning-ui-regression",
    );
    const leafId = manager.appendMessage({
      role: "assistant",
      content: [
        {
          type: "thinking",
          thinking: "signed thought",
          thinkingSignature: "sig",
        },
        { type: "text", text: "answer" },
      ],
      api: "openai",
      provider: "openai",
      model: "test",
      usage: {
        input: 1,
        output: 1,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 2,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "stop",
      timestamp: 1,
    });
    setActiveMode({ sessionManager: manager } as never);
    const notifications: string[] = [];
    setExtensionContext({
      hasUI: true,
      isIdle: () => true,
      ui: { notify: (message: string) => notifications.push(message) },
    } as never);
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      leafId,
      30,
      () => undefined,
      () => undefined,
    );
    selector.handleInput("\t");
    expect(selector.render(80).join("\n")).not.toContain(
      "[reasoning: signed thought]",
    );
    expect(selector.render(160).join("\n")).toContain("r reasoning");
    selector.handleInput("e");
    expect(selector.render(80).join("\n")).toContain(
      "Reasoning — signed thought (provider-signed)",
    );
    selector.handleInput("1");
    expect(selectorState(selector).flow).toBe("signed-override");
    expect(selector.render(80).join("\n")).toContain(
      "This block is provider-signed and cannot be edited safely. Edit it anyways?",
    );
    selector.handleInput("\u001b");
    expect(selectorState(selector).flow).toBe("block-choice");
    expect(selector.render(80).join("\n")).toContain(
      "Choose a text block to edit",
    );
    selector.handleInput("\u001b");
    expect(selectorState(selector).flow).toBeUndefined();
    expect(selectorState(selector).operations).toHaveLength(0);
  });

  it("stays bounded through repeated narrow multiline navigation and state changes", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-narrow-overflow-regression",
    );
    let leafId: string | null = null;
    for (let index = 0; index < 18; index += 1) {
      leafId = manager.appendMessage({
        role: "user",
        content: `${"multiline long content ".repeat(12)}\n${"second line ".repeat(12)}`,
        timestamp: index,
      });
    }
    setActiveMode({ sessionManager: manager } as never);
    setExtensionContext({
      hasUI: true,
      isIdle: () => true,
      ui: { notify: () => undefined },
    } as never);
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      leafId,
      30,
      () => undefined,
      () => undefined,
    );
    const width = 10;
    const render = () => {
      const lines = selector.render(width);
      expect(lines.every((line: string) => visibleWidth(line) <= width)).toBe(
        true,
      );
      return lines.length;
    };
    const normalHeight = render();
    for (let index = 0; index < 30; index += 1) {
      selector.handleInput(index % 2 === 0 ? "\u001b[B" : "\u001b[A");
      expect(render()).toBe(normalHeight);
    }
    selector.handleInput("\t");
    expect(render()).toBe(normalHeight);
    selector.handleInput("a");
    expect(render()).toBeLessThan(normalHeight);
    selector.handleInput("m");
    selector.handleInput("\r");
    expect(render()).toBe(normalHeight);
    selector.handleInput("\x13");
    const reviewHeight = render();
    expect(render()).toBe(reviewHeight);
    selector.handleInput("\u001b");
    expect(render()).toBe(normalHeight);
    selector.handleInput("\u001b");
    const exitHeight = render();
    expect(render()).toBe(exitHeight);
  });

  it("fails closed when the active parent chain is malformed", async () => {
    await installNativeHooks();
    const treeSelectorUrl = new URL(
      "./modes/interactive/components/tree-selector.js",
      await import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href;
    const { TreeSelectorComponent } = await import(treeSelectorUrl);
    const manager = SessionManager.inMemory(
      "/tmp/pi-tree-editor-malformed-parent-regression",
    );
    manager.appendMessage({ role: "user", content: "root", timestamp: 1 });
    const leafId = manager.appendMessage({
      role: "user",
      content: "child",
      timestamp: 2,
    });
    setActiveMode({ sessionManager: manager } as never);
    setExtensionContext({
      hasUI: true,
      isIdle: () => true,
      ui: { notify: () => undefined },
    } as never);
    const selector = new TreeSelectorComponent(
      manager.getTree(),
      leafId,
      30,
      () => undefined,
      () => undefined,
    );
    const child = manager.getEntries().find((entry) => entry.id === leafId);
    expect(child).toBeDefined();
    (child as { parentId: string | null }).parentId = "missing-parent";

    expect(() => selector.render(80)).not.toThrow();
    expect(selector.render(80).join("\n")).toContain("child");
    expect(getHookStatus().enabled).toBe(false);
    expect(() => selector.handleInput("\u001b[B")).not.toThrow();
  });
});
