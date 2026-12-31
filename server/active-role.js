const switchableRoles = new Set(['agent', 'property_owner']);

export function canSelectActiveRole(role, roles) {
  return switchableRoles.has(role)
    && roles.includes('agent')
    && roles.includes('property_owner')
    && roles.includes(role);
}

export function resolveActiveRole(sessionRole, roles) {
  return roles.includes(sessionRole) ? sessionRole : roles[0] || null;
}
