const assert = require('node:assert/strict');
const { test } = require('node:test');
const { normalizeListing } = require('../jobs/listing');
const { evidenceFrom, rank, selectEvidence, buildDocuments, toRtf } = require('../preparation/draft');

const profile = {
  identity: { firstName: 'Zoë', lastName: 'Example', email: 'z@example.invalid', address: 'Private address' },
  career: {
    employment: 'Resolved guest issues.\nPrepared opening rosters.',
    skills: 'Inventory\nGuest service', qualifications: 'First Aid Certificate',
    references: 'Private Referee', documents: 'Private file'
  }
};
const vacancy = normalizeListing({
  title: 'Guest Service Associate', employer: 'Fixture Hotel', originalUrl: 'https://example.org/opening',
  essential: ['Guest service', 'Unverified Diploma'], skills: ['Guest service']
}, 'manual');
const evidence = evidenceFrom(profile, [{ id: 'abc', category: 'Guest service', text: 'I handled guest requests during morning shifts.' }]);

test('deterministic drafting tailors documented evidence and preserves authored claims verbatim', () => {
  const result = buildDocuments(profile, vacancy, evidence);
  assert.match(result.resume.text, /Zoë Example/);
  assert.ok(result.resume.text.indexOf('Guest service') < result.resume.text.indexOf('Inventory'));
  assert.ok(result.resume.text.indexOf('Resolved guest issues.') < result.resume.text.indexOf('Prepared opening rosters.'));
  assert.match(result.coverLetter.text, /“Guest Service Associate” role at “Fixture Hotel”/);
  assert.match(result.coverLetter.text, /I handled guest requests during morning shifts\./);
  assert.ok(Object.values(result).every(doc => !/Unverified Diploma|Private Referee|Private file|Private address/.test(doc.text)));
  assert.ok(result.coverLetter.evidence.some(item => item.responseId === 'abc'));
});

test('AI ranking is constrained to input IDs and excludes contact fields', async () => {
  const seen = [];
  function ai(ids) {
    return { chat: { completions: { create: async ({ messages }) => {
      seen.push(messages);
      return { choices: [{ message: { content: JSON.stringify({ ids }) } }] };
    } } } };
  }
  const ranked = rank(evidence, vacancy);
  assert.deepEqual(await selectEvidence(ai(['response-0']), ranked, vacancy), ['response-0']);
  await assert.rejects(selectEvidence(ai(['invented-reference']), ranked, vacancy), /invalid result/);
  assert.ok(seen.every(messages => !/z@example|Private address|Private Referee/.test(messages[1].content)));
});

test('editable RTF exports escape markup, preserve Unicode and remain plain text', () => {
  assert.match(toRtf('Zoë {draft} \\path\nNext'), /Zo\\u235\? \\\{draft\\\} \\\\path\\par\nNext/);
});
