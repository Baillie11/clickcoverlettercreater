const assert = require('node:assert/strict');
const { test } = require('node:test');
const { pathwayFrom } = require('../preparation/manual');
const { importV1TestData, redactContacts } = require('../scripts/import-v1-test-data');

test('manual handoff can only select a reviewed application pathway', () => {
  const pathways = [{ applicationUrl: 'https://example.invalid/verified' }];
  assert.equal(pathwayFrom(pathways, 0), pathways[0]);
  assert.throws(() => pathwayFrom(pathways, '0'), /reviewed vacancy/);
  assert.throws(() => pathwayFrom(pathways, 1), /reviewed vacancy/);
});

test('V1 import refuses non-loopback databases and redacts common contact strings', async () => {
  await assert.rejects(importV1TestData({ pool: { config: { connectionConfig: { host: 'remote.example' } } } }, Buffer.alloc(32)), /isolated/);
  assert.equal(redactContacts('Guest service. email@example.invalid or 0412 345 678.'),
    'Guest service. [email removed] or [phone removed].');
});
