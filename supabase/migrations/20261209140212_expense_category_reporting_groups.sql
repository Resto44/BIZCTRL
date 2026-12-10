alter table public.expense_categories add column if not exists expense_group_code text;
alter table public.expense_categories add constraint expense_categories_group_type_check check (
expense_group_code is null or
(is_fixed is true and expense_group_code in ('rent','payroll','subscriptions','insurance','licenses','maintenance_contracts','administration','depreciation','other_fixed')) or
(is_fixed is false and expense_group_code in ('utilities','fuel','cleaning','transport','repairs','marketing','staff','supplies','bank_fees','delivery_fees','hospitality','stationery','emergency','other_variable'))
);
comment on column public.expense_categories.expense_group_code is 'Non-posting classification group. Existing category ID remains the posting subcategory; NULL preserves legacy ungrouped categories.';
