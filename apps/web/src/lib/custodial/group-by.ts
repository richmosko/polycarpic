// The Custodial Accounts group-by choice (POLY-108 ruling O5): a client-written cookie, per device, as sidebar-state.ts writes
// `sidebar:state`. The page load reads it for the first render; any value but 'type' means 'institution'.
export type GroupBy = 'institution' | 'type';

export const GROUP_COOKIE = 'custodial:group';
const MAX_AGE = 31536000;

export function parseGroupBy(value: string | undefined | null): GroupBy {
  return value === 'type' ? 'type' : 'institution';
}

export function writeGroupBy(by: GroupBy): void {
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${GROUP_COOKIE}=${by}; Path=/; SameSite=Lax; Max-Age=${MAX_AGE}${secure}`;
}
