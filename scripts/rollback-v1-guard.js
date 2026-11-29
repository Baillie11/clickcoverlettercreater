const fs = require('node:fs');
const { resolve } = require('node:path');

function guardV1(source) {
  const opening = "app.get('/responses/crowd', async (req, res) => {";
  const next = "app.post('/responses',";
  const start = source.indexOf(opening);
  if (start < 0 || source.indexOf(opening, start + opening.length) !== -1) {
    throw new Error('Expected exactly one archived V1 crowd route.');
  }
  const end = source.indexOf(next, start + opening.length);
  const original = source.slice(start, end);
  if (end < 0 || !original.includes('DB.getCrowdResponses(auth.user.id)') ||
      !/^\}\);\s*$/m.test(original.trimEnd().split(/\r?\n/).at(-1))) {
    throw new Error('The archived route differs from the rehearsed V1 artifact.');
  }
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const guarded = [
    "app.get('/responses/crowd', async (req, res) => {",
    "  if (!await getUserFromAuth(req)) return res.status(401).json({ error: 'Unauthorized' });",
    "  res.json([]);",
    "});",
    "",
    ""
  ].join(newline);
  return source.slice(0, start) + guarded + source.slice(end);
}

function replaceSection(source, startMarker, endMarker, replacement) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  if (start < 0 || end < 0 || source.indexOf(startMarker, start + startMarker.length) !== -1) {
    throw new Error('Archived asset differs from the rehearsed V1 artifact: ' + startMarker.trim());
  }
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  return source.slice(0, start) + replacement.replace(/\n/g, newline) + source.slice(end);
}

function guardV1Builder(source) {
  let guarded = replaceSection(source, '      // Data version check', '      const savedProfile',
    "      try { localStorage.removeItem('responses'); } catch {}\n");
  guarded = guarded.replace(/^      const savedResponses = .*\r?\n/m, '');
  guarded = replaceSection(guarded, '      if (savedResponses)', '      if (savedResume)',
    '      seedDefaultResponses();\n\n');
  guarded = replaceSection(guarded, '      // Sync with backend:', '    } catch (error) {',
    "      if (authToken) await syncResponsesFromDb(true);\n");
  guarded = replaceSection(guarded, '  async function apiGetCrowdResponses()', '  async function apiGetUserPreferences()', '');
  guarded = replaceSection(guarded, '      // Get crowd-sourced responses from other users', '      appState.responses = allResponses;', '');
  guarded = replaceSection(guarded, '  async function syncResponsesFromDb() {', '      let allResponses = [];',
    '  async function syncResponsesFromDb(quiet = false) {\n    const session = authToken;\n    if (!session) return;\n' +
    '    try {\n      const list = await apiGetResponsesAll();\n      if (authToken !== session) return;\n');
  guarded = guarded.replace("      alert('Unable to sync from database. Is the server running?');",
    "      if (quiet !== true) alert('Unable to sync from database. Is the server running?');");
  guarded = replaceSection(guarded, '  async function handleLogout() {', '\n  // Company Names Management',
    "  async function handleLogout() {\n    try { await apiLogout(); } catch {}\n    authToken = null;\n    appState.authUser = null;\n" +
    "    localStorage.removeItem('authToken');\n    localStorage.removeItem('authUser');\n    seedDefaultResponses();\n    renderResponses();\n    updateAuthUI();\n  }\n");
  guarded = guarded.replace(/^ *localStorage\.setItem\('responses', JSON\.stringify\(appState\.responses\)\);\r?\n/gm, '');
  if (/localStorage\.(getItem|setItem)\(['"]responses['"]|apiGetCrowdResponses\(|savedResponses/.test(guarded)) {
    throw new Error('Unexpected legacy response cache access.');
  }
  return useSameOrigin(guarded);
}

function useSameOrigin(source) {
  const archived = /  const API_BASE = window\.location\.hostname[^\r\n]*\r?\n    \? 'http:\/\/localhost:3050'\r?\n    : \(window\.ENV_API_BASE[^\r\n]*;/;
  if (!archived.test(source)) throw new Error('Expected the archived API origin configuration.');
  return source.replace(archived, "  const API_BASE = '';");
}

function guardV1Dashboard(source) {
  const guarded = replaceSection(source, '  function migrateSavedLetters()', '\n  function ',
    '  function migrateSavedLetters() {\n    // Defer browser-only letter migration while using the rollback build.\n    return 0;\n  }\n');
  if (/localStorage\.(getItem|setItem)\(['"]responses['"]/.test(guarded)) {
    throw new Error('Unexpected legacy dashboard response cache access.');
  }
  return useSameOrigin(guarded);
}

function guardV1Page(source) {
  const asset = /(<script src="(?:script|dashboard)\.js\?v=)\d+(">)/g;
  if (!source.match(asset)?.some(tag => tag.startsWith('<script src="script.js'))) {
    throw new Error('Expected the archived builder script reference.');
  }
  return source.replace(asset, '$1rollback-cache-1$2')
    .replace('id="reimportLettersBtn"', 'id="reimportLettersBtn" disabled hidden');
}

if (require.main === module) {
  const [, , ...args] = process.argv;
  const [mode, input, output] = args.length === 2 ? ['server', ...args] : args;
  const guards = new Map([['server', guardV1], ['builder', guardV1Builder], ['dashboard', guardV1Dashboard], ['page', guardV1Page]]);
  if (![2, 3].includes(args.length) || !guards.has(mode) || resolve(input) === resolve(output)) {
    console.error('Usage: node scripts/rollback-v1-guard.js [server|builder|dashboard|page] archived-file guarded-file');
    process.exitCode = 1;
  } else {
    try { fs.writeFileSync(output, guards.get(mode)(fs.readFileSync(input, 'utf8')), { flag: 'wx' }); }
    catch (error) { console.error(error.message); process.exitCode = 1; }
  }
}

module.exports = { guardV1, guardV1Builder, guardV1Dashboard, guardV1Page };
