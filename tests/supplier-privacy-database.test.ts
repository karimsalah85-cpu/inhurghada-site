import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {afterAll,beforeAll,describe,expect,it} from "vitest";
import {createFinanceDatabase,createBooking,createSupplier,createStaff,actAs,system,type FinanceDb} from "./support/finance-db";
import {readSupplierBookingView} from "@/lib/supplier-booking-view";
import {buildSupplierEmail,buildSupplierMessage} from "@/lib/supplier-dispatch";
import {manifestText,type ManifestGroup} from "@/lib/pickup-manifest";

const migration=readFileSync(new URL("../supabase/migrations/20261212121609_supplier_booking_privacy.sql",import.meta.url),"utf8");
let db:FinanceDb;let bookingId:string;let requestId:string;let archivedRequestId:string;
const secret={full:"Example Person",phone:"+12025550123",email:"private@example.test",notes:"CONTACT_SENTINEL",amount:"987.65"};
const token="ss1_"+"B".repeat(43);
const hash=createHash("sha256").update(token).digest("hex");
beforeAll(async()=>{
 db=await createFinanceDatabase({beforeMigration:"20261212121609"});
 bookingId=await createBooking(db,{amount:987.65,tour_slug:"synthetic-trip"});
 await db.query("update public.bookings set customer_name=$2,phone=$3,customer_email=$4,notes=$5,guest_requirements=$6 where id=$1",[bookingId,secret.full,secret.phone,secret.email,secret.notes,JSON.stringify({nonSwimmers:1,certification:"open_water",medical:secret.phone,dietary:secret.email,other:secret.notes,certificationNumber:secret.notes})]);
 const supplier=await createSupplier(db,"Synthetic Supplier");
 requestId=(await db.query<{id:string}>("insert into public.supplier_booking_requests(booking_id,supplier_id,details) values ($1,$2,$3) returning id",[bookingId,supplier,JSON.stringify(secret)])).rows[0].id;
 archivedRequestId=requestId;
 await db.exec(migration);
 requestId=(await db.query<{id:string}>("insert into public.supplier_booking_requests(booking_id,supplier_id,details) values ($1,$2,$3) returning id",[bookingId,supplier,"{}"])) .rows[0].id;
 await db.query("insert into public.supplier_share_tokens(request_id,token_hash,expires_at) values ($1,$2,now()+interval '72 hours')",[requestId,hash]);
},120_000);
afterAll(async()=>{await db?.close();});

describe("supplier privacy migration",()=>{
 it("archives raw snapshots and rewrites the request through one masking projection",async()=>{
  const raw=(await db.query<{raw_details:unknown}>("select raw_details from public.supplier_request_private_details where request_id=$1",[archivedRequestId])).rows[0].raw_details;
  expect(raw).toEqual(secret);
  const details=readSupplierBookingView((await db.query<{details:unknown}>("select details from public.supplier_booking_requests where id=$1",[requestId])).rows[0].details);
  expect(details.guestName).toBe("Example P.");
  const input={kind:"request" as const,supplierName:"Supplier",details,link:"https://example.test/supplier/request"};
  const group={stops:[{supplierView:details}]} as unknown as ManifestGroup;
  const outputs=JSON.stringify(details)+buildSupplierEmail(input).html+buildSupplierEmail(input).text+buildSupplierMessage(input)+manifestText("2026-12-20",group);
  for(const value of Object.values(secret))expect(outputs).not.toContain(value);
  expect(details.specialNeeds).toMatchObject({nonSwimmers:1,medicalAssistance:true,dietaryAssistance:true});
 });
 it("defaults OFF, then returns only a masked view for a valid new token",async()=>{
  expect((await db.query<{v:unknown}>("select public.read_supplier_share($1) as v",[hash])).rows[0].v).toBeNull();
  await db.exec("update public.site_settings set value='true'::jsonb where key='marketplace_enabled'");
  const v=(await db.query<{v:{details:unknown}}>("select public.read_supplier_share($1) as v",[hash])).rows[0].v;
  expect(readSupplierBookingView(v.details).guestName).toBe("Example P.");
  for(const value of Object.values(secret))expect(JSON.stringify(v)).not.toContain(value);
 });
 it("preserves the shown snapshot and requires its version for replies",async()=>{
  const before=(await db.query<{v:{updated_at:string;details:unknown}}>("select public.read_supplier_share($1) as v",[hash])).rows[0].v;
  await db.query("update public.bookings set adults=4 where id=$1",[bookingId]);
  const after=(await db.query<{v:{details:unknown}}>("select public.read_supplier_share($1) as v",[hash])).rows[0].v;
  expect(after.details).toEqual(before.details);
  expect((await db.query<{ok:boolean}>("select public.respond_supplier_share($1,$2,'decline',null) as ok",[hash,before.updated_at])).rows[0].ok).toBe(false);
  expect((await db.query<{ok:boolean}>("select public.respond_supplier_share($1,$2,'confirm',null) as ok",[hash,before.updated_at])).rows[0].ok).toBe(true);
  expect((await db.query<{ok:boolean}>("select public.respond_supplier_share($1,$2,'decline','Changed mind') as ok",[hash,before.updated_at])).rows[0].ok).toBe(false);
 });
 it("revokes legacy request state and keeps its original recoverable only in the owner archive",async()=>{
  expect((await db.query<{status:string;payment_status:string;admin_note:null}>("select status,payment_status,admin_note from public.supplier_booking_requests where id=$1",[archivedRequestId])).rows[0]).toEqual({status:"cancelled",payment_status:"none",admin_note:null});
 });
 it("enforces the 72-hour maximum and honors revocation and expiry",async()=>{
  await expect(db.query("insert into public.supplier_share_tokens(request_id,token_hash,expires_at) values ($1,$2,now()+interval '73 hours')",[requestId,"a".repeat(64)])).rejects.toThrow(/check constraint/);
  await db.query("update public.supplier_share_tokens set revoked_at=now() where token_hash=$1",[hash]);
  expect((await db.query<{v:unknown}>("select public.read_supplier_share($1) as v",[hash])).rows[0].v).toBeNull();
  await db.query("update public.supplier_share_tokens set revoked_at=null,created_at=now()-interval '73 hours',expires_at=now()-interval '1 hour' where token_hash=$1",[hash]);
  expect((await db.query<{v:unknown}>("select public.read_supplier_share($1) as v",[hash])).rows[0].v).toBeNull();
 });
 it("remasks legacy writes instead of trusting a caller's details JSON",async()=>{
  await db.query("update public.supplier_booking_requests set details=$2 where id=$1",[requestId,JSON.stringify(secret)]);
  expect(JSON.stringify((await db.query("select details from public.supplier_booking_requests where id=$1",[requestId])).rows)).not.toContain(secret.email);
 });
 it("denies non-admin reads of archive and all direct access to tokens/RPCs",async()=>{
  const outsider=await createStaff(db,"sales");
  await db.query("delete from public.admin_profiles where id=$1",[outsider.uid]);
  await actAs(db,outsider);await db.exec("grant usage on schema public,auth to authenticated; set role authenticated");
  try {
   expect((await db.query("select * from public.supplier_request_private_details")).rows).toHaveLength(0);
   await expect(db.exec("select * from public.supplier_share_tokens")).rejects.toThrow(/permission denied/);
   await expect(db.query("select public.supplier_booking_view($1)",[bookingId])).rejects.toThrow(/permission denied/);
  }finally{await db.exec("reset role");await actAs(db,system);}
 });
 it("fails closed for multi-trip slugs and multiple snapshot legs",async()=>{
  const multi=await createBooking(db,{amount:100,tour_slug:"multi-trip"});
  expect((await db.query<{v:unknown}>("select public.supplier_booking_view($1) as v",[multi])).rows[0].v).toBeNull();
  await db.query("update public.bookings set tour_slug='synthetic-trip', pricing_snapshot=$2 where id=$1",[multi,JSON.stringify({trips:[{},{}]})]);
  expect((await db.query<{v:unknown}>("select public.supplier_booking_view($1) as v",[multi])).rows[0].v).toBeNull();
 });
 it("does not let a manager enable marketplace access directly",async()=>{
  const manager=await createStaff(db,"manager");await actAs(db,manager);
  await db.exec("grant select,update on public.site_settings to authenticated; set role authenticated");
  try {await expect(db.exec("update public.site_settings set value='true'::jsonb where key='marketplace_enabled'")).rejects.toThrow(/Owner permission/);}
  finally{await db.exec("reset role");await actAs(db,system);}
 });
 it("allows only operations to write the supplier note through REST",async()=>{
  const sales=await createStaff(db,"sales");await actAs(db,sales);
  await db.exec("grant update,select on public.bookings to authenticated; set role authenticated");
  try{await expect(db.query("update public.bookings set ops_note_for_supplier='UNAPPROVED' where id=$1",[bookingId])).rejects.toThrow(/Operations permission/);}
  finally{await db.exec("reset role");await actAs(db,system);}
 });
});
