(async () => {
  const params = new URLSearchParams(location.search);
  const status = document.getElementById('status');
  const main = document.getElementById('document');
  const print = document.getElementById('print');
  const path = [params.get('vacancy'), params.get('kind'), params.get('version')].map(value => encodeURIComponent(value || ''));
  const token = localStorage.getItem('authToken');
  if (!token) { status.textContent = 'Sign in to view this approved document.'; return; }
  try {
    const response = await fetch('/api/preparation/' + path[0] + '/documents/' + path[1] + '/versions/' + path[2] + '/export?format=print',
      { headers: { Authorization: 'Bearer ' + token } });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Document unavailable.');
    for (const block of data.content.split(/\n{2,}/)) {
      const paragraph = document.createElement('p');
      paragraph.textContent = block;
      main.append(paragraph);
    }
    document.title = data.filename;
    main.hidden = false;
    print.hidden = false;
    print.addEventListener('click', () => window.print());
    status.textContent = '';
  } catch (error) { status.textContent = error.message; }
  window.addEventListener('storage', event => {
    if (event.key === 'authToken' && event.newValue !== token) location.reload();
  });
})();
