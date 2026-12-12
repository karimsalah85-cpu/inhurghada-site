import 'server-only';
import {NextResponse} from 'next/server';
/** Capability-only legacy sharing is permanently retired in the authenticated portal. */
export async function GET(){return new NextResponse('Not found',{status:404,headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex'}});}
