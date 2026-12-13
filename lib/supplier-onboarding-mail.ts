import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import {customerEmailBcc,sendBookingEmail} from '@/lib/booking-service';
import {escapeHtml} from '@/lib/email/layout';
import {supplierRateLimit} from '@/lib/marketplace-security';
import {siteUrl} from '@/lib/seo';

/** Onboarding mail is best effort: a mail failure must never undo a saved account or decision. */
async function send(to:string,subject:string,paragraphs:string[],link:{url:string;label:string}){
 try{
  const html=paragraphs.map(text=>`<p>${escapeHtml(text)}</p>`).join('')+`<p><a href="${escapeHtml(link.url)}">${escapeHtml(link.label)}</a></p>`;
  const result=await sendBookingEmail(to,subject,html,undefined,{bcc:false});
  if(!result.success)console.error('Supplier onboarding email was not accepted',subject);
 }catch{console.error('Supplier onboarding email failed',subject);}
}
const office=()=>process.env.BOOKING_NOTIFICATION_EMAIL||customerEmailBcc;
const review={url:`${siteUrl}/admin/marketplace`,label:'Open supplier review'};
async function name(db:SupabaseClient,supplier:string){
 const {data}=await db.from('supplier_accounts').select('business_name').eq('supplier_id',supplier).maybeSingle();return data?.business_name||'A supplier';
}
export async function notifyAccountCreated(db:SupabaseClient,supplier:string){
 await send(office(),'New supplier account',[`${await name(db,supplier)} created a supplier account with a verified email.`,'They cannot see bookings or guests. You will get another email when their documents are ready to review.'],review);
}
export async function notifyWhenReadyForReview(db:SupabaseClient,supplier:string){
 const {data,error}=await db.rpc('supplier_ready_for_review',{p_supplier:supplier});
 if(error||data!==true||!await supplierRateLimit('supplier-ready:'+supplier,1))return;
 await send(office(),'Supplier ready for review',[`${await name(db,supplier)} accepted the terms and uploaded every required document.`],review);
}
export async function notifyReviewDecision(db:SupabaseClient,supplier:string,decision:'approved'|'rejected',reason:string){
 const {data}=await db.from('supplier_accounts').select('email,language').eq('supplier_id',supplier).maybeSingle();if(!data?.email)return;
 const arabic=data.language==='ar',approved=decision==='approved';
 const subject=approved?(arabic?'تم اعتماد حسابك لدى Daily Red Sea':'Your Daily Red Sea supplier account is approved'):(arabic?'مطلوب تعديل في حساب المورد':'Your supplier account needs changes');
 const text=approved?(arabic?'تمت مراجعة مستنداتك واعتماد حسابك.':'We reviewed your documents and approved your account.'):(arabic?'راجعنا بياناتك، ونحتاج إلى تعديل قبل الاعتماد.':'We reviewed your details and need a change before we can approve you.');
 await send(data.email,subject,[text,...(reason&&!approved?[reason]:[])],{url:`${siteUrl}/supplier/login${arabic?'?lang=ar':''}`,label:arabic?'افتح حساب المورد':'Open your supplier account'});
}
