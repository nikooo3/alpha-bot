'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyScamText, classifyMessage } = require('../src/alpha-scam-guard');

test('detecta un falso sorteo con enlace acortado', () => {
  const result = classifyScamText('MrBeast giveaway: ganaste un premio, reclama ahora https://bit.ly/alpha-prize');
  assert.equal(result?.type, 'posible-falso-sorteo');
});

test('detecta phishing de credenciales con enlace acortado', () => {
  const result = classifyScamText('Verifica tu cuenta e inicia sesión: https://tinyurl.com/secure-login');
  assert.equal(result?.type, 'posible-phishing');
});

test('no marca una conversación normal sin enlaces', () => {
  assert.equal(classifyScamText('Miren este meme jajaja'), null);
});

test('marca un mensaje con una cantidad masiva de imágenes', () => {
  const attachments = new Map(Array.from({ length: 6 }, (_, i) => [String(i), {
    contentType: 'image/png', name: 'foto-' + i + '.png',
  }]));
  const message = {
    guild: { id: 'guild-test' },
    author: { id: 'user-test' },
    content: '',
    attachments,
  };
  const result = classifyMessage(message, 100_000);
  assert.equal(result?.type, 'spam-de-imagenes');
});
