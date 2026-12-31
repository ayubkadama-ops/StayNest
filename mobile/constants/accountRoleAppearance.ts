export type AccountRoleAppearance = {
  label: string;
  color: string;
  softColor: string;
};

const roleAppearances: Record<string, AccountRoleAppearance> = {
  administrator: { label: 'Administrator', color: '#b64a70', softColor: '#f8e9ef' },
  property_owner: { label: 'Property owner', color: '#12a86b', softColor: '#e8f8ef' },
  agent: { label: 'Agent', color: '#d99b18', softColor: '#fff5dc' },
  agency: { label: 'Agency', color: '#168c98', softColor: '#e5f6f7' },
  developer: { label: 'Developer', color: '#7356c5', softColor: '#f0ebff' },
  tenant: { label: 'Tenant', color: '#3978d4', softColor: '#eaf2ff' },
};

const rolePriority = ['administrator', 'property_owner', 'agent', 'agency', 'developer', 'tenant'];

export function getAccountRoleAppearance(roles: readonly string[] = []): AccountRoleAppearance {
  const role = rolePriority.find((candidate) => roles.includes(candidate));
  return role
    ? roleAppearances[role]
    : { label: 'Client', color: '#3978d4', softColor: '#eaf2ff' };
}
