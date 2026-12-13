import 'server-only';
import {cookies} from 'next/headers';
import {notFound,redirect} from 'next/navigation';
import SupplierPortal from '@/components/supplier/Portal';
import {supplierSession,supplierPortal,supplierOwnerData} from './session';
import SupplierAccountEditor from '@/components/supplier/AccountEditor';
import SupplierAccess from '@/components/supplier/Access';
export async function PortalScreen({searchParams}:{searchParams:Promise<{supplier?:string;lang?:string}>}){
 const params=await searchParams;const session=await supplierSession();if(!session)redirect('/supplier/login');
 const id=params.supplier??session.accounts[0].supplier_id;
 // Until approval there are no bookings to show: take owners straight to their setup steps.
 const account=session.accounts.find(a=>a.supplier_id===id);if(!session.support&&account?.role==='owner'&&account.state!=='approved')redirect(`/supplier/account?supplier=${id}&lang=${params.lang==='ar'?'ar':'en'}`);
 const data=await supplierPortal(id);if(!data)notFound();
 return <SupplierPortal support={session.support} {...data} accounts={session.accounts} arabic={params.lang==='ar'} csrf={(await cookies()).get('drs_supplier_csrf')?.value||''}/>;
}
export async function AccountScreen({searchParams}:{searchParams:Promise<{supplier?:string;lang?:string}>}){
 const params=await searchParams;const session=await supplierSession();if(!session)redirect('/supplier/login');
 const id=params.supplier??session.accounts[0].supplier_id;const data=await supplierOwnerData(id);if(!data)notFound();
 return <SupplierAccountEditor support={session.support} supportLabel={session.accounts.find(a=>a.supplier_id===id)?.business_name||id} data={data} currentUserId={session.user.id} supplierId={id} arabic={params.lang==='ar'} csrf={(await cookies()).get('drs_supplier_csrf')?.value||''}/>;
}
export async function AccessScreen({searchParams,join=false}:{searchParams:Promise<{lang?:string}>;join?:boolean}){
 const params=await searchParams;return <SupplierAccess join={join} arabic={params.lang==='ar'} csrf={(await cookies()).get('drs_supplier_csrf')?.value||''}/>;
}
