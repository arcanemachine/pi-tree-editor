# pi-tree-editor Reference

Keys, editable content rules, provider-signed content, commands, settings, and failure behavior for `pi-tree-editor`.

## Keys in `/tree`

| Key       | Action                                                                   |
| --------- | ------------------------------------------------------------------------ |
| `Tab`     | Enter edit mode, or exit edit mode when no changes are staged            |
| `e` / `E` | Edit the selected item or pick a block inside an assistant message       |
| `d` / `D` | Remove the selected item, logical unit, or a block in an assistant reply |
| `a`       | Insert a user message, assistant reply, or context note after the item   |
| `Shift+A` | Insert a user message, assistant reply, or context note before the item  |
| `u` / `U` | Unstage all staged changes for the selected item or staged row           |
| `r` / `R` | Toggle reasoning previews for this visit to edit mode                    |
| `Ctrl+S`  | Validate, confirm, save staged changes, and reopen `/tree`               |
| `Escape`  | Cancel the current menu or input, or exit `/tree`                        |

- While edit mode is active, Pi's native tree search is paused and your current query is kept until you leave edit mode. Navigation, folding, filtering, copying, and labeling keys continue to work; other printable keys and Backspace are ignored.
- Pressing `Enter` in edit mode does not navigate or save; use `Ctrl+S` to save, `Escape` to leave `/tree` (with options when changes are staged), or `Tab` to return to normal tree mode once nothing is staged.
- Reasoning previews are hidden by default. Staged markers (`[edit reasoning]`, `[remove reasoning]`, `[edit reasoning unsigned]`) remain visible even when previews are hidden.
- Multiline edits, reasoning edits, and newly inserted messages open Pi's multiline editor (`Shift+Enter` or `Ctrl+J` for a newline). Single-line text edits use a single-line input. Unchanged text keeps its original whitespace and line endings.
- Staged inserted rows appear as virtual rows in `/tree`. You can edit them with `e` or remove them with `u`. Trying to delete (`d`), insert on (`a`/`Shift+A`), or navigate to one before saving shows a notice and leaves it unchanged.

## What can be edited and removed

Editable text entries:

- User messages.
- Assistant answer text blocks.
- Eligible assistant reasoning blocks.
- Visible custom messages and context notes.
- Compaction summaries and branch summaries.

Rules and limits:

- **Active branch only:** Off-branch entries cannot be edited, removed, or used as insert anchors; attempting one shows a warning and does nothing.
- **Compound assistant messages:** When an assistant reply has multiple blocks, `e` lists reasoning blocks first and answer blocks second. `d` lets you remove a single block or the entire message. At least one content block must remain; to drop everything, remove the whole message.
- **Tool exchanges:** An assistant message with tool calls, its matching tool results, and permitted metadata or extension entries interleaved between them form one indivisible unit. Tool arguments and tool results cannot be edited internally; the whole unit can be removed with `d`.
- **Inserted assistant messages:** Synthetic assistant messages contain plain answer text and use the active model's API, provider, and model ID (or the latest assistant message on the branch). If Pi cannot determine the active model identity, assistant insertion stops with a warning.
- **Compactions:** Removing an entry referenced by a later compaction's boundary is rejected when saving; remove the compaction as well or edit a later entry. Removing a compaction makes more of the earlier context active again. The audit entry notes that.
- **Structural entries:** Non-message entries such as model changes, thinking-level changes, labels, and custom entries cannot be edited or removed.

## Provider-signed content

Some providers attach cryptographic signatures to assistant answer or reasoning blocks. Changing a signed block while keeping its signature can cause later API requests to fail.

- An unsigned answer block stays editable even when another recognized block in the same message is signed.
- In a message with tool calls, redacted blocks, malformed signatures or unknown blocks, neither answers nor reasoning can be edited.
- Reasoning is stricter still: if it is unsigned itself, the message must also contain no signed answer or reasoning blocks.
- Selecting a directly signed answer or reasoning block for editing or removal opens a confirmation menu defaulting to `No`. For an edit, `Yes` stages a copy without that block's signature. For a removal, it removes that block. Other blocks and signatures stay untouched.
- Signed tool calls, redacted reasoning, malformed signatures, and unknown provider blocks stay read-only with no override.
- If the provider rejects the edited branch on a later turn, open `/tree` and switch back to the original branch.

## Commands and configuration

### Commands

| Command                            | Action                                                      |
| ---------------------------------- | ----------------------------------------------------------- |
| `/tree-editor agent-messages`      | Report whether `/tree` currently hides agent-only messages  |
| `/tree-editor agent-messages hide` | Hide agent-only custom messages in `/tree` for this session |
| `/tree-editor agent-messages show` | Show agent-only custom messages in `/tree` for this session |

- The session choice overrides settings and survives `/reload`, but resets on `/new`, `/resume`, `/fork`, or a new session.
- Only `custom_message` entries with `display: false` are hidden, and only in Pi's `default` and `no-tools` tree filters. Entries with a label stay visible, and `Ctrl+A` (all entries) always shows hidden messages.

### Configuration

Settings live under `pi-tree-editor` in `~/.pi/agent/settings.json` (global) and `<project>/.pi/settings.json` (trusted projects override global settings).

| Setting             | Type    | Default | Description                                                   |
| ------------------- | ------- | ------- | ------------------------------------------------------------- |
| `hideAgentMessages` | boolean | `false` | Hide non-displayed custom messages in `/tree` default filters |

Invalid values show a warning and are ignored, falling back to `false`.

## How saving works and fallback behavior

- **Append-only copy-on-write:** Existing entries in the session JSONL file are never modified or deleted. The unchanged prefix before your earliest edit is kept as-is, and the suffix from the earliest change onward is replayed onto a new branch with new entry IDs.
- **Audit entry:** Saving appends a content-free `pi-tree-editor.surgery` entry recording IDs, operation kinds, lengths, counts, and warnings (no message text or signature values).
- **Failure handling:** New messages that arrive while `/tree` is open are kept after your changes. If the session itself or its branch changed, or if replay fails, saving stops with an error and branches back to the original leaf when possible. Because Pi writes entries incrementally, a process crash mid-save is not atomic, though the original branch remains intact.
- **Pi compatibility:** The extension checks for Pi's required tree and session methods at startup and when `/tree` opens. If any are missing or fail, it warns once and leaves native `/tree` available without editing hooks.
