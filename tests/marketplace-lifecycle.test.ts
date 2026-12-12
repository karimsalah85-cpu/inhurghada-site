import {randomUUID} from 'node:crypto';
import {beforeAll,afterAll,it,expect} from 'vitest';
import {createFinanceDatabase,createSupplier,createBooking,actAs,system,owner,type FinanceDb} from './support/finance-db';
let db:FinanceDb,supplier:string,resource:string,revision:string;
const user={uid:randomUUID(),email:'new-owner@example.test'};
const token='a'.repeat(64),code='b'.repeat(64);
beforeAll(async()=>{db=await createFinanceDatabase();supplier=await createSupplier(db,'Synthetic lifecycle provider');
 await db.query('insert into auth.users(id,email) values($1,$2)',[user.uid,user.email]);
 await db.query('insert into public.supplier_accounts(supplier_id) values($1)',[supplier]);
 await db.exec("update public.site_settings set value='true' where key='marketplace_enabled';grant usage on schema public,auth to authenticated");
},120000);
afterAll(async()=>{await db?.close();});
async function supplierCall(sql:string,params:unknown[]=[]){await actAs(db,user);await db.exec('set role authenticated');try{return await db.query<Record<string,unknown>>(sql,params);}finally{await db.exec('reset role');await actAs(db,system);}}
async function adminCall(sql:string,params:unknown[]=[]){await actAs(db,owner);await db.exec('set role authenticated');try{return await db.query<Record<string,unknown>>(sql,params);}finally{await db.exec('reset role');await actAs(db,system);}}
it('redeems a recipient-bound invite exactly once and does not expose proof hashes',async()=>{
 await db.query("insert into public.supplier_invitations(supplier_id,recipient,channel,role,token_hash,code_hash,code_expires_at) values($1,$2,'email','owner',$3,$4,now()+interval '10 minutes')",[supplier,user.email,token,code]);
 expect((await db.query<{ok:boolean}>('select public.supplier_verify_invite_code($1,$2) ok',[token,'c'.repeat(64)])).rows[0].ok).toBe(false);
 expect((await db.query<{ok:boolean}>('select public.supplier_verify_invite_code($1,$2) ok',[token,code])).rows[0].ok).toBe(true);
 expect((await db.query<{id:string}>('select public.supplier_redeem_invite($1,$2,$3) id',[token,code,user.uid])).rows[0].id).toBe(supplier);
 expect((await db.query<{id:unknown}>('select public.supplier_redeem_invite($1,$2,$3) id',[token,code,user.uid])).rows[0].id).toBeNull();
 await expect(supplierCall('select * from public.supplier_invitations')).rejects.toThrow(/permission denied/);
});
it('requires business details, terms and approved documents before account approval',async()=>{
 const profile={business_name:'Synthetic provider',supplier_type:'boat',destination:'Synthetic harbour',contact_name:'Synthetic owner',language:'ar'};
 expect((await supplierCall('select public.supplier_save_account($1,$2,true) ok',[supplier,JSON.stringify(profile)])).rows[0].ok).toBe(true);
 await expect(adminCall("select public.marketplace_review_account($1,'approved','')",[supplier])).rejects.toThrow(/documents/);
 for(const type of ['operating_licence','insurance']){
 const id=randomUUID(),path=`${supplier}/${id}.pdf`;
 expect((await supplierCall("select public.supplier_prepare_upload($1,$2,'document',null,$3,'application/pdf',100,$4,'2031-01-01') ok",[id,supplier,path,type])).rows[0].ok).toBe(true);
 await expect(supplierCall('select public.supplier_complete_verified_upload($1,$2)',[id,user.uid])).rejects.toThrow(/permission denied/);
 expect((await db.query<{ok:boolean}>('select public.supplier_complete_verified_upload($1,$2) ok',[id,user.uid])).rows[0].ok).toBe(true);
 expect((await adminCall("select public.marketplace_review_document($1,'approved','') ok",[id])).rows[0].ok).toBe(true);
 }
 expect((await adminCall("select public.marketplace_review_account($1,'approved','') ok",[supplier])).rows[0].ok).toBe(true);
 expect((await db.query<{email:string}>('select email from public.supplier_accounts where supplier_id=$1',[supplier])).rows[0].email).toBe(user.email);
});
it('keeps drafts and NET private, then publishes only reviewed seven-language content',async()=>{
 resource=String((await adminCall("select public.marketplace_save_resource(null,$1,'Synthetic boat','boat',8,'approved') id",[supplier])).rows[0].id);
 const translations=Object.fromEntries(['en','ar','de','ru','pl','zh','it'].map(locale=>[locale,{title:`Synthetic ${locale} tour`,description:`Synthetic ${locale} description with enough detail to review safely.`,included:['Synthetic service'],notIncluded:['Optional extras']} ]));
 const data={resource_id:resource,tour_slug:'synthetic-lifecycle',translations,duration:'3 hours',meeting_point:'Synthetic harbour',schedule:'10:00 departure',pickup_zones:[],weekdays:[0,1,2,3,4,5,6],net_adult:37.41,net_child:19.23,currency:'EUR'};
 revision=String((await supplierCall('select public.supplier_save_revision($1,null,$2,false) id',[supplier,JSON.stringify(data)])).rows[0].id);
 expect((await db.query('select * from public.content_items where slug=$1',['synthetic-lifecycle'])).rows).toHaveLength(0);
 await expect(supplierCall("select public.marketplace_publish_revision($1,60,30,'[]')",[revision])).rejects.toThrow(/permissions/);
 await supplierCall('select public.supplier_save_revision($1,$2,$3,true)',[supplier,revision,JSON.stringify(data)]);
 await adminCall('select public.marketplace_price_revision($1,60,30)',[revision]);
 const photos=JSON.stringify(['https://synthetic.supabase.co/storage/v1/object/public/supplier-published-media/synthetic.jpg']);
 expect((await adminCall('select public.marketplace_publish_revision($1,60,30,$2) slug',[revision,photos])).rows[0].slug).toBe('synthetic-lifecycle');
 const rows=(await db.query('select * from public.content_items where slug=$1',['synthetic-lifecycle'])).rows;
 expect(rows).toHaveLength(7);for(const value of ['net_adult','net_child','37.41','19.23','net_cost'])expect(JSON.stringify(rows)).not.toContain(value);
});
it('creates a request and NET snapshot atomically, then accepts through the supplier session',async()=>{
 const id=await createBooking(db,{status:'new',amount:120,tour_slug:'synthetic-lifecycle',date:'2030-12-21'});
 const request=(await db.query<{id:string;version:number;net_cost:string}>('select id,version,net_cost from public.supplier_fulfilment_requests where booking_id=$1',[id])).rows[0];
 expect(Number(request.net_cost)).toBe(74.82);
 expect((await supplierCall("select public.supplier_reply_request($1,$2,'accept','') ok",[request.id,request.version])).rows[0].ok).toBe(true);
 expect((await db.query<{state:string}>('select supplier_fulfilment_state state from public.bookings where id=$1',[id])).rows[0].state).toBe('confirmed');
 const portal=(await supplierCall('select public.supplier_portal_bookings($1) v',[supplier])).rows[0].v;
 expect(JSON.stringify(portal)).toContain('Synthetic G.');expect(JSON.stringify(portal)).not.toContain('net_cost');
});
it('stops selling after required documents expire beyond the grace period',async()=>{
 await db.query("update public.supplier_documents set expires_on=current_date-4 where supplier_id=$1",[supplier]);
 await expect(createBooking(db,{status:'new',amount:120,tour_slug:'synthetic-lifecycle',date:'2030-12-22'})).rejects.toThrow(/unavailable/);
 await db.exec('select public.marketplace_tick()');
 expect((await db.query("select * from public.supplier_notification_outbox where kind='document_expiry'")).rows).toHaveLength(2);
});
