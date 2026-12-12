import {randomUUID} from 'node:crypto';
import {beforeAll,afterAll,it,expect} from 'vitest';
import {createFinanceDatabase,createSupplier,createBooking,createStaff,actAs,system,owner,type FinanceDb} from './support/finance-db';
import {approveSyntheticSupplier} from './support/marketplace-db';
let db:FinanceDb,a:string,b:string;
const hash='d'.repeat(64),otherHash='e'.repeat(64);
beforeAll(async()=>{db=await createFinanceDatabase();a=await createSupplier(db,'Synthetic supported A');b=await createSupplier(db,'Synthetic supported B');
 await db.query('insert into public.supplier_accounts(supplier_id) values($1),($2)',[a,b]);
 await db.exec("update public.site_settings set value='true' where key='marketplace_enabled';grant usage on schema public,auth to authenticated");
},120000);
afterAll(async()=>{await db?.close();});
async function as<T>(user:typeof owner,fn:()=>Promise<T>){await actAs(db,user);await db.exec('set role authenticated');try{return await fn();}finally{await db.exec('reset role');await actAs(db,system);}}
async function call(name:string,args:Record<string,unknown>={},token=hash){return (await db.query<{v:unknown}>('select public.marketplace_support_call($1,$2,$3) v',[token,name,JSON.stringify(args)])).rows[0].v;}
it('starts a scoped session without creating a supplier identity and records the admin actor',async()=>{
 await as(owner,async()=>{
 expect((await db.query<{v:boolean}>('select public.marketplace_start_support($1,$2,$3) v',[a,hash,'Help complete onboarding'])).rows[0].v).toBe(true);
 expect(await call('supplier_my_accounts')).toMatchObject([{supplier_id:a,role:'owner'}]);
 expect(await call('supplier_account_data',{p_supplier:a})).toMatchObject({account:{supplier_id:a}});
 await expect(db.query('select * from marketplace_private.support_sessions')).rejects.toThrow(/permission denied/);
 });
 expect((await db.query('select * from public.supplier_users where user_id=$1',[owner.uid])).rows).toHaveLength(0);
 expect((await db.query('select actor from public.supplier_audit_events where action=\'admin_support_started\'')).rows[0]).toMatchObject({actor:owner.uid});
});
it('prevents supplier scope changes, arbitrary functions, team changes and leaked support context',async()=>{
 await as(owner,async()=>{
 await expect(call('supplier_account_data',{p_supplier:b})).rejects.toThrow(/scope mismatch/);
 await expect(call('marketplace_review_account',{p_supplier:a})).rejects.toThrow(/unavailable/);
 await expect(call('supplier_remove_member',{p_supplier:a,p_user:owner.uid})).rejects.toThrow(/unavailable/);
 expect((await db.query<{v:unknown}>('select public.supplier_account_data($1) v',[a])).rows[0].v).toBeNull();
 });
});
it('saves onboarding details without accepting terms as the supplier',async()=>{
 await as(owner,()=>call('supplier_save_account',{p_supplier:a,p_profile:{business_name:'Synthetic assisted business',destination:'Synthetic harbour',contact_name:'Synthetic contact',supplier_type:'boat',language:'ar'},p_accept_terms:true}));
 const row=(await db.query('select business_name,terms_version,submitted_at from public.supplier_accounts where supplier_id=$1',[a])).rows[0];
 expect(row).toMatchObject({business_name:'Synthetic assisted business',terms_version:null,submitted_at:null});
 expect((await db.query('select * from public.supplier_terms_history where supplier_id=$1',[a])).rows).toHaveLength(0);
});
it('responds only for the selected provider and keeps booking cost snapshots fixed',async()=>{
 for(const [supplier,slug] of [[a,'synthetic-supported-a'],[b,'synthetic-supported-b']]){
 await approveSyntheticSupplier(db,supplier);
 const resource=(await db.query<{id:string}>("insert into public.capacity_resources(supplier_id,name,kind,approved_capacity,status) values($1,'Synthetic support boat','boat',8,'approved') returning id",[supplier])).rows[0].id;
 await db.query('insert into public.supplier_listing_resources(tour_slug,resource_id,active) values($1,$2,true)',[slug,resource]);
 await db.query("insert into public.departures(resource_id,service_date,capacity) values($1,'2030-12-20',8)",[resource]);
 await db.query("insert into public.supplier_prices(supplier_id,tour_slug,adult_cost,youth_cost,currency) values($1,$2,17,8,'EUR')",[supplier,slug]);
 await createBooking(db,{status:'new',tour_slug:slug,date:'2030-12-20',amount:999});
 }
 const rows=(await db.query<{id:string;supplier_id:string;version:number;net_cost:unknown}>('select id,supplier_id,version,net_cost from public.supplier_fulfilment_requests where supplier_id in ($1,$2)',[a,b])).rows;
 const own=rows.find(r=>r.supplier_id===a)!,other=rows.find(r=>r.supplier_id===b)!;
 await as(owner,async()=>{
 expect(await call('supplier_reply_request',{p_id:other.id,p_version:other.version,p_action:'accept',p_reason:''})).toBe(false);
 expect(await call('supplier_reply_request',{p_id:own.id,p_version:own.version,p_action:'accept',p_reason:''})).toBe(true);
 const manifest=JSON.stringify(await call('supplier_portal_bookings',{p_supplier:a}));expect(manifest).not.toContain('net_cost');expect(manifest).not.toContain(other.id);
 });
 expect((await db.query<{net_cost:unknown}>('select net_cost from public.supplier_fulfilment_requests where id=$1',[own.id])).rows[0].net_cost).toEqual(own.net_cost);
});
it('allows verified uploads only while the exact support session remains valid',async()=>{
 const id=randomUUID();await as(owner,async()=>{
 expect(await call('supplier_prepare_upload',{p_id:id,p_supplier:a,p_kind:'document',p_revision:null,p_path:`${a}/${id}.pdf`,p_mime:'application/pdf',p_size:100,p_type:'operating_licence',p_expiry:'2031-01-01'})).toBe(true);
 });
 expect((await db.query<{v:boolean}>('select public.supplier_complete_verified_upload($1,$2) v',[id,owner.uid])).rows[0].v).toBe(true);
 await db.query("update marketplace_private.support_sessions set expires_at=now()-interval '1 second' where token_hash=$1",[hash]);
 await as(owner,async()=>{await expect(call('supplier_account_data',{p_supplier:a})).rejects.toThrow(/unavailable/);});
});
it('rejects another admin, lower roles, revoked access, suspended suppliers and disabled marketplace',async()=>{
 const manager=await createStaff(db,'manager'),sales=await createStaff(db,'sales');
 await as(sales,async()=>{expect((await db.query<{v:boolean}>('select public.marketplace_start_support($1,$2,$3) v',[a,otherHash,'Help onboarding'])).rows[0].v).toBe(false);});
 await as(manager,async()=>{
 expect((await db.query<{v:boolean}>('select public.marketplace_start_support($1,$2,$3) v',[a,otherHash,'Help onboarding'])).rows[0].v).toBe(true);
 await expect(call('supplier_account_data',{p_supplier:a},hash)).rejects.toThrow(/unavailable/);
 });
 await db.exec("update public.admin_role_permissions set allowed=false where role='manager' and permission='marketplace_approve'");
 await as(manager,async()=>{await expect(call('supplier_account_data',{p_supplier:a},otherHash)).rejects.toThrow(/unavailable/);});
 await db.exec("update public.admin_role_permissions set allowed=true where role='manager' and permission='marketplace_approve'");
 await db.query('update public.admin_profiles set active=false where id=$1',[manager.uid]);
 await as(manager,async()=>{await expect(call('supplier_account_data',{p_supplier:a},otherHash)).rejects.toThrow(/unavailable/);});
 await db.query('update public.admin_profiles set active=true where id=$1',[manager.uid]);
 await db.query("update public.supplier_accounts set state='suspended' where supplier_id=$1",[a]);
 await as(manager,async()=>{await expect(call('supplier_account_data',{p_supplier:a},otherHash)).rejects.toThrow(/unavailable/);});
 await db.query("update public.supplier_accounts set state='pending_review' where supplier_id=$1",[a]);
 await as(manager,async()=>{await db.query('select public.marketplace_end_support($1)',[otherHash]);await expect(call('supplier_account_data',{p_supplier:a},otherHash)).rejects.toThrow(/unavailable/);});
 await db.exec("update public.site_settings set value='false' where key='marketplace_enabled'");
 await as(owner,async()=>{expect((await db.query<{v:boolean}>('select public.marketplace_start_support($1,$2,$3) v',[a,'f'.repeat(64),'Help onboarding'])).rows[0].v).toBe(false);});
});
