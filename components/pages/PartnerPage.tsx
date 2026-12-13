import Link from 'next/link';
import PartnerSignupForm from '@/components/supplier/PartnerSignupForm';
export default function PartnerPage({arabic=false}:{arabic?:boolean}){
 const text=(en:string,ar:string)=>arabic?ar:en;
 return <main lang={arabic?'ar':'en'} dir={arabic?'rtl':'ltr'} className="min-h-screen bg-slate-50 px-4 pb-28 pt-32 text-slate-950 sm:px-8"><div className="mx-auto max-w-3xl space-y-7">
 <nav className="flex flex-wrap gap-5"><Link className="inline-flex min-h-11 items-center underline" href={arabic?'/ar':'/'}>{text('Daily Red Sea home','الرئيسية')}</Link><Link className="inline-flex min-h-11 items-center underline" href={arabic?'/become-a-partner':'/ar/become-a-partner'}>{arabic?'English':'العربية'}</Link></nav>
 <header><p className="font-semibold uppercase tracking-wider text-teal-800">Daily Red Sea</p><h1 className="mt-3 text-3xl font-bold sm:text-4xl">{text('Become a partner','كن شريكاً معنا')}</h1><p className="mt-4 text-lg leading-8">{text('Run boat trips, transfers, diving or local experiences? Tell us about your business and join our network of Red Sea service providers.','هل تقدم رحلات قوارب أو انتقالات أو خدمات غوص أو تجارب محلية؟ أخبرنا عن شركتك وانضم إلى شبكة مقدمي الخدمات في البحر الأحمر.')}</p></header>
 <ol className="grid gap-3 sm:grid-cols-3">{[[text('1. Create your account','١. أنشئ حسابك'),text('Fill in the form and confirm your email with a code.','املأ النموذج وأكد بريدك الإلكتروني برمز.')],[text('2. Upload your documents','٢. ارفع مستنداتك'),text('Your licence and insurance, as a PDF or photo.','الترخيص والتأمين بصيغة PDF أو صورة.')],[text('3. Get approved','٣. احصل على الاعتماد'),text('Our team reviews everything and emails you the result.','يراجع فريقنا كل شيء ويرسل إليك النتيجة بالبريد.')]].map(([title,body])=><li key={title} className="rounded-xl border border-slate-200 bg-white p-4"><h2 className="font-bold">{title}</h2><p className="mt-2">{body}</p></li>)}</ol>
 <PartnerSignupForm arabic={arabic}/>
 <p>{text('Already have an account?','لديك حساب بالفعل؟')} <Link className="inline-flex min-h-11 items-center underline" href={'/supplier/login'+(arabic?'?lang=ar':'')}>{text('Sign in','سجّل الدخول')}</Link></p>
 </div></main>;
}
