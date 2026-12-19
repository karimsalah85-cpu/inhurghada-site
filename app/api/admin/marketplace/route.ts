import {NextRequest,NextResponse} from 'next/server';
import {revalidatePath} from 'next/cache';
import {createClient} from '@/utils/supabase/server';
import {createAdminClient} from '@/utils/supabase/admin';
import {getActiveAdminProfile} from '@/lib/admin-auth';
import {marketplaceEnabled} from '@/lib/marketplace';
import {hasValidRequestOrigin} from '@/lib/request-origin';
import {sendBookingEmail} from '@/lib/booking-service';
import {notifyReviewDecision} from '@/lib/supplier-onboarding-mail';
import {opaqueToken,tokenHash,validToken,supplierRateLimit} from '@/lib/marketplace-security';
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
async function authorized(){const client=await createClient();const {data:{user}}=await client.auth.getUser();if(!user||!await getActiveAdminProfile(client,user))return null;return {client,user};}
export async function GET(){
 if(!(await marketplaceEnabled()))return json({error:'Marketplace is disabled.'},404);
 const auth=await authorized();if(!auth)return json({error:'Unauthorized'},401);
 const {data,error}=await auth.client.rpc('marketplace_admin_data');return error||!data?json({error:'Unauthorized'},403):json(data);
}
export async function POST(request:NextRequest){
 if(!hasValidRequestOrigin(request))return json({error:'Invalid origin'},403);
 if(!(await marketplaceEnabled()))return json({error:'Marketplace is disabled.'},404);
 const auth=await authorized();if(!auth)return json({error:'Unauthorized'},401);
 const body=await request.json().catch(()=>null);if(!body)return json({error:'Invalid request'},400);
 let result;
 switch(body.action){
 case 'document_rule':result=await auth.client.rpc('marketplace_document_rule',{p_type:body.supplier_type,p_document:body.document_type,p_label_en:body.label_en,p_label_ar:body.label_ar,p_required:body.required===true});break;
 case 'grace':result=await auth.client.rpc('marketplace_document_grace',{p_supplier:body.supplier_id,p_days:Number(body.days)});break;
 case 'account':result=await auth.client.rpc('marketplace_review_account',{p_supplier:body.supplier_id,p_state:body.state,p_reason:body.reason||''});
  if(!result.error&&result.data&&(body.state==='approved'||body.state==='rejected')){const db=createAdminClient();if(db)await notifyReviewDecision(db,body.supplier_id,body.state,String(body.reason||''));}
  break;
 case 'document':{
  result=await auth.client.rpc('marketplace_review_document',{p_id:body.id,p_state:body.state,p_reason:body.reason||''});
  if(!result.error&&result.data&&body.state==='rejected'){const db=createAdminClient();const document=db&&(await db.from('supplier_documents').select('supplier_id').eq('id',body.id).maybeSingle()).data;if(db&&document)await notifyReviewDecision(db,document.supplier_id,'changes',String(body.reason||''));}
  break;
 }
 case 'resource':result=await auth.client.rpc('marketplace_save_resource',{p_id:body.id||null,p_supplier:body.supplier_id,p_name:body.name,p_kind:body.kind,p_capacity:body.capacity===''?null:Number(body.capacity),p_status:body.status});break;
 case 'capacity':result=await auth.client.rpc('marketplace_review_capacity',{p_id:body.id,p_approve:body.approve===true,p_reason:body.reason||''});break;
 case 'translations':result=await auth.client.rpc('marketplace_revision_translations',{p_id:body.id,p_translations:body.translations});break;
 case 'revision_feedback':result=await auth.client.rpc('marketplace_revision_feedback',{p_id:body.id,p_reason:body.reason});break;
 case 'supplier_note':result=await auth.client.rpc('marketplace_supplier_note',{p_id:body.id,p_version:Number(body.version),p_note:body.note||''});break;
 case 'resolve':result=await auth.client.rpc('marketplace_resolve_request',{p_id:body.id,p_version:Number(body.version),p_reason:body.reason});break;
 case 'invite':{
  if(!await supplierRateLimit('marketplace-admin-invite:'+auth.user.id,10))return json({error:'Please try again later.'},429);
  if(typeof body.email!=='string'||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.email))return json({error:'A valid email is required'},400);
  const boot=await auth.client.rpc('marketplace_bootstrap_supplier',{p_supplier:body.supplier_id});if(boot.error||boot.data!==true)return json({error:'Unauthorized'},403);
  const db=createAdminClient();if(!db)return json({error:'Unavailable'},503);
  const {data:taken,error:takenError}=await db.rpc('supplier_owner_business',{p_email:body.email.trim(),p_supplier:body.supplier_id});if(takenError)return json({error:'Unavailable'},503);
  if(taken)return json({error:`This email already signs in to "${taken}". Use that supplier instead of creating a duplicate.`},409);
  const token=opaqueToken();
  const {error}=await db.from('supplier_invitations').insert({supplier_id:body.supplier_id,recipient:body.email.trim().toLowerCase(),channel:'email',role:'owner',token_hash:tokenHash(token)});
  return error?json({error:'Unable to create invitation'},503):json({ok:true,url:new URL('/supplier/join/'+token,request.nextUrl.origin).toString()});
 }
 case 'send_invite':{
  const {data:permissions}=await auth.client.rpc('marketplace_permissions');if(!permissions?.approve)return json({error:'Unauthorized'},403);
  if(!validToken(body.token))return json({error:'Invalid invitation'},400);
  if(!await supplierRateLimit('marketplace-invite-email:'+auth.user.id,5))return json({error:'Please try again later.'},429);
  const db=createAdminClient();if(!db)return json({error:'Unavailable'},503);
  const {data:invite,error}=await db.from('supplier_invitations').select('id,supplier_id,recipient').eq('token_hash',tokenHash(body.token)).eq('channel','email').is('revoked_at',null).is('redeemed_at',null).gt('expires_at',new Date().toISOString()).maybeSingle();
  if(error||!invite)return json({error:'Invitation is expired or unavailable. Create a new link.'},409);
  const url=new URL('/supplier/join/'+body.token,request.nextUrl.origin).toString();
  const delivery=await sendBookingEmail(invite.recipient,'Daily Red Sea supplier onboarding',`<p>Please complete your supplier onboarding / يرجى إكمال إعداد حساب المورد.</p><p><a href="${url}">Open your supplier account / افتح حساب المورد</a></p><p>This private link expires seven days after creation. A verification code will be sent to your email. / ينتهي الرابط الخاص بعد سبعة أيام من إنشائه، وسيُرسل رمز التحقق إلى بريدك الإلكتروني.</p>`,undefined,{bcc:false});
  await db.from('supplier_audit_events').insert({supplier_id:invite.supplier_id,actor:auth.user.id,action:'admin_onboarding_email',details:{invitation_id:invite.id,provider_accepted:delivery.success}});
  return delivery.success?json({ok:true,provider_accepted:true}):json({error:'Email was not accepted by the provider. Copy or share the onboarding link instead.'},503);
 }
 case 'document_download':{
  const {data:permissions}=await auth.client.rpc('marketplace_permissions');if(!permissions?.approve)return json({error:'Unauthorized'},403);
  const db=createAdminClient();if(!db)return json({error:'Unavailable'},503);
  const {data:document}=await db.from('supplier_documents').select('object_path').eq('id',body.id).maybeSingle();if(!document)return json({error:'Not found'},404);
  const {data,error}=await db.storage.from('supplier-documents').createSignedUrl(document.object_path,60,{download:true});return error?json({error:'Download unavailable'},503):json({ok:true,url:data.signedUrl});
 }
 case 'pricing':result=await auth.client.rpc('marketplace_price_revision',{p_id:body.id,p_price:Number(body.price),p_child_price:Number(body.child_price)});break;
 case 'publish':{
  const {data:permissions}=await auth.client.rpc('marketplace_permissions');if(!permissions?.publish)return json({error:'Publication and pricing permissions required'},403);
  const db=createAdminClient();if(!db)return json({error:'Unavailable'},503);
  const {data:revision}=await db.from('supplier_trip_revisions').select('id,state,selling_price,selling_child_price,pricing_approved_by').eq('id',body.id).eq('state','in_review').maybeSingle();if(!revision||!revision.pricing_approved_by)return json({error:'Revision unavailable'},409);
  const {data:photos,error:photoError}=await db.from('supplier_revision_photos').select('id,private_path').eq('revision_id',body.id);
  if(photoError||!photos?.length)return json({error:'At least one approved image is required'},409);
  const published:string[]=[];
  for(const photo of photos){
   const {data:file,error:downloadError}=await db.storage.from('supplier-draft-photos').download(photo.private_path);if(downloadError||!file)return json({error:'Image unavailable'},503);
   const path=`supplier-published/${body.id}/${photo.id}.${photo.private_path.endsWith('.png')?'png':'jpg'}`;
   const {error:uploadError}=await db.storage.from('supplier-published-media').upload(path,file,{contentType:file.type,upsert:true});if(uploadError)return json({error:'Could not publish image'},503);
   published.push(db.storage.from('supplier-published-media').getPublicUrl(path).data.publicUrl);
  }
  result=await auth.client.rpc('marketplace_publish_revision',{p_id:body.id,p_price:revision.selling_price,p_child_price:revision.selling_child_price,p_photos:published});
  if(!result.error&&typeof result.data==='string'){for(const locale of ['','ar/','de/','ru/','pl/','zh/','it/'])revalidatePath('/'+locale+'tours/'+result.data);}
  break;
 }
 default:return json({error:'Invalid action'},400);
 }
 return result?.error||!result?.data?json({error:'Could not save. Check required fields, permissions, review state and current version.'},409):json({ok:true});
}
