const { createHash } = require('node:crypto');

function bad(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function text(value, label, max, required = false) {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) {
    throw bad(label + ' must contain ' + (required ? '1 to ' : 'up to ') + max + ' characters.');
  }
  return value.trim();
}

function list(value, label, max = 160) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 25) throw bad(label + ' must contain up to 25 entries.');
  return [...new Set(value.map(item => text(item, label, max, true)))];
}

function number(value, label, max = 1_000_000_000) {
  if (value == null) return null;
  if (!Number.isFinite(value) || value < 0 || value > max) throw bad(label + ' must be between 0 and ' + max + '.');
  return value;
}

function choice(value, label, options) {
  if (value == null || value === '') return '';
  if (!options.includes(value)) throw bad('Choose a valid ' + label + '.');
  return value;
}

function date(value, label) {
  if (value == null || value === '') return '';
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
    throw bad(label + ' must be a valid calendar date.');
  }
  return value;
}

function normal(value) {
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const stopWords = new Set(['the', 'and', 'for', 'this', 'that', 'with', 'from', 'have', 'will', 'your', 'you', 'are', 'has', 'into', 'their', 'our', 'about', 'under', 'must', 'can']);
function tokens(value) {
  return new Set(normal(value).split(' ').filter(word => word.length > 1 && !stopWords.has(word)));
}

function parseUrl(value, label, required = false) {
  const input = text(value, label, 2048, required);
  if (!input) return '';
  try {
    const result = new URL(input);
    if (!['http:', 'https:'].includes(result.protocol) || result.username || result.password) throw Error();
    return result.href;
  } catch {
    throw bad(label + ' must be a valid HTTP or HTTPS URL without credentials.');
  }
}

const workArrangements = ['onsite', 'hybrid', 'remote'];
const methods = ['external-link', 'email', 'other'];
function normalizeListing(input, provider) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw bad('An advertisement is required.');
  const result = {
    provider,
    externalId: text(input.externalId, 'Source listing identifier', 160),
    sourceLabel: text(input.sourceLabel, 'Source name', 80) || (provider === 'manual' ? 'Manual import' : 'Approved feed'),
    originalUrl: parseUrl(input.originalUrl, 'Advertisement URL', true),
    applicationUrl: parseUrl(input.applicationUrl, 'Application URL'),
    applicationMethod: choice(input.applicationMethod, 'application method', methods) || 'external-link',
    title: text(input.title, 'Job title', 180, true),
    employer: text(input.employer, 'Employer', 180),
    location: text(input.location, 'Location', 180),
    industry: text(input.industry, 'Industry', 120),
    employmentType: text(input.employmentType, 'Employment type', 80),
    description: text(input.description, 'Description', 15000),
    essential: list(input.essential, 'Essential requirements'),
    desirable: list(input.desirable, 'Desirable requirements'),
    qualifications: list(input.qualifications, 'Qualifications'),
    skills: list(input.skills, 'Skills'),
    experience: list(input.experience, 'Experience'),
    shifts: list(input.shifts, 'Shifts', 80),
    workArrangement: choice(input.workArrangement, 'work arrangement', workArrangements),
    published: date(input.published, 'Publication date'),
    closing: date(input.closing, 'Closing date'),
    requiredStart: date(input.requiredStart, 'Required start'),
    salaryMinAudAnnual: number(input.salaryMinAudAnnual, 'Minimum annual AUD salary'),
    salaryMaxAudAnnual: number(input.salaryMaxAudAnnual, 'Maximum annual AUD salary'),
    hoursPerWeek: number(input.hoursPerWeek, 'Weekly hours', 168),
    travelKm: number(input.travelKm, 'Travel distance', 40000),
    reference: text(input.reference, 'Employer vacancy reference', 160),
    employerContact: text(input.employerContact, 'Employer contact information', 240)
  };
  if (result.salaryMinAudAnnual !== null && result.salaryMaxAudAnnual !== null &&
      result.salaryMinAudAnnual > result.salaryMaxAudAnnual) throw bad('The minimum salary exceeds the maximum salary.');
  if (result.published && result.closing && result.closing < result.published) throw bad('Closing date precedes publication.');
  return result;
}

function canonicalUrl(value) {
  const url = new URL(value);
  for (const key of [...url.searchParams.keys()]) {
    if (/^utm_/i.test(key) || /^(?:fbclid|gclid|msclkid)$/i.test(key)) url.searchParams.delete(key);
  }
  const names = [...url.searchParams.keys()];
  if (new Set(names).size === names.length) url.searchParams.sort();
  const path = url.pathname;
  return path === '/' && !url.search && !url.hash ? '' : url.host.toLowerCase() + path + url.search + url.hash;
}

function digest(parts) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

function keys(listing) {
  const url = canonicalUrl(listing.originalUrl);
  const details = [listing.title, listing.employer, listing.location].map(normal);
  const namespace = [listing.provider, normal(listing.sourceLabel)];
  return {
    source: digest([...namespace, listing.externalId ? ['id', listing.externalId] :
      url ? ['url', url] : ['details', details, listing.reference, listing.published, listing.closing]]),
    url: url ? digest([url]) : null,
    detail: details.every(Boolean) ? digest(details) : null
  };
}

function likelySame(listing, candidate, addedAt, today) {
  if (listing.provider === candidate.provider && normal(listing.sourceLabel) === normal(candidate.sourceLabel) &&
      listing.externalId && candidate.externalId && listing.externalId !== candidate.externalId) return false;
  if (listing.employmentType && candidate.employmentType && normal(listing.employmentType) !== normal(candidate.employmentType)) return false;
  if (listing.closing && candidate.closing && listing.closing !== candidate.closing) return false;
  if (listing.reference && candidate.reference) return normal(listing.reference) === normal(candidate.reference);
  const previous = candidate.published || addedAt;
  const current = listing.published || today;
  if (Math.abs(Date.parse(previous) - Date.parse(current)) > 14 * 86400000) return false;
  const left = tokens(listing.description);
  const right = tokens(candidate.description);
  if (left.size < 12 || right.size < 12) return false;
  if ((!listing.published || !candidate.published) && normal(listing.description) !== normal(candidate.description)) return false;
  const common = [...left].filter(word => right.has(word)).length;
  return common / new Set([...left, ...right]).size >= 0.8;
}

module.exports = { bad, text, list, number, choice, date, normal, tokens, normalizeListing, canonicalUrl, keys,
  likelySame, digest, workArrangements };
