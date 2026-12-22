// The kinds of organisation the platform serves. The keys are stored on School.orgType.
const ORG_TYPES = ['school', 'nursery', 'islamiyya', 'tutorial', 'vocational', 'ict'];
const DEFAULT_ORG_TYPE = 'school';

const isOrgType = (value) => typeof value === 'string' && ORG_TYPES.includes(value);
const normalizeOrgType = (value) => (isOrgType(value) ? value : DEFAULT_ORG_TYPE);

module.exports = { ORG_TYPES, DEFAULT_ORG_TYPE, isOrgType, normalizeOrgType };
