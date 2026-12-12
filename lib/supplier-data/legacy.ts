import 'server-only';
import type {SupplierBookingView} from '@/lib/supplier-booking-view';
export type SupplierShare={id:string;status:string;updated_at:string;details:SupplierBookingView};
/** Legacy tokens grant no access. All supplier data now requires membership and a user session. */
export async function loadSupplierShare(_token?:string):Promise<SupplierShare|null>{void _token;return null;}
