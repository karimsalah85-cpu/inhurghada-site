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
export async function notifyResourceAdded(db:SupabaseClient,supplier:string){
 if(!await supplierRateLimit('supplier-resource-mail:'+supplier,3))return;
 await send(office(),'Supplier added a boat or vehicle',[`${await name(db,supplier)} added a boat or vehicle. Check the name and seats, then set it to Approved under Resources & approved capacity.`],review);
}
export async function notifyTripSubmitted(db:SupabaseClient,supplier:string,revision:string){
 if(!await supplierRateLimit('supplier-trip-mail:'+revision,1))return;
 const {data}=await db.from('supplier_trip_revisions').select('translations,resource_id').eq('id',revision).maybeSingle();
 const translations=(data?.translations||{}) as Record<string,{title?:string}>;
 const title=translations.en?.title||translations.ar?.title||'A new trip';
 const missing=['en','ar','de','ru','pl','zh','it'].filter(l=>!translations[l]?.title?.trim()).length;
 const {data:resource}=data?await db.from('capacity_resources').select('status').eq('id',data.resource_id).maybeSingle():{data:null};
 await send(office(),'Trip submitted for review',[`${await name(db,supplier)} submitted a trip for review: ${title}.`,
  ...(missing?[`${missing} of 7 languages still need a translation before it can be published.`]:[]),
  ...(resource?.status==='pending'?['Their boat or vehicle is still pending: approve it under Resources & approved capacity.']:[]),
  'Set the selling price, add photos and publish under Trip review & publication.'],review);
}
/** approved: account approved. rejected: account declined for good. changes: a document or detail needs fixing. */
export async function notifyReviewDecision(db:SupabaseClient,supplier:string,decision:'approved'|'rejected'|'changes',reason:string){
 const {data}=await db.from('supplier_accounts').select('email,language').eq('supplier_id',supplier).maybeSingle();if(!data?.email)return;
 const arabic=data.language==='ar';
 const copy:Record<'approved'|'rejected'|'changes',[string,string[]]>={
  approved:arabic?['تم اعتماد حسابك لدى Daily Red Sea',['تمت مراجعة مستنداتك واعتماد حسابك.','الخطوة التالية: أضف قاربك أو مركبتك وأول رحلة لك من حسابك. اكتب الرحلة بالعربية أو الإنجليزية، ونحن نترجمها ونضيف سعر البيع ثم ننشرها.']]
   :['Your Daily Red Sea supplier account is approved',['We reviewed your documents and approved your account.','Next step: add your boat or vehicle and your first trip from your account. Write the trip in English or Arabic; we translate it, set the selling price and publish it.']],
  rejected:arabic?['لم نتمكن من اعتماد حساب المورد',['راجعنا حسابك ولا يمكننا اعتماده حالياً.','إذا كنت تعتقد أن هذا خطأ، راسلنا على واتساب ‎+201154516040 أو رد على هذا البريد.']]
   :['We could not approve your supplier account',['We reviewed your account and cannot approve it at this time.','If you think this is a mistake, message us on WhatsApp +201154516040 or reply to this email.']],
  changes:arabic?['مطلوب تعديل في حساب المورد',['راجعنا بياناتك، ونحتاج إلى تعديل قبل الاعتماد.']]
   :['Your supplier account needs changes',['We reviewed your details and need a change before we can approve you.']],
 };
 const [subject,paragraphs]=copy[decision];
 await send(data.email,subject,[...paragraphs,...(reason&&decision!=='approved'?[reason]:[])],{url:`${siteUrl}/supplier/login${arabic?'?lang=ar':''}`,label:arabic?'افتح حساب المورد':'Open your supplier account'});
}
