# @qevritho/ai-providers

AI model access for QEVRITHO (ADR-007). Agents speak the provider-neutral `LLMProvider` contract from
`@qevritho/contracts`; this package implements it. Phase 1 ships the Claude adapter only.

| Module               | Contents                                                                                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `catalog`            | Claude models QEVRITHO knows prices and capabilities for; `DEFAULT_CLAUDE_MODEL` (`claude-opus-5-5`)                                                        |
| `cost`               | `estimateCostUsdMicros`: input, output, cache-read and cache-write tokens priced in millionths of a dollar                                                  |
| `router`             | `routeRole`: maps an agent role to a provider and model, falling back to the `default` assignment, and refuses models that lack what the role needs         |
| `recording`          | `withUsageRecording`: wraps a provider so every call is recorded once (tokens, estimated cost, latency, outcome), however it ends                           |
| `anthropic-provider` | `AnthropicProvider`: the only module that imports `@anthropic-ai/sdk`. Streaming, structured outputs, tool calls, prompt caching, retries and error mapping |

## Claude adapter behaviour

- **Streaming** for every call (`client.beta.messages.stream` then `finalMessage()`), so long answers
  never hit request timeouts. Text arrives as `text_delta` events.
- **Thinking** is adaptive (`thinking: {type: "adaptive"}`); `effort` is passed through `output_config`.
  No sampling parameters are sent (current Claude models reject them).
- **Structured outputs** use `output_config.format` with the caller's JSON Schema; the parsed object
  is returned on the `done` event.
- **Prompt caching** is automatic (top-level `cache_control`), so the system prompt, tools and history
  are reused across turns. Cache reads and writes are reported and priced.
- **Refusal fallback**: requests send the `server-side-fallback-2026-07-01` beta with
  `fallbacks: "default"`. If the model declines for policy reasons, Anthropic retries on a substitute
  model; `done.servedByModel` names it and the usage record is priced for it.
- **Untrusted content** (page text, console output) is wrapped in `<untrusted_content source="…">`
  tags that page content cannot close, and the system prompt says never to follow instructions in it.
- **Errors** map to neutral kinds (`authentication`, `rate_limited`, `overloaded`, `network`, …) with
  messages safe to show. The SDK retries rate limits and overload twice; the key never appears in a
  message.
- **Base URL** is always set explicitly, so an `ANTHROPIC_BASE_URL` variable on the computer cannot
  redirect the user's key elsewhere.
- **Replay**: `done.providerContent` is Claude's own record of the turn. Storing it on the assistant
  message makes the next request replay it unchanged (thinking blocks and fallback markers included).

Tests use a fake `fetch` that speaks the Messages API's streaming format, so they run offline and
never spend money. A real key is only exercised by the connection test in the app.
