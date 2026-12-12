import {expect,it} from 'vitest';
import {POST} from '@/app/api/supplier-requests/respond/route';
it('does not accept legacy supplier replies after the authenticated portal replaces them',async()=>{
 const response=await POST();expect(response.status).toBe(404);expect(response.headers.get('cache-control')).toBe('private, no-store');
});
