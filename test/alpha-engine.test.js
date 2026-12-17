'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAlphaEngine } = require('../src/alpha-engine');

test('Anti-Raid: threshold exacto y ventana temporal', () => {
  const engine = createAlphaEngine({ raidThreshold: 3, raidWindowMs: 1000 });
  assert.equal(engine.recordJoin({ userId: 'a', now: 0 }).flagged, false);
  assert.equal(engine.recordJoin({ userId: 'b', now: 100 }).flagged, false);
  assert.equal(engine.recordJoin({ userId: 'c', now: 200 }).flagged, true);
  assert.equal(engine.recordJoin({ userId: 'd', now: 1201 }).count, 1);
});

test('Anti-Raid ignora bots', () => {
  const engine = createAlphaEngine({ raidThreshold: 1 });
  assert.equal(engine.recordJoin({ userId: 'bot', isBot: true, now: 10 }).flagged, false);
  assert.equal(engine.recordJoin({ userId: 'human', now: 11 }).flagged, true);
});

test('AutoMod detecta spam y aplica cooldown de alertas', () => {
  const engine = createAlphaEngine({ spamLimit: 3, spamWindowMs: 1000, cooldownMs: 5000 });
  assert.equal(engine.inspectMessage({ userId: 'u', content: 'hola' }, 0).blocked, false);
  assert.equal(engine.inspectMessage({ userId: 'u', content: 'hola' }, 100).blocked, false);
  const third = engine.inspectMessage({ userId: 'u', content: 'hola' }, 200);
  assert.equal(third.reason, 'spam');
  assert.equal(third.shouldAlert, true);
  const fourth = engine.inspectMessage({ userId: 'u', content: 'hola' }, 300);
  assert.equal(fourth.blocked, true);
  assert.equal(fourth.shouldAlert, false);
});

test('AutoMod detecta menciones masivas, invitaciones y términos bloqueados', () => {
  const engine = createAlphaEngine({ mentionLimit: 4, blockedTerms: ['malware'] });
  assert.equal(engine.inspectMessage({ userId: 'a', mentionCount: 4 }, 1).reason, 'mass_mentions');
  assert.equal(engine.inspectMessage({ userId: 'b', content: 'https://discord.gg/example' }, 2).reason, 'invite');
  assert.equal(engine.inspectMessage({ userId: 'c', content: 'MALWARE' }, 3).reason, 'blocked_term');
});

test('AutoMod excluye moderadores y bots', () => {
  const engine = createAlphaEngine({ spamLimit: 1 });
  assert.equal(engine.inspectMessage({ userId: 'mod', exempt: true }, 0).blocked, false);
  assert.equal(engine.inspectMessage({ userId: 'bot', isBot: true }, 0).blocked, false);
});

test('presencia cuenta humanos online y excluye bots/offline', () => {
  const engine = createAlphaEngine();
  assert.equal(engine.countOnline([
    { isBot: false, status: 'online' },
    { isBot: false, status: 'idle' },
    { isBot: false, status: 'offline' },
    { isBot: true, status: 'online' },
  ]), 2);
});

test('diagnóstico informa permisos faltantes sin romper', () => {
  const engine = createAlphaEngine();
  const result = engine.diagnose(['ViewChannel', 'SendMessages']);
  assert.equal(result.length, 7);
  assert.equal(result.filter((item) => !item.ok).length, 5);
});
