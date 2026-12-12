import {NextRequest,NextResponse} from 'next/server';
import {createAdminClient} from '@/utils/supabase/admin';
import {supplierSession} from '@/lib/supplier-data/session';
import {marketplaceEnabled} from '@/lib/marketplace';
import {supplierOrigin,supplierRateLimit,opaqueToken,tokenHash} from '@/lib/marketplace-security';
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
export async function POST(request:NextRequest){
 if(!(await marketplaceEnabled()))return json({error:'Not found'},404);
 const body=await request.json().catch(()=>null);if(!body||!supplierOrigin(request,body.csrf))return json({error:'Not found'},404);
 const session=await supplierSession();if(!session||session.support||!session.accounts.some(a=>a.supplier_id===body.supplier_id&&a.role==='owner'))return json({error:'Not found'},404);
 if(!(await supplierRateLimit('supplier-invites:'+session.user.id,10)))return json({error:'Please try again later.'},429);
 if(typeof body.email!=='string'||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.email)||!['owner','staff','guide'].includes(body.role))return json({error:'A valid email and role are required.'},400);
 const token=opaqueToken();const db=createAdminClient();if(!db)return json({error:'Unavailable'},503);
 const {error}=await db.from('supplier_invitations').insert({supplier_id:body.supplier_id,recipient:body.email.trim().toLowerCase(),channel:'email',role:body.role,token_hash:tokenHash(token)});
 if(error)return json({error:'Unable to create invitation'},503);
 // The owner explicitly shares the invitation; creating it sends no message.
 return json({ok:true,url:new URL('/supplier/join/'+token,request.nextUrl.origin).toString()});
}
