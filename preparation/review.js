const { createHash } = require('node:crypto');
const { zipSync, strToU8 } = require('fflate');
const { rows } = require('../admin/db');
const { bad } = require('../jobs/listing');
const { parseJson } = require('../jobs/store');
const { getCareerDocumentKey, decryptCareerDocument } = require('../career/documents');
const { cleanQuestions, questionKinds, sameQuestions } = require('./questions');
const { toRtf } = require('./draft');

const baseKinds = ['resume', 'coverLetter'];
const kinds = [...baseKinds, ...questionKinds];
const filename = { resume: 'resume', coverLetter: 'cover-letter', selectionCriteria: 'selection-criteria', screeningAnswers: 'screening-answers' };
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

function cleanReview(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw bad('Review settings are required.');
  const attachmentIds = value.attachmentIds ?? [];
  if (!Array.isArray(attachmentIds) || attachmentIds.length > 5 || attachmentIds.some(id => typeof id !== 'string' || !uuid.test(id))) {
    throw bad('Select up to five supporting documents.');
  }
  return { selectionCriteria: cleanQuestions(value.selectionCriteria), screeningAnswers: cleanQuestions(value.screeningAnswers),
    attachmentIds: [...new Set(attachmentIds)] };
}

async function getReview(db, packageId) {
  const [row] = packageId ? await rows(db, 'SELECT revision,settings,approved_hash AS approvedHash,approved_at AS approvedAt FROM vp_preparation_review WHERE package_id=?', [packageId]) : [];
  return row ? { ...row, settings: cleanReview(parseJson(row.settings)) } : { revision: 0, settings: cleanReview(), approvedHash: null, approvedAt: null };
}

async function getAttachments(db, userId, ids, contents = false, lock = false) {
  if (!ids.length) return [];
  const records = await rows(db, `SELECT id,filename,byte_length AS bytes${contents ? ',contents' : ''}
    FROM vp_career_documents WHERE user_id=? AND id IN (${ids.map(() => '?').join(',')})${lock ? ' FOR UPDATE' : ''}`, [userId, ...ids]);
  const indexed = new Map(records.map(file => [file.id, file]));
  return ids.map(id => indexed.get(id)).filter(Boolean);
}

function assess(review, documents, files) {
  const required = [...baseKinds, ...questionKinds.filter(kind => review.settings[kind].length)];
  const pending = required.filter(kind => {
    const doc = documents[kind];
    return !doc?.approvedAt || (questionKinds.includes(kind) &&
      (!sameQuestions(doc.provenance.questions, review.settings[kind]) ||
        !Array.isArray(doc.provenance.answers) || doc.provenance.answers.length !== review.settings[kind].length ||
        doc.provenance.answers.some(answer => typeof answer !== 'string' || !answer.trim())));
  });
  const missingFiles = files.length !== review.settings.attachmentIds.length;
  const manifest = { revision: review.revision, versions: Object.fromEntries(required.map(kind => [kind, documents[kind]?.id ?? null])),
    attachments: review.settings.attachmentIds };
  const hash = createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
  const ready = !pending.length && !missingFiles;
  return { required, pending, missingFiles, manifest, hash, ready, approved: ready && review.approvedHash === hash };
}

function assertManifest(input, current) {
  if (input?.revision !== current.revision || !input.versions || !Array.isArray(input.attachments) ||
      JSON.stringify(input.attachments) !== JSON.stringify(current.attachments) ||
      Object.keys(input.versions).length !== Object.keys(current.versions).length ||
      Object.keys(current.versions).some(kind => input.versions[kind] !== current.versions[kind])) {
    throw bad('The package changed. Reload and review the current versions and files.', 409);
  }
}

function buildZip(documents, required, files, userId) {
  const entries = Object.fromEntries(required.map(kind => [filename[kind] + '.rtf', strToU8(toRtf(documents[kind].content))]));
  const key = getCareerDocumentKey();
  if (files.length && !key) throw bad('Private document storage is unavailable.', 503);
  for (const [index, file] of files.entries()) {
    const name = file.filename.replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, '_').slice(0, 140);
    entries['supporting/' + String(index + 1).padStart(2, '0') + '-' + name] =
      decryptCareerDocument(key, userId, file.id, file.contents);
  }
  return Buffer.from(zipSync(entries, { level: 0 }));
}

module.exports = { baseKinds, kinds, filename, cleanReview, getReview, getAttachments, assess, assertManifest, buildZip };
