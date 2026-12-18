// @vitest-environment jsdom
import React from 'react';
import { act } from 'react-dom/test-utils';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import WorkspaceZoom, { useWorkspaceZoom } from '../src/components/layout/WorkspaceZoom';

let root;
function Shell({lang='en'}) {
  const zoom = useWorkspaceZoom();
  return <><WorkspaceZoom lang={lang} {...zoom} /><input defaultValue="draft" /></>;
}
const click = button => act(() => { button.click(); });
const trigger = () => document.querySelector('button[aria-haspopup="dialog"]');
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  localStorage.clear();
  root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('keeps the form mounted, bounds the zoom, and restores the last size across visits', () => {
  act(() => root.render(<Shell />));
  const field = document.querySelector('input');
  field.value = 'unsaved';
  click(trigger());
  const plus = document.querySelector('[aria-label="Zoom in"]');
  for (let i=0; i<5; i++) click(plus);
  expect(plus.disabled).toBe(true);
  expect(document.querySelector('output').textContent).toBe('150%');
  expect(document.querySelector('input').value).toBe('unsaved');
  act(() => root.render(null));
  act(() => root.render(<Shell lang="fa" />));
  expect(trigger().getAttribute('aria-label')).toContain('150%');
  click(trigger());
  const minus = document.querySelector('[aria-label="کوچک‌تر"]');
  for (let i=0; i<7; i++) click(minus);
  expect(minus.disabled).toBe(true);
  expect(document.querySelector('output').textContent).toBe('80%');
  click(document.querySelector('button.bg-primary'));
  expect(document.querySelector('output').textContent).toBe('100%');
  expect(localStorage.getItem('bizctrl.workspace.zoom.v1')).toBeNull();
});

it('ignores invalid preferences and still zooms if storage writes fail', () => {
  localStorage.setItem('bizctrl.workspace.zoom.v1','900');
  vi.spyOn(Storage.prototype,'setItem').mockImplementation(() => { throw Error('blocked'); });
  act(() => root.render(<Shell lang="ar" />));
  expect(trigger().getAttribute('aria-label')).toContain('100%');
  click(trigger());
  click(document.querySelector('[aria-label="تكبير"]'));
  expect(document.querySelector('output').textContent).toBe('110%');
});
