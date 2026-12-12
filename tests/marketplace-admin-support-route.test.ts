import {beforeEach,it,expect,vi} from 'vitest';
import {NextRequest} from 'next/server';
const state=vi.hoisted(()=>({role:'owner',enabled:true,csrf:false,rpc:vi.fn()}));
vi.mock('@/utils/supabase/server',()=>({createClient:async()=>({auth:{getUser:async()=>({data:{user:{id:'synthetic-admin'}}})},rpc:state.rpc})}));
vi.mock('@/lib/admin-auth',()=>({getActiveAdminProfile:async()=>({role:state.role,active:true})}));
vi.mock('@/lib/marketplace',()=>({marketplaceEnabled:async()=>state.enabled}));
vi.mock('@/lib/marketplace-security',()=>({opaqueToken:()=> 'a'.repeat(43),validToken:(v:unknown)=>typeof v==='string'&&v.length===43,tokenHash:()=> 'synthetic-hash',supplierRateLimit:async()=>true,supplierOrigin:()=>state.csrf}));
import {POST} from '@/app/api/admin/marketplace/support/route';
const request=(body:Record<string,unknown>,origin='https://example.test')=>new NextRequest('https://example.test/api/admin/marketplace/support',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Cookie:'drs_supplier_support='+ 'a'.repeat(43)},body:JSON.stringify(body)});
beforeEach(()=>{vi.clearAllMocks();state.role='owner';state.enabled=true;state.csrf=false;state.rpc.mockResolvedValue({data:true,error:null});});
it('creates a private scoped cookie while retaining the admin Auth session',async()=>{
 const response=await POST(request({action:'start',supplier_id:'synthetic-supplier',reason:'Help with onboarding',destination:'https://evil.example/'}));
 expect(response.status).toBe(200);expect(await response.json()).toMatchObject({redirect:'/supplier/account?supplier=synthetic-supplier'});
 const cookie=response.headers.get('set-cookie')!;expect(cookie).toContain('drs_supplier_support=');expect(cookie).toContain('HttpOnly');expect(cookie).toContain('SameSite=strict');expect(cookie).toContain('Max-Age=1800');expect(cookie).not.toContain('sb-');
 expect(state.rpc).toHaveBeenCalledWith('marketplace_start_support',{p_supplier:'synthetic-supplier',p_hash:'synthetic-hash',p_reason:'Help with onboarding'});
});
it('rejects cross-origin, disabled and lower-role support before issuing cookies',async()=>{
 const body={action:'start',supplier_id:'synthetic-supplier',reason:'Help onboarding'};
 expect((await POST(request(body,'http://example.test'))).status).toBe(403);
 state.role='sales';expect((await POST(request(body))).status).toBe(403);state.role='owner';state.enabled=false;expect((await POST(request(body))).status).toBe(404);
 expect(state.rpc).not.toHaveBeenCalled();
});
it('requires a support reason and database permission',async()=>{
 expect((await POST(request({action:'start',supplier_id:'synthetic-supplier',reason:''}))).status).toBe(400);
 state.rpc.mockResolvedValue({data:false,error:null});const response=await POST(request({action:'start',supplier_id:'synthetic-supplier',reason:'Help onboarding'}));expect(response.status).toBe(403);expect(response.headers.get('set-cookie')).toBeNull();
});
it('ends support and clears only its cookie, including while rollout is off',async()=>{
 state.enabled=false;const response=await POST(request({action:'end'}));expect(response.status).toBe(303);expect(response.headers.get('location')).toBe('https://example.test/admin/marketplace');expect(response.headers.get('set-cookie')).toContain('Max-Age=0');expect(state.rpc).toHaveBeenCalledWith('marketplace_end_support',{p_hash:'synthetic-hash'});
});

it('allows a privacy-stripped exit origin only with the supplier CSRF proof',async()=>{
 const body={action:'end',csrf:'synthetic-proof'};expect((await POST(request(body,'null'))).status).toBe(403);state.csrf=true;expect((await POST(request(body,'null'))).status).toBe(303);expect((await POST(request({action:'start',supplier_id:'synthetic-supplier',reason:'Help onboarding'},'null'))).status).toBe(403);
});
