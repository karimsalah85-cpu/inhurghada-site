import {NextRequest,NextResponse} from 'next/server';
import {supplierSession} from '@/lib/supplier-data/session';
import {createAdminClient} from '@/utils/supabase/admin';
import {marketplaceEnabled} from '@/lib/marketplace';
import {supplierOrigin,supplierRateLimit} from '@/lib/marketplace-security';
export async function POST(request:NextRequest){
 const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
 if(!await marketplaceEnabled())return json({error:'Not found'},404);
 const body=await request.json().catch(()=>null);if(!body||!supplierOrigin(request,body.csrf))return json({error:'Not found'},404);
 const session=await supplierSession();if(!session||session.support||!session.accounts.some(a=>a.supplier_id===body.supplier_id&&a.role==='owner'))return json({error:'Not found'},404);
 if(typeof body.phone!=='string'||!/^\+[1-9][0-9]{7,14}$/.test(body.phone)||!['start','verify'].includes(body.action))return json({error:'Enter a phone number with its country code.'},400);
 if(!await supplierRateLimit('supplier-phone:'+session.user.id,5))return json({error:'Please try again later.'},429);
 const sid=process.env.TWILIO_ACCOUNT_SID,token=process.env.TWILIO_AUTH_TOKEN,service=process.env.TWILIO_VERIFY_SERVICE_SID;
 if(!sid||!token||!service)return json({error:'Phone verification is not configured. Your verified email remains available.'},503);
 const verify=body.action==='verify';if(verify&&(typeof body.code!=='string'||!/^\d{4,10}$/.test(body.code)))return json({error:'Enter the verification code.'},400);
 const payload=new URLSearchParams({To:body.phone,...(verify?{Code:body.code}:{Channel:'whatsapp'})});
 const response=await fetch(`https://verify.twilio.com/v2/Services/${service}/${verify?'VerificationCheck':'Verifications'}`,{method:'POST',headers:{Authorization:`Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,'Content-Type':'application/x-www-form-urlencoded'},body:payload});
 const result=await response.json().catch(()=>null);
 if(!response.ok||!result)return json({error:'Verification is unavailable. Please try again.'},409);
 if(!verify)return json({ok:true});
 if(result.status!=='approved'||result.to!==body.phone)return json({error:'Verification code is invalid or expired.'},409);
 const db=createAdminClient();if(!db)return json({error:'Unavailable'},503);
 const {data,error}=await db.rpc('supplier_record_verified_phone',{p_supplier:body.supplier_id,p_user:session.user.id,p_phone:body.phone});
 return error||data!==true?json({error:'Unable to save verified phone.'},409):json({ok:true});
}
