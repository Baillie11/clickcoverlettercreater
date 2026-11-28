(() => {
  const byId = id => document.getElementById(id);
  const editor = byId('personal-editor');
  const token = localStorage.getItem('authToken');
  const root = '/api/response-library';
  let draftKey;
  let editingId;
  let personalOffset = 0;
  let communityOffset = 0;
  let personalRequest = 0;
  let communityRequest = 0;

  function node(tag, text) {
    const result = document.createElement(tag);
    result.textContent = text;
    return result;
  }
  function button(title, action) {
    const result = node('button', title);
    result.type = 'button';
    result.addEventListener('click', action);
    return result;
  }
  function values(form) {
    return Object.fromEntries(new FormData(form));
  }
  function parameters(form, offset) {
    return new URLSearchParams({ ...values(form), offset });
  }
  function tags(value) {
    return value.split(',').map(tag => tag.trim()).filter(Boolean);
  }
  function date(value) {
    return new Date(value).toLocaleString('en-AU');
  }
  async function api(path, method = 'GET', data) {
    const response = await fetch(path === '/auth/me' ? path : root + path, {
      method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: data === undefined ? undefined : JSON.stringify(data)
    });
    if (response.status === 204) return;
    const payload = await response.json().catch(() => ({}));
    if (response.status === 401) byId('signin').hidden = false;
    if (!response.ok) throw new Error(payload.error || 'Request failed.');
    return payload;
  }
  async function action(statusId, work) {
    const status = byId(statusId);
    status.textContent = '';
    try { await work(status); }
    catch (error) { status.textContent = error.message; }
  }
  function persistDraft() {
    if (!draftKey) return;
    try { localStorage.setItem(draftKey, JSON.stringify({ editingId, fields: values(editor) })); }
    catch {}
  }
  function edit(response) {
    editingId = response?.id;
    const listed = response?.tags || [];
    const industry = listed.find(tag => tag.startsWith('industry:'));
    editor.elements.text.value = response?.text || '';
    editor.elements.category.value = response?.category || 'Experience';
    editor.elements.tags.value = listed.filter(tag => !tag.startsWith('industry:')).join(', ');
    editor.elements.industry.value = industry?.slice(9) || '';
    byId('editor-title').textContent = editingId ? 'Edit personal response' : 'New personal response';
    byId('refine-review').hidden = true;
    byId('refine-consent').checked = false;
    byId('editor-status').textContent = '';
  }
  function discardEditor() {
    if (draftKey) localStorage.removeItem(draftKey);
    edit();
  }
  editor.addEventListener('input', event => {
    if (event.target.name) persistDraft();
  });
  byId('clear-personal').addEventListener('click', () => {
    discardEditor();
    editor.elements.text.focus();
  });
  editor.addEventListener('submit', async event => {
    event.preventDefault();
    const save = byId('save-personal');
    save.disabled = true;
    await action('editor-status', async status => {
      const { text, category, tags: list, industry } = values(editor);
      const orderedTags = tags(list);
      if (industry.trim()) orderedTags.push('industry:' + industry.trim());
      await api(editingId ? '/personal/' + encodeURIComponent(editingId) : '/personal', editingId ? 'PUT' : 'POST',
        { text, category, tags: orderedTags });
      discardEditor();
      status.textContent = 'Personal response saved.';
      personalOffset = 0;
      loadPersonal();
    });
    save.disabled = false;
  });

  byId('refine').addEventListener('click', async () => {
    const control = byId('refine');
    const consent = byId('refine-consent');
    control.disabled = true;
    byId('refine-review').hidden = true;
    await action('editor-status', async status => {
      const { draft } = await api('/personal/refine', 'POST', { text: editor.elements.text.value, consent: consent.checked });
      byId('refine-draft').textContent = draft;
      byId('refine-review').hidden = false;
      status.textContent = 'Draft ready to review.';
    });
    consent.checked = false;
    control.disabled = false;
  });
  byId('accept-refinement').addEventListener('click', () => {
    editor.elements.text.value = byId('refine-draft').textContent;
    byId('refine-review').hidden = true;
    persistDraft();
    editor.elements.text.focus();
  });
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SpeechRecognition) {
    const control = byId('dictate');
    control.hidden = false;
    control.addEventListener('click', () => {
      if (!confirm('Start dictation? Your browser may process audio through its speech recognition service.')) return;
      const recognition = new SpeechRecognition();
      recognition.lang = 'en-AU';
      recognition.onresult = event => {
        const text = editor.elements.text;
        text.value = (text.value + ' ' + event.results[0][0].transcript).trim().slice(0, text.maxLength);
        persistDraft();
      };
      recognition.onerror = () => { byId('editor-status').textContent = 'Dictation unavailable. You can type your response.'; };
      recognition.onend = () => { control.disabled = false; };
      try { recognition.start(); control.disabled = true; }
      catch { byId('editor-status').textContent = 'Dictation could not start.'; }
    });
  }

  function historyDetails(response, card) {
    const details = document.createElement('details');
    details.append(node('summary', 'Versions and usage'));
    details.addEventListener('toggle', async () => {
      if (!details.open || details.children.length > 1) return;
      try {
        const { versions, uses } = await api('/personal/' + encodeURIComponent(response.id) + '/history');
        if (!versions.length) details.append(node('p', 'This legacy response has no recorded versions yet.'));
        for (const version of versions) {
          details.append(node('p', date(version.savedAt) + ' · ' + version.category));
          details.append(node('pre', version.text));
          details.append(button('Edit from this version', () => {
            edit({ ...version, id: response.id });
            persistDraft();
            editor.elements.text.focus();
          }));
        }
        if (!uses.length) details.append(node('p', 'No recorded application usage.'));
        for (const use of uses) details.append(node('p', 'Application ' + use.applicationId + ' · ' + date(use.usedAt)));
      } catch (error) {
        details.append(node('p', error.message));
      }
    });
    card.append(details);
  }

  async function loadPersonal() {
    const sequence = ++personalRequest;
    await action('personal-status', async status => {
      const filter = byId('personal-filter');
      const { responses, categories, more } = await api('/personal?' + parameters(filter, personalOffset));
      if (sequence !== personalRequest) return;
      const selected = filter.elements.category.value;
      filter.elements.category.replaceChildren(new Option('All categories', ''), ...categories.map(category => new Option(category, category)));
      filter.elements.category.value = selected;
      const list = byId('personal-list');
      list.replaceChildren();
      if (!responses.length) status.textContent = 'No personal responses match.';
      const matching = Boolean(filter.elements.match.value.trim());
      for (const response of responses) {
        const card = document.createElement('article');
        card.append(node('h3', response.category), node('pre', response.text),
          node('p', [response.tags.join(', '), response.uses + ' application uses',
            matching ? response.relevance + '% term match' : ''].filter(Boolean).join(' · ')));
        card.append(button('Edit', () => {
          edit(response);
          persistDraft();
          editor.elements.text.focus();
        }));
        card.append(button('Delete', () => {
          if (!confirm('Delete this response and its private history? Saved application text is kept.')) return;
          action('personal-status', async () => {
            await api('/personal/' + encodeURIComponent(response.id), 'DELETE');
            if (editingId === response.id) discardEditor();
            personalOffset = 0;
            await loadPersonal();
          });
        }));
        historyDetails(response, card);
        list.append(card);
      }
      byId('more-personal').hidden = !more;
    });
  }

  function communityCard(example) {
    const card = document.createElement('article');
    card.append(node('h3', example.title), node('pre', example.body),
      node('p', [example.category, example.industry, ...example.tags].filter(Boolean).join(' · ')),
      node('p', example.ratingCount ? Number(example.rating).toFixed(1) + '/5 from ' + example.ratingCount + ' ratings' : 'No ratings yet'));
    const rating = document.createElement('select');
    rating.setAttribute('aria-label', 'Rating for ' + example.title);
    rating.add(new Option('Choose a rating', ''));
    for (let score = 1; score <= 5; score++) rating.add(new Option(String(score), String(score)));
    rating.value = example.myRating || '';
    const reason = document.createElement('select');
    reason.setAttribute('aria-label', 'Report reason for ' + example.title);
    for (const [key, name] of Object.entries({
      '': 'Choose a report reason', privacy: 'Identifying information', 'personal-claim': 'Personal claim',
      inappropriate: 'Inappropriate', duplicate: 'Duplicate', other: 'Other'
    })) reason.add(new Option(name, key));
    const state = node('p', '');
    state.setAttribute('role', 'status');
    card.append(rating, button('Rate guide', async () => {
      try { await api('/community/' + example.id + '/rating', 'PUT', { rating: Number(rating.value) }); loadCommunity(); }
      catch (error) { state.textContent = error.message; }
    }), reason, button('Report guide', async () => {
      try {
        await api('/community/' + example.id + '/report', 'POST', { reason: reason.value });
        state.textContent = 'Report sent to moderation.';
      } catch (error) { state.textContent = error.message; }
    }), state);
    return card;
  }

  async function loadCommunity() {
    const sequence = ++communityRequest;
    await action('community-status', async status => {
      const { examples, more } = await api('/community?' + parameters(byId('community-filter'), communityOffset));
      if (sequence !== communityRequest) return;
      byId('community-list').replaceChildren(...examples.map(communityCard));
      if (!examples.length) status.textContent = 'No approved guides match.';
      byId('more-community').hidden = !more;
    });
  }

  async function loadContributions() {
    await action('contribution-status', async () => {
      const { examples } = await api('/community/mine');
      const list = byId('contributions');
      list.replaceChildren();
      if (!examples.length) list.append(node('p', 'No contributions yet.'));
      for (const example of examples) {
        const entry = node('p', example.title + ' · ' + example.status + ' ');
        if (['pending', 'approved'].includes(example.status)) entry.append(button('Withdraw', () =>
          action('contribution-status', async status => {
            await api('/community/mine/' + example.id, 'DELETE');
            await Promise.all([loadContributions(), loadCommunity()]);
            status.textContent = 'Contribution withdrawn.';
          })));
        list.append(entry);
      }
    });
  }

  byId('contribution').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('button');
    submit.disabled = true;
    await action('contribution-status', async status => {
      const input = values(form);
      await api('/community', 'POST', { ...input, consent: form.elements.consent.checked, tags: tags(input.tags) });
      form.reset();
      await loadContributions();
      status.textContent = 'Guide submitted for review.';
    });
    submit.disabled = false;
  });
  byId('personal-filter').addEventListener('submit', event => { event.preventDefault(); personalOffset = 0; loadPersonal(); });
  byId('community-filter').addEventListener('submit', event => { event.preventDefault(); communityOffset = 0; loadCommunity(); });
  byId('more-personal').addEventListener('click', () => { personalOffset += 50; loadPersonal(); });
  byId('more-community').addEventListener('click', () => { communityOffset += 50; loadCommunity(); });

  window.addEventListener('storage', event => {
    if (event.key === 'authToken' && event.newValue !== token) location.reload();
  });

  (async () => {
    const status = byId('session-status');
    if (!token) {
      status.textContent = 'Sign in to view your response library.';
      byId('signin').hidden = false;
      return;
    }
    try {
      const user = await api('/auth/me');
      draftKey = 'vitaepro-library-draft:' + user.id;
      edit();
      try {
        const draft = JSON.parse(localStorage.getItem(draftKey));
        if (draft?.fields) {
          editingId = draft.editingId;
          for (const key of ['text', 'category', 'tags', 'industry']) editor.elements[key].value = draft.fields[key] || '';
          byId('editor-title').textContent = editingId ? 'Edit personal response' : 'New personal response';
          byId('editor-status').textContent = 'Unsaved draft restored from this device.';
        }
      } catch {}
      byId('library').hidden = false;
      if (location.hash === '#community') byId('community').scrollIntoView();
      status.textContent = '';
      await Promise.all([loadPersonal(), loadCommunity(), loadContributions()]);
    } catch (error) {
      status.textContent = error.message;
    }
  })();
})();
