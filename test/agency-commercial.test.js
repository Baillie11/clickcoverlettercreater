const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHmac } = require('node:crypto');
const { testMode, planInput } = require('../agency/billing');
const { estimate, trackAI } = require('../admin/operations');
const { verifyWebhook } = require('../admin/clicksurvey');

test('agency billing requires explicit local test configuration and validates limits', () => {
  const env={VP_AGENCY_TEST_MODE:'true',NODE_ENV:'development',HOST:'127.0.0.1',MYSQL_HOST:'127.0.0.1',MYSQL_DATABASE:'vitaepro_test'};
  assert.equal(testMode(env),true);
  assert.equal(testMode({...env,NODE_ENV:'production'}),false);
  assert.equal(testMode({...env,MYSQL_DATABASE:'vitaepro'}),false);
  assert.equal(testMode({...env,MYSQL_HOST:'external.example'}),false);
  assert.throws(()=>planInput({name:'Starter',priceCents:4900,enabled:true,limits:{units:-1}}),/limit/);
  assert.equal(planInput({name:'Starter',priceCents:4900,enabled:true,
    limits:{units:1,staff:5,clients:50,summaryReads:0,sharedSummaries:false}}).priceCents,4900);
});

test('ClickSurvey signature binds the exact payload and rejects expired timestamps', () => {
  const secret='fixture-only-secret-'.repeat(2);
  const ts='1700000000';
  const now=Number(ts)*1000;
  const raw=Buffer.from('{"eventId":"fixture"}');
  const signature='sha256='+createHmac('sha256',secret).update(ts+'.').update(raw).digest('hex');
  assert.equal(verifyWebhook(raw,ts,signature,now,secret),true);
  assert.equal(verifyWebhook(Buffer.from('{}'),ts,signature,now,secret),false);
  assert.equal(verifyWebhook(raw,ts,signature,now+301000,secret),false);
});

test('AI tracking collects token totals without recording content and estimates only with explicit rates', async () => {
  let parameters;
  const db={execute:async (_sql,values)=>{parameters=values;}};
  const client={chat:{completions:{create:async ()=>({usage:{prompt_tokens:100,completion_tokens:200}})}}};
  await trackAI(client,()=>db).chat.completions.create({messages:[{content:'never recorded'}]});
  assert.equal(parameters.includes('never recorded'),false);
  assert.equal(parameters.includes('aiOutputTokens'),true);
  assert.equal(estimate({aiInputTokens:100},{}),null);
  const env={VP_AI_INPUT_AUD_PER_MILLION:'2',VP_AI_OUTPUT_AUD_PER_MILLION:'4'};
  assert.equal(estimate({aiInputTokens:100,aiOutputTokens:200},env),0.001);
  assert.equal(estimate({aiUsageMissing:1},env),null);
});
