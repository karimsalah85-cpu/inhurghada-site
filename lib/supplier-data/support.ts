import 'server-only';
import {cookies} from 'next/headers';
import type {SupabaseClient} from '@supabase/supabase-js';
import {tokenHash,validToken} from '@/lib/marketplace-security';
export const supportCookie='drs_supplier_support';
/** Keep the admin's real Auth session. Only allowlisted, scoped database RPCs are delegated. */
export async function supportClient(client:SupabaseClient){
 const token=(await cookies()).get(supportCookie)?.value;
 if(!validToken(token))return null;
 const hash=tokenHash(token);
 const scoped=new Proxy(client,{get(target,key){
  if(key==='rpc')return (name:string,args:Record<string,unknown>={})=>target.rpc('marketplace_support_call',{p_hash:hash,p_function:name,p_args:args});
  const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;
 }});
 return scoped;
}
