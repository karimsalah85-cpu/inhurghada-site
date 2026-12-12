'use client';
import {useState} from 'react';
export function OnboardingShare({url,email}:{url:string;email:string}){
 const [copied,setCopied]=useState(false),[sending,setSending]=useState(false),[notice,setNotice]=useState('');
 async function emailInvite(){setSending(true);setNotice('');try{const token=new URL(url).pathname.split('/').at(-1);const response=await fetch('/api/admin/marketplace',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'send_invite',token})});const result=await response.json();if(!response.ok)throw Error(result.error||'Email unavailable');setNotice('Onboarding email accepted by the provider. Delivery is not yet confirmed.');}catch(error){setNotice(error instanceof Error?error.message:'Email unavailable');}finally{setSending(false);}}
 const message=`Please complete your supplier onboarding using this private link: ${url}\nThis link expires in seven days. Use the verification code sent to ${email}.`;
 const link='inline-flex min-h-11 items-center rounded-lg border px-4 py-2 underline';
 return <aside className="space-y-3 rounded-xl border border-teal-300 bg-teal-50 p-4" aria-label="Supplier onboarding link">
 <p>Private onboarding link for <bdi>{email}</bdi>. Only this recipient can redeem it.</p><p className="break-all"><bdi>{url}</bdi></p>
 <div className="flex flex-wrap gap-3"><button type="button" disabled={sending} className={link} onClick={()=>void emailInvite()}>{sending?'Sending…':'Send onboarding email'}</button><button type="button" className={link} onClick={()=>void navigator.clipboard.writeText(url).then(()=>setCopied(true)).catch(()=>setCopied(false))}>{copied?'Copied':'Copy onboarding link'}</button><a className={link} href={`mailto:${encodeURIComponent(email)}?subject=Supplier%20onboarding&body=${encodeURIComponent(message)}`}>Share by email</a><a className={link} href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">Share by WhatsApp</a></div>
 <p role="status">{notice}</p><p className="text-sm">Send onboarding email sends directly to the named recipient. Share by email and WhatsApp open a message for you to review and send. Creating the link sends no message.</p>
 </aside>;
}
export default function SupplierAccessActions({suppliers}:{suppliers:{id:string;name:string}[]}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 return <section className="space-y-3"><h2 className="text-xl font-bold">Work on behalf of a supplier</h2><p>Open their account setup or bookings without their password. Access lasts 30 minutes and every action is recorded under your admin identity.</p>
 {error&&<p role="alert" className="rounded-lg bg-red-50 p-3">{error}</p>}
 <form className="grid gap-3 sm:grid-cols-2" onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');const payload=Object.fromEntries(new FormData(e.currentTarget));try{const response=await fetch('/api/admin/marketplace/support',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'start',...payload})});const result=await response.json();if(!response.ok)throw Error(result.error||'Unable to open supplier account');window.location.assign(result.redirect);}catch(cause){setError(cause instanceof Error?cause.message:'Unavailable');setBusy(false);}}}>
 <label>Supplier<select required name="supplier_id" className="min-h-11 w-full rounded-lg border px-3 py-2">{suppliers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
 <label>Open<select name="destination" className="min-h-11 w-full rounded-lg border px-3 py-2"><option value="account">Onboarding & business account</option><option value="portal">Bookings & departures</option></select></label>
 <label className="sm:col-span-2">Reason for access<input required name="reason" minLength={3} maxLength={300} placeholder="Helping the supplier complete onboarding" className="min-h-11 w-full rounded-lg border px-3 py-2"/></label>
 <button disabled={busy} className="min-h-11 rounded-lg bg-teal-800 px-4 py-3 text-white disabled:opacity-50">Open supplier account</button></form></section>;
}
