import {randomUUID} from 'node:crypto';
import {beforeAll,afterAll,it,expect} from 'vitest';
import {createFinanceDatabase,createSupplier,createBooking,createStaff,actAs,owner,system,type FinanceDb} from './support/finance-db';
let db:FinanceDb,serial=0;
beforeAll(async()=>{db=await createFinanceDatabase();await db.exec("update public.site_settings set value='true' where key='marketplace_enabled';grant usage on schema public,auth to authenticated,anon");},120000);
afterAll(async()=>{await db?.close();});
async function as<T>(user:{uid:string|null;email:string|null},run:()=>Promise<T>){await actAs(db,user);await db.exec('set role authenticated');try{return await run();}finally{await db.exec('reset role');await actAs(db,system);}}
const hex=()=>(++serial).toString(16).padStart(64,'0');
async function signup(email:string,options:{expired?:boolean;phone?:string;name?:string}={}){const token=hex(),code=hex();await db.query(`insert into public.supplier_signups(token_hash,email,business_name,contact_name,phone,supplier_type,destination,terms_version,code_hash,expires_at) values($1,$2,$5,'Synthetic owner',$6,'boat','Synthetic harbour','supplier-terms-v1',$3,now()+($4)::interval)`,[token,email,code,options.expired?'-1 minute':'15 minutes',options.name||'Synthetic signup',options.phone||'+1202555'+String(1000+serial)]);return {token,code};}
async function user(email:string){const uid=randomUUID();await db.query('insert into auth.users(id,email) values($1,$2)',[uid,email]);return {uid,email};}
const verify=async(token:string,code:string)=>(await db.query<{v:string}>('select public.supplier_signup_verify($1,$2) v',[token,code])).rows[0].v;
const complete=async(token:string,code:string,uid:string)=>(await db.query<{v:string|null}>('select public.supplier_signup_complete($1,$2,$3) v',[token,code,uid])).rows[0].v;

it('stops guessing after five attempts and rejects expired codes',async()=>{
 const {token,code}=await signup('guess@example.test');for(let n=0;n<5;n++)expect(await verify(token,hex())).toBe('wrong');expect(await verify(token,code)).toBe('expired');
 const old=await signup('old@example.test',{expired:true});expect(await verify(old.token,old.code)).toBe('expired');expect(await complete(old.token,old.code,(await user('old@example.test')).uid)).toBeNull();
});
it('creates one inactive business with no booking access, then activates it only on admin approval',async()=>{
 const who=await user('self@example.test'),{token,code}=await signup(who.email);
 expect(await complete(token,hex(),who.uid)).toBeNull();expect(await complete(token,code,(await user('someone-else@example.test')).uid)).toBeNull();
 const supplier=(await complete(token,code,who.uid))!;expect(supplier).toBeTruthy();expect(await complete(token,code,who.uid)).toBeNull();
 const state=async()=>(await db.query('select a.state,a.self_registered,a.terms_version,s.active from public.supplier_accounts a join public.suppliers s on s.id=a.supplier_id where a.supplier_id=$1',[supplier])).rows[0];
 expect(await state()).toMatchObject({state:'pending_review',self_registered:true,terms_version:'supplier-terms-v1',active:false});
 const booking=await createBooking(db,{amount:100}),assign=()=>db.query("insert into public.booking_assignments(booking_id,supplier_id,assignment_type) values($1,$2,'supplier')",[booking,supplier]);
 await expect(assign()).rejects.toThrow(/not been approved/);
 await as(who,async()=>{
  expect((await db.query<{v:unknown}>('select public.supplier_portal_bookings($1) v',[supplier])).rows[0].v).toBeNull();
  await expect(db.query('select * from public.supplier_signups')).rejects.toThrow(/permission denied/);await expect(db.query('select public.supplier_signup_complete($1,$2,$3)',[token,code,who.uid])).rejects.toThrow(/permission denied/);
  expect((await db.query<{v:boolean}>("select public.marketplace_review_account($1,'approved','') v",[supplier])).rows[0].v).toBe(false);
 });
 await expect(as(owner,()=>db.query("select public.marketplace_review_account($1,'approved','')",[supplier]))).rejects.toThrow(/documents/);
 const ready=async()=>(await db.query<{v:boolean}>('select public.supplier_ready_for_review($1) v',[supplier])).rows[0].v;expect(await ready()).toBe(false);
 for(const type of ['operating_licence','insurance']){const id=randomUUID();await db.query("insert into public.supplier_documents(id,supplier_id,document_type,object_path,mime_type,size_bytes,expires_on) values($1,$2,$3,$4,'application/pdf',100,'2031-01-01')",[id,supplier,type,`${supplier}/${id}.pdf`]);}
 expect(await ready()).toBe(true);await db.query("update public.supplier_documents set state='approved' where supplier_id=$1",[supplier]);
 await as(owner,()=>db.query("select public.marketplace_review_account($1,'approved','')",[supplier]));expect(await state()).toMatchObject({state:'approved',active:true});await assign();
 await as(owner,()=>db.query("select public.marketplace_review_account($1,'suspended','Synthetic reason')",[supplier]));expect(await state()).toMatchObject({state:'suspended',active:false});
 expect((await db.query<{v:string}>('select public.supplier_signup_status($1) v',[who.email])).rows[0].v).toBe('blocked');const again=await signup(who.email);expect(await complete(again.token,again.code,who.uid)).toBeNull();
});
it('signs a returning owner into the same business and joins an existing invitation instead of duplicating it',async()=>{
 const who=await user('invited@example.test'),invited=await createSupplier(db,'Synthetic invited');await db.query('insert into public.supplier_accounts(supplier_id) values($1)',[invited]);
 await db.query("insert into public.supplier_invitations(supplier_id,recipient,channel,role,token_hash) values($1,$2,'email','owner',$3)",[invited,who.email,hex()]);
 const count=async()=>Number((await db.query<{n:number}>('select count(*)::int n from public.suppliers')).rows[0].n),before=await count();
 const first=await signup(who.email);expect(await complete(first.token,first.code,who.uid)).toBe(invited);const second=await signup(who.email);expect(await complete(second.token,second.code,who.uid)).toBe(invited);
 expect(await count()).toBe(before);expect((await db.query('select id from public.supplier_invitations where supplier_id=$1 and redeemed_at is not null',[invited])).rows).toHaveLength(1);
 expect((await db.query('select active from public.suppliers where id=$1',[invited])).rows[0]).toMatchObject({active:true});
});
it('lets an already approved applicant claim the prepared business, and never admits staff addresses',async()=>{
 const email='applicant@example.test',id=(await db.query<{id:string}>("insert into public.partner_applications(business_name,contact_name,email,phone,supplier_type,destination) values('Synthetic applicant','Synthetic contact',$1,'+12025550123','boat','Synthetic harbour') returning id",[email])).rows[0].id;
 const prepared=await as(owner,async()=>(await db.query<{v:string}>('select public.marketplace_review_partner_application($1,true) v',[id])).rows[0].v);
 const {token,code}=await signup(email);expect(await complete(token,code,(await user(email)).uid)).toBe(prepared);
 const staff=await createStaff(db,'sales');expect((await db.query<{v:string}>('select public.supplier_signup_status($1) v',[staff.email])).rows[0].v).toBe('staff');const attempt=await signup(staff.email);expect(await complete(attempt.token,attempt.code,staff.uid)).toBeNull();
});

it('refuses the same phone under another email in any format, but not a different phone',async()=>{
 const first=await user('phone-one@example.test'),a=await signup(first.email,{phone:'01005550199',name:'Synthetic Phone Boats'});expect(await complete(a.token,a.code,first.uid)).toBeTruthy();
 const count=async()=>Number((await db.query<{n:number}>('select count(*)::int n from public.suppliers')).rows[0].n),before=await count();
 const duplicate=async(token:string,code:string)=>(await db.query<{v:boolean}>('select public.supplier_signup_duplicate($1,$2) v',[token,code])).rows[0].v;
 const second=await user('phone-two@example.test');
 for(const phone of ['+20 100 555 0199','00201005550199','0100-555-0199']){const b=await signup(second.email,{phone});expect(await duplicate(b.token,hex())).toBe(false);expect(await duplicate(b.token,b.code)).toBe(true);expect(await complete(b.token,b.code,second.uid)).toBeNull();}
 expect(await count()).toBe(before);const again=await signup(first.email,{phone:'01005550199'});expect(await duplicate(again.token,again.code)).toBe(false);
 const c=await signup(second.email,{phone:'01005550288',name:'synthetic phone-boats'}),other=await complete(c.token,c.code,second.uid);expect(other).toBeTruthy();
 const found=await as(owner,async()=>(await db.query<{v:{supplier_id:string;name:string;reason:string}[]}>('select public.marketplace_possible_duplicates() v')).rows[0].v);
 expect(found).toContainEqual({supplier_id:other,name:'Synthetic Phone Boats',reason:'business name'});
 const sales=await createStaff(db,'sales');expect(await as(sales,async()=>(await db.query<{v:unknown}>('select public.marketplace_possible_duplicates() v')).rows[0].v)).toBeNull();
});
it('reuses the office record for a proven email and reports an email that already owns a business',async()=>{
 const listed=await createSupplier(db,'Synthetic office record');await db.query("update public.suppliers set email='Office@Example.test' where id=$1",[listed]);
 const who=await user('office@example.test'),{token,code}=await signup(who.email);expect(await complete(token,code,who.uid)).toBe(listed);
 expect((await db.query('select state,business_name from public.supplier_accounts where supplier_id=$1',[listed])).rows[0]).toMatchObject({state:'pending_review'});
 const business=async(supplier:string)=>(await db.query<{v:string|null}>('select public.supplier_owner_business($1,$2) v',['OFFICE@example.test',supplier])).rows[0].v;expect(await business(listed)).toBeNull();expect(await business(randomUUID())).toBeTruthy();
});
it('approving a repeat application reuses the first business; rejection still needs a reason',async()=>{
 const apply=async()=>(await db.query<{id:string}>("insert into public.partner_applications(business_name,contact_name,email,phone,supplier_type,destination) values('Synthetic repeat','Synthetic contact','repeat@example.test','+12025550177','boat','Synthetic harbour') returning id")).rows[0].id;
 const approve=async(id:string)=>as(owner,async()=>(await db.query<{v:string}>('select public.marketplace_review_partner_application($1,true) v',[id])).rows[0].v);
 const first=await approve(await apply());expect(await approve(await apply())).toBe(first);const third=await apply();await expect(as(owner,()=>db.query("select public.marketplace_review_partner_application($1,false,'')",[third]))).rejects.toThrow(/reason/);
});
