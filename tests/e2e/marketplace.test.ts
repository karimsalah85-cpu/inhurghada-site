import {beforeAll,afterAll,afterEach,it,expect} from 'vitest';
import {spawn,type ChildProcess} from 'node:child_process';
import {writeFile,mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {chromium,type Browser,type BrowserContext,type Page} from 'playwright';
import {marketplaceTestServer,type MarketplaceTestServer} from './marketplace-server';
import {publicInterfaceCopy} from '../../lib/public-interface-i18n';
import {createSupplier,owner} from '../support/finance-db';
let backend:MarketplaceTestServer,app:ChildProcess,browser:Browser,admin:BrowserContext;
const port=process.env.MARKETPLACE_E2E_PORT||'18791';
const base='http://localhost:'+port;let output='';
beforeAll(async()=>{
 backend=await marketplaceTestServer();
 await backend.db.exec('grant all on all tables in schema public to service_role;grant all on all sequences in schema public to service_role;grant select,insert,update on public.admin_profiles,public.content_items,public.tour_availability,public.site_settings to authenticated');
 const env:NodeJS.ProcessEnv={PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:process.env.TMPDIR,NODE_ENV:'production',NEXT_PUBLIC_SUPABASE_URL:'https://synthetic.supabase.co',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'synthetic-e2e-anon',SUPABASE_SERVICE_ROLE_KEY:'synthetic-e2e-service',RESEND_API_KEY:'synthetic-e2e-resend',MARKETPLACE_E2E_ORIGIN:backend.origin,NODE_OPTIONS:'--import '+resolve('tests/e2e/marketplace-transport.mjs')};
 app=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-p',port],{cwd:process.cwd(),env,stdio:['ignore','pipe','pipe']});
 app.stdout?.on('data',b=>output+=b.toString());app.stderr?.on('data',b=>output+=b.toString());
 const until=Date.now()+60000;while(Date.now()<until){try{const res=await fetch(base+'/supplier/login');if(res.status===200)break;}catch{}await new Promise(r=>setTimeout(r,250));}
 browser=await chromium.launch({channel:'chrome',headless:true});admin=await browser.newContext();
 await admin.route('https://synthetic.supabase.co/**',async route=>{const url=new URL(route.request().url());const response=await route.fetch({url:backend.origin+url.pathname+url.search});await route.fulfill({response});});
 const login=await admin.request.post(base+'/api/admin/login',{headers:{Origin:base},data:{email:owner.email,password:'synthetic-password'}});
 expect(login.status(),await login.text()+output+backend.failures.join('\n')).toBe(200);
},120000);
afterAll(async()=>{await admin?.close();await browser?.close();app?.kill('SIGTERM');if(app)await new Promise<void>(r=>{if(app.exitCode!==null)r();else app.once('exit',()=>r());});await backend?.close();await mkdir('/private/tmp/drs-marketplace-e2e',{recursive:true});await writeFile('/private/tmp/drs-marketplace-e2e/server.log',output);});
afterEach(async()=>{if(!browser)return;await mkdir('/private/tmp/drs-marketplace-e2e',{recursive:true});let i=0;for(const context of browser.contexts())for(const page of context.pages()){await writeFile(`/private/tmp/drs-marketplace-e2e/page-${i}.html`,await page.content());await page.screenshot({path:`/private/tmp/drs-marketplace-e2e/page-${i++}.png`,fullPage:true});}await writeFile('/private/tmp/drs-marketplace-e2e/backend-errors.txt',backend.failures.join('\n'));});
async function action(data:Record<string,unknown>){const res=await admin.request.post(base+'/api/admin/marketplace',{headers:{Origin:base},data});const json=await res.json();expect(res.status(),JSON.stringify(json)+backend.failures.slice(-5).join('\n')).toBe(200);return json;}
async function noLeaks(page:Page){const html=await page.content();for(const value of ['Guest Fullname','guest-private@example.test','+12025550123','SECRET_GUEST_NOTES','987.65','net_cost'])expect(html).not.toContain(value);}
for(const language of ['en','ar'] as const)it(`runs invite to manifest with actual Next routes and synthetic providers (${language})`,async()=>{
 const ar=language==='ar',label=(en:string,arabic:string)=>ar?arabic:en;
 const supplier=await createSupplier(backend.db,'Synthetic browser supplier '+language);
 const invite=await action({action:'invite',supplier_id:supplier,email:`browser-${language}@example.test`});
 const context=await browser.newContext({viewport:{width:375,height:812}});
 await context.route('https://synthetic.supabase.co/**',async route=>{const url=new URL(route.request().url());const response=await route.fetch({url:backend.origin+url.pathname+url.search});await route.fulfill({response});});
 const page=await context.newPage();page.on('pageerror',error=>{output+='\nBROWSER ERROR: '+error.message;});page.on('console',message=>{if(message.type()==='error')output+='\nBROWSER CONSOLE: '+message.text();});await page.goto(invite.url);await expect.poll(()=>page.url()).toBe(base+'/supplier/join');
 if(ar)await page.getByRole('link',{name:'العربية',exact:true}).click();
 await page.getByRole('button',{name:label('Send verification code','إرسال رمز التحقق'),exact:true}).click();
 await page.getByLabel(label('Verification code','رمز التحقق'),{exact:true}).waitFor();
 const code=backend.emails.at(-1)?.match(/code: (\d{6})/)?.[1];expect(code,backend.failures.join('\n')).toBeTruthy();
 await page.getByLabel(label('Verification code','رمز التحقق'),{exact:true}).fill(code!);
 const [verified]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/supplier/auth')),page.getByRole('button',{name:label('Verify & continue','تحقق وتابع'),exact:true}).click()]);expect(verified.status(),await verified.text()+backend.failures.join('\n')).toBe(200);await page.waitForURL('**/supplier/account**');
 const returning=await browser.newContext({viewport:{width:375,height:812}}),signIn=await returning.newPage();await signIn.goto(base+'/supplier/login'+(ar?'?lang=ar':''));
 const codesBefore=backend.emails.length;await signIn.getByLabel(label('Email','البريد الإلكتروني'),{exact:true}).fill(`browser-${language}@example.test`);await signIn.getByRole('button',{name:label('Send verification code','إرسال رمز التحقق'),exact:true}).click();
 await signIn.getByLabel(label('Verification code','رمز التحقق'),{exact:true}).waitFor();expect(backend.emails).toHaveLength(codesBefore+1);const signInCode=backend.emails.at(-1)?.match(/sign-in code: (\d{6,8})/)?.[1];expect(signInCode).toBeTruthy();
 await signIn.getByLabel(label('Verification code','رمز التحقق'),{exact:true}).fill(signInCode!);await signIn.getByRole('button',{name:label('Verify & continue','تحقق وتابع'),exact:true}).click();await signIn.waitForURL('**/supplier/account**');await returning.close();
 await page.getByLabel(label('Business name','اسم الشركة'),{exact:true}).fill('Synthetic browser business');
 await page.getByLabel(label('Destination','الوجهة'),{exact:true}).fill('Synthetic harbour');
 await page.getByLabel(label('Contact name','اسم المسؤول'),{exact:true}).fill('Synthetic business owner');
 await page.getByLabel(label('I accept supplier-terms-v1','أوافق على شروط المورد الإصدار 1'),{exact:true}).check();
 const [profileSaved]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/supplier/portal')),page.getByRole('button',{name:label('Submit for review','إرسال للمراجعة'),exact:true}).click()]);expect(profileSaved.status(),profileSaved.status()===200?'OK':await profileSaved.text()+backend.failures.join('\n')).toBe(200);await page.waitForLoadState('networkidle');
 for(const type of ['operating_licence','insurance']){
  await page.locator('#main-content select[name="document_type"]').selectOption(type);
  await page.locator('#main-content input[name="expires_on"]').fill('2031-01-01');
  await page.locator('#main-content input[name="file"]').setInputFiles({name:'synthetic.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\nSynthetic test document.\n%%EOF')});
  await Promise.all([page.waitForEvent('load'),page.getByRole('button',{name:label('Upload document','رفع المستند'),exact:true}).click()]);
 }
 await mkdir('output/playwright',{recursive:true});await page.locator('#main-content h1').click();await page.screenshot({path:`output/playwright/marketplace-onboarding-${language}-375.png`,fullPage:true});
 const docs=(await backend.db.query<{id:string}>('select id from public.supplier_documents where supplier_id=$1',[supplier])).rows;
 expect(docs).toHaveLength(2);for(const doc of docs)await action({action:'document',id:doc.id,state:'approved'});
 await action({action:'account',supplier_id:supplier,state:'approved'});
 await action({action:'resource',supplier_id:supplier,name:'Synthetic boat',kind:'boat',capacity:8,status:'approved'});
 await page.reload();
 await page.locator('#main-content input[name="tour_slug"]').fill('synthetic-browser-'+language);
 for(const [name,value] of Object.entries({duration:'3 hours',meeting_point:'Synthetic harbour',schedule:'10:00 departure',pickup_zones:'Synthetic zone'}))await page.locator(`#main-content input[name="${name}"]`).fill(value);
 await page.locator('#main-content input[name="net_adult"]').fill('37.41');await page.locator('#main-content input[name="net_child"]').fill('19.23');
 for(const locale of ['en','ar','de','ru','pl','zh','it']){
  const details=page.locator('#main-content details').filter({has:page.locator(`textarea[name="${locale}_title"]`)});if((await details.getAttribute('open'))===null)await details.locator('summary').click();
  await page.locator(`#main-content textarea[name="${locale}_title"]`).fill('Synthetic '+locale+' browser tour');
  await page.locator(`#main-content textarea[name="${locale}_description"]`).fill('Synthetic '+locale+' trip description with enough detail for a safe review.');
  await page.locator(`#main-content textarea[name="${locale}_included"]`).fill('Synthetic service');await page.locator(`#main-content textarea[name="${locale}_excluded"]`).fill('Optional extras');
 }
 await Promise.all([page.waitForEvent('load'),page.getByRole('button',{name:label('Save revision','حفظ المراجعة'),exact:true}).click()]);
 const revision=(await backend.db.query<{id:string}>('select id from public.supplier_trip_revisions where supplier_id=$1',[supplier])).rows[0].id;
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=','base64');
 const photoInput=page.getByLabel(label('Draft photo','صورة المسودة'),{exact:true});await expect.poll(()=>photoInput.isEnabled()).toBe(true);await photoInput.setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:png});
 await expect.poll(async()=>Number((await backend.db.query<{n:number}>('select count(*)::int n from public.supplier_revision_photos where revision_id=$1',[revision])).rows[0].n)).toBe(1);
 await page.getByRole('button',{name:label('Edit / submit revision','تعديل وإرسال المراجعة'),exact:true}).click();
 await page.getByLabel(label('Submit for review (approved capacity required)','إرسال للمراجعة (تلزم سعة معتمدة)'),{exact:true}).check();
 await Promise.all([page.waitForEvent('load'),page.getByRole('button',{name:label('Save revision','حفظ المراجعة'),exact:true}).click()]);
 await action({action:'pricing',id:revision,price:60,child_price:30});await action({action:'publish',id:revision});
 const date=new Date(Date.now()+30*86400000).toISOString().slice(0,10);
 const booking=await context.request.post(base+'/api/bookings',{headers:{Origin:base},data:{idempotencyKey:randomUUID(),type:'tour',customerName:'Guest Fullname',customerEmail:'guest-private@example.test',phone:'+12025550123',tourSlug:'synthetic-browser-'+language,tourName:'Synthetic browser tour',date,time:'',adults:2,youth:0,infants:0,hotel:'Synthetic hotel',message:'SECRET_GUEST_NOTES',locale:language}});
 expect(booking.status(),await booking.text()+backend.failures.slice(-10).join('\n')+output.slice(-2000)).toBe(200);
 await page.goto(base+'/supplier/portal?lang='+language);await noLeaks(page);
 await page.getByRole('button',{name:label('Send response','إرسال الرد'),exact:true}).last().click();await page.waitForEvent('load');
 const accepted=(await backend.db.query<{state:string}>('select state from public.supplier_fulfilment_requests where supplier_id=$1',[supplier])).rows[0];expect(accepted.state).toBe('accepted');
 await noLeaks(page);
 expect(await page.locator('html').getAttribute('dir')).toBe(ar?'rtl':'ltr');
 await mkdir('output/playwright',{recursive:true});
 for(const width of [320,375,390]){
  await page.setViewportSize({width,height:812});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(await page.locator('button:visible').evaluateAll(buttons=>buttons.every(b=>b.getBoundingClientRect().height>=44))).toBe(true);
  if(width===375){await page.locator('#main-content h1').click();await page.screenshot({path:`output/playwright/marketplace-${language}-375.png`,fullPage:true});}
 }
 await context.close();
},240000);
it('admin shares onboarding and assists one supplier without changing their admin login',async()=>{
 const supplier=await createSupplier(backend.db,'Synthetic admin assisted supplier');
 const page=await admin.newPage();await page.goto(base+'/admin/marketplace');await page.waitForLoadState('networkidle');
 const invites=page.getByRole('heading',{name:'Invite an existing supplier',exact:true}).locator('..');
 await invites.locator('select[name="supplier_id"]').selectOption(supplier);
 await invites.getByLabel('Owner email',{exact:true}).fill('assisted-owner@example.test');
 await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/admin/marketplace')&&r.request().method()==='POST'),invites.getByRole('button',{name:'Create onboarding link',exact:true}).click()]);
 const share=page.getByRole('complementary',{name:'Supplier onboarding link'});await share.waitFor();
 expect(await share.getByRole('link',{name:'Share by WhatsApp'}).getAttribute('href')).toContain('wa.me/');
 const mailCount=backend.emails.length;
 await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/admin/marketplace')&&r.request().method()==='POST'),share.getByRole('button',{name:'Send onboarding email',exact:true}).click()]);
 await expect.poll(()=>share.textContent()).toContain('accepted by the provider');expect(backend.emails).toHaveLength(mailCount+1);expect(backend.emails.at(-1)).toContain('/supplier/join/');
 const support=page.getByRole('heading',{name:'Work on behalf of a supplier',exact:true}).locator('..');
 await support.locator('select[name="supplier_id"]').selectOption(supplier);await support.getByLabel('Reason for access').fill('Help complete synthetic onboarding');
 await support.getByRole('button',{name:'Open supplier account',exact:true}).click();await page.waitForURL('**/supplier/account**');await page.waitForLoadState('networkidle');
 const workspace=page.locator('#main-content');
 await workspace.getByText('You are acting on behalf of this supplier',{exact:true}).waitFor();
 await workspace.getByLabel('Business name',{exact:true}).fill('Synthetic assisted business');await workspace.getByLabel('Destination',{exact:true}).fill('Synthetic harbour');await workspace.getByLabel('Contact name',{exact:true}).fill('Synthetic owner');
 expect(await workspace.getByRole('checkbox',{name:'I accept supplier-terms-v1'}).count()).toBe(0);
 await Promise.all([page.waitForEvent('load'),workspace.getByRole('button',{name:'Save business information',exact:true}).click()]);
 const profile=(await backend.db.query('select business_name,terms_version,email from public.supplier_accounts where supplier_id=$1',[supplier])).rows[0];expect(profile).toMatchObject({business_name:'Synthetic assisted business',terms_version:null,email:null});
 await workspace.getByRole('button',{name:'2. Documents',exact:true}).click();
 await page.locator('#main-content select[name="document_type"]').selectOption('operating_licence');await page.locator('#main-content input[name="expires_on"]').fill('2031-01-01');
 await page.locator('#main-content input[name="file"]').setInputFiles({name:'synthetic.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\nSynthetic admin document.\n%%EOF')});
 await Promise.all([page.waitForEvent('load'),workspace.getByRole('button',{name:'Upload document',exact:true}).click()]);
 expect((await backend.db.query('select id from public.supplier_documents where supplier_id=$1',[supplier])).rows).toHaveLength(1);
 for(const lang of ['en','ar']){await page.goto(base+`/supplier/account?supplier=${supplier}&lang=${lang}`);await page.waitForLoadState('networkidle');for(const width of [320,390]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}await page.screenshot({path:`output/playwright/marketplace-admin-support-${lang}-390.png`,fullPage:true});}
 await workspace.getByRole('button',{name:'إنهاء الجلسة والعودة للإدارة',exact:true}).click();await page.waitForURL('**/admin/marketplace');
 expect((await admin.cookies()).some(c=>c.name==='drs_supplier_support')).toBe(false);
 expect((await backend.db.query('select * from public.supplier_users where user_id=$1',[owner.uid])).rows).toHaveLength(0);
 const events=(await backend.db.query<{actor:string}>('select actor from public.supplier_audit_events where supplier_id=$1 and action like \'admin_support%\'',[supplier])).rows;expect(events.length).toBeGreaterThan(3);expect(events.every(e=>e.actor===owner.uid)).toBe(true);
 await page.close();
},120000);

for(const language of ['en','ar'] as const)it(`supplier creates an account from the footer and is approved (${language})`,async()=>{
 const ar=language==='ar',label=(en:string,arabic:string)=>ar?arabic:en,email=`self-signup-${language}@example.test`,business='Synthetic self signup '+language;
 const context=await browser.newContext({viewport:{width:390,height:844}});
 await context.route('https://synthetic.supabase.co/**',async route=>{const url=new URL(route.request().url());const response=await route.fetch({url:backend.origin+url.pathname+url.search});await route.fulfill({response});});const page=await context.newPage();
 await page.goto(base+(ar?'/ar':'/'));await page.waitForLoadState('networkidle');const reject=page.getByRole('button',{name:publicInterfaceCopy[language].reject,exact:true});if(await reject.isVisible())await reject.click();
 await page.locator('footer').getByRole('link',{name:label('Become a partner','كن شريكاً معنا'),exact:true}).click();await page.waitForURL('**/become-a-partner');
 const main=page.locator('#main-content'),shot=async(name:string)=>{for(const width of [320,390]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' '+width).toBe(true);}await page.screenshot({path:`output/playwright/${name}-${language}-390.png`,fullPage:true});};
 for(const [en,arabic,value] of [['Business name','اسم الشركة',business],['Your name','اسمك','Synthetic owner'],['Business email','البريد الإلكتروني للعمل',email],['Phone / WhatsApp with country code','الهاتف أو واتساب مع رمز الدولة',(ar?'+12025550124':'+12025550123')],['Where do you operate?','أين تقدم خدماتك؟','Synthetic harbour']])await main.getByLabel(label(en,arabic),{exact:true}).fill(value);
 await main.locator('input[name="terms"]').check();await shot('partner-signup');
 await main.getByRole('button',{name:label('Continue','متابعة'),exact:true}).click();const code=main.getByLabel(label('Verification code','رمز التحقق'),{exact:true});await code.waitFor();await shot('partner-code');
 expect((await backend.db.query('select id from auth.users where email=$1',[email])).rows).toHaveLength(0);expect((await backend.db.query('select id from public.suppliers where email=$1',[email])).rows).toHaveLength(0);
 const sent=backend.emails.at(-1)?.match(/: (\d{6})\./)?.[1];expect(sent,backend.failures.join('\n')).toBeTruthy();const create=main.getByRole('button',{name:label('Create my account','إنشاء حسابي'),exact:true});
 await code.fill(sent==='111111'?'222222':'111111');await create.click();await main.getByText(label('That code is not correct. Check the latest email and try again.','الرمز غير صحيح. راجع أحدث رسالة وحاول مرة أخرى.'),{exact:true}).waitFor();
 await code.fill(sent!);await create.click();await page.waitForURL('**/supplier/account**').catch(error=>{throw Error(String(error)+backend.failures.join('\n')+output.slice(-1500));});await page.waitForLoadState('networkidle');
 const row=(await backend.db.query<{supplier_id:string;state:string;terms_version:string;active:boolean}>('select a.supplier_id,a.state,a.terms_version,s.active from public.supplier_accounts a join public.suppliers s on s.id=a.supplier_id where a.email=$1',[email])).rows;
 expect(row).toHaveLength(1);expect(row[0]).toMatchObject({state:'pending_review',terms_version:'supplier-terms-v1',active:false});const supplier=row[0].supplier_id;
 expect(await main.getByRole('button',{name:label('4. Capacity','4. السعة')}).count()).toBe(0);await shot('supplier-setup');
 for(const expected of ['operating_licence','insurance']){
  expect(await main.locator('select[name="document_type"]').inputValue()).toBe(expected);await main.locator('input[name="expires_on"]').fill('2031-01-01');
  await main.locator('input[name="file"]').setInputFiles({name:'synthetic.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\nSynthetic signup document.\n%%EOF')});
  await Promise.all([page.waitForEvent('load'),main.getByRole('button',{name:label('Upload document','رفع المستند'),exact:true}).click()]);await page.waitForLoadState('networkidle');
 }
 await main.getByText(label('All done. We are reviewing your account.','اكتمل كل شيء. نراجع حسابك الآن.'),{exact:true}).waitFor();await shot('supplier-waiting');
 expect(backend.emails.filter(mail=>mail.includes(business)&&mail.includes('created a supplier account'))).toHaveLength(1);expect(backend.emails.filter(mail=>mail.includes(business)&&mail.includes('uploaded every required document'))).toHaveLength(1);
 const adminPage=await admin.newPage();await adminPage.goto(base+'/admin/marketplace');const card=adminPage.locator('#main-content article').filter({has:adminPage.getByRole('heading',{name:business+' · pending_review',exact:true})});await card.getByText('uploaded, needs your decision',{exact:false}).waitFor();await adminPage.close();
 for(const doc of (await backend.db.query<{id:string}>('select id from public.supplier_documents where supplier_id=$1',[supplier])).rows)await action({action:'document',id:doc.id,state:'approved'});
 await action({action:'account',supplier_id:supplier,state:'approved'});
 expect((await backend.db.query<{active:boolean}>('select active from public.suppliers where id=$1',[supplier])).rows[0].active).toBe(true);expect(backend.emails.at(-1)).toContain(label('approved your account','واعتماد حسابك'));
 await page.goto(base+'/supplier/portal?lang='+language);expect(page.url()).toContain('/supplier/portal');await context.close();
},180000);
