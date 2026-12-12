'use client';
import {useState} from 'react';
export default function MarketplaceWorkerSetup(){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 return <section className="space-y-3 rounded-xl border border-teal-300 bg-teal-50 p-4">
 <h2 className="text-xl font-bold">Notification worker setup</h2>
 <p>Configure the five-minute worker securely from this production server. The cron secret is stored encrypted in the project’s Vault and is never displayed. This does not enable supplier access.</p>
 <button disabled={busy} className="min-h-11 rounded-lg bg-teal-800 px-4 py-3 text-white disabled:opacity-50" onClick={async()=>{setBusy(true);setMessage('');try{const response=await fetch('/api/admin/marketplace/worker',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'configure'})});const result=await response.json();if(!response.ok)throw Error(result.error||'Worker setup failed');setMessage('Worker configured securely. Supplier access remains controlled by the approved rollout setting.');}catch(error){setMessage(error instanceof Error?error.message:'Worker setup failed');}finally{setBusy(false);}}}>{busy?'Configuring…':'Configure secure notification worker'}</button>
 {message&&<p role="status">{message}</p>}
 </section>;
}
