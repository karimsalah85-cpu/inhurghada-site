import 'server-only';
import {createAdminClient} from '@/utils/supabase/admin';
import {marketplaceEnabled} from '@/lib/marketplace';
import {sendBookingEmail,customerEmailBcc} from '@/lib/booking-service';
import {siteUrl} from '@/lib/seo';
type Notice={id:string;supplier_id:string|null;kind:string;reference:string|null;language:string;attempts:number};
export function marketplaceNotice(kind:string,reference:string|null,arabic:boolean){
 const labels:Record<string,[string,string]>={request:['New booking request. Please sign in to respond.','طلب حجز جديد. سجل الدخول للرد.'],manifest:['Tomorrow’s manifest is ready in your supplier portal.','قائمة الغد متاحة في بوابة المورد.'],document_expiry:['A required supplier document has expired. Sales are paused until reviewed.','انتهت صلاحية مستند مطلوب. تم إيقاف المبيعات لحين المراجعة.'],decline:['Supplier declined. Operations resolution required.','اعتذر المورد. يلزم تدخل العمليات.'],timeout:['Supplier response overdue. Operations resolution required.','تأخر رد المورد. يلزم تدخل العمليات.'],escalation:['Supplier issue unresolved for two hours.','لم تحل مشكلة المورد منذ ساعتين.'],closure:['Supplier closed a departure with existing bookings.','أغلق المورد مغادرة بها حجوزات.'],reply:['Supplier response received.','تم استلام رد المورد.']};
 const label=(labels[kind]??['Supplier update.','تحديث المورد.'])[arabic?1:0];
 // No guest names, hotel lists, contact details, NET or selling prices in notifications.
 return `${label}${reference?' '+reference:''}\n${new URL('/supplier/portal',siteUrl)}`;
}
async function templateWhatsApp(phone:string,body:string,arabic:boolean){
 const sid=process.env.TWILIO_ACCOUNT_SID,token=process.env.TWILIO_AUTH_TOKEN,from=process.env.TWILIO_WHATSAPP_FROM;
 const content=arabic?process.env.TWILIO_SUPPLIER_TEMPLATE_AR:process.env.TWILIO_SUPPLIER_TEMPLATE_EN;
 if(!sid||!token||!from||!content)return false;
 const response=await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',Authorization:`Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`},body:new URLSearchParams({To:'whatsapp:'+phone.replace(/^whatsapp:/,''),From:from,ContentSid:content,ContentVariables:JSON.stringify({'1':body})}).toString()});
 return response.ok;
}
export async function deliverMarketplaceNotifications(){
 const db=createAdminClient();if(!db||!await marketplaceEnabled(db))return {sent:0,failed:0,disabled:true};
 await cleanupUploads(db);
 const {error:tickError}=await db.rpc('marketplace_tick');if(tickError)throw Error('Marketplace scheduling failed');
 const {data,error}=await db.rpc('marketplace_claim_notifications');if(error)throw Error('Marketplace notification queue unavailable');
 let sent=0,failed=0;
 for(const notice of (data??[]) as Notice[]){
  let success=false;
  try{
   const body=marketplaceNotice(notice.kind,notice.reference,notice.language==='ar');
   if(notice.supplier_id){
    const {data:account}=await db.from('supplier_accounts').select('email,verified_phone,state').eq('supplier_id',notice.supplier_id).maybeSingle();
    if(account&&account.state!=='suspended'){
     if(account.verified_phone)success=await templateWhatsApp(account.verified_phone,body,notice.language==='ar');
     if(!success&&account.email){const delivery=await sendBookingEmail(account.email,'Daily Red Sea supplier update',`<p>${escape(body).replaceAll('\n','<br>')}</p>`,undefined,{bcc:false});success=delivery.success;}
    }
    // Expiry also alerts operations, independently retried/deduplicated in the outbox.
   }else{
    const delivery=await sendBookingEmail(process.env.BOOKING_NOTIFICATION_EMAIL||customerEmailBcc,'Supplier operations alert',`<p>${escape(body).replaceAll('\n','<br>')}</p>`,undefined,{bcc:false});success=delivery.success;
   }
  }catch{success=false;}
  const {error:finishError}=await db.rpc('marketplace_finish_notification',{p_id:notice.id,p_attempt:notice.attempts,p_success:success});
  if(finishError||!success)failed++;else sent++;
 }
 return {sent,failed,disabled:false};
}
async function cleanupUploads(db:NonNullable<ReturnType<typeof createAdminClient>>){
 const {data,error}=await db.from('supplier_upload_intents').select('id,kind,object_path').is('completed_at',null).lt('expires_at',new Date().toISOString()).limit(30);
 if(error)return;
 for(const intent of data||[]){const bucket=intent.kind==='photo'?'supplier-draft-photos':'supplier-documents';
 const {error:removeError}=await db.storage.from(bucket).remove([intent.object_path]);
 if(!removeError)await db.from('supplier_upload_intents').delete().eq('id',intent.id).is('completed_at',null);
 }
}
function escape(value:string){return value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));}
