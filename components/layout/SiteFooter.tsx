"use client";

import Image from "next/image";
import Link from "next/link";
import { usePublicPathname } from "@/lib/use-public-pathname";
import SocialLinks from "@/components/layout/SocialLinks";
import { useSiteSettings } from "@/components/settings/SiteSettingsContext";
import { openPrivacySettingsEvent, trackEvent } from "@/lib/analytics";
import { contactEmail, googleReviewUrl, whatsappUrl } from "@/lib/contact";
import { destinations } from "@/lib/destinations";
import { freeGuideUi } from "@/lib/free-guide-ui";
import { localePath, type Locale } from "@/lib/i18n";
import { localizedDestinationName } from "@/lib/localized-page-meta";
import { publicInterfaceCopy } from "@/lib/public-interface-i18n";

type FooterCopy = { about: string; explore: string; destinations: string; help: string; fairPrices: string; whatsapp: string; review: string; privacy: string; terms: string; contact: string; partner: string; blog: string; rights: string };

const footerCopy: Record<Locale, FooterCopy> = {
  en: { about: "Tours, excursions and private transfers for unforgettable days on the Red Sea.", explore: "Explore", destinations: "Destinations", help: "Need help?", fairPrices: "Fair price guide", whatsapp: "Chat on WhatsApp", review: "Review us on Google", privacy: "Privacy Policy", terms: "Terms & Conditions", contact: "Contact us", partner: "Become a partner", blog: "Blog", rights: "All rights reserved." },
  ar: { about: "رحلات وجولات وتنقلات خاصة لأيام لا تُنسى على البحر الأحمر.", explore: "استكشف", destinations: "الوجهات", help: "تحتاج إلى مساعدة؟", fairPrices: "دليل الأسعار العادلة", whatsapp: "تحدث عبر واتساب", review: "قيّمنا على Google", privacy: "سياسة الخصوصية", terms: "الشروط والأحكام", contact: "تواصل معنا", partner: "كن شريكاً معنا", blog: "المدونة", rights: "جميع الحقوق محفوظة." },
  de: { about: "Ausflüge und Privattransfers für unvergessliche Tage am Roten Meer.", explore: "Entdecken", destinations: "Reiseziele", help: "Brauchst du Hilfe?", fairPrices: "Faire Preise in Hurghada", whatsapp: "Über WhatsApp schreiben", review: "Google-Bewertung abgeben", privacy: "Datenschutz", terms: "Allgemeine Geschäftsbedingungen", contact: "Kontakt", partner: "Partner werden", blog: "Blog", rights: "Alle Rechte vorbehalten." },
  ru: { about: "Экскурсии и частные трансферы для незабываемого отдыха на Красном море.", explore: "Разделы", destinations: "Направления", help: "Нужна помощь?", fairPrices: "Честные цены в Хургаде", whatsapp: "Написать в WhatsApp", review: "Оставить отзыв в Google", privacy: "Политика конфиденциальности", terms: "Условия использования", contact: "Связаться с нами", partner: "Стать партнёром", blog: "Блог", rights: "Все права защищены." },
  pl: { about: "Wycieczki i prywatne transfery na niezapomniane dni nad Morzem Czerwonym.", explore: "Odkrywaj", destinations: "Kierunki", help: "Potrzebujesz pomocy?", fairPrices: "Uczciwe ceny w Hurghadzie", whatsapp: "Napisz na WhatsApp", review: "Oceń nas na Google", privacy: "Polityka prywatności", terms: "Regulamin", contact: "Skontaktuj się z nami", partner: "Zostań partnerem", blog: "Poradnik", rights: "Wszelkie prawa zastrzeżone." },
  zh: { about: "红海旅游、短途游和私人接送，让每一天都难忘。", explore: "探索", destinations: "目的地", help: "需要帮助？", fairPrices: "赫尔格达公道价格", whatsapp: "通过 WhatsApp 联系", review: "在 Google 上评价我们", privacy: "隐私政策", terms: "条款与条件", contact: "联系我们", partner: "成为合作伙伴", blog: "旅游指南", rights: "版权所有。" },
  it: { about: "Escursioni e transfer privati per giornate indimenticabili sul Mar Rosso.", explore: "Esplora", destinations: "Destinazioni", help: "Serve aiuto?", fairPrices: "Prezzi giusti a Hurghada", whatsapp: "Scrivici su WhatsApp", review: "Recensiscici su Google", privacy: "Informativa sulla privacy", terms: "Termini e condizioni", contact: "Contattaci", partner: "Diventa partner", blog: "Blog", rights: "Tutti i diritti riservati." },
};

// Private and operational areas have their own layouts.
const hiddenPrefixes = ["/admin", "/supplier", "/ticket", "/waiver"];
const linkClass = "flex min-h-9 items-center transition hover:text-white";

export default function SiteFooter() {
  const pathname = usePublicPathname();
  const { language, t } = useSiteSettings();
  if (hiddenPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) return null;
  const copy = footerCopy[language];
  const href = (path: string) => localePath(language, path);

  return (
    <footer className="site-footer bg-ink px-6 pt-14 text-line sm:px-8">
      <div className="mx-auto grid max-w-7xl gap-x-8 gap-y-10 grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1.2fr]">
        <div className="col-span-2 lg:col-span-1">
          <Image src="/brand/dailyredsea-wordmark-white.svg" alt="dailyredsea.com" width={633} height={98} className="h-auto w-48" />
          <p className="mt-4 max-w-sm leading-relaxed">{copy.about}</p>
          <SocialLinks className="mt-5" dark />
        </div>
        <div>
          <p className="font-semibold text-white">{copy.explore}</p>
          <div className="mt-2 text-sm">
            <Link className={linkClass} href={href("/tours")}>{t("tours")}</Link>
            <Link className={linkClass} href={href("/transfers")}>{t("transfers")}</Link>
            <Link className={linkClass} href={href("/your-guide")}>{freeGuideUi[language].eyebrow}</Link>
            <Link className={linkClass} href={href("/blog")}>{copy.blog}</Link>
            <Link className={linkClass} href={href("/hurghada/fair-prices")}>{copy.fairPrices}</Link>
            <Link className={linkClass} href={href("/booking")}>{t("booking")}</Link>
          </div>
        </div>
        <div>
          <p className="font-semibold text-white">{copy.destinations}</p>
          <div className="mt-2 text-sm">
            {destinations.filter((destination) => destination.status === "live").map((destination) => (
              <Link key={destination.slug} className={linkClass} href={href(`/destinations/${destination.slug}`)}>{localizedDestinationName(destination.slug, language, destination.name)}</Link>
            ))}
          </div>
        </div>
        <div className="col-span-2 lg:col-span-1">
          <p className="font-semibold text-white">{copy.help}</p>
          <div className="mt-2 text-sm">
            <a className={linkClass} href={whatsappUrl()} onClick={() => trackEvent("whatsapp_click", { placement: "footer" })} target="_blank" rel="noopener noreferrer">{copy.whatsapp}</a>
            <a className={linkClass} href={`mailto:${contactEmail}`}><bdi>{contactEmail}</bdi></a>
            <Link className={linkClass} href={href("/contact")}>{copy.contact}</Link>
            <Link className={linkClass} href={href("/faq")}>FAQ</Link>
            <Link className={linkClass} href={href("/about")}>{t("about")}</Link>
            <Link className={linkClass} href={language === "ar" ? "/ar/become-a-partner" : "/become-a-partner"}>{copy.partner}</Link>
            <a className={`${linkClass} font-semibold text-amber-300 hover:text-amber-200`} href={googleReviewUrl} onClick={() => trackEvent("google_review_click", { placement: "footer" })} target="_blank" rel="noopener noreferrer">★ {copy.review}</a>
          </div>
        </div>
      </div>
      <div className="mx-auto mt-10 flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-1 border-t border-white/10 py-6 text-sm xl:pe-40">
        <p className="w-full sm:me-auto sm:w-auto">© {new Date().getFullYear()} Daily Red Sea. {copy.rights}</p>
        <Link className={linkClass} href={href("/privacy-policy")}>{copy.privacy}</Link>
        <Link className={linkClass} href={href("/terms-conditions")}>{copy.terms}</Link>
        <button type="button" className={linkClass} onClick={() => window.dispatchEvent(new Event(openPrivacySettingsEvent))}>{publicInterfaceCopy[language].cookieSettings}</button>
      </div>
    </footer>
  );
}
