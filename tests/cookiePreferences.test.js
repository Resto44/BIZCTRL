import { expect, it } from 'vitest';
import { clearOptionalCookies, persistChoices } from '../src/lib/cookiePreferences';

it.each([[true,false,['_gcl_aw','_ttp','ttcsid_X']], [false,true,['_ga','_ga_TEST','_gid']],
  [false,false,['_ga','_ga_TEST','_gid','_gcl_aw','_ttp','ttcsid_X']]])('cleans only withdrawn categories %s %s', (ga, ads, expected) => {
  const writes = [];
  const doc = {
    get cookie() { return 'session=x; _ga=x; _ga_TEST=x; _gid=x; _gcl_aw=x; _ttp=x; ttcsid_X=x; _gateway=x; pos=x'; },
    set cookie(v) { writes.push(v); },
  };
  clearOptionalCookies(doc, 'mybizctrl.site', ga, ads);
  expect([...new Set(writes.map(v => v.split('=')[0]))]).toEqual(expected);
  expect(writes.every(v => v.includes('Max-Age=0;Path=/') && v.endsWith('SameSite=Lax;Secure'))).toBe(true);
});

it('does not leave a partial grant if a write fails', () => {
  const data = new Map();
  const storage = {
    setItem(k,v) { if (k === 'ads') throw Error('quota'); data.set(k,v); },
    removeItem(k) { data.delete(k); },
    getItem(k) { return data.get(k); },
  };
  expect(persistChoices(storage, [['stats','granted'],['ads','granted']])).toBe(false);
  expect([...data.values()]).not.toContain('granted');
});
