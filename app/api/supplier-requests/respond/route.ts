import { NextRequest,NextResponse } from "next/server";
import { hasValidRequestOrigin } from "@/lib/request-origin";
import { loadSupplierShare } from "@/lib/supplier-data/legacy";
import { hashSupplierRequestToken,supplierShareCookie } from "@/lib/supplier-request-token";
import { createAdminClient } from "@/utils/supabase/admin";

export async function POST(request:NextRequest) {
  const missing=()=>NextResponse.json({error:"Not found"},{status:404});
  if(!hasValidRequestOrigin(request)) return missing();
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
  const form=await request.formData().catch(()=>null);
  const action=String(form?.get("action")||"");
  const note=String(form?.get("note")||"").trim();
  if(!["confirm","decline","change"].includes(action)||note.length>1000||(["decline","change"].includes(action)&&note.length<3)) return NextResponse.json({error:"A reason is required for decline or change"},{status:400});
  const {data,error}=await db.rpc("respond_supplier_share",{p_token_hash:hash,p_version:String(form?.get("version")||""),p_action:action,p_note:note||null});
  if(error||data!==true) return missing();
  const url=new URL("/supplier/request",request.url);url.searchParams.set("done","1");
  if(form?.get("lang")==="ar")url.searchParams.set("lang","ar");
  return NextResponse.redirect(url,303);
}
