import {NextRequest,NextResponse} from 'next/server';
import {supplierSession} from '@/lib/supplier-data/session';
import {marketplaceEnabled} from '@/lib/marketplace';
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
export async function GET(request:NextRequest){
 if(!(await marketplaceEnabled()))return json({error:'Not found'},404);
 const session=await supplierSession();if(!session)return json({error:'Not found'},404);
 const {data,error}=await session.client.rpc('supplier_document_path',{p_id:request.nextUrl.searchParams.get('id')});
 if(error||typeof data!=='string')return json({error:'Not found'},404);
 const {data:signed,error:signedError}=await session.client.storage.from('supplier-documents').createSignedUrl(data,60,{download:true});
 return signedError?json({error:'Not found'},404):json({url:signed?.signedUrl});
}
