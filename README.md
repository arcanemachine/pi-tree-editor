# pi-tree-editor

<p align="center">
  <img src="https://raw.githubusercontent.com/arcanemachine/pi-tree-editor/main/logo.jpg" alt="pi-tree-editor logo" width="250" />
</p>

<p align="center">
  <a href="https://asciinema.org/a/K1rtUpxP5iEpu9Mm">Watch a short demo</a>
</p>

A [Pi](https://pi.dev) extension that lets you edit, remove, or insert messages in your conversation history inside Pi's `/tree` view. Saving writes the edited history to a new branch. Your original messages stay untouched on the old branch, so you can always switch back.

> Like this extension? See [my other Pi extensions](https://github.com/arcanemachine/pi-projects).

## Features

- **Edit messages:** Correct what you or the agent wrote earlier.
- **Remove what gets in the way:** Drop a message, a part of an answer, or a tool call with its result.
- **Insert messages:** Add one anywhere, also as if the agent had written it.
- **Several changes at once:** Make them first, and save them together.
- **A tidier `/tree`:** Hide messages that extensions sent only to the agent.

## Installation

```bash
pi install npm:@arcanemachine/pi-tree-editor
```

Run `/reload` in Pi (or restart it). Requires Node.js 22.19.0+ and Pi's terminal interface.

## Quick start

No settings are needed. Open `/tree` in a conversation and press `Tab` to enter edit mode.

Select a message, press `e`, edit the text, and press `Enter`. Nothing changes in the session yet, and the row shows `[edit]`.

Press `Ctrl+S` and choose `Yes` to save. Pi switches to a new branch with your edit, refreshes the chat, and reopens `/tree` there.

## Usage

### Edit, remove, and insert

In `/tree`, press `Tab` to enter edit mode, and `Tab` again to leave it when nothing is staged.

- `e`: Edit the selected message, or choose which block of an assistant reply to edit.
- `d`: Remove the selected item or one block of a reply. Removing a tool call or result drops the whole tool exchange.
- `a`: Insert a user message, assistant reply, or context note after the item (`Shift+A` inserts before it).
- `u`: Unstage changes on the selected item.
- `r`: Show or hide the agent's reasoning.

### Save, discard, or go back

Nothing changes until you save with `Ctrl+S`. If you have unsaved changes, `Escape` asks whether to save them, discard them or go on editing.

Wait until Pi has finished answering before you start. If a new message arrives while you edit, you can't save, and have to make the changes again.

To get back to the original later, open `/tree`. Both versions are there, and split at the first message you changed. Select the last answer of the old one, press `Enter`, and choose **No summary**.

### Hide agent-only messages

```text
/tree-editor agent-messages hide
```

Some extensions send messages to the agent that you don't see in the chat, but `/tree` lists them. This hides them there for this session. The agent still gets them. `show` brings them back, and `Ctrl+A` in `/tree` shows everything until you press it again or close `/tree`.

## Configuration

Hiding agent-only messages is off by default. To enable it in every session, add this to `~/.pi/agent/settings.json` (or `<project>/.pi/settings.json` in a trusted project), then run `/reload`:

```json
{
  "pi-tree-editor": {
    "hideAgentMessages": true
  }
}
```

See the [full reference](https://github.com/arcanemachine/pi-tree-editor/blob/main/docs/reference.md) for all keys, and what exactly can be edited.

## Limitations

- **Costs:** With your next message, the model reads everything after your first change again, without the prompt cache. So a change far back in a long session costs the most.
- **Only the conversation:** Removing a tool call doesn't undo what it did to your files.
- **Tool calls can't be edited,** only removed together with their result.
- **Signed answers:** Some providers sign what the model writes, mostly its reasoning. Before you change such a part, you are asked whether to remove the signature, and some parts can't be changed at all. Without it, the provider may refuse to go on. If that happens, go back to the old version.
- **Pi updates:** This extension changes Pi's own `/tree`. If an update of Pi breaks it, you get a warning, and the normal `/tree` still works.
