import {expect,it} from 'vitest';
import sitemap from '@/app/sitemap';
import {generateMetadata} from '@/app/[locale]/[[...path]]/page';
const site='https://dailyredsea.com';
it('lists only the English and Arabic partner pages in the sitemap',async()=>{
 const urls=(await sitemap()).map(entry=>entry.url).filter(url=>url.endsWith('/become-a-partner'));
 expect(urls.sort()).toEqual([`${site}/ar/become-a-partner`,`${site}/become-a-partner`]);
});
it('points untranslated locales at the English page and advertises only real translations',async()=>{
 const alternates=async(locale:string)=>(await generateMetadata({params:Promise.resolve({locale,path:['become-a-partner']})})).alternates;
 const languages={en:'/become-a-partner',ar:'/ar/become-a-partner','x-default':'/become-a-partner'};
 expect(await alternates('ar')).toEqual({canonical:'/ar/become-a-partner',languages});
 expect(await alternates('de')).toEqual({canonical:'/become-a-partner',languages});
});
