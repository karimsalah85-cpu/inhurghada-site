import {beforeEach,describe,expect,it,vi} from "vitest";
import {NextRequest} from "next/server";
import {supplierView} from "./support/supplier-view";
const mocks=vi.hoisted(()=>({rpc:vi.fn(),notify:vi.fn(),share:vi.fn()}));
vi.mock("@/lib/supplier-data/legacy",()=>({loadSupplierShare:mocks.share}));
vi.mock("@/lib/supplier-dispatch-server",()=>({notifyOffice:mocks.notify}));
vi.mock("@/utils/supabase/admin",()=>({createAdminClient:()=>({rpc:mocks.rpc})}));
import {POST} from "@/app/api/supplier-requests/respond/route";
const token="ss1_"+"C".repeat(43),csrf="a".repeat(64);
function request(origin="null",site="same-origin",field=csrf){
 const body=new URLSearchParams({action:"confirm",version:"2026-12-12T12:00:00Z",csrf:field});
 return new NextRequest("https://example.test/api/supplier-requests/respond",{method:"POST",headers:{origin,"sec-fetch-site":site,cookie:`drs_supplier_share=${token}; drs_supplier_csrf=${csrf}`,"content-type":"application/x-www-form-urlencoded"},body});
}
beforeEach(()=>{vi.clearAllMocks();mocks.share.mockResolvedValue({details:supplierView});mocks.rpc.mockImplementation(async(name)=>({data:name==="hit_rate_limit"?[{allowed:true}]:true,error:null}));});
describe("native supplier replies under no-referrer",()=>{
 it.each(["null","https://example.test"])("accepts a same-origin form with valid CSRF and alerts ops: %s",async(origin)=>{
  const response=await POST(request(origin));expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe("https://example.test/supplier/request?done=1");
  expect(mocks.notify).toHaveBeenCalledWith("Supplier reply · SYN-REF",["Reference: SYN-REF","Action: confirm"]);
 });
 it.each([["null","cross-site",csrf],["https://evil.test","same-origin",csrf],["null","same-origin","b".repeat(64)]])("rejects cross-site or mismatched CSRF",async(origin,site,field)=>{
  expect((await POST(request(origin,site,field))).status).toBe(404);expect(mocks.rpc).not.toHaveBeenCalled();expect(mocks.notify).not.toHaveBeenCalled();
 });
 it("does not notify on a rejected concurrent reply",async()=>{
  mocks.rpc.mockImplementation(async(name)=>({data:name==="hit_rate_limit"?[{allowed:true}]:false,error:null}));
  expect((await POST(request())).status).toBe(404);expect(mocks.notify).not.toHaveBeenCalled();
 });
});
