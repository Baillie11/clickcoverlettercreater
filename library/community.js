const { createHash, randomUUID } = require('node:crypto');
const { transaction, rows, audit } = require('../admin/db');
const { wrap } = require('../admin/security');
const { field, invalid, tagsFrom, readTags } = require('./personal');

const consentVersion = 'structure-only-v1';
const reportReasons = ['privacy', 'personal-claim', 'inappropriate', 'duplicate', 'other'];
const publicColumns = 'e.id,e.title,e.body,e.category,e.industry,e.tags,e.created_at AS createdAt';

function checkExample(input = {}) {
  if (input.consent !== true) throw invalid('Explicit contribution consent is required.');
  const example = {
    title: field(input.title, 'Title', 120, true),
    body: field(input.body, 'Writing guide', 3000, true),
    category: field(input.category, 'Category', 50, true),
    industry: field(input.industry, 'Industry', 80),
    tags: tagsFrom(input.tags)
  };
  const content = [example.title, example.body, example.category, example.industry, ...example.tags].join(' ');
  const identifiers = /(?:https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:\+?\d[\s().-]*){7,}|\b(?:I|me|my|mine|we|our|ours|us)\b)/i;
  if (identifiers.test(content)) throw invalid('Use general writing guidance. Remove personal stories, contact details and links.');
  return example;
}
function fingerprint(body) {
  const normal = body.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (!normal) throw invalid('Write a guide with meaningful text.');
  return createHash('sha256').update(normal).digest('hex');
}
function encode(row) {
  return { ...row, tags: readTags(row.tags) };
}
async function requireApproved(db, id) {
  const [example] = await rows(db, "SELECT id,contributor_id FROM vp_community_examples WHERE id=? AND status='approved' FOR UPDATE", [id]);
  if (!example) throw invalid('Community guide not found.', 404);
  return example;
}

function mountCommunity(app, root, owner) {
  const endpoint = root + '/community';
  app.get(endpoint, owner(async (req, res, pool, userId) => {
    const query = field(req.query.q, 'Search', 150);
    const category = field(req.query.category, 'Category', 50);
    const industry = field(req.query.industry, 'Industry', 80);
    const tag = field(req.query.tag, 'Tag', 40);
    const offset = Number(req.query.offset || 0);
    if (!Number.isSafeInteger(offset) || offset < 0) throw invalid('Invalid result offset.');
    const data = await rows(pool, `SELECT ${publicColumns},
      (SELECT AVG(rating) FROM vp_community_ratings WHERE example_id=e.id) AS rating,
      (SELECT COUNT(*) FROM vp_community_ratings WHERE example_id=e.id) AS ratingCount,
      (SELECT rating FROM vp_community_ratings WHERE example_id=e.id AND user_id=?) AS myRating
      FROM vp_community_examples e WHERE e.status='approved'
      AND (?='' OR LOCATE(LOWER(?),LOWER(CONCAT_WS(' ',e.title,e.body,e.category,e.industry,e.tags)))>0)
      AND (?='' OR e.category=?) AND (?='' OR e.industry=?)
      AND (?='' OR JSON_CONTAINS(e.tags, JSON_QUOTE(?)))
      ORDER BY e.created_at DESC,e.id LIMIT 51 OFFSET ?`, [userId, query, query, category, category, industry, industry, tag, tag, offset]);
    res.json({ examples: data.slice(0, 50).map(encode), more: data.length > 50 });
  }));
  app.get(endpoint + '/mine', owner(async (_req, res, pool, userId) => {
    const data = await rows(pool, 'SELECT id,title,status,created_at AS createdAt FROM vp_community_examples WHERE contributor_id=? ORDER BY created_at DESC LIMIT 100', [userId]);
    res.json({ examples: data });
  }));
  app.post(endpoint, owner(async (req, res, pool, userId) => {
    const input = checkExample(req.body);
    const id = randomUUID();
    try {
      await pool.execute(`INSERT INTO vp_community_examples (id,contributor_id,title,body,category,industry,tags,fingerprint,consent_version)
        VALUES (?,?,?,?,?,?,?,?,?)`, [id, userId, input.title, input.body, input.category,
        input.industry, JSON.stringify(input.tags), fingerprint(input.body), consentVersion]);
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw invalid('This guide already exists or is under review.', 409);
      throw error;
    }
    res.status(201).json({ id, status: 'pending' });
  }));
  app.delete(endpoint + '/mine/:id', owner(async (req, res, pool, userId) => {
    const [result] = await pool.execute("UPDATE vp_community_examples SET status='withdrawn' WHERE id=? AND contributor_id=? AND status IN ('pending','approved')",
      [req.params.id, userId]);
    if (!result.affectedRows) throw invalid('Active contribution not found.', 404);
    res.sendStatus(204);
  }));
  app.put(endpoint + '/:id/rating', owner(async (req, res, pool, userId) => {
    const rating = req.body?.rating;
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw invalid('Choose a rating between 1 and 5.');
    await transaction(pool, async db => {
      const example = await requireApproved(db, req.params.id);
      if (example.contributor_id === userId) throw invalid('You cannot rate your own guide.', 403);
      await db.execute('INSERT INTO vp_community_ratings (example_id,user_id,rating) VALUES (?,?,?) ON DUPLICATE KEY UPDATE rating=VALUES(rating)',
        [req.params.id, userId, rating]);
    });
    res.sendStatus(204);
  }));
  app.post(endpoint + '/:id/report', owner(async (req, res, pool, userId) => {
    const reason = req.body?.reason;
    if (!reportReasons.includes(reason)) throw invalid('Choose a report reason.');
    await transaction(pool, async db => {
      await requireApproved(db, req.params.id);
      await db.execute('INSERT INTO vp_community_reports (example_id,user_id,reason) VALUES (?,?,?) ON DUPLICATE KEY UPDATE reported_at=reported_at',
        [req.params.id, userId, reason]);
    });
    res.sendStatus(204);
  }));
}

function mountModeration(router, pool, auth) {
  const permit = auth.permit('super', 'administrator');
  router.get('/api/community', permit, wrap(async (_req, res) => {
    const data = await rows(pool, `SELECT ${publicColumns},e.status,
      (SELECT COUNT(*) FROM vp_community_reports r WHERE r.example_id=e.id AND r.resolved_at IS NULL) AS reportCount
      FROM vp_community_examples e WHERE e.status IN ('pending','approved')
      ORDER BY (e.status='pending' OR EXISTS(SELECT 1 FROM vp_community_reports r WHERE r.example_id=e.id AND r.resolved_at IS NULL)) DESC,e.created_at ASC LIMIT 100`);
    for (const example of data) {
      example.reasons = example.reportCount ? (await rows(pool,
        'SELECT DISTINCT reason FROM vp_community_reports WHERE example_id=? AND resolved_at IS NULL ORDER BY reason', [example.id])).map(item => item.reason) : [];
    }
    res.json({ examples: data.map(encode) });
  }));
  router.post('/api/community/:id/moderate', permit, wrap(async (req, res) => {
    const action = req.body?.action;
    if (!['approve', 'reject', 'dismiss-reports'].includes(action)) throw invalid('Choose a moderation decision.');
    if (action === 'approve' && req.body?.reviewed !== true) throw invalid('Confirm that the guide contains no identifying details or personal claims.');
    await transaction(pool, async db => {
      const id = req.params.id;
      const [current] = await rows(db, 'SELECT * FROM vp_community_examples WHERE id=? FOR UPDATE', [id]);
      if (!current || !['pending', 'approved'].includes(current.status)) throw invalid('Guide is no longer available for review.', 409);
      if (action === 'approve') {
        if (current.status !== 'pending') throw invalid('Guide is already approved.', 409);
        checkExample({ ...current, tags: readTags(current.tags), consent: current.consent_version === consentVersion });
        await db.execute("UPDATE vp_community_examples SET status='approved' WHERE id=?", [id]);
      } else if (action === 'reject') {
        await db.execute("UPDATE vp_community_examples SET status='rejected' WHERE id=?", [id]);
      } else if (current.status !== 'approved') {
        throw invalid('Only published guides can have reports dismissed.', 409);
      }
      await db.execute('UPDATE vp_community_reports SET resolved_at=UTC_TIMESTAMP() WHERE example_id=? AND resolved_at IS NULL', [id]);
      await audit(db, req.admin.admin_id, 'community.' + action, id);
    });
    res.sendStatus(204);
  }));
}
module.exports = { checkExample, fingerprint, mountCommunity, mountModeration };
