import React from 'react';
import {create,act} from 'react-test-renderer';
import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import PlatformDashboard from '../src/components/platform-owner/PlatformDashboard.jsx';
const source=readFileSync('src/pages/PlatformOwnerPortal.jsx','utf8');
describe('Platform Owner startup performance',()=>{
 it('renders a usable dashboard shell before metrics return without showing fake financial zeros',()=>{
  let tree;
  act(()=>{tree=create(<PlatformDashboard data={{}} pending onNavigate={()=>{}}/>);});
  const content=JSON.stringify(tree.toJSON());
  expect(content).toContain('Platform overview');
  expect(content).toContain('Unavailable');
  expect(tree.root.findByProps({'aria-busy':true})).toBeTruthy();
  expect(tree.root.findByProps({'aria-label':'Platform overview'}).findAllByType('button')).toHaveLength(4);
  act(()=>tree.unmount());
 });
 it('keeps authorization and fresh reads but bounds page data requests',()=>{
  expect(source).toContain('PLATFORM_OWNER_AUTH_TIMEOUT');
  expect(source).toContain('PLATFORM_OWNER_DATA_TIMEOUT');
  expect(source).toContain("ownerRead(platformOwnerApi.dashboard())");
  expect(source).toContain('staleTime: 30000');
  expect(source).toContain("enabled: ownerReady && (active === 'dashboard' || active === 'reports')");
  expect(source).toContain('pending={dashboard.isFetching && !dashboard.data}');
  expect(source).not.toContain("content = dashboard.isLoading ? <Empty text={t.loadingRecords} /> : dashboard.isError ? <QueryError t={t} onRetry={() => dashboard.refetch()} /> : <PlatformDashboard");
 });
 it('splits heavy maintenance screens out of initial page',()=>{
  expect(source).toContain("lazy(() => import('@/components/platform-owner/PlatformDatabaseCleanup'))");
  expect(source).toContain("lazy(() => import('@/components/platform-owner/PlatformERPIntegrity'))");
  expect(source).toContain('<Suspense fallback=');
 });
});
