import { fictionInstructions } from './fiction.mjs'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'

async function checked(response) {
  if (response.ok) return response
  const data = await response.json().catch(() => ({}))
  throw Error(
    data.error?.message ||
      (typeof data.detail === 'string' && data.detail) ||
      'Provider returned HTTP ' + response.status,
  )
}

export function normalizeBaseURL(value) {
  const url = URL.parse(value?.trim() || '')
  if (
    !url ||
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.href.includes('?') ||
    url.href.includes('#')
  )
    throw Error('Enter an HTTP or HTTPS API base URL without credentials, a query, or a fragment.')
  return url.href.replace(/\/+$/, '') + '/'
}

const routerURL = 'https://openrouter.ai/api/v1/'
function routerHeaders(key) {
  if (!key) throw Error('Set OPENROUTER_API_KEY or add an OpenRouter API key in Settings.')
  return {
    Authorization: 'Bearer ' + key,
    'Content-Type': 'application/json',
    'X-OpenRouter-Title': 'Quire',
  }
}

const abliterationURL = 'https://api.abliteration.ai/v1/'
function abliterationHeaders(key) {
  if (!key?.trim())
    throw Error('Set ABLITERATION_API_KEY or add an Abliteration.ai API key in Settings.')
  return { Authorization: 'Bearer ' + key.trim(), 'Content-Type': 'application/json' }
}

export async function listAbliterationModels(key, signal = AbortSignal.timeout(8000)) {
  const response = await checked(
    await fetch(abliterationURL + 'models', {
      headers: abliterationHeaders(key),
      signal,
      redirect: 'error',
    }),
  )
  const { data } = await response.json()
  const ids = new Set()
  if (Array.isArray(data))
    for (const item of data) {
      if (
        typeof item?.id === 'string' &&
        item.id.trim() &&
        (!item.output_modalities || item.output_modalities.includes('text'))
      )
        ids.add(item.id.trim())
    }
  if (!ids.size) throw Error('Abliteration.ai returned no text models for this key.')
  return [...ids]
}

async function chatCompletions(config, prompt, { key, signal, onText, onActivity }) {
  const abliteration = config.provider === 'abliteration'
  const compatible = config.provider === 'compatible'
  const name = compatible ? 'Generic OpenAI-Compatible' : abliteration ? 'Abliteration.ai' : 'OpenRouter'
  const baseURL = compatible
    ? normalizeBaseURL(config.baseURL)
    : abliteration
      ? abliterationURL
      : routerURL
  const headers = compatible
    ? { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) }
    : abliteration
      ? abliterationHeaders(key)
      : routerHeaders(key)
  const reasoning = { summary: 'concise' }
  if (config.reasoning && config.reasoning !== 'default') reasoning.effort = config.reasoning
  const response = await checked(
    await fetch(baseURL + 'chat/completions', {
      method: 'POST',
      headers,
      redirect: 'error',
      signal,
      body: JSON.stringify({
        model: config.model.trim(),
        messages: [
          { role: 'system', content: fictionInstructions },
          { role: 'user', content: prompt },
        ],
        stream: true,
        ...(compatible
          ? {}
          : abliteration
            ? {
                stream_options: { include_usage: true },
                ...(reasoning.effort ? { reasoning_effort: reasoning.effort } : {}),
              }
            : { reasoning }),
      }),
    }),
  )
  let output = '',
    finish,
    thinking = false
  for await (const line of createInterface({ input: Readable.fromWeb(response.body) })) {
    if (!line.startsWith('data:')) continue
    const payload = line.slice(5).trim()
    if (payload === '[DONE]') break
    if (!payload) continue
    const event = JSON.parse(payload)
    const choice = event.choices?.[0],
      delta = choice?.delta
    if (event.error || choice?.error)
      throw Error(event.error?.message || choice.error?.message || name + ' stream failed.')
    if (
      !thinking &&
      (delta?.reasoning_content || delta?.reasoning || delta?.reasoning_details?.length)
    ) {
      thinking = true
      onActivity({ phase: 'Reasoning' })
    }
    for (const detail of delta?.reasoning_details || []) {
      if (detail.type === 'reasoning.summary' && typeof detail.summary === 'string')
        onActivity({ summary: detail.summary })
    }
    if (typeof delta?.content === 'string' && delta.content) {
      output += delta.content
      onText(output)
    }
    const tokens = event.usage?.completion_tokens_details?.reasoning_tokens
    if (tokens) onActivity({ tokens })
    finish = choice?.finish_reason || finish
  }
  if (!output.trim() || finish !== 'stop')
    throw Error(
      name + ' stopped before completing its response (' + (finish || 'stream interrupted') + ').',
    )
  return output
}

export async function generate(
  config,
  prompt,
  { key, signal, onText = () => {}, onActivity = () => {} } = {},
) {
  if (!config.model?.trim()) throw Error('Choose a model in Settings.')
  if (['openrouter', 'abliteration', 'compatible'].includes(config.provider))
    return chatCompletions(config, prompt, { key, signal, onText, onActivity })
  if (config.provider !== 'gemini') return cli(config, prompt, signal, onText, onActivity)
  if (!key) throw Error('Add a Gemini API key in Settings, or select a local CLI.')
  const model = encodeURIComponent(config.model.trim().replace(/^models\//, ''))
  const generationConfig = { thinkingConfig: { includeThoughts: true } }
  if (config.reasoning && config.reasoning !== 'default')
    generationConfig.thinkingConfig.thinkingLevel = config.reasoning.toUpperCase()
  const response = await checked(
    await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`,
      {
        method: 'POST',
        signal,
        headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: fictionInstructions }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig,
        }),
      },
    ),
  )
  let output = '',
    finish
  for await (const line of createInterface({ input: Readable.fromWeb(response.body) })) {
    if (!line.startsWith('data:')) continue
    const payload = line.slice(5).trim()
    if (payload === '[DONE]') break
    if (!payload) continue
    const event = JSON.parse(payload)
    if (event.error) throw Error(event.error.message)
    const candidate = event.candidates?.[0]
    for (const part of candidate?.content?.parts || [])
      if (part.thought && part.text) onActivity({ summary: part.text })
    if (event.usageMetadata?.thoughtsTokenCount)
      onActivity({ tokens: event.usageMetadata.thoughtsTokenCount })
    const chunk = candidate?.content?.parts
      ?.filter((p) => !p.thought)
      .map((p) => p.text || '')
      .join('')
    if (chunk) {
      output += chunk
      onText(output)
    }
    finish = candidate?.finishReason || finish
  }
  if (!output || finish !== 'STOP')
    throw Error('Gemini stopped before completing its response (' + (finish || 'no output') + ').')
  return output
}

async function cli(config, prompt, signal, onText, onActivity) {
  const codex = config.provider === 'codex'
  if (!codex && config.provider !== 'claude') throw Error('Unknown provider')
  const args = codex
    ? [
        'exec',
        '--skip-git-repo-check',
        '--ephemeral',
        '-c',
        'developer_instructions=' + JSON.stringify(fictionInstructions),
        '--sandbox',
        'read-only',
        '--json',
        '--model',
        config.model,
      ]
    : [
        '-p',
        '--model',
        config.model,
        '--output-format',
        'stream-json',
        '--verbose',
        '--include-partial-messages',
        '--tools',
        '',
        '--no-session-persistence',
        '--append-system-prompt',
        fictionInstructions,
      ]
  if (config.reasoning && config.reasoning !== 'default') {
    if (codex) args.push('-c', `model_reasoning_effort="${config.reasoning}"`)
    else args.push('--effort', config.reasoning)
  }
  if (codex) args.push('-')
  const cwd = mkdtempSync(join(tmpdir(), 'quire-'))
  try {
    const env = { ...process.env }
    for (const name of [
      'GEMINI_API_KEY',
      'GOOGLE_API_KEY',
      'OPENAI_API_KEY',
      'OPENROUTER_API_KEY',
      'ABLITERATION_API_KEY',
      'QUIRE_API_KEY',
      'CLAUDECODE',
      'ELECTRON_RUN_AS_NODE',
    ])
      delete env[name]
    const child = spawn(config.provider, args, { cwd, signal, env, stdio: ['pipe', 'pipe', 'pipe'] })
    const exit = new Promise((resolve, reject) => {
      child.on('error', reject)
      child.on('close', resolve)
    })
    exit.catch(() => {})
    let diag = '',
      result = '',
      failure = ''
    child.stderr.on('data', (d) => {
      diag = (diag + d).slice(-800)
    })
    child.stdin.on('error', () => {})
    child.stdin.end(prompt)
    for await (const line of createInterface({ input: child.stdout })) {
      let e
      try {
        e = JSON.parse(line)
      } catch {
        continue
      }
      // Only provider-designated summaries and status events cross into the UI.
      if (codex && e.item?.type === 'reasoning') {
        if (e.type === 'item.started') onActivity({ phase: 'Reasoning' })
        if (e.type === 'item.completed' && typeof e.item.text === 'string')
          onActivity({ summary: e.item.text })
      }
      if (!codex && e.event?.content_block?.type === 'thinking') onActivity({ phase: 'Reasoning' })
      if (!codex && e.event?.delta?.type === 'thinking_summary_delta' && e.event.delta.summary)
        onActivity({ summary: e.event.delta.summary })
      if (e.type === 'turn.started' || (e.type === 'system' && e.subtype === 'init'))
        onActivity({ phase: 'Session ready' })
      if (e.type === 'error' || e.type === 'turn.failed') failure = e.message || e.error?.message
      if (codex && e.type === 'item.completed' && e.item.type === 'agent_message') {
        result = e.item.text
        onText(result)
      }
      if (!codex && e.event?.delta?.type === 'text_delta') {
        result += e.event.delta.text
        onText(result)
      }
      if (!codex && e.type === 'result') {
        if (e.is_error) failure = e.result
        else result = e.result || result
      }
    }
    const code = await exit
    if (code !== 0 || failure || !result)
      throw Error(failure || diag || 'Check your CLI login and model settings.')
    return result
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

// Several image models support a single output per request. Use one request per
// candidate for those models, and batch the GPT Image family.
async function routerImages({ model, prompt, assets, count }, key, signal, onActivity) {
  const headers = routerHeaders(key)
  const gpt = model.startsWith('openai/gpt-image-')
  const body = {
    model,
    prompt,
    response_format: 'b64_json',
    aspect_ratio: '2:3',
    ...(gpt ? { n: count, quality: 'high', output_format: 'jpeg' } : {}),
    ...(assets.length
      ? {
          input_references: assets.map((asset) => ({
            type: 'image_url',
            image_url: { url: 'data:image/jpeg;base64,' + asset.toString('base64') },
          })),
        }
      : {}),
  }
  const outputs = []
  for (let i = 0; i < (gpt ? 1 : count); i++) {
    signal?.throwIfAborted()
    onActivity({
      phase:
        gpt && count > 1
          ? 'Rendering ' + count + ' covers'
          : 'Rendering cover ' + (i + 1) + ' of ' + count,
    })
    const response = await checked(
      await fetch(routerURL + 'images', { method: 'POST', headers, signal, body: JSON.stringify(body) }),
    )
    const result = await response.json()
    if (result.error) throw Error(result.error.message || 'OpenRouter image generation failed.')
    if (!result.data?.length) throw Error('OpenRouter returned no cover artwork.')
    for (const item of result.data) {
      if (!item.b64_json) throw Error('No image bytes returned. Choose a raster image model.')
      outputs.push(Buffer.from(item.b64_json, 'base64'))
    }
  }
  return outputs
}

export async function imageRequest(
  { model, prompt, assets = [], count = 1, provider = 'openai', baseURL },
  key,
  signal,
  onActivity = () => {},
) {
  if (provider === 'openrouter')
    return routerImages({ model: model.trim(), prompt, assets, count }, key, signal, onActivity)
  const compatible = provider === 'compatible'
  if (!compatible && provider !== 'openai') throw Error('Unsupported image provider.')
  if (!compatible && !key) throw Error('Open Settings and enter an OpenAI API key for cover generation.')
  const form = new FormData()
  const opts = compatible
    ? { model: model.trim(), prompt, n: count }
    : { model, prompt, n: count, size: '1024x1536', quality: 'high', output_format: 'jpeg' }
  const headers = key ? { Authorization: 'Bearer ' + key } : {}
  if (assets.length) {
    for (const [k, v] of Object.entries(opts)) form.append(k, String(v))
    for (const [i, asset] of assets.entries())
      form.append(
        compatible && assets.length === 1 ? 'image' : 'image[]',
        new Blob([asset], { type: 'image/jpeg' }),
        'art' + i + '.jpg',
      )
  } else headers['Content-Type'] = 'application/json'
  const endpoint = assets.length ? 'edits' : 'generations'
  const base = compatible ? normalizeBaseURL(baseURL) : 'https://api.openai.com/v1/'
  const response = await checked(
    await fetch(base + 'images/' + endpoint, {
      redirect: 'error',
      method: 'POST',
      headers,
      body: assets.length ? form : JSON.stringify(opts),
      signal,
    }),
  )
  const data = await response.json()
  if (!data.data?.length) throw Error('No image returned.')
  return Promise.all(
    data.data.map(async (item) => {
      if (item.b64_json) return Buffer.from(item.b64_json, 'base64')
      const url = compatible && item.url && URL.parse(item.url, base)
      if (
        !url ||
        url.username ||
        url.password ||
        !(url.protocol === 'https:' || url.origin === new URL(base).origin)
      )
        throw Error('The image provider returned no usable artwork.')
      // Signed image links may point at a CDN. The provider key belongs only to the API.
      const image = await checked(await fetch(url, { signal, redirect: 'error' }))
      return Buffer.from(await image.arrayBuffer())
    }),
  )
}
