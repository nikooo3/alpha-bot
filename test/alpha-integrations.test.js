'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  validateWebhookUrl,
  readDestinations,
  sanitizeEventData,
  createIntegrationDispatcher,
} = require('../src/alpha-integrations');

test('solo acepta HTTPS o HTTP de loopback para pruebas locales', () => {
  assert.equal(validateWebhookUrl('https://example.com/hook'), 'https://example.com/hook');
  assert.equal(validateWebhookUrl('http://localhost:5678/webhook'), 'http://localhost:5678/webhook');
  assert.equal(validateWebhookUrl('http://example.com/hook'), null);
  assert.equal(validateWebhookUrl('javascript:alert(1)'), null);
  assert.equal(validateWebhookUrl('https://user:pass@example.com/hook'), null);
});

test('carga puentes configurados y marca URLs inválidas sin revelarlas', () => {
  const result = readDestinations({
    N8N_WEBHOOK_URL: 'https://n8n.example/webhook/secret',
    MAKE_WEBHOOK_URL: 'http://insecure.example/hook',
    ALPHA_EXTRA_WEBHOOKS: JSON.stringify([{ name: 'GitHub automation', url: 'https://hooks.example/github' }]),
  });
  assert.equal(result.destinations.length, 2);
  assert.equal(result.statuses.find((item) => item.id === 'n8n').state, 'configured');
  assert.equal(result.statuses.find((item) => item.id === 'make').state, 'invalid');
  assert.equal(result.statuses.find((item) => item.id === 'extra-0').name, 'GitHub automation');
  assert.equal(JSON.stringify(result.statuses).includes('secret'), false);
});

test('el payload solo incluye metadatos permitidos y descarta contenido arbitrario', () => {
  assert.deepEqual(
    sanitizeEventData({
      guildId: 'g1',
      userId: 'u1',
      detectionType: 'phishing',
      messageContent: 'texto privado',
      token: 'secreto',
    }),
    { guildId: 'g1', userId: 'u1', detectionType: 'phishing' },
  );
});

test('envía eventos como POST JSON y devuelve el resultado sin filtrar la URL', async () => {
  let request;
  const dispatcher = createIntegrationDispatcher({
    env: { N8N_WEBHOOK_URL: 'https://n8n.example/secret-path' },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, status: 202 };
    },
    timeoutMs: 100,
  });

  const results = await dispatcher.dispatch('alpha.member.joined', {
    guildId: 'guild-1',
    username: 'Niko',
    content: 'no debe salir',
  });

  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.redirect, 'error');
  assert.equal(request.url, 'https://n8n.example/secret-path');
  const body = JSON.parse(request.options.body);
  assert.equal(body.source, 'alpha-bot');
  assert.equal(body.event, 'alpha.member.joined');
  assert.deepEqual(body.data, { guildId: 'guild-1', username: 'Niko' });
  assert.deepEqual(results.map((item) => ({ name: item.name, ok: item.ok, status: item.status })), [
    { name: 'n8n', ok: true, status: 202 },
  ]);
  assert.equal(JSON.stringify(results).includes('secret-path'), false);
});

test('registra fallos de red sin rechazar la promesa completa', async () => {
  const dispatcher = createIntegrationDispatcher({
    env: { ZAPIER_WEBHOOK_URL: 'https://hooks.example/secret' },
    fetchImpl: async () => { throw new Error('network failed'); },
    timeoutMs: 100,
  });
  const results = await dispatcher.dispatch('alpha.integration.test');
  assert.equal(results.length, 1);
  assert.equal(results[0].ok, false);
  assert.equal(results[0].error, 'network');
  assert.equal(JSON.stringify(results).includes('secret'), false);
});
