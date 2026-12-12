import {NextRequest,NextResponse} from 'next/server';
import {createClient} from '@/utils/supabase/server';
import {getActiveAdminProfile} from '@/lib/admin-auth';
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
export async function POST(request:NextRequest){
 if(request.headers.get('origin')!==request.nextUrl.origin)return json({error:'Invalid origin'},403);
 const client=await createClient();const {data:{user}}=await client.auth.getUser();if(!user||!await getActiveAdminProfile(client,user))return json({error:'Unauthorized'},401);
 const body=await request.json().catch(()=>null);if(!body||!['approve','reject'].includes(body.action))return json({error:'Invalid request'},400);
 const {data,error}=await client.rpc('marketplace_review_partner_application',{p_id:body.id,p_approve:body.action==='approve',p_reason:body.reason||''});
 return error||!data?json({error:'Unable to review. Check permission, review state and rejection reason.'},409):json({ok:true});
}
