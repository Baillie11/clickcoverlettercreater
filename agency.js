(() => {
  const byId = id => document.getElementById(id);
  const token = localStorage.getItem('authToken');
  const root = '/api/agency';
  const status = byId('status');
  const labels = { 'org-admin': 'Organisation administrator', manager: 'Location or group manager', consultant: 'Employment consultant', client: 'Client' };
  let selected;
  let busy = false;

  function node(tag, text) {
    const result = document.createElement(tag);
    if (text !== undefined) result.textContent = text;
    return result;
  }
  function button(label, work) {
    const result = node('button', label);
    result.type = 'button';
    result.addEventListener('click', work);
    return result;
  }
  function row(label, control) {
    const result = node('label', label);
    result.append(control);
    return result;
  }
  function input(name, type, max) {
    const result = node('input');
    result.name = name;
    result.type = type;
    result.required = true;
    result.maxLength = max;
    return result;
  }
  function select(name, values) {
    const result = node('select');
    result.name = name;
    result.required = true;
    result.add(new Option('Choose', ''));
    for (const [value, label] of values) result.add(new Option(label, value));
    return result;
  }
  function form(title, fields, label, handler) {
    const result = node('form');
    const submit = node('button', label);
    submit.type = 'submit';
    result.append(node('h3', title), ...fields, submit);
    result.addEventListener('submit', event => {
      event.preventDefault();
      mutate(() => handler(Object.fromEntries(new FormData(result))), 'Changes saved.');
    });
    return result;
  }
  async function request(endpoint, method = 'GET', body) {
    const response = await fetch(root + endpoint, { method,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (response.status === 401) byId('sign-in').hidden = false;
    if (response.status === 204) return;
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(result.error || 'Agency request failed.');
    return result;
  }
  async function mutate(work, message) {
    if (busy) return;
    busy = true;
    try { await work(); await load(); status.textContent = message; }
    catch (error) { status.textContent = error.message; }
    finally { busy = false; }
  }
  function listSection(parent, title, values, render) {
    parent.append(node('h3', title));
    const list = node('ul');
    for (const value of values) list.append(render(value));
    if (!values.length) list.append(node('li', 'None'));
    parent.append(list);
  }
  async function renderBilling(card, endpoint) {
    const data = await request(endpoint + '/billing');
    const price = cents => new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format(cents/100);
    const section = node('section');
    const current = data.licence;
    section.append(node('h3','Agency test licence'),node('p',current ? current.terms.name + ' · ' +
      (current.active ? 'Active through ' + new Date(current.periodEnds).toLocaleDateString('en-AU',{timeZone:'Australia/Brisbane'}) :
       current.status === 'cancelled' ? 'Cancelled' : 'Expired') : 'No agency test licence assigned.'));
    if (data.testMode) {
      section.append(node('p','Test transactions use simulated outcomes. No payment details are collected.'));
      const keys = {units:'Locations and groups',staff:'Staff',clients:'Clients',summaryReads:'Shared summaries this month'};
      listSection(section,'Usage',Object.entries(data.usage), ([key,value]) =>
        node('li',keys[key] + ' · ' + value + (current ? ' / ' + current.terms.limits[key] : '')));
      for (const item of data.plans) {
        const line = node('p',item.name + ' · ' + price(item.priceCents) + ' per month ');
        for (const [outcome,label] of [['succeeded','Simulate purchase'],['declined','Simulate decline']]) {
          line.append(button(label, () => {
            if (!confirm('Record a test transaction for ' + item.name + ' at ' + price(item.priceCents) + '?')) return;
            mutate(() => request(endpoint + '/billing','POST',{
              action:'purchase',requestId:crypto.randomUUID(),outcome,planId:item.id,planRevision:item.revision
            }), outcome === 'succeeded' ? 'Test licence activated.' : 'Test decline recorded.');
          }));
        }
        section.append(line);
      }
      if (current?.status === 'active') section.append(button('Cancel test licence', () => {
        if (confirm('Cancel this agency test licence? Existing records are retained.')) mutate(
          () => request(endpoint + '/billing','POST',{action:'cancel',requestId:crypto.randomUUID()}),'Test licence cancelled.');
      }));
      listSection(section,'Test transactions',data.transactions,item => node('li',item.status + ' · ' + price(item.amountCents)));
    }
    card.append(section);
  }
  async function workspace(org) {
    const endpoint = '/organisations/' + org;
    const data = await request(endpoint);
    if (selected !== org) return;
    const card = node('article');
    card.append(node('h2', data.organisation.name), node('p', labels[data.role]));
    const displayUnit = id => data.units.find(unit => unit.id === id)?.name || '';
    const chooseUnit = () => select('unitId', data.units.map(unit => [unit.id, unit.name]));
    listSection(card, 'Locations and groups', data.units, value => node('li', value.name + ' · ' + value.type));
    if (data.permissions.manageUnits) {
      card.append(form('Add a location or group', [
        row('Name', input('name', 'text', 120)), row('Type', select('type', [['location','Location'],['group','Group']]))
      ], 'Add unit', body => request(endpoint + '/units', 'POST', body)));
    }
    if (data.permissions.manageRoster) {
      const availableRoles = data.role === 'org-admin' ? ['manager','consultant','client'] : ['consultant','client'];
      if (data.units.length) card.append(form('Invite staff or clients', [
        row('VitaePro account email', input('email', 'email', 254)),
        row('Role', select('role', availableRoles.map(role => [role, labels[role]]))),
        row('Location or group', chooseUnit())
      ], 'Create invitation', body => request(endpoint + '/invitations', 'POST', body)));
      listSection(card, 'Staff and clients', data.members, member => {
        const item = node('li', [member.username, labels[member.role], displayUnit(member.unitId)].filter(Boolean).join(' · ') + ' ');
        if (availableRoles.includes(member.role)) item.append(button('Revoke membership', () => {
          if (confirm('Revoke agency access and its assignments for this member?'))
            mutate(() => request(endpoint + '/members/' + encodeURIComponent(member.userId), 'DELETE'), 'Membership revoked.');
        }));
        return item;
      });
      listSection(card, 'Pending invitations', data.invitations, invitation => {
        const item = node('li', invitation.email + ' · ' + labels[invitation.role] + ' ');
        item.append(button('Revoke invitation', () => mutate(
          () => request(endpoint + '/invitations/' + invitation.id, 'DELETE'), 'Invitation revoked.')));
        return item;
      });
      const membersByRole = role => data.members.filter(member => member.role === role)
        .map(member => [member.userId, member.username + ' · ' + displayUnit(member.unitId)]);
      if (membersByRole('consultant').length && membersByRole('client').length) {
        card.append(form('Assign a consultant to a client in the same unit', [
          row('Consultant', select('consultantId', membersByRole('consultant'))),
          row('Client', select('clientId', membersByRole('client')))
        ], 'Create assignment', body => request(endpoint + '/assignments', 'PUT', body)));
      }
    }
    listSection(card, 'Assignments', data.assignments, item => {
      const line = node('li', item.consultantName + ' · ' + item.clientName + ' · ' +
        (item.consent ? 'Sharing enabled' : 'Sharing off') + ' ');
      if (data.permissions.manageRoster) line.append(button('Remove assignment', () => mutate(
        () => request(endpoint + '/assignments/' + encodeURIComponent(item.consultantId) + '/' + encodeURIComponent(item.clientId), 'DELETE'),
        'Assignment removed.')));
      if (data.role === 'client') line.append(button(item.consent ? 'Withdraw sharing' : 'Share career summary', () => {
        if (item.consent || confirm('Share a limited career summary and recent application statuses with this consultant?'))
          mutate(() => request(endpoint + '/consent/' + encodeURIComponent(item.consultantId), 'PUT',
            { granted: !item.consent }), item.consent ? 'Sharing withdrawn.' : 'Sharing enabled.');
      }));
      if (data.role === 'consultant' && item.consent) {
        const result = node('section');
        line.append(button('View shared summary', async () => {
          try {
            const shared = await request(endpoint + '/clients/' + encodeURIComponent(item.clientId) + '/summary');
            result.replaceChildren(node('h4', 'Shared career summary'));
            for (const [key, value] of Object.entries(shared.career)) result.append(node('p', key.replace(/([A-Z])/g, ' $1') + ' · ' + value));
            listSection(result, 'Recent applications', shared.applications,
              record => node('li', [record.company, record.role, record.status].filter(Boolean).join(' · ')));
          } catch (error) { result.replaceChildren(); status.textContent = error.message; }
        }), result);
      }
      return line;
    });
    if (data.role === 'org-admin') {
      const events = node('section');
      card.append(button('Show agency activity', async () => {
        try {
          const audit = await request(endpoint + '/audit');
          events.replaceChildren();
          listSection(events, 'Recent activity', audit.events, event =>
            node('li', event.action + ' · ' + event.actorType + ' · ' + new Date(event.createdAt).toLocaleString('en-AU')));
        } catch (error) { status.textContent = error.message; }
      }), events);
    }
    if (data.role === 'org-admin') await renderBilling(card, endpoint);
    if (selected === org) byId('documents').replaceChildren(card);
  }
  async function load() {
    const data = await request('');
    const invitations = byId('invitations');
    invitations.replaceChildren();
    if (!data.invites.length) invitations.append(node('p', 'No invitations.'));
    for (const invite of data.invites) {
      const entry = node('p', [invite.name, labels[invite.role], invite.unitName].filter(Boolean).join(' · ') + ' ');
      for (const [decision, label] of [['accepted','Accept invitation'],['declined','Decline invitation']])
        entry.append(button(label, () => mutate(() => request('/invitations/' + invite.id, 'POST', { decision }), 'Invitation ' + decision + '.')));
      invitations.append(entry);
    }
    const organisations = byId('organisations');
    organisations.replaceChildren();
    if (!data.memberships.length) organisations.append(node('p', 'No active memberships.'));
    for (const org of data.memberships) organisations.append(button(org.name + ' · ' + labels[org.role], async () => {
      selected = org.id;
      byId('documents').replaceChildren();
      try { await workspace(org.id); status.textContent = ''; }
      catch (error) { status.textContent = error.message; }
    }));
    if (!data.memberships.some(org => org.id === selected)) selected = data.memberships[0]?.id;
    if (selected) await workspace(selected);
    else byId('documents').replaceChildren();
    status.textContent = '';
  }
  window.addEventListener('storage', event => {
    if (event.key === 'authToken' && event.newValue !== token) location.reload();
  });
  if (token) load().catch(error => { status.textContent = error.message; });
  else { status.textContent = 'Sign in to view your agency workspace.'; byId('sign-in').hidden = false; }
})();
