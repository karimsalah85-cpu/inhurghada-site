import {randomUUID} from 'node:crypto';
import type {FinanceDb} from './finance-db';
/** Synthetic fixtures use the same complete approval prerequisites as production. */
export async function approveSyntheticSupplier(db:FinanceDb,supplier:string){
 await db.query("insert into public.supplier_accounts(supplier_id,state,business_name,supplier_type,contact_name,destination,terms_version,submitted_at) values($1,'approved','Synthetic provider','activities','Synthetic owner','Synthetic harbour','supplier-terms-v1',now()) on conflict(supplier_id) do update set state='approved',supplier_type='activities',business_name='Synthetic provider',contact_name='Synthetic owner',destination='Synthetic harbour',terms_version='supplier-terms-v1',submitted_at=now()",[supplier]);
 for(const type of ['operating_licence','insurance']){const id=randomUUID();await db.query("insert into public.supplier_documents(id,supplier_id,document_type,object_path,mime_type,size_bytes,expires_on,state) values($1,$2,$3,$4,'application/pdf',100,current_date+3650,'approved')",[id,supplier,type,`${supplier}/${id}.pdf`]);}
}
