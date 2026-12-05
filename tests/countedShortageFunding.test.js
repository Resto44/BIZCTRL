import { describe, expect, it } from 'vitest';
import { buildCountedShortageFundingChoices as build } from '../src/lib/closing/CountedShortageFunding';
const wallet = (id, availableBalance, currency = 'SAR') => ({id, availableBalance, currency, verified:true});
const base = {expectedCash:345,actualCash:25,cashContextReady:true,currency:'SAR',role:'owner',restaurantWallet:wallet('branch',500),ownerWallet:wallet('owner',400)};
const enabled = result => result.choices.map(c=>c.enabled);
describe('counted shortage settlement preview',()=>{
 it('keeps the original 320 SAR count difference and enables verified wallets',()=>{
   const result=build(base);
   expect(result.shortage).toBe(320);
   expect(enabled(result)).toEqual([true,true,false]);
   expect(result.choices.map(c=>c.source)).toEqual(['restaurant','treasury','owner']);
 });
 it('allows actual owner cash only with explicitly verified zero owner balances',()=>{
   expect(enabled(build({...base,ownerWallet:wallet('owner',0),ownerWallets:[wallet('owner',0)]}))).toEqual([true,false,true]);
   expect(enabled(build({...base,ownerWallet:wallet('owner',0)}))).toEqual([true,false,false]);
   expect(enabled(build({...base,ownerWallet:wallet('owner',0),ownerWallets:[wallet('owner',0),wallet('other',100)]}))).toEqual([true,false,false]);
   expect(enabled(build({...base,ownerWallet:wallet('owner',0),ownerWallets:[wallet('owner',0),wallet('other',-1)]}))).toEqual([true,false,false]);
   expect(enabled(build({...base,ownerWallet:wallet('owner',0),ownerWallets:[wallet('owner',0),wallet('other',null)]}))).toEqual([true,false,false]);
   expect(enabled(build({...base,ownerWallet:wallet('owner',100),ownerWallets:[wallet('owner',100)]}))).toEqual([true,false,false]);
   expect(enabled(build({...base,ownerWallet:undefined}))).toEqual([true,false,false]);
   expect(enabled(build({...base,ownerWallet:wallet('owner',0,'USD')}))).toEqual([true,false,false]);
 });
 it('does not treat unverified counts, negative ledger, balanced cash, or overage as shortage funding',()=>{
   for(const change of [{cashContextReady:false},{actualCash:null},{expectedCash:-100},{actualCash:345},{actualCash:400}])
     expect(enabled(build({...base,...change}))).toEqual([false,false,false]);
 });
 it('requires owner authority, exact currency and sufficient funds for wallet choices',()=>{
   expect(enabled(build({...base,role:'manager'}))).toEqual([false,false,false]);
   expect(enabled(build({...base,restaurantWallet:wallet('branch',319.99),ownerWallet:wallet('owner',320)}))).toEqual([false,true,false]);
 });
 it('calculates cents without rounding away differences',()=>{
   expect(build({...base,expectedCash:345.01,actualCash:25.02}).shortage).toBe(319.99);
   expect(build({...base,actualCash:25.001}).shortage).toBeNull();
 });
});
