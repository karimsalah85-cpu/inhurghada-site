import 'server-only';
import {z} from 'zod';
import {supportClient} from './support';
import {createClient} from '@/utils/supabase/server';
import {readSupplierBookingView,supplierBookingViewSchema,type SupplierBookingView} from '@/lib/supplier-booking-view';
export type SupplierAccount={supplier_id:string;business_name:string|null;state:string;role:'owner'|'staff'|'guide';language:'en'|'ar'};
export type SupplierDeparture={id:string;resource_id:string;resource_name:string;service_date:string;start_time:string;capacity:number|null;reserved:number;blocked:boolean};
export type PortalBooking={id:string;state:string;version:number;deadline:string;departure_at:string;view:SupplierBookingView};
const accountSchema=z.object({supplier_id:z.string().uuid(),business_name:z.string().max(160).nullable(),state:z.enum(['pending_review','approved','rejected','suspended']),role:z.enum(['owner','staff','guide']),language:z.enum(['en','ar'])}).strict();
const departureSchema=z.object({id:z.string().uuid(),resource_id:z.string().uuid(),resource_name:z.string().max(160),service_date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),start_time:z.string().max(16),capacity:z.number().int().min(1).max(500).nullable(),reserved:z.number().int().nonnegative(),blocked:z.boolean()}).strict();
const timestamp=z.string().max(40).refine(value=>Number.isFinite(Date.parse(value)));
const portalSchema=z.object({id:z.string().uuid(),state:z.enum(['pending','accepted','declined','timed_out','cancelled']),version:z.number().int().positive(),deadline:timestamp,departure_at:timestamp,view:supplierBookingViewSchema}).strict();
/** Every RPC runs with the authenticated supplier session, never service-role. */
export async function supplierSession(){
 const client=await createClient();const {data:{user},error}=await client.auth.getUser();
 if(error||!user)return null;
 let activeClient=client;let support=false;
 let response=await client.rpc('supplier_my_accounts');
 if(!response.error&&Array.isArray(response.data)&&response.data.length===0){
  const delegated=await supportClient(client);if(delegated){activeClient=delegated;support=true;response=await delegated.rpc('supplier_my_accounts');}
 }
 const parsed=z.array(accountSchema).safeParse(response.data);
 if(response.error||!parsed.success||!parsed.data.length)return null;
 return {client:activeClient,user,accounts:parsed.data,support};
}
export async function supplierPortal(supplierId:string){
 const session=await supplierSession();const account=session?.accounts.find(a=>a.supplier_id===supplierId);
 if(!session||!account)return null;
 const [{data,error},{data:slots,error:slotError}]=await Promise.all([session.client.rpc('supplier_portal_bookings',{p_supplier:supplierId}),session.client.rpc('supplier_departures',{p_supplier:supplierId})]);
 if(error||slotError)return null;
 let bookings:PortalBooking[]=[];let departures:SupplierDeparture[]=[];
 try{bookings=z.array(portalSchema).parse(data??[]);departures=z.array(departureSchema).parse(slots??[]);}catch{return null;}
 return {account,bookings,departures};
}
export async function supplierOwnerData(supplierId:string){
 const session=await supplierSession();if(!session)return null;
 const [{data:profile,error},{data:revisions,error:revisionError},{data:invites,error:inviteError}]=await Promise.all([
 session.client.rpc('supplier_account_data',{p_supplier:supplierId}),session.client.rpc('supplier_revisions',{p_supplier:supplierId}),session.client.rpc('supplier_pending_invites',{p_supplier:supplierId})]);
 if(error||revisionError||inviteError||!profile||!revisions)return null;
 return {...profile,...revisions,invites:invites||[]};
}
export {readSupplierBookingView};
