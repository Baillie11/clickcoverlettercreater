const { bad, text } = require('./listing');
const { createProviders } = require('./providers');
const { settingsFrom } = require('./matching');
const { ingest, findJobs, parseJson } = require('./store');

function mountJobs(app, { getPool, authenticate, feedFile }) {
  const providers = createProviders(feedFile);
  const route = '/api/jobs';
  const owner = handler => async (req, res, next) => {
    try {
      const userId = (await authenticate(req))?.user?.id;
      if (!userId) return res.status(401).json({ error: 'Sign in to access job discovery.' });
      const pool = getPool();
      if (!pool) return res.status(503).json({ error: 'Job discovery storage is unavailable.' });
      await handler(req, res, pool, userId);
    } catch (error) {
      if (error.code === 'ER_NO_SUCH_TABLE') return res.status(503).json({ error: 'Job discovery storage is unavailable.' });
      next(error);
    }
  };

  async function config(pool, userId) {
    const [[saved]] = await pool.execute(`SELECT profile.profile, preferences.settings, preferences.revision
      FROM (SELECT ? AS user_id) AS candidate
      LEFT JOIN vp_career_profiles AS profile ON profile.user_id = candidate.user_id
      LEFT JOIN vp_job_preferences AS preferences ON preferences.user_id = candidate.user_id`, [userId]);
    const profile = saved.profile ? parseJson(saved.profile) : {};
    return {
      profile,
      profileSaved: saved.profile !== null,
      settings: settingsFrom(saved.settings ? parseJson(saved.settings) : {}, profile.preferences?.discoveryMode),
      revision: saved.revision || 0
    };
  }
  app.get(route + '/providers', owner(async (_req, res) => {
    res.json({ providers: providers.describe() });
  }));
  app.post(route + '/providers/:id/import', owner(async (req, res, pool, userId) => {
    const listings = await providers.discover(req.params.id, req.body);
    res.json(await ingest(pool, userId, listings));
  }));
  app.get(route + '/settings', owner(async (_req, res, pool, userId) => {
    const { settings, profileSaved, revision } = await config(pool, userId);
    res.json({ settings, profileSaved, revision });
  }));
  app.put(route + '/settings', owner(async (req, res, pool, userId) => {
    const { revision, settings } = req.body || {};
    if (!Number.isInteger(revision) || revision < 0 || revision >= 4294967295) throw bad('A valid settings revision is required.');
    const value = settingsFrom(settings);
    let result;
    try {
      [result] = revision === 0 ?
        await pool.execute('INSERT INTO vp_job_preferences (user_id,settings) VALUES (?,?)', [userId, JSON.stringify(value)]) :
        await pool.execute('UPDATE vp_job_preferences SET settings=?,revision=revision+1 WHERE user_id=? AND revision=?', [JSON.stringify(value), userId, revision]);
    } catch (error) {
      if (error.code !== 'ER_DUP_ENTRY') throw error;
    }
    if (!result?.affectedRows) throw bad('Job settings changed elsewhere. Reload before saving again.', 409);
    res.json({ settings: value, revision: revision + 1 });
  }));
  app.get(route, owner(async (req, res, pool, userId) => {
    const view = req.query.view || 'discovered';
    const offset = Number(req.query.offset || 0);
    const query = text(req.query.q, 'Search', 150);
    if (!['discovered', 'all'].includes(view) || !Number.isSafeInteger(offset) || offset < 0) throw bad('Invalid vacancy filter.');
    const { profile, settings } = await config(pool, userId);
    res.json(await findJobs(pool, userId, profile, settings, view, offset, query));
  }));
}

module.exports = { mountJobs };
