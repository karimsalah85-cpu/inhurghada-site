'use client';
import {useState,useSyncExternalStore} from 'react';
import {supplierTerms} from '@/lib/supplier-terms';
const subscribe=()=>()=>{};
type Details=Record<string,string>;
export default function PartnerSignupForm({arabic=false}:{arabic?:boolean}){
 const [busy,setBusy]=useState(false),[stage,setStage]=useState<'details'|'code'>('details'),[details,setDetails]=useState<Details>({}),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const ready=useSyncExternalStore(subscribe,()=>true,()=>false);
 const text=(en:string,ar:string)=>arabic?ar:en;const field='mt-1 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-slate-950';
 const problems:Record<string,string>={
  invalid:text('Please check the highlighted fields and try again.','يرجى مراجعة الحقول والمحاولة مرة أخرى.'),
  rate_limited:text('Too many attempts. Please wait 15 minutes and try again.','محاولات كثيرة. انتظر 15 دقيقة ثم حاول مرة أخرى.'),
  staff_session:text('You are signed in as Daily Red Sea staff in this browser. Open this page in a private window to create a supplier account.','أنت مسجل الدخول كموظف في Daily Red Sea على هذا المتصفح. افتح الصفحة في نافذة خاصة لإنشاء حساب مورد.'),
  wrong_code:text('That code is not correct. Check the latest email and try again.','الرمز غير صحيح. راجع أحدث رسالة وحاول مرة أخرى.'),
  expired:text('This code has expired. Send a new code.','انتهت صلاحية الرمز. أرسل رمزاً جديداً.'),
  not_allowed:text('This email address cannot be used. Contact us or use a different address.','لا يمكن استخدام هذا البريد الإلكتروني. تواصل معنا أو استخدم بريداً آخر.'),
  duplicate:text('A business with this phone number already has an account. Sign in with the email used for that account, or contact us for help.','توجد شركة مسجلة بهذا الرقم بالفعل. سجّل الدخول بالبريد المستخدم لذلك الحساب أو تواصل معنا للمساعدة.'),
  sign_in:text('Your account is ready. Please sign in to continue.','حسابك جاهز. يرجى تسجيل الدخول للمتابعة.'),
 };
 async function post(payload:Record<string,unknown>){
  setBusy(true);setError('');setNotice('');
  try{const response=await fetch('/api/partner-signup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
   const result=await response.json().catch(()=>({}));if(response.ok)return result as {supplier_id?:string};
   setError(problems[result.error]||text('This is not available right now. Please try again shortly.','الخدمة غير متاحة الآن. حاول مرة أخرى بعد قليل.'));
   if(result.error==='sign_in')window.location.assign('/supplier/login'+(arabic?'?lang=ar':''));
  }catch{setError(text('Could not connect. Check your internet and try again.','تعذر الاتصال. تحقق من الإنترنت وحاول مرة أخرى.'));}finally{setBusy(false);}
  return null;
 }
 const start=(values:Details)=>post({...values,action:'start',language:arabic?'ar':'en',terms:true});
 const alerts=<>{error&&<p role="alert" className="rounded-xl bg-red-50 p-3">{error}</p>}{notice&&<p role="status" className="rounded-xl bg-teal-50 p-3">{notice}</p>}</>;
 const primary='min-h-12 w-full rounded-xl bg-teal-800 px-6 py-3 font-bold text-white disabled:opacity-50',card='rounded-2xl border border-slate-200 bg-white p-5 sm:p-8';
 if(stage==='code')return <form className={`space-y-5 ${card}`} onSubmit={async event=>{event.preventDefault();const result=await post({action:'verify',code:String(new FormData(event.currentTarget).get('code')||'').trim()});if(result?.supplier_id)window.location.assign(`/supplier/account?supplier=${result.supplier_id}&lang=${arabic?'ar':'en'}`);}}>
  <h2 className="text-xl font-bold">{text('Check your email','راجع بريدك الإلكتروني')}</h2><p>{text('We sent a 6-digit code to','أرسلنا رمزاً من 6 أرقام إلى')} <bdi className="break-all font-semibold">{details.email}</bdi>. {text('Enter it to create your account.','أدخله لإنشاء حسابك.')}</p>
  <div><label htmlFor="partner-code" className="font-semibold">{text('Verification code','رمز التحقق')}</label><input id="partner-code" name="code" required autoFocus inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" dir="ltr" className={`${field} text-center text-2xl tracking-[0.4em]`}/></div>
  {alerts}<button disabled={busy} className={primary} type="submit">{busy?text('Checking…','جارٍ التحقق…'):text('Create my account','إنشاء حسابي')}</button>
  <div className="flex flex-wrap gap-x-5"><button type="button" disabled={busy} className="min-h-11 underline" onClick={async()=>{if(await start(details))setNotice(text('A new code is on its way. Use the latest one.','تم إرسال رمز جديد. استخدم أحدث رمز.'));}}>{text('Send a new code','إرسال رمز جديد')}</button><button type="button" disabled={busy} className="min-h-11 underline" onClick={()=>{setError('');setNotice('');setStage('details');}}>{text('Change my details','تعديل بياناتي')}</button></div>
 </form>;
 return <form className={card} onSubmit={async event=>{event.preventDefault();const form=new FormData(event.currentTarget);form.delete('terms');const values=Object.fromEntries([...form].map(([key,value])=>[key,String(value)]));setDetails(values);if(await start(values))setStage('code');}}>
 <fieldset disabled={busy||!ready} className="min-w-0 space-y-5">
 {([['business_name','Business name','اسم الشركة',160],['contact_name','Your name','اسمك',120],['email','Business email','البريد الإلكتروني للعمل',180],['phone','Phone / WhatsApp with country code','الهاتف أو واتساب مع رمز الدولة',40],['destination','Where do you operate?','أين تقدم خدماتك؟',160]] as const).map(([name,en,ar,max])=><div key={name}><label htmlFor={'partner-'+name} className="font-semibold">{text(en,ar)}</label><input id={'partner-'+name} required name={name} defaultValue={details[name]} minLength={name==='phone'?7:name==='email'?undefined:2} maxLength={max} type={name==='email'?'email':name==='phone'?'tel':'text'} autoComplete={name==='email'?'email':name==='phone'?'tel':name==='contact_name'?'name':name==='business_name'?'organization':'off'} dir={['email','phone'].includes(name)?'ltr':undefined} className={field}/></div>)}
 <div><label htmlFor="partner-type" className="font-semibold">{text('Your service','نوع الخدمة')}</label><select id="partner-type" name="supplier_type" defaultValue={details.supplier_type} className={field}>{[['boat','Boat trips','رحلات القوارب'],['vehicle','Transfers & vehicles','الانتقالات والمركبات'],['diving','Diving centre','مركز غوص'],['activities','Activities & experiences','الأنشطة والتجارب']].map(([value,en,ar])=><option key={value} value={value}>{text(en,ar)}</option>)}</select></div>
 <div hidden aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off" maxLength={200}/></label></div>
 <details className="group rounded-xl border border-slate-200 p-3"><summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 font-semibold">{text('Read the supplier terms','اقرأ شروط المورد')}<span aria-hidden="true" className="transition group-open:rotate-180">▾</span></summary><p className="mt-2">{supplierTerms[arabic?'ar':'en']}</p></details>
 <label className="flex min-h-12 items-start gap-3"><input required type="checkbox" name="terms" className="mt-1 h-6 w-6 shrink-0"/><span>{text('I accept the supplier terms, and Daily Red Sea may contact me about my account.','أوافق على شروط المورد وعلى تواصل Daily Red Sea معي بخصوص حسابي.')} <a href={arabic?'/ar/privacy-policy':'/privacy-policy'} className="underline">{text('Privacy policy','سياسة الخصوصية')}</a></span></label>
 {alerts}<button className={primary} type="submit">{busy?text('Sending code…','جارٍ إرسال الرمز…'):text('Continue','متابعة')}</button>
 </fieldset></form>;
}
