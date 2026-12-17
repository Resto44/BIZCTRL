// @vitest-environment jsdom
import React from 'react';
import { act, create } from 'react-test-renderer';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/analyticsRuntime', () => ({ analytics: { enabled: true, update: vi.fn() } }));
vi.mock('@/lib/LanguageContext', () => ({ useLanguage: () => ({ lang: 'en', dir: 'ltr' }) }));
vi.mock('@/lib/googleAds', async importOriginal => ({
  ...await importOriginal(), adsAvailable: true, syncGoogleAds: vi.fn(),
}));
vi.mock('react-router-dom', () => ({ useLocation: () => ({ pathname: '/', search: '', hash: '' }) }));
vi.mock('@/lib/tiktokPixel', () => ({
  TIKTOK_MARKETING_CONSENT_KEY: 'bizctrl.marketing-consent.v1',
  createTikTokPixel: () => ({ enabled: true, update: vi.fn() }),
}));
import { measurementBlocked } from '../src/lib/cookiePreferences';
import TikTokPixel, { MarketingPrivacyButton } from '../src/components/TikTokPixel';

const key = 'bizctrl.marketing-consent.v1';
let tree;
const mount = () => act(() => { tree = create(<><TikTokPixel /><MarketingPrivacyButton /></>); });
const banner = () => tree.root.findAllByProps({ 'aria-label': 'Cookie preferences' });
const choose = (text) => act(() => tree.root.findAllByType('button').find(b => b.props.children === text).props.onClick());
beforeEach(() => localStorage.clear());
afterEach(() => act(() => tree?.unmount()));

describe('Remembered marketing choices', () => {
  it.each([['Allow all', 'granted'], ['Essential only', 'denied']])(
    'hides the banner after %s and keeps it hidden when mounted again', (label, value) => {
      mount();
      expect(banner()).toHaveLength(1);
      choose(label);
      expect(localStorage.getItem(key)).toBe(value);
      expect(banner()).toHaveLength(0);
      act(() => tree.unmount());
      mount();
      expect(banner()).toHaveLength(0);
      expect(tree.root.findAllByType('button')).toHaveLength(1);
      expect(tree.root.findByType('button').props.className).not.toContain('fixed');
    }
  );
  it('lets a returning visitor reopen preferences and withdraw consent through the footer', () => {
    localStorage.setItem(key, 'granted');
    mount();
    choose('Cookie preferences');
    expect(banner()).toHaveLength(1);
    choose('Essential only');
    expect(localStorage.getItem(key)).toBe('denied');
    expect(banner()).toHaveLength(0);
  });
  it('dismisses an open banner when another tab saves a choice', () => {
    mount();
    act(() => {
      localStorage.setItem(key, 'denied');
      window.dispatchEvent(new StorageEvent('storage', { key, newValue: 'denied' }));
    });
    expect(banner()).toHaveLength(0);
  });
});

it('offers Ads consent to legacy visitors without assuming a grant', async () => {
  const ads = await import('@/lib/googleAds');
  localStorage.setItem(key, 'granted');
  mount();
  expect(banner()).toHaveLength(1);
  expect(localStorage.getItem(ads.ADS_CHOICE)).toBeNull();
  choose('Essential only');
  expect(localStorage.getItem(ads.ADS_CHOICE)).toBe('denied');
  expect(banner()).toHaveLength(0);
});

it('keeps analytics independent from advertising and withdraws both without clearing the ERP session', () => {
  const ga = 'bizctrl.analytics-consent.v1';
  localStorage.setItem('session', 'keep');
  mount();
  const inputs = tree.root.findAllByType('input');
  expect(inputs.map(i => i.props.checked)).toEqual([false, false]);
  act(() => inputs[0].props.onChange({target: {checked: true}}));
  expect(localStorage.getItem(ga)).toBeNull();
  choose('Save choices');
  expect(localStorage.getItem(ga)).toBe('granted');
  expect(localStorage.getItem(key)).toBe('denied');
  choose('Cookie preferences');
  expect(tree.root.findAllByType('input').map(i => i.props.checked)).toEqual([true, false]);
  choose('Essential only');
  expect(localStorage.getItem(ga)).toBe('denied');
  expect(localStorage.getItem('session')).toBe('keep');
});
it('shows a storage failure and permits dismissal', () => {
  mount();
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('blocked'); });
  try {
    choose('Allow all');
    expect(tree.root.findAllByProps({role: 'alert'})).toHaveLength(1);
    expect(localStorage.getItem(key)).toBeNull();
    expect(measurementBlocked()).toBe(true);
    choose('Close');
    expect(banner()).toHaveLength(0);
  } finally { write.mockRestore(); }
  choose('Cookie preferences');
  choose('Essential only');
  expect(measurementBlocked()).toBe(false);
});

it('allows advertising independently and synchronizes withdrawal in another tab', () => {
  mount();
  act(() => tree.root.findAllByType('input')[1].props.onChange({target: {checked: true}}));
  choose('Save choices');
  expect(localStorage.getItem('bizctrl.analytics-consent.v1')).toBe('denied');
  expect(localStorage.getItem(key)).toBe('granted');
  expect(localStorage.getItem('bizctrl.google-ads-consent.v1')).toBe('granted');
  choose('Cookie preferences');
  act(() => {
    localStorage.setItem(key, 'denied');
    window.dispatchEvent(new StorageEvent('storage', {key}));
  });
  choose('Cookie preferences');
  expect(tree.root.findAllByType('input').map(i => i.props.checked)).toEqual([false, false]);
});
