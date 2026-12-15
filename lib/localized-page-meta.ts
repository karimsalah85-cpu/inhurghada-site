import type { Locale } from "@/lib/i18n";

/**
 * Search titles and descriptions for the translated hub pages. Each page needs its
 * own copy: sharing one site description made Google treat them as duplicates.
 * Titles stay under 58 characters and descriptions between 90 and 155 (see lib/seo.ts).
 */
type Meta = { title: string; description: string };
type TranslatedLocale = Exclude<Locale, "en">;

const destinationNames: Record<Locale, Record<string, string>> = {
  en: { hurghada: "Hurghada", "marsa-alam": "Marsa Alam", "el-gouna": "El Gouna", jeddah: "Jeddah" },
  ar: { hurghada: "الغردقة", "marsa-alam": "مرسى علم", "el-gouna": "الجونة", jeddah: "جدة" },
  de: { hurghada: "Hurghada", "marsa-alam": "Marsa Alam", "el-gouna": "El Gouna", jeddah: "Dschidda" },
  ru: { hurghada: "Хургада", "marsa-alam": "Марса-Алам", "el-gouna": "Эль-Гуна", jeddah: "Джидда" },
  pl: { hurghada: "Hurghada", "marsa-alam": "Marsa Alam", "el-gouna": "El Gouna", jeddah: "Dżudda" },
  zh: { hurghada: "赫尔格达", "marsa-alam": "马尔萨阿拉姆", "el-gouna": "埃尔古纳", jeddah: "吉达" },
  it: { hurghada: "Hurghada", "marsa-alam": "Marsa Alam", "el-gouna": "El Gouna", jeddah: "Gedda" },
};

export function localizedDestinationName(slug: string, locale: Locale, fallback = "Hurghada") {
  return destinationNames[locale][slug] || fallback;
}

const hubMeta: Record<TranslatedLocale, Record<"tours" | "blog" | "faq", Meta>> = {
  ar: {
    tours: { title: "رحلات الغردقة والبحر الأحمر: الأسعار والحجز", description: "قارن كل رحلات البحر الأحمر حسب الوجهة والنشاط والمدة والسعر: جزر وسنوركلينج وغوص وسفاري، مع تفاصيل الاستلام والدفع نقدًا عند الوصول." },
    blog: { title: "دليل السفر إلى الغردقة ونصائح محلية", description: "أدلة عملية قبل السفر إلى الغردقة: التأشيرة وأفضل أماكن السنوركلينج وسفاري الصحراء ورحلة الأقصر، بقلم فريق محلي يعرف البحر الأحمر." },
    faq: { title: "أسئلة شائعة عن حجز الرحلات والتنقلات", description: "إجابات واضحة عن الحجز والدفع والاستلام من الفندق وتعديل الموعد والإلغاء وجواز السفر ومشاركة الأطفال في رحلات ديلي رد سي." },
  },
  de: {
    tours: { title: "Alle Ausflüge in Hurghada & am Roten Meer", description: "Vergleiche alle Ausflüge am Roten Meer nach Reiseziel, Aktivität, Dauer und Preis: Inseln, Schnorcheln, Tauchen und Safari mit klaren Abholdetails." },
    blog: { title: "Hurghada Reiseführer & Insidertipps", description: "Praktische Ratgeber für deinen Hurghada-Urlaub: Visum, beste Schnorcheltouren, Wüstensafari und Tagesausflug nach Luxor, geschrieben vom lokalen Team." },
    faq: { title: "FAQ: Ausflüge und Transfers in Hurghada", description: "Antworten zu Buchung, Bezahlung, Hotelabholung, Umbuchung, Stornierung, Reisepass und Kindern bei Ausflügen und Transfers mit Daily Red Sea." },
  },
  ru: {
    tours: { title: "Все экскурсии в Хургаде и на Красном море", description: "Сравните экскурсии на Красном море по направлению, длительности и цене: острова, сноркелинг, дайвинг и сафари с понятными условиями трансфера." },
    blog: { title: "Путеводитель по Хургаде и советы местных", description: "Полезные статьи перед поездкой в Хургаду: виза, лучший сноркелинг, сафари в пустыне и однодневная поездка в Луксор от местной команды." },
    faq: { title: "Вопросы об экскурсиях и трансферах в Хургаде", description: "Ответы о бронировании, оплате, трансфере из отеля, переносе даты, отмене, паспорте и участии детей в экскурсиях Daily Red Sea." },
  },
  pl: {
    tours: { title: "Wycieczki w Hurghadzie i nad Morzem Czerwonym", description: "Porównaj wycieczki nad Morzem Czerwonym według miejsca, atrakcji, czasu i ceny: wyspy, snorkeling, nurkowanie i safari z jasnymi zasadami odbioru." },
    blog: { title: "Hurghada: poradnik i lokalne wskazówki", description: "Praktyczne poradniki przed wyjazdem do Hurghady: wiza, najlepszy snorkeling, safari na pustyni i wycieczka do Luksoru, od lokalnego zespołu." },
    faq: { title: "FAQ: wycieczki i transfery w Hurghadzie", description: "Odpowiedzi o rezerwacji, płatności, odbiorze z hotelu, zmianie terminu, anulowaniu, paszporcie i udziale dzieci w wycieczkach Daily Red Sea." },
  },
  zh: {
    tours: { title: "赫尔格达与红海全部行程：价格对比与在线预订", description: "按目的地、活动、时长和价格比较全部红海行程：海岛一日游、浮潜、水肺潜水、沙漠探险与卢克索文化之旅。每个行程均列明费用包含项目、酒店接送安排和集合时间，可在线提交预订并于抵达时支付现金，本地团队通过 WhatsApp 协助。" },
    blog: { title: "赫尔格达旅行指南：签证、浮潜与本地贴士", description: "出发前往赫尔格达之前的实用指南：埃及签证办理、适合新手的浮潜行程、沙漠探险如何选择，以及卢克索一日游的真实安排。内容由常驻红海的本地团队撰写，帮助您合理规划时间和预算，避开常见误区，轻松安排每一天的行程。" },
    faq: { title: "赫尔格达旅游与接送服务常见问题解答", description: "关于 Daily Red Sea 行程与私人接送的常见问题：如何在线预订、何时付款、酒店接送时间如何确认、能否更改日期或取消、是否需要携带护照，以及儿童和婴儿参加行程的年龄与价格规则。每个问题都提供简明清楚的解答，方便您放心预订。" },
  },
  it: {
    tours: { title: "Tutte le escursioni a Hurghada e sul Mar Rosso", description: "Confronta le escursioni sul Mar Rosso per destinazione, attività, durata e prezzo: isole, snorkeling, immersioni e safari con prelievo indicato." },
    blog: { title: "Guida di viaggio a Hurghada e consigli locali", description: "Guide pratiche prima di partire per Hurghada: visto, snorkeling per principianti, safari nel deserto e gita a Luxor, scritte dal nostro team locale." },
    faq: { title: "FAQ: escursioni e transfer a Hurghada", description: "Risposte su prenotazione, pagamento, prelievo in hotel, cambi di data, cancellazione, passaporto e bambini per le escursioni Daily Red Sea." },
  },
};

export function localizedHubMeta(kind: string, locale: Locale): Meta | undefined {
  if (locale === "en") return undefined;
  return hubMeta[locale][kind as "tours" | "blog" | "faq"];
}

/** Description of a translated category hub, e.g. /de/hurghada/diving-snorkeling. */
export function localizedCategoryDescription(category: string, destination: string, locale: Locale) {
  const templates: Record<Locale, string> = {
    en: `Compare ${category} in ${destination} with clear prices, schedules, meeting details and local booking support.`,
    ar: `قارن ${category} في ${destination}: أسعار واضحة ومواعيد ومدة كل رحلة وتفاصيل الاستلام أو نقطة التجمع، مع دعم محلي مباشر للحجز.`,
    de: `${category} in ${destination} vergleichen: klare Preise, Abfahrtszeiten, Treffpunkt oder Hotelabholung und lokale Betreuung bei der Buchung.`,
    ru: `${category}: ${destination}. Сравните цены, расписание, длительность и место встречи и забронируйте с поддержкой местной команды.`,
    pl: `${category}: ${destination}. Porównaj ceny, godziny, czas trwania i miejsce odbioru oraz zarezerwuj z pomocą lokalnego zespołu.`,
    zh: `比较${destination}的${category}：清晰列出价格、出发时间、行程时长以及酒店接送或集合地点，帮助您按预算和兴趣挑选合适的体验。可在线提交预订，由 Daily Red Sea 本地团队通过 WhatsApp 确认名额与细节。`,
    it: `Confronta ${category.toLowerCase()} a ${destination} con prezzi chiari, orari, dettagli sul punto d'incontro e assistenza locale per la prenotazione.`,
  };
  return templates[locale];
}

/** Title and description of a free destination guide, unique per destination. */
export function destinationGuideMeta(slug: string, locale: Locale, fallbackName?: string): Meta {
  const name = localizedDestinationName(slug, locale, fallbackName);
  return {
    en: { title: `Free ${name} travel guide: tips and day plan`, description: `Free local tips for ${name}: places to explore on your own, what to check before paying, and a simple morning-to-evening day plan.` },
    ar: { title: `دليل ${name} المجاني: نصائح وخطة يوم كامل`, description: `نصائح محلية مجانية عن ${name}: أماكن تستكشفها بنفسك، وما يجب التأكد منه قبل الدفع، وخطة يوم بسيطة من الصباح حتى المساء.` },
    de: { title: `${name} Reiseführer: Gratis-Tipps & Tagesplan`, description: `Kostenlose Tipps für ${name}: Orte zum Entdecken auf eigene Faust, was du vor dem Bezahlen prüfen solltest, und ein einfacher Plan für den ganzen Tag.` },
    ru: { title: `${name}: бесплатный гид и план на день`, description: `${name}: бесплатные советы местных, места для самостоятельных прогулок, что уточнить перед оплатой и простой план на день с утра до вечера.` },
    pl: { title: `${name}: darmowy przewodnik i plan dnia`, description: `${name}: bezpłatne lokalne porady, miejsca do samodzielnego zwiedzania, co sprawdzić przed zapłatą i prosty plan dnia od rana do wieczora.` },
    zh: { title: `${name}免费旅行指南：实用贴士与一日行程`, description: `${name}免费本地旅行贴士：适合自行探索的地点、付款前需要确认的事项、交通与费用注意事项，以及从早到晚的简单一日行程安排。内容由 Daily Red Sea 本地团队整理，帮助您在没有报团的日子里也能轻松安排时间、了解当地情况。` },
    it: { title: `${name}: guida gratuita e programma di un giorno`, description: `Consigli locali gratuiti per ${name}: luoghi da esplorare da soli, cosa verificare prima di pagare e un semplice programma dalla mattina alla sera.` },
  }[locale];
}
