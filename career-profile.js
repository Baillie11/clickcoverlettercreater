(() => {
  const sections = {
    identity: { firstName: 'First name', lastName: 'Last name', email: 'Email', phone: 'Phone', address: 'Location or address' },
    career: {
      employment: 'Employment history', education: 'Education', qualifications: 'Qualifications',
      licenses: 'Certificates and licences', skills: 'Professional skills', transferableSkills: 'Transferable skills',
      industries: 'Industry experience', achievements: 'Achievements', references: 'Professional references',
      objectives: 'Career objectives', documents: 'Supporting document notes'
    },
    preferences: {
      preferredIndustries: 'Preferred industries', preferredTitles: 'Preferred job titles',
      employmentTypes: 'Employment types', availability: 'Availability', salary: 'Salary expectations',
      hours: 'Working hours and shift restrictions', locations: 'Preferred locations', relocation: 'Relocation preferences',
      workArrangement: 'On-site, remote or hybrid preferences', travel: 'Travel and commuting limits',
      restrictions: 'Other employment requirements and exclusions'
    }
  };
  const directionFields = { title: 'Direction or role title', industries: 'Industries', objectives: 'Objectives' };
  const byId = id => document.getElementById(id);
  const form = byId('career-form');
  const verified = byId('verified');
  const directionList = byId('directions');
  const status = byId('status');
  const saveStatus = byId('save-status');
  const route = '/api/career-profile';
  const token = localStorage.getItem('authToken');
  let revision = 0;
  let dirty = false;
  let draft = {};

  function field(key, label, multiline, max) {
    const wrapper = document.createElement('label');
    const control = document.createElement(multiline ? 'textarea' : 'input');
    control.name = key;
    control.maxLength = max;
    if (multiline) control.rows = 3;
    wrapper.append(label, control);
    return wrapper;
  }

  for (const [section, fields] of Object.entries(sections)) {
    for (const [name, label] of Object.entries(fields)) {
      byId(section).append(field(section + '.' + name, label, section !== 'identity', section === 'career' ? 5000 : 600));
    }
  }

  function markDirty() {
    dirty = true;
    verified.checked = false;
    saveStatus.textContent = 'You have unsaved changes.';
  }

  function updateDirections() {
    [...directionList.children].forEach((row, index) => {
      row.querySelector('legend').textContent = 'Career direction ' + (index + 1);
    });
    byId('add-direction').disabled = directionList.children.length >= 10;
  }

  function addDirection(values = {}) {
    const row = document.createElement('fieldset');
    const fields = document.createElement('div');
    fields.className = 'fields';
    row.append(document.createElement('legend'), fields);
    for (const [name, label] of Object.entries(directionFields)) {
      const wrapper = field(name, label, false, 600);
      wrapper.lastChild.value = values[name] || '';
      fields.append(wrapper);
    }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Remove direction';
    remove.addEventListener('click', () => {
      row.remove();
      updateDirections();
      byId('add-direction').focus();
      markDirty();
    });
    row.append(remove);
    directionList.append(row);
    updateDirections();
    return fields.querySelector('input');
  }

  async function request(path = '', options = {}) {
    if (!token) throw new Error('Sign in to access your career profile.');
    const response = await fetch(route + path, {
      ...options,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) byId('signin').hidden = false;
    if (!response.ok) throw new Error(data.error || 'Career profile request failed.');
    return data;
  }

  function render({ profile, revision: nextRevision }) {
    revision = nextRevision;
    for (const [section, fields] of Object.entries(sections)) {
      for (const name of Object.keys(fields)) {
        form.elements.namedItem(section + '.' + name).value = profile[section][name];
      }
    }
    form.elements.namedItem('preferences.discoveryMode').value = profile.preferences.discoveryMode;
    directionList.replaceChildren();
    profile.directions.forEach(addDirection);
    updateDirections();
    dirty = false;
    verified.checked = false;
  }

  function values() {
    const result = {};
    for (const [section, fields] of Object.entries(sections)) {
      result[section] = Object.fromEntries(Object.keys(fields).map(name => [
        name, form.elements.namedItem(section + '.' + name).value
      ]));
    }
    result.preferences.discoveryMode = form.elements.namedItem('preferences.discoveryMode').value;
    result.directions = [...directionList.children].map(row => Object.fromEntries(
      Object.keys(directionFields).map(name => [name, row.querySelector('input[name="' + name + '"]').value])
    ));
    return result;
  }

  form.addEventListener('input', event => {
    if (event.target !== verified && !event.target.closest('.import')) markDirty();
  });
  byId('add-direction').addEventListener('click', () => {
    addDirection().focus();
    markDirty();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const save = byId('save');
    const payload = { revision, profile: values(), verified: verified.checked };
    const content = JSON.stringify(payload.profile);
    save.disabled = true;
    byId('reload').disabled = true;
    saveStatus.textContent = 'Saving…';
    try {
      const saved = await request('', { method: 'PUT', body: JSON.stringify(payload) });
      if (JSON.stringify(values()) === content) {
        render(saved);
        saveStatus.textContent = 'Verified profile saved.';
      } else {
        revision = saved.revision;
        markDirty();
      }
    } catch (error) {
      saveStatus.textContent = error.message;
    } finally {
      save.disabled = false;
      byId('reload').disabled = false;
    }
  });

  async function load() {
    try {
      render(await request());
      form.hidden = false;
      status.textContent = '';
      saveStatus.textContent = '';
      loadDocuments();
    } catch (error) {
      status.textContent = error.message;
      if (!token) byId('signin').hidden = false;
    }
  }

  byId('reload').addEventListener('click', () => {
    if (!dirty || confirm('Discard unsaved changes and reload your saved profile?')) load();
  });

  function deviceData(key) {
    try { return JSON.parse(localStorage.getItem(key)) || {}; }
    catch { return {}; }
  }

  byId('use-contact').addEventListener('click', () => {
    const source = deviceData('userProfile');
    for (const name of Object.keys(sections.identity)) {
      if (typeof source[name] === 'string' && source[name].trim()) {
        form.elements.namedItem('identity.' + name).value = source[name].slice(0, 600);
      }
    }
    markDirty();
  });
  const resume = byId('resume-text');
  byId('use-local').addEventListener('click', () => {
    const data = deviceData('resumeData');
    if (!data.parsedText) {
      status.textContent = 'There is no parsed résumé on this device. Upload a text file or paste its contents.';
      return;
    }
    resume.value = data.parsedText.slice(0, 18000);
    resume.focus();
  });
  byId('resume-file').addEventListener('change', async event => {
    const file = event.target.files[0];
    if (!file) return;
    if (!/\.txt$/i.test(file.name) || file.size > 72000) {
      status.textContent = 'Choose a plain-text résumé of up to 18,000 characters.';
      return;
    }
    try {
      const text = await file.text();
      if (text.length > 18000) throw new Error();
      resume.value = text;
      status.textContent = '';
    } catch {
      status.textContent = 'Unable to read the file or the text exceeds 18,000 characters.';
    }
  });

  byId('extract').addEventListener('click', async () => {
    const consent = byId('ai-consent');
    if (!consent.checked || !resume.value.trim()) {
      status.textContent = 'Enter résumé text and give consent before extracting.';
      return;
    }
    const button = byId('extract');
    button.disabled = true;
    byId('review').hidden = true;
    status.textContent = 'Extracting résumé details…';
    try {
      ({ draft } = await request('/import', {
        method: 'POST', body: JSON.stringify({ resumeText: resume.value, consent: true })
      }));
      const list = byId('draft');
      list.replaceChildren();
      for (const [name, value] of Object.entries(draft)) {
        if (!value || !Object.hasOwn(sections.career, name)) continue;
        const label = document.createElement('label');
        label.className = 'checkbox';
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.value = name;
        const preview = document.createElement('p');
        preview.textContent = value;
        label.append(checkbox, 'Copy ' + sections.career[name]);
        list.append(label, preview);
      }
      byId('review').hidden = !list.childElementCount;
      status.textContent = list.childElementCount ? 'Review the draft before copying any details.' : 'No profile details were extracted.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
      consent.checked = false;
    }
  });

  byId('apply-import').addEventListener('click', () => {
    const selected = byId('draft').querySelectorAll('input:checked');
    if (!selected.length) return;
    for (const checkbox of selected) form.elements.namedItem('career.' + checkbox.value).value = draft[checkbox.value];
    byId('review').hidden = true;
    status.textContent = 'Selected details copied. Edit and verify them before saving.';
    markDirty();
    byId('career-title').scrollIntoView();
  });
  const documentPath = '/documents';
  const upload = byId('upload-document');
  const documentFile = byId('document-file');
  const documentStatus = byId('document-status');

  async function loadDocuments() {
    try {
      const { documents, uploadsEnabled } = await request(documentPath);
      upload.disabled = !uploadsEnabled;
      documentFile.disabled = !uploadsEnabled;
      const list = byId('uploaded-documents');
      list.replaceChildren();
      for (const documentInfo of documents) {
        const item = document.createElement('li');
        const download = document.createElement('button');
        download.type = 'button';
        download.textContent = 'Download ' + documentInfo.filename;
        download.addEventListener('click', async () => {
          try {
            const response = await fetch(route + documentPath + '/' + documentInfo.id, {
              headers: { Authorization: 'Bearer ' + token }
            });
            if (!response.ok) throw new Error('Document download failed.');
            const url = URL.createObjectURL(await response.blob());
            const link = document.createElement('a');
            link.href = url;
            link.download = documentInfo.filename;
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          } catch (error) {
            documentStatus.textContent = error.message;
          }
        });
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Remove';
        remove.setAttribute('aria-label', 'Remove ' + documentInfo.filename);
        remove.addEventListener('click', async () => {
          if (!confirm('Remove this document from your career profile?')) return;
          try {
            await request(documentPath + '/' + documentInfo.id, { method: 'DELETE' });
            await loadDocuments();
            documentStatus.textContent = 'Document removed.';
          } catch (error) {
            documentStatus.textContent = error.message;
          }
        });
        item.append(download, remove);
        list.append(item);
      }
      if (!uploadsEnabled) documentStatus.textContent = 'Private document uploads are unavailable.';
    } catch (error) {
      upload.disabled = true;
      documentStatus.textContent = error.message;
    }
  }

  upload.addEventListener('click', async () => {
    const file = documentFile.files[0];
    if (!file || file.size === 0 || file.size > 5 * 1024 * 1024) {
      documentStatus.textContent = 'Choose a document up to 5 MB.';
      return;
    }
    upload.disabled = true;
    try {
      const response = await fetch(route + documentPath, {
        method: 'POST', body: file,
        headers: {
          'Content-Type': 'application/octet-stream',
          Authorization: 'Bearer ' + token,
          'X-Document-Name': encodeURIComponent(file.name)
        }
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'Document upload failed.');
      }
      documentFile.value = '';
      documentStatus.textContent = 'Private document uploaded.';
      await loadDocuments();
    } catch (error) {
      upload.disabled = false;
      documentStatus.textContent = error.message;
    }
  });

  load();
})();
