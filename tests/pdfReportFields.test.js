import {describe,it,expect} from 'vitest';
import {PDF_REPORT_FIELDS,normalizePdfFields,selectPdfRows} from '../src/lib/pdfReportFields';

describe('custom financial PDF field registry',()=>{
 it('has unique stable identifiers and labels for supported languages',()=>{
  expect(new Set(PDF_REPORT_FIELDS.map(f=>f.id)).size).toBe(PDF_REPORT_FIELDS.length);
  for(const f of PDF_REPORT_FIELDS) for(const lang of ['en','ar','fa']) expect(f.labels[lang]).toBeTruthy();
 });
 it('uses an explicit allowlist and omits excluded metrics entirely',()=>{
  const data={snapshot:{sales:150,purchases:70,netProfit:80,cash:150}};
  expect(selectPdfRows(data,['sales','cash','sales','unknown']).map(r=>[r.id,r.value])).toEqual([['sales',150],['cash',150]]);
  expect(normalizePdfFields([])).toEqual([]);
  expect(selectPdfRows(data,[])).toEqual([]);
 });
 it('keeps recorded zero distinct from unavailable values',()=>{
  const data={snapshot:{sales:0,netMargin:null},operationsReport:{hasDebtData:false,debts:{receivables:500}}};
  expect(selectPdfRows(data,['sales','margin','receivables']).map(r=>r.value)).toEqual([0,null,null]);
  expect(selectPdfRows(data,['sales','margin','receivables'],{hideUnavailable:true}).map(r=>r.id)).toEqual(['sales']);
 });
 it('requires availability flags for optional data',()=>{
  const data={fullAnalytics:{network:{available:false,received:123}},operationsReport:{hasWasteData:true,wasteCostComplete:false,wasteCost:100}};
  expect(selectPdfRows(data,['receipts','waste']).map(r=>r.value)).toEqual([null,null]);
 });
 it('preserves the source accounting values without mutation',()=>{
  const snapshot=Object.freeze({sales:100,purchases:30,totalExpenses:20,grossProfit:70,netProfit:50});
  expect(selectPdfRows({snapshot},['operating','totalCost'],{lang:'fa'}).map(r=>r.value)).toEqual([50,50]);
  expect(snapshot.netProfit).toBe(50);
 });
});
