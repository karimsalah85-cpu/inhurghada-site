import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
import {randomUUID} from 'node:crypto';
import {createFinanceDatabase,owner,type FinanceDb} from '../support/finance-db';
/** Minimal synthetic Auth/Storage/PostgREST transport; SQL runs the real migration history. */
export async function marketplaceTestServer(){
 const db=await createFinanceDatabase();
 await db.exec("update public.site_settings set value='true' where key='marketplace_enabled';grant usage on schema public,auth to authenticated,service_role");
 const userData=(id:string,email:string)=>({id,aud:'authenticated',role:'authenticated',email,email_confirmed_at:new Date().toISOString(),confirmed_at:new Date().toISOString(),app_metadata:{provider:'email',providers:['email']},user_metadata:{},identities:[],created_at:new Date().toISOString()});
 const jwt=(id:string,email:string)=>[Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:id,email,role:'authenticated',aud:'authenticated',iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600,aal:'aal1',session_id:randomUUID()})).toString('base64url'),'synthetic-signature'].join('.');
 const session=(id:string,email:string)=>({access_token:jwt(id,email),refresh_token:randomUUID(),token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user:userData(id,email)});
 const links=new Map<string,{id:string;email:string;type:string}>(),files=new Map<string,{bytes:Buffer;mime:string}>();const emails:string[]=[];const failures:string[]=[];
 const send=(res:ServerResponse,data:unknown,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
 let origin='';
 const server=createServer(async(req:IncomingMessage,res:ServerResponse)=>{
 try{
 const url=new URL(req.url||'/',origin);const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));const raw=Buffer.concat(chunks);
 const content=req.headers['content-type']||'';let body:Record<string,unknown>={};if(raw.length&&content.includes('json'))body=JSON.parse(raw.toString());
 if(url.pathname==='/synthetic-email'){emails.push(String(body.html||''));send(res,{id:randomUUID()});return;}
 let identity:{id?:string;email?:string}={};const bearer=req.headers.authorization?.replace(/^Bearer /,'')||'';
 try{identity=JSON.parse(Buffer.from(bearer.split('.')[1]||'','base64url').toString());identity.id=(identity as {sub?:string}).sub;}catch{}
 const service=bearer==='synthetic-e2e-service';
 if(url.pathname.startsWith('/auth/v1/')){
  if(url.pathname.endsWith('/user')){send(res,userData(identity.id||owner.uid,identity.email||owner.email));return;}
  if(url.pathname.endsWith('/otp')){send(res,{msg:'Supplier codes must use the booking mailer'},400);return;}
  if(url.pathname.endsWith('/admin/generate_link')){
   const email=String(body.email),found=(await db.query<{id:string}>('select id from auth.users where email=$1',[email])).rows[0];const id=found?.id||randomUUID();
   if(!found)await db.query('insert into auth.users(id,email) values($1,$2)',[id,email]);
   const hash=randomUUID(),type=found?'magiclink':'signup';links.set(hash,{id,email,type});send(res,{...userData(id,email),action_link:'https://synthetic.example.test/verify',email_otp:'123456',hashed_token:hash,redirect_to:'',verification_type:type});return;
  }
  if(url.pathname.endsWith('/verify')){const link=links.get(String(body.token_hash));if(link&&link.type===body.type){links.delete(String(body.token_hash));send(res,session(link.id,link.email));return;}
   const found=(await db.query<{id:string}>('select id from auth.users where email=$1',[body.email])).rows[0];if(found&&body.token==='123456'){send(res,session(found.id,String(body.email)));return;}send(res,{msg:'Invalid code'},400);return;
  }
  if(url.pathname.endsWith('/token')){if(body.email===owner.email&&body.password==='synthetic-password'){send(res,session(owner.uid,owner.email));return;}send(res,{msg:'Invalid credentials'},400);return;}
  if(url.pathname.endsWith('/logout')){send(res,{});return;}send(res,{});return;
 }
 if(url.pathname.startsWith('/storage/v1/')){
  const path=url.pathname.replace(/^\/storage\/v1\/object\/(upload\/sign\/|sign\/|authenticated\/|public\/)?/,'');
  if(req.method==='POST'&&url.pathname.includes('/upload/sign/')){send(res,{url:'/object/upload/sign/'+path+'?token=synthetic-upload'});return;}
  if(req.method==='POST'&&url.pathname.includes('/object/sign/')){send(res,{signedURL:'/object/sign/'+path+'?token=synthetic-download'});return;}
  if(req.method==='DELETE'){send(res,[]);return;}
  if(req.method==='POST'||req.method==='PUT'){
   let bytes=raw,mime=content;
   if(content.includes('multipart/form-data')){const request=new Request('http://synthetic.test',{method:'POST',headers:{'Content-Type':content},body:new Uint8Array(raw)});const form=await request.formData();const file=[...form.values()].find(v=>v instanceof File);if(file instanceof File){bytes=Buffer.from(await file.arrayBuffer());mime=file.type;}}
   files.set(path,{bytes,mime});send(res,{Key:path,path:path.split('/').slice(1).join('/')});return;
  }
  const file=files.get(path);if(!file){send(res,{message:'Missing synthetic object'},404);return;}res.writeHead(200,{'Content-Type':file.mime});res.end(file.bytes);return;
 }
 if(!url.pathname.startsWith('/rest/v1/')){send(res,{},404);return;}
 const role=service?'service_role':identity.id?'authenticated':'anon';
 const execute=async(sql:string,params:unknown[]=[])=>db.transaction(async tx=>{
 await tx.query("select set_config('test.uid',$1,true),set_config('test.email',$2,true)",[identity.id||'',identity.email||'']);await tx.exec('set local role '+role);return tx.query<Record<string,unknown>>(sql,params);
 });
 if(url.pathname.startsWith('/rest/v1/rpc/')){
 const name=url.pathname.split('/').at(-1)!;if(!/^[a-z_]+$/.test(name))throw Error('Invalid function');
 const params=Object.entries(body),args=params.map(([key],i)=>{if(!/^[a-z_]+$/.test(key))throw Error('Invalid argument');return `${key}=>$${i+1}`;}).join(',');
 const values=params.map(([,value])=>value&&typeof value==='object'?JSON.stringify(value):value);
 const setReturning=['marketplace_claim_notifications','hit_rate_limit'].includes(name);
 const result=await execute(setReturning?`select coalesce(jsonb_agg(to_jsonb(f)),'[]') result from public.${name}(${args}) f`:`select to_jsonb(public.${name}(${args})) result`,values);
 send(res,result.rows[0]?.result??null);return;
 }
 const table=url.pathname.split('/').at(-1)!;if(!/^[a-z_]+$/.test(table))throw Error('Invalid table');
 const values:unknown[]=[],conditions:string[]=[];
 for(const [key,filter] of url.searchParams){if(['select','order','limit','offset','on_conflict'].includes(key))continue;if(!/^[a-z_]+$/.test(key))continue;
 const dot=filter.indexOf('.'),op=filter.slice(0,dot),value=filter.slice(dot+1);
 if(op==='is'&&value==='null')conditions.push(`${key} is null`);
 else if(op==='in'){const parts=value.slice(1,-1).split(',');const placeholders=parts.map(v=>{values.push(v.replace(/^"|"$/g,''));return '$'+values.length;});conditions.push(`${key} in (${placeholders.join(',')})`);}
 else if(['eq','neq','gt','gte','lt','lte'].includes(op)){values.push(value);conditions.push(`${key} ${{eq:'=',neq:'<>',gt:'>',gte:'>=',lt:'<',lte:'<='}[op]} $${values.length}`);}
 }
 const where=conditions.length?' where '+conditions.join(' and '):'';let result;
 if(req.method==='POST'){
 const rows=Array.isArray(body)?body:[body];const all:Record<string,unknown>[]=[];
 for(const row of rows){const entries=Object.entries(row);const columns=entries.map(([key])=>{if(!/^[a-z_]+$/.test(key))throw Error('Invalid column');return key;});const args=entries.map(([,v])=>v&&typeof v==='object'?JSON.stringify(v):v);const inserted=await execute(`insert into public.${table}(${columns.join(',')}) values(${args.map((_,i)=>'$'+(i+1)).join(',')}) returning *`,args);all.push(...inserted.rows);}result={rows:all};
 }else if(req.method==='PATCH'){
 const entries=Object.entries(body),assign=entries.map(([key,v])=>{if(!/^[a-z_]+$/.test(key))throw Error('Invalid column');values.push(v&&typeof v==='object'?JSON.stringify(v):v);return `${key}=$${values.length}`;});result=await execute(`update public.${table} set ${assign.join(',')}${where} returning *`,values);
 }else if(req.method==='DELETE')result=await execute(`delete from public.${table}${where} returning *`,values);
 else result=await execute(`select * from public.${table}${where}`,values);
 if(String(req.headers.accept||'').includes('vnd.pgrst.object')){if(result.rows.length!==1){send(res,{code:'PGRST116',message:'JSON object requested',details:`The result contains ${result.rows.length} rows`},406);return;}send(res,result.rows[0]);}
 else send(res,result.rows,req.method==='POST'?201:200);
 }catch(error){const message=error instanceof Error?error.message:String(error);failures.push((req.url||'').split('?')[0]+': '+message);send(res,{message,code:(error as {code?:string}).code||'E2E'},400);}
 });
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const address=server.address();if(!address||typeof address==='string')throw Error('No listener');origin='http://127.0.0.1:'+address.port;
 return {db,origin,emails,failures,close:async()=>{await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));await db.close();}};
}
export type MarketplaceTestServer=Awaited<ReturnType<typeof marketplaceTestServer>>;
export type {FinanceDb};
