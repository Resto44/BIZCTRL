// @vitest-environment jsdom
import React from 'react';
import {act,create} from 'react-test-renderer';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {afterEach,describe,expect,it,vi} from 'vitest';
const mock=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock('@/api/supabaseClient',()=>({supabase:mock}));
import ClosingWalletChoice from '@/components/sales/ClosingWalletChoice';
import {saveClosingSession} from '@/lib/closing/ClosingRepository';
let tree,client;
afterEach(()=>{if(tree)act(()=>tree.unmount());tree=null;client?.clear();sessionStorage.clear();vi.resetAllMocks();});
const payload=(id)=>({restaurant_id:id,branch_id:'branch',date:'2026-10-26',shift:'Morning',cashier_id:'owner',closing_state:'finalized',actual_cash:180,wallet_funding:{source:'treasury',amount:289,source_account_id:'owner-wallet',destination_account_id:'branch-wallet',received:true}});
describe('atomic closing wallet confirmation',()=>{
 it.each(['owner','manager'])('%s selects a wallet without posting any transfer',async(role)=>{
  mock.rpc.mockResolvedValue({data:[{id:'owner-wallet',currency:'SAR',account_type:'cash',available_balance:2000},{id:'branch-wallet',branch_id:'branch',currency:'SAR',account_type:'cash',available_balance:0}]});
  const onChange=vi.fn();client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  await act(async()=>{tree=create(<QueryClientProvider client={client}><ClosingWalletChoice restaurantId="r" branchId="branch" branchKey="main" currency="SAR" expectedCash={-109} actualCash={180} lang="fa" role={role} onChange={onChange}/></QueryClientProvider>);});
  await act(async()=>new Promise(r=>setTimeout(r,30)));
  const choices=tree.root.findAllByProps({role:'radio'});expect(choices).toHaveLength(2);expect(choices[0].props.disabled).toBe(true);
  act(()=>choices[1].props.onClick());expect(onChange).toHaveBeenCalledWith(expect.objectContaining({amount:289,source:'treasury'}));
  expect(mock.rpc.mock.calls.every(([name])=>name==='erp_closing_funding_accounts')).toBe(true);
 });
 it('explains an empty account list and offers refresh without posting funding',async()=>{
  mock.rpc.mockResolvedValue({data:[]});
  client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  const onChange=vi.fn();
  await act(async()=>{tree=create(<QueryClientProvider client={client}><ClosingWalletChoice restaurantId="r" branchId="branch" branchKey="main" currency="SAR" restaurantCurrency="SAR" expectedCash={-1380.7} actualCash={65} lang="en" role="owner" onChange={onChange}/></QueryClientProvider>);});
  await act(async()=>new Promise(r=>setTimeout(r,40)));
  expect(tree.root.findByProps({'data-testid':'closing-wallet-empty'})).toBeTruthy();
  expect(tree.root.findAllByProps({role:'radio'}).every(node=>node.props.disabled)).toBe(true);
  expect(JSON.stringify(tree.toJSON())).toContain('Open Treasury accounts');
  expect(JSON.stringify(tree.toJSON())).toContain('Refresh wallets');
  expect(onChange).not.toHaveBeenCalled();
  expect(mock.rpc.mock.calls.every(([name])=>name==='erp_closing_funding_accounts')).toBe(true);
 });
 it('blocks an ambiguous recorded currency without silently converting funds',async()=>{
  client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  await act(async()=>{tree=create(<QueryClientProvider client={client}><ClosingWalletChoice restaurantId="r" branchId="branch" currency="SAR" restaurantCurrency="$" expectedCash={-1380.7} actualCash={65} lang="en" role="owner" onChange={vi.fn()}/></QueryClientProvider>);});
  expect(tree.root.findByProps({'data-testid':'closing-wallet-currency-mismatch'})).toBeTruthy();
  expect(tree.root.findAllByProps({role:'radio'}).every(node=>node.props.disabled)).toBe(true);
  expect(mock.rpc).not.toHaveBeenCalled();
 });
 it('distinguishes a missing branch cash destination from insufficient owner balance',async()=>{
  mock.rpc.mockResolvedValue({data:[{id:'owner-wallet',currency:'SAR',account_type:'cash',available_balance:2000}]});
  client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  await act(async()=>{tree=create(<QueryClientProvider client={client}><ClosingWalletChoice restaurantId="r" branchId="branch" branchKey="main" currency="SAR" restaurantCurrency="SAR" expectedCash={-1380.7} actualCash={65} lang="en" role="owner" onChange={vi.fn()}/></QueryClientProvider>);});
  await act(async()=>new Promise(r=>setTimeout(r,40)));
  expect(tree.root.findAllByProps({role:'radio'}).every(node=>node.props.disabled)).toBe(true);
  expect(JSON.stringify(tree.toJSON())).toContain('An active branch cash wallet is required');
 });
 it('allows only an owner to explicitly confirm real external cash, without posting on selection',async()=>{
  mock.rpc.mockResolvedValue({data:[]});
  client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  const onChange=vi.fn();
  await act(async()=>{tree=create(<QueryClientProvider client={client}><ClosingWalletChoice restaurantId="r" branchId="branch" currency="SAR" restaurantCurrency="SAR" expectedCash={-1440.7} actualCash={2} lang="en" role="owner" onChange={onChange}/></QueryClientProvider>);});
  const button=()=>tree.root.findByProps({'data-testid':'closing-owner-external-select'});
  expect(button().props.disabled).toBe(true);
  act(()=>tree.root.findByProps({type:'checkbox'}).props.onChange({target:{checked:true}}));
  expect(button().props.disabled).toBe(false);
  act(()=>button().props.onClick());
  expect(onChange).toHaveBeenCalledWith({source:'owner',source_account_id:null,destination_account_id:null,amount:1442.7,received:true});
  expect(mock.rpc.mock.calls.every(([name])=>name==='erp_closing_funding_accounts')).toBe(true);
 });
 it('never exposes external capital contribution to branch managers',async()=>{
  mock.rpc.mockResolvedValue({data:[]});
  client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  await act(async()=>{tree=create(<QueryClientProvider client={client}><ClosingWalletChoice restaurantId="r" branchId="branch" currency="SAR" expectedCash={-100} actualCash={2} lang="en" role="manager" onChange={vi.fn()}/></QueryClientProvider>);});
  expect(tree.root.findAllByProps({'data-testid':'closing-owner-external-cash'})).toHaveLength(0);
 });
 it('does not expose funding choices to other roles',async()=>{
  client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  await act(async()=>{tree=create(<QueryClientProvider client={client}><ClosingWalletChoice restaurantId="r" branchId="branch" currency="SAR" expectedCash={-100} actualCash={85} lang="en" role="employee" onChange={vi.fn()}/></QueryClientProvider>);});
  expect(tree.toJSON()).toBeNull();expect(mock.rpc).not.toHaveBeenCalled();
 });
 it('finalizes through a single atomic RPC and reuses the frozen request after timeout',async()=>{
  mock.rpc.mockResolvedValueOnce({error:{message:'network timeout'}}).mockResolvedValueOnce({data:{closing:{id:'existing',closing_state:'finalized'},idempotent:true}});
  await expect(saveClosingSession({payload:payload('retry'),closingId:'existing',requestId:'request-1'})).rejects.toThrow();
  await saveClosingSession({payload:payload('retry'),closingId:'existing',requestId:'request-2'});
  expect(mock.rpc.mock.calls[0][0]).toBe('erp_finalize_sales_closing_with_funding');
  expect(mock.rpc.mock.calls[1]).toEqual(mock.rpc.mock.calls[0]);
 });
 it('does not silently replace an uncertain transfer with a changed amount',async()=>{
  mock.rpc.mockResolvedValueOnce({error:{message:'timeout'}}).mockResolvedValueOnce({data:{closing:{id:'c'}}});
  const original=payload('conflict');await expect(saveClosingSession({payload:original,closingId:'c'})).rejects.toThrow();
  await expect(saveClosingSession({payload:{...original,actual_cash:200},closingId:'c'})).rejects.toMatchObject({code:'CLOSING_FUNDING_PENDING_RETRY'});
  expect(mock.rpc).toHaveBeenCalledTimes(1);await saveClosingSession({payload:original,closingId:'c'});
 });
 it('allows a corrected request after a definite transaction rejection',async()=>{
  mock.rpc.mockResolvedValueOnce({error:{code:'P0001',message:'CLOSING_FUNDING_PREVIEW_CHANGED'}}).mockResolvedValueOnce({data:{closing:{id:'c'}}});
  await expect(saveClosingSession({payload:payload('rollback'),closingId:'c'})).rejects.toThrow();
  await saveClosingSession({payload:{...payload('rollback'),actual_cash:185},closingId:'c'});expect(mock.rpc).toHaveBeenCalledTimes(2);
 });
});
