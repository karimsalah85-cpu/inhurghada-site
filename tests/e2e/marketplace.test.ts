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
const base='http://localhost:18791';let output='';
beforeAll(async()=>{
 backend=await marketplaceTestServer();
 await backend.db.exec('grant all on all tables in schema public to service_role;grant all on all sequences in schema public to service_role;grant select,insert,update on public.admin_profiles,public.content_items,public.tour_availability,public.site_settings to authenticated');
 const env:NodeJS.ProcessEnv={PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:process.env.TMPDIR,NODE_ENV:'production',NEXT_PUBLIC_SUPABASE_URL:'https://synthetic.supabase.co',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'synthetic-e2e-anon',SUPABASE_SERVICE_ROLE_KEY:'synthetic-e2e-service',RESEND_API_KEY:'synthetic-e2e-resend',MARKETPLACE_E2E_ORIGIN:backend.origin,NODE_OPTIONS:'--import '+resolve('tests/e2e/marketplace-transport.mjs')};
 app=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-p','18791'],{cwd:process.cwd(),env,stdio:['ignore','pipe','pipe']});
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
 const [verified]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/supplier/auth')),page.getByRole('button',{name:label('Verify & continue','تحقق وتابع'),exact:true}).click()]);expect(verified.status(),await verified.text()+backend.failures.join('\n')).toBe(200);await page.waitForURL('**/supplier/portal**');
 const returning=await browser.newContext({viewport:{width:375,height:812}}),signIn=await returning.newPage();await signIn.goto(base+'/supplier/login'+(ar?'?lang=ar':''));
 const codesBefore=backend.emails.length;await signIn.getByLabel(label('Email','البريد الإلكتروني'),{exact:true}).fill(`browser-${language}@example.test`);await signIn.getByRole('button',{name:label('Send verification code','إرسال رمز التحقق'),exact:true}).click();
 await signIn.getByLabel(label('Verification code','رمز التحقق'),{exact:true}).waitFor();expect(backend.emails).toHaveLength(codesBefore+1);const signInCode=backend.emails.at(-1)?.match(/sign-in code: (\d{6,8})/)?.[1];expect(signInCode).toBeTruthy();
 await signIn.getByLabel(label('Verification code','رمز التحقق'),{exact:true}).fill(signInCode!);await signIn.getByRole('button',{name:label('Verify & continue','تحقق وتابع'),exact:true}).click();await signIn.waitForURL('**/supplier/portal**');await returning.close();
 await page.getByRole('link',{name:label('Business, documents & trips','الشركة والمستندات والرحلات'),exact:true}).click();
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

for(const language of ['en','ar'] as const)it(`public footer to reviewed partner invitation (${language})`,async()=>{
 const ar=language==='ar',label=(en:string,arabic:string)=>ar?arabic:en;const context=await browser.newContext({viewport:{width:390,height:844}});const page=await context.newPage();
 await page.goto(base+(ar?'/ar':'/'));await page.waitForLoadState('networkidle');const reject=page.getByRole('button',{name:publicInterfaceCopy[language].reject,exact:true});if(await reject.isVisible())await reject.click();
 await page.locator('footer').getByRole('link',{name:label('Become a partner','كن شريكاً معنا'),exact:true}).click();await page.waitForURL('**/become-a-partner');
 const main=page.locator('#main-content');await main.getByLabel(label('Business name','اسم الشركة'),{exact:true}).fill('Synthetic public partner '+language);await main.getByLabel(label('Your name','اسمك'),{exact:true}).fill('Synthetic applicant');await main.getByLabel(label('Business email','البريد الإلكتروني للعمل'),{exact:true}).fill(`public-partner-${language}@example.test`);await main.getByLabel(label('Phone / WhatsApp with country code','الهاتف أو واتساب مع رمز الدولة'),{exact:true}).fill('+12025550123');await main.getByLabel(label('Where do you operate?','أين تقدم خدماتك؟'),{exact:true}).fill('Synthetic harbour');
 await main.locator('input[name="consent"]').check();for(const width of [320,390]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}await main.locator('h1').click();await page.screenshot({path:`output/playwright/partner-application-${language}-390.png`,fullPage:true});
 const [submitted]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/partner-applications')),main.getByRole('button',{name:label('Apply to become a partner','تقديم طلب الشراكة'),exact:true}).click()]);expect(submitted.status(),submitted.status()===200?'OK':await submitted.text()).toBe(200);await main.getByRole('heading',{name:label('Application received','تم استلام الطلب'),exact:true}).waitFor();
 console.log('PARTNER E2E',language,'received');
 const application=(await backend.db.query<{id:string}>('select id from public.partner_applications where email=$1',[`public-partner-${language}@example.test`])).rows[0];expect(application).toBeTruthy();
 console.log('PARTNER E2E',language,'stored');const adminPage=await admin.newPage();console.log('PARTNER E2E',language,'admin page created');await adminPage.goto(base+'/admin/marketplace');await adminPage.waitForLoadState('networkidle');const adminReject=adminPage.getByRole('button',{name:publicInterfaceCopy.en.reject,exact:true});if(await adminReject.isVisible())await adminReject.click();
 const card=adminPage.locator('#main-content article').filter({has:adminPage.getByRole('heading',{name:'Synthetic public partner '+language+' · pending',exact:true})});await Promise.all([adminPage.waitForEvent('load'),card.getByRole('button',{name:'Approve & prepare supplier account',exact:true}).click()]);
 const approved=adminPage.locator('#main-content article').filter({has:adminPage.getByRole('heading',{name:'Synthetic public partner '+language+' · approved',exact:true})});await approved.getByRole('button',{name:'Create onboarding link for this applicant',exact:true}).click();await adminPage.getByRole('complementary',{name:'Supplier onboarding link',exact:true}).waitFor();
 expect((await backend.db.query('select * from public.supplier_invitations where recipient=$1',[`public-partner-${language}@example.test`])).rows).toHaveLength(1);expect((await backend.db.query('select * from auth.users where email=$1',[`public-partner-${language}@example.test`])).rows).toHaveLength(0);await context.close();await adminPage.close();
},120000);
