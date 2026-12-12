import {NextResponse} from 'next/server';
export async function POST(){return new NextResponse('Not found',{status:404,headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex'}});}
