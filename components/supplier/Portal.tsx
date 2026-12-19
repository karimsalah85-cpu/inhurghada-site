'use client';
import AdminSupportBanner from './AdminSupportBanner';
import {useRouter} from 'next/navigation';
import {useEffect,useState,useSyncExternalStore} from 'react';
import type {PortalBooking,SupplierAccount,SupplierDeparture} from '@/lib/supplier-data/session';
type Props={support?:boolean;accounts:SupplierAccount[];account:SupplierAccount;bookings:PortalBooking[];departures:SupplierDeparture[];csrf:string;arabic:boolean};
const control='min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900';
const subscribe=()=>()=>{};
export default function SupplierPortal({support=false,accounts,account,bookings,departures,csrf,arabic}:Props){
 const router=useRouter();
 const ready=useSyncExternalStore(subscribe,()=>true,()=>false);
 const [clock,setClock]=useState(()=>Date.now());useEffect(()=>{const timer=setInterval(()=>setClock(Date.now()),30000);return ()=>clearInterval(timer);},[]);
 const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);
 const text=(en:string,ar:string)=>arabic?ar:en;
 const status=(value:string)=>({pending_review:text('Awaiting review','بانتظار المراجعة'),approved:text('Approved','معتمد'),rejected:text('Changes required','يلزم تعديل'),suspended:text('Suspended','موقوف'),pending:text('Awaiting response','بانتظار الرد'),accepted:text('Accepted','مقبول'),declined:text('Declined','اعتذار'),timed_out:text('Response overdue','تأخر الرد'),cancelled:text('Cancelled','ملغي')})[value]||value;
 async function submit(form:HTMLFormElement){setBusy(true);setMessage('');
  const input=Object.fromEntries(new FormData(form));
  try{const response=await fetch('/api/supplier/portal',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...input,...(input.action==='departure'?{blocked:input.blocked==='true'}:{}),csrf,supplier_id:account.supplier_id})});
   const result=await response.json();if(!response.ok)throw Error(result.error||text('Could not save. Please try again.','تعذر الحفظ. حاول مرة أخرى.'));
   window.location.reload();
  }catch(error){setMessage(arabic?'تعذر الحفظ. تحقق من البيانات وحاول مرة أخرى.':error instanceof Error?error.message:'Could not save.');}finally{setBusy(false);}
 }
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const manifests=bookings.filter(b=>b.state==='accepted'&&b.view.date===today);
 const manifestText=manifests.map(b=>`${b.view.reference} | ${b.view.guestName} | ${b.view.adults}+${b.view.children} | ${b.view.pickup||'-'} | ${b.view.pickupTime||'-'} | ${b.view.trip}${b.view.ops_note_for_supplier?' | '+b.view.ops_note_for_supplier:''}`).join('\n');
 return <main lang={arabic?'ar':'en'} dir={arabic?'rtl':'ltr'} className="mx-auto min-h-screen max-w-3xl space-y-6 bg-slate-50 p-4 text-slate-950 sm:p-6">
 {support&&<AdminSupportBanner csrf={csrf} arabic={arabic} supplierName={account.business_name}/>}
 <fieldset disabled={!ready} className="contents"><nav className="flex flex-wrap gap-3"><a className="inline-flex min-h-11 items-center underline" href={`?supplier=${account.supplier_id}&lang=${arabic?'en':'ar'}`}>{arabic?'English':'العربية'}</a>
 {account.role==='owner'&&<a className="inline-flex min-h-11 items-center underline" href={`/supplier/account?supplier=${account.supplier_id}&lang=${arabic?'ar':'en'}`}>{text('Business, boats & trips','الشركة والقوارب والرحلات')}</a>}
 <form hidden={support} onSubmit={e=>{e.preventDefault();void submit(e.currentTarget);}}><input type="hidden" name="action" value="logout"/><button disabled={busy} className="min-h-11 px-3 underline">{text('Sign out','تسجيل الخروج')}</button></form></nav>
 {accounts.length>1&&<label className="block">{text('Business','الشركة')}<select aria-label={text('Business','الشركة')} className={control} value={account.supplier_id} onChange={e=>router.push(`/supplier/portal?supplier=${e.target.value}&lang=${arabic?'ar':'en'}`)}>{accounts.map((a,index)=><option key={a.supplier_id} value={a.supplier_id}>{a.business_name||text('Business '+(index+1),'شركة '+(index+1))}</option>)}</select></label>}
 <h1 className="break-words text-2xl font-bold">{account.business_name||text('Supplier portal','بوابة المورد')}</h1>
 <p>{text('Times are shown in Cairo time.','جميع الأوقات بتوقيت القاهرة.')} <bdi>{status(account.state)}</bdi></p>
 {account.state!=='approved'&&<p role="status" className="rounded-lg bg-amber-100 p-4">{text('Your account is awaiting review. Complete your business information and documents.','حسابك بانتظار المراجعة. أكمل معلومات الشركة والمستندات.')}</p>}
 {account.state==='approved'&&account.role==='owner'&&!support&&<section className="rounded-xl border border-teal-200 bg-teal-50 p-4"><h2 className="text-lg font-bold">{text('Your boats and trips','قواربك ورحلاتك')}</h2><p className="mt-1">{text('Add your boat or vehicle and your trips. We translate, price and publish them, then bookings appear here.','أضف قاربك أو مركبتك ورحلاتك. نترجمها ونسعّرها وننشرها، ثم تظهر الحجوزات هنا.')}</p><a className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-teal-800 px-4 py-3 font-semibold text-white" href={`/supplier/account?supplier=${account.supplier_id}&lang=${arabic?'ar':'en'}`}>{text('Add or edit trips','إضافة أو تعديل الرحلات')}</a></section>}
  {message&&<p role="alert" className="break-words rounded-lg bg-red-50 p-3">{message}</p>}
 {account.role!=='guide'&&<section className="space-y-3"><h2 className="text-xl font-bold">{text('Departures & seats','المغادرات والمقاعد')}</h2>{departures.map(d=><article className="rounded-xl border bg-white p-4" key={d.id}><h3 className="font-bold">{d.resource_name}</h3><p><bdi>{d.service_date} · {d.start_time.slice(0,5)}</bdi></p><p>{text('Reserved / capacity','المحجوز / السعة')}: <bdi>{d.reserved} / {d.capacity??'—'}</bdi> · {text('Remaining','المتبقي')}: <bdi>{d.blocked?0:d.capacity===null?'—':Math.max(0,d.capacity-d.reserved)}</bdi></p><form onSubmit={e=>{e.preventDefault();void submit(e.currentTarget);}}><input type="hidden" name="action" value="departure"/><input type="hidden" name="resource_id" value={d.resource_id}/><input type="hidden" name="date" value={d.service_date}/><input type="hidden" name="time" value={d.start_time}/><input type="hidden" name="capacity" value={d.capacity??''}/><input type="hidden" name="blocked" value={String(!d.blocked)}/><button disabled={busy||d.capacity===null} className="mt-3 min-h-11 rounded-lg border px-4 py-2">{d.blocked?text('Reopen departure','إعادة فتح المغادرة'):text('Close departure & alert operations','إغلاق المغادرة وإخطار العمليات')}</button></form></article>)}</section>}
 <section><h2 className="mb-3 text-xl font-bold">{text('Today’s manifest','قائمة اليوم')}</h2>
 <div className="flex flex-wrap gap-3 print:hidden"><button className="min-h-11 rounded-lg border px-4" onClick={()=>window.print()}>{text('Print','طباعة')}</button>
 <a className="inline-flex min-h-11 items-center rounded-lg border px-4" href={`https://wa.me/?text=${encodeURIComponent(manifestText)}`}>{text('Share text on WhatsApp','مشاركة النص عبر واتساب')}</a></div>
 {manifests.length===0&&<p className="mt-3">{text('No accepted bookings today.','لا توجد حجوزات مقبولة اليوم.')}</p>}</section>
 <section className="space-y-4"><h2 className="text-xl font-bold">{text('Requests & upcoming bookings','الطلبات والحجوزات القادمة')}</h2>
 {bookings.map(b=><article key={b.id} className="break-words rounded-xl border bg-white p-4">
 <h3 className="font-bold"><bdi>{b.view.reference}</bdi> · {b.view.trip}</h3>
 <dl className="my-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
 {[[text('Guest','الضيف'),b.view.guestName],[text('Travelers','المشاركون'),`${b.view.adults} + ${b.view.children}`],[text('Date','التاريخ'),b.view.date||'-'],[text('Pickup','الاستلام'),b.view.pickup||text('Arrange with operations','تواصل مع العمليات')],[text('Pickup time','موعد الاستلام'),b.view.pickupTime||'-'],[text('Status','الحالة'),status(b.state)],[text('Operations note','ملاحظة العمليات'),b.view.ops_note_for_supplier||'-']].map(([key,value])=><div key={key}><dt className="text-sm text-slate-600">{key}</dt><dd><bdi>{value}</bdi></dd></div>)}
 </dl>
 {(b.view.specialNeeds.medicalAssistance||b.view.specialNeeds.dietaryAssistance||b.view.specialNeeds.nonSwimmers>0)&&<p>{text('Special assistance required. Coordinate with operations.','يلزم تقديم مساعدة خاصة. نسق مع العمليات.')}</p>}
 {b.state==='pending'&&<p><bdi>{Math.max(0,Math.ceil((new Date(b.deadline).getTime()-clock)/60000))}</bdi> {text('minutes remaining.','دقيقة متبقية.')} {text('Reply by','الرد قبل')} <bdi>{new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Cairo',dateStyle:'short',timeStyle:'short'}).format(new Date(b.deadline))}</bdi></p>}
 {b.state==='pending'&&account.role!=='guide'&&<form className="mt-4 space-y-3 print:hidden" onSubmit={e=>{e.preventDefault();void submit(e.currentTarget);}}>
 <input type="hidden" name="action" value="reply"/><input type="hidden" name="id" value={b.id}/><input type="hidden" name="version" value={b.version}/>
 <label className="block">{text('Decision','القرار')}<select name="decision" className={control}><option value="accept">{text('Accept','قبول')}</option><option value="decline">{text('Decline','اعتذار')}</option></select></label>
 <label className="block">{text('Reason (required when declining)','السبب (مطلوب عند الاعتذار)')}<textarea name="reason" maxLength={1000} className={control}/></label>
 <button disabled={busy} className="min-h-11 w-full rounded-lg bg-teal-800 px-4 py-3 text-white disabled:opacity-50">{text('Send response','إرسال الرد')}</button></form>}
 </article>)}
 {!bookings.length&&<p>{text('No requests available.','لا توجد طلبات متاحة.')}</p>}</section>
 </fieldset></main>;
}
