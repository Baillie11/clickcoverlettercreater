const { rows } = require('../admin/db');
const { bad, text } = require('../jobs/listing');
const { parseJson } = require('../jobs/store');
const { uuid } = require('./policy');

function testMode(env = process.env) {
  return env.VP_AGENCY_TEST_MODE === 'true' && env.NODE_ENV === 'development' &&
    env.HOST === '127.0.0.1' && env.MYSQL_HOST === '127.0.0.1' &&
    /^vitaepro_(test|restore)(?:_[a-z0-9]+)?$/.test(env.MYSQL_DATABASE || '');
}

function planInput(body = {}) {
  const name = text(body.name, 'Plan name', 100, true);
  if (!Number.isInteger(body.priceCents) || body.priceCents < 0 || body.priceCents > 1000000 ||
      typeof body.enabled !== 'boolean') throw bad('Enter a valid price in AUD cents and availability.');
  const limits = {};
  for (const key of ['units','staff','clients','summaryReads']) {
    const limit = body.limits?.[key];
    if (!Number.isInteger(limit) || limit < 0 || limit > 100000) throw bad('Invalid licence limit: ' + key);
    limits[key] = limit;
  }
  if (typeof body.limits?.sharedSummaries !== 'boolean') throw bad('Choose whether summaries are available.');
  limits.sharedSummaries = body.limits.sharedSummaries;
  return { name, priceCents: body.priceCents, limits, enabled: body.enabled };
}

async function plans(db, activeOnly = false) {
  const list = await rows(db, 'SELECT id,name,price_cents AS priceCents,limits_json AS limits,revision,enabled FROM vp_agency_plans' +
    (activeOnly ? ' WHERE enabled=1' : '') + ' ORDER BY price_cents,id');
  return list.map(plan => ({ ...plan, limits: parseJson(plan.limits), enabled: Boolean(plan.enabled) }));
}

async function licence(db, org) {
  const [record] = await rows(db, `SELECT plan_id AS planId,terms,status,
    DATE_FORMAT(period_ends,'%Y-%m-%dT%H:%i:%sZ') AS periodEnds,period_ends>UTC_TIMESTAMP(3) AS currentPeriod
    FROM vp_agency_licences WHERE org_id=?`, [org]);
  return record && { ...record, terms: parseJson(record.terms), active: record.status === 'active' && Boolean(record.currentPeriod) };
}

async function usage(db, org) {
  const [[counts]] = await db.execute(`SELECT
    (SELECT COUNT(*) FROM vp_org_units WHERE org_id=?) AS units,
    (SELECT COUNT(*) FROM vp_org_members WHERE org_id=? AND active=1 AND role<>'client') AS staff,
    (SELECT COUNT(*) FROM vp_org_members WHERE org_id=? AND active=1 AND role='client') AS clients,
    (SELECT COUNT(*) FROM vp_org_events WHERE org_id=? AND action='client-summary.viewed'
      AND created_at>=DATE_SUB(DATE_FORMAT(DATE_ADD(UTC_TIMESTAMP(),INTERVAL 10 HOUR),'%Y-%m-01 00:00:00'),INTERVAL 10 HOUR)) AS summaryReads`,
    [org, org, org, org]);
  return Object.fromEntries(Object.entries(counts).map(([key,value]) => [key,Number(value)]));
}

async function checkLicence(db, org, item) {
  if (!testMode()) return;
  const current = await licence(db, org);
  if (!current) return;
  if (!current.active) throw bad('The agency test licence needs renewal for this action.', 409);
  if (item === 'summaryReads' && !current.terms.limits.sharedSummaries) throw bad('This test plan does not include shared summaries.', 403);
  const occupied = await usage(db, org);
  if (occupied[item] >= current.terms.limits[item]) throw bad('The agency test licence limit has been reached.', 409);
}

async function billingView(db, org) {
  return {
    testMode: testMode(), plans: await plans(db, true), licence: await licence(db, org) ?? null, usage: await usage(db, org),
    transactions: await rows(db, `SELECT request_id AS requestId,plan_id AS planId,status,amount_cents AS amountCents,
      DATE_FORMAT(created_at,'%Y-%m-%dT%H:%i:%sZ') AS createdAt
      FROM vp_agency_billing_test WHERE org_id=? ORDER BY created_at DESC,request_id LIMIT 30`, [org])
  };
}

async function transactBilling(db, org, body = {}) {
  if (!testMode()) throw bad('Agency test billing is unavailable.', 503);
  if (!uuid.test(body.requestId || '')) throw bad('A valid billing request ID is required.');
  const [existing] = await rows(db, 'SELECT status FROM vp_agency_billing_test WHERE org_id=? AND request_id=?', [org, body.requestId]);
  if (existing) return { ...existing, duplicate: true };
  if (body.action === 'cancel') {
    const [result] = await db.execute("UPDATE vp_agency_licences SET status='cancelled' WHERE org_id=? AND status='active'", [org]);
    if (!result.affectedRows) throw bad('No active test licence to cancel.', 409);
    await db.execute("INSERT INTO vp_agency_billing_test (org_id,request_id,status,amount_cents) VALUES (?,?,'cancelled',0)", [org,body.requestId]);
    return { status: 'cancelled' };
  }
  if (body.action !== 'purchase' || !['succeeded','declined'].includes(body.outcome)) throw bad('Choose a test purchase outcome.');
  const [plan] = await rows(db, 'SELECT id,name,price_cents AS priceCents,limits_json AS limits,revision FROM vp_agency_plans WHERE id=? AND enabled=1', [text(body.planId, 'Plan', 36, true)]);
  if (!plan) throw bad('Plan unavailable.', 404);
  if (body.planRevision !== plan.revision) throw bad('Plan changed. Refresh before confirming.', 409);
  const status = body.outcome;
  await db.execute('INSERT INTO vp_agency_billing_test (org_id,request_id,plan_id,status,amount_cents) VALUES (?,?,?,?,?)',
    [org,body.requestId,plan.id,status,plan.priceCents]);
  if (status === 'succeeded') {
    await db.execute(`INSERT INTO vp_agency_licences (org_id,plan_id,terms,status,period_ends)
      VALUES (?,?,?,'active',DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 MONTH))
      ON DUPLICATE KEY UPDATE plan_id=VALUES(plan_id),terms=VALUES(terms),status='active',period_ends=VALUES(period_ends)`,
      [org,plan.id,JSON.stringify({ ...plan,limits:parseJson(plan.limits) })]);
  }
  return { status };
}
module.exports = { testMode, planInput, plans, checkLicence, billingView, transactBilling };
