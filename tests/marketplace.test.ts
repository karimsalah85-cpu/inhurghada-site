import type {SupabaseClient} from "@supabase/supabase-js";
import {describe,expect,it,vi} from "vitest";
import {marketplaceEnabled} from "@/lib/marketplace";
vi.mock("@/utils/supabase/admin",()=>({createAdminClient:()=>null}));
describe("marketplace default-off switch",()=>{
 it.each([null,false,"true",{},undefined])("does not enable for %j",async(value)=>{
  const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:value==null?null:{value},error:null})};
  expect(await marketplaceEnabled({from:()=>q} as unknown as SupabaseClient)).toBe(false);
 });
 it("enables only for the explicit JSON boolean true",async()=>{
  const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:{value:true},error:null})};
  expect(await marketplaceEnabled({from:()=>q,rpc:async()=>({data:true,error:null})} as unknown as SupabaseClient)).toBe(true);
 });
 it("fails closed when the runtime migration is missing",async()=>{
 const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:{value:true},error:null})};
 expect(await marketplaceEnabled({from:()=>q,rpc:async()=>({data:null,error:{code:'42883'}})} as unknown as SupabaseClient)).toBe(false);
 });
 it("fails closed on missing tables or unavailable credentials",async()=>{
  const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:null,error:{code:"42P01"}})};
  expect(await marketplaceEnabled({from:()=>q} as unknown as SupabaseClient)).toBe(false);
  expect(await marketplaceEnabled()).toBe(false);
 });
});
