import Link from 'next/link';
import PartnerSignupForm from '@/components/supplier/PartnerSignupForm';
import {whatsappUrl} from '@/lib/contact';
export default function PartnerPage({arabic=false}:{arabic?:boolean}){
 const text=(en:string,ar:string)=>arabic?ar:en;
 const steps=[
  [text('1. Create your account','١. أنشئ حسابك'),text('Fill in the form and confirm your email with a code. No password needed.','املأ النموذج وأكد بريدك الإلكتروني برمز. لا حاجة لكلمة مرور.')],
  [text('2. Upload your documents','٢. ارفع مستنداتك'),text('Your licence and insurance, as a PDF or a phone photo.','الترخيص والتأمين بصيغة PDF أو صورة من الهاتف.')],
  [text('3. Get approved','٣. احصل على الاعتماد'),text('Our team checks everything and emails you the result.','يراجع فريقنا كل شيء ويرسل إليك النتيجة بالبريد.')],
  [text('4. Add your trips','٤. أضف رحلاتك'),text('Add your boat or vehicle and describe your trips in English or Arabic. We translate, price and publish them.','أضف قاربك أو مركبتك واكتب رحلاتك بالعربية أو الإنجليزية. نحن نترجمها ونسعّرها وننشرها.')],
 ];
 const faq=[
  [text('What does it cost to join?','كم تكلفة الانضمام؟'),text('Creating an account is free. Commission and payment terms are agreed with you before your first trip goes live.','إنشاء الحساب مجاني. يتم الاتفاق معك على العمولة وشروط الدفع قبل نشر أول رحلة لك.')],
  [text('How do I earn?','كيف أحصل على أرباحي؟'),text('For each trip you enter the price you want to receive per adult and per child. Our team sets the price guests see on the website.','لكل رحلة تُدخل السعر الذي تريد الحصول عليه للبالغ وللطفل، ويحدد فريقنا السعر الذي يراه الضيف على الموقع.')],
  [text('How do bookings reach me?','كيف تصلني الحجوزات؟'),text('Each booking request appears in your supplier account with the date, guests and pickup, and you accept or decline it there.','يظهر كل طلب حجز في حسابك مع التاريخ وعدد الضيوف ومكان الاستلام، ويمكنك قبوله أو الاعتذار عنه من هناك.')],
  [text('Do I need to write in many languages?','هل أحتاج للكتابة بعدة لغات؟'),text('No. Write in English or Arabic. Our team translates your trips into the other languages on the website.','لا. اكتب بالعربية أو الإنجليزية، وفريقنا يترجم رحلاتك إلى باقي لغات الموقع.')],
  [text('Which documents do I need?','ما المستندات المطلوبة؟'),text('A valid operating licence for your activity and liability insurance, each with its expiry date.','ترخيص تشغيل ساري لنشاطك وتأمين مسؤولية، مع تاريخ انتهاء كل منهما.')],
  [text('When will I hear back?','متى تصلني النتيجة؟'),text('We start the review as soon as both documents are uploaded, and email you the result.','نبدأ المراجعة فور رفع المستندين ونرسل إليك النتيجة بالبريد.')],
 ];
 return <main lang={arabic?'ar':'en'} dir={arabic?'rtl':'ltr'} className="min-h-screen bg-slate-50 px-4 pb-28 pt-32 text-slate-950 sm:px-8"><div className="mx-auto max-w-3xl space-y-7">
 <nav className="flex flex-wrap gap-5"><Link className="inline-flex min-h-11 items-center underline" href={arabic?'/ar':'/'}>{text('Daily Red Sea home','الرئيسية')}</Link><Link className="inline-flex min-h-11 items-center underline" href={arabic?'/become-a-partner':'/ar/become-a-partner'}>{arabic?'English':'العربية'}</Link></nav>
 <header><p className="font-semibold uppercase tracking-wider text-teal-800">Daily Red Sea</p><h1 className="mt-3 text-3xl font-bold sm:text-4xl">{text('Become a partner','كن شريكاً معنا')}</h1><p className="mt-4 text-lg leading-8">{text('Run boat trips, transfers, diving or local experiences? Join our network of Red Sea service providers and get bookings from travellers worldwide. Creating an account is free.','هل تقدم رحلات قوارب أو انتقالات أو خدمات غوص أو تجارب محلية؟ انضم إلى شبكة مقدمي الخدمات في البحر الأحمر واحصل على حجوزات من مسافرين من كل العالم. إنشاء الحساب مجاني.')}</p></header>
 <ol className="grid gap-3 sm:grid-cols-2">{steps.map(([title,body])=><li key={title} className="rounded-xl border border-slate-200 bg-white p-4"><h2 className="font-bold">{title}</h2><p className="mt-2">{body}</p></li>)}</ol>
 <PartnerSignupForm arabic={arabic}/>
 <p>{text('Already have an account?','لديك حساب بالفعل؟')} <Link className="inline-flex min-h-11 items-center underline" href={'/supplier/login'+(arabic?'?lang=ar':'')}>{text('Sign in','سجّل الدخول')}</Link></p>
 <section aria-labelledby="partner-faq" className="space-y-3"><h2 id="partner-faq" className="text-2xl font-bold">{text('Questions from partners','أسئلة الشركاء')}</h2>
 {faq.map(([question,answer])=><details key={question} className="rounded-xl border border-slate-200 bg-white p-4"><summary className="min-h-11 cursor-pointer font-semibold">{question}</summary><p className="mt-2 leading-7">{answer}</p></details>)}</section>
 <section className="rounded-xl border border-teal-200 bg-teal-50 p-4"><h2 className="text-lg font-bold">{text('Prefer to talk first?','تفضل التحدث أولاً؟')}</h2><p className="mt-2">{text('Message our partner team on WhatsApp. We reply in English or Arabic.','راسل فريق الشركاء على واتساب. نرد بالعربية أو الإنجليزية.')}</p>
 <a className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-teal-800 px-4 py-3 font-semibold text-white" href={whatsappUrl(text('Hello, I run tours in the Red Sea and want to become a Daily Red Sea partner.','مرحباً، أقدم رحلات في البحر الأحمر وأريد أن أصبح شريكاً لدى Daily Red Sea.'))}>{text('WhatsApp the partner team','راسل فريق الشركاء على واتساب')}</a></section>
 </div></main>;
}
