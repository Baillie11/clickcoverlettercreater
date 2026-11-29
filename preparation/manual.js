const { randomUUID } = require('node:crypto');
const { rows, transaction } = require('../admin/db');
const { bad, text } = require('../jobs/listing');
const { todayInBrisbane } = require('../jobs/matching');
const { parseJson } = require('../jobs/store');

const fields = 'id,vacancy_id AS vacancyId,manifest_hash AS manifestHash,pathway,status,history,reference,submitted_at AS submittedAt';
function pathwayFrom(pathways, index) {
  if (!Number.isInteger(index) || !pathways[index]) throw bad('Choose an application pathway from the reviewed vacancy.');
  return pathways[index];
}
function event(history, action) {
  return [...history, { action, at: new Date().toISOString() }];
}
function decode(row) {
  return { ...row, pathway: parseJson(row.pathway), history: parseJson(row.history) };
}
async function find(db, userId, vacancyId, lock = false) {
  const [record] = await rows(db, 'SELECT ' + fields + ' FROM vp_manual_submissions WHERE user_id=? AND vacancy_id=?' +
    (lock ? ' FOR UPDATE' : ''), [userId, vacancyId]);
  return record && decode(record);
}

function mountManual(app, route, owner, { packageFor, approvedPackage }) {
  const endpoint = route + '/manual-submission';
  app.get(endpoint, owner(async (_req, res, pool, userId, id) => {
    res.json({ submission: await find(pool, userId, id) ?? null });
  }));
  app.put(endpoint, owner(async (req, res, pool, userId, id) => {
    await transaction(pool, async db => {
      const pkg = await packageFor(db, userId, id, true);
      if (!pkg) throw bad('Prepare and approve the application package first.', 409);
      const review = await approvedPackage(db, pkg, userId);
      const job = parseJson(pkg.jobSnapshot);
      const choice = pathwayFrom(job.pathways, req.body?.pathway);
      const pathway = { ...choice, title: job.advertisement.title, employer: job.advertisement.employer,
        closing: choice.closing || job.advertisement.closing };
      if (req.body?.applicationUrl !== pathway.applicationUrl || req.body?.manifestHash !== review.hash)
        throw bad('The reviewed package or pathway changed. Reload before queueing.', 409);
      const current = await find(db, userId, id, true);
      if (current?.status === 'submitted') throw bad('This vacancy already has a confirmed submission.', 409);
      if (current?.status === 'queued' && current.manifestHash === review.hash &&
          JSON.stringify(current.pathway) === JSON.stringify(pathway)) return;
      const history = event(current?.history ?? [], 'queued');
      await db.execute(`INSERT INTO vp_manual_submissions (id,user_id,package_id,vacancy_id,manifest_hash,pathway,status,history)
        VALUES (?,?,?,?,?,?,'queued',?) ON DUPLICATE KEY UPDATE manifest_hash=VALUES(manifest_hash),
        pathway=VALUES(pathway),status=VALUES(status),history=VALUES(history)`,
      [randomUUID(), userId, pkg.id, id, review.hash, JSON.stringify(pathway), JSON.stringify(history)]);
    });
    res.sendStatus(204);
  }));
  app.post(endpoint + '/confirm', owner(async (req, res, pool, userId, id) => {
    if (req.body?.confirmed !== true) throw bad('Confirm that you personally submitted the application.');
    const reference = text(req.body?.reference, 'Submission reference', 180);
    await transaction(pool, async db => {
      const pkg = await packageFor(db, userId, id, true);
      if (!pkg) throw bad('Queued application not found.', 404);
      const current = await find(db, userId, id, true);
      if (current?.status === 'submitted') return;
      if (current?.status !== 'queued') throw bad('Queue this application before confirming submission.', 409);
      const review = await approvedPackage(db, pkg, userId);
      if (review.hash !== current.manifestHash || req.body?.manifestHash !== current.manifestHash) {
        throw bad('The approved package changed. Review and queue it again before confirming.', 409);
      }
      const ad = parseJson(pkg.jobSnapshot).advertisement;
      await db.execute(`INSERT INTO applications (id,userId,company,role,status,notes,date,paragraphs,timeSpent,createdAt,updatedAt)
        VALUES (?,?,?,?,'Applied','',?,'[]',0,UTC_TIMESTAMP(),UTC_TIMESTAMP())`,
      [current.id, userId, current.pathway.employer || ad.employer || 'Employer not specified', current.pathway.title || ad.title, todayInBrisbane()]);
      await db.execute("UPDATE vp_manual_submissions SET status='submitted',reference=?,submitted_at=UTC_TIMESTAMP(3),history=? WHERE id=?",
        [reference, JSON.stringify(event(current.history, 'submitted')), current.id]);
    });
    res.sendStatus(204);
  }));
  app.post(endpoint + '/withdraw', owner(async (_req, res, pool, userId, id) => {
    await transaction(pool, async db => {
      const pkg = await packageFor(db, userId, id, true);
      const current = pkg && await find(db, userId, id, true);
      if (current?.status !== 'queued') throw bad('The application is not in the manual queue.', 409);
      await db.execute("UPDATE vp_manual_submissions SET status='withdrawn',history=? WHERE id=?",
        [JSON.stringify(event(current.history, 'withdrawn')), current.id]);
    });
    res.sendStatus(204);
  }));
}

async function listManual(pool, userId) {
  const data = await rows(pool, `SELECT s.id,s.vacancy_id AS vacancyId,s.status,s.pathway,s.history,s.reference,s.manifest_hash AS manifestHash,
    DATE_FORMAT(s.submitted_at,'%Y-%m-%dT%H:%i:%s.000Z') AS submittedAt,p.job_snapshot AS jobSnapshot,a.status AS trackerStatus
    FROM vp_manual_submissions s JOIN vp_preparation_packages p ON p.id=s.package_id AND p.user_id=s.user_id
    LEFT JOIN applications a ON a.id=s.id AND a.userId=s.user_id
    WHERE s.user_id=? ORDER BY s.status='queued' DESC,s.updated_at DESC,s.id LIMIT 200`, [userId]);
  return data.map(({ jobSnapshot, ...row }) => {
    const ad = parseJson(jobSnapshot).advertisement;
    const record = decode(row);
    return { ...record, title: record.pathway.title || ad.title, employer: record.pathway.employer ?? ad.employer, closing: record.pathway.closing || ad.closing };
  });
}

module.exports = { mountManual, listManual, pathwayFrom };
