const assert = require('node:assert/strict');
const { test } = require('node:test');
const { normalizeListing, keys, likelySame } = require('../jobs/listing');
const { settingsFrom, evaluate, outcomes } = require('../jobs/matching');
const { aggregate, findJobs } = require('../jobs/store');
const { createProviders } = require('../jobs/providers');

const advertisement = {
  title: 'Customer Support Officer', employer: 'Fixture Service', location: 'Brisbane',
  originalUrl: 'https://example.org/jobs/one?ref=opening&utm_source=search',
  description: 'Support customers across service channels, maintain accurate records, resolve escalations, monitor operational performance, coordinate schedules and assist colleagues during peak demand.',
  essential: ['Guest service'], qualifications: ['First Aid Certificate'], skills: ['Guest service'],
  published: '2026-11-21', closing: '2027-01-20', employmentType: 'Part-time'
};
const profile = {
  career: { skills: 'Guest service', qualifications: 'First Aid Certificate' },
  directions: [{ title: 'Customer Support Officer' }], preferences: {}
};
const today = '2026-11-28';
const listing = (changes = {}) => normalizeListing({ ...advertisement, ...changes }, 'manual');

test('job identity ignores tracking only and conservative fallback requires strong evidence', () => {
  const source = listing();
  assert.equal(keys(source).url, keys(listing({ originalUrl: 'http://example.org/jobs/one?ref=opening' })).url);
  assert.notEqual(keys(source).url, keys(listing({ originalUrl: 'https://example.org/jobs/one?ref=another' })).url);
  assert.equal(likelySame(source, listing({ sourceLabel: 'Other' }), today, today), true);
  assert.equal(likelySame(source, listing({ sourceLabel: 'Other', closing: '2027-01-21' }), today, today), false);
  assert.equal(likelySame(source, listing({ description: 'Short different listing' }), today, today), false);
  assert.equal(likelySame(listing({ externalId: '1' }), listing({ externalId: '2' }), today, today), false);
  assert.throws(() => listing({ originalUrl: 'javascript:alert(1)' }), /HTTP or HTTPS/);
});

test('discovery modes and scores are independent of mandatory exclusions', () => {
  const settings = settingsFrom({ mode: 'strict', thresholds: { discover: 100, prepare: 0, submit: 95 } });
  const direct = evaluate(listing(), profile, settings, today);
  assert.equal(direct.score, 100);
  assert.deepEqual(Object.values(outcomes(direct, settings.thresholds)).map(gate => gate.eligible), [true, true, true]);
  const adjacent = listing({ title: 'Service Desk Analyst' });
  assert.equal(evaluate(adjacent, profile, settings, today).modeMatches, false);
  assert.equal(evaluate(adjacent, profile, settingsFrom({ mode: 'related' }), today).modeMatches, true);
  assert.equal(evaluate(adjacent, {}, settingsFrom({ mode: 'explore' }), today).modeMatches, true);
  const blocked = settingsFrom({ mode: 'strict', constraints: { excludedEmployers: ['Fixture Service'] } });
  const result = evaluate(listing(), profile, blocked, today);
  assert.equal(result.score, 100);
  assert.equal(result.excluded, true);
  assert.ok(Object.values(outcomes(result, blocked.thresholds)).every(gate => !gate.eligible));
});

test('unconfirmed requirements and salary are kept distinct from explicit gaps', () => {
  const settings = settingsFrom({ mode: 'explore', thresholds: { discover: 0, prepare: 0, submit: 0 },
    constraints: { minimumSalaryAudAnnual: 60000 } });
  const limited = { ...profile, career: { ...profile.career, qualifications: 'No First Aid Certificate' } };
  const job = listing({ salaryMinAudAnnual: 50000, salaryMaxAudAnnual: 70000 });
  const unknown = evaluate(job, limited, settings, today);
  assert.equal(unknown.criteria.find(item => item.name === 'Qualifications').items[0].state, 'unknown');
  assert.equal(unknown.hard[0].state, 'unknown');
  assert.equal(unknown.excluded, false);
  assert.deepEqual(Object.values(outcomes(unknown, settings.thresholds)).map(gate => gate.eligible), [true, false, false]);
  const declared = settingsFrom({ mode: 'explore', constraints: { confirmedGaps: ['First Aid Certificate'] } });
  assert.equal(evaluate(job, limited, declared, today).excluded, true);
  const sparse = evaluate(listing({ essential: [], qualifications: [] }), profile, settingsFrom(), today);
  assert.equal(sparse.verificationRequired, true);
  assert.throws(() => settingsFrom({ thresholds: { prepare: 101 } }), /whole numbers/);
});

test('a conflicting active duplicate cannot bypass the candidate’s mandatory exclusions', () => {
  const settings = settingsFrom({ constraints: { workArrangements: ['remote'] } });
  const duplicate = aggregate('fixture', [listing({ workArrangement: 'remote' }),
    listing({ workArrangement: 'onsite', sourceLabel: 'Other' })], profile, settings, today);
  assert.equal(duplicate.pathways.length, 2);
  assert.equal(duplicate.match.excluded, true);
  assert.equal(duplicate.match.thresholds.discover.eligible, false);
});

test('discovery reuses evidence within an owner request and preserves grouped search', async () => {
  const alternate = listing({ location: 'Perth', workArrangement: 'onsite' });
  const direct = listing({ workArrangement: 'remote' });
  const fixtures = new Map([
    ['owner', [{ vacancy_id: 'shared', listing: JSON.stringify(direct) },
      { vacancy_id: 'shared', listing: JSON.stringify(alternate) }]],
    ['other', [{ vacancy_id: 'different', listing: JSON.stringify(direct) }]]
  ]);
  const db = { execute: async (_sql, [owner]) => [fixtures.get(owner)] };
  const settings = settingsFrom({ constraints: { workArrangements: ['remote'] } });
  const all = await findJobs(db, 'owner', profile, settings, 'all', 0, 'Perth');
  assert.equal(all.total, 1);
  assert.equal(all.jobs[0].pathways.length, 2);
  assert.equal(all.jobs[0].match.excluded, true);
  assert.equal((await findJobs(db, 'owner', profile, settings, 'discovered', 0, '')).total, 0);
  const other = await findJobs(db, 'other', {}, settings, 'all', 0, '');
  assert.equal(other.jobs[0].id, 'different');
  assert.equal(other.jobs[0].match.criteria.find(c => c.name === 'Essential requirements').items[0].state, 'unknown');
});

test('the provider registry does not advertise submission or an unconfigured feed', async () => {
  const registry = createProviders();
  assert.equal(registry.describe().find(provider => provider.id === 'approved-feed').available, false);
  assert.ok(registry.describe().every(provider => !provider.capabilities.submission));
  await assert.rejects(registry.discover('approved-feed'), /has not been configured/);
  assert.equal((await registry.discover('manual', advertisement))[0].title, advertisement.title);
  assert.throws(() => registry.discover('unrecognised'), /Unknown job provider/);
});
