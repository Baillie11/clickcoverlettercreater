const { randomUUID } = require('node:crypto');
const { rows, transaction } = require('../admin/db');
const { bad, normal, list } = require('../jobs/listing');
const { parseJson } = require('../jobs/store');
const { todayInBrisbane } = require('../jobs/matching');
const { enabled, adapters, simulator } = require('./adapters');

const fields = `id,vacancy_id AS vacancyId,title,employer,source_label AS sourceLabel,mode,status,receipt,
  DATE_FORMAT(attempted_at,'%Y-%m-%dT%H:%i:%s.000Z') AS attemptedAt,
  DATE_FORMAT(verified_at,'%Y-%m-%dT%H:%i:%s.000Z') AS verifiedAt`;
const providerIds = ['manual', 'approved-feed'];
const defaults = { mode: 'manual', paused: true, consent: false, daily: 2, weekly: 5, providers: [], industries: [], locations: [], excludedEmployers: [] };

function policyFrom(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw bad('Invalid simulation settings.');
  const result = { ...defaults, ...Object.fromEntries(Object.keys(defaults).filter(key => Object.hasOwn(input, key)).map(key => [key, input[key]])) };
  if (!['manual', 'assisted', 'autopilot'].includes(result.mode) || typeof result.paused !== 'boolean' || typeof result.consent !== 'boolean') {
    throw bad('Choose a valid mode, consent and pause setting.');
  }
  if (!Number.isInteger(result.daily) || result.daily < 1 || result.daily > 10 ||
      !Number.isInteger(result.weekly) || result.weekly < result.daily || result.weekly > 30) {
    throw bad('Choose 1–10 per day and up to 30 per week. Weekly cannot be lower than daily.');
  }
  for (const key of ['providers','industries','locations','excludedEmployers']) result[key] = list(result[key], key, 120);
  if (result.providers.some(provider => !providerIds.includes(provider))) throw bad('Choose supported source types.');
  if (result.mode !== 'manual' && !result.consent) throw bad('Explicit simulation consent is required.');
  if (result.mode === 'autopilot' && !result.providers.length) throw bad('Select at least one source type for Autopilot.');
  if (result.mode === 'manual') {
    result.paused = true;
    result.consent = false;
  }
  return result;
}

async function policy(db, userId, lock = false) {
  if (lock) await db.execute('INSERT INTO vp_simulation_settings (user_id,policy) VALUES (?,?) ON DUPLICATE KEY UPDATE user_id=VALUES(user_id)', [userId, JSON.stringify(defaults)]);
  const [row] = await rows(db, 'SELECT policy,revision FROM vp_simulation_settings WHERE user_id=?' + (lock ? ' FOR UPDATE' : ''), [userId]);
  return row ? { policy: policyFrom(parseJson(row.policy)), revision: row.revision } : { policy: defaults, revision: 0 };
}

function monday(day) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.toISOString().slice(0, 10);
}

function inScope(config, ad) {
  const includes = (values, value) => values.some(entry => normal(entry) === normal(value));
  return config.providers.includes(ad.provider) &&
    (!config.industries.length || includes(config.industries, ad.industry)) &&
    (!config.locations.length || includes(config.locations, ad.location)) &&
    !includes(config.excludedEmployers, ad.employer);
}

function mountSimulation(app, route, owner, options) {
  const available = enabled(process.env);
  const root = '/api/submission-simulation';
  app.get(root, owner(async (_req, res, pool, userId) => {
    const config = available ? await policy(pool, userId) : { policy: defaults, revision: 0 };
    const attempts = available ? await rows(pool, `SELECT ${fields} FROM vp_simulated_submissions
      WHERE user_id=? ORDER BY attempted_at DESC,id LIMIT 200`, [userId]) : [];
    res.json({ available, adapters: adapters(available), attempts, ...config });
  }));
  if (!available) return;

  app.put(root + '/settings', owner(async (req, res, pool, userId) => {
    const next = policyFrom(req.body?.policy);
    await transaction(pool, async db => {
      const current = await policy(db, userId, true);
      if (req.body?.revision !== current.revision) throw bad('Settings changed. Reload and try again.', 409);
      await db.execute('UPDATE vp_simulation_settings SET policy=?,revision=revision+1 WHERE user_id=?',
        [JSON.stringify(next), userId]);
    });
    res.sendStatus(204);
  }));

  async function attempt(pool, userId, vacancyId, mode, input = {}) {
    return transaction(pool, async db => {
      const current = (await policy(db, userId, true)).policy;
      if (current.mode !== mode || current.paused || !current.consent) throw bad('This simulation mode is paused or inactive.', 409);
      const [existing] = await rows(db, 'SELECT ' + fields + ' FROM vp_simulated_submissions WHERE user_id=? AND vacancy_id=? FOR UPDATE', [userId, vacancyId]);
      if (existing) return { ...existing, duplicate: true };
      const pkg = await options.packageFor(db, userId, vacancyId, true);
      if (!pkg) throw bad('Prepare and approve the package first.', 409);
      const reviewed = await options.approvedPackage(db, pkg, userId);
      const profile = await options.profileFor(db, userId);
      const job = await options.vacancy(db, userId, vacancyId, profile.profile);
      const ad = job.advertisement;
      if (job.match.closed || job.match.excluded || job.match.verificationRequired) throw bad('Resolve eligibility checks or use the manual pathway.', 409);
      if (mode === 'assisted' && input.manifestHash !== reviewed.hash) throw bad('The reviewed package changed. Reload before simulating.', 409);
      const day = todayInBrisbane();
      if (mode === 'autopilot') {
        if (!job.match.thresholds.submit.eligible || !inScope(current, ad)) throw bad('Vacancy is outside Autopilot settings.', 409);
        const [count] = await rows(db, `SELECT COUNT(*) AS weekly,COALESCE(SUM(attempt_day=?),0) AS daily
          FROM vp_simulated_submissions WHERE user_id=? AND mode='autopilot' AND attempt_day>=?`, [day, userId, monday(day)]);
        if (count.daily >= current.daily || count.weekly >= current.weekly) throw bad('Autopilot simulation limit reached.', 409);
      }
      const id = randomUUID();
      const result = simulator.submit(id, reviewed.hash, mode === 'autopilot' ? 'verified' : input.outcome);
      await db.execute(`INSERT INTO vp_simulated_submissions
        (id,user_id,vacancy_id,manifest_hash,source_label,title,employer,mode,outcome,receipt,attempt_day)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [id, userId, vacancyId, reviewed.hash, ad.sourceLabel, ad.title, ad.employer, mode, result.outcome, result.receipt, day]);
      return { id, status: 'pending', receipt: result.receipt };
    });
  }

  app.post(route + '/simulate', owner(async (req, res, pool, userId, id) => {
    if (req.body?.confirmed !== true) throw bad('Confirm this assisted simulation.');
    res.status(202).json(await attempt(pool, userId, id, 'assisted', req.body));
  }));
  app.post(root + '/:id/verify', owner(async (req, res, pool, userId) => {
    const result = await transaction(pool, async db => {
      const [record] = await rows(db, 'SELECT id,receipt,outcome,status,manifest_hash AS manifestHash FROM vp_simulated_submissions WHERE user_id=? AND id=? FOR UPDATE',
        [userId, req.params.id]);
      if (!record) throw bad('Simulated submission not found.', 404);
      const status = simulator.verify(record);
      if (record.status !== status) await db.execute('UPDATE vp_simulated_submissions SET status=?,verified_at=UTC_TIMESTAMP(3) WHERE id=?', [status, record.id]);
      return { status, receipt: record.receipt };
    });
    res.json(result);
  }));

  async function cycle(pool, userId) {
    const config = (await policy(pool, userId)).policy;
    if (config.mode !== 'autopilot' || config.paused || !config.consent) return { queued: 0, skipped: 0 };
    const candidates = await rows(pool, `SELECT p.vacancy_id AS vacancyId FROM vp_preparation_packages p
      JOIN vp_preparation_review r ON r.package_id=p.id AND r.approved_hash IS NOT NULL
      LEFT JOIN vp_simulated_submissions s ON s.user_id=p.user_id AND s.vacancy_id=p.vacancy_id
      WHERE p.user_id=? AND s.id IS NULL ORDER BY p.created_at DESC,p.id LIMIT 100`, [userId]);
    const result = { queued: 0, skipped: 0 };
    for (const candidate of candidates) {
      try {
        const attemptResult = await attempt(pool, userId, candidate.vacancyId, 'autopilot');
        if (!attemptResult.duplicate) result.queued++;
      } catch (error) {
        if (error.status !== 409) throw error;
        result.skipped++;
        if (/limit reached|paused or inactive/.test(error.message)) break;
      }
    }
    return result;
  }
  app.post(root + '/cycle', owner(async (_req, res, pool, userId) => res.json(await cycle(pool, userId))));
  let running = false;
  const timer = setInterval(async () => {
    const pool = options.getPool();
    if (running || !pool) return;
    running = true;
    try {
      const users = await rows(pool, `SELECT s.user_id AS userId FROM vp_simulation_settings s JOIN users u ON u.id=s.user_id
        WHERE JSON_UNQUOTE(JSON_EXTRACT(s.policy,'$.mode'))='autopilot' AND JSON_UNQUOTE(JSON_EXTRACT(s.policy,'$.paused'))='false'`);
      for (const { userId } of users) await cycle(pool, userId);
    } catch (error) {
      if (error.code !== 'ER_NO_SUCH_TABLE') console.error('Simulation cycle failed', error.code || 'internal');
    } finally { running = false; }
  }, 30000);
  timer.unref();
}

module.exports = { mountSimulation, policyFrom, monday, inScope };
