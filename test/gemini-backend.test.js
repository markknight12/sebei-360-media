'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createGeminiBackend } = require('../gemini-backend');

test('Gemini backend forwards chat history and the requested interaction configuration', async () => {
  let request;
  const backend = createGeminiBackend({
    apiKey: 'test-key',
    client: {
      interactions: {
        async create(params, options) {
          request = { params, options };
          return { output_text: 'Test reply', model: 'gemini-2.5-flash' };
        }
      }
    }
  });

  const result = await backend.generateReply([
    { role: 'system', content: 'Be concise.' },
    { role: 'user', content: 'First question' },
    { role: 'assistant', content: 'First answer' },
    { role: 'user', content: 'Follow-up' }
  ]);

  assert.equal(backend.configured, true);
  assert.deepEqual(result, { reply: 'Test reply', model: 'gemini-2.5-flash' });
  assert.deepEqual(request.params, {
    model: 'gemini-2.5-flash',
    input: [
      { type: 'user_input', content: [{ type: 'text', text: 'First question' }] },
      { type: 'model_output', content: [{ type: 'text', text: 'First answer' }] },
      { type: 'user_input', content: [{ type: 'text', text: 'Follow-up' }] }
    ],
    system_instruction: 'Be concise.',
    tools: [{ type: 'google_search' }],
    generation_config: { max_output_tokens: 700, thinking_level: 'high' }
  });
  assert.deepEqual(request.options, { timeout_ms: 60000 });
});

test('Gemini defaults to 2.5 Flash with Google Search grounding', async () => {
  let request;
  const backend = createGeminiBackend({
    client: {
      interactions: {
        async create(params) {
          request = params;
          return { output_text: 'Grounded reply' };
        }
      }
    }
  });

  await backend.generateReply([{ role: 'user', content: 'Latest news?' }]);

  assert.equal(request.model, 'gemini-2.5-flash');
  assert.deepEqual(request.tools, [{ type: 'google_search' }]);
});

test('Gemini backend caps requested output tokens', async () => {
  let generationConfig;
  const backend = createGeminiBackend({
    apiKey: 'test-key',
    client: {
      interactions: {
        async create(params) {
          generationConfig = params.generation_config;
          return { output_text: 'Test reply' };
        }
      }
    }
  });

  await backend.generateReply([{ role: 'user', content: 'Hello' }], 100000);
  assert.equal(generationConfig.max_output_tokens, 2048);
});

test('Gemini backend reports unconfigured state without an API key', async () => {
  const backend = createGeminiBackend();

  assert.equal(backend.configured, false);
  await assert.rejects(backend.generateReply([{ role: 'user', content: 'Hello' }]), /not configured/);
});

test('Grounded Gemini replies return only secure URLs actually cited by the search response', async () => {
  const backend = createGeminiBackend({
    apiKey: 'test-key',
    client: {
      interactions: {
        async create() {
          return {
            output_text: 'A sourced sports update.',
            model: 'gemini-2.5-flash',
            steps: [
              { type: 'google_search_call', arguments: { queries: ['verified sports update'] } },
              {
                type: 'model_output',
                content: [{
                  type: 'text',
                  text: 'A sourced sports update.',
                  annotations: [
                    { type: 'url_citation', url: 'https://www.example.org/story', title: 'Example Sports' },
                    { type: 'url_citation', url: 'http://insecure.example/story', title: 'Insecure' },
                    { type: 'url_citation', url: 'not a URL', title: 'Invalid' }
                  ]
                }]
              }
            ]
          };
        }
      }
    }
  });

  const result = await backend.generateGroundedReply([{ role: 'user', content: 'Latest sports update?' }]);
  assert.deepEqual(result, {
    reply: 'A sourced sports update.',
    model: 'gemini-2.5-flash',
    citations: [{ title: 'Example Sports', url: 'https://www.example.org/story' }],
    searchPerformed: true
  });
});
