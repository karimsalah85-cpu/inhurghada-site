import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {beforeEach,expect,it,vi} from "vitest";
import {supplierView} from "./support/supplier-view";
const mocks=vi.hoisted(()=>({load:vi.fn(),bookings:[{id:"normal",reference:"NORMAL",tour_slug:"synthetic-trip",customer_name:"Example Person",phone:"+12025550123",notes:"CONTACT_SENTINEL",date:"2026-12-20",guests:2,adults:2,status:"confirmed"},{id:"multi",reference:"MULTI",tour_slug:"multi-trip",customer_name:"Example Person",date:"2026-12-20",guests:2,adults:2,status:"confirmed"}]}));
vi.mock("@/lib/admin-page-auth",()=>({requireAdminPage:async()=>({supabase:{from:(table:string)=>{const result={data:table==="bookings"?mocks.bookings:[],error:null};const q={select:()=>q,eq:()=>q,is:()=>q,neq:()=>q,in:()=>q,order:()=>Promise.resolve(result),then:(done:(value:unknown)=>unknown)=>Promise.resolve(result).then(done)};return q;}}})}));
vi.mock("@/utils/supabase/admin",()=>({createAdminClient:()=>({})}));
vi.mock("@/lib/supplier-dispatch-server",()=>({loadBookingForSupplier:mocks.load}));
vi.mock("@/lib/pickup-zones",async(importOriginal)=>({...await importOriginal<object>(),loadPickupZoneData:async()=>null}));
vi.mock("@/components/admin/AdminPageFrame",()=>({default:({children}:{children:React.ReactNode})=><div>{children}</div>}));
vi.mock("@/components/admin/PickupManifest",()=>({default:({groups}:{groups:unknown})=><div data-testid="shared-manifest">{JSON.stringify(groups)}</div>}));
import ManifestPage from "@/app/admin/operations/manifest/page";
beforeEach(()=>{vi.clearAllMocks();mocks.load.mockImplementation(async(_db,id)=>id==="normal"?supplierView:null);});
it("keeps normal pickups when a multi-trip needs manual handling, without raw props",async()=>{
 const html=renderToStaticMarkup(await ManifestPage({searchParams:Promise.resolve({date:"2026-12-20"})}));
 expect(html).toContain("handle manually");expect(html).toContain("MULTI");expect(html).toContain("shared-manifest");expect(html).toContain("Example P.");
 for(const value of ["Example Person","+12025550123","CONTACT_SENTINEL"])expect(html).not.toContain(value);
 expect(html).not.toContain('&quot;bookingId&quot;:&quot;multi&quot;');
});
it("hides all sharing when the projection RPC fails",async()=>{
 mocks.load.mockRejectedValue(new Error("Database unavailable"));
 const html=renderToStaticMarkup(await ManifestPage({searchParams:Promise.resolve({date:"2026-12-20"})}));
 expect(html).not.toContain("shared-manifest");expect(html).toContain("privacy migration");
});
