const { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } = require('node:crypto');
const { raw } = require('express');

const maximumSize = 5 * 1024 * 1024;
const maximumDocuments = 10;
const documentId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function transform(bytes, key, scope, decrypt = false) {
  if (decrypt) {
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    decipher.setAAD(scope);
    decipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(scope);
  const payload = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), payload]);
}

function filenameFrom(header) {
  try {
    const value = decodeURIComponent(header || '');
    if (value.length <= 180 && /^[^\x00-\x1f\x7f/\\]+\.(pdf|docx|txt)$/i.test(value)) return value;
  } catch {
    return null;
  }
  return null;
}

function getCareerDocumentKey() {
  const hex = process.env.CAREER_DOCUMENT_KEY || '';
  return /^[a-f0-9]{64}$/i.test(hex) ? Buffer.from(hex, 'hex') : null;
}

function decryptCareerDocument(key, userId, id, contents) {
  return transform(contents, key, Buffer.from(userId + ':' + id), true);
}

function mountDocuments(app, route, withOwner) {
  const endpoint = route + '/documents';
  const readRaw = raw({ type: 'application/octet-stream', limit: maximumSize, inflate: false });
  function documentKey(res) {
    const key = getCareerDocumentKey();
    if (key) return key;
    res.status(503).json({ error: 'Private document storage is unavailable.' });
    return null;
  }
  app.get(endpoint, withOwner(async (_req, res, pool, userId) => {
    const [documents] = await pool.execute(
      'SELECT id, filename, byte_length AS bytes, created_at AS createdAt FROM vp_career_documents WHERE user_id = ? ORDER BY created_at DESC, id',
      [userId]
    );
    res.json({ documents, uploadsEnabled: /^[a-f0-9]{64}$/i.test(process.env.CAREER_DOCUMENT_KEY || '') });
  }));
  app.post(endpoint, withOwner(async (req, res, pool, userId) => {
    const key = documentKey(res);
    if (!key) return;
    await new Promise((resolve, reject) => readRaw(req, res, error => error ? reject(error) : resolve()));
    const filename = filenameFrom(req.get('X-Document-Name'));
    const content = req.body;
    if (!filename || !Buffer.isBuffer(content) || !content.length || content.length > maximumSize) {
      return res.status(400).json({ error: 'Choose a PDF, DOCX or TXT document up to 5 MB.' });
    }
    const extension = filename.split('.').at(-1).toLowerCase();
    const prefix = content.subarray(0, 5);
    if ((extension === 'pdf' && prefix.toString() !== '%PDF-') ||
        (extension === 'docx' && !content.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4]))) ||
        (extension === 'txt' && content.includes(0))) {
      return res.status(400).json({ error: 'The file does not match the selected document type.' });
    }
    const conn = await pool.getConnection();
    const lockName = 'vp_doc_' + createHash('sha256').update(userId).digest('hex').slice(0, 50);
    let acquired = false;
    try {
      const [[lock]] = await conn.execute('SELECT GET_LOCK(?, 5) AS acquired', [lockName]);
      acquired = lock.acquired === 1;
      if (!acquired) return res.status(503).json({ error: 'Document upload is busy. Please retry.' });
      const [[count]] = await conn.execute('SELECT COUNT(*) AS total FROM vp_career_documents WHERE user_id = ?', [userId]);
      if (count.total >= maximumDocuments) return res.status(409).json({ error: 'Remove a document before uploading another.' });
      const id = randomUUID();
      const encrypted = transform(content, key, Buffer.from(userId + ':' + id));
      await conn.execute('INSERT INTO vp_career_documents (user_id, id, filename, byte_length, contents) VALUES (?, ?, ?, ?, ?)',
        [userId, id, filename, content.length, encrypted]);
      res.status(201).json({ id, filename, bytes: content.length });
    } finally {
      try {
        if (acquired) await conn.execute('SELECT RELEASE_LOCK(?)', [lockName]);
      } finally {
        conn.release();
      }
    }
  }));
  app.get(endpoint + '/:id', withOwner(async (req, res, pool, userId) => {
    const { id } = req.params;
    if (!documentId.test(id)) return res.sendStatus(404);
    const [[document]] = await pool.execute('SELECT filename, contents FROM vp_career_documents WHERE user_id = ? AND id = ?', [userId, id]);
    if (!document) return res.sendStatus(404);
    const key = documentKey(res);
    if (!key) return;
    const content = decryptCareerDocument(key, userId, id, document.contents);
    res.attachment(document.filename).type('application/octet-stream').set('X-Content-Type-Options', 'nosniff').send(content);
  }));
  app.delete(endpoint + '/:id', withOwner(async (req, res, pool, userId) => {
    const { id } = req.params;
    if (!documentId.test(id)) return res.sendStatus(404);
    const [result] = await pool.execute('DELETE FROM vp_career_documents WHERE user_id = ? AND id = ?', [userId, id]);
    res.sendStatus(result.affectedRows ? 204 : 404);
  }));
}

module.exports = { mountDocuments, getCareerDocumentKey, decryptCareerDocument };
