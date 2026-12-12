import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {NextRequest} from 'next/server';
const state=vi.hoisted(()=>({role:'owner',rpc:vi.fn(),audit:vi.fn(),allowed:true}));
vi.mock('@/utils/supabase/server',()=>({createClient:async()=>({auth:{getUser:async()=>({data:{user:{id:'synthetic-owner'}}})}})}));
vi.mock('@/utils/supabase/admin',()=>({createAdminClient:()=>({rpc:state.rpc,from:()=>({insert:state.audit})})}));
vi.mock('@/lib/admin-auth',()=>({getActiveAdminProfile:async()=>({role:state.role,active:true})}));
vi.mock('@/lib/marketplace-security',()=>({supplierRateLimit:async()=>state.allowed}));
import {POST} from '@/app/api/admin/marketplace/worker/route';
const request=(origin='https://example.test')=>new NextRequest('https://example.test/api/admin/marketplace/worker',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({action:'configure'})});
beforeEach(()=>{vi.clearAllMocks();vi.stubEnv('CRON_SECRET','synthetic-worker-secret-that-is-long-enough');state.role='owner';state.allowed=true;state.rpc.mockResolvedValue({data:true,error:null});state.audit.mockResolvedValue({error:null});});
afterEach(()=>vi.unstubAllEnvs());
it('configures Vault using only the runtime secret and never returns the secret',async()=>{
 const response=await POST(request());expect(response.status).toBe(200);expect(await response.text()).toBe('{"ok":true}');expect(state.rpc).toHaveBeenCalledWith('marketplace_configure_worker',{p_secret:'synthetic-worker-secret-that-is-long-enough'});expect(state.audit).toHaveBeenCalledWith({actor:'synthetic-owner',action:'worker_configured',details:{source:'owner_dashboard'}});
});
it('denies managers, foreign origins and rate limited requests before reading the configuration',async()=>{
 state.role='manager';expect((await POST(request())).status).toBe(403);state.role='owner';expect((await POST(request('https://evil.example'))).status).toBe(403);state.allowed=false;expect((await POST(request())).status).toBe(429);expect(state.rpc).not.toHaveBeenCalled();
});
it('fails closed when the runtime secret is missing or Vault RPC fails',async()=>{
 vi.stubEnv('CRON_SECRET','');expect((await POST(request())).status).toBe(503);expect(state.rpc).not.toHaveBeenCalled();vi.stubEnv('CRON_SECRET','synthetic-worker-secret-that-is-long-enough');state.rpc.mockResolvedValue({data:false,error:{message:'synthetic failure'}});expect((await POST(request())).status).toBe(503);
});
