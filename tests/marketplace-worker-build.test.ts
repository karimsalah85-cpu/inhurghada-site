import {expect,it,vi} from 'vitest';
// The production build script is also directly testable without any provider traffic.
import {configureMarketplaceWorker} from '../scripts/configure-marketplace-worker.mjs';
const env={VERCEL_ENV:'production',NEXT_PUBLIC_SUPABASE_URL:'https://quezbugplemfcpexdldm.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'synthetic-service-key',CRON_SECRET:'synthetic-worker-secret-that-is-long-enough'};
it('does nothing in CI, local builds or previews',async()=>{
 const send=vi.fn();for(const VERCEL_ENV of [undefined,'preview','development'])expect(await configureMarketplaceWorker({...env,VERCEL_ENV},send)).toEqual({skipped:true});expect(send).not.toHaveBeenCalled();
});
it('transfers only inside the intended production project and does not return credentials',async()=>{
 const send=vi.fn(async()=>new Response('true',{status:200}));const result=await configureMarketplaceWorker(env,send);expect(result).toEqual({skipped:false});const [url,request]=send.mock.calls[0] as unknown as [URL,RequestInit];expect(url.toString()).toBe('https://quezbugplemfcpexdldm.supabase.co/rest/v1/rpc/marketplace_configure_worker');expect(request.body).toBe(JSON.stringify({p_secret:env.CRON_SECRET}));expect(url.search).toBe('');
});
it('fails a production build with sanitized errors for missing configuration, network or Vault failures',async()=>{
 const send=vi.fn(async()=>new Response('false',{status:200}));await expect(configureMarketplaceWorker({...env,NEXT_PUBLIC_SUPABASE_URL:'https://wrong.example'},send)).rejects.toThrow(/unavailable/);expect(send).not.toHaveBeenCalled();await expect(configureMarketplaceWorker(env,send)).rejects.toThrow(/Vault setup/);await expect(configureMarketplaceWorker(env,async()=>{throw Error(env.CRON_SECRET);})).rejects.toThrow('Marketplace worker secure configuration request failed.');
});
