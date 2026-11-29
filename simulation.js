(() => {
  const byId = id => document.getElementById(id);
  const form = byId('settings');
  const status = byId('status');
  const vacancy = new URLSearchParams(location.search).get('vacancy');
  const token = localStorage.getItem('authToken');
  const root = '/api/submission-simulation';
  const providers = ['manual', 'approved-feed'];
  const names = { pending: 'Awaiting verification', verified: 'Verified simulation', uncertain: 'Verification required', rejected: 'Rejected in simulation' };
  let state;
  let reviewed;
  let busy = false;

  function node(tag, text) {
    const item = document.createElement(tag);
    item.textContent = text;
    return item;
  }
  function button(text, action) {
    const control = node('button', text);
    control.type = 'button';
    control.addEventListener('click', action);
    return control;
  }
  async function request(path, method = 'GET', body) {
    const response = await fetch(path, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body) });
    if (response.status === 401) byId('signin').hidden = false;
    if (response.status === 204) return;
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(result.error || 'Simulation request failed.');
    return result;
  }
  async function action(work, message) {
    if (busy) return;
    busy = true;
    byId('workspace').inert = true;
    try {
      const result = await work();
      await load();
      status.textContent = typeof message === 'function' ? message(result) : message;
    } catch (error) { status.textContent = error.message; }
    finally { byId('workspace').inert = false; busy = false; }
  }
  function field(key) { return form.elements.namedItem(key); }
  function card(attempt) {
    const article = node('article', '');
    article.append(node('h3', attempt.title), node('p', [attempt.employer, attempt.mode, names[attempt.status]].filter(Boolean).join(' · ')),
      node('p', 'Simulation receipt ' + attempt.receipt));
    if (attempt.status === 'pending' || attempt.status === 'uncertain') {
      article.append(button('Verify simulated receipt', () => action(() => request(root + '/' + attempt.id + '/verify', 'POST', {}),
        result => names[result.status] + '.')));
    }
    if (attempt.status === 'rejected' || attempt.status === 'uncertain') {
      article.append(node('p', 'Use the manual queue to continue independently of this simulation.'));
    }
    return article;
  }
  async function load() {
    state = await request(root);
    if (!state.available) {
      status.textContent = 'Submission simulation is disabled in this environment.';
      return;
    }
    const config = state.policy;
    for (const key of ['mode', 'daily', 'weekly']) field(key).value = config[key];
    for (const key of ['consent', 'paused']) field(key).checked = config[key];
    for (const key of ['industries', 'locations', 'excludedEmployers']) field(key).value = config[key].join('; ');
    for (const key of providers) field(key).checked = config.providers.includes(key);
    byId('adapters').replaceChildren(...state.adapters.map(adapter =>
      node('li', adapter.label + ' · ' + (adapter.submit ? 'Simulated handoff and verification' : 'Manual pathway'))));
    byId('pause').disabled = config.paused || config.mode === 'manual';
    byId('run').disabled = config.mode !== 'autopilot' || config.paused;
    byId('documents').replaceChildren(...state.attempts.map(card));
    if (!state.attempts.length) byId('documents').append(node('p', 'No simulated attempts yet.'));
    if (vacancy) {
      const job = await request('/api/preparation/' + encodeURIComponent(vacancy));
      reviewed = job.review;
      byId('vacancy').textContent = job.job.advertisement.title;
    }
    const assisted = byId('assisted');
    assisted.hidden = !reviewed?.approved || config.mode !== 'assisted' || config.paused;
    assisted.elements.confirmed.checked = false;
    byId('workspace').hidden = false;
    status.textContent = '';
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const split = key => field(key).value.split(';').map(item => item.trim()).filter(Boolean);
    const policy = { mode: field('mode').value, paused: field('paused').checked, consent: field('consent').checked,
      daily: field('daily').valueAsNumber, weekly: field('weekly').valueAsNumber,
      providers: providers.filter(key => field(key).checked), industries: split('industries'), locations: split('locations'),
      excludedEmployers: split('excludedEmployers') };
    action(() => request(root + '/settings', 'PUT', { revision: state.revision, policy }), 'Simulation controls saved.');
  });
  byId('pause').addEventListener('click', () => action(() => request(root + '/settings', 'PUT', {
    revision: state.revision, policy: { ...state.policy, paused: true }
  }), 'Simulation paused.'));
  byId('run').addEventListener('click', () => action(() => request(root + '/cycle', 'POST', {}),
    result => result.queued + ' simulated attempts awaiting verification. ' + result.skipped + ' skipped.'));
  byId('refresh').addEventListener('click', () => action(async () => {}, 'Tracker refreshed.'));
  byId('assisted').addEventListener('submit', event => {
    event.preventDefault();
    const fields = event.currentTarget.elements;
    action(() => request('/api/preparation/' + encodeURIComponent(vacancy) + '/simulate', 'POST',
      { confirmed: fields.confirmed.checked, outcome: fields.outcome.value, manifestHash: reviewed.manifestHash }),
    result => names[result.status] + '.');
  });
  window.addEventListener('storage', event => {
    if (event.key === 'authToken' && event.newValue !== token) location.reload();
  });
  if (token) load().catch(error => { status.textContent = error.message; });
  else {
    status.textContent = 'Sign in to use the submission simulator.';
    byId('signin').hidden = false;
  }
})();
