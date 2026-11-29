const { randomUUID } = require('node:crypto');
const { rows, transaction } = require('./db');
const { wrap } = require('./security');
const { testMode } = require('../agency/billing');
const { uuid } = require('../agency/policy');
const { bad } = require('../jobs/listing');

const triggers = ['agency_onboarding', 'agency_support'];
const surveyIds = triggers.map(name => 'test-agency:' + name);
const activeAndConsented = `m.role='client' AND m.active=1 AND s.status='active' AND s.marketing_consent=1
  AND NOT EXISTS(SELECT 1 FROM vp_suppressions p WHERE p.email=u.username)`;
function qualified(trigger) {
  if (!triggers.includes(trigger)) throw bad('Choose an agency feedback trigger.');
  return trigger === 'agency_support' ? ` AND EXISTS(SELECT 1 FROM vp_org_assignments a
    JOIN vp_org_members c ON c.org_id=a.org_id AND c.user_id=a.consultant_id AND c.active=1 AND c.role='consultant' AND c.unit_id=m.unit_id
    WHERE a.org_id=m.org_id AND a.client_id=m.user_id AND a.consent=1)` : '';
}
async function queueFeedback(db, org, trigger) {
  const data = await rows(db, `SELECT m.user_id AS userId FROM vp_org_members m
    JOIN users u ON u.id=m.user_id JOIN vp_customer_state s ON s.user_id=u.id
    WHERE m.org_id=? AND ${activeAndConsented}${qualified(trigger)}
      AND NOT EXISTS(SELECT 1 FROM vp_agency_feedback_test t WHERE t.org_id=m.org_id AND t.user_id=m.user_id AND t.trigger_name=?)
    ORDER BY m.user_id LIMIT 100`, [org, trigger]);
  let queued = 0;
  for (const item of data) {
    const [result] = await db.execute('INSERT IGNORE INTO vp_agency_feedback_test (id,org_id,user_id,trigger_name) VALUES (?,?,?,?)',
      [randomUUID(), org, item.userId, trigger]);
    queued += result.affectedRows;
  }
  return { queued };
}
async function dispatchFeedback(db, org) {
  const [item] = await rows(db, "SELECT id,user_id AS userId,trigger_name AS triggerName FROM vp_agency_feedback_test WHERE org_id=? AND status='queued' ORDER BY created_at,id LIMIT 1 FOR UPDATE", [org]);
  if (!item) return { status: 'idle' };
  const [eligible] = await rows(db, `SELECT m.user_id FROM vp_org_members m
    JOIN users u ON u.id=m.user_id JOIN vp_customer_state s ON s.user_id=u.id
    WHERE m.org_id=? AND m.user_id=? AND ${activeAndConsented}${qualified(item.triggerName)}`, [org, item.userId]);
  const status = eligible ? 'accepted' : 'suppressed';
  await db.execute('UPDATE vp_agency_feedback_test SET status=? WHERE id=?', [status,item.id]);
  return { status };
}

function mountAgencyFeedback(router, pool, auth) {
  const permitted = auth.permit('super');
  router.get('/api/agency-feedback', permitted, wrap(async (_req,res) => res.json({
    testMode: testMode(), triggers,
    webhookReady: testMode() && (process.env.CLICKSURVEY_TEST_WEBHOOK_SECRET || '').length >= 32,
    delivery: await rows(pool, 'SELECT trigger_name AS triggerName,status,COUNT(*) AS total FROM vp_agency_feedback_test GROUP BY trigger_name,status'),
    completions: await rows(pool, 'SELECT survey_id AS surveyId,COUNT(*) AS total,AVG(rating) AS satisfaction FROM vp_survey_completions WHERE survey_id IN (?,?) GROUP BY survey_id', surveyIds)
  })));
  router.post('/api/agency-feedback/:org', permitted, wrap(async (req,res) => {
    if (!testMode()) throw bad('Agency feedback simulation is unavailable.', 503);
    if (!uuid.test(req.params.org) || !['queue','dispatch'].includes(req.body?.action)) throw bad('Select an organisation and feedback action.');
    const output = await transaction(pool, async db => {
      const [org] = await rows(db, 'SELECT id FROM vp_organisations WHERE id=? FOR UPDATE', [req.params.org]);
      if (!org) throw bad('Organisation not found.', 404);
      return req.body.action === 'queue' ? queueFeedback(db, org.id, req.body.trigger) : dispatchFeedback(db, org.id);
    });
    res.json(output);
  }));
}
module.exports = { mountAgencyFeedback, surveyIds };
