import {NextRequest} from 'next/server';
import {getAdminAuthorization} from '@/lib/admin-permission';
import {marketplaceEnabled} from '@/lib/marketplace';
import {hasValidRequestOrigin} from '@/lib/request-origin';
import {noStoreJson} from '@/lib/supplier-dispatch-admin';
export const runtime='nodejs';
export async function PATCH(request:NextRequest){
 if(!hasValidRequestOrigin(request))return noStoreJson({error:'Invalid origin.'},403);
 if(!await marketplaceEnabled())return noStoreJson({error:'Not found'},404);
 const {allowed}=await getAdminAuthorization('edit_bookings');if(!allowed)return noStoreJson({error:'Booking-editing permission required.'},403);
 return noStoreJson({error:'Legacy supplier links and request actions are retired. Use the supplier marketplace operations screen.'},410);
}
