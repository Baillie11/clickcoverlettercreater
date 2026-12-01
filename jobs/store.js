const { randomUUID } = require('node:crypto');
const { rows } = require('../admin/db');
const { bad, keys, digest, likelySame } = require('./listing');
const { prepareEvaluation, outcomes, todayInBrisbane } = require('./matching');

const ownerSourceLimit = 1000;

function parseJson(value) {
  return typeof value === 'string' ? JSON.parse(value) : value;
}

async function ingest(pool, userId, listings) {
  const conn = await pool.getConnection();
  const lockName = 'vp_jobs_' + digest([userId]).slice(0, 48);
  let locked = false;
  try {
    const [[lock]] = await conn.execute('SELECT GET_LOCK(?, 5) AS acquired', [lockName]);
    locked = lock.acquired === 1;
    if (!locked) throw bad('Job import is busy. Please retry.', 503);
    await conn.beginTransaction();
    try {
      const [[count]] = await conn.execute('SELECT COUNT(*) AS total FROM vp_job_sources WHERE user_id=?', [userId]);
      let remaining = ownerSourceLimit - count.total;
      const result = { created: 0, linked: 0, updated: 0, unchanged: 0 };
      const today = todayInBrisbane();
      for (const listing of listings) {
        const identity = keys(listing);
        const [[existing]] = await conn.execute('SELECT id,listing FROM vp_job_sources WHERE user_id=? AND source_key=?', [userId, identity.source]);
        if (existing) {
          const prior = parseJson(existing.listing);
          if (Object.entries(listing).every(([name, value]) => JSON.stringify(prior[name]) === JSON.stringify(value))) {
            result.unchanged++;
          } else {
            await conn.execute('UPDATE vp_job_sources SET listing=?,url_key=?,detail_key=? WHERE user_id=? AND id=?',
              [JSON.stringify(listing), identity.url, identity.detail, userId, existing.id]);
            result.updated++;
          }
          continue;
        }
        if (remaining <= 0) throw bad('This account has reached its 1,000-source job library limit.', 409);
        const candidates = await rows(conn, `SELECT vacancy_id,url_key,detail_key,listing,
          DATE_FORMAT(added_at,'%Y-%m-%d') AS added FROM vp_job_sources
          WHERE user_id=? AND (url_key=? OR detail_key=?)`, [userId, identity.url, identity.detail]);
        const exact = new Set(candidates.filter(row => identity.url && row.url_key === identity.url).map(row => row.vacancy_id));
        const fuzzy = new Set(candidates.filter(row => identity.detail && row.detail_key === identity.detail &&
          likelySame(listing, parseJson(row.listing), row.added, today)).map(row => row.vacancy_id));
        const matches = exact.size ? exact : fuzzy;
        let vacancyId = matches.size === 1 ? [...matches][0] : null;
        if (vacancyId) {
          result.linked++;
        } else {
          vacancyId = randomUUID();
          await conn.execute('INSERT INTO vp_job_vacancies (id,user_id) VALUES (?,?)', [vacancyId, userId]);
          result.created++;
        }
        await conn.execute(`INSERT INTO vp_job_sources (id,vacancy_id,user_id,source_key,url_key,detail_key,listing)
          VALUES (?,?,?,?,?,?,?)`, [randomUUID(), vacancyId, userId, identity.source, identity.url, identity.detail, JSON.stringify(listing)]);
        remaining--;
      }
      await conn.commit();
      return result;
    } catch (error) {
      await conn.rollback();
      throw error;
    }
  } finally {
    try {
      if (locked) await conn.execute('SELECT RELEASE_LOCK(?)', [lockName]);
    } finally {
      conn.release();
    }
  }
}

function aggregate(id, listings, profile, settings, today) {
  return aggregateWithEvaluator(id, listings, prepareEvaluation(profile, settings, today), settings.thresholds);
}

function aggregateWithEvaluator(id, listings, evaluate, thresholds) {
  const ranked = listings.map(listing => ({ listing, match: evaluate(listing) }));
  const active = ranked.filter(item => !item.match.closed);
  const relevant = active.length ? active : ranked;
  relevant.sort((a, b) =>
    Number(a.match.excluded) - Number(b.match.excluded) ||
    Number(a.match.verificationRequired) - Number(b.match.verificationRequired) ||
    b.match.score - a.match.score);
  const { listing, match } = relevant[0];
  const conflicting = new Map();
  for (const item of relevant) {
    for (const check of item.match.hard) {
      if (check.state === 'conflict') conflicting.set(check.name, check);
    }
  }
  const otherGap = relevant.some(item => item.match.excluded && !item.match.hard.some(check => check.state === 'conflict'));
  const hard = match.hard.map(check => conflicting.get(check.name) || check);
  if (otherGap && !match.excluded) hard.push({ name: 'Confirmed requirement gap', state: 'conflict', detail: 'Another active application pathway lists a requirement you confirmed you cannot meet.' });
  const result = {
    ...match,
    hard,
    excluded: conflicting.size > 0 || otherGap,
    verificationRequired: relevant.some(item => item.match.verificationRequired),
    alternateVerification: !match.verificationRequired && relevant.some(item => item.match.verificationRequired)
  };
  return {
    id, advertisement: listing,
    pathways: listings.map(item => ({
      provider: item.provider, source: item.sourceLabel, originalUrl: item.originalUrl,
      applicationUrl: item.applicationUrl || item.originalUrl, method: item.applicationMethod,
      contact: item.employerContact, closing: item.closing
    })),
    match: { ...result, thresholds: outcomes(result, thresholds) }
  };
}

async function findJobs(pool, userId, profile, settings, view, offset, query) {
  const sourceRows = await rows(pool, `SELECT vacancy_id,listing FROM vp_job_sources
    WHERE user_id=? ORDER BY updated_at DESC,id`, [userId]);
  const groups = new Map();
  for (const source of sourceRows) {
    const group = groups.get(source.vacancy_id) || [];
    group.push(parseJson(source.listing));
    groups.set(source.vacancy_id, group);
  }
  const evaluate = prepareEvaluation(profile, settings);
  const needle = query.toLowerCase();
  const jobs = [...groups].filter(([, listings]) => !needle || listings.some(listing =>
    [listing.title, listing.employer, listing.location, listing.industry, listing.description].some(value => value.toLowerCase().includes(needle))))
    .map(([id, listings]) => aggregateWithEvaluator(id, listings, evaluate, settings.thresholds))
    .filter(job => view === 'all' || job.match.thresholds.discover.eligible)
    .sort((a, b) => b.match.score - a.match.score);
  return { jobs: jobs.slice(offset, offset + 12), total: jobs.length, more: offset + 12 < jobs.length };
}

module.exports = { ingest, findJobs, aggregate, parseJson };
