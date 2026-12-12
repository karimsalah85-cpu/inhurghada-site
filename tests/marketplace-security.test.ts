import {approveSyntheticSupplier} from './support/marketplace-db';
import {customerEmailBcc} from '@/lib/booking-service';
import {randomUUID} from 'node:crypto';
import {beforeAll,afterAll,expect,it} from 'vitest';
import {createFinanceDatabase,createSupplier,createBooking,createStaff,actAs,system,owner,type FinanceDb} from './support/finance-db';
let db:FinanceDb;let supplierA:string,supplierB:string,resourceA:string;const userA={uid:randomUUID(),email:'supplier-a@example.test'},userB={uid:randomUUID(),email:'supplier-b@example.test'};
let request:string,booking:string;
beforeAll(async()=>{db=await createFinanceDatabase();
 for(const u of [userA,userB])await db.query('insert into auth.users(id,email) values($1,$2)',[u.uid,u.email]);
 supplierA=await createSupplier(db,'Synthetic supplier A');supplierB=await createSupplier(db,'Synthetic supplier B');
 for(const [supplier,user] of [[supplierA,userA],[supplierB,userB]] as const){
 await approveSyntheticSupplier(db,supplier);
 await db.query("insert into public.supplier_users(supplier_id,user_id,role) values($1,$2,'owner')",[supplier,user.uid]);}
 resourceA=(await db.query<{id:string}>("insert into public.capacity_resources(supplier_id,name,kind,approved_capacity,status) values($1,'Synthetic shared boat','boat',10,'approved') returning id",[supplierA])).rows[0].id;
 await db.query("insert into public.supplier_listing_resources(tour_slug,resource_id,active) values('synthetic-marketplace',$1,true)",[resourceA]);
 await db.query("insert into public.supplier_prices(supplier_id,tour_slug,adult_cost,youth_cost,currency) values($1,'synthetic-marketplace',17,8,'EUR')",[supplierA]);
 await db.exec("update public.site_settings set value='true' where key='marketplace_enabled';grant usage on schema public,auth to authenticated");
 booking=await createBooking(db,{status:'new',amount:987.65,tour_slug:'synthetic-marketplace',date:'2030-12-20'});
 await db.query("update public.bookings set customer_name='Synthetic Fullname',customer_email='guest-private@example.test',phone='+12025550123',notes='SECRET_GUEST_NOTES' where id=$1",[booking]);
 request=(await db.query<{id:string}>('select id from public.supplier_fulfilment_requests where booking_id=$1',[booking])).rows[0].id;
},120000);
afterAll(async()=>{await db?.close();});
async function asUser<T>(user:typeof userA,fn:()=>Promise<T>){await actAs(db,user);await db.exec('set role authenticated');try{return await fn();}finally{await db.exec('reset role');await actAs(db,system);}}
it('gives a supplier only masked own bookings and no raw/NET data',async()=>{
 await asUser(userA,async()=>{
 const {rows}=await db.query<{v:unknown}>('select public.supplier_portal_bookings($1) v',[supplierA]);const output=JSON.stringify(rows);
 expect(output).toContain('Synthetic F.');for(const secret of ['Synthetic Fullname','guest-private@example.test','+12025550123','SECRET_GUEST_NOTES','987.65','net_cost','net_currency'])expect(output).not.toContain(secret);
 expect((await db.query<{v:unknown}>('select public.supplier_portal_bookings($1) v',[supplierB])).rows[0].v).toBeNull();
 await expect(db.query('select * from public.bookings')).rejects.toThrow(/permission denied/);
 await expect(db.query('select * from public.supplier_fulfilment_requests')).resolves.toMatchObject({rows:[]});
 });
});
it('rejects cross-supplier replies, then accepts a single current version exactly once',async()=>{
 await asUser(userB,async()=>{expect((await db.query<{v:boolean}>("select public.supplier_reply_request($1,1,'accept','') v",[request])).rows[0].v).toBe(false);});
 await asUser(userA,async()=>{
 expect((await db.query<{v:boolean}>("select public.supplier_reply_request($1,1,'decline','') v",[request])).rows[0].v).toBe(false);
 expect((await db.query<{v:boolean}>("select public.supplier_reply_request($1,1,'accept','') v",[request])).rows[0].v).toBe(true);
 expect((await db.query<{v:boolean}>("select public.supplier_reply_request($1,1,'decline','No seats') v",[request])).rows[0].v).toBe(false);
 });
 expect((await db.query<{state:string}>("select supplier_fulfilment_state state from public.bookings where id=$1",[booking])).rows[0].state).toBe('confirmed');
});
it('preserves the NET snapshot after price changes and rescheduling',async()=>{
 await db.query('update public.supplier_prices set adult_cost=999 where supplier_id=$1',[supplierA]);
 const ledgerBefore=(await db.query<{supplier_cost:string}>('select supplier_cost from public.booking_financial_lines where booking_id=$1',[booking])).rows[0].supplier_cost;
 const before=(await db.query<{net_cost:string}>('select net_cost from public.supplier_fulfilment_requests where id=$1',[request])).rows[0].net_cost;
 expect(Number(ledgerBefore)).toBe(Number(before));
 await db.query("update public.bookings set date='2030-12-21' where id=$1",[booking]);
 expect((await db.query<{net_cost:string}>('select net_cost from public.supplier_fulfilment_requests where id=$1',[request])).rows[0].net_cost).toBe(before);
 expect((await db.query<{supplier_cost:string}>('select supplier_cost from public.booking_financial_lines where booking_id=$1',[booking])).rows[0].supplier_cost).toBe(ledgerBefore);
 expect((await db.query<{state:string}>("select supplier_fulfilment_state state from public.bookings where id=$1",[booking])).rows[0].state).toBe('awaiting_suppliers');
});
it('blocks suspended and removed memberships even with an existing identity',async()=>{
 await db.query("update public.supplier_accounts set state='suspended' where supplier_id=$1",[supplierA]);
 await asUser(userA,async()=>{expect((await db.query<{v:unknown}>('select public.supplier_portal_bookings($1) v',[supplierA])).rows[0].v).toBeNull();});
 await db.query("update public.supplier_accounts set state='approved' where supplier_id=$1",[supplierA]);
 await db.query('update public.supplier_users set active=false where user_id=$1',[userA.uid]);
 await asUser(userA,async()=>{expect((await db.query<{v:unknown}>('select public.supplier_portal_bookings($1) v',[supplierA])).rows[0].v).toBeNull();});
 await db.query('update public.supplier_users set active=true where user_id=$1',[userA.uid]);
});
it('keeps admin email claims separate from supplier membership and permissions',async()=>{
 const fake=await createStaff(db,'sales');await db.query('delete from public.admin_profiles where id=$1',[fake.uid]);
 await asUser({...fake,email:customerEmailBcc},async()=>{
 expect((await db.query<{v:boolean}>("select public.admin_has_permission('marketplace_approve') v")).rows[0].v).toBe(false);
 expect((await db.query<{v:unknown}>('select public.supplier_my_accounts() v')).rows[0].v).toEqual([]);
 });
 await actAs(db,owner);expect((await db.query<{v:{approve:boolean}}>('select public.marketplace_permissions() v')).rows[0].v.approve).toBe(true);await actAs(db,system);
});
it('waits for every provider and keeps each provider leg and NET cost isolated',async()=>{
 await db.query("insert into public.supplier_prices(supplier_id,tour_slug,adult_cost,currency) values($1,'synthetic-marketplace',5,'EUR')",[supplierB]);
 await db.query("insert into public.tour_partners(tour_slug,supplier_id,role) values('synthetic-marketplace',$1,'guide')",[supplierB]);
 const id=await createBooking(db,{status:'new',amount:100,tour_slug:'synthetic-marketplace',date:'2030-12-23'});
 const requests=(await db.query<{id:string;supplier_id:string;version:number}>("select id,supplier_id,version from public.supplier_fulfilment_requests where booking_id=$1 order by leg_key",[id])).rows;
 expect(requests).toHaveLength(2);const main=requests.find(r=>r.supplier_id===supplierA)!,extra=requests.find(r=>r.supplier_id===supplierB)!;
 await asUser(userA,async()=>{expect((await db.query<{v:boolean}>("select public.supplier_reply_request($1,$2,'accept','') v",[main.id,main.version])).rows[0].v).toBe(true);
 const views=JSON.stringify((await db.query<{v:unknown}>('select public.supplier_portal_bookings($1) v',[supplierA])).rows[0].v);expect(views).not.toContain(extra.id);expect(views).not.toContain(supplierB);});
 expect((await db.query<{s:string}>('select status s from public.bookings where id=$1',[id])).rows[0].s).toBe('new');
 await expect(db.query("update public.bookings set status='confirmed' where id=$1",[id])).rejects.toThrow(/All required/);
 await asUser(userB,async()=>{expect((await db.query<{v:boolean}>("select public.supplier_reply_request($1,$2,'accept','') v",[extra.id,extra.version])).rows[0].v).toBe(true);});
 expect((await db.query<{s:string}>('select status s from public.bookings where id=$1',[id])).rows[0].s).toBe('confirmed');
 await db.query('update public.supplier_prices set adult_cost=888 where supplier_id=$1',[supplierB]);
 expect(Number((await db.query<{cost:string}>('select cost from public.booking_line_partner_costs where booking_id=$1 and supplier_id=$2',[id,supplierB])).rows[0].cost)).toBe(10);
});
it('times out safely, alerts once, escalates and releases unresolved capacity at departure',async()=>{
 const id=await createBooking(db,{status:'new',amount:100,tour_slug:'synthetic-marketplace',date:'2030-12-25'});
 await db.query("update public.supplier_fulfilment_requests set deadline=now()-interval '3 hours',departure_at=now()-interval '1 hour' where booking_id=$1",[id]);
 await db.exec('select public.marketplace_tick()');await db.exec('select public.marketplace_tick()');
 expect((await db.query<{s:string;state:string}>('select status s,supplier_fulfilment_state state from public.bookings where id=$1',[id])).rows[0]).toEqual({s:'new',state:'awaiting_ops_resolution'});
 const kinds=(await db.query<{kind:string}>("select o.kind from public.supplier_notification_outbox o join public.supplier_fulfilment_requests r on r.id=o.request_id where r.booking_id=$1 and kind in ('timeout','escalation')",[id])).rows.map(r=>r.kind);
 expect(kinds.filter(k=>k==='timeout')).toHaveLength(2);expect(kinds.filter(k=>k==='escalation')).toHaveLength(2);
 expect((await db.query<{n:number}>('select count(*)::int n from public.booking_capacity_reservations where booking_id=$1 and departure_id is not null and released_at is null',[id])).rows[0].n).toBe(0);
});
it('denies direct writes to approved resource limits and reservation counters',async()=>{
 const ops=await createStaff(db,'operations');
 await asUser(ops,async()=>{await expect(db.query('update public.capacity_resources set approved_capacity=500 where id=$1',[resourceA])).rejects.toThrow(/permission denied/);await expect(db.query('update public.booking_capacity_reservations set places=500 where booking_id=$1',[booking])).rejects.toThrow(/permission denied/);});
});
it('fails closed when the marketplace is disabled',async()=>{
 await db.exec("update public.site_settings set value='false' where key='marketplace_enabled'");
 await asUser(userA,async()=>{expect((await db.query<{v:unknown}>('select public.supplier_my_accounts() v')).rows[0].v).toEqual([]);});
 await expect(createBooking(db,{status:'new',amount:100,tour_slug:'synthetic-marketplace',date:'2030-12-22'})).rejects.toThrow(/unavailable/);
});
