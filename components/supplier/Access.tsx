'use client';
import {useRouter} from 'next/navigation';
import {useState,useSyncExternalStore} from 'react';
const subscribe=()=>()=>{};
export default function SupplierAccess({join,arabic,csrf}:{join:boolean;arabic:boolean;csrf:string}){
 const router=useRouter();
 const [stage,setStage]=useState(false),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const ready=useSyncExternalStore(subscribe,()=>true,()=>false);
 const text=(en:string,ar:string)=>arabic?ar:en;
 async function submit(form:HTMLFormElement){setBusy(true);setMessage('');try{
 const response=await fetch('/api/supplier/auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...Object.fromEntries(new FormData(form)),csrf,action:join?(stage?'redeem':'invite_code'):(stage?'login_verify':'login_code')})});
 const data=await response.json();if(!response.ok)throw Error(data.error||text('Unable to continue. Check your code and try again.','تعذر المتابعة. تحقق من الرمز وحاول مرة أخرى.'));
 if(stage)router.push('/supplier/portal?'+new URLSearchParams({...(data.supplier_id?{supplier:data.supplier_id}:{}),lang:arabic?'ar':'en'}));else {setStage(true);setMessage(text('If eligible, a verification code has been sent.','إذا كان الحساب مؤهلاً، فقد تم إرسال رمز التحقق.'));}
 }catch(error){setMessage(error instanceof Error?error.message:'Unavailable');}finally{setBusy(false);}}
 return <main lang={arabic?'ar':'en'} dir={arabic?'rtl':'ltr'} className="mx-auto min-h-screen max-w-md space-y-5 px-4 py-8"><fieldset disabled={!ready} className="min-w-0 space-y-5"><a className="inline-flex min-h-11 items-center underline" href={arabic?'?lang=en':'?lang=ar'}>{arabic?'English':'العربية'}</a>
 <h1 className="text-2xl font-bold">{join?text('Join your supplier team','انضم لفريق المورد'):text('Supplier sign in','دخول المورد')}</h1>
 <p>{join?text('We will email a code to the address that was invited.','سنرسل رمزاً إلى البريد الإلكتروني المدعو.'):text('Enter your email and we will send you a sign-in code. No password needed.','أدخل بريدك الإلكتروني وسنرسل إليك رمز الدخول. لا حاجة لكلمة مرور.')}</p>
 <form className="space-y-4" onSubmit={e=>{e.preventDefault();void submit(e.currentTarget);}}>
 {!join&&<label className="block">{text('Email','البريد الإلكتروني')}<input required name="email" type="email" autoComplete="email" dir="ltr" className="mt-2 min-h-11 w-full rounded-lg border px-3 py-2"/></label>}
 {stage&&<label className="block">{text('Verification code','رمز التحقق')}<input name="code" required inputMode="numeric" pattern="[0-9]{6,8}" autoComplete="one-time-code" dir="ltr" className="mt-2 min-h-11 w-full rounded-lg border px-3 py-2"/></label>}
 <button disabled={busy} className="min-h-11 w-full rounded-lg bg-teal-800 p-3 text-white">{stage?text('Verify & continue','تحقق وتابع'):text('Send verification code','إرسال رمز التحقق')}</button>
 </form>{message&&<p role="status" className="break-words">{message}</p>}
 {!join&&<p>{text('New supplier?','مورد جديد؟')} <a className="inline-flex min-h-11 items-center underline" href={arabic?'/ar/become-a-partner':'/become-a-partner'}>{text('Create an account','أنشئ حساباً')}</a></p>}</fieldset></main>;
}
