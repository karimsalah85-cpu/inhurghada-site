import {beforeEach,it,expect,vi} from 'vitest';
import {NextRequest} from 'next/server';
const mock=vi.hoisted(()=>({enabled:true,approved:true,profile:true,send:vi.fn(),rpc:vi.fn(),chain:{} as Record<string,ReturnType<typeof vi.fn>>,audit:vi.fn()}));
vi.mock('next/cache',()=>({revalidatePath:vi.fn()}));
vi.mock('@/utils/supabase/server',()=>({createClient:async()=>({auth:{getUser:async()=>({data:{user:{id:'synthetic-admin'}}})},rpc:mock.rpc})}));
vi.mock('@/utils/supabase/admin',()=>({createAdminClient:()=>({from:(name:string)=>name==='supplier_audit_events'?{insert:mock.audit}:mock.chain})}));
vi.mock('@/lib/admin-auth',()=>({getActiveAdminProfile:async()=>mock.profile?{role:'owner',active:true}:null}));
vi.mock('@/lib/marketplace',()=>({marketplaceEnabled:async()=>mock.enabled}));
vi.mock('@/lib/marketplace-security',()=>({validToken:(v:unknown)=>typeof v==='string'&&v.length===43,tokenHash:()=> 'synthetic-hash',opaqueToken:()=> 'a'.repeat(43),supplierRateLimit:async()=>true}));
vi.mock('@/lib/booking-service',()=>({sendBookingEmail:mock.send}));
import {POST} from '@/app/api/admin/marketplace/route';
const request=(extra:Record<string,unknown>={})=>new NextRequest('https://example.test/api/admin/marketplace',{method:'POST',headers:{Origin:'https://example.test','Content-Type':'application/json'},body:JSON.stringify({action:'send_invite',token:'a'.repeat(43),...extra})});
beforeEach(()=>{vi.clearAllMocks();mock.enabled=true;mock.approved=true;mock.profile=true;mock.rpc.mockImplementation(async()=>({data:{approve:mock.approved}}));mock.send.mockResolvedValue({success:true});mock.audit.mockResolvedValue({error:null});
 const chain:Record<string,ReturnType<typeof vi.fn>>={};for(const key of ['select','eq','is','gt'])chain[key]=vi.fn(()=>chain);chain.maybeSingle=vi.fn(async()=>({data:{id:'synthetic-invite',supplier_id:'synthetic-supplier',recipient:'named-recipient@example.test'},error:null}));mock.chain=chain;
});
it('sends only to the stored invitation recipient with no BCC and records provider acceptance',async()=>{
 const response=await POST(request({email:'attacker@example.test'}));expect(response.status).toBe(200);
 expect(mock.send).toHaveBeenCalledWith('named-recipient@example.test',expect.any(String),expect.stringContaining('/supplier/join/'),undefined,{bcc:false});
 expect(mock.audit).toHaveBeenCalledWith(expect.objectContaining({actor:'synthetic-admin',details:{invitation_id:'synthetic-invite',provider_accepted:true}}));
});
it('denies disabled, unauthorized, malformed and unavailable invitations before sending',async()=>{
 mock.enabled=false;expect((await POST(request())).status).toBe(404);mock.enabled=true;
 mock.profile=false;expect((await POST(request())).status).toBe(401);mock.profile=true;
 mock.approved=false;expect((await POST(request())).status).toBe(403);mock.approved=true;
 expect((await POST(request({token:'bad'}))).status).toBe(400);
 mock.chain.maybeSingle.mockResolvedValue({data:null,error:null});expect((await POST(request())).status).toBe(409);expect(mock.send).not.toHaveBeenCalled();
});
it('does not claim delivery when the provider rejects the request',async()=>{
 mock.send.mockResolvedValue({success:false});const response=await POST(request());expect(response.status).toBe(503);expect(mock.audit).toHaveBeenCalledWith(expect.objectContaining({details:expect.objectContaining({provider_accepted:false})}));
});
