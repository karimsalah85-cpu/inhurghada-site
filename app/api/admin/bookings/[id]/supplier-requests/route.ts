import {NextRequest} from 'next/server';
import {getAdminAuthorization} from '@/lib/admin-permission';
import {marketplaceEnabled} from '@/lib/marketplace';
import {hasValidRequestOrigin} from '@/lib/request-origin';
import {isUuid,noStoreJson} from '@/lib/supplier-dispatch-admin';
export const runtime='nodejs';
export async function GET(_request:NextRequest,context:{params:Promise<{id:string}>}){
 if(!await marketplaceEnabled())return noStoreJson({error:'Not found'},404);
 const {id}=await context.params;if(!isUuid(id))return noStoreJson({error:'Invalid booking identifier.'},400);
 const {allowed}=await getAdminAuthorization('view_bookings');if(!allowed)return noStoreJson({error:'Booking access required.'},403);
 const {allowed:canManage}=await getAdminAuthorization('marketplace_ops');
 return noStoreJson({requests:[],suppliers:[],linked_supplier_ids:[],can_edit:false,can_record_payment:false,portal_managed:true,can_manage_portal:canManage});
}
export async function POST(request:NextRequest){
 if(!hasValidRequestOrigin(request))return noStoreJson({error:'Invalid origin.'},403);
 if(!await marketplaceEnabled())return noStoreJson({error:'Not found'},404);
 const {allowed}=await getAdminAuthorization('edit_bookings');if(!allowed)return noStoreJson({error:'Booking-editing permission required.'},403);
 return noStoreJson({error:'Supplier requests are created automatically for marketplace trips. Use the supplier marketplace operations screen. Other bookings retain operations confirmation.'},410);
}
