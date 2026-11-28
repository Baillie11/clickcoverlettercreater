const { mountPersonal } = require('./personal');
const { mountCommunity } = require('./community');

function mountLibrary(app, { getPool, authenticate, getAI }) {
  const root = '/api/response-library';
  const owner = handler => async (req, res, next) => {
    try {
      const userId = (await authenticate(req))?.user?.id;
      if (!userId) return res.status(401).json({ error: 'Sign in to access the response library.' });
      const pool = getPool();
      if (!pool) return res.status(503).json({ error: 'Response library storage is unavailable.' });
      await handler(req, res, pool, userId);
    } catch (error) {
      if (error.code === 'ER_NO_SUCH_TABLE') return res.status(503).json({ error: 'Response library storage is unavailable.' });
      next(error);
    }
  };
  mountPersonal(app, root, owner, getAI);
  mountCommunity(app, root, owner);
}
module.exports = { mountLibrary };
