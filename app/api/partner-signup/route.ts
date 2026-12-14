import {randomInt} from 'node:crypto';
import {NextRequest,NextResponse} from 'next/server';
import type {EmailOtpType} from '@supabase/supabase-js';
import {z} from 'zod';
import {createAdminClient} from '@/utils/supabase/admin';
import {createClient} from '@/utils/supabase/server';
import {getActiveAdminProfile} from '@/lib/admin-auth';
import {sendBookingEmail} from '@/lib/booking-service';
import {marketplaceEnabled} from '@/lib/marketplace';
import {opaqueToken,supplierRateLimit,tokenHash,validToken} from '@/lib/marketplace-security';
import {notifyAccountCreated} from '@/lib/supplier-onboarding-mail';
import {supplierTermsVersion} from '@/lib/supplier-terms';

const signupCookie='drs_supplier_signup';
const startSchema=z.object({action:z.literal('start'),business_name:z.string().trim().min(2).max(160),contact_name:z.string().trim().min(2).max(120),email:z.string().trim().email().max(180).transform(value=>value.toLowerCase()),phone:z.string().trim().min(7).max(40),supplier_type:z.enum(['boat','vehicle','diving','activities']),destination:z.string().trim().min(2).max(160),language:z.enum(['en','ar']),terms:z.literal(true),website:z.string().max(200).optional()}).strict();
const verifySchema=z.object({action:z.literal('verify'),code:z.string().regex(/^\d{6}$/)}).strict();
type Reason='invalid'|'origin'|'unavailable'|'rate_limited'|'staff_session'|'wrong_code'|'expired'|'not_allowed'|'duplicate'|'sign_in';
const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex'};
const ok=(body:Record<string,unknown>={})=>NextResponse.json({ok:true,...body},{headers});
const fail=(error:Reason,status:number)=>NextResponse.json({error},{status,headers});

/** Creates a supplier account only after the applicant proves they own the email address. */
export async function POST(request:NextRequest){
 if(process.env.VERCEL_ENV==='preview')return fail('unavailable',503);
 if(request.headers.get('origin')!==request.nextUrl.origin||request.headers.get('sec-fetch-site')==='cross-site')return fail('origin',403);
 const raw=await request.text();if(raw.length>10000)return fail('invalid',413);
 let input:unknown;try{input=JSON.parse(raw);}catch{return fail('invalid',400);}
 const parsed=z.union([startSchema,verifySchema]).safeParse(input);if(!parsed.success)return fail('invalid',400);
 if(!await marketplaceEnabled())return fail('unavailable',503);
 const ip=tokenHash(request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||'unknown');
 const db=createAdminClient();if(!db)return fail('unavailable',503);
 const client=await createClient();
 // Signing in here would replace a staff member's admin session in the same browser.
 const {data:{user}}=await client.auth.getUser();if(user&&await getActiveAdminProfile(client,user))return fail('staff_session',409);

 if(parsed.data.action==='start'){
  const {email,website,business_name,contact_name,phone,supplier_type,destination,language}=parsed.data;
  if(website)return ok();
  if(!await supplierRateLimit('supplier-signup-ip:'+ip,5)||!await supplierRateLimit('supplier-signup-email:'+tokenHash(email),3)||!await supplierRateLimit('supplier-signup-all',60))return fail('rate_limited',429);
  const token=opaqueToken(),code=String(randomInt(100000,1000000));
  const {data:status,error:statusError}=await db.rpc('supplier_signup_status',{p_email:email});if(statusError)return fail('unavailable',503);
  if(status==='open'){
   await db.from('supplier_signups').delete().lt('expires_at',new Date().toISOString());
   const {error}=await db.from('supplier_signups').insert({token_hash:tokenHash(token),email,business_name,contact_name,phone,supplier_type,destination,language,terms_version:supplierTermsVersion,code_hash:tokenHash(token+':'+code)});
   if(error)return fail('unavailable',503);
  }
  // The browser always sees the same answer. Only the owner of the inbox learns more.
  const arabic=language==='ar';
  const message=status==='open'
   ?(arabic?`رمز التحقق لحساب المورد لدى Daily Red Sea: ${code}. صالح لمدة 15 دقيقة. لا تشارك هذا الرمز.`:`Your Daily Red Sea supplier verification code: ${code}. It is valid for 15 minutes. Do not share it.`)
   :(arabic?'لا يمكن استخدام هذا البريد الإلكتروني لإنشاء حساب مورد. تواصل معنا أو استخدم بريداً آخر.':'This email address cannot be used for a supplier account. Contact us or use a different address.');
  const sent=await sendBookingEmail(email,arabic?'حساب المورد لدى Daily Red Sea':'Your Daily Red Sea supplier account',`<p>${message}</p>`,undefined,{bcc:false});
  if(!sent.success)return fail('unavailable',503);
  const response=ok();response.cookies.set(signupCookie,token,{httpOnly:true,secure:true,sameSite:'lax',path:'/api/partner-signup',maxAge:900});return response;
 }

 if(!await supplierRateLimit('supplier-signup-verify:'+ip,20))return fail('rate_limited',429);
 const token=request.cookies.get(signupCookie)?.value;if(!validToken(token))return fail('expired',410);
 const hash=tokenHash(token),codeHash=tokenHash(token+':'+parsed.data.code);
 const {data:proof,error:proofError}=await db.rpc('supplier_signup_verify',{p_hash:hash,p_code_hash:codeHash});
 if(proofError)return fail('unavailable',503);
 if(proof!=='ok')return proof==='wrong'?fail('wrong_code',400):fail('expired',410);
 const {data:signup}=await db.from('supplier_signups').select('email').eq('token_hash',hash).maybeSingle();if(!signup)return fail('expired',410);
 const {data:status}=await db.rpc('supplier_signup_status',{p_email:signup.email});if(status!=='open')return fail('not_allowed',403);
 const {data:duplicate,error:duplicateError}=await db.rpc('supplier_signup_duplicate',{p_hash:hash,p_code_hash:codeHash});if(duplicateError)return fail('unavailable',503);
 if(duplicate)return fail('duplicate',409);
 // Creates the Auth user on the server only now that the code is proven; sends no email.
 const {data:link,error:linkError}=await db.auth.admin.generateLink({type:'magiclink',email:signup.email});
 if(linkError||!link.user||!link.properties?.hashed_token){console.error('Supplier signup user could not be created',linkError?.code);return fail('unavailable',503);}
 const {count:existing}=await db.from('supplier_users').select('supplier_id',{count:'exact',head:true}).eq('user_id',link.user.id).eq('role','owner').eq('active',true);
 const {data:supplier,error:completeError}=await db.rpc('supplier_signup_complete',{p_hash:hash,p_code_hash:codeHash,p_user:link.user.id});
 if(completeError||!supplier){console.error('Supplier signup could not be completed',completeError?.code);return fail('unavailable',503);}
 if(!existing)await notifyAccountCreated(db,supplier);
 const {error:sessionError}=await client.auth.verifyOtp({token_hash:link.properties.hashed_token,type:link.properties.verification_type as EmailOtpType});
 if(sessionError){console.error('Supplier signup session failed',sessionError.code);return fail('sign_in',409);}
 const response=ok({supplier_id:supplier});response.cookies.set(signupCookie,'',{path:'/api/partner-signup',maxAge:0});return response;
}
