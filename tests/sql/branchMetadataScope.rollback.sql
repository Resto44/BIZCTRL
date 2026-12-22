-- Isolated ERP test database only. Requires both branch read restrictions.
begin;
do $$
declare u uuid:=gen_random_uuid(); r uuid; b uuid; bk text; payload jsonb; cust uuid:=gen_random_uuid(); debt uuid; receipt jsonb; replay jsonb; req uuid;
begin
insert into auth.users(id,email,raw_user_meta_data) values(u,'bizqa-'||u||'@example.invalid','{"role":"owner","business_type":"retail","full_name":"QA","company_name":"Synthetic QA","branch_name":"QA"}');
r:=gen_random_uuid(); b:=gen_random_uuid();
insert into public.restaurants(id,org_id,name,business_type) values(r,r::text,'Synthetic QA','retail');
insert into public.branches(id,restaurant_id,branch_key,name) values(b,r,b::text,'QA branch');
insert into public.erp_memberships(user_id,restaurant_id,branch_id,role,status) values(u,r,b,'owner','approved');
insert into public.profiles(id,restaurant_id,organization_id,branch_id,role) values(u,r,r,b,'owner') on conflict(id) do update set restaurant_id=r,organization_id=r,branch_id=b,role='owner';
insert into public.subscriptions(restaurant_id,subscription_status,plan,trial_end) values(r,'TRIAL','growth_40',current_date+7);
select branch_key into strict bk from public.branches where id=b;
perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated','email','bizqa-'||u||'@example.invalid')::text,true);
update public.restaurants set branches='[{"key":"private-branch"}]'::jsonb where id=r;
insert into public.branches(restaurant_id,name,branch_key) values(r,'other QA','other');
set local role authenticated;
if jsonb_array_length(public.erp_owner_restaurants())<>1 or public.erp_owner_restaurants()->0->'branches'->0->>'key' is distinct from 'private-branch' then raise exception 'owner read';end if;
update public.restaurants set branches='[{"key":"updated"}]'::jsonb where id=r returning id into strict cust;
if public.erp_owner_restaurants()->0->'branches'->0->>'key' is distinct from 'updated' then raise exception 'owner update';end if;
reset role;
update erp_memberships set role='manager' where user_id=u;
update profiles set role='manager' where id=u;
set local role authenticated;
if public.erp_owner_restaurants() is distinct from '[]'::jsonb then raise exception 'manager owner access';end if;
if (select count(*) from public.branches)<>1 then raise exception 'branch exposure';end if;
if (select name from public.restaurants where id=r) is distinct from 'Synthetic QA' then raise exception 'restaurant context';end if;
begin perform branches from public.restaurants where id=r; raise exception 'legacy access';exception when insufficient_privilege then null;end;
reset role;
end $$; select 'PASS' scope;rollback;
