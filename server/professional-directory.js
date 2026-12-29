const DIRECTORY_SORTS = Object.freeze({
  popular: 'rankScore DESC, u.id DESC',
  name: 'p.first_name ASC, p.last_name ASC, u.id ASC',
  newest: 'u.created_at DESC, u.id DESC',
  organizations: 'organizationCount DESC, rankScore DESC, u.id DESC'
});

export function createProfessionalDirectoryPlan(input = {}) {
  const query = typeof input.q === 'string' ? input.q.trim().slice(0, 100) : '';
  const sort = typeof input.sort === 'string' ? input.sort.trim().toLowerCase() || 'popular' : 'popular';
  if (!Object.hasOwn(DIRECTORY_SORTS, sort)) return { error: 'Choose a valid directory sort order.' };
  return {
    query,
    sort,
    like: query ? `%${query}%` : null,
    orderBy: DIRECTORY_SORTS[sort]
  };
}
