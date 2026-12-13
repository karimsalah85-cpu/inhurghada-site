import {randomUUID} from 'node:crypto';
import {NextRequest,NextResponse} from 'next/server';
import {createAdminClient} from '@/utils/supabase/admin';
import {supplierSession} from '@/lib/supplier-data/session';
import {marketplaceEnabled} from '@/lib/marketplace';
import {notifyWhenReadyForReview} from '@/lib/supplier-onboarding-mail';
import {supplierOrigin,supplierRateLimit,detectSupplierFile} from '@/lib/marketplace-security';
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
export async function POST(request:NextRequest){
 if(!(await marketplaceEnabled()))return json({error:'Not found'},404);
 const body=await request.json().catch(()=>null);if(!body||!supplierOrigin(request,body.csrf))return json({error:'Not found'},404);
 const session=await supplierSession();if(!session)return json({error:'Not found'},404);
 const db=createAdminClient();if(!db)return json({error:'Unavailable'},503);
 if(body.action==='prepare'){
  if(!session.accounts.some(a=>a.supplier_id===body.supplier_id&&a.role==='owner'))return json({error:'Not found'},404);
  if(!await supplierRateLimit('supplier-upload:'+session.user.id,20))return json({error:'Please try again later.'},429);
  const extensions:Record<string,string>={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png'};const extension=extensions[body.mime];
  if(!extension||!Number.isInteger(body.size)||body.size<1||body.size>10485760)return json({error:'Use PDF, JPG or PNG, maximum 10 MB.'},400);
  const id=randomUUID(),path=`${body.supplier_id}/${id}.${extension}`;
  const {data,error}=await session.client.rpc('supplier_prepare_upload',{p_id:id,p_supplier:body.supplier_id,p_kind:body.kind,p_revision:body.revision_id||null,p_path:path,p_mime:body.mime,p_size:body.size,p_type:body.document_type||null,p_expiry:body.expires_on||null});
  if(error||!data)return json({error:'Could not prepare upload. Check file limits, document type and review state.'},409);
  const bucket=body.kind==='photo'?'supplier-draft-photos':'supplier-documents';const {data:signed,error:signedError}=await db.storage.from(bucket).createSignedUploadUrl(path,{upsert:false});
  return signedError?json({error:'Upload unavailable'},503):json({ok:true,id,url:signed.signedUrl});
 }
 if(body.action!=='complete')return json({error:'Invalid action'},400);
 const {data:intent,error}=await session.client.rpc('supplier_upload_intent',{p_id:body.id});if(error||!intent)return json({error:'Not found'},404);
 if(intent.completed_at)return json({ok:true});
 const bucket=intent.kind==='photo'?'supplier-draft-photos':'supplier-documents';
 const {data:file,error:downloadError}=await db.storage.from(bucket).download(intent.object_path);if(downloadError||!file)return json({error:'Upload unavailable'},503);
 const bytes=new Uint8Array(await file.arrayBuffer()),kind=detectSupplierFile(bytes);
 if(!kind||kind.mime!==intent.mime_type||bytes.length!==intent.size_bytes||(intent.kind==='photo'&&kind.extension==='pdf')){
  await db.storage.from(bucket).remove([intent.object_path]);return json({error:'File content or size does not match the upload.'},400);
 }
 const {data,error:completeError}=await db.rpc('supplier_complete_verified_upload',{p_id:intent.id,p_user:session.user.id});
 if(completeError||!data)return json({error:'Unable to save verified upload.'},409);
 if(intent.kind==='document')await notifyWhenReadyForReview(db,intent.supplier_id);
 return json({ok:true});
}
