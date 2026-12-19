'use client';
import {uploadSupplierFile} from './upload';
import type {AccountData} from './AccountEditor';

const field='mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2';
const button='min-h-11 rounded-lg bg-teal-800 px-4 py-3 text-white disabled:opacity-50';
const locales=['en','ar','de','ru','pl','zh','it'] as const;
/** Common pickup areas; suppliers can add any other area as free text. */
const egyptAreas:[string,string][]=[['Hurghada','الغردقة'],['El Gouna','الجونة'],['Sahl Hasheesh','سهل حشيش'],['Makadi Bay','مكادي'],['Soma Bay','سوما باي'],['Safaga','سفاجا'],['El Quseir','القصير'],['Marsa Alam','مرسى علم']];
const jeddahAreas:[string,string][]=[['Jeddah','جدة'],['Obhur','أبحر'],['Jeddah Corniche','كورنيش جدة'],['King Abdullah Economic City','مدينة الملك عبدالله الاقتصادية']];
const areasFor=(destination?:string)=>/jedd|جد|saudi|السعود/i.test(destination||'')?jeddahAreas:egyptAreas;
type Revision=AccountData['revisions'][number];
type Props={hidden:boolean;data:AccountData;editId:string|null;setEditId:(id:string|null)=>void;busy:boolean;run:(task:()=>Promise<void>)=>Promise<void>;post:(action:string,payload:Record<string,unknown>)=>Promise<{id?:string}>;text:(en:string,ar:string)=>string;arabic:boolean;supplierId:string;csrf:string;status:(value:string)=>string;goToBoats:()=>void};

/** The website address of a new trip, made from its title so suppliers never type one. */
export function tripSlug(title:string,suffix:string){
 const base=title.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,80).replace(/-+$/,'');
 return `${base.length>=3?base:'trip'}-${suffix}`;
}
const titleOf=(r:Revision)=>r.translations.en?.title||r.translations.ar?.title||r.tour_slug;

export default function TripsSection({hidden,data,editId,setEditId,busy,run,post,text,arabic,supplierId,csrf,status,goToBoats}:Props){
 const edit=data.revisions.find(r=>r.id===editId);
 const writing=arabic?'ar':'en';
 const pickupAreas=areasFor(data.account.destination);
 const knownAreas=new Set(pickupAreas.map(([en])=>en));
 const otherAreas=(edit?.pickup_zones||[]).filter(zone=>!knownAreas.has(zone)).join(', ');
 const translation=(locale:string)=>edit?.translations[locale];
 return <section hidden={hidden} className="space-y-4 rounded-xl border bg-white p-4"><h2 className="text-xl font-bold">{text('Your trips','رحلاتك')}</h2>
 <p>{text('Describe your trip in English or Arabic. Our team translates it into the other website languages, sets the price guests see, and publishes it.','اكتب رحلتك بالعربية أو الإنجليزية. يترجمها فريقنا إلى باقي لغات الموقع ويحدد السعر الذي يراه الضيف ثم ينشرها.')}</p>
 {!data.resources.length&&<p role="status" className="rounded-lg bg-amber-50 p-3">{text('First add the boat or vehicle you use for this trip.','أضف أولاً القارب أو المركبة التي تستخدمها لهذه الرحلة.')} <button type="button" className="min-h-11 underline" onClick={goToBoats}>{text('Add it now','أضفه الآن')}</button></p>}
 {data.revisions.length>0&&<ul className="space-y-3">{data.revisions.map(r=><li key={r.id} className="rounded-lg border p-3"><p className="font-semibold"><bdi>{titleOf(r)}</bdi> · {status(r.state)}</p>{r.feedback&&<p className="mt-1 rounded bg-amber-50 p-2">{r.feedback}</p>}
  {['draft','changes_requested'].includes(r.state)&&<div className="mt-2 flex flex-wrap gap-3"><button type="button" className="min-h-11 underline" onClick={()=>setEditId(r.id)}>{text('Edit and submit','تعديل وإرسال')}</button>
  <label className="block">{text('Add photos','إضافة صور')}<input type="file" multiple accept="image/jpeg,image/png" className={field} onChange={e=>{const files=[...(e.target.files||[])];if(!files.length)return;void run(async()=>{for(const file of files)await uploadSupplierFile(file,{kind:'photo',revision_id:r.id,supplier_id:supplierId},csrf);window.location.reload();});}}/></label></div>}</li>)}</ul>}
 <form hidden={!data.resources.length} key={editId||'new'} className="space-y-4" onSubmit={e=>{e.preventDefault();
  const formElement=e.currentTarget,form=new FormData(formElement);
  const submit=(e.nativeEvent as SubmitEvent).submitter?.getAttribute('value')==='submit';
  const translations=Object.fromEntries(locales.map(locale=>[locale,{title:String(form.get(locale+'_title')??translation(locale)?.title??'').trim(),description:String(form.get(locale+'_description')??translation(locale)?.description??'').trim(),included:form.has(locale+'_included')?String(form.get(locale+'_included')).split('\n').map(s=>s.trim()).filter(Boolean):translation(locale)?.included||[],notIncluded:form.has(locale+'_excluded')?String(form.get(locale+'_excluded')).split('\n').map(s=>s.trim()).filter(Boolean):translation(locale)?.notIncluded||[]}]));
  const written=(['en','ar'] as const).find(l=>translations[l].title&&translations[l].description);
  const photos=form.getAll('photos').filter((f):f is File=>f instanceof File&&f.size>0);
  void run(async()=>{
   if(!written)throw Error(text('Add a title and a description in English or Arabic.','أضف عنواناً ووصفاً بالعربية أو الإنجليزية.'));
   if(!form.getAll('weekdays').length)throw Error(text('Choose at least one operating day.','اختر يوم تشغيل واحداً على الأقل.'));
   const zones=[...form.getAll('pickup_zones').map(String),...String(form.get('other_pickup')||'').split(',').map(s=>s.trim()).filter(Boolean)];
   const revision={resource_id:form.get('resource_id'),tour_slug:edit?.tour_slug||tripSlug(translations.en.title||translations.ar.title,crypto.randomUUID().slice(0,6)),duration:form.get('duration'),meeting_point:form.get('meeting_point'),schedule:form.get('schedule'),currency:form.get('currency'),translations,net_adult:Number(form.get('net_adult')),net_child:Number(form.get('net_child')),weekdays:form.getAll('weekdays').map(Number),pickup_zones:zones};
   // Photos attach to a draft, so save first, add them, then send for review.
   const saved=await post('revision',{id:editId,submit:false,revision});const id=saved.id||editId;
   if(id)for(const file of photos)await uploadSupplierFile(file,{kind:'photo',revision_id:id,supplier_id:supplierId},csrf);
   if(submit)await post('revision',{id,submit:true,revision});
   window.location.assign(`?supplier=${supplierId}&lang=${arabic?'ar':'en'}&saved=${submit?'submitted':'draft'}`);
  });}}>
  <h3 className="text-lg font-bold">{edit?text('Edit trip','تعديل الرحلة'):text('Add a trip','أضف رحلة')}</h3>
  {(['en','ar'] as const).map(locale=><details key={locale} open={locale===writing||Boolean(translation(locale)?.title)} className="rounded-lg border p-3"><summary className="min-h-11 cursor-pointer font-semibold">{locale==='en'?text('Trip details in English','تفاصيل الرحلة بالإنجليزية'):text('Trip details in Arabic','تفاصيل الرحلة بالعربية')}</summary>
   <label className="mb-3 block">{text('Trip name','اسم الرحلة')}<input name={`${locale}_title`} defaultValue={translation(locale)?.title} maxLength={200} dir={locale==='ar'?'rtl':'ltr'} placeholder={locale==='en'?'Giftun Island snorkeling day trip':'رحلة سنوركل إلى جزيرة الجفتون'} className={field}/></label>
   <label className="mb-3 block">{text('What guests do on this trip','ماذا يفعل الضيوف في هذه الرحلة')}<textarea name={`${locale}_description`} rows={5} defaultValue={translation(locale)?.description} maxLength={10000} dir={locale==='ar'?'rtl':'ltr'} className={field}/></label>
   <label className="mb-3 block">{text('Included (one per line)','المشمول (واحد بكل سطر)')}<textarea name={`${locale}_included`} rows={3} defaultValue={translation(locale)?.included?.join('\n')} dir={locale==='ar'?'rtl':'ltr'} placeholder={locale==='en'?'Hotel pickup\nLunch on board\nSnorkeling gear':'الاستلام من الفندق\nغداء على المركب\nمعدات السنوركل'} className={field}/></label>
   <label className="block">{text('Not included (one per line)','غير المشمول (واحد بكل سطر)')}<textarea name={`${locale}_excluded`} rows={2} defaultValue={translation(locale)?.notIncluded?.join('\n')} dir={locale==='ar'?'rtl':'ltr'} className={field}/></label></details>)}
  <label className="block">{text('Boat or vehicle','القارب أو المركبة')}<select required name="resource_id" defaultValue={edit?.resource_id} className={field}>{data.resources.map(r=><option key={r.id} value={r.id}>{r.name}{r.status==='pending'?text(' (awaiting approval)',' (بانتظار الاعتماد)'):''}</option>)}</select></label>
  <label className="block">{text('Duration','المدة')}<input required name="duration" defaultValue={edit?.duration} maxLength={120} placeholder={text('e.g. 6 hours','مثلاً 6 ساعات')} className={field}/></label>
  <label className="block">{text('Meeting point','نقطة الالتقاء')}<input required name="meeting_point" defaultValue={edit?.meeting_point} maxLength={500} placeholder={text('e.g. Hurghada Marina, or hotel pickup','مثلاً مارينا الغردقة، أو الاستلام من الفندق')} className={field}/></label>
  <label className="block">{text('Timetable','البرنامج الزمني')}<textarea required name="schedule" rows={3} defaultValue={edit?.schedule} maxLength={1000} placeholder={text('08:00 hotel pickup\n09:00 boat leaves\n15:00 back at the marina','08:00 الاستلام من الفندق\n09:00 انطلاق المركب\n15:00 العودة إلى المارينا')} className={field}/></label>
  <fieldset><legend>{text('Pickup areas','مناطق الاستلام')}</legend><div className="grid grid-cols-2 gap-x-4">{pickupAreas.map(([en,ar])=><label key={en} className="flex min-h-11 items-center gap-3"><input type="checkbox" name="pickup_zones" value={en} defaultChecked={edit?.pickup_zones.includes(en)} className="h-5 w-5"/>{text(en,ar)}</label>)}</div>
   <label className="block">{text('Other areas (comma separated)','مناطق أخرى (افصل بفواصل)')}<input name="other_pickup" defaultValue={otherAreas} maxLength={300} className={field}/></label></fieldset>
  <div className="rounded-lg bg-slate-50 p-3"><p className="font-semibold">{text('Your price','سعرك')}</p><p className="text-sm">{text('Enter what you want to receive for each guest. Our team sets the price guests see on the website.','أدخل المبلغ الذي تريد الحصول عليه عن كل ضيف. يحدد فريقنا السعر الذي يراه الضيف على الموقع.')}</p>
   <label className="block">{text('You receive per adult','تحصل عليه عن كل بالغ')}<input name="net_adult" defaultValue={edit?.net_adult} type="number" min="0" step="0.01" required inputMode="decimal" className={field}/></label>
   <label className="block">{text('You receive per child','تحصل عليه عن كل طفل')}<input name="net_child" defaultValue={edit?.net_child} type="number" min="0" step="0.01" required inputMode="decimal" className={field}/></label>
   <label className="block">{text('Currency','العملة')}<select name="currency" defaultValue={edit?.currency||(pickupAreas===jeddahAreas?'SAR':'EGP')} className={field}>{['EGP','EUR','USD','SAR','GBP'].map(c=><option key={c}>{c}</option>)}</select></label></div>
  <fieldset><legend>{text('Days this trip runs','أيام تشغيل الرحلة')}</legend><div className="grid grid-cols-2 gap-x-4">{['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'].map((day,index)=><label className="flex min-h-11 items-center gap-3" key={day}><input type="checkbox" name="weekdays" value={index} defaultChecked={edit?edit.weekdays.includes(index):true} className="h-5 w-5"/>{text(day,['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'][index])}</label>)}</div></fieldset>
  <label className="block">{text('Photos (JPG or PNG, up to 10 MB each)','الصور (JPG أو PNG، حتى 10 ميجابايت لكل صورة)')}<input type="file" name="photos" multiple accept="image/jpeg,image/png" className={field}/></label>
  <div className="flex flex-wrap gap-3"><button disabled={busy} name="intent" value="submit" className={button}>{text('Send for review','إرسال للمراجعة')}</button><button disabled={busy} name="intent" value="draft" className="min-h-11 rounded-lg border px-4 py-3 disabled:opacity-50">{text('Save as draft','حفظ كمسودة')}</button>{edit&&<button type="button" className="min-h-11 underline" onClick={()=>setEditId(null)}>{text('Cancel','إلغاء')}</button>}</div>
 </form></section>;
}
