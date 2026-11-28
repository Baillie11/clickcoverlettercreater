const assert = require('node:assert/strict');
const { test } = require('node:test');
const express = require('express');
const request = require('supertest');
const { cleanProfile, mount } = require('../career/profile');

test('profile defaults and input validation', () => {
  assert.equal(cleanProfile({}).preferences.discoveryMode, 'related');
  assert.deepEqual(cleanProfile({
    directions: [{ title: ' Admin ' }, { title: 'Tourism' }],
    career: { employment: ' Work history ' },
    preferences: { discoveryMode: 'strict' },
    userId: 'ignored'
  }).directions.map(direction => direction.title), ['Admin', 'Tourism']);
  assert.throws(() => cleanProfile({ directions: [{ objectives: 'Test' }] }), /needs a title/);
  assert.throws(() => cleanProfile({ preferences: { discoveryMode: 'other' } }), /Invalid discovery/);
  assert.throws(() => cleanProfile({ identity: { email: 42 } }), /email/);
});

test('import requires consent, returns a filtered draft and leaves storage unchanged', async () => {
  const app = express();
  app.use(express.json());
  let providersCalled = 0;
  mount(app, {
    getPool: () => ({ execute: async () => assert.fail('Import may not write to storage') }),
    authenticate: async req => req.get('authorization') ? { user: { id: 'fixture' } } : null,
    getAI: () => ({ chat: { completions: { create: async () => {
      providersCalled += 1;
      return { choices: [{ message: { content: JSON.stringify({
        employment: 'Customer support', email: 'hidden@example.invalid', references: 'private'
      }) } }] };
    } } } })
  });
  const endpoint = '/api/career-profile/import';
  await request(app).post(endpoint).send({ resumeText: 'Customer support', consent: true }).expect(401);
  await request(app).post(endpoint).set('authorization', 'fixture').send({ resumeText: 'Customer support' }).expect(400);
  const response = await request(app).post(endpoint).set('authorization', 'fixture')
    .send({ resumeText: 'Customer support', consent: true }).expect(200);
  assert.equal(providersCalled, 1);
  assert.equal(response.body.verified, false);
  assert.equal(response.body.draft.employment, 'Customer support');
  assert.equal(response.body.draft.email, undefined);
  assert.equal(response.body.draft.references, undefined);
});
