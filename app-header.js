(() => {
  const header = document.querySelector('.vitaepro-header');
  if (!header) return;

  const menu = [
    ['/app.html', 'Create Letter'],
    ['/dashboard.html', 'Dashboard'],
    ['/profile.html', 'Profile'],
    ['/career-profile.html', 'Career profile'],
    ['/jobs.html', 'Job discovery'],
    ['/response-library.html', 'Response library'],
    ['/submissions.html', 'Submission queue'],
    ['/simulation.html', 'Submission simulation'],
    ['/agency.html', 'Agency workspace'],
    ['/ai-tools.html', 'AI Tools']
  ];

  const brand = document.createElement(header.dataset.homeHeading ? 'h1' : 'p');
  brand.className = 'vitaepro-brand';
  brand.textContent = 'VitaePro';
  const nav = document.createElement('nav');
  nav.className = 'vitaepro-menu';
  nav.setAttribute('aria-label', 'VitaePro');
  for (const [href, label] of menu) {
    const link = document.createElement('a');
    link.href = href;
    link.textContent = label;
    if (href === '/ai-tools.html') link.className = 'vitaepro-ai-link';
    if (href === location.pathname) link.setAttribute('aria-current', 'page');
    nav.append(link);
  }
  header.prepend(brand, nav);
})();
