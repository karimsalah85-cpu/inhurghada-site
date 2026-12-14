import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
const state=vi.hoisted(()=>({status:'open',proof:'ok',limit:true,staff:false,duplicate:false,insert:vi.fn(),mail:vi.fn(),generate:vi.fn(),verifyOtp:vi.fn(),notify:vi.fn()}));
vi.mock('@/lib/marketplace',()=>({marketplaceEnabled:async()=>true}));
vi.mock('@/lib/marketplace-security',async()=>({...await vi.importActual<object>('@/lib/marketplace-security'),supplierRateLimit:async()=>state.limit}));
vi.mock('@/lib/booking-service',()=>({sendBookingEmail:state.mail}));
vi.mock('@/lib/supplier-onboarding-mail',()=>({notifyAccountCreated:state.notify}));
vi.mock('@/lib/admin-auth',()=>({getActiveAdminProfile:async()=>state.staff?{id:'staff'}:null}));
vi.mock('@/utils/supabase/server',()=>({createClient:async()=>({auth:{getUser:async()=>({data:{user:state.staff?{id:'staff'}:null}}),verifyOtp:state.verifyOtp}})}));
vi.mock('@/utils/supabase/admin',()=>({createAdminClient:()=>({
 rpc:async(name:string)=>({data:name==='supplier_signup_status'?state.status:name==='supplier_signup_verify'?state.proof:name==='supplier_signup_duplicate'?state.duplicate:'supplier-id',error:null}),auth:{admin:{generateLink:state.generate}},
 from:()=>({insert:state.insert,delete:()=>({lt:async()=>({error:null})}),select:()=>({eq:()=>({maybeSingle:async()=>({data:{email:'new@example.test'}}),eq:()=>({eq:async()=>({count:0})})})})})})}));
import {POST} from '@/app/api/partner-signup/route';
const details={action:'start',business_name:'Synthetic boats',contact_name:'Synthetic owner',email:'New@Example.test',phone:'+12025550123',supplier_type:'boat',destination:'Synthetic harbour',language:'en',terms:true};
const call=(body:unknown,headers:Record<string,string>={})=>POST(new NextRequest('https://example.test/api/partner-signup',{method:'POST',headers:{Origin:'https://example.test',...headers},body:JSON.stringify(body)}));
beforeEach(()=>{vi.clearAllMocks();vi.stubEnv('VERCEL_ENV','production');Object.assign(state,{status:'open',proof:'ok',limit:true,staff:false,duplicate:false});state.insert.mockResolvedValue({error:null});state.mail.mockResolvedValue({success:true});state.verifyOtp.mockResolvedValue({error:null});state.generate.mockResolvedValue({data:{user:{id:'user'},properties:{hashed_token:'hash',verification_type:'signup'}},error:null});});
afterEach(()=>vi.unstubAllEnvs());
const cookie={cookie:'drs_supplier_signup='+'a'.repeat(43)};
it('emails a code and stores only its hash, without creating a user',async()=>{
 const response=await call(details);expect(response.status).toBe(200);const code=String(state.mail.mock.calls[0][2]).match(/\d{6}/)![0];
 expect(state.mail.mock.calls[0][0]).toBe('new@example.test');expect(JSON.stringify(state.insert.mock.calls)).not.toContain(code);expect(JSON.stringify(await response.json())).not.toContain(code);expect(response.headers.get('set-cookie')).toMatch(/HttpOnly/i);expect(state.generate).not.toHaveBeenCalled();
});
it('gives the browser the same answer for unusable addresses and stores nothing',async()=>{
 const open=await (await call(details)).json();state.insert.mockClear();state.status='staff';const closed=await call(details);expect(closed.status).toBe(200);expect(await closed.json()).toEqual(open);expect(state.insert).not.toHaveBeenCalled();expect(String(state.mail.mock.calls.at(-1)![2])).not.toMatch(/\d{6}/);
});
it('rejects cross-origin, preview, incomplete, polluted, limited and staff-session requests',async()=>{
 expect((await call(details,{Origin:'https://evil.test'})).status).toBe(403);expect((await call({...details,terms:false})).status).toBe(400);expect((await call({...details,state:'approved'})).status).toBe(400);
 state.staff=true;expect(await (await call(details)).json()).toEqual({error:'staff_session'});state.staff=false;state.limit=false;expect((await call(details)).status).toBe(429);state.limit=true;vi.stubEnv('VERCEL_ENV','preview');expect((await call(details)).status).toBe(503);expect(state.mail).not.toHaveBeenCalled();
});
it('creates the user only after a correct code and uses the token type Supabase returns',async()=>{
 for(const [proof,error] of [['wrong','wrong_code'],['expired','expired']]){state.proof=proof;expect(await (await call({action:'verify',code:'123456'},cookie)).json()).toEqual({error});}
 expect((await call({action:'verify',code:'123456'})).status).toBe(410);expect(state.generate).not.toHaveBeenCalled();
 state.proof='ok';state.duplicate=true;expect(await (await call({action:'verify',code:'123456'},cookie)).json()).toEqual({error:'duplicate'});expect(state.generate).not.toHaveBeenCalled();state.duplicate=false;
 const response=await call({action:'verify',code:'123456'},cookie);expect(await response.json()).toEqual({ok:true,supplier_id:'supplier-id'});expect(state.verifyOtp).toHaveBeenCalledWith({token_hash:'hash',type:'signup'});expect(state.notify).toHaveBeenCalledOnce();
});
