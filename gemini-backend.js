'use strict';

const { GoogleGenAI } = require('@google/genai');

function createGeminiBackend({ apiKey = '', model = 'gemini-2.5-flash', client } = {}) {
  const genai = client || (apiKey ? new GoogleGenAI({ apiKey }) : null);

  async function createInteraction(messages, maxOutputTokens) {
    if (!genai) throw new Error('Gemini is not configured.');

    const systemInstruction = messages
      .filter(message => message.role === 'system')
      .map(message => message.content)
      .join('\n\n');
    const input = messages
      .filter(message => message.role !== 'system')
      .map(message => ({
        type: message.role === 'assistant' ? 'model_output' : 'user_input',
        content: [{ type: 'text', text: message.content }]
      }));

    return genai.interactions.create({
      model,
      input,
      ...(systemInstruction ? { system_instruction: systemInstruction } : {}),
      tools: [{ type: 'google_search' }],
      generation_config: {
        max_output_tokens: Math.max(1, Math.min(2048, Number(maxOutputTokens) || 700)),
        thinking_level: 'high'
      }
    }, { timeout_ms: 60000 });
  }

  function citationsFrom(interaction) {
    const citations = new Map();
    let searchPerformed = false;
    for (const step of interaction.steps || []) {
      if (step.type === 'google_search_call') searchPerformed = true;
      if (step.type !== 'model_output') continue;
      for (const block of step.content || []) {
        for (const annotation of block.annotations || []) {
          if (annotation.type !== 'url_citation') continue;
          try {
            const url = new URL(annotation.url);
            if (url.protocol === 'https:') {
              citations.set(url.href, { title: String(annotation.title || url.hostname), url: url.href });
            }
          } catch {}
        }
      }
    }
    return { citations: [...citations.values()], searchPerformed };
  }

  return {
    configured: Boolean(genai),
    model,
    async generateReply(messages, maxOutputTokens = 700) {
      const interaction = await createInteraction(messages, maxOutputTokens);

      const reply = String(interaction.output_text || '').trim();
      if (!reply) throw new Error('Gemini returned no readable response.');
      return { reply, model: interaction.model || model };
    },
    async generateGroundedReply(messages, maxOutputTokens = 700) {
      const interaction = await createInteraction(messages, maxOutputTokens);
      const reply = String(interaction.output_text || '').trim();
      if (!reply) throw new Error('Gemini returned no readable response.');
      return { reply, model: interaction.model || model, ...citationsFrom(interaction) };
    }
  };
}

module.exports = { createGeminiBackend };
