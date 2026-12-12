import {beforeAll,afterAll,it,expect} from 'vitest';
import {createFinanceDatabase,actAs,owner,system,createStaff,type FinanceDb} from './support/finance-db';
let db:FinanceDb,id:string;
beforeAll(async()=>{db=await createFinanceDatabase();await db.exec('grant usage on schema public,auth to authenticated,anon');id=(await db.query<{id:string}>("insert into public.partner_applications(business_name,contact_name,email,phone,supplier_type,destination) values('Synthetic boat company','Synthetic contact','synthetic-partner@example.test','+12025550123','boat','Synthetic harbour') returning id")).rows[0].id;},120000);
afterAll(async()=>{await db?.close();});
async function as<T>(user:typeof owner,run:()=>Promise<T>){await actAs(db,user);await db.exec('set role authenticated');try{return await run();}finally{await db.exec('reset role');await actAs(db,system);}}
it('keeps applications private and creates no Auth identity, supplier or invitation on submission',async()=>{
 expect((await db.query('select * from public.suppliers')).rows).toHaveLength(0);expect((await db.query('select * from public.supplier_invitations')).rows).toHaveLength(0);
 await db.exec('set role anon');try{await expect(db.query('select * from public.partner_applications')).rejects.toThrow(/permission denied/);}finally{await db.exec('reset role');}
 const sales=await createStaff(db,'sales');await as(sales,async()=>{expect((await db.query<{v:unknown}>('select public.marketplace_partner_applications() v')).rows[0].v).toBeNull();await expect(db.query('select public.marketplace_review_partner_application($1,true)',[id])).rejects.toThrow(/insufficient_privilege/);});
});
it('creates only a pending business account on explicit admin approval and is idempotent',async()=>{
 let supplier:string|undefined;await as(owner,async()=>{supplier=(await db.query<{id:string}>('select public.marketplace_review_partner_application($1,true) id',[id])).rows[0].id;expect((await db.query<{id:string}>('select public.marketplace_review_partner_application($1,true) id',[id])).rows[0].id).toBe(supplier);});
 expect((await db.query('select * from public.suppliers')).rows).toHaveLength(1);expect((await db.query('select state,terms_version from public.supplier_accounts where supplier_id=$1',[supplier])).rows[0]).toMatchObject({state:'pending_review',terms_version:null});expect((await db.query('select * from public.supplier_users')).rows).toHaveLength(0);expect((await db.query('select * from public.supplier_invitations')).rows).toHaveLength(0);
});
it('requires rejection reasons and permits only one pending request per email',async()=>{
 const args=['Synthetic activity','Synthetic contact','second-partner@example.test','+12025550124','activities','Synthetic harbour'];
 const insert="insert into public.partner_applications(business_name,contact_name,email,phone,supplier_type,destination) values($1,$2,$3,$4,$5,$6) returning id";
 const second=(await db.query<{id:string}>(insert,args)).rows[0].id;await expect(db.query(insert,args)).rejects.toThrow(/unique/);
 await as(owner,async()=>{await expect(db.query('select public.marketplace_review_partner_application($1,false,$2)',[second,''])).rejects.toThrow(/reason/);await db.query('select public.marketplace_review_partner_application($1,false,$2)',[second,'Synthetic review reason']);});
});
