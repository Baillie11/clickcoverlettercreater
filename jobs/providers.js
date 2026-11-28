const { open } = require('node:fs/promises');
const path = require('node:path');
const { bad, normalizeListing } = require('./listing');

const maxBytes = 512 * 1024;
const maxListings = 100;

function capabilities(discovery) {
  return { discovery, preparation: false, documentUpload: false,
    screeningQuestions: false, submission: false, confirmation: false, statusRetrieval: false };
}

function createProviders(feedFile) {
  const manual = {
    id: 'manual',
    label: 'Manual advertisement import',
    available: true,
    capabilities: capabilities(true),
    async discover(input) {
      return [normalizeListing(input, this.id)];
    }
  };
  const feed = {
    id: 'approved-feed',
    label: 'Approved JSON feed export',
    available: Boolean(feedFile),
    capabilities: capabilities(Boolean(feedFile)),
    async discover() {
      if (!feedFile) throw bad('An approved feed export has not been configured.', 503);
      try {
        if (!path.isAbsolute(feedFile) || /^(?:\\\\|\/\/)/.test(feedFile)) throw bad('The approved export must be a local absolute path.', 503);
        const file = await open(feedFile, 'r');
        try {
          const metadata = await file.stat();
          if (!metadata.isFile() || metadata.size > maxBytes) throw bad('Approved export exceeds the supported size.', 422);
          const buffer = Buffer.alloc(maxBytes + 1);
          let bytesRead = 0;
          while (bytesRead < buffer.length) {
            const part = await file.read(buffer, bytesRead, buffer.length - bytesRead, bytesRead);
            if (part.bytesRead === 0) break;
            bytesRead += part.bytesRead;
          }
          if (bytesRead > maxBytes) throw bad('Approved export exceeds the supported size.', 422);
          const feedData = JSON.parse(buffer.subarray(0, bytesRead).toString('utf8').replace(/^\uFEFF/, ''));
          if (!Array.isArray(feedData) || feedData.length > maxListings) throw bad('Approved export must contain up to 100 listings.', 422);
          return feedData.map((entry, index) => {
            try { return normalizeListing(entry, this.id); }
            catch (error) { throw bad('Approved export listing ' + (index + 1) + ': ' + error.message, 422); }
          });
        } finally {
          await file.close();
        }
      } catch (error) {
        if (error.status) throw error;
        throw bad('The approved export is missing, unreadable or invalid JSON.', 422);
      }
    }
  };
  const providers = new Map([[manual.id, manual], [feed.id, feed]]);
  return {
    describe: () => [...providers.values()].map(({ id, label, available, capabilities }) => ({ id, label, available, capabilities })),
    discover(id, input) {
      const provider = providers.get(id);
      if (!provider) throw bad('Unknown job provider.', 404);
      return provider.discover(input);
    }
  };
}

module.exports = { createProviders };
