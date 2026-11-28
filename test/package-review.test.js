const assert = require('node:assert/strict');
const { test } = require('node:test');
const { unzipSync, strFromU8 } = require('fflate');
const { buildQuestionDocument, cleanQuestions, cleanAnswers } = require('../preparation/questions');
const { assess, assertManifest, buildZip, cleanReview } = require('../preparation/review');

test('questions retain source text and screening does not infer answers', () => {
  const questions = ['Describe guest service during morning shifts.', 'Are you authorised to work in Australia?'];
  const evidence = [{ id: 'candidate-1', text: 'I provided guest service during morning shifts.', label: 'Experience' }];
  const criteria = buildQuestionDocument('selectionCriteria', questions, evidence);
  assert.equal(criteria.answers[0], evidence[0].text);
  assert.equal(criteria.answers[1], '');
  assert.match(criteria.text, /Answer required/);
  const screening = buildQuestionDocument('screeningAnswers', questions, evidence);
  assert.deepEqual(screening.answers, ['', '']);
  assert.deepEqual(screening.suggestions[0], evidence);
  assert.throws(() => cleanQuestions(['Prompt', 'prompt!']), /duplicate/);
  assert.throws(() => cleanAnswers(['only one'], questions), /one answer/);
});

test('package approval binds the required document revisions and supporting file identities', () => {
  const attachment = 'ecaec7fc-e159-4dff-a088-a8d5150eec4b';
  const review = { revision: 1, settings: cleanReview({ screeningAnswers: ['What is your availability?'], attachmentIds: [attachment] }) };
  const docs = {
    resume: { id: 'resume', content: 'Resume', approvedAt: 'approved' },
    coverLetter: { id: 'letter', content: 'Letter', approvedAt: 'approved' },
    screeningAnswers: { id: 'screen', content: 'Questions', approvedAt: 'approved',
      provenance: { questions: review.settings.screeningAnswers, answers: ['Available Monday.'] } }
  };
  const files = [{ id: attachment }];
  const current = assess(review, docs, files);
  assert.equal(current.ready, true);
  assert.equal(current.approved, false);
  assert.doesNotThrow(() => assertManifest(current.manifest, current.manifest));
  assert.throws(() => assertManifest({ ...current.manifest, attachments: [] }, current.manifest), /package changed/);
  review.approvedHash = current.hash;
  assert.equal(assess(review, docs, files).approved, true);
  assert.equal(assess(review, docs, []).approved, false);
  docs.screeningAnswers.provenance.answers = [''];
  assert.equal(assess(review, docs, files).ready, false);
  const archive = unzipSync(buildZip(docs, ['resume', 'coverLetter'], [], 'owner'));
  assert.deepEqual(Object.keys(archive).sort(), ['cover-letter.rtf', 'resume.rtf']);
  assert.match(strFromU8(archive['resume.rtf']), /Resume/);
});
