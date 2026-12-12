import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {beforeEach,describe,expect,it,vi} from "vitest";
import {NextRequest} from "next/server";
import {supplierView} from "./support/supplier-view";
const mocks=vi.hoisted(()=>({enabled:true,rpc:vi.fn(),cookie:undefined as string|undefined}));
vi.mock("@/lib/marketplace",()=>({marketplaceEnabled:async()=>mocks.enabled}));
vi.mock("@/utils/supabase/admin",()=>({createAdminClient:()=>({rpc:mocks.rpc})}));
vi.mock("next/headers",()=>({cookies:async()=>({get:(name:string)=>name==="drs_supplier_csrf"?{value:"a".repeat(64)}:mocks.cookie?{value:mocks.cookie}:undefined})}));
vi.mock("next/navigation",()=>({notFound:()=>{throw new Error("NOT_FOUND");},usePathname:()=>"/supplier/request"}));
import {GET} from "@/app/supplier/[token]/route";
import {POST as legacyReply} from "@/app/api/supplier-requests/[token]/route";
import SupplierPage from "@/app/supplier/request/page";
import AnalyticsProvider from "@/components/analytics/AnalyticsProvider";
const token="ss1_"+"C".repeat(43);
beforeEach(()=>{vi.clearAllMocks();mocks.enabled=true;mocks.cookie=token;mocks.rpc.mockResolvedValue({data:{id:"synthetic-request",status:"sent",updated_at:"2026-12-12T12:00:00Z",details:supplierView},error:null});});

describe("legacy supplier route boundary",()=>{
 it("returns 404 for old HMAC tokens and permanently retires their response route",async()=>{
  const context={params:Promise.resolve({token:"a".repeat(32)+"."+"b".repeat(27)})};
  expect((await GET(new NextRequest("https://example.test/supplier/old"),context)).status).toBe(404);
  expect((await legacyReply()).status).toBe(404);
  expect(mocks.rpc).not.toHaveBeenCalled();
 });
 it("fails closed before supplier lookups while the feature is off",async()=>{
  mocks.enabled=false;
  expect((await GET(new NextRequest(`https://example.test/supplier/${token}`),{params:Promise.resolve({token})})).status).toBe(404);
  expect(mocks.rpc).not.toHaveBeenCalled();
 });
 it("exchanges a valid opaque token for an HttpOnly cookie and a clean URL",async()=>{
  const response=await GET(new NextRequest(`https://example.test/supplier/${token}`),{params:Promise.resolve({token})});
  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe("https://example.test/supplier/request");
  expect(response.headers.get("set-cookie")).toContain("HttpOnly");
  expect(response.headers.get("set-cookie")).toContain("SameSite=lax");
  expect(response.cookies.get("drs_supplier_csrf")?.value).toMatch(/^[a-f0-9]{64}$/);
  expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  expect(response.headers.get("x-robots-tag")).toBe("noindex");
  expect(mocks.rpc.mock.calls[0][1].p_token_hash).not.toBe(token);
 });
 it.each(["en","ar"])("renders only the allowlisted booking view in %s",async(lang)=>{
  const element=await SupplierPage({searchParams:Promise.resolve({lang})});
  const html=renderToStaticMarkup(element);
  expect(html).toContain("Example P.");
  for(const forbidden of ["Example Person","+12025550123","private@example.test","CONTACT_SENTINEL","987.65",token]) expect(html).not.toContain(forbidden);
  if(lang==="ar")expect(html).toContain('dir="rtl"');
  expect(renderToStaticMarkup(React.createElement(AnalyticsProvider))).toBe("");
  if(process.env.SUPPLIER_PRIVACY_SCREENSHOT_DIR){
   const {mkdir,writeFile}=await import("node:fs/promises");
   await mkdir(process.env.SUPPLIER_PRIVACY_SCREENSHOT_DIR,{recursive:true});
   await writeFile(`${process.env.SUPPLIER_PRIVACY_SCREENSHOT_DIR}/supplier-${lang}.html`,`<!doctype html><html lang="${lang}" dir="${lang==="ar"?"rtl":"ltr"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${html}</body></html>`);
  }
 });
 it("rejects a legacy or polluted RPC result before any page rendering",async()=>{
  mocks.rpc.mockResolvedValue({data:{id:"request",details:{...supplierView,phone:"+12025550123"}},error:null});
  await expect(SupplierPage({searchParams:Promise.resolve({})})).rejects.toThrow("NOT_FOUND");
 });
});
