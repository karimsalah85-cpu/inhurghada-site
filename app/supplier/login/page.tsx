import {AccessScreen} from '@/lib/supplier-data/screens';
export default function Page(props:{searchParams:Promise<{lang?:string}>}){return AccessScreen(props);}
export const dynamic='force-dynamic';
export const metadata={title:'Supplier sign in',robots:{index:false,follow:false}};
