import {beforeEach,afterEach,it,vi,expect} from 'vitest';
import {NextRequest} from 'next/server';
const state=vi.hoisted(()=>({insert:vi.fn(),limit:true}));
vi.mock('@/utils/supabase/admin',()=>({createAdminClient:()=>({from:()=>({insert:state.insert})})}));
vi.mock('@/lib/marketplace-security',()=>({supplierRateLimit:async()=>state.limit,tokenHash:()=> 'synthetic-hash'}));
import {POST} from '@/app/api/partner-applications/route';
const valid={business_name:'Synthetic boat company',contact_name:'Synthetic contact',email:'synthetic-partner@example.test',phone:'+12025550123',supplier_type:'boat',destination:'Synthetic harbour',message:'Synthetic services',consent:true};
const request=(body:unknown,origin='https://example.test')=>new NextRequest('https://example.test/api/partner-applications',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
beforeEach(()=>{vi.clearAllMocks();vi.stubEnv('VERCEL_ENV','development');state.limit=true;state.insert.mockResolvedValue({error:null});});
it('stores a bounded application only and never creates an account or sends a message',async()=>{expect((await POST(request(valid))).status).toBe(200);expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({business_name:valid.business_name,email:valid.email}));expect(state.insert.mock.calls[0][0]).not.toHaveProperty('consent');});
it('rejects cross-origin, unconsented, polluted and rate-limited submissions',async()=>{expect((await POST(request(valid,'https://evil.test'))).status).toBe(403);expect((await POST(request({...valid,consent:false}))).status).toBe(400);expect((await POST(request({...valid,state:'approved'}))).status).toBe(400);state.limit=false;expect((await POST(request(valid))).status).toBe(429);expect(state.insert).not.toHaveBeenCalled();});
it('does not disclose existing applications and traps hidden-field spam',async()=>{expect((await POST(request({...valid,website:'bot.example'}))).status).toBe(200);expect(state.insert).not.toHaveBeenCalled();state.insert.mockResolvedValue({error:{code:'23505'}});expect(await (await POST(request(valid))).json()).toEqual({ok:true});});

afterEach(()=>vi.unstubAllEnvs());
it('blocks preview submissions before touching production data',async()=>{vi.stubEnv('VERCEL_ENV','preview');expect((await POST(request(valid))).status).toBe(503);expect(state.insert).not.toHaveBeenCalled();});
