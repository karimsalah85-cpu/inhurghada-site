// Synthetic E2E transport only. Never imported by application code or CI deployment.
if (process.env.MARKETPLACE_E2E_ORIGIN?.startsWith('http://127.0.0.1:') && process.env.SUPABASE_SERVICE_ROLE_KEY === 'synthetic-e2e-service') {
 const original=globalThis.fetch;
 globalThis.fetch=async(input,init)=>{
  const url=typeof input==='string'?input:input instanceof URL?input.href:input.url;
  if(url.startsWith('https://synthetic.supabase.co/'))return original(new URL(url.slice('https://synthetic.supabase.co'.length),process.env.MARKETPLACE_E2E_ORIGIN),init);
  if(url.startsWith('https://api.resend.com/'))return original(process.env.MARKETPLACE_E2E_ORIGIN+'/synthetic-email',init);
  if(!url.startsWith('http://127.0.0.1:')&&!url.startsWith('http://localhost:'))throw Error('External network blocked by the synthetic E2E transport');
  return original(input,init);
 };
}
