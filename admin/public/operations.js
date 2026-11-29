(() => {
  const byId = id => document.getElementById(id);
  const status = byId('status');
  let csrf;
  let superRole = false;
  let busy = false;
  const dollars = new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD',maximumFractionDigits:6});
  const labels = {
    organisations: 'Organisations', units: 'Locations and groups', clientMemberships: 'Active client memberships',
    staffMemberships: 'Active staff memberships', activeTestLicences: 'Active test agency licences',
    activeIndividualSubscriptions: 'Active individual subscriptions', vacancies: 'Imported vacancies',
    preparedPackages: 'Prepared packages', generatedResumes: 'Generated résumés', generatedCoverLetters: 'Generated cover letters',
    publishedGuides: 'Published community guides', manualConfirmations: 'Manual confirmations', manualQueue: 'Awaiting manual submission',
    simulatedAttempts: 'Simulated submission attempts', verifiedSimulations: 'Verified simulations',
    uncertainSimulations: 'Uncertain simulations', rejectedSimulations: 'Rejected simulations', simulatedFeedbackDeliveries: 'Simulated feedback deliveries',
    aiSucceeded: 'Successful AI calls', aiFailed: 'Failed AI calls', aiInputTokens: 'Input tokens', aiOutputTokens: 'Output tokens',
    aiUsageMissing: 'AI calls missing usage', preparationFailures: 'Preparation server failures',
    agencyTestMode: 'Agency test mode', submissionSimulator: 'Submission simulator',
    clickSurveyDeliveryConfigured: 'Live ClickSurvey delivery flag', clickSurveyCompletionConfigured: 'Live ClickSurvey completion flag',
    clickSurveyTestWebhookReady: 'Signed test callback configured',
    unitsLimit: 'Location or group limit', staff: 'Staff seats', clients: 'Client seats', summaryReads: 'Monthly shared summary reads'
  };
  function node(tag, value) {
    const element = document.createElement(tag);
    if (value !== undefined) element.textContent = value;
    return element;
  }
  function describe(container, values) {
    container.replaceChildren();
    for (const [key, value] of Object.entries(values)) {
      container.append(node('dt', labels[key] || key), node('dd', typeof value === 'boolean' ? (value ? 'Enabled' : 'Disabled') : String(value)));
    }
  }
  async function request(path, method = 'GET', body) {
    const response = await fetch('/dashboard/api' + path, { method,
      headers: method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (response.status === 204) return;
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(data.error || 'Operations request failed.');
    return data;
  }
  function field(name, label, value, type) {
    const wrapper = node('label', label);
    const input = node('input');
    input.name = name;
    input.type = type;
    if (type === 'checkbox') input.checked = value;
    else { input.value = value; input.required = true; }
    if (type === 'number') { input.min = 0; input.step = 1; }
    wrapper.append(input);
    return wrapper;
  }
  async function action(work, text) {
    if (busy) return;
    busy = true;
    try { const result = await work(); await load(); status.textContent = typeof text === 'function' ? text(result) : text; }
    catch (error) { status.textContent = error.message; }
    finally { busy = false; }
  }
  function planCard(plan, enabled) {
    const card = node('article');
    const form = node('form');
    card.append(node('h3', plan.name + ' · ' + dollars.format(plan.priceCents / 100) + ' per month'), form);
    form.append(field('name','Plan name',plan.name,'text'),field('priceCents','Monthly price in AUD cents',plan.priceCents,'number'));
    for (const key of ['units','staff','clients','summaryReads'])
      form.append(field(key,key === 'units' ? labels.unitsLimit : labels[key],plan.limits[key],'number'));
    form.append(field('sharedSummaries','Allow shared career summaries',plan.limits.sharedSummaries,'checkbox'),
      field('enabled','Available for new test purchases',plan.enabled,'checkbox'));
    const save = node('button','Save test plan');
    save.disabled = !enabled;
    form.append(save);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const value = key => form.elements.namedItem(key);
      const limits = Object.fromEntries(['units','staff','clients','summaryReads'].map(key => [key, value(key).valueAsNumber]));
      limits.sharedSummaries = value('sharedSummaries').checked;
      action(() => request('/agency-plans/' + plan.id, 'PUT', { name:value('name').value,priceCents:value('priceCents').valueAsNumber,
        enabled:value('enabled').checked,limits,revision:plan.revision }), 'Test plan saved.');
    });
    return card;
  }
  async function load() {
    const report = await request('/operations');
    describe(byId('totals'), { ...report.totals, 'Verified rate among settled simulations': report.verifiedSimulationRate === null ?
      'Unavailable' : new Intl.NumberFormat('en-AU',{style:'percent'}).format(report.verifiedSimulationRate) });
    describe(byId('daily'), { 'Brisbane date': report.day,
      ...Object.fromEntries(['aiSucceeded','aiFailed','aiInputTokens','aiOutputTokens','aiUsageMissing','preparationFailures'].map(key => [key,report.daily[key] || 0])),
      'Estimated AI cost': report.estimatedAICostAud === null ? 'Unavailable' : dollars.format(report.estimatedAICostAud) });
    describe(byId('integrations'), report.integrations);
    if (!superRole) return;
    const [plans, organisations, feedback] = await Promise.all([request('/agency-plans'),request('/agencies'),request('/agency-feedback')]);
    byId('plans').replaceChildren(...plans.plans.map(plan => planCard(plan,plans.testMode)));
    const form = byId('feedback');
    form.elements.org.replaceChildren(new Option('Choose an organisation',''),...organisations.organisations.map(org => new Option(org.name,org.id)));
    for (const control of form.querySelectorAll('button')) control.disabled = !feedback.testMode;
    const messages = [
      ...feedback.delivery.map(row=> node('p', row.triggerName + ' · ' + row.status + ' · ' + row.total)),
      ...feedback.completions.map(row=> node('p', row.surveyId + ' · ' + row.total + ' anonymous completions · average rating ' + (row.satisfaction ?? 'unrated')))
    ];
    byId('feedback-report').replaceChildren(...(messages.length ? messages : [node('p','No simulated survey activity.')]));
    byId('super').hidden = false;
  }
  byId('feedback').addEventListener('submit', event => {
    event.preventDefault();
    const { org,trigger } = Object.fromEntries(new FormData(event.currentTarget));
    const task = event.submitter?.value;
    action(() => request('/agency-feedback/' + org,'POST',{action:task,trigger}),
      result => task === 'queue' ? result.queued + ' test invitations queued.' : 'Simulated delivery result: ' + result.status + '.');
  });
  (async()=>{
    try {
      const session = await request('/session');
      csrf = session.csrf;
      superRole = session.role === 'super';
      await load();
      status.textContent = '';
    } catch (error) { status.textContent = error.message; }
  })();
})();
