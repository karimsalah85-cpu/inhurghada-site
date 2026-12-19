import {after,NextRequest,NextResponse} from 'next/server';
import {deliverMarketplaceNotifications} from '@/lib/marketplace-notifications';
import {supplierSession} from '@/lib/supplier-data/session';
import {marketplaceEnabled} from '@/lib/marketplace';
import {createAdminClient} from '@/utils/supabase/admin';
import {notifyResourceAdded,notifyTripSubmitted,notifyWhenReadyForReview} from '@/lib/supplier-onboarding-mail';
import {supplierOrigin} from '@/lib/marketplace-security';
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
export async function POST(request:NextRequest){
 if(!(await marketplaceEnabled()))return json({error:'Not found'},404);
 const body=await request.json().catch(()=>null);if(!body||!supplierOrigin(request,body.csrf))return json({error:'Not found'},404);
 const session=await supplierSession();if(!session)return json({error:'Not found'},404);
 if(session.support&&['logout','remove_member','revoke_invite'].includes(body.action))return json({error:'Use End session to return to admin. Team changes require the supplier’s own session.'},403);
 if(body.action==='logout'){await session.client.auth.signOut();return json({ok:true});}
 if(!session.accounts.some(a=>a.supplier_id===body.supplier_id))return json({error:'Not found'},404);
 let result;
 switch(body.action){
 case 'revoke_invite':result=await session.client.rpc('supplier_revoke_invite',{p_id:body.id});break;
 case 'reply':result=await session.client.rpc('supplier_reply_request',{p_id:body.id,p_version:Number(body.version),p_action:body.decision,p_reason:body.reason||''});break;
 case 'profile':result=await session.client.rpc('supplier_save_account',{p_supplier:body.supplier_id,p_profile:body.profile,p_accept_terms:body.accept_terms===true});break;
 case 'remove_member':result=await session.client.rpc('supplier_remove_member',{p_supplier:body.supplier_id,p_user:body.user_id});break;
 case 'revision':result=await session.client.rpc('supplier_save_revision',{p_supplier:body.supplier_id,p_id:body.id||null,p_data:body.revision,p_submit:body.submit===true});break;
 case 'departure':result=await session.client.rpc('supplier_set_departure',{p_supplier:body.supplier_id,p_resource:body.resource_id,p_date:body.date,p_time:body.time||'00:00',p_capacity:Number(body.capacity),p_blocked:body.blocked===true});break;
 case 'add_resource':result=await session.client.rpc('supplier_add_resource',{p_supplier:body.supplier_id,p_name:String(body.name||''),p_kind:body.kind,p_capacity:Number(body.capacity)});break;
 case 'capacity_request':result=await session.client.rpc('supplier_request_capacity',{p_supplier:body.supplier_id,p_resource:body.resource_id,p_capacity:Number(body.capacity)});break;
 default:return json({error:'Invalid action'},400);
 }
 if(result.error||!result.data)return json({error:'Could not save. Check the required fields, current request version and permissions.'},409);
 if(body.action==='reply')after(()=>deliverMarketplaceNotifications().catch(()=>console.error('Supplier delivery deferred')));
 if(!session.support&&(body.action==='add_resource'||(body.action==='revision'&&body.submit===true)))after(async()=>{const db=createAdminClient();if(!db)return;if(body.action==='add_resource')await notifyResourceAdded(db,body.supplier_id);else await notifyTripSubmitted(db,body.supplier_id,String(result.data));});
 if(body.action==='profile'&&!session.support)after(async()=>{const db=createAdminClient();if(db)await notifyWhenReadyForReview(db,body.supplier_id);});
 return json({ok:true,id:typeof result.data==='string'?result.data:undefined});
}
