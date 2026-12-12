import {notFound} from 'next/navigation';
import AdminPageFrame from '@/components/admin/AdminPageFrame';
import MarketplaceAdmin,{type MarketplaceAdminData} from '@/components/admin/Marketplace';
import {requireAdminPage} from '@/lib/admin-page-auth';
import {marketplaceEnabled} from '@/lib/marketplace';
export const dynamic='force-dynamic';
export default async function Page(){
 const {supabase}=await requireAdminPage();
 if(!await marketplaceEnabled())return <AdminPageFrame title="Supplier marketplace" eyebrow="Partners" description="The marketplace is disabled. Complete migration review and an approved pilot before enabling supplier access."><p>No supplier access is enabled.</p></AdminPageFrame>;
 const {data,error}=await supabase.rpc('marketplace_admin_data');if(error||!data)notFound();
 return <AdminPageFrame title="Supplier marketplace" eyebrow="Partners" description="Review suppliers, documents, capacity, trip revisions and operational holds."><MarketplaceAdmin initial={data as MarketplaceAdminData}/></AdminPageFrame>;
}
