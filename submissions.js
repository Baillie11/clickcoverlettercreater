(() => {
  const token = localStorage.getItem('authToken');
  const status = document.getElementById('status');
  const list = document.getElementById('documents');
  const labels = { queued: 'Awaiting manual submission', submitted: 'Submitted manually', withdrawn: 'Removed from queue' };

  function node(tag, value) {
    const el = document.createElement(tag);
    if (value !== undefined) el.textContent = value;
    return el;
  }
  function link(title, href) {
    const el = node('a', title);
    el.href = href;
    return el;
  }
  function button(title, work) {
    const el = node('button', title);
    el.type = 'button';
    el.addEventListener('click', async () => {
      el.disabled = true;
      try { await work(); } catch (error) { status.textContent = error.message; }
      finally { el.disabled = false; }
    });
    return el;
  }
  async function api(url, body) {
    const response = await fetch(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (response.status === 401) document.getElementById('signin').hidden = false;
    if (response.status === 204) return;
    const result = await response.json();
    if (!response.ok) throw Error(result.error || 'Submission queue unavailable.');
    return result;
  }
  function localDate(value) {
    return new Date(value).toLocaleString('en-AU', { timeZone: 'Australia/Brisbane' });
  }
  function card(item) {
    const el = node('article');
    const endpoint = '/api/preparation/' + item.vacancyId;
    el.append(node('h2', item.title), node('p', [item.employer, labels[item.status], item.trackerStatus].filter(Boolean).join(' · ')));
    if (item.closing) el.append(node('p', 'Advertised closing date ' + item.closing));
    el.append(link('Review and download package', '/prepare.html?vacancy=' + item.vacancyId));
    if (item.status === 'queued') {
      const external = link('Open application pathway', item.pathway.applicationUrl);
      external.target = '_blank';
      external.rel = 'noopener noreferrer';
      el.append(node('p', 'Download the approved documents, follow the employer’s instructions, then confirm here once you have submitted.'),
        external);
      if (item.pathway.originalUrl !== item.pathway.applicationUrl) {
        const original = link('Original advertisement', item.pathway.originalUrl);
        original.target = '_blank';
        original.rel = 'noopener noreferrer';
        const line = node('p');
        line.append(original);
        el.append(line);
      }
      el.append(button('Download queued package (ZIP)', async () => {
        const response = await fetch(endpoint + '/package-export?' + new URLSearchParams({ manifestHash: item.manifestHash }),
          { headers: { Authorization: 'Bearer ' + token } });
        if (!response.ok) throw Error((await response.json()).error || 'The approved package is unavailable.');
        const url = URL.createObjectURL(await response.blob());
        const download = link('', url);
        download.download = 'vitaepro-application.zip';
        download.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }));
      if (item.pathway.contact) el.append(node('p', item.pathway.contact));
      const screening = node('div');
      el.append(button('Show screening answers', async () => {
        const data = await api(endpoint);
        if (!data.review.approved || data.review.manifestHash !== item.manifestHash) throw Error('Review and queue the updated package first.');
        const current = data.documents.screeningAnswers;
        screening.replaceChildren();
        if (!data.review.required.includes('screeningAnswers')) screening.append(node('p', 'No screening answers in this package.'));
        else current.provenance.questions.forEach((question, index) => {
          const answer = current.provenance.answers[index];
          const field = node('textarea');
          field.value = answer;
          field.readOnly = true;
          const label = node('label', question);
          label.append(field);
          screening.append(label, button('Copy answer ' + (index + 1), async () => {
            await navigator.clipboard.writeText(answer);
            status.textContent = 'Answer copied.';
          }));
        });
      }), screening);
      const reference = node('input');
      reference.maxLength = 180;
      const refLabel = node('label', 'Employer reference or receipt number (optional)');
      refLabel.append(reference);
      const check = node('input');
      check.type = 'checkbox';
      const label = node('label', 'I personally submitted this reviewed application.');
      label.className = 'checkbox';
      label.prepend(check);
      const confirm = button('Confirm manual submission', async () => {
        await api(endpoint + '/manual-submission/confirm', {
          confirmed: check.checked, reference: reference.value, manifestHash: item.manifestHash
        });
        await load();
        status.textContent = 'Submission recorded in the application tracker.';
      });
      confirm.disabled = true;
      check.addEventListener('change', () => { confirm.disabled = !check.checked; });
      el.append(refLabel, label, confirm, button('Remove from queue', async () => {
        await api(endpoint + '/manual-submission/withdraw', {});
        await load();
        status.textContent = 'Application removed from the queue.';
      }));
    }
    if (item.submittedAt) el.append(node('p', 'Confirmed ' + localDate(item.submittedAt)));
    if (item.reference) el.append(node('p', 'Employer reference ' + item.reference));
    const history = node('details');
    history.append(node('summary', 'Submission history'));
    for (const record of item.history) history.append(node('p', labels[record.action] + ' · ' + localDate(record.at)));
    el.append(history);
    return el;
  }
  async function load() {
    if (!token) {
      status.textContent = 'Sign in to view your submission queue.';
      document.getElementById('signin').hidden = false;
      return;
    }
    const { submissions } = await api('/api/manual-submissions');
    list.replaceChildren(...submissions.map(card));
    status.textContent = submissions.length ? '' : 'No manual submissions yet.';
  }
  window.addEventListener('storage', event => {
    if (event.key === 'authToken' && event.newValue !== token) location.reload();
  });
  load().catch(error => { status.textContent = error.message; });
})();
