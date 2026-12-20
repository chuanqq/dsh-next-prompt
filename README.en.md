# dsh-next-prompt

[简体中文](README.md) · [MIT](LICENSE) · [Report an issue](https://github.com/chuanqq/dsh-next-prompt/issues)

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) Web plugin that suggests one follow-up to a completed reply. Reopen a thread and focus the empty composer to pick up where you left off. **Tab** inserts an editable draft. You decide when to send it.

![A suggested follow-up in the DSH Web composer](assets/preview.png)

*The screenshot shows an example conversation.*

## Install

Enter [`@supaaa/dsh-next-prompt`](https://www.npmjs.com/package/@supaaa/dsh-next-prompt) in the plugin manager, or use the CLI.

```sh
dsh plugin --profile web add @supaaa/dsh-next-prompt
```

Append `@0.1.2` to the package name to pin that version. To install from GitHub instead, use `github:chuanqq/dsh-next-prompt`. Choose one source, enable the plugin and refresh the page. Restart the host if prompted.

## Usage and cost

Open **Settings → Next Prompt**. Each prediction can incur an extra model charge. By default, the plugin prefetches after a reply, follows the session model and tries to disable reasoning. For fewer calls, select **On demand** and save. Hover or deliberately focus the empty editing area for 350 ms to request a suggestion. Simply opening an old chat does not trigger a prediction.

- Set **Accept shortcut** to Tab (default), Right arrow, Alt + Right, or Button only. The shortcut works only when a suggestion is visible. Press Esc to dismiss or start typing your own message.
- The default estimated input budget is 800 tokens. The output limit is 64 tokens and the timeout is 8 seconds. Reasoning can consume the output budget. Check the usage panel for the latest outcome.
- Predictions use excerpts of sent user messages and final assistant replies. Choosing another provider sends this context to that provider. Unsent drafts, attachments, tool output and reasoning blocks are excluded. Text filters can miss sensitive content. Turn the plugin off for private work.
- The plugin keeps suggestions in memory. A reload of the plugin or host restart can lead to another request for a previously completed turn. The plugin does not automatically retry empty predictions. A missing suggestion can be intentional.

## Uninstall

Remove the plugin in the plugin manager or run the following command.

```sh
dsh plugin --profile web remove @supaaa/dsh-next-prompt
```
