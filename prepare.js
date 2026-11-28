(() => {
  const id = value => document.getElementById(value);
  const vacancy = new URLSearchParams(location.search).get('vacancy') || '';
  const endpoint = '/api/preparation/' + encodeURIComponent(vacancy);
  const token = localStorage.getItem('authToken');
  const kinds = { resume: 'Résumé', coverLetter: 'Cover letter' };
  const status = id('status');
  let state;
  let busy = false;
  const unsaved = new Set();
  const selected = new Set();

  function node(tag, text) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    return element;
  }
  function button(title, action) {
    const result = node('button', title);
    result.type = 'button';
    result.addEventListener('click', action);
    return result;
  }
  function link(title, href) {
    const result = node('a', title);
    result.href = href;
    return result;
  }
  async function request(path = '', method = 'GET', data, download = false) {
    const response = await fetch(endpoint + path, {
      method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: data === undefined ? undefined : JSON.stringify(data)
    });
    if (response.status === 401) id('sign-in').hidden = false;
    if (response.ok && download) return response.blob();
    if (response.status === 204) return;
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'Application preparation request failed.');
    return body;
  }

  async function action(work, done, permittedEdits = []) {
    if (busy) return;
    if ([...unsaved].some(kind => !permittedEdits.includes(kind)) &&
        !confirm('Continue and discard unsaved document edits?')) return;
    busy = true;
    id('workspace').inert = true;
    status.textContent = 'Working…';
    try {
      await work();
      await load();
      status.textContent = done;
    } catch (error) {
      status.textContent = error.message;
    } finally {
      id('workspace').inert = false;
      busy = false;
    }
  }

  function exportsFor(kind, version) {
    const container = node('div');
    const path = '/documents/' + kind + '/versions/' + version.id + '/export';
    const filename = (kind === 'resume' ? 'resume' : 'cover-letter') + '-v' + version.revision;
    container.append(button('Download editable RTF', async () => {
      try {
        const blob = await request(path + '?format=rtf', 'GET', undefined, true);
        const url = URL.createObjectURL(blob);
        const download = link('', url);
        download.download = filename + '.rtf';
        download.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (error) { status.textContent = error.message; }
    }));
    const print = link('Print or save PDF', '/application-document.html?' + new URLSearchParams({ vacancy, kind, version: version.id }));
    print.className = 'export';
    print.target = '_blank';
    print.rel = 'noopener';
    container.append(print);
    return container;
  }

  function reviewHistory(kind, current) {
    const details = node('details');
    const list = node('div');
    const preview = node('div');
    let offset = 0;
    details.append(node('summary', 'Version history'), list, preview);
    async function more() {
      try {
        const { versions, more: pending } = await request('/documents/' + kind + '/versions?offset=' + offset);
        list.querySelector('.more-versions')?.remove();
        for (const version of versions) {
          const label = 'Version ' + version.revision + (version.approvedAt ? ' · Approved' : ' · Draft');
          list.append(button(label, async () => {
            try {
              const previous = await request('/documents/' + kind + '/versions/' + version.id);
              preview.replaceChildren(node('h4', label), node('pre', previous.content));
              if (previous.approvedAt) preview.append(exportsFor(kind, previous));
              preview.scrollIntoView({ block: 'nearest' });
            } catch (error) { status.textContent = error.message; }
          }));
        }
        offset += versions.length;
        if (pending) {
          const next = button('Older versions', more);
          next.className = 'more-versions';
          list.append(next);
        }
      } catch (error) { status.textContent = error.message; }
    }
    details.addEventListener('toggle', () => {
      if (details.open && !offset && current) more();
    });
    return details;
  }

  function provenanceFor(version) {
    const details = node('details');
    details.append(node('summary', 'Evidence used for the generated draft'));
    const info = version.provenance;
    details.append(node('p', 'Career profile revision ' + info.profileRevision + ' · ' +
      (info.ranking === 'ai-assisted' ? 'AI-assisted evidence ranking' : 'Local evidence ranking')));
    if (version.origin === 'edited') details.append(node('p', 'This version contains your edits. Review edited claims before approval.'));
    const list = node('ul');
    for (const item of info.evidence) list.append(node('li', item.label + ' · ' + item.text));
    if (info.evidence.length) details.append(list);
    return details;
  }

  function documentCard(kind, version) {
    const card = node('article');
    card.append(node('h2', kinds[kind]));
    if (!version) {
      card.append(node('p', 'No draft yet.'));
      return card;
    }
    card.append(node('p', 'Version ' + version.revision + (version.approvedAt ? ' · Approved' : ' · Awaiting approval')));
    if (version.provenance.profileRevision !== state.profileRevision) card.append(node('p', 'This draft uses an earlier career profile revision. Check it against your current profile.'));
    const label = node('label', kinds[kind] + ' text');
    const editor = node('textarea');
    editor.value = version.content;
    editor.rows = 14;
    editor.maxLength = 15000;
    label.append(editor);
    card.append(label);
    const warning = node('p', 'Saving edits creates a new version for review.');
    const edit = button('Save ' + kinds[kind].toLowerCase() + ' edits', () => {
      if (!editor.value.trim()) { status.textContent = 'Enter document text before saving.'; return; }
      action(() => request('/documents/' + kind, 'PUT', { expected: version.id, content: editor.value }),
        'Edits saved. Review the new version before approval.', [kind]);
    });
    edit.disabled = true;
    card.append(warning, edit);
    let approve;
    let check;
    if (version.approvedAt) {
      card.append(exportsFor(kind, version));
    } else {
      const consent = node('label', 'I reviewed this ' + kinds[kind].toLowerCase() + ' and confirm it accurately represents my experience.');
      consent.className = 'checkbox';
      check = node('input');
      check.type = 'checkbox';
      consent.prepend(check);
      approve = button('Approve ' + kinds[kind].toLowerCase(), () =>
        action(() => request('/documents/' + kind + '/approve', 'POST', { expected: version.id, verified: check.checked }),
          kinds[kind] + ' approved.'));
      approve.disabled = true;
      check.addEventListener('change', () => { approve.disabled = !check.checked || unsaved.has(kind); });
      card.append(consent, approve);
    }
    editor.addEventListener('input', () => {
      const changed = editor.value !== version.content;
      if (changed) unsaved.add(kind); else unsaved.delete(kind);
      edit.disabled = !changed;
      if (check) {
        check.checked = false;
        approve.disabled = true;
      }
    });
    card.append(provenanceFor(version), reviewHistory(kind, version));
    return card;
  }

  function render() {
    unsaved.clear();
    const ad = state.job.advertisement;
    id('vacancy-title').textContent = ad.title + (ad.employer ? ' · ' + ad.employer : '');
    id('package-status').textContent = state.status;
    id('profile-required').hidden = Boolean(state.profileRevision);
    id('requirements').hidden = !state.gaps.length;
    id('gaps').replaceChildren(...state.gaps.map(gap => node('li', gap.label + ' · ' +
      (gap.state === 'conflict' ? 'Confirmed conflict' : 'Needs verification') + ' · ' + gap.detail)));
    id('ai-label').hidden = !state.aiAvailable;
    id('ai').checked = false;
    id('attest').checked = false;
    const suggestions = id('suggested');
    suggestions.replaceChildren();
    if (!state.suggested.length) suggestions.append(node('p', 'There are no eligible personal responses to include.'));
    for (const item of state.suggested) {
      const label = node('label', item.category + ' · ' + item.text);
      label.className = 'checkbox';
      const input = node('input');
      input.type = 'checkbox';
      input.checked = selected.has(item.id);
      input.addEventListener('change', () => {
        if (input.checked && selected.size >= 8) {
          input.checked = false;
          status.textContent = 'Select up to eight personal responses.';
          return;
        }
        if (input.checked) selected.add(item.id); else selected.delete(item.id);
        id('attest').checked = false;
      });
      label.prepend(input);
      suggestions.append(label);
    }
    for (const control of id('draft').querySelectorAll('button')) control.disabled = !state.profileRevision;
    id('documents').replaceChildren(...Object.entries(state.documents).map(([kind, version]) => documentCard(kind, version)));
  }
  async function load() {
    state = await request();
    const available = new Set(state.suggested.map(item => item.id));
    for (const key of selected) if (!available.has(key)) selected.delete(key);
    render();
    id('workspace').hidden = false;
  }

  id('draft').addEventListener('submit', event => {
    event.preventDefault();
    const kind = event.submitter?.value || 'both';
    if (selected.size && !id('attest').checked) {
      status.textContent = 'Confirm that the selected responses describe your own genuine experience.';
      return;
    }
    if (Object.entries(state.documents).some(([key, version]) => version && (kind === key || kind === 'both')) &&
        !confirm('Generate a new draft version? Earlier versions will remain in history.')) return;
    action(() => request('/draft', 'POST', {
      kind, expected: Object.fromEntries(Object.entries(state.documents).map(([key, value]) => [key, value?.id ?? null])),
      responseIds: [...selected], attestResponses: id('attest').checked, aiSelection: id('ai').checked, aiConsent: id('ai').checked
    }), 'Drafts ready for review.');
  });
  window.addEventListener('storage', event => {
    if (event.key === 'authToken' && event.newValue !== token) location.reload();
  });

  (async () => {
    if (!token) {
      status.textContent = 'Sign in to prepare your application.';
      id('sign-in').hidden = false;
      return;
    }
    if (!vacancy) {
      status.textContent = 'Choose a vacancy from Job discovery.';
      return;
    }
    try { await load(); status.textContent = ''; }
    catch (error) { status.textContent = error.message; }
  })();
})();
