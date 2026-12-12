import type {Metadata} from 'next';
import PartnerPage from '@/components/pages/PartnerPage';
export const metadata:Metadata={title:'Become a partner | Daily Red Sea',description:'Apply to work with Daily Red Sea as a boat, transfer, diving or activity provider. Our team reviews every partnership application.',alternates:{canonical:'/become-a-partner',languages:{en:'/become-a-partner',ar:'/ar/become-a-partner','x-default':'/become-a-partner'}}};
export default function Page(){return <PartnerPage/>;}
