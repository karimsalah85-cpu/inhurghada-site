import {expect,it,vi} from 'vitest';
vi.mock('next/navigation',()=>({notFound:()=>{throw Error('NOT_FOUND');}}));
import {GET} from '@/app/supplier/[token]/route';
import LegacyScreen from '@/app/supplier/request/page';
import {POST} from '@/app/api/supplier-requests/respond/route';
import {loadSupplierShare} from '@/lib/supplier-data/legacy';
it('permanently retires capability-only supplier links and their reply endpoint',async()=>{
 expect((await GET()).status).toBe(404);expect((await POST()).status).toBe(404);
 expect(await loadSupplierShare('ss1_'+'a'.repeat(43))).toBeNull();await expect(LegacyScreen()).rejects.toThrow('NOT_FOUND');
});
