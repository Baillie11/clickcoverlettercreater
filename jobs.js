(() => {
  const id = value => document.getElementById(value);
  const settingsForm = id('settings');
  const filter = id('filter');
  const token = localStorage.getItem('authToken');
  let revision = 0;
  let offset = 0;
  let requestId = 0;

  const headings = {
    discover: 'Show jobs at (%)', prepare: 'Preparation threshold (%)', submit: 'Submission threshold (%)'
  };
  const constraints = {
    locations: ['Allowed locations', 'list'], employmentTypes: ['Allowed employment types', 'list'],
    industries: ['Required industries', 'list'], excludedIndustries: ['Excluded industries', 'list'],
    excludedEmployers: ['Excluded employers', 'list'], allowedShifts: ['Allowed shifts', 'list'],
    excludedShifts: ['Excluded shifts', 'list'], confirmedGaps: ['Requirements you know you cannot meet', 'list'],
    minimumSalaryAudAnnual: ['Minimum annual AUD salary', 'number'],
    minimumHours: ['Minimum weekly hours', 'number', 168], maximumHours: ['Maximum weekly hours', 'number', 168],
    maximumTravelKm: ['Maximum travel (km)', 'number', 40000], earliestStart: ['Earliest available start', 'date'],
    workArrangements: ['Allowed work arrangements (onsite; hybrid; remote)', 'list']
  };
  const identity = {
    title: ['Job title', 'text', 180, true], employer: ['Employer', 'text', 180],
    location: ['Location', 'text', 180], industry: ['Industry', 'text', 120],
    employmentType: ['Employment type', 'text', 80], sourceLabel: ['Source name', 'text', 80],
    originalUrl: ['Original advertisement URL', 'url', 2048, true],
    reference: ['Employer vacancy reference', 'text', 160]
  };
  const requirements = {
    essential: ['Essential requirements', 'lines'], desirable: ['Desirable requirements', 'lines'],
    qualifications: ['Required qualifications', 'lines'], skills: ['Skills', 'lines'], experience: ['Experience', 'lines']
  };
  const workDetails = {
    applicationUrl: ['Application URL', 'url', 2048], applicationMethod: ['Application method', 'method'],
    published: ['Publication date', 'date'], closing: ['Closing date', 'date'],
    requiredStart: ['Required start', 'date'], salaryMinAudAnnual: ['Minimum annual AUD pay', 'number'],
    salaryMaxAudAnnual: ['Maximum annual AUD pay', 'number'],
    hoursPerWeek: ['Hours per week', 'number', 168], travelKm: ['Travel distance (km), if known', 'number', 40000],
    shifts: ['Shifts (separate with semicolons)', 'list'], workArrangement: ['Work arrangement', 'arrangement'],
    employerContact: ['Employer contact for applications', 'text', 240]
  };

  function node(tag, text) {
    const result = document.createElement(tag);
    if (text !== undefined) result.textContent = text;
    return result;
  }
  function controls(container, definitions) {
    for (const [name, [label, type, maximum, required]] of Object.entries(definitions)) {
      const wrapper = node('label', label);
      const selectOptions = {
        method: [['', 'External link'], ['email', 'Email'], ['other', 'Other']],
        arrangement: [['', 'Unknown'], ['onsite', 'On-site'], ['hybrid', 'Hybrid'], ['remote', 'Remote']]
      };
      const options = selectOptions[type];
      const control = node(options ? 'select' : type === 'lines' ? 'textarea' : 'input');
      control.name = name;
      control.required = Boolean(required);
      if (options) {
        for (const [value, title] of options) control.add(new Option(title, value));
      } else if (type === 'lines') {
        control.rows = 3;
        control.maxLength = 4000;
      } else {
        control.type = type === 'list' ? 'text' : type;
        if (type === 'number') {
          control.min = 0;
          control.max = maximum ?? 1000000000;
          control.step = maximum === 100 ? '1' : 'any';
        } else if (type !== 'date') control.maxLength = maximum ?? 2000;
      }
      wrapper.append(control);
      id(container).append(wrapper);
    }
  }
  controls('thresholds', Object.fromEntries(Object.entries(headings).map(([key, label]) => [key, [label, 'number', 100, true]])));
  controls('constraints', constraints);
  controls('identity', identity);
  controls('requirements', requirements);
  controls('work-details', workDetails);

  async function request(path, method = 'GET', data) {
    const response = await fetch('/api/jobs' + path, {
      method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: data === undefined ? undefined : JSON.stringify(data)
    });
    const body = await response.json().catch(() => ({}));
    if (response.status === 401) id('sign-in').hidden = false;
    if (!response.ok) throw new Error(body.error || 'Job discovery request failed.');
    return body;
  }
  function values(form, definitions) {
    return Object.fromEntries(Object.entries(definitions).map(([key, [, type]]) => {
      const value = form.elements.namedItem(key).value.trim();
      if (type === 'number') return [key, value ? Number(value) : null];
      if (type === 'list' || type === 'lines') return [key, value.split(type === 'lines' ? /\n/ : /[;\n]/).map(item => item.trim()).filter(Boolean)];
      return [key, value];
    }));
  }
  function showSettings({ settings, revision: savedRevision, profileSaved }) {
    revision = savedRevision;
    const fields = { mode: settings.mode, ...settings.thresholds, ...settings.constraints };
    for (const [key, value] of Object.entries(fields)) {
      settingsForm.elements.namedItem(key).value = Array.isArray(value) ? value.join('; ') : value ?? '';
    }
    if (profileSaved !== undefined) id('profile-note').hidden = profileSaved;
  }
  async function formAction(form, statusId, work) {
    const submit = form.querySelector('button:not([type=button])');
    const status = id(statusId);
    submit.disabled = true;
    status.textContent = '';
    try { await work(status); } catch (error) { status.textContent = error.message; }
    finally { submit.disabled = false; }
  }

  settingsForm.addEventListener('submit', event => {
    event.preventDefault();
    formAction(settingsForm, 'settings-status', async status => {
      const thresholds = Object.fromEntries(Object.keys(headings).map(key => [key, settingsForm.elements.namedItem(key).valueAsNumber]));
      const saved = await request('/settings', 'PUT', { revision, settings: {
        mode: settingsForm.elements.mode.value, thresholds, constraints: values(settingsForm, constraints)
      } });
      showSettings(saved);
      status.textContent = 'Discovery settings saved.';
      offset = 0;
      await loadJobs();
    });
  });
  id('reload-settings').addEventListener('click', async () => {
    try {
      showSettings(await request('/settings'));
      id('settings-status').textContent = 'Saved settings reloaded.';
    } catch (error) { id('settings-status').textContent = error.message; }
  });
  id('manual').addEventListener('submit', event => {
    event.preventDefault();
    const form = event.currentTarget;
    formAction(form, 'manual-status', async status => {
      const data = { ...values(form, identity), ...values(form, requirements), ...values(form, workDetails), description: form.elements.description.value };
      const result = await request('/providers/manual/import', 'POST', data);
      form.reset();
      status.textContent = importMessage(result);
      filter.elements.view.value = 'all';
      filter.elements.q.value = '';
      offset = 0;
      await loadJobs();
    });
  });
  function importMessage(result) {
    return result.created + ' new, ' + result.linked + ' linked to existing vacancies, ' +
      result.updated + ' updated, ' + result.unchanged + ' unchanged.';
  }

  function link(label, url) {
    const anchor = node('a', label);
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    return anchor;
  }
  const states = {
    strong: 'Strong match', partial: 'Partial match', unknown: 'Missing or unconfirmed',
    conflict: 'Confirmed conflict', pass: 'Meets requirement'
  };
  const thresholdLabels = { discover: 'Discovery', prepare: 'Preparation', submit: 'Submission' };
  function jobCard(job) {
    const a = job.advertisement;
    const m = job.match;
    const card = node('article');
    card.append(node('h3', a.title), node('p', [a.employer, a.location, a.employmentType, a.workArrangement].filter(Boolean).join(' · ')));
    if (a.closing) card.append(node('p', 'Closes ' + a.closing));
    const disposition = m.closed ? 'Closed' : m.excluded ? 'Excluded by a mandatory requirement' :
      m.verificationRequired ? 'Verification required' : 'Evidence checks passed';
    card.append(node('p', m.score + '% suitability · ' + disposition));

    const explanation = node('details');
    explanation.append(node('summary', 'Why this score?'),
      node('p', m.scoreBasis.earned + ' of ' + m.scoreBasis.available + ' weighted points on the criteria evaluated.'));
    if (!m.modeMatches) explanation.append(node('p', 'Outside your current discovery mode.'));
    if (m.alternateVerification) explanation.append(node('p', 'Another source has incomplete requirements or eligibility details.'));
    const thresholds = node('ul');
    for (const [key, info] of Object.entries(m.thresholds)) {
      const outcome = !info.met ? 'score below threshold' : info.eligible ? 'checks passed' : 'score met, checks pending or failed';
      thresholds.append(node('li', thresholdLabels[key] + ' ' + info.threshold + '% · ' + outcome));
    }
    explanation.append(thresholds, node('p', 'Use these checks to review the vacancy before drafting and follow the advertised pathway to apply.'));
    if (m.hard.length) {
      explanation.append(node('h4', 'Mandatory checks'));
      const list = node('ul');
      for (const item of m.hard) list.append(node('li', item.name + ' · ' + states[item.state] + ' · ' + item.detail));
      explanation.append(list);
    }
    for (const criterion of m.criteria) {
      if (!criterion.items.length) continue;
      explanation.append(node('h4', criterion.name + ' · weight ' + criterion.weight));
      const evidence = node('ul');
      for (const item of criterion.items) evidence.append(node('li', item.requirement + ' · ' + states[item.state]));
      explanation.append(evidence);
    }
    if (m.requirementsMissing) explanation.append(node('p', 'The advertisement has no structured essential requirements or qualifications to verify.'));
    card.append(explanation);

    const pathways = node('details');
    pathways.append(node('summary', job.pathways.length + (job.pathways.length === 1 ? ' application pathway' : ' application pathways')));
    for (const source of job.pathways) {
      const row = node('p', source.source + ' · ' + (source.method === 'external-link' ? 'External application' : source.method) + ' ');
      row.className = 'pathway';
      row.append(link('Original advertisement', source.originalUrl));
      if (source.applicationUrl !== source.originalUrl) row.append(link('Application page', source.applicationUrl));
      if (source.contact) row.append(node('span', source.contact));
      pathways.append(row);
    }
    card.append(pathways);
    const prepare = node('a', 'Prepare application');
    prepare.href = '/prepare.html?vacancy=' + encodeURIComponent(job.id);
    card.append(prepare);
    if (a.description) {
      const description = node('details');
      const content = node('p', a.description);
      content.className = 'description';
      description.append(node('summary', 'Advertisement description'), content);
      card.append(description);
    }
    return card;
  }

  async function loadJobs() {
    const sequence = ++requestId;
    const status = id('results-status');
    status.textContent = 'Loading vacancies…';
    try {
      const query = new URLSearchParams({ ...Object.fromEntries(new FormData(filter)), offset });
      const { jobs, total, more } = await request('?' + query);
      if (sequence !== requestId) return;
      id('results').replaceChildren(...jobs.map(jobCard));
      status.textContent = total ? total + (total === 1 ? ' vacancy' : ' vacancies') : 'No vacancies match this view.';
      id('previous').hidden = offset === 0;
      id('next').hidden = !more;
    } catch (error) {
      if (sequence === requestId) status.textContent = error.message;
    }
  }
  filter.addEventListener('submit', event => { event.preventDefault(); offset = 0; loadJobs(); });
  id('previous').addEventListener('click', () => { offset = Math.max(0, offset - 12); loadJobs(); });
  id('next').addEventListener('click', () => { offset += 12; loadJobs(); });
  id('sync-feed').addEventListener('click', async event => {
    const button = event.currentTarget;
    const status = id('provider-status');
    button.disabled = true;
    try {
      status.textContent = importMessage(await request('/providers/approved-feed/import', 'POST'));
      filter.elements.view.value = 'all';
      filter.elements.q.value = '';
      offset = 0;
      await loadJobs();
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  });

  window.addEventListener('storage', event => {
    if (event.key === 'authToken' && event.newValue !== token) location.reload();
  });
  (async () => {
    const status = id('status');
    if (!token) {
      status.textContent = 'Sign in to view your vacancies.';
      id('sign-in').hidden = false;
      return;
    }
    try {
      const [saved, providerList] = await Promise.all([request('/settings'), request('/providers')]);
      showSettings(saved);
      id('providers').replaceChildren(...providerList.providers.map(provider =>
        node('li', provider.label + (provider.id === 'manual' ? ' · Available' :
          provider.available ? ' · Configured' : ' · Requires an approved export'))));
      id('sync-feed').hidden = !providerList.providers.some(provider => provider.id === 'approved-feed' && provider.available);
      id('workspace').hidden = false;
      status.textContent = '';
      await loadJobs();
    } catch (error) { status.textContent = error.message; }
  })();
})();
