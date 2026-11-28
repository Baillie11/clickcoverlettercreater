const assert = require('node:assert/strict');
const { test } = require('node:test');
const express = require('express');
const request = require('supertest');
const { checkExample, fingerprint } = require('../library/community');
const { relevance } = require('../library/personal');
const { mountLibrary } = require('../library');

test('community accepts consented structure and detects normalized duplicates', () => {
  const valid = { consent: true, title: 'Service recovery', body: 'Describe the issue, action and outcome.', category: 'Service' };
  assert.equal(checkExample(valid).body, valid.body);
  assert.throws(() => checkExample({ ...valid, consent: false }), /Explicit/);
  assert.throws(() => checkExample({ ...valid, body: 'I supervised ten staff.' }), /personal stories/);
  assert.throws(() => checkExample({ ...valid, tags: ['name@example.invalid'] }), /contact/);
  assert.equal(fingerprint(valid.body), fingerprint(' DESCRIBE the issue—action and outcome! '));
});
test('personal ranking explains whole term overlap', () => {
  assert.equal(relevance('rostering teamwork leadership', {
    text: 'Managed rostering', category: 'Leadership', tags: '["hospitality"]'
  }), 67);
  assert.equal(relevance('team', { text: 'teamwork', category: 'user', tags: null }), 0);
});
test('refinement is consent-gated, passes only the opted-in text and returns a draft', async () => {
  const app = express();
  app.use(express.json());
  let messages;
  mountLibrary(app, {
    getPool: () => ({ execute: async () => assert.fail('AI refinement must not persist content') }),
    authenticate: async req => req.get('authorization') && { user: { id: 'fixture' } },
    getAI: () => ({ chat: { completions: { create: async input => {
      messages = input.messages;
      return { choices: [{ message: { content: 'Restored customer access.' } }] };
    } } } })
  });
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message }));
  const endpoint = '/api/response-library/personal/refine';
  await request(app).post(endpoint).send({ text: 'Restored customer access', consent: true }).expect(401);
  await request(app).post(endpoint).set('authorization', 'fixture').send({ text: 'Restored customer access' }).expect(400);
  assert.equal(messages, undefined);
  const response = await request(app).post(endpoint).set('authorization', 'fixture')
    .send({ text: 'Restored customer access', consent: true, communityText: 'Unrelated' }).expect(200);
  assert.equal(messages.length, 2);
  assert.equal(messages[1].content, 'Restored customer access');
  assert.equal(response.body.draft, 'Restored customer access.');
});
