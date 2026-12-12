import {expect,it,vi,beforeEach} from 'vitest';
import {supplierView} from './support/supplier-view';
const state=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock('@/utils/supabase/server',()=>({createClient:async()=>({auth:{getUser:async()=>({data:{user:{id:'10000000-0000-4000-8000-000000000009'}},error:null})},rpc:state.rpc})}));
import {supplierPortal} from '@/lib/supplier-data/session';
const supplier='10000000-0000-4000-8000-000000000001';
const row={id:'20000000-0000-4000-8000-000000000001',state:'pending',version:1,deadline:'2030-12-20T10:00:00Z',departure_at:'2030-12-20T12:00:00Z',view:supplierView};
beforeEach(()=>state.rpc.mockImplementation(async(name:string)=>({data:name==='supplier_my_accounts'?[{supplier_id:supplier,business_name:'Synthetic provider',state:'approved',role:'owner',language:'en'}]:name==='supplier_departures'?[]:[row],error:null})));
it('accepts only the strict supplier control envelope and masked booking view',async()=>{
 expect((await supplierPortal(supplier))?.bookings).toEqual([row]);
});
it.each([{phone:'+12025550123'},{net_cost:987.65},{booking:{customer_name:'Secret Fullname'}}])('blocks polluted control envelopes before forwarding client props: %j',async(extra)=>{
 state.rpc.mockImplementation(async(name:string)=>({data:name==='supplier_my_accounts'?[{supplier_id:supplier,business_name:'Synthetic provider',state:'approved',role:'owner',language:'en'}]:name==='supplier_departures'?[]:[{...row,...extra}],error:null}));
 expect(await supplierPortal(supplier)).toBeNull();
});
