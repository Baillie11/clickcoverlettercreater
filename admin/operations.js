const { rows } = require('./db');
const { wrap } = require('./security');
const { testMode } = require('../agency/billing');
const { enabled: simulationEnabled } = require('../preparation/adapters');
const { todayInBrisbane } = require('../jobs/matching');

async function record(pool, metrics) {
  const entries = Object.entries(metrics).filter(([, amount]) => Number.isSafeInteger(amount) && amount > 0);
  if (!pool || !entries.length) return;
  const day = todayInBrisbane();
  try {
    await pool.execute('INSERT INTO vp_operations_daily (day,metric,amount) VALUES ' + entries.map(() => '(?,?,?)').join(',') +
      ' ON DUPLICATE KEY UPDATE amount=amount+VALUES(amount)', entries.flatMap(([name,amount]) => [day,name,amount]));
  } catch (error) {
    if (error.code !== 'ER_NO_SUCH_TABLE') console.error('Operations counter unavailable', error.code || 'internal');
  }
}

function trackAI(client, getPool) {
  if (!client) return client;
  const completions = client.chat.completions;
  const create = completions.create.bind(completions);
  completions.create = async (body, options) => {
    try {
      const result = await create(body, options);
      await record(getPool(), { aiSucceeded: 1, aiInputTokens: result.usage?.prompt_tokens,
        aiOutputTokens: result.usage?.completion_tokens, aiUsageMissing: result.usage ? 0 : 1 });
      return result;
    } catch (error) {
      await record(getPool(), { aiFailed: 1 });
      throw error;
    }
  };
  return client;
}

function estimate(metrics, env = process.env) {
  const read = key => typeof env[key] === 'string' && /^\d+(?:\.\d+)?$/.test(env[key]) ? Number(env[key]) : NaN;
  const input = read('VP_AI_INPUT_AUD_PER_MILLION');
  const output = read('VP_AI_OUTPUT_AUD_PER_MILLION');
  if (!Number.isFinite(input) || !Number.isFinite(output) || metrics.aiUsageMissing) return null;
  return ((metrics.aiInputTokens || 0) * input + (metrics.aiOutputTokens || 0) * output) / 1000000;
}

function mountOperations(router, pool, auth) {
  router.get('/api/operations', auth.permit('super','administrator','analyst'), wrap(async (_req,res) => {
    const [counts] = await rows(pool, `SELECT
      (SELECT COUNT(*) FROM vp_organisations) AS organisations,
      (SELECT COUNT(*) FROM vp_org_units) AS units,
      (SELECT COUNT(*) FROM vp_org_members WHERE active=1 AND role='client') AS clientMemberships,
      (SELECT COUNT(*) FROM vp_org_members WHERE active=1 AND role<>'client') AS staffMemberships,
      (SELECT COUNT(*) FROM vp_agency_licences WHERE status='active' AND period_ends>UTC_TIMESTAMP()) AS activeTestLicences,
      (SELECT COUNT(*) FROM vp_subscriptions WHERE status='active') AS activeIndividualSubscriptions,
      (SELECT COUNT(*) FROM vp_job_vacancies) AS vacancies,
      (SELECT COUNT(*) FROM vp_preparation_packages p WHERE EXISTS(SELECT 1 FROM vp_preparation_versions v WHERE v.package_id=p.id)) AS preparedPackages,
      (SELECT COUNT(*) FROM vp_preparation_versions WHERE kind='resume' AND origin='generated') AS generatedResumes,
      (SELECT COUNT(*) FROM vp_preparation_versions WHERE kind='coverLetter' AND origin='generated') AS generatedCoverLetters,
      (SELECT COUNT(*) FROM vp_community_examples WHERE status='approved') AS publishedGuides,
      (SELECT COUNT(*) FROM vp_manual_submissions WHERE status='submitted') AS manualConfirmations,
      (SELECT COUNT(*) FROM vp_manual_submissions WHERE status='queued') AS manualQueue,
      (SELECT COUNT(*) FROM vp_simulated_submissions) AS simulatedAttempts,
      (SELECT COUNT(*) FROM vp_simulated_submissions WHERE status='verified') AS verifiedSimulations,
      (SELECT COUNT(*) FROM vp_simulated_submissions WHERE status='uncertain') AS uncertainSimulations,
      (SELECT COUNT(*) FROM vp_simulated_submissions WHERE status='rejected') AS rejectedSimulations,
      (SELECT COUNT(*) FROM vp_agency_feedback_test WHERE status='accepted') AS simulatedFeedbackDeliveries`);
    const daily = Object.fromEntries((await rows(pool, 'SELECT metric,amount FROM vp_operations_daily WHERE day=?',
      [todayInBrisbane()])).map(row => [row.metric, Number(row.amount)]));
    const totals = Object.fromEntries(Object.entries(counts).map(([key,value]) => [key, Number(value)]));
    const settled = totals.verifiedSimulations + totals.rejectedSimulations;
    res.json({ totals, daily, day: todayInBrisbane(), estimatedAICostAud: estimate(daily),
      verifiedSimulationRate: settled ? totals.verifiedSimulations / settled : null,
      integrations: { agencyTestMode: testMode(), submissionSimulator: simulationEnabled(process.env),
        clickSurveyDeliveryConfigured: process.env.CLICKSURVEY_ENABLED === 'true',
        clickSurveyCompletionConfigured: process.env.CLICKSURVEY_WEBHOOK_ENABLED === 'true',
        clickSurveyTestWebhookReady: testMode() && (process.env.CLICKSURVEY_TEST_WEBHOOK_SECRET || '').length >= 32
      } });
  }));
}

module.exports = { record, trackAI, estimate, mountOperations };
