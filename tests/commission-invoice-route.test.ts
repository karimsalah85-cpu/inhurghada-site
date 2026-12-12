import {beforeEach,expect,it,vi} from "vitest";
import {NextRequest} from "next/server";
const mocks=vi.hoisted(()=>({auth:vi.fn(),origin:vi.fn()}));
vi.mock("@/lib/finance/api",()=>({financeAuthorization:mocks.auth,financeJson:(body:unknown,status=200)=>Response.json(body,{status}),isUuid:()=>true}));
vi.mock("@/lib/request-origin",()=>({hasValidRequestOrigin:mocks.origin}));
import {GET,POST} from "@/app/api/admin/finance/suppliers/[id]/invoices/[invoiceId]/route";
const context={params:Promise.resolve({id:"synthetic-supplier",invoiceId:"synthetic-invoice"})};
beforeEach(()=>{vi.clearAllMocks();mocks.auth.mockResolvedValue({user:{id:"owner"},allowed:true});mocks.origin.mockReturnValue(true);});
it("pauses exports and sending before any database or provider call",async()=>{
 expect((await GET(new NextRequest("https://example.test/invoice?format=email"),context)).status).toBe(410);
 expect((await POST(new NextRequest("https://example.test/invoice",{method:"POST"}),context)).status).toBe(410);
});
it("retains authentication and origin guards",async()=>{
 mocks.auth.mockResolvedValueOnce({user:null,allowed:false});
 expect((await GET(new NextRequest("https://example.test/invoice"),context)).status).toBe(401);
 mocks.origin.mockReturnValue(false);
 expect((await POST(new NextRequest("https://example.test/invoice",{method:"POST"}),context)).status).toBe(403);
});
