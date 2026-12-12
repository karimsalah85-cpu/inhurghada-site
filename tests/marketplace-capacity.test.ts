import {approveSyntheticSupplier} from './support/marketplace-db';
import {beforeAll,afterAll,it,expect} from 'vitest';
import {createFinanceDatabase,createSupplier,createBooking,type FinanceDb} from './support/finance-db';
let db:FinanceDb;let resource:string;
beforeAll(async()=>{db=await createFinanceDatabase();const s=await createSupplier(db);
 await approveSyntheticSupplier(db,s);
 await db.query("insert into public.supplier_prices(supplier_id,tour_slug,adult_cost,currency) values($1,'shared-a',5,'EUR'),($1,'shared-b',5,'EUR')",[s]);
 resource=(await db.query<{id:string}>("insert into public.capacity_resources(supplier_id,name,kind,approved_capacity,status) values($1,'Shared boat','boat',3,'approved') returning id",[s])).rows[0].id;
 await db.query("insert into public.supplier_listing_resources(tour_slug,resource_id,active) values ('shared-a',$1,true),('shared-b',$1,true)",[resource]);
 await db.exec("update public.site_settings set value='true' where key='marketplace_enabled'");},120000);
afterAll(async()=>{await db?.close()});
it('shares last seats across listings and rolls back rejected manual bookings',async()=>{
 const a=await createBooking(db,{status:'new',amount:100,tour_slug:'shared-a',date:'2030-10-10',guests:2});
 const before=(await db.query('select count(*) n from public.bookings')).rows;
 await expect(createBooking(db,{status:'new',amount:100,tour_slug:'shared-b',date:'2030-10-10',guests:2})).rejects.toThrow(/insufficient capacity/);
 expect((await db.query('select count(*) n from public.bookings')).rows).toEqual(before);
 const b=await createBooking(db,{status:'new',amount:100,tour_slug:'shared-b',date:'2030-10-10',guests:1});
 expect((await db.query<{reserved:number}>('select reserved from public.departures')).rows[0].reserved).toBe(3);
 await db.query("update public.bookings set status='cancelled' where id=$1",[a]);
 expect((await db.query<{reserved:number}>('select reserved from public.departures')).rows[0].reserved).toBe(1);
 await db.query("update public.bookings set status='new' where id=$1",[a]);
 await db.query("update public.bookings set guests=guests where id=$1",[a]);
 expect((await db.query<{reserved:number}>('select reserved from public.departures')).rows[0].reserved).toBe(3);
 await expect(db.query('update public.bookings set guests=2 where id=$1',[b])).rejects.toThrow(/insufficient capacity/);
});
it('rejects missing capacity and mixed whole-day/timed departures',async()=>{
 await expect(db.query("insert into public.departures(resource_id,service_date,start_time,capacity) values($1,'2030-10-10','10:00',3)",[resource])).rejects.toThrow(/Whole-day/);
 await db.query("update public.capacity_resources set approved_capacity=null where id=$1",[resource]);
 await expect(createBooking(db,{status:'new',amount:100,tour_slug:'shared-a',date:'2030-11-01'})).rejects.toThrow(/unavailable/);
});
it('reserves and releases multi-trip legs in the booking transaction',async()=>{
 await db.query('update public.capacity_resources set approved_capacity=3 where id=$1',[resource]);
 const id=await createBooking(db,{status:'new',amount:100,tour_slug:'multi-trip',pricing_snapshot:{trips:[{slug:'shared-a',date:'2030-12-20',guests:1},{slug:'shared-b',date:'2030-12-20',guests:1}]}});
 expect((await db.query<{reserved:number}>("select reserved from public.departures where service_date='2030-12-20'")).rows[0].reserved).toBe(2);
 await db.query("update public.bookings set pricing_snapshot=jsonb_set(pricing_snapshot,'{trips,0,date}','\"2030-12-21\"') where id=$1",[id]);
 expect((await db.query<{reserved:number}>("select reserved from public.departures where service_date in ('2030-12-20','2030-12-21') order by service_date")).rows.map(r=>r.reserved)).toEqual([1,1]);
});
