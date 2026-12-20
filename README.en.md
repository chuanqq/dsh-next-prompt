# dsh-next-prompt

[简体中文](README.md) · [MIT](LICENSE) · [Report an issue](https://github.com/chuanqq/dsh-next-prompt/issues)

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) Web plugin that suggests follow-ups to a completed reply. Reopen a thread and focus the empty composer to pick up where you left off. **Tab** inserts an editable draft. You decide when to send it.

![A suggested follow-up in the DSH Web composer](assets/preview.png)

*The screenshot shows an example conversation.*

## Install

Enter [`@supaaa/dsh-next-prompt`](https://www.npmjs.com/package/@supaaa/dsh-next-prompt) in the plugin manager, or use the CLI.

```sh
dsh plugin --profile web add @supaaa/dsh-next-prompt
```

Check the available version before installing. To install from GitHub instead, use `github:chuanqq/dsh-next-prompt`. Choose one source, enable the plugin and refresh the page. Restart the host if prompted.

## Usage and cost

Open **Settings → Next Prompt**. Each prediction can incur an extra model charge. By default, the plugin prefetches after a reply, follows the session model and uses the Quality preset for new installations. For fewer calls, select **On demand** and save. Hover or deliberately focus the empty editing area for 350 ms to request a suggestion. Simply opening an old chat does not trigger a prediction.

- Set **Accept shortcut** to Tab (default), Right arrow, Alt + Right, or Button only. The shortcut works only when a suggestion is visible. Press Esc to dismiss or start typing your own message.
- Use **Alt + ↑ / ↓** or the arrows to cycle through suggestions. You can also select Ctrl + ↑ / ↓ or buttons only. Switching uses the same response and makes no extra model call. Click **More** to read the entire draft before accepting.
- Choose a preset or edit its parameters to use **Custom**. Earlier settings are preserved as custom values. Changing presets keeps the saved custom values, model, shortcuts, trigger and prediction preferences.

| Preset | Turns | Input tokens | Output tokens | Max characters each | Max suggestions | Reasoning | Style | Timeout |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- | ---: |
| Economy | 2 | 2,048 | 256 | 240 | 1 | Off | Off | 6 s |
| Balanced | 5 | 8,192 | 768 | 600 | 3 | Low | Moderate | 12 s |
| Quality | 10 | 16,384 | 2,048 | 1,200 | 3 | High | Strong | 25 s |

- Customize the context window (1–20 turns, 256–32,768 estimated input tokens), the goal and constraint budget (0–4,096 tokens within the input budget), and style samples (1–20 messages in this conversation). Set the goal budget to zero to skip extra extraction.
- Select 1–5 suggestions below the preset. **Detailed** (default) favors complete requests with enough context to send directly. **Automatic** lets the model choose the length. **Concise** favors shorter phrasing. The model can still keep simple questions short.
- All suggestions share one output limit (16–8,192 tokens). Reasoning can consume that allowance. The character limit per suggestion is 16–2,000. You can keep model order or rank by context, distinguish discussion from actions or use strict keyword filtering. Filtering may leave fewer suggestions. Check the usage panel for the latest outcome.
- Predictions use excerpts of sent user messages and final assistant replies. They can also include the original goal, earlier constraints, style statistics and saved preferences (up to 500 characters). Choosing another provider sends this context to that provider. Unsent drafts, attachments, tool output and reasoning blocks are excluded. Text filters can miss sensitive content. Turn the plugin off for private work.
- The plugin keeps suggestions in memory. A reload of the plugin or host restart can lead to another request for a previously completed turn. The plugin does not automatically retry empty predictions. A missing suggestion can be intentional.

## Uninstall

Remove the plugin in the plugin manager or run the following command.

```sh
dsh plugin --profile web remove @supaaa/dsh-next-prompt
```
