import {describe,expect,it} from 'vitest';
import {tripSlug} from '@/components/supplier/TripsSection';

const valid=/^[a-z0-9-]{3,120}$/;
describe('tripSlug',()=>{
 it('builds the trip address from an English title',()=>{expect(tripSlug('Giftun Island Snorkeling Trip!','a1b2c3')).toBe('giftun-island-snorkeling-trip-a1b2c3');});
 it('drops accents',()=>{expect(tripSlug('Café crème cruise','x1')).toBe('cafe-creme-cruise-x1');});
 it('falls back for Arabic-only titles',()=>{expect(tripSlug('رحلة الجفتون','abc123')).toBe('trip-abc123');});
 it('always matches the database rule',()=>{for(const title of ['','a','x'.repeat(300),'--Hi--'])expect(tripSlug(title,'abc123')).toMatch(valid);});
});
