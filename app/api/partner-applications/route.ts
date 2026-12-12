import {NextRequest,NextResponse} from 'next/server';
import {z} from 'zod';
import {createAdminClient} from '@/utils/supabase/admin';
import {supplierRateLimit,tokenHash} from '@/lib/marketplace-security';
const schema=z.object({business_name:z.string().trim().min(2).max(160),contact_name:z.string().trim().min(2).max(120),email:z.string().trim().email().max(180).transform(v=>v.toLowerCase()),phone:z.string().trim().min(7).max(40),supplier_type:z.enum(['boat','vehicle','diving','activities']),destination:z.string().trim().min(2).max(160),message:z.string().trim().max(1500).default(''),language:z.enum(['en','ar','de','ru','pl','zh','it']).default('en'),consent:z.literal(true),website:z.string().max(200).optional()}).strict();
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function POST(request:NextRequest){
 if(process.env.VERCEL_ENV==='preview')return json({error:'Applications are disabled in previews.'},503);
 if(request.headers.get('origin')!==request.nextUrl.origin||request.headers.get('sec-fetch-site')==='cross-site')return json({error:'Invalid origin'},403);
 const raw=await request.text();if(raw.length>10000)return json({error:'Request too large'},413);
 let input;try{input=JSON.parse(raw);}catch{return json({error:'Invalid request'},400);}
 const parsed=schema.safeParse(input);if(!parsed.success)return json({error:'Complete the required fields and contact consent.'},400);
 const {consent,website,...data}=parsed.data;void consent;if(website)return json({ok:true});
 const ip=request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||'unknown';
 if(!await supplierRateLimit('partner-application-ip:'+tokenHash(ip),5)||!await supplierRateLimit('partner-application-email:'+tokenHash(data.email),3))return json({error:'Please try again later.'},429);
 const db=createAdminClient();if(!db)return json({error:'Applications are temporarily unavailable.'},503);
 const {error}=await db.from('partner_applications').insert(data);
 if(error&&error.code!=='23505')return json({error:'Applications are temporarily unavailable.'},503);
 return json({ok:true});
}
