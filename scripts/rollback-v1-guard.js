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

if (require.main === module) {
  const [input, output] = process.argv.slice(2);
  if (process.argv.length !== 4 || resolve(input) === resolve(output)) {
    console.error('Usage: node scripts/rollback-v1-guard.js archived-server.js guarded-server.js');
    process.exitCode = 1;
  } else {
    try { fs.writeFileSync(output, guardV1(fs.readFileSync(input, 'utf8')), { flag: 'wx' }); }
    catch (error) { console.error(error.message); process.exitCode = 1; }
  }
}

module.exports = { guardV1 };
