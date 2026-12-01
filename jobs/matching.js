const { bad, list, number, date, normal, tokens, workArrangements } = require('./listing');

const modes = ['strict', 'related', 'explore'];
const thresholdDefaults = { discover: 70, prepare: 80, submit: 90 };
const listConstraints = ['locations', 'employmentTypes', 'industries', 'excludedIndustries', 'excludedEmployers',
  'allowedShifts', 'excludedShifts', 'confirmedGaps'];
const numberConstraints = { minimumSalaryAudAnnual: 1_000_000_000, minimumHours: 168, maximumHours: 168, maximumTravelKm: 40000 };

function settingsFrom(input = {}, fallbackMode = 'related') {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw bad('Job settings are required.');
  const mode = input.mode ?? (modes.includes(fallbackMode) ? fallbackMode : 'related');
  if (!modes.includes(mode)) throw bad('Choose a valid discovery mode.');
  if (input.thresholds != null && (typeof input.thresholds !== 'object' || Array.isArray(input.thresholds))) throw bad('Invalid thresholds.');
  const thresholds = {};
  for (const [key, fallback] of Object.entries(thresholdDefaults)) {
    const value = input.thresholds?.[key] ?? fallback;
    if (!Number.isInteger(value) || value < 0 || value > 100) throw bad('Thresholds must be whole numbers from 0 to 100.');
    thresholds[key] = value;
  }
  const raw = input.constraints ?? {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw bad('Invalid constraints.');
  const constraints = Object.fromEntries(listConstraints.map(key => [key, list(raw[key], key)]));
  for (const [key, maximum] of Object.entries(numberConstraints)) constraints[key] = number(raw[key], key, maximum);
  constraints.earliestStart = date(raw.earliestStart, 'Earliest start date');
  constraints.workArrangements = list(raw.workArrangements, 'Work arrangements');
  if (!constraints.workArrangements.every(value => workArrangements.includes(value))) throw bad('Choose valid work arrangements.');
  if (constraints.minimumHours !== null && constraints.maximumHours !== null && constraints.minimumHours > constraints.maximumHours) {
    throw bad('Minimum hours cannot exceed maximum hours.');
  }
  return { mode, thresholds, constraints };
}

const brisbaneDate = new Intl.DateTimeFormat('en', {
  timeZone: 'Australia/Brisbane', year: 'numeric', month: '2-digit', day: '2-digit'
});

function todayInBrisbane() {
  const parts = brisbaneDate.formatToParts(new Date());
  const fields = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return [fields.year, fields.month, fields.day].join('-');
}
function entries(value) {
  return String(value || '').split(/[\n;,]+/).map(entry => entry.trim()).filter(Boolean);
}
function hasPhrase(haystack, needle) {
  const value = normal(needle);
  return Boolean(value) && (' ' + normal(haystack) + ' ').includes(' ' + value + ' ');
}
function identical(left, right) {
  const value = normal(left);
  return Boolean(value) && value === normal(right);
}
function overlap(needle, values) {
  const targets = tokens(needle);
  if (!targets.size) return 0;
  const evidence = tokens(values.join(' '));
  return [...targets].filter(word => evidence.has(word)).length / targets.size;
}
function positive(lines) {
  return lines.flatMap(entries).filter(line => !/\b(?:no|not|never|without|lack(?:ing)?|unlicensed|expired)\b/i.test(line));
}
function requirementEvidence(values, gaps) {
  const facts = values.map(value => ' ' + normal(value) + ' ');
  const evidence = tokens(values.join(' '));
  const cache = new Map();
  return requirements => requirements.map(requirement => {
    if (!cache.has(requirement)) {
      const value = normal(requirement);
      const targets = tokens(requirement);
      const state = value && gaps.has(value) ? 'conflict' :
        value && facts.some(fact => fact.includes(' ' + value + ' ')) ? 'strong' :
        targets.size && [...targets].filter(word => evidence.has(word)).length / targets.size >= 0.5 ? 'partial' : 'unknown';
      cache.set(requirement, state);
    }
    return { requirement, state: cache.get(requirement) };
  });
}
function preferenceEvidence(actual, preferred) {
  if (!actual || !preferred.length) return 'unknown';
  return preferred.some(value => identical(value, actual)) ? 'strong' :
    preferred.some(value => hasPhrase(actual, value) || hasPhrase(value, actual)) ? 'partial' : 'unknown';
}

function hardCriteria(listing, settings) {
  const c = settings.constraints;
  const checks = [];
  const add = (name, state, detail) => checks.push({ name, state, detail });
  const allowed = (name, actual, values) => {
    if (!values.length) return;
    const state = !actual ? 'unknown' : values.some(value => identical(value, actual)) ? 'pass' : 'conflict';
    add(name, state, actual || 'The advertisement does not specify this value.');
  };
  const excluded = (name, actual, values) => {
    if (!values.length) return;
    const state = !actual ? 'unknown' : values.some(value => identical(value, actual)) ? 'conflict' : 'pass';
    add(name, state, actual || 'The advertisement does not specify this value.');
  };
  allowed('Geographic boundaries', listing.location, c.locations);
  allowed('Employment types', listing.employmentType, c.employmentTypes);
  allowed('Required industries', listing.industry, c.industries);
  excluded('Excluded industries', listing.industry, c.excludedIndustries);
  excluded('Excluded employers', listing.employer, c.excludedEmployers);
  allowed('Work arrangement', listing.workArrangement, c.workArrangements);
  if (c.allowedShifts.length || c.excludedShifts.length) {
    const excludedShift = listing.shifts.some(shift => c.excludedShifts.some(value => identical(value, shift)));
    const outsideAllowed = c.allowedShifts.length && listing.shifts.some(shift => !c.allowedShifts.some(value => identical(value, shift)));
    add('Shift restrictions', !listing.shifts.length ? 'unknown' : excludedShift || outsideAllowed ? 'conflict' : 'pass',
      listing.shifts.join(', ') || 'The advertisement does not specify shifts.');
  }
  if (c.minimumSalaryAudAnnual !== null) {
    const { salaryMinAudAnnual: min, salaryMaxAudAnnual: max } = listing;
    const state = min !== null && min >= c.minimumSalaryAudAnnual ? 'pass' :
      max !== null && max < c.minimumSalaryAudAnnual ? 'conflict' : 'unknown';
    add('Minimum remuneration', state, min === null && max === null ? 'No comparable annual AUD salary is listed.' :
      'Advertised annual AUD pay: ' + (min ?? 'lower bound unknown') + ' to ' + (max ?? 'upper bound unknown') + '.');
  }
  if (c.minimumHours !== null || c.maximumHours !== null) {
    const hours = listing.hoursPerWeek;
    const outside = hours < (c.minimumHours ?? 0) || hours > (c.maximumHours ?? 168);
    add('Weekly hours', hours === null ? 'unknown' : outside ? 'conflict' : 'pass',
      hours === null ? 'The advertisement does not specify weekly hours.' : hours + ' hours per week.');
  }
  if (c.maximumTravelKm !== null) {
    add('Travel limit', listing.travelKm === null ? 'unknown' : listing.travelKm > c.maximumTravelKm ? 'conflict' : 'pass',
      listing.travelKm === null ? 'The advertisement does not specify comparable travel distance.' : listing.travelKm + ' km.');
  }
  if (c.earliestStart) {
    add('Availability', !listing.requiredStart ? 'unknown' : listing.requiredStart < c.earliestStart ? 'conflict' : 'pass',
      listing.requiredStart || 'The advertisement does not specify a required start date.');
  }
  return checks;
}

function prepareEvaluation(profile, settings, today = todayInBrisbane()) {
  const career = profile.career || {};
  const preferences = profile.preferences || {};
  const directions = profile.directions || [];
  const titles = [...entries(preferences.preferredTitles), ...directions.map(direction => direction.title)].filter(Boolean);
  const objectives = positive([career.objectives, ...directions.map(direction => direction.objectives)]);
  const industries = [...entries(preferences.preferredIndustries), ...directions.flatMap(direction => entries(direction.industries))];
  const skills = positive([career.skills, career.transferableSkills, career.achievements]);
  const experience = positive([career.employment, career.industries, career.achievements]);
  const qualifications = positive([career.qualifications, career.licenses, career.education]);
  const allFacts = [...skills, ...experience, ...qualifications];
  const gaps = new Set(settings.constraints.confirmedGaps.map(normal));
  const evidence = {
    experience: requirementEvidence(experience, gaps),
    qualifications: requirementEvidence(qualifications, gaps),
    facts: requirementEvidence(allFacts, gaps),
    skills: requirementEvidence(skills, gaps)
  };
  return listing => evaluateListing(listing, settings, today, {
    hasCareer: Boolean(profile.career), titles, objectives, industries, preferences, evidence
  });
}

function evaluateListing(listing, settings, today, context) {
  const { hasCareer, titles, objectives, industries, preferences, evidence } = context;
  const title = titles.some(value => identical(value, listing.title)) ? 'strong' :
    titles.some(value => overlap(listing.title, [value]) >= 0.5) ? 'partial' : 'unknown';
  const criteria = [
    { name: 'Career direction and job title', weight: 24, items: [{ requirement: listing.title, state: title }] },
    { name: 'Relevant experience', weight: 15, items: evidence.experience(listing.experience) },
    { name: 'Qualifications', weight: 15, items: evidence.qualifications(listing.qualifications) },
    { name: 'Essential requirements', weight: 17, items: evidence.facts(listing.essential) },
    { name: 'Desirable requirements', weight: 5, items: evidence.facts(listing.desirable) },
    { name: 'Professional and transferable skills', weight: 12, items: evidence.skills(listing.skills) },
    { name: 'Location', weight: 5, items: listing.location && entries(preferences.locations).length ?
      [{ requirement: listing.location, state: preferenceEvidence(listing.location, entries(preferences.locations)) }] : [] },
    { name: 'Employment preferences', weight: 4, items: [
      ...[[listing.industry, industries], [listing.employmentType, entries(preferences.employmentTypes)],
        [listing.workArrangement, entries(preferences.workArrangement)]].filter(([value, preferred]) => value && preferred.length)
        .map(([value, preferred]) => ({ requirement: value, state: preferenceEvidence(value, preferred) }))
    ] },
    { name: 'Career objectives', weight: 3, items: objectives.length ? [{ requirement: listing.title,
      state: objectives.some(value => hasPhrase(value, listing.title)) ? 'strong' :
        overlap(listing.title, objectives) >= 0.5 ? 'partial' : 'unknown' }] : [] }
  ];
  const hard = hardCriteria(listing, settings);
  if (settings.constraints.earliestStart && listing.requiredStart) {
    const start = hard.find(check => check.name === 'Availability');
    criteria.push({ name: 'Availability', weight: 3, items: [{ requirement: listing.requiredStart,
      state: start.state === 'pass' ? 'strong' : 'conflict' }] });
  }
  let numerator = 0;
  let denominator = 0;
  for (const criterion of criteria) {
    if (!criterion.items.length) continue;
    denominator += criterion.weight;
    numerator += criterion.weight * criterion.items.reduce((sum, item) => sum +
      (item.state === 'strong' ? 1 : item.state === 'partial' ? 0.5 : 0), 0) / criterion.items.length;
  }
  const score = Math.round(100 * numerator / denominator);
  const modeMatches = settings.mode === 'explore' || title === 'strong' ||
    (settings.mode === 'related' && (title === 'partial' || criteria
      .filter(criterion => ['Relevant experience', 'Professional and transferable skills'].includes(criterion.name))
      .some(criterion => criterion.items.some(item => ['strong', 'partial'].includes(item.state)))));
  const requiredEvidence = [...criteria[2].items, ...criteria[3].items];
  const confirmedGap = requiredEvidence.some(item => item.state === 'conflict');
  const requirementsMissing = requiredEvidence.length === 0;
  const verificationRequired = !hasCareer || requirementsMissing || hard.some(item => item.state === 'unknown') || requiredEvidence.some(item => item.state !== 'strong');
  const closed = Boolean(listing.closing && listing.closing < today);
  const excluded = hard.some(item => item.state === 'conflict') || confirmedGap;
  return { score, scoreBasis: { earned: Number(numerator.toFixed(1)), available: denominator }, criteria, hard, modeMatches, closed, excluded, verificationRequired, requirementsMissing };
}

function outcomes(result, thresholds) {
  const available = !result.excluded && !result.closed;
  return Object.fromEntries(Object.entries(thresholds).map(([key, threshold]) => {
    const met = result.score >= threshold;
    const eligible = met && available && (key === 'discover' ? result.modeMatches : !result.verificationRequired);
    return [key, { threshold, met, eligible }];
  }));
}

function evaluate(listing, profile, settings, today) {
  return prepareEvaluation(profile, settings, today)(listing);
}

module.exports = { settingsFrom, todayInBrisbane, evaluate, outcomes, prepareEvaluation };
