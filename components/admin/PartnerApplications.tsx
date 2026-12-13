'use client';
import {useState} from 'react';
import {OnboardingShare} from './SupplierAccessActions';
export type PartnerApplication={id:string;business_name:string;contact_name:string;email:string;phone:string;supplier_type:string;destination:string;message:string;state:string;supplier_id:string|null;review_reason:string|null};
export default function PartnerApplications({applications}:{applications:PartnerApplication[]}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[invitation,setInvitation]=useState<{url:string;email:string}|null>(null);
 async function send(url:string,payload:Record<string,unknown>){setBusy(true);setError('');try{const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const result=await response.json();if(!response.ok)throw Error(result.error||'Unable to save');if(result.url)setInvitation({url:result.url,email:String(payload.email)});else window.location.reload();}catch(cause){setError(cause instanceof Error?cause.message:'Unavailable');}finally{setBusy(false);}}
 if(!applications.length)return null;
 return <section className="space-y-4"><h2 className="text-xl font-bold">Earlier partner applications</h2><p>Suppliers now create their own account, so new ones appear under Accounts & documents. These applied before that change; they can use their onboarding link or create an account with the same email.</p>{error&&<p role="alert">{error}</p>}{invitation&&<OnboardingShare {...invitation}/>}
 {applications.map(a=><article key={a.id} className="space-y-3 rounded-xl border bg-white p-4"><h3 className="break-words font-bold">{a.business_name} · {a.state}</h3><p className="break-words">{a.contact_name} · <bdi>{a.email}</bdi> · <bdi>{a.phone}</bdi></p><p>{a.supplier_type} · {a.destination}</p><p className="whitespace-pre-wrap break-words">{a.message}</p>{a.review_reason&&<p>{a.review_reason}</p>}
 {a.state==='pending'&&<><button disabled={busy} className="min-h-11 rounded-lg bg-teal-800 px-4 py-3 text-white" onClick={()=>void send('/api/admin/marketplace/applications',{action:'approve',id:a.id})}>Approve & prepare supplier account</button><form className="flex flex-wrap gap-3" onSubmit={e=>{e.preventDefault();void send('/api/admin/marketplace/applications',{action:'reject',id:a.id,...Object.fromEntries(new FormData(e.currentTarget))});}}><label>Rejection reason<input name="reason" required minLength={3} maxLength={1000} className="min-h-11 rounded-lg border px-3 py-2"/></label><button disabled={busy} className="min-h-11 rounded-lg border px-4 py-2">Reject application</button></form></>}
 {a.state==='approved'&&a.supplier_id&&<button disabled={busy} className="min-h-11 rounded-lg border px-4 py-3" onClick={()=>void send('/api/admin/marketplace',{action:'invite',supplier_id:a.supplier_id,email:a.email})}>Create onboarding link for this applicant</button>}
 </article>)}
 </section>;
}
