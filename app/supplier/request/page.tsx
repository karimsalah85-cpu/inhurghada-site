import { cookies } from "next/headers";
import { supplierCsrfCookie } from "@/lib/supplier-request-token";
import { notFound } from "next/navigation";
import { loadSupplierShare } from "@/lib/supplier-data/legacy";
import { detailRows } from "@/lib/supplier-dispatch";

export const dynamic="force-dynamic";
export const metadata={title:"Supplier booking request",robots:{index:false,follow:false}};
export default async function SupplierRequestPage({searchParams}:{searchParams:Promise<{lang?:string;done?:string}>}) {
  const share=await loadSupplierShare();
  if(!share) notFound();
  const {lang,done}=await searchParams;
  const arabic=lang==="ar";
  return <main lang={arabic?"ar":"en"} dir={arabic?"rtl":"ltr"} className="mx-auto min-h-screen max-w-md bg-white px-4 py-8">
    <a href={arabic?"?lang=en":"?lang=ar"} className="inline-flex min-h-11 items-center underline">{arabic?"English":"العربية"}</a>
    <h1 className="my-5 text-2xl font-bold">{arabic?"طلب حجز للمورد":"Supplier booking request"}</h1>
    {done?<p role="status">{arabic?"تم استلام الرد":"Response received"}</p>:null}
    <dl className="divide-y">{detailRows(share.details,arabic?"ar":"en").map(([label,value])=><div key={label} className="py-3"><dt className="text-sm text-slate-500">{label}</dt><dd className="break-words font-semibold"><bdi>{value}</bdi></dd></div>)}</dl>
    <form method="post" action="/api/supplier-requests/respond" className="mt-6 space-y-3">
      <input type="hidden" name="csrf" value={(await cookies()).get(supplierCsrfCookie)?.value || ""}/>
      <input type="hidden" name="version" value={share.updated_at}/>
      <input type="hidden" name="lang" value={arabic?"ar":"en"}/>
      <label className="block" htmlFor="supplier-note">{arabic?"سبب الاعتذار أو طلب التعديل":"Reason for decline or change"}</label>
      <textarea id="supplier-note" name="note" maxLength={1000} rows={3} className="w-full rounded-xl border p-3"/>
      {([['confirm',arabic?'تأكيد':'Accept'],['decline',arabic?'اعتذار':'Decline'],['change',arabic?'طلب تعديل':'Request change']] as const).map(([value,label])=><button key={value} name="action" value={value} className="min-h-11 w-full rounded-xl bg-slate-900 p-3 text-white">{label}</button>)}
    </form>
  </main>;
}
