/** Direct signed private upload avoids the hosting request body limit. Server rechecks bytes. */
export async function uploadSupplierFile(file:File,metadata:Record<string,unknown>,csrf:string){
 if(!file.size||file.size>10485760)throw Error('Maximum file size is 10 MB.');
 const post=async(body:Record<string,unknown>)=>{const response=await fetch('/api/supplier/uploads',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,csrf})});const result=await response.json();if(!response.ok)throw Error(result.error||'Upload failed');return result;};
 const intent=await post({action:'prepare',...metadata,mime:file.type,size:file.size});
 const response=await fetch(intent.url,{method:'PUT',headers:{'Content-Type':file.type,'x-upsert':'false'},body:file});if(!response.ok)throw Error('Upload failed. Please try again.');
 await post({action:'complete',id:intent.id});
}
