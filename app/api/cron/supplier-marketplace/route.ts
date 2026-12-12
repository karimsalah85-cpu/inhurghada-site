import {NextRequest,NextResponse} from 'next/server';
import {deliverMarketplaceNotifications} from '@/lib/marketplace-notifications';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export async function POST(request:NextRequest){
 const secret=process.env.CRON_SECRET;if(!secret||request.headers.get('authorization')!==`Bearer ${secret}`)return NextResponse.json({error:'Unauthorized'},{status:401});
 try{const result=await deliverMarketplaceNotifications();return NextResponse.json(result,{status:result.failed?503:200});}
 catch{return NextResponse.json({error:'Marketplace worker failed'},{status:503});}
}
