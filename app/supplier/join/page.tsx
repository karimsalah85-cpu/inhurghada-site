import {AccessScreen} from '@/lib/supplier-data/screens';
export default function Page(props:{searchParams:Promise<{lang?:string}>}){return AccessScreen({...props,join:true});}
export const dynamic='force-dynamic';
export const metadata={title:'Join supplier team',robots:{index:false,follow:false}};
