import {pathToFileURL} from 'node:url';
/**
 * Runs only inside a production deployment. Never download or print credentials.
 * @param {Record<string, string | undefined>} env
 * @param {typeof fetch} send
 */
export async function configureMarketplaceWorker(env=process.env,send=fetch){
 if(env.VERCEL_ENV!=='production')return {skipped:true};
 const origin=env.NEXT_PUBLIC_SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY,secret=env.CRON_SECRET;
 if(origin!=='https://quezbugplemfcpexdldm.supabase.co'||!key||!secret||secret.length<32)throw Error('Marketplace worker production configuration is unavailable.');
 let response;
 try{response=await send(new URL('/rest/v1/rpc/marketplace_configure_worker',origin),{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({p_secret:secret}),signal:AbortSignal.timeout(20000)});}catch{throw Error('Marketplace worker secure configuration request failed.');}
 if(!response.ok)throw Error('Marketplace worker secure configuration was rejected.');
 let result;try{result=await response.json();}catch{throw Error('Marketplace worker secure configuration returned an invalid response.');}
 if(result!==true)throw Error('Marketplace worker Vault setup is unavailable. Apply the worker migration first.');
 return {skipped:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{const result=await configureMarketplaceWorker();console.log(result.skipped?'Marketplace worker setup skipped outside production.':'Marketplace notification worker configured securely in Vault.');}
 catch(error){console.error(error instanceof Error?error.message:'Marketplace worker configuration failed.');process.exitCode=1;}
}
