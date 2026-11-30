import { signInNotice, signInPlainNotice } from '../../lib/auth/notice';
import { signInOptions } from '../../lib/auth/providers.server';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
  const options = signInOptions();
  const notice = signInNotice(url.searchParams);
  // A note naming a provider this instance does not offer is not shown.
  return { ...options, notice: notice && options.providers.includes(notice.provider) ? notice : signInPlainNotice(url.searchParams) };
};
