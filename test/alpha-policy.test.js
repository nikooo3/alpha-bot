'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { countRecent, recordWindowEvent, classifyMessage, claimCooldown, pruneTimestampMap } = require('../src/alpha-policy');

test('Anti-Raid: alerta al alcanzar el umbral, no antes', () => {
  const store = new Map();
  for (let i = 0; i < 7; i++) assert.equal(recordWindowEvent(store, 'guild', 1000 + i, 60000, 8).triggered, false);
  assert.equal(recordWindowEvent(store, 'guild', 1008, 60000, 8).triggered, true);
  assert.equal(store.get('guild').length, 8);
});

test('Anti-Raid: descarta entradas fuera de la ventana y timestamps futuros', () => {
  assert.deepEqual(countRecent([0, 1000, 59000, 61000, 70000], 60000, 60000), [1000, 59000]);
});

test('AutoMod: detecta spam, menciones, everyone/here, invitaciones y términos', () => {
  const base = { mentionLimit: 6, spamLimit: 6 };
  assert.equal(classifyMessage({ ...base, recentMessageCount: 6 }), 'spam de mensajes');
  assert.equal(classifyMessage({ ...base, mentionCount: 6 }), 'exceso de menciones');
  assert.equal(classifyMessage({ ...base, content: 'hola @everyone' }), 'exceso de menciones');
  assert.equal(classifyMessage({ ...base, content: 'entra discord.gg/abc123' }), 'invitación de Discord');
  assert.equal(classifyMessage({ ...base, content: 'contenido PROHIBIDO', blockedTerms: ['prohibido'] }), 'término bloqueado');
  assert.equal(classifyMessage({ ...base, content: 'mensaje normal', mentionCount: 1, recentMessageCount: 1 }), null);
});

test('limpieza de cooldowns elimina entradas caducadas', () => {
  const store = new Map([['fresh', 95000], ['expired', 1000]]);
  pruneTimestampMap(store, 100000, 60000);
  assert.deepEqual([...store.keys()], ['fresh']);
});

test('cooldown limita alertas sin interferir con la moderación', () => {
  const store = new Map();
  assert.equal(claimCooldown(store, 'guild:user', 100000, 15000), true);
  assert.equal(claimCooldown(store, 'guild:user', 110000, 15000), false);
  assert.equal(claimCooldown(store, 'guild:user', 115000, 15000), true);
});
