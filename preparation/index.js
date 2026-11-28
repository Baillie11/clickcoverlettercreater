const { randomUUID } = require('node:crypto');
const { rows, transaction } = require('../admin/db');
const { bad, text } = require('../jobs/listing');
const { aggregate, parseJson } = require('../jobs/store');
const { settingsFrom, todayInBrisbane } = require('../jobs/matching');
const { evidenceFrom, rank, selectEvidence, buildDocuments, toRtf } = require('./draft');

const kinds = ['resume', 'coverLetter'];
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const columns = 'id,kind,revision,content,provenance,origin,created_at AS createdAt,approved_at AS approvedAt';

function documentKind(value) {
  if (!kinds.includes(value)) throw bad('Unknown document type.', 404);
  return value;
}

function snapshot(row) {
  return row && { ...row, provenance: parseJson(row.provenance) };
}

async function vacancy(pool, userId, id, profile) {
  const listings = await rows(pool, 'SELECT listing FROM vp_job_sources WHERE user_id=? AND vacancy_id=? ORDER BY updated_at DESC,id', [userId, id]);
  if (!listings.length) throw bad('Vacancy not found.', 404);
  const [setting] = await rows(pool, 'SELECT settings FROM vp_job_preferences WHERE user_id=?', [userId]);
  const policy = settingsFrom(setting ? parseJson(setting.settings) : {}, profile.preferences?.discoveryMode);
  return aggregate(id, listings.map(row => parseJson(row.listing)), profile, policy, todayInBrisbane());
}

async function profileFor(pool, userId) {
  const [row] = await rows(pool, 'SELECT profile,revision FROM vp_career_profiles WHERE user_id=?', [userId]);
  return { profile: row ? parseJson(row.profile) : {}, revision: row?.revision ?? 0 };
}

async function packageFor(db, userId, vacancyId, lock = false) {
  const [row] = await rows(db, 'SELECT id,job_snapshot AS jobSnapshot FROM vp_preparation_packages WHERE user_id=? AND vacancy_id=?' +
    (lock ? ' FOR UPDATE' : ''), [userId, vacancyId]);
  return row;
}

async function latest(db, packageId, kind) {
  const [row] = await rows(db, 'SELECT ' + columns + ' FROM vp_preparation_versions WHERE package_id=? AND kind=? ORDER BY revision DESC LIMIT 1',
    [packageId, kind]);
  return snapshot(row);
}

async function responseEvidence(db, userId, ids, lock = false) {
  if (!ids.length) return [];
  const data = await rows(db, 'SELECT id,text,category FROM responses WHERE userId=? AND userCreated=1 AND category<>? AND id IN (' +
    ids.map(() => '?').join(',') + ')' + (lock ? ' FOR UPDATE' : ''), [userId, 'crowd', ...ids]);
  const lookup = new Map(data.map(row => [row.id, row]));
  if (ids.some(id => !lookup.has(id))) throw bad('A selected personal response is unavailable.', 409);
  return ids.map(id => lookup.get(id));
}

function responseIds(body) {
  const ids = body.responseIds ?? [];
  if (!Array.isArray(ids) || ids.length > 8 || ids.some(id => typeof id !== 'string' || !id || id.length > 255)) {
    throw bad('Select up to eight personal responses.');
  }
  if (ids.length && body.attestResponses !== true) throw bad('Confirm the selected responses describe your own genuine experience.');
  return [...new Set(ids)];
}

function checkVersion(current, expected) {
  if (expected !== (current?.id ?? null)) throw bad('This document changed. Reload before continuing.', 409);
}

async function addVersion(db, packageId, kind, previous, content, provenance, origin) {
  const id = randomUUID();
  await db.execute(`INSERT INTO vp_preparation_versions (id,package_id,kind,revision,content,provenance,origin)
    VALUES (?,?,?,?,?,?,?)`, [id, packageId, kind, (previous?.revision ?? 0) + 1, content, JSON.stringify(provenance), origin]);
  return id;
}

function gapsFrom(job, profile) {
  const gaps = job.match.hard.filter(check => check.state !== 'pass').map(check => ({
    label: check.name, detail: check.detail, state: check.state
  }));
  for (const criterion of job.match.criteria.filter(item => ['Qualifications', 'Essential requirements'].includes(item.name))) {
    for (const item of criterion.items.filter(evidence => evidence.state !== 'strong')) {
      gaps.push({ label: criterion.name, detail: item.requirement, state: item.state });
    }
  }
  if (job.match.requirementsMissing) gaps.push({ label: 'Advertisement', detail: 'No structured mandatory requirements are available for verification.', state: 'unknown' });
  if (job.match.closed) gaps.push({ label: 'Advertisement', detail: 'The advertised closing date has passed.', state: 'conflict' });
  if (!profile.identity?.firstName && !profile.identity?.lastName)
    gaps.push({ label: 'Career profile', detail: 'Add your name before using these documents.', state: 'unknown' });
  if (!profile.identity?.email && !profile.identity?.phone)
    gaps.push({ label: 'Career profile', detail: 'Add an email address or phone number for employer replies.', state: 'unknown' });
  return gaps;
}

function mountPreparation(app, { getPool, authenticate, getAI }) {
  const route = '/api/preparation/:vacancyId';
  const docRoute = route + '/documents/:kind';
  const owner = handler => async (req, res, next) => {
    try {
      const userId = (await authenticate(req))?.user?.id;
      if (!userId) return res.status(401).json({ error: 'Sign in to prepare an application.' });
      const pool = getPool();
      if (!pool) return res.status(503).json({ error: 'Preparation storage is unavailable.' });
      const id = req.params.vacancyId;
      if (!uuid.test(id)) throw bad('Vacancy not found.', 404);
      await handler(req, res, pool, userId, id);
    } catch (error) {
      if (error.code === 'ER_NO_SUCH_TABLE') return res.status(503).json({ error: 'Preparation storage is unavailable.' });
      next(error);
    }
  };

  app.get(route, owner(async (_req, res, pool, userId, id) => {
    const { profile, revision } = await profileFor(pool, userId);
    const job = await vacancy(pool, userId, id, profile);
    const pkg = await packageFor(pool, userId, id);
    const documents = Object.fromEntries(await Promise.all(kinds.map(async kind => [kind,
      pkg ? await latest(pool, pkg.id, kind) ?? null : null])));
    const choices = await rows(pool, `SELECT id,category,LEFT(text,1200) AS text FROM responses
      WHERE userId=? AND userCreated=1 AND category<>'crowd' AND CHAR_LENGTH(text)<=1200 ORDER BY createdAt DESC LIMIT 200`, [userId]);
    const suggested = rank(evidenceFrom({}, choices), job.advertisement).slice(0, 40).map(item => ({
      id: item.responseId, category: item.label, text: item.text
    }));
    const approved = kinds.every(kind => documents[kind]?.approvedAt);
    res.json({ job, gaps: gapsFrom(job, profile), profileRevision: revision, documents, suggested, aiAvailable: Boolean(getAI()),
      status: approved ? 'Approved' : pkg ? 'Awaiting approval' : 'Not prepared' });
  }));

  app.post(route + '/draft', owner(async (req, res, pool, userId, id) => {
    const body = req.body || {};
    const requested = body.kind === 'both' ? kinds : [documentKind(body.kind)];
    const { profile, revision } = await profileFor(pool, userId);
    if (!revision) throw bad('Save a verified career profile first.', 409);
    const job = await vacancy(pool, userId, id, profile);
    const ids = responseIds(body);
    const personal = await responseEvidence(pool, userId, ids);
    if (personal.some(item => item.text.length > 1200 || !item.text.trim())) throw bad('Selected responses must contain 1 to 1,200 characters.');
    const evidence = evidenceFrom(profile, personal);
    if (!evidence.some(item => item.kind !== 'response' && item.text.length <= 1200)) {
      throw bad('Add a verified career detail of up to 1,200 characters per line before drafting.', 409);
    }
    const ai = body.aiSelection === true ? getAI() : null;
    if (body.aiSelection === true && (!ai || body.aiConsent !== true)) throw bad(ai ? 'Consent is required for AI ranking.' : 'AI ranking is unavailable. Use local ranking.', ai ? 400 : 503);
    const selected = ai ? await selectEvidence(ai, rank(evidence, job.advertisement), job.advertisement) : [];
    const generated = buildDocuments(profile, job.advertisement, evidence, selected);
    const gaps = gapsFrom(job, profile);
    const versionIds = await transaction(pool, async db => {
      const [verified] = await rows(db, 'SELECT revision FROM vp_career_profiles WHERE user_id=? FOR UPDATE', [userId]);
      if (verified?.revision !== revision) throw bad('Your career profile changed during drafting. Retry with the current profile.', 409);
      const actual = await responseEvidence(db, userId, ids, true);
      if (JSON.stringify(actual) !== JSON.stringify(personal)) throw bad('A selected response changed during drafting. Review your selections.', 409);
      await db.execute(`INSERT INTO vp_preparation_packages (id,user_id,vacancy_id,job_snapshot)
        VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE id=id`, [randomUUID(), userId, id, JSON.stringify(job)]);
      const pkg = await packageFor(db, userId, id, true);
      const created = {};
      for (const kind of requested) {
        const previous = await latest(db, pkg.id, kind);
        checkVersion(previous, body.expected?.[kind]);
        const result = generated[kind];
        created[kind] = await addVersion(db, pkg.id, kind, previous, result.text, {
          profileRevision: revision, vacancyTitle: job.advertisement.title, vacancyEmployer: job.advertisement.employer,
          originalUrl: job.advertisement.originalUrl, evidence: result.evidence, gaps, ranking: ai ? 'ai-assisted' : 'local'
        }, 'generated');
      }
      await db.execute('UPDATE vp_preparation_packages SET job_snapshot=? WHERE id=?', [JSON.stringify(job), pkg.id]);
      return created;
    });
    res.status(201).json({ versions: versionIds });
  }));

  app.get(docRoute + '/versions', owner(async (req, res, pool, userId, id) => {
    const kind = documentKind(req.params.kind);
    const pkg = await packageFor(pool, userId, id);
    if (!pkg) throw bad('Document not found.', 404);
    const offset = Number(req.query.offset ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0) throw bad('Invalid version offset.');
    const data = await rows(pool, `SELECT id,revision,origin,created_at AS createdAt,approved_at AS approvedAt
      FROM vp_preparation_versions WHERE package_id=? AND kind=? ORDER BY revision DESC LIMIT 31 OFFSET ?`, [pkg.id, kind, offset]);
    res.json({ versions: data.slice(0, 30), more: data.length > 30 });
  }));

  async function exactVersion(pool, userId, id, kind, versionId) {
    const pkg = await packageFor(pool, userId, id);
    if (!pkg || !uuid.test(versionId)) throw bad('Document version not found.', 404);
    const [row] = await rows(pool, 'SELECT ' + columns + ' FROM vp_preparation_versions WHERE package_id=? AND kind=? AND id=?',
      [pkg.id, kind, versionId]);
    if (!row) throw bad('Document version not found.', 404);
    return snapshot(row);
  }

  app.get(docRoute + '/versions/:versionId', owner(async (req, res, pool, userId, id) => {
    res.json(await exactVersion(pool, userId, id, documentKind(req.params.kind), req.params.versionId));
  }));

  app.put(docRoute, owner(async (req, res, pool, userId, id) => {
    const kind = documentKind(req.params.kind);
    const content = text(req.body?.content, 'Document', 15000, true);
    const versionId = await transaction(pool, async db => {
      const pkg = await packageFor(db, userId, id, true);
      if (!pkg) throw bad('Document not found.', 404);
      const current = await latest(db, pkg.id, kind);
      if (!current) throw bad('Document not found.', 404);
      checkVersion(current, req.body?.expected);
      if (content === current.content) return current.id;
      return addVersion(db, pkg.id, kind, current, content, current.provenance, 'edited');
    });
    res.json({ versionId });
  }));

  app.post(docRoute + '/approve', owner(async (req, res, pool, userId, id) => {
    const kind = documentKind(req.params.kind);
    if (req.body?.verified !== true) throw bad('Confirm the document reflects your own accurate experience.');
    await transaction(pool, async db => {
      const pkg = await packageFor(db, userId, id, true);
      if (!pkg) throw bad('Document not found.', 404);
      const current = await latest(db, pkg.id, kind);
      if (!current) throw bad('Document not found.', 404);
      checkVersion(current, req.body.expected);
      if (!current.approvedAt) await db.execute('UPDATE vp_preparation_versions SET approved_at=UTC_TIMESTAMP(3) WHERE id=?', [current.id]);
    });
    res.sendStatus(204);
  }));

  app.get(docRoute + '/versions/:versionId/export', owner(async (req, res, pool, userId, id) => {
    const kind = documentKind(req.params.kind);
    const version = await exactVersion(pool, userId, id, kind, req.params.versionId);
    if (!version.approvedAt) throw bad('Approve this version before exporting it.', 409);
    const filename = (kind === 'resume' ? 'resume' : 'cover-letter') + '-v' + version.revision;
    if (req.query.format === 'print') return res.json({ content: version.content, filename });
    if (req.query.format !== 'rtf') throw bad('Choose RTF or PDF print view.');
    res.attachment(filename + '.rtf').type('application/rtf').send(Buffer.from(toRtf(version.content), 'ascii'));
  }));
}

module.exports = { mountPreparation };
