import {NextRequest,NextResponse} from 'next/server';
import {createClient} from '@/utils/supabase/server';
import {getActiveAdminProfile} from '@/lib/admin-auth';
import {marketplaceEnabled} from '@/lib/marketplace';
import {opaqueToken,tokenHash,validToken,supplierRateLimit,supplierOrigin} from '@/lib/marketplace-security';
import {supportCookie} from '@/lib/supplier-data/support';
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
export async function POST(request:NextRequest){
 const form=request.headers.get('content-type')?.includes('application/x-www-form-urlencoded');
 const body=form?Object.fromEntries(await request.formData()):await request.json().catch(()=>null);
 if(!body)return json({error:'Invalid request'},400);
 if(request.headers.get('origin')!==request.nextUrl.origin||request.headers.get('sec-fetch-site')==='cross-site'){
  if(body.action!=='end'||!supplierOrigin(request,body.csrf))return json({error:'Invalid origin'},403);
 }
 const client=await createClient();const {data:{user}}=await client.auth.getUser();
 const profile=await getActiveAdminProfile(client,user);
 if(!user||!profile||!['owner','manager'].includes(profile.role))return json({error:'Unauthorized'},403);
 if(body.action==='end'){
  const token=request.cookies.get(supportCookie)?.value;
  if(validToken(token)){const {error}=await client.rpc('marketplace_end_support',{p_hash:tokenHash(token)});if(error)return json({error:'Unable to end support session'},503);}
  const response=NextResponse.redirect(new URL('/admin/marketplace',request.url),303);
  response.cookies.set(supportCookie,'',{path:'/',maxAge:0,httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production'});
  response.headers.set('Cache-Control','private, no-store');return response;
 }
 if(!await marketplaceEnabled())return json({error:'Marketplace is disabled.'},404);
 if(body.action!=='start'||typeof body.supplier_id!=='string'||typeof body.reason!=='string'||body.reason.trim().length<3||body.reason.length>300)return json({error:'Select a supplier and enter a support reason.'},400);
 if(!await supplierRateLimit('admin-supplier-support:'+user.id,20))return json({error:'Please try again later.'},429);
 const boot=await client.rpc('marketplace_bootstrap_supplier',{p_supplier:body.supplier_id});
 if(boot.error||boot.data!==true)return json({error:'Unauthorized'},403);
 const token=opaqueToken();const {data,error}=await client.rpc('marketplace_start_support',{p_supplier:body.supplier_id,p_hash:tokenHash(token),p_reason:body.reason.trim()});
 if(error||data!==true)return json({error:'Support access is unavailable. Check permissions and account status.'},403);
 const destination=body.destination==='portal'?'portal':'account';
 const response=json({ok:true,redirect:`/supplier/${destination}?supplier=${encodeURIComponent(body.supplier_id)}`});
 response.cookies.set(supportCookie,token,{path:'/',httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict',maxAge:1800});
 return response;
}
