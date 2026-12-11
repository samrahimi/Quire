import { fictionInstructions } from '../skill/quire-novel/fiction.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { generate, imageRequest } from '../skill/quire-novel/providers.mjs'
import { routerDefaults, textModels, imageModels } from '../skill/quire-novel/router.mjs'
import { validateEffect } from '../skill/quire-novel/agent.mjs'
import { genres, contemporary, historical, influences, suggestions } from '../src/catalog.mjs'
const stream = (...parts) =>
  new Response(
    ': waiting\n\n' +
      parts.map((p) => 'data: ' + JSON.stringify(p) + '\n\n').join('') +
      'data: [DONE]\n\n',
  )
const delta = (d, finish_reason = null) => ({ choices: [{ delta: d, finish_reason }] })
test('OpenRouter streams publishable text separately from reasoning summaries and usage', async (t) => {
  const activity = [],
    prose = []
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions')
    assert.equal(opts.headers.Authorization, 'Bearer fixture')
    const body = JSON.parse(opts.body)
    assert.deepEqual(body.messages, [
      { role: 'system', content: fictionInstructions },
      { role: 'user', content: 'Write.' },
    ])
    assert.equal(body.model, 'test/another-model:free')
    assert.deepEqual(body.reasoning, { summary: 'concise', effort: 'high' })
    assert.equal(body.stream, true)
    return stream(
      delta({
        reasoning: 'raw private',
        reasoning_details: [
          { type: 'reasoning.encrypted', data: 'private' },
          { type: 'reasoning.text', text: 'private' },
          { type: 'reasoning.summary', summary: 'Checking chronology.' },
        ],
      }),
      delta({ content: 'Next ' }),
      delta({ content: 'page.' }, 'stop'),
      { usage: { completion_tokens_details: { reasoning_tokens: 78 } } },
    )
  })
  const out = await generate({ ...routerDefaults.writing, model: 'test/another-model:free' }, 'Write.', {
    key: 'fixture',
    onActivity: (e) => activity.push(e),
    onText: (x) => prose.push(x),
  })
  assert.equal(out, 'Next page.')
  assert.deepEqual(prose, ['Next ', 'Next page.'])
  assert.deepEqual(activity, [
    { phase: 'Reasoning' },
    { summary: 'Checking chronology.' },
    { tokens: 78 },
  ])
})
test('empty, interrupted, truncated, missing-key and error responses fail closed', async (t) => {
  const replies = [
    stream(delta({ content: 'partial' })),
    stream(delta({ content: 'partial' }, 'length')),
    stream({ error: { message: 'Unavailable' } }),
    Response.json({ error: { message: 'Bad key' } }, { status: 401 }),
  ]
  t.mock.method(globalThis, 'fetch', async () => replies.shift())
  await assert.rejects(generate(routerDefaults.editing, 'test'), /OPENROUTER_API_KEY/)
  for (const re of [/interrupted/, /length/, /Unavailable/, /Bad key/])
    await assert.rejects(generate(routerDefaults.editing, 'test', { key: 'fixture' }), re)
})
test('direct Gemini thought summaries stay out of the manuscript', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const body = JSON.parse(opts.body)
    assert.deepEqual(body.systemInstruction, { parts: [{ text: fictionInstructions }] })
    assert.deepEqual(body.contents, [{ role: 'user', parts: [{ text: 'Write' }] }])
    assert.equal(body.generationConfig.thinkingConfig.includeThoughts, true)
    return stream({
      candidates: [
        {
          content: { parts: [{ thought: true, text: 'Summary' }, { text: 'The story' }] },
          finishReason: 'STOP',
        },
      ],
      usageMetadata: { thoughtsTokenCount: 9 },
    })
  })
  const events = []
  assert.equal(
    await generate({ provider: 'gemini', model: 'gemini-4-neon' }, 'Write', {
      key: 'fixture',
      onActivity: (e) => events.push(e),
    }),
    'The story',
  )
  assert.deepEqual(events, [{ summary: 'Summary' }, { tokens: 9 }])
})
test('OpenRouter Images API batches Sunburst candidates and handles references and custom IDs', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://openrouter.ai/api/v1/images')
    assert.equal(JSON.parse(options.body).prompt, 'A cover')
    assert.equal(options.headers.Authorization, 'Bearer demo')
    const body = JSON.parse(options.body)
    requests.push(body)
    return Response.json({ data: Array.from({ length: body.n || 1 }, () => ({ b64_json: 'eA==' })) })
  })
  const opts = {
    provider: 'openrouter',
    model: routerDefaults.image,
    count: 3,
    prompt: 'A cover',
    assets: [Buffer.from('jpeg')],
  }
  const art = await imageRequest(opts, 'demo')
  assert.equal(art.length, 3)
  assert.equal(requests[0].n, 3)
  assert.equal(requests[0].model, 'openai/gpt-image-2.5-sunburst')
  assert.equal(requests[0].aspect_ratio, '2:3')
  assert.equal(requests[0].input_references[0].image_url.url, 'data:image/jpeg;base64,anBlZw==')
  const other = await imageRequest({ ...opts, model: 'custom/cover', assets: [], count: 2 }, 'demo')
  assert.equal(other.length, 2)
  assert.equal(requests.length, 3)
  assert.equal(requests[1].input_references, undefined)
  assert.equal(requests[2].model, 'custom/cover')
  await assert.rejects(imageRequest(opts, ''), /OPENROUTER_API_KEY/)
})
test('all three roles accept OpenRouter, including IDs outside the dropdown', () => {
  for (const role of ['writing', 'editing', 'image']) {
    const op = { tool: 'models', role, model: 'custom/any-id:free', provider: 'openrouter' }
    assert.equal(validateEffect({}, op), op)
    assert.throws(() => validateEffect({}, { ...op, provider: role === 'image' ? 'codex' : 'openai' }))
  }
  assert.ok(
    textModels.includes(routerDefaults.writing.model) && imageModels.includes(routerDefaults.image),
  )
})
test('author autocomplete searches beyond 30 defaults, ignoring diacritics, initials and selected names', () => {
  assert.ok(contemporary.length >= 100 && historical.length >= 50 && genres.length > 60)
  assert.equal(influences.length, new Set(influences).size)
  assert.equal(suggestions(influences, '', [], 30).length, 30)
  assert.deepEqual(suggestions(influences, 'sosEKI', [], 30), ['Natsume Sōseki'])
  assert.deepEqual(suggestions(influences, 'jrr tolkien'), ['J. R. R. Tolkien'])
  assert.deepEqual(suggestions(influences, 'garcia marq', ['Gabriel García Márquez']), [])
  assert.ok(suggestions(genres, 'space').includes('Space opera'))
})
