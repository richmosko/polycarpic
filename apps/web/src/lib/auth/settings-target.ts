import { LINK_NOTICES } from './notice.ts';

const TARGET = '/settings/second-step';

/**
 * Where /settings goes (POLY-88, seceng under O3): a fixed path, plus `link` only when it appears exactly once with one of the four values. The
 * value written is the list's own, never the request's, and every other key is dropped.
 */
export function settingsTarget(query: URLSearchParams): string {
  const given = query.getAll('link');
  const kept = given.length === 1 ? LINK_NOTICES.find((v) => v === given[0]) : undefined;
  return kept ? `${TARGET}?link=${kept}` : TARGET;
}
