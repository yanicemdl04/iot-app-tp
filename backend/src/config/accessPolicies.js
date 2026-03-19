const ROLES = Object.freeze({
  ATHLETE: 'ATHLETE',
  COACH: 'COACH',
  ADMIN: 'ADMIN',
});

const POLICIES = Object.freeze({
  COACH_OR_ADMIN: [ROLES.COACH, ROLES.ADMIN],
  ADMIN_ONLY: [ROLES.ADMIN],
});

module.exports = {
  ROLES,
  POLICIES,
};
