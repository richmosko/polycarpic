// The last-viewed entity, a per-device hint written by the browser the way `sidebar:state` is (POLY-133 R5). Never an authority: the
// server reads it only against the user's own entity list. No Domain; Secure on https.
import { ENTITY_HINT } from './shell-data';

export function writeEntityHint(id: string): void {
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${ENTITY_HINT}=${id}; Path=/; SameSite=Lax; Max-Age=31536000${secure}`;
}
