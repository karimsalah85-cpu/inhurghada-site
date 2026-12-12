import {NextRequest,NextResponse} from 'next/server';
import {createClient} from '@/utils/supabase/server';
import {createAdminClient} from '@/utils/supabase/admin';
import {getActiveAdminProfile} from '@/lib/admin-auth';
import {supplierRateLimit} from '@/lib/marketplace-security';
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
/** Owner initiated only. The existing secret stays inside the deployed server and Vault. */
export async function POST(request:NextRequest){
 if(request.headers.get('origin')!==request.nextUrl.origin||request.headers.get('sec-fetch-site')==='cross-site')return json({error:'Invalid origin'},403);
 const client=await createClient();const {data:{user}}=await client.auth.getUser();
 if(!user||(await getActiveAdminProfile(client,user))?.role!=='owner')return json({error:'Owner access required'},403);
 const body=await request.json().catch(()=>null);if(body?.action!=='configure')return json({error:'Invalid request'},400);
 if(!await supplierRateLimit('marketplace-worker-setup:'+user.id,5))return json({error:'Please try again later.'},429);
 const secret=process.env.CRON_SECRET,db=createAdminClient();
 if(!db||!secret||secret.length<32)return json({error:'Worker configuration is unavailable. Check the production cron secret and database service configuration.'},503);
 const {data,error}=await db.rpc('marketplace_configure_worker',{p_secret:secret});
 if(error||data!==true)return json({error:'Worker setup failed. Check the worker migration and Vault availability.'},503);
 await db.from('supplier_audit_events').insert({actor:user.id,action:'worker_configured',details:{source:'owner_dashboard'}});
 return json({ok:true});
}
