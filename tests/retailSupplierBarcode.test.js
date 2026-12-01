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
 it('refuses ambiguous or invalid codes',()=>{
  expect(resolveSupplierScan([milk,{...rice,barcode:milk.barcode}],'000742').status).toBe('ambiguous');
  expect(resolveSupplierScan([milk],'').status).toBe('invalid');
  expect(resolveSupplierScan([milk],'abc\x1ddef').status).toBe('invalid');
 });
});
