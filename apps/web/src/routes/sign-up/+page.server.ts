import { signUpNotice } from '../../lib/auth/notice';
import { signInOptions } from '../../lib/auth/providers.server';
import type { PageServerLoad } from './$types';

// The invitation token sits in this page's query string (POLY-87 S9): no referrer leaves the page, and nothing caches it. The load says only that
// a token came with the link; its value is never put in the page's data.
export const load: PageServerLoad = ({ url, setHeaders }) => {
  setHeaders({ 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' });
  const options = signInOptions();
  const notice = signUpNotice(url.searchParams);
  return {
    ...options,
    held: !notice && (url.searchParams.get('invitation') ?? '') !== '',
    notice: notice && options.providers.includes(notice.provider) ? notice : null,
  };
};
