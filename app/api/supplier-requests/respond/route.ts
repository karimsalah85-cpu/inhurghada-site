import { timingSafeEqual } from "node:crypto";
import { notifyOffice } from "@/lib/supplier-dispatch-server";
import { NextRequest,NextResponse } from "next/server";
import { hasValidRequestOrigin } from "@/lib/request-origin";
import { loadSupplierShare } from "@/lib/supplier-data/legacy";
import { hashSupplierRequestToken,supplierShareCookie,supplierCsrfCookie } from "@/lib/supplier-request-token";
import { createAdminClient } from "@/utils/supabase/admin";

export async function POST(request:NextRequest) {
  const missing=()=>NextResponse.json({error:"Not found"},{status:404});
  // Chrome submits native forms with Origin:null under the required no-referrer policy.
  // Only same-origin browser navigations may use that fallback, and every request
  // must also prove possession of the separate HttpOnly double-submit CSRF cookie.
  const sameOriginForm=request.headers.get("origin")==="null" && request.headers.get("sec-fetch-site")==="same-origin";
  if(!hasValidRequestOrigin(request) && !sameOriginForm) return missing();
  const form=await request.formData().catch(()=>null);
  const csrf=String(form?.get("csrf")||"");
  const cookieCsrf=request.cookies.get(supplierCsrfCookie)?.value || "";
  if(!/^[a-f0-9]{64}$/.test(csrf) || !/^[a-f0-9]{64}$/.test(cookieCsrf) || !timingSafeEqual(Buffer.from(csrf),Buffer.from(cookieCsrf))) return missing();
  const token=request.cookies.get(supplierShareCookie)?.value;
  const share=await loadSupplierShare(token);
  if(!share) return missing();
  const db=createAdminClient();
  if(!db) return missing();
  const hash=hashSupplierRequestToken(token);
  // Credentials never fall back to an in-process limiter.
  const {data:limited,error:limitError}=await db.rpc("hit_rate_limit",{p_bucket:`supplier-response:${hash}`,p_limit:20,p_window_seconds:900});
  const limit=Array.isArray(limited)?limited[0]:limited;
  if(limitError||!limit?.allowed) return NextResponse.json({error:"Try again later"},{status:429});
  const action=String(form?.get("action")||"");
  const note=String(form?.get("note")||"").trim();
  if(!["confirm","decline","change"].includes(action)||note.length>1000||(["decline","change"].includes(action)&&note.length<3)) return NextResponse.json({error:"A reason is required for decline or change"},{status:400});
  const {data,error}=await db.rpc("respond_supplier_share",{p_token_hash:hash,p_version:String(form?.get("version")||""),p_action:action,p_note:note||null});
  if(error||data!==true) return missing();
  await notifyOffice(`Supplier reply · ${share.details.reference}`, [`Reference: ${share.details.reference}`, `Action: ${action}`, ...(note ? [`Supplier reply: ${note}`] : [])]);
  const url=new URL("/supplier/request",request.url);url.searchParams.set("done","1");
  if(form?.get("lang")==="ar")url.searchParams.set("lang","ar");
  return NextResponse.redirect(url,303);
}
