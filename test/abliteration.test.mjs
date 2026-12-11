import test from 'node:test'
import assert from 'node:assert/strict'
import { listAbliterationModels, generate, imageRequest } from '../skill/quire-novel/providers.mjs'
import {
  abliterationDefaults,
  abliterationModels,
  abliterationEfforts,
} from '../skill/quire-novel/abliteration.mjs'
import { fictionInstructions } from '../skill/quire-novel/fiction.mjs'
import { validateEffect } from '../skill/quire-novel/agent.mjs'

test('Abliteration.ai lists all text IDs for the active project and accepts future models', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url, 'https://api.abliteration.ai/v1/models')
    assert.equal(opts.headers.Authorization, 'Bearer sample')
    assert.equal(opts.redirect, 'error')
    assert.equal(opts.body, undefined)
    return Response.json({
      data: [
        ...abliterationModels.map((id) => ({ id, output_modalities: ['text'] })),
        { id: 'next' },
        { id: 'next' },
        { id: 'art', output_modalities: ['image'] },
        { id: '' },
      ],
    })
  })
  assert.deepEqual(await listAbliterationModels('sample'), [...abliterationModels, 'next'])
  await assert.rejects(listAbliterationModels(''), /ABLITERATION_API_KEY/)
})
test('Abliteration.ai uses its own bearer token and OpenAI-compatible effort and stream format', async (t) => {
  const activity = [],
    parts = [],
    requests = []
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url, 'https://api.abliteration.ai/v1/chat/completions')
    assert.equal(opts.headers.Authorization, 'Bearer sample')
    assert.equal(opts.headers['X-OpenRouter-Title'], undefined)
    const req = JSON.parse(opts.body)
    requests.push(req)
    assert.equal(req.stream, true)
    assert.equal(req.reasoning, undefined)
    assert.deepEqual(req.messages, [
      { role: 'system', content: fictionInstructions },
      { role: 'user', content: 'Request' },
    ])
    const chunks = [
      { delta: { reasoning_content: 'internal' } },
      { delta: { content: 'Hello' } },
      { delta: { content: ' world.' }, finish_reason: 'stop' },
    ]
    return new Response(
      chunks.map((c) => 'data: ' + JSON.stringify({ choices: [c] }) + '\n\n').join('') +
        'data: {"choices":[],"usage":{"completion_tokens_details":{"reasoning_tokens":12}}}\n\ndata: [DONE]\n\n',
    )
  })
  for (const role of ['writing', 'editing']) {
    const result = await generate(
      {
        provider: 'abliteration',
        model: abliterationDefaults[role],
        reasoning: role === 'writing' ? 'max' : 'default',
      },
      'Request',
      { key: 'sample', onActivity: (e) => activity.push(e), onText: (p) => parts.push(p) },
    )
    assert.equal(result, 'Hello world.')
  }
  assert.equal(requests[0].reasoning_effort, 'max')
  assert.equal(requests[1].reasoning_effort, undefined)
  assert.deepEqual(parts, ['Hello', 'Hello world.', 'Hello', 'Hello world.'])
  assert.deepEqual(activity, [
    { phase: 'Reasoning' },
    { tokens: 12 },
    { phase: 'Reasoning' },
    { tokens: 12 },
  ])
})
test('Abliteration.ai reports missing keys, unavailable models and interrupted streams', async (t) => {
  const cfg = { provider: 'abliteration', model: abliterationDefaults.writing }
  await assert.rejects(generate(cfg, 'Test'), /ABLITERATION_API_KEY/)
  const responses = [
    Response.json({ detail: 'Unauthorized' }, { status: 401 }),
    Response.json({ data: [] }),
    new Response('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n'),
  ]
  t.mock.method(globalThis, 'fetch', async () => responses.shift())
  await assert.rejects(listAbliterationModels('sample'), /Unauthorized/)
  await assert.rejects(listAbliterationModels('sample'), /no text models/)
  await assert.rejects(generate(cfg, 'Test', { key: 'sample' }), /Abliteration.ai.*interrupted/)
})
test('agent accepts both text roles and rejects Abliteration.ai artwork', async () => {
  for (const role of ['writing', 'editing']) {
    const op = {
      tool: 'models',
      role,
      model: abliterationDefaults[role],
      provider: 'abliteration',
      reasoning: 'max',
    }
    assert.equal(validateEffect({}, op), op)
    assert.throws(() => validateEffect({}, { ...op, role: 'image' }), /Invalid provider/)
  }
  assert.ok(!abliterationEfforts('abliterated-model-large-v2').includes('none'))
  await assert.rejects(
    imageRequest({ provider: 'abliteration', model: 'sample', prompt: 'Cover' }, 'sample'),
    /Unsupported image provider/,
  )
})
