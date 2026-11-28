(() => {
  const status = document.getElementById('status');
  const queue = document.getElementById('queue');
  let csrf;

  function node(tag, text) {
    const element = document.createElement(tag);
    element.textContent = text;
    return element;
  }
  async function request(path, body) {
    const response = await fetch('/dashboard/api' + path, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf } : {},
      body: body ? JSON.stringify(body) : undefined
    });
    if (response.status === 401) {
      location.assign('/dashboard/login');
      throw new Error('Administrator sign-in required.');
    }
    if (response.status === 204) return;
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Moderation request failed.');
    return payload;
  }

  function card(example) {
    const article = document.createElement('article');
    article.append(node('h2', example.title), node('p', [example.status, example.category, example.industry, ...example.tags].filter(Boolean).join(' · ')),
      node('pre', example.body));
    if (example.reportCount) {
      article.append(node('p', example.reportCount + ' open reports · ' + example.reasons.join(', ')));
    }
    function action(label, decision, reviewed) {
      const button = node('button', label);
      button.type = 'button';
      button.addEventListener('click', async () => {
        button.disabled = true;
        status.textContent = '';
        try {
          await request('/community/' + example.id + '/moderate', { action: decision, reviewed: reviewed?.checked === true });
          await load();
          status.textContent = 'Moderation decision saved.';
        } catch (error) { status.textContent = error.message; }
        finally { button.disabled = false; }
      });
      return button;
    }
    if (example.status === 'pending') {
      const label = node('label', 'I checked this guide for identifying information and personal claims.');
      const reviewed = document.createElement('input');
      reviewed.type = 'checkbox';
      label.prepend(reviewed);
      article.append(label, action('Approve guide', 'approve', reviewed), action('Reject guide', 'reject'));
    } else {
      article.append(action('Remove from community', 'reject'));
      if (example.reportCount) article.append(action('Dismiss reports', 'dismiss-reports'));
    }
    return article;
  }
  async function load() {
    const { examples } = await request('/community');
    queue.replaceChildren(...examples.map(card));
    if (!examples.length) queue.append(node('p', 'No guides to moderate.'));
  }
  async function refresh() {
    try {
      ({ csrf } = await request('/session'));
      await load();
    } catch (error) { status.textContent = error.message; }
  }
  document.getElementById('refresh').addEventListener('click', refresh);
  refresh();
})();
