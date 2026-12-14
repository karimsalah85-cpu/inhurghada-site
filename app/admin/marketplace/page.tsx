import MarketplaceWorkerSetup from '@/components/admin/MarketplaceWorkerSetup';
import {isAdminOwner} from '@/lib/admin-auth';
import PartnerApplications,{type PartnerApplication} from '@/components/admin/PartnerApplications';
import {notFound} from 'next/navigation';
import AdminPageFrame from '@/components/admin/AdminPageFrame';
import MarketplaceAdmin,{type MarketplaceAdminData,type SupplierDuplicate} from '@/components/admin/Marketplace';
import {requireAdminPage} from '@/lib/admin-page-auth';
import {marketplaceEnabled} from '@/lib/marketplace';
export const dynamic='force-dynamic';
export default async function Page(){
 const {supabase,user}=await requireAdminPage();
 const {data:applications}=await supabase.rpc('marketplace_partner_applications');
 const applicationQueue=Array.isArray(applications)?<PartnerApplications applications={applications as PartnerApplication[]}/>:null;
 const workerSetup=await isAdminOwner(supabase,user)?<MarketplaceWorkerSetup/>:null;
 if(!await marketplaceEnabled())return <AdminPageFrame title="Supplier marketplace" eyebrow="Partners" description="The marketplace is disabled. Complete migration review and an approved pilot before enabling supplier access."><div className="space-y-6"><p>No supplier access is enabled.</p>{workerSetup}{applicationQueue}</div></AdminPageFrame>;
 const {data,error}=await supabase.rpc('marketplace_admin_data');if(error||!data)notFound();
 const {data:duplicates}=await supabase.rpc('marketplace_possible_duplicates');
 return <AdminPageFrame title="Supplier marketplace" eyebrow="Partners" description="Review suppliers, documents, capacity, trip revisions and operational holds."><div className="space-y-6">{workerSetup}{applicationQueue}<MarketplaceAdmin initial={data as MarketplaceAdminData} duplicates={Array.isArray(duplicates)?duplicates as SupplierDuplicate[]:[]}/></div></AdminPageFrame>;
}
