# Changelog

## 0.1.15 - 2027-01-01

- Save changes that you made while Pi was answering, once it has finished. Messages that arrived in the meantime are kept. Before, such changes could not be saved and were lost.

## 0.1.14

- Start the warning about unavailable `/tree` editing with a capital letter after its label.

## 0.1.13 - 2026-12-31

- Fix `/tree` being slow in long sessions: moving with the arrow keys took about 60 ms per key in a session with 2,800 entries, and now takes about 10 ms.

## 0.1.12

- Add an option to hide messages in `/tree` that extensions send only to the agent: `/tree-editor agent-messages [show|hide]` for the session, or the `hideAgentMessages` setting. It is off by default.

## 0.1.11

- Save changes in conversations where Pi or an extension edited the model's context or recorded extra token usage, instead of failing with a missing capability. Your own change to a message replaces an earlier context edit of it.

## 0.1.10

- Reinstall the native tree hooks after `/reload`, so saving, editing, and notifications keep working instead of silently using the reloaded-away extension context.

## 0.1.9

- Fail closed to native `/tree` rendering when the active session path references a missing parent.

## 0.1.8

- Allow whole-unit removal to repair aborted assistant tool calls with missing results while continuing to reject malformed exchanges left in the reconstructed candidate.

## 0.1.7

- Handle permitted Pi extension and metadata entries interleaved between assistant tool calls and their results, and bound malformed-history diagnostics.

## 0.1.6

- Fix native tree hooks with Pi 0.84.3's bundled Node runtime by using the public runtime module and active UI theme.

## 0.1.5

- Pause native tree search while tree-editor mode is active, preserving the current query until editor mode is exited.
- Keep native tree navigation, filtering, copying, folding, and label controls available while search is paused.

## 0.1.4

- Clarify that `Tab` exits tree-editor mode when no changes are staged.

## 0.1.3

- Return to a refreshed `/tree` view after saving with `Ctrl+S`, while saves from the exit confirmation return to the conversation.
- Show refreshed conversation content after leaving the post-save tree.

## 0.1.2

- Document the parent Pi extensions project.

## 0.1.1

- Reorganize and simplify the README around product purpose, installation, usage, editing boundaries, and safety.
- Make npm the primary installation path now that the package is published.
- Confirm Pi package and gallery metadata for npm distribution.

## 0.1.0

- Add safe copy-on-write conversation editing through Pi's native tree selector.
- Add inline text editing, logical-unit removal, context-note insertion, undo, review, and explicit save/discard flows.
- Preserve original branches, tool exchanges, compaction references, provider metadata, and opaque content.
- Add selector-local help, review, exit confirmation, and multi-block selection without replacing the native tree.
- Keep native long-message navigation and horizontal viewport rendering unchanged.
- Add role-specific staged user, assistant, and context rows with append-only replay and native viewport geometry.
- Allow safe per-block assistant text edits beside signed blocks and provide an explicit unsigned-copy path for directly signed text or reasoning, with provider-continuity warnings.
- Order reasoning choices before answer choices and add selector-local partial assistant block removal with signed-removal confirmations.
- Make nested edit, delete, and insert menus return one level on Escape or No while top-level chooser cancellation still returns to the tree.
