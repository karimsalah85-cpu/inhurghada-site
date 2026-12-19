import { TourPricingProvider } from "@/components/tours/TourPricingContext";
import { Suspense } from "react";
import BookingForm from "@/components/booking/BookingForm";
import { giftAdultPrice, giftEligible } from "@/lib/gift-vouchers";
import TourDetails from "@/components/tours/TourDetails";
import type { Tour } from "@/data/tours";
import Link from "next/link";
import { tours } from "@/data/tours";
import { absoluteUrl, siteName } from "@/lib/seo";
import TourViewTracker from "@/components/analytics/TourViewTracker";
import TourBookingBar from "@/components/tours/TourBookingBar";
import TransferBookingForm from "@/components/booking/TransferBookingForm";
import AirportTransferForm from "@/components/booking/AirportTransferForm";
import { localePath, type Locale } from "@/lib/i18n";
import { localizeTour } from "@/lib/tour-localization";
import { getDestination } from "@/lib/destinations";
import TourGallery from "@/components/tours/TourGallery";
import { whatsappUrl } from "@/lib/contact";
import { categoryLabels } from "@/lib/tour-categories";
import ShareTripButton from "@/components/share/ShareTripButton";
import { TripReviewsProvider } from "@/components/tours/TripReviewsContext";
import TripRatingBadge from "@/components/tours/TripRatingBadge";
import RelatedExperiences from "@/components/tours/RelatedExperiences";
import { bookingSalesCopy } from "@/lib/booking-sales-copy";

export default function TourPageShell({ tour, locale = "en", relatedTourCandidates = tours }: { tour: Tour; locale?: Locale; relatedTourCandidates?: Tour[] }) {
  const de = locale === "de";
  const ru = locale === "ru";
  const ar = locale === "ar";
  const zh = locale === "zh";
  const pl = locale === "pl";
  const it = locale === "it";
  const ui = {
    en: { experience: "experience", reviews: "customer reviews", reserve: "Book direct with local support", pickup: "See the price before you send your request. We confirm pickup details and help with changes on WhatsApp.", reviewEyebrow: "Customer reviews", reviewTitle: "Already travelled with us?", reviewText: "Share a review of your trip to help future guests choose their experience.", reviewCta: "Review this trip", before: "Before you book", faq: "Frequently asked questions", more: "More to explore", related: "Related experiences", relatedText: "Find another Red Sea excursion, diving day, desert safari, or private transfer that fits your plans.", from: "From", all: "Explore all tours" },
    ar: { experience: "تجربة", reviews: "تقييمات العملاء", reserve: "احجز مباشرة مع دعم محلي", pickup: "اطّلع على السعر قبل إرسال طلبك. نؤكد تفاصيل الاستلام ونساعدك في التغييرات عبر واتساب.", reviewEyebrow: "تقييمات العملاء", reviewTitle: "هل سافرت معنا من قبل؟", reviewText: "شارك تقييم رحلتك لمساعدة الضيوف الآخرين في اختيار تجربتهم.", reviewCta: "قيّم هذه الرحلة", before: "قبل الحجز", faq: "الأسئلة الشائعة", more: "اكتشف المزيد", related: "تجارب مشابهة", relatedText: "اختر رحلة أخرى في البحر الأحمر أو يوم غوص أو سفاري صحراوي أو انتقالًا خاصًا يناسب خطتك.", from: "ابتداءً من", all: "استكشف كل الرحلات" },
    de: { experience: "Erlebnis", reviews: "Kundenbewertungen", reserve: "Direkt buchen mit Betreuung vor Ort", pickup: "Sieh den Preis vor deiner Anfrage. Abholung und Änderungen bestätigen wir per WhatsApp.", reviewEyebrow: "Kundenbewertungen", reviewTitle: "Schon mit uns gereist?", reviewText: "Teile deine Bewertung und hilf künftigen Gästen bei der Auswahl.", reviewCta: "Ausflug bewerten", before: "Vor der Buchung", faq: "Häufig gestellte Fragen", more: "Mehr entdecken", related: "Ähnliche Erlebnisse", relatedText: "Finde einen weiteren Ausflug ans Rote Meer, einen Tauchtag, eine Wüstensafari oder einen privaten Transfer.", from: "Ab", all: "Alle Ausflüge entdecken" },
    ru: { experience: "Экскурсия", reviews: "отзывов гостей", reserve: "Бронируйте напрямую с местной поддержкой", pickup: "Цена видна до отправки заявки. Трансфер и изменения подтверждаем через WhatsApp.", reviewEyebrow: "Отзывы клиентов", reviewTitle: "Уже путешествовали с нами?", reviewText: "Оставьте отзыв о поездке и помогите будущим гостям выбрать экскурсию.", reviewCta: "Оценить поездку", before: "Перед бронированием", faq: "Частые вопросы", more: "Больше впечатлений", related: "Похожие экскурсии", relatedText: "Выберите морскую прогулку, дайвинг, сафари в пустыне или частный трансфер.", from: "От", all: "Все экскурсии" },
    pl: { experience: "Atrakcja", reviews: "opinii klientów", reserve: "Rezerwuj bezpośrednio z lokalnym wsparciem", pickup: "Cenę widzisz przed wysłaniem zgłoszenia. Odbiór i zmiany potwierdzamy przez WhatsApp.", reviewEyebrow: "Opinie klientów", reviewTitle: "Podróżowaliście już z nami?", reviewText: "Podziel się opinią z wycieczki i pomóż przyszłym gościom wybrać atrakcję.", reviewCta: "Oceń wycieczkę", before: "Przed rezerwacją", faq: "Najczęstsze pytania", more: "Odkryj więcej", related: "Podobne atrakcje", relatedText: "Znajdź inny rejs po Morzu Czerwonym, dzień nurkowania, safari lub prywatny transfer.", from: "Od", all: "Zobacz wszystkie wycieczki" },
    zh: { experience: "体验", reviews: "条客户评价", reserve: "直接预订，享受本地支持", pickup: "提交请求前即可查看价格。我们会通过 WhatsApp 确认接送并协助处理变更。", reviewEyebrow: "客户评价", reviewTitle: "已经和我们一起旅行过？", reviewText: "分享您的行程评价，帮助其他客人选择合适的体验。", reviewCta: "评价此行程", before: "预订须知", faq: "常见问题", more: "探索更多", related: "相关体验", relatedText: "寻找适合您的其他红海行程、潜水日、沙漠探险或私人接送。", from: "起价", all: "探索所有行程" },
    it: { experience: "esperienza", reviews: "recensioni dei clienti", reserve: "Prenota direttamente con assistenza locale", pickup: "Vedi il prezzo prima di inviare la richiesta. Confermiamo i dettagli del prelievo e ti aiutiamo con le modifiche su WhatsApp.", reviewEyebrow: "Recensioni dei clienti", reviewTitle: "Hai già viaggiato con noi?", reviewText: "Lascia una recensione della tua escursione per aiutare i futuri ospiti a scegliere.", reviewCta: "Recensisci questa escursione", before: "Prima di prenotare", faq: "Domande frequenti", more: "Altro da scoprire", related: "Esperienze simili", relatedText: "Trova un'altra escursione sul Mar Rosso, una giornata di immersioni, un safari nel deserto o un transfer privato adatto ai tuoi programmi.", from: "Da", all: "Scopri tutte le escursioni" },
  }[locale];
  const pausedCopy = {
    en: ["Temporarily unavailable", "Bookings are paused", "We are not accepting new bookings for this trip right now. Existing bookings are unaffected."],
    de: ["Vorübergehend nicht verfügbar", "Buchungen sind pausiert", "Für diesen Ausflug nehmen wir derzeit keine neuen Buchungen an. Bestehende Buchungen bleiben gültig."],
    ru: ["Временно недоступно", "Бронирование приостановлено", "Сейчас мы не принимаем новые бронирования на эту экскурсию. Существующие бронирования остаются в силе."],
    ar: ["غير متاح مؤقتاً", "الحجوزات متوقفة مؤقتاً", "لا نقبل حجوزات جديدة لهذه الرحلة حالياً. الحجوزات الحالية لا تتأثر."],
    pl: ["Tymczasowo niedostępne", "Rezerwacje są wstrzymane", "Obecnie nie przyjmujemy nowych rezerwacji na tę wycieczkę. Istniejące rezerwacje pozostają ważne."],
    zh: ["暂时不可预订", "预订已暂停", "该行程目前不接受新预订，现有预订不受影响。"],
    it: ["Temporaneamente non disponibile", "Prenotazioni sospese", "Al momento non accettiamo nuove prenotazioni per questa escursione. Le prenotazioni esistenti restano valide."],
  }[locale];
  const destination = getDestination(tour.destinationSlug);
  const meetingPointCopy = locale === "ar" ? `التجمع في ${tour.departureMarina || "نقطة التجمع الموضحة"}. لا يلزم عنوان فندق.` : it ? `Ritrovo presso ${tour.departureMarina || "il punto d'incontro indicato"}. Non serve l'indirizzo dell'hotel.` : `Meet at ${tour.departureMarina || "the listed meeting point"}. No hotel address is required.`;
  const weatherCopy = locale === "ar" ? "قد تتغير الرحلة بسبب الطقس أو حالة البحر. إذا ألغى المشغل الرحلة، سنساعدك في إعادة الحجز أو الإلغاء وفق السياسة المعروضة." : it ? "Meteo o condizioni del mare possono modificare l'escursione. Se l'operatore annulla, ti aiutiamo a riprenotare o a cancellare secondo le condizioni indicate." : "Weather or sea conditions may change the trip. If the operator cancels, we will help with rebooking or cancellation under the displayed policy.";
  const homeHref = localePath(locale);
  const toursHref = `${localePath(locale, "/tours")}?destination=${tour.destinationSlug || "hurghada"}`;
  const destinationHref = localePath(locale, `/destinations/${tour.destinationSlug}`);
  const isOrangeBay = tour.slug === "orange-bay";
  const islandTripsHref = localePath(locale, "/hurghada/island-trips");
  const islandTripsLabel = categoryLabels[locale]["island-trips"];
  const reviewCount = Number(tour.reviews);
  const transferService = tour.slug === "hurghada-airport-transfer" ? "airport" : tour.slug === "senzo-transfer" ? "senzo" : null;
  // Only show galleries curated for this exact product. Category fallbacks can
  // misrepresent the actual boat, destination, vehicle, or activity.
  const galleryImages = tour.galleryImages ?? [];
  const fallbackFaqs = de ? [
    { question: "Ist die Abholung vom Hotel inklusive?", answer: "Die Abholdetails stehen in den Ausflugsinformationen. Die genaue Zeit und den Ort bestätigen wir nach der Buchung per WhatsApp." },
    { question: "Wann bezahle ich?", answer: "Du kannst online reservieren und bei Ankunft bar bezahlen, sofern bei der Buchung keine andere Zahlungsart angezeigt wird." },
    { question: "Was soll ich mitbringen?", answer: "Bringe deine Buchungsnummer, bequeme Kleidung und alle Dinge mit, die im Abschnitt mit den wichtigen Informationen genannt werden." },
  ] : ru ? [
    { question: "Включён ли трансфер из отеля?", answer: "Информация о трансфере указана в описании. Точное время и место мы подтверждаем через WhatsApp после бронирования." },
    { question: "Когда производится оплата?", answer: "Если при бронировании не указан другой способ, вы бронируете онлайн и платите наличными по прибытии." },
    { question: "Что взять с собой?", answer: "Возьмите номер бронирования, удобную одежду и всё, что перечислено в разделе важной информации." },
  ] : ar ? [
    { question: "هل الاستلام من الفندق مشمول؟", answer: "تظهر معلومات الاستلام في تفاصيل الرحلة، ونؤكد الوقت والمكان عبر واتساب بعد الحجز." },
    { question: "متى يتم الدفع؟", answer: "يمكنك الحجز عبر الموقع والدفع نقداً عند الوصول ما لم تظهر طريقة دفع أخرى بوضوح." },
    { question: "ماذا يجب أن أحضر؟", answer: "أحضر رقم الحجز وملابس مريحة وكل ما هو مذكور في قسم المعلومات المهمة." },
  ] : pl ? [
    { question: "Czy odbiór z hotelu jest wliczony?", answer: "Informacje o odbiorze znajdziesz w szczegółach wycieczki. Dokładny czas i miejsce potwierdzimy przez WhatsApp po rezerwacji." },
    { question: "Kiedy płacę?", answer: "Jeśli podczas rezerwacji nie podano inaczej, rezerwujesz online i płacisz gotówką na miejscu." },
    { question: "Co zabrać?", answer: "Zabierz numer rezerwacji, wygodne ubranie i przedmioty wymienione w sekcji ważnych informacji." },
  ] : zh ? [
    { question: "包含酒店接送吗？", answer: "接送信息会显示在行程详情中。预订后，我们会通过 WhatsApp 确认准确时间和地点。" },
    { question: "什么时候付款？", answer: "除非预订页面明确显示其他付款方式，否则您可在线预订并在抵达时支付现金。" },
    { question: "需要携带什么？", answer: "请携带预订编号、舒适衣物，以及重要信息部分所列的物品。" },
  ] : it ? [
    { question: "Il prelievo in hotel è incluso?", answer: "I dettagli del prelievo sono indicati nelle informazioni dell'escursione. Dopo la prenotazione confermiamo orario e luogo esatti via WhatsApp." },
    { question: "Quando si paga?", answer: "Puoi prenotare online e pagare in contanti all'arrivo, a meno che durante la prenotazione non sia indicato chiaramente un altro metodo di pagamento." },
    { question: "Che cosa devo portare?", answer: "Porta il riferimento della prenotazione, abiti comodi e tutto ciò che è elencato nella sezione delle informazioni importanti." },
  ] : [
    { question: de ? "Ist die Abholung vom Hotel inklusive?" : "Is hotel pickup included?", answer: de ? "Die Abholdetails stehen in den Ausflugsinformationen. Die genaue Zeit und den Ort bestätigen wir nach der Buchung per WhatsApp." : "Pickup details are shown in the tour information. We confirm the exact pickup time and location with you on WhatsApp after booking." },
    { question: de ? "Wann bezahle ich?" : "When do I pay?", answer: de ? "Du kannst online reservieren und bei Ankunft bar bezahlen, sofern bei der Buchung keine andere Zahlungsart angezeigt wird." : "You can reserve online and pay cash on arrival unless a different payment option is clearly shown during booking." },
    { question: de ? "Was soll ich mitbringen?" : "What should I bring?", answer: de ? "Bringe deine Buchungsnummer, bequeme Kleidung und alle Dinge mit, die im Abschnitt mit den wichtigen Informationen genannt werden." : "Bring your booking reference, comfortable clothing, and any items listed in the important information section for this experience." },
  ];
  const airportTransferFaqs = locale === "en" && tour.slug === "hurghada-airport-transfer" ? [
    { question: "How much is a private transfer from Hurghada Airport?", answer: "The booking form shows a $20 one-way base fare within Hurghada. Makadi Bay, Soma Bay, El Gouna and Sahl Hasheesh add $7 to the base fare." },
    { question: "How early should I book a Hurghada Airport transfer?", answer: "Book at least one hour before pickup. For an airport arrival, send your flight and contact details early enough for the local team to confirm the pickup on WhatsApp." },
    { question: "Where will the driver meet me?", answer: "Daily Red Sea confirms the exact pickup details with you on WhatsApp after booking, using the phone number entered in the booking form." },
    { question: "What vehicle is used for a Hurghada Airport transfer?", answer: "One or two passengers travel in a small car with space for up to two bags. Groups of more than two passengers receive a larger vehicle, with a maximum of two bags per person." },
    { question: "Can I book a transfer to Makadi Bay, Soma Bay, El Gouna or Sahl Hasheesh?", answer: "Yes. All four resort zones are available from Hurghada Airport for the displayed Hurghada base fare plus a $7 zone supplement." },
    { question: "When do I pay for the airport transfer?", answer: "You can reserve online and pay cash on arrival unless the booking page clearly shows a different payment option." },
  ] : undefined;
  // Localized catalogue FAQs are more useful than generic fallbacks. Keep the
  // fallback only for products that do not yet have verified, translated Q&A.
  const faqs = airportTransferFaqs ?? (tour.faqs?.length ? tour.faqs : fallbackFaqs);
  const sourceTour = tours.find((item) => item.slug === tour.slug) || tour;
  const relatedTours = relatedTourCandidates.filter((item) => item.slug !== tour.slug && item.listingStatus !== "paused" && item.listingStatus !== "unlisted" && (item.destinationSlug || "hurghada") === (sourceTour.destinationSlug || "hurghada") && (item.category === sourceTour.category || item.location === sourceTour.location)).slice(0, 3).map((item) => localizeTour(item, locale));
  const tourUrl = absoluteUrl(localePath(locale, `/tours/${tour.slug}`));
  const tourImages = [...new Set([tour.image, ...(tour.galleryImages || [])].filter((image) => image?.trim()).map((image) => absoluteUrl(image)))];
  const tourSchema = { "@type": "TouristTrip", "@id": `${tourUrl}#tour`, name: tour.title, description: tour.description, image: tourImages, url: tourUrl, inLanguage: locale, touristType: tour.category || `${destination?.name || "Red Sea"} excursion`, ...(tour.bookingMode === "inquiry" ? {} : { offers: { "@type": "Offer", price: tour.price, priceCurrency: tour.currency || "USD", availability: tour.listingStatus === "paused" ? "https://schema.org/OutOfStock" : "https://schema.org/InStock", url: tourUrl } }), provider: { "@id": `${absoluteUrl()}#organization`, "@type": "TravelAgency", name: siteName, url: absoluteUrl() } };
  const breadcrumbLabels = {
    en: { home: "Home", tours: "Tours" }, ar: { home: "الرئيسية", tours: "الرحلات" },
    de: { home: "Startseite", tours: "Ausflüge" }, ru: { home: "Главная", tours: "Экскурсии" },
    pl: { home: "Strona główna", tours: "Wycieczki" }, zh: { home: "首页", tours: "旅游项目" }, it: { home: "Home", tours: "Escursioni" },
  }[locale];
  const breadcrumbItems = [
    { "@type": "ListItem", position: 1, name: breadcrumbLabels.home, item: absoluteUrl(localePath(locale)) },
    { "@type": "ListItem", position: 2, name: destination?.name || "Hurghada", item: absoluteUrl(destinationHref) },
    ...(isOrangeBay ? [{ "@type": "ListItem", position: 3, name: islandTripsLabel, item: absoluteUrl(islandTripsHref) }] : []),
    { "@type": "ListItem", position: isOrangeBay ? 4 : 3, name: tour.title, item: tourUrl },
  ];
  const schema = { "@context": "https://schema.org", "@graph": [
    { "@type": "BreadcrumbList", "@id": `${tourUrl}#breadcrumb`, itemListElement: breadcrumbItems },
    tourSchema,
    { "@type": "FAQPage", mainEntity: faqs.map((faq) => ({ "@type": "Question", name: faq.question, acceptedAnswer: { "@type": "Answer", text: faq.answer } })) },
  ] };
  return (
    <TourPricingProvider key={tour.slug}>
    <TripReviewsProvider tourSlug={tour.slug}>
    <main className="min-h-screen bg-surface-muted">
      <TourViewTracker title={tour.title} price={tour.price} currency={tour.currency} />
      <TourBookingBar slug={tour.slug} title={tour.title} price={tour.price} currency={tour.currency} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }} />
      <section className="mx-auto max-w-7xl px-6 pb-8 pt-28 lg:px-8">
        <nav aria-label="Breadcrumb" className="mb-5 text-sm text-muted"><Link href={homeHref} className="hover:text-ocean-dark">{breadcrumbLabels.home}</Link><span className="px-2" aria-hidden="true">/</span><Link href={destinationHref} className="hover:text-ocean-dark">{destination?.name || "Hurghada"}</Link>{isOrangeBay ? <><span className="px-2" aria-hidden="true">/</span><Link href={islandTripsHref} className="hover:text-ocean-dark">{islandTripsLabel}</Link></> : null}<span className="px-2" aria-hidden="true">/</span><span className="text-ink" aria-current="page">{tour.title}</span></nav>
        <p className="text-sm font-semibold uppercase tracking-[0.22em] text-ocean-dark sm:tracking-[0.28em]">{destination?.name || "Hurghada"} · {ui.experience}</p>
        <h1 className="mt-3 text-4xl font-black text-ink sm:text-5xl">{tour.title}</h1>
        {tour.tripId ? <p className="mt-2 text-sm text-muted">{{ en: "Trip ID", ar: "رقم الرحلة", de: "Reise-ID", ru: "Код экскурсии", pl: "ID wycieczki", zh: "行程编号", it: "ID escursione" }[locale]}: <span dir="ltr" className="font-mono font-semibold">{tour.tripId}</span></p> : null}
        <div className="mt-4 flex flex-wrap items-center gap-3 text-sm font-medium text-muted"><TripRatingBadge fallbackRating={tour.rating} fallbackCount={reviewCount} label={ui.reviews} /><span>{tour.location}</span><span>•</span><span>{tour.duration}</span><ShareTripButton locale={locale} tourSlug={tour.slug} tourTitle={tour.title} destination={tour.destinationSlug} /></div>
        {tour.bookingMode !== "inquiry" && tour.listingStatus !== "paused" ? <Link href="#book" className="mt-5 inline-flex min-h-12 items-center justify-center rounded-xl bg-brand-orange-cta px-6 py-3 font-bold text-white hover:brightness-90">{bookingSalesCopy[locale].chooseDate}</Link> : null}
        <TourGallery title={tour.title} mainImage={tour.image} galleryImages={galleryImages} imageAlt={tour.imageAlt} galleryImageAlts={tour.galleryImageAlts} imageFocalPoint={tour.imageFocalPoint} galleryImageFocalPoints={tour.galleryImageFocalPoints} locale={locale} />
      </section>

      <section className="mx-auto max-w-7xl px-6 py-20 lg:px-8">
        <div className="grid gap-12 lg:grid-cols-[1.1fr_0.9fr]">
          <TourDetails tour={tour} />

          <div id="book" className="scroll-mt-24 lg:sticky lg:top-24 lg:self-start">
            {tour.fulfillmentType === "meeting_point" ? <div className="mb-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950"><p className="font-bold">{locale === "ar" ? "نقطة التجمع" : it ? "Punto d'incontro" : "Meeting point"}</p><p className="mt-1">{meetingPointCopy}</p></div> : null}
            {tour.destinationSlug === "jeddah" ? <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"><p className="font-bold">{locale === "ar" ? "الطقس والإلغاء" : it ? "Meteo e cancellazione" : "Weather and cancellation"}</p><p className="mt-1 leading-6">{weatherCopy}</p><Link href={localePath(locale, "/terms-conditions#cancellations")} className="mt-2 inline-flex font-bold underline">{locale === "ar" ? "عرض سياسة الإلغاء" : it ? "Vedi le condizioni di cancellazione" : "View cancellation policy"}</Link></div> : null}
            {tour.bookingMode === "inquiry" ? <div className="rounded-3xl border border-ocean-soft bg-white p-7 shadow-sm"><p className="text-sm font-bold uppercase tracking-[0.22em] text-ocean-dark">{ui.more}</p><h2 className="mt-3 text-3xl font-black text-ink">{ui.related}</h2><p className="mt-4 leading-7 text-muted">{ui.relatedText}</p><a href={whatsappUrl(`Hello Daily Red Sea, please send me the current price and availability for ${tour.title}.`)} target="_blank" rel="noopener noreferrer" className="mt-6 inline-flex w-full justify-center rounded-2xl bg-emerald-600 px-6 py-4 font-bold text-white hover:bg-emerald-700">WhatsApp</a></div> : <><div className="mb-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"><p className="font-bold">{ui.reserve}</p><p className="mt-1">{ui.pickup}</p><a href="https://www.google.com/maps/search/?api=1&query=Daily+Red+Sea&query_place_id=ChIJXZ9eh4x-YCURk7atPmlNA5c" target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex font-semibold underline">{bookingSalesCopy[locale].reviews}</a></div><Suspense fallback={<div className="min-h-[620px] rounded-3xl border bg-white shadow-sm" />}>
              {tour.listingStatus === "paused" ? <div className="min-h-[320px] rounded-3xl border border-amber-200 bg-amber-50 p-7 shadow-sm"><p className="text-sm font-bold uppercase tracking-[0.22em] text-amber-800">{pausedCopy[0]}</p><h2 className="mt-3 text-3xl font-black text-ink">{pausedCopy[1]}</h2><p className="mt-4 leading-7 text-ink">{pausedCopy[2]}</p></div> : tour.slug === "hurghada-airport-transfer" ? <AirportTransferForm initialAirport="HRG" /> : transferService ? <TransferBookingForm initialService={transferService} /> : <BookingForm
                  tourName={tour.title}
                  tourSlug={tour.slug}
                  destinationSlug={tour.destinationSlug}
                  pickupZones={destination?.pickupZones.filter((zone) => zone.supplement === 0).map((zone) => zone.name)}
                  price={tour.price}
                  originalPrice={tour.originalPrice}
                  priceUnit={tour.priceUnit}
                  pricingMode={tour.pricingMode}
                  duration={tour.duration}
                  location={tour.location}
                  participantPricing={tour.participantPricing}
                  groupPricing={tour.groupPricing}
                  groupSize={tour.groupSize}
                  availableTimes={tour.availableTimes}
                  ageBands={tour.ageBands}
                  boatOptions={tour.boatOptions}
                  packageOptions={tour.additionalPackages?.length ? [
                    { id: "primary", label: `${tour.packageName ?? tour.title}${tour.packageLabel ? ` — ${tour.packageLabel}` : ""}`, price: Number(tour.packagePrice ?? tour.price), youthPrice: tour.participantPricing?.youth },
                    ...tour.additionalPackages.map((pkg, index) => ({ id: `package-${index}`, label: `${pkg.name}${pkg.label ? ` — ${pkg.label}` : ""}`, price: Number(pkg.price), youthPrice: pkg.youthPrice })),
                  ].sort((a, b) => a.price - b.price) : undefined}
                  entrancePricing={tour.entrancePricing}
                  bookingExtras={tour.bookingExtras}
                  requiresMarinaTransferChoice={tour.requiresMarinaTransferChoice}
                  bookingLeadTime={tour.bookingLeadTime}
                  currency={tour.currency}
                  giftAdultPrice={giftEligible(tour) ? giftAdultPrice(tour) : undefined}
                  operatingWeekdays={tour.operatingWeekdays}
                  fulfillmentType={tour.fulfillmentType}
                  meetingPoint={tour.departureMarina}
                />}
            </Suspense></>}
          </div>
        </div>
      </section>
      <section className="mx-auto max-w-7xl px-6 pb-20 lg:px-8"><div className="rounded-3xl bg-ocean-dark p-8 text-white sm:flex sm:items-center sm:justify-between sm:gap-8"><div><p className="text-sm font-bold uppercase tracking-[0.25em] text-ocean-soft">{ui.reviewEyebrow}</p><h2 className="mt-3 text-3xl font-black">{ui.reviewTitle}</h2><p className="mt-3 max-w-2xl text-line">{ui.reviewText}</p></div><Link href={`/reviews?lang=${locale}`} className="mt-6 inline-flex shrink-0 rounded-full bg-white px-6 py-3 font-bold text-ocean-dark sm:mt-0">{ui.reviewCta}</Link></div></section>
      <section className="mx-auto max-w-7xl px-6 pb-20 lg:px-8">
        <div className="rounded-3xl border border-line bg-white p-8 shadow-sm"><p className="text-sm font-semibold uppercase tracking-[0.28em] text-ocean-dark">{ui.before}</p><h2 className="mt-3 text-3xl font-bold text-ink">{ui.faq}</h2><div className="mt-6 divide-y divide-line">{faqs.map((faq) => <details key={faq.question} className="py-4"><summary className="cursor-pointer font-semibold text-ink">{faq.question}</summary><p className="mt-3 leading-7 text-muted">{faq.answer}</p></details>)}</div></div>
      </section>
      {tour.slug === "full-day-snorkeling" && (locale === "en" || locale === "ar") ? (
        <section className="mx-auto max-w-7xl px-6 pb-16 lg:px-8">
          <div className="rounded-3xl border border-line bg-ocean-tint p-6 sm:p-8">
            <h2 className="text-2xl font-black text-ink">{ar ? "كيف تختار رحلة السنوركلينج في الغردقة؟" : "Reef snorkeling or an island boat trip?"}</h2>
            <p className="mt-4 leading-8 text-muted">{ar ? "قارن برنامج الرحلة ووقت السباحة وتفاصيل الاستلام قبل الحجز. إذا كنت ترغب في قضاء وقت على الشاطئ أيضاً، راجع رحلات الجزر وتحقق من مدة التوقف على الجزيرة والخدمات المشمولة. تتحدد مواقع السنوركلينج حسب الطقس وحالة البحر." : "Compare the itinerary, time in the water and pickup details before booking. If you also want beach time, compare the island trips and check the stated island stop and inclusions. Snorkeling locations depend on weather and sea conditions."}</p>
            <div className="mt-6 flex flex-wrap gap-5 font-bold text-ocean-dark">
              <Link className="underline underline-offset-4" href={localePath(locale, "/hurghada/island-trips")}>{ar ? "قارن رحلات جزر الغردقة" : "Compare Hurghada island trips"}</Link>
              <Link className="underline underline-offset-4" href={localePath(locale, "/hurghada/diving-snorkeling")}>{ar ? "استكشف الغوص والسنوركلينج" : "Explore diving and snorkeling in Hurghada"}</Link>
            </div>
          </div>
        </section>
      ) : null}
      {relatedTours.length ? (
        <section className="mx-auto max-w-7xl px-6 pb-20 lg:px-8">
          <RelatedExperiences
            tours={relatedTours}
            locale={locale}
            heading={`${ui.related} · ${destination?.name || "Hurghada"}`}
            viewAllLabel={ui.all}
            viewAllHref={toursHref}
            fromLabel={ui.from}
          />
        </section>
      ) : null}
    </main>
    </TripReviewsProvider>
    </TourPricingProvider>
  );
}
