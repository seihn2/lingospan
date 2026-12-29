import { APICallError, ToolLoopAgent, stepCountIs, tool } from 'ai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { createOpenAI } from '@ai-sdk/openai'
import { z } from 'zod'
import { errorCode } from '../shared/errors'
import type { RuntimeConfig } from '../shared/types'
import type { prepareTask } from './context'

export function normalizeURL(input: string) {
  try {
    const url = new URL(input.trim())
    const local = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)
    if (
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new Error()
    url.pathname = url.pathname.replace(/\/(?:chat\/completions|responses)\/?$/, '')
    return url.toString().replace(/\/+$/, '')
  } catch {
    throw new Error('API_ORIGIN')
  }
}

// The tool can only return lines from the particular attachment. It cannot read
// the desktop, other conversations, local files, network or clipboard.
export function captionTool(text: string) {
  const lines = text.split('\n')
  return tool({
    description:
      'Locate a quote in the attached transcript. Returns at most six matching lines with nearby lines and timestamps.',
    inputSchema: z.object({ phrase: z.string().trim().min(1).max(100) }),
    execute: async ({ phrase }) => {
      const hits: string[] = []
      for (let i = 0; i < lines.length && hits.length < 6; i++) {
        if (lines[i].toLowerCase().includes(phrase.toLowerCase()))
          hits.push(
            lines
              .slice(Math.max(0, i - 1), i + 2)
              .join('\n')
              .slice(0, 1000)
          )
      }
      return { hits }
    }
  })
}

export async function streamApi(
  config: RuntimeConfig,
  context: ReturnType<typeof prepareTask>,
  signal: AbortSignal,
  emit: (s: string) => void,
  transport: typeof fetch = fetch
) {
  const { api, model } = config
  if (!model?.trim()) throw new Error('API_MODEL')
  if (!api) throw new Error('API_ORIGIN')
  const baseURL = normalizeURL(api.baseURL)
  const request: typeof fetch = (url, init) => {
    const destination = new URL(url instanceof Request ? url.url : String(url))
    if (destination.origin !== new URL(baseURL).origin) throw new Error('API_ORIGIN')
    return transport(url, { ...init, redirect: 'error' })
  }
  const adapter =
    api.protocol === 'responses'
      ? createOpenAI({ baseURL, apiKey: api.key || 'local', fetch: request }).responses(model)
      : createOpenAICompatible({ name: 'lingospan', baseURL, apiKey: api.key, fetch: request }).chatModel(
          model
        )
  const canFind = !!api.tools && !!context.captionText
  const agent = new ToolLoopAgent({
    // The default SDK error logger can include the full user prompt and
    // response body. Handle the stream error below and expose only a code.
    onError: () => {},
    model: adapter,
    instructions: context.rules,
    maxRetries: 0,
    tools: canFind ? { findCaption: captionTool(context.captionText) } : undefined,
    stopWhen: stepCountIs(canFind ? 3 : 1),
    prepareStep: ({ stepNumber }) => (stepNumber === 2 ? { toolChoice: 'none' } : {})
  })
  try {
    const result = await agent.stream({ prompt: context.prompt, abortSignal: signal })
    for await (const event of result.fullStream) {
      signal.throwIfAborted()
      if (event.type === 'text-delta') emit(event.text)
      if (event.type === 'error') throw event.error
      if (event.type === 'abort') throw new Error('ABORT')
    }
    signal.throwIfAborted()
  } catch (e) {
    signal.throwIfAborted()
    if (APICallError.isInstance(e)) {
      if (e.statusCode === 401 || e.statusCode === 403) throw new Error('API_KEY')
      if (e.statusCode === 404) throw new Error('API_NOT_FOUND')
      if (e.statusCode === 429) throw new Error('CLI_LIMIT')
      if (e.statusCode === 400 || e.statusCode === 422) throw new Error('API_BAD_REQUEST')
    }
    throw new Error(errorCode(e, 'API_FAILED'))
  }
}
