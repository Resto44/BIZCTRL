import {describe,it,expect} from 'vitest';
import {resolveSupplierScan} from '../src/lib/purchaseInvoiceBrands.js';

describe('supplier barcode scan',()=>{
 const milk={id:'p1',barcode:'000742',sku:'SKU-1',is_active:true};
 const rice={id:'p2',barcode:'000991',sku:'SKU-2',is_active:true};
 it('preserves zeros and supports Arabic/Persian digits',()=>{
  expect(resolveSupplierScan([milk,rice],'۰۰۰۷۴۲')).toEqual({status:'found',product:milk});
  expect(resolveSupplierScan([milk,rice],'742').status).toBe('missing');
  expect(resolveSupplierScan([milk,rice],'sku-2').product).toEqual(rice);
 });
 it('does not accept codes outside the supplier catalog or inactive products',()=>{
  expect(resolveSupplierScan([rice],'000742').status).toBe('missing');
  expect(resolveSupplierScan([{...milk,is_active:false}],'000742').status).toBe('missing');
 });
 it('matches UPC-A from the camera to the equivalent valid EAN-13 in the supplier catalog',()=>{
  const ean={...milk,barcode:'0036000291452'};
  expect(resolveSupplierScan([ean],'036000291452')).toEqual({status:'found',product:ean});
  expect(resolveSupplierScan([ean],'(01)00036000291452')).toEqual({status:'found',product:ean});
  expect(resolveSupplierScan([ean,{...rice,barcode:'036000291452'}],'036000291452').status).toBe('ambiguous');
  expect(resolveSupplierScan([{...ean,barcode:'0036000291453'}],'036000291453').status).toBe('missing');
  expect(resolveSupplierScan([{...rice,sku:'0036000291452'}],'036000291452').status).toBe('missing');
 });
 it('does not discard embedded lot, expiry, serial or weight while adding invoice units',()=>{
  const ean={...milk,barcode:'0036000291452'};
  for(const detail of ['(10)LOT-A','(17)271231','(21)S1','(3102)000125']){
   expect(resolveSupplierScan([ean],'(01)00036000291452'+detail).status).toBe('receivingRequired');
  }
 });
 it('refuses ambiguous or invalid codes',()=>{
  expect(resolveSupplierScan([milk,{...rice,barcode:milk.barcode}],'000742').status).toBe('ambiguous');
  expect(resolveSupplierScan([milk],'').status).toBe('invalid');
  expect(resolveSupplierScan([milk],'abc\x1ddef').status).toBe('invalid');
 });
});
