import 'server-only';
import {createHash} from 'node:crypto';
import {createClient} from '@/utils/supabase/server';
import {NextRequest,NextResponse} from 'next/server';
// Token exchange has no database or booking access. Invite verification happens in the server API.
export async function exchangeInvite(request:NextRequest,context:{params:Promise<{token:string}>}){
 const {token}=await context.params;if(!/^[A-Za-z0-9_-]{43}$/.test(token))return new NextResponse('Not found',{status:404});
 const client=await createClient();const {data,error}=await client.rpc('supplier_invite_valid',{p_hash:createHash('sha256').update(token).digest('hex')});
 if(error||data!==true)return new NextResponse('Not found',{status:404});
 const response=NextResponse.redirect(new URL('/supplier/join',request.url),302);
 // Cookie must also reach /api/supplier/auth; restrict to the application origin.
 response.cookies.set('drs_supplier_invite',token,{httpOnly:true,secure:true,sameSite:'lax',path:'/',maxAge:604800});
 response.headers.set('Cache-Control','private, no-store');response.headers.set('Referrer-Policy','no-referrer');response.headers.set('X-Robots-Tag','noindex');return response;
}
