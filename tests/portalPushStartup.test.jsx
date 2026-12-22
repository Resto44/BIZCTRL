// @vitest-environment jsdom
import React from 'react';
import {act,create} from 'react-test-renderer';
import {expect,it,vi} from 'vitest';
import Portal from '@/components/notifications/PortalPushSettings';
import Wallet from '@/components/wallet-banking/WalletPushSettings';
const push = vi.hoisted(()=>vi.fn(async()=>({publicKey:'test'})));
vi.mock('@/lib/ownerPush',()=>({
  pushSupported:()=>true, currentPushSubscription:async()=>null, pushRequest:push,
  applicationKey:vi.fn(),syncWalletPushLanguage:vi.fn(),
}));
it.each([[Portal,'erp-portal-push'],[Wallet,'wallet-push']])('defers enrollment configuration until expanded for %s',async (Panel,endpoint)=>{
  push.mockClear();
  let view;
  await act(async()=>{view=create(<Panel restaurantId="test" role="manager"/>);});
  expect(push).not.toHaveBeenCalled();
  await act(async()=>{view.root.findByType('details').props.onToggle({currentTarget:{open:true}});});
  expect(push).toHaveBeenCalledWith('config',undefined,endpoint);
  await act(async()=>{view.unmount();});
});
