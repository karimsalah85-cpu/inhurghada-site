import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { loadSupplierShare } from "@/lib/supplier-data/legacy";
import { supplierShareCookie,supplierCsrfCookie,supplierTokenLifetimeSeconds } from "@/lib/supplier-request-token";

export async function GET(request:NextRequest,context:{params:Promise<{token:string}>}) {
  const {token}=await context.params;
  if(!(await loadSupplierShare(token))) return new NextResponse("Not found",{status:404});
  const response=NextResponse.redirect(new URL("/supplier/request",request.url),302);
  response.cookies.set(supplierShareCookie,token,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/",maxAge:supplierTokenLifetimeSeconds});
  response.cookies.set(supplierCsrfCookie,randomBytes(32).toString("hex"),{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/",maxAge:supplierTokenLifetimeSeconds});
  response.headers.set("Cache-Control","private, no-store");
  response.headers.set("Referrer-Policy","no-referrer");
  response.headers.set("X-Robots-Tag","noindex");
  return response;
}
