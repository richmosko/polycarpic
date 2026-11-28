import { describe, expect, it } from 'vitest';
import { settingsTarget } from './settings-target.ts';

const target = (s: string) => settingsTarget(new URLSearchParams(s));

describe('/settings goes to a fixed path', () => {
  it('keeps each of the four link values', () => {
    for (const v of ['ok', 'refused', 'provider', 'timeout']) expect(target(`link=${v}`)).toBe(`/settings/second-step?link=${v}`);
  });
  it('drops every other value, a duplicate, and every other key', () => {
    for (const s of ['', 'link=nope', 'link=OK', 'link=ok%00', 'link=ok+', 'link=ok&link=ok', 'next=//evil.example', 'setup=1']) expect(target(s), s).toBe('/settings/second-step');
    expect(target('link=ok&next=https://evil.example')).toBe('/settings/second-step?link=ok');
  });
});
