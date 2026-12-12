export default function AdminSupportBanner({arabic,supplierName,csrf}:{arabic:boolean;supplierName?:string|null;csrf:string}){
 return <aside role="status" className="space-y-2 rounded-xl border border-amber-400 bg-amber-50 p-4 text-slate-950">
 <p className="font-bold">{arabic?'أنت تعمل بالنيابة عن هذا المورد':'You are acting on behalf of this supplier'}</p>
 <p>{arabic?'تُسجل الإجراءات باسم حسابك الإداري. تنتهي الجلسة بعد 30 دقيقة. قبول الشروط وتغيير الفريق والتحقق من الهاتف متاح للمورد فقط.':'Actions are recorded under your admin identity. This session expires after 30 minutes. Terms acceptance, team changes and phone verification remain with the supplier.'}</p>
 {supplierName&&<p className="break-words font-semibold">{supplierName}</p>}
 <form action="/api/admin/marketplace/support" method="post"><input type="hidden" name="action" value="end"/><input type="hidden" name="csrf" value={csrf}/><button className="min-h-11 rounded-lg border border-amber-700 px-4 py-2">{arabic?'إنهاء الجلسة والعودة للإدارة':'End session & return to admin'}</button></form>
 </aside>;
}
