(() => {
  const status = document.getElementById('status');
  const list = document.getElementById('organisations');
  let csrf;
  function node(tag, text) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    return element;
  }
  async function request(path, body, method = body ? 'POST' : 'GET') {
    const response = await fetch('/dashboard/api' + path, {
      method, headers: method !== 'GET' ? { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf } : {},
      body: body ? JSON.stringify(body) : undefined
    });
    if (response.status === 204) return;
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(result.error || 'Agency administration request failed.');
    return result;
  }
  async function load() {
    const { organisations } = await request('/agencies');
    list.replaceChildren();
    for (const organisation of organisations) {
      const card = node('article');
      const form = node('form');
      const label = node('label', 'Additional administrator email');
      const email = node('input');
      email.type = 'email';
      email.required = true;
      label.append(email);
      form.append(label, node('button', 'Invite administrator'));
      form.addEventListener('submit', async event => {
        event.preventDefault();
        try {
          await request('/agencies/' + organisation.id + '/invite-admin', { email: email.value });
          form.reset();
          status.textContent = 'Administrator invitation created.';
        } catch (error) { status.textContent = error.message; }
      });
      const roster = node('div');
      const show = node('button', 'Show administrators');
      show.type = 'button';
      show.addEventListener('click', async () => {
        try {
          const route = '/agencies/' + organisation.id + '/administrators';
          const { administrators } = await request(route);
          roster.replaceChildren();
          if (!administrators.length) roster.append(node('p', 'No active administrators.'));
          for (const administrator of administrators) {
            const line = node('p', administrator.username + ' ');
            const revoke = node('button', 'Revoke administrator');
            revoke.type = 'button';
            revoke.disabled = administrators.length < 2;
            revoke.addEventListener('click', async () => {
              if (!confirm('Revoke this administrator’s access to the organisation?')) return;
              try {
                await request(route + '/' + encodeURIComponent(administrator.userId), undefined, 'DELETE');
                await load();
                status.textContent = 'Organisation administrator revoked.';
              } catch (error) { status.textContent = error.message; }
            });
            line.append(revoke);
            roster.append(line);
          }
        } catch (error) { status.textContent = error.message; }
      });
      card.append(node('h2', organisation.name), node('p', organisation.members + ' active members'), form, show, roster);
      list.append(card);
    }
  }
  document.getElementById('create').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      await request('/agencies', Object.fromEntries(new FormData(form)));
      form.reset();
      await load();
      status.textContent = 'Organisation and administrator invitation created.';
    } catch (error) { status.textContent = error.message; }
  });
  (async () => {
    try { ({ csrf } = await request('/session')); await load(); }
    catch (error) { status.textContent = error.message; }
  })();
})();
