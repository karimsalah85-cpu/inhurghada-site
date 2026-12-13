import {randomInt} from 'node:crypto';
import {NextRequest,NextResponse} from 'next/server';
import type {EmailOtpType} from '@supabase/supabase-js';
import {createAdminClient} from '@/utils/supabase/admin';
import {createClient} from '@/utils/supabase/server';
import {getActiveAdminProfile} from '@/lib/admin-auth';
import {marketplaceEnabled} from '@/lib/marketplace';
import {inviteCookie,supplierOrigin,supplierRateLimit,tokenHash,validToken} from '@/lib/marketplace-security';
import {sendBookingEmail,sendWhatsAppMessage} from '@/lib/booking-service';
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex'}});
const denied=()=>reply({error:'Unable to continue. Check the invitation or verification code.'},404);
export async function POST(request:NextRequest){
 if(!(await marketplaceEnabled()))return denied();
 const body=await request.json().catch(()=>null);if(!body||!supplierOrigin(request,body.csrf))return denied();
 const ip=request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||'unknown';
 if(!(await supplierRateLimit('supplier-auth:'+tokenHash(ip),15)))return reply({error:'Please try again later.'},429);
 const db=createAdminClient();if(!db)return denied();const client=await createClient();
 // A supplier session would silently replace a staff member's admin session in this browser.
 const {data:{user}}=await client.auth.getUser();if(user&&await getActiveAdminProfile(client,user))return reply({error:'You are signed in as Daily Red Sea staff. Use a private window to sign in as a supplier. / أنت مسجل الدخول كموظف. استخدم نافذة خاصة للدخول كمورد.'},409);
 if(body.action==='login_code'){
  const email=typeof body.email==='string'?body.email.trim().toLowerCase():'';
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||!(await supplierRateLimit('supplier-login:'+tokenHash(email),5)))return reply({ok:true});
  // Never create users through the public login flow. Auth verifies OTP; table membership authorizes access.
  const eligible=await db.rpc('supplier_login_recipient',{p_email:email});if(eligible.error||eligible.data!==true)return reply({ok:true});
  // Supabase's own mailer sends a link, not a code, so create the code here and
  // deliver it ourselves. The recipient check above guarantees the user exists.
  const {data:link,error:linkError}=await db.auth.admin.generateLink({type:'magiclink',email});
  const code=link?.properties?.email_otp;
  if(linkError||!code){console.error('Supplier sign-in code could not be created',linkError?.code);return reply({ok:true});}
  const sent=await sendBookingEmail(email,'Daily Red Sea sign-in code',`<p>Daily Red Sea supplier sign-in code: ${code}. Do not share this code.</p>`,undefined,{bcc:false});
  if(!sent.success)console.error('Supplier sign-in code could not be delivered');
  return reply({ok:true});
 }
 if(body.action==='login_verify'){
  if(typeof body.email!=='string'||typeof body.code!=='string'||!/^\d{6,8}$/.test(body.code))return denied();
  const {error}=await client.auth.verifyOtp({email:body.email.trim().toLowerCase(),token:body.code,type:'email'});
  if(error)return denied();const {data,error:memberError}=await client.rpc('supplier_my_accounts');
  if(memberError||!Array.isArray(data)||!data.length){await client.auth.signOut();return denied();}return reply({ok:true});
 }
 const token=request.cookies.get(inviteCookie)?.value;if(!validToken(token))return denied();
 const hash=tokenHash(token);const {data:invite,error}=await db.from('supplier_invitations').select('*').eq('token_hash',hash).is('revoked_at',null).is('redeemed_at',null).gt('expires_at',new Date().toISOString()).maybeSingle();
 if(error||!invite)return denied();
 if(body.action==='invite_code'){
  if(!(await supplierRateLimit('supplier-invite-code:'+hash,3)))return reply({error:'Please try again later.'},429);
  const code=String(randomInt(100000,1000000));
  const {error:writeError}=await db.from('supplier_invitations').update({code_hash:tokenHash(token+':'+code),code_expires_at:new Date(Date.now()+600000).toISOString(),attempts:0}).eq('id',invite.id).is('redeemed_at',null);
  if(writeError)return denied();
  const message=`Daily Red Sea supplier verification code: ${code}. Expires in 10 minutes. Do not share this code.`;
  const result=invite.channel==='email'?await sendBookingEmail(invite.recipient,'Daily Red Sea verification',`<p>${message}</p>`,undefined,{bcc:false}):await sendWhatsAppMessage(invite.recipient,message);
  if(!result.success)return reply({error:'Verification delivery is unavailable. Contact operations.'},503);
  return reply({ok:true});
 }
 if(body.action!=='redeem'||typeof body.code!=='string'||!/^\d{6}$/.test(body.code)||invite.attempts>=5||!invite.code_expires_at||new Date(invite.code_expires_at).getTime()<=Date.now())return denied();
 const codeHash=tokenHash(token+':'+body.code);
 // Persist failed attempts atomically, including concurrent guesses, BEFORE creating an Auth user.
 const {data:proof,error:proofError}=await db.rpc('supplier_verify_invite_code',{p_hash:hash,p_code_hash:codeHash});
 if(proofError||proof!==true)return denied();
 if(invite.channel!=='email')return reply({error:'Phone invitation redemption requires an email invitation from operations.'},503);
 // generateLink creates the user server-side only during verified redemption;
 // it does not send email or expose a sign-up endpoint.
 const {data:link,error:linkError}=await db.auth.admin.generateLink({type:'magiclink',email:invite.recipient});
 if(linkError||!link.user||!link.properties?.hashed_token)return denied();
 const {data:supplier,error:redeemError}=await db.rpc('supplier_redeem_invite',{p_hash:hash,p_code_hash:codeHash,p_user:link.user.id});
 if(redeemError||!supplier)return denied();
 // Auth returns a 'signup' token for a new user and 'magiclink' for an existing one.
 const {error:sessionError}=await client.auth.verifyOtp({token_hash:link.properties.hashed_token,type:link.properties.verification_type as EmailOtpType});
 if(sessionError)console.error('Supplier invitation session failed',sessionError.code);
 if(sessionError)return reply({error:'Invitation redeemed. Use supplier sign in to continue.'},409);
 const response=reply({ok:true,supplier_id:supplier});response.cookies.delete(inviteCookie);return response;
}
