import 'server-only';
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {createAdminClient} from '@/utils/supabase/admin';
import type {NextRequest} from 'next/server';
export const inviteCookie='drs_supplier_invite';
export const csrfCookie='drs_supplier_csrf';
export const opaqueToken=()=>randomBytes(32).toString('base64url');
export const tokenHash=(value:string)=>createHash('sha256').update(value).digest('hex');
export function validToken(value:unknown):value is string{return typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value);}
export function supplierOrigin(request:NextRequest,csrf:unknown){
 const cookie=request.cookies.get(csrfCookie)?.value;
 if(!validToken(cookie)||!validToken(csrf)||!timingSafeEqual(Buffer.from(cookie),Buffer.from(csrf)))return false;
 if(request.headers.get('sec-fetch-site')==='cross-site')return false;
 const origin=request.headers.get('origin');
 return origin===request.nextUrl.origin||(origin==='null'&&request.headers.get('sec-fetch-site')==='same-origin');
}
/** Sensitive supplier entry points deny access if the shared limiter fails. */
export async function supplierRateLimit(bucket:string,limit=5){
 try{const db=createAdminClient();if(!db)return false;
 const {data,error}=await db.rpc('hit_rate_limit',{p_bucket:bucket,p_limit:limit,p_window_seconds:900});
 const row=Array.isArray(data)?data[0]:data;return !error&&row?.allowed===true;
 }catch{return false;}
}
export function detectSupplierFile(bytes:Uint8Array){
 if(bytes.length<8||bytes.length>10485760)return null;
 if(Buffer.from(bytes.subarray(0,5)).toString()==='%PDF-')return {mime:'application/pdf',extension:'pdf'};
 if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return {mime:'image/jpeg',extension:'jpg'};
 if(Buffer.from(bytes.subarray(0,8)).equals(Buffer.from([137,80,78,71,13,10,26,10])))return {mime:'image/png',extension:'png'};
 return null;
}
