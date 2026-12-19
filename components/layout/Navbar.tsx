"use client";

import Link from "next/link";
import Image from "next/image";
import { ChevronDown, Heart, Menu, ShoppingCart, X } from "lucide-react";
import { usePublicPathname } from "@/lib/use-public-pathname";
import { useEffect, useRef, useState } from "react";
import { currencies, languages, useSiteSettings } from "@/components/settings/SiteSettingsContext";
import { trackEvent } from "@/lib/analytics";
import { whatsappUrl } from "@/lib/contact";
import { localePath, localeSwitchPath, type Locale } from "@/lib/i18n";
import { useCart } from "@/components/cart/CartProvider";

// The partner sign-up is written in English and Arabic; other languages open the English page.
const partnerLabel: Record<Locale, string> = { en: "For partners", ar: "للشركاء", de: "Für Partner", ru: "Партнёрам", pl: "Dla partnerów", zh: "合作伙伴", it: "Per i partner" };
const partnerPath = (language: Locale) => (language === "ar" ? "/ar/become-a-partner" : "/become-a-partner");
import { useFavourites } from "@/components/favourites/FavouritesProvider";
import { publicInterfaceCopy } from "@/lib/public-interface-i18n";
import { destinations } from "@/lib/destinations";
import { freeGuideUi } from "@/lib/free-guide-ui";
import { useScrolledPast } from "@/components/layout/scroll-chrome";

const savedTripsLabels = { en: "Saved trips", ar: "الرحلات المحفوظة", de: "Gespeicherte Trips", ru: "Сохранённые поездки", pl: "Zapisane wycieczki", zh: "收藏的行程", it: "Escursioni salvate" } as const;


export default function Navbar() {

  const pathname = usePublicPathname();
  // The mobile menu remembers the page it was opened on, so any route change closes it.
  const [menuPath, setMenuPath] = useState<string | null>(null);
  const open = menuPath === pathname;
  const setOpen = (next: boolean | ((current: boolean) => boolean)) => setMenuPath((currentPath) => {
    const value = typeof next === "function" ? next(currentPath === pathname) : next;
    return value ? pathname : null;
  });
  const scrolled = useScrolledPast(24);
  // Solid once scrolled, or whenever the mobile menu is open so its panel reads.
  const solid = scrolled || open;
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const firstMobileLinkRef = useRef<HTMLAnchorElement>(null);
  const { currency, language, setCurrency, t } = useSiteSettings();
  const { items } = useCart();
  const { count: savedCount, openPanel: openSavedTrips } = useFavourites();
  const savedTripsLabel = savedTripsLabels[language];
  const ui = publicInterfaceCopy[language];
  const destinationsLabel = language === "ar" ? "الوجهات" : language === "de" ? "Reiseziele" : language === "ru" ? "Направления" : language === "pl" ? "Kierunki" : language === "zh" ? "目的地" : language === "it" ? "Destinazioni" : "Destinations";


  function closeMenu() {
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    firstMobileLinkRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuPath(null);
        menuButtonRef.current?.focus();
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open]);


  return (

    <nav
      className={`fixed left-0 top-0 z-50 w-full border-0 backdrop-blur-lg transition-[background-color,box-shadow] duration-300 ${
        solid
          ? "bg-white/90 shadow-[0_10px_40px_-20px_rgba(15,23,42,0.45)]"
          : // Opaque enough that the navy wordmark stays readable on dark heroes.
            "bg-white/95 shadow-none"
      }`}
    >


      <div
        className="
        mx-auto
        flex
        max-w-[1600px]
        items-center
        justify-between
        px-3
        py-2.5
        sm:px-8
        xl:px-4
        2xl:px-8
        "
      >

        {/* Mobile Header */}

        <div className="flex w-full items-center justify-between gap-1 xl:hidden">
          <Link
            href={localePath(language)}
            onClick={closeMenu}
            className="flex shrink-0 items-center rounded-xl py-1 transition hover:bg-surface-muted"
            aria-label={ui.home}
          >
            <Image
              src="/brand/dailyredsea-wordmark.svg?v=coral-3"
              alt="dailyredsea.com"
              width={633}
              height={98}
              priority
              className="h-auto w-[clamp(120px,38vw,164px)]"
            />
          </Link>

          <SettingsSelectors
            currency={currency}
            language={language}
            pathname={pathname}
            setCurrency={setCurrency}
            mobile
          />

          <button
            ref={menuButtonRef}
            onClick={() => setOpen((current) => !current)}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-ink transition hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ocean"
            aria-label={open ? ui.closeMenu : ui.openMenu}
            aria-expanded={open}
            aria-controls="mobile-navigation"
          >
            {open ? <X size={30}/> : <Menu size={30}/>}
          </button>
        </div>


        {/* Logo */}

        <Link
          href={localePath(language)}
          onClick={closeMenu}
          className="hidden shrink-0 items-center rounded-2xl px-2 py-1.5 transition hover:bg-surface-muted xl:flex"
          aria-label={ui.home}
        >
          <Image
            src="/brand/dailyredsea-wordmark.svg?v=coral-3"
            alt="dailyredsea.com"
            width={633}
            height={98}
            priority
            className="h-auto w-[176px] 2xl:w-[264px]"
          />
        </Link>




        {/* Desktop Menu */}

        <div
          className="
          hidden
          items-center
          gap-2
          xl:flex
          "
        >

          <div className="flex items-center gap-1 rounded-2xl bg-surface-muted/80 p-1">
          {/* The wordmark links home too, so laptops drop this item to make room. */}
          <NavLink href={localePath(language)} active={pathname === localePath(language)} className="hidden 2xl:block">
            {t("home")}
          </NavLink>


          <NavLink href={localePath(language, "/tours")}>
            {t("tours")}
          </NavLink>

          <DestinationsMenu language={language} label={destinationsLabel} pathname={pathname} />

          <NavLink href={localePath(language, "/your-guide")} active={pathname.includes("/your-guide")}>{freeGuideUi[language].eyebrow}</NavLink>


          <NavLink href={localePath(language, "/transfers")} active={pathname === localePath(language, "/transfers")}>
            {t("transfers")}
          </NavLink>

          {/* Only wide screens have room; smaller ones reach it from the menu and the footer. */}
          <NavLink href={partnerPath(language)} active={pathname.endsWith("/become-a-partner")} className="hidden 2xl:block">
            {partnerLabel[language]}
          </NavLink>

          </div>



          <Link
            href={localePath(language, "/booking")}
            className="
            rounded-full
            bg-gradient-to-r from-cta to-cta-dark
            whitespace-nowrap
            px-4
            py-2.5
            text-sm
            2xl:px-5
            2xl:text-base
            font-semibold
            text-white
            shadow-lg shadow-cta/20
            transition
            hover:scale-[1.02]
            hover:brightness-105
            "
          >
            {language === "ar" ? "خطط لرحلتك" : language === "de" ? "Reise planen" : language === "ru" ? "Спланировать" : language === "pl" ? "Zaplanuj podróż" : language === "zh" ? "规划行程" : language === "it" ? "Pianifica il viaggio" : "Plan your trip"}
          </Link>

          <button type="button" onClick={openSavedTrips} aria-label={savedCount ? `${savedTripsLabel} (${savedCount})` : savedTripsLabel} className="relative rounded-xl border border-line bg-white p-2.5 text-ink shadow-sm transition hover:border-brand-orange-cta hover:text-brand-orange-cta">
            <Heart size={22} />
            {savedCount ? <span className="absolute -right-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-orange-cta px-1 text-xs font-bold text-white">{savedCount}</span> : null}
          </button>

          <Link href={localePath(language, "/cart")} aria-label={`${items.length} ${ui.cart}`} className="relative rounded-xl border border-line bg-white p-2.5 text-ink shadow-sm transition hover:border-ocean-soft hover:text-ocean-dark">
            <ShoppingCart size={22} />
            {items.length ? <span className="absolute -right-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-ocean-dark px-1 text-xs font-bold text-white">{items.length}</span> : null}
          </Link>

          <SettingsSelectors
            currency={currency}
            language={language}
            pathname={pathname}
            setCurrency={setCurrency}
          />

        </div>

      </div>





      {/* Mobile Menu */}


      {open && (

        <div
          id="mobile-navigation"
          aria-label={ui.mobileNav}
          className="flex max-h-[calc(100dvh-68px-6rem-env(safe-area-inset-bottom))] scroll-pb-5 flex-col gap-2 overflow-y-auto overscroll-contain border-t border-line bg-white px-6 py-5 shadow-xl xl:hidden"
        >


          <MobileLink
            href={localePath(language)}
            close={closeMenu}
            linkRef={firstMobileLinkRef}
          >
            {t("home")}
          </MobileLink>

          <MobileLink
            href={localePath(language, "/tours")}
            close={closeMenu}
          >
            {t("tours")}
          </MobileLink>

          <MobileLink href={localePath(language, "/your-guide")} close={closeMenu}>{freeGuideUi[language].eyebrow}</MobileLink>

          <p className="px-4 pt-2 text-xs font-black uppercase tracking-[0.2em] text-muted">{destinationsLabel}</p>
          {destinations.filter((destination) => destination.status === "live").map((destination) => <MobileLink key={destination.slug} href={localePath(language, `/destinations/${destination.slug}`)} close={closeMenu}><span>{destination.name}</span></MobileLink>)}


          <MobileLink
            href={localePath(language, "/transfers")}
            close={closeMenu}
          >
            {t("transfers")}
          </MobileLink>

          <MobileLink
            href={localePath(language, "/booking")}
            close={closeMenu}
          >
            {t("booking")}
          </MobileLink>

          <MobileLink
            href={localePath(language, "/checkout")}
            close={closeMenu}
          >
            {t("checkout")}
          </MobileLink>

          <MobileLink href={localePath(language, "/cart")} close={closeMenu}>
            <span className="flex items-center justify-between"><span>{language === "de" ? "Reisewarenkorb" : language === "ru" ? "Корзина поездок" : language === "ar" ? "سلة الرحلات" : language === "pl" ? "Koszyk wycieczek" : language === "zh" ? "行程购物车" : language === "it" ? "Carrello escursioni" : "Trip cart"}</span><span className="rounded-full bg-ocean-tint px-2 py-0.5 text-sm font-bold text-ocean-dark">{items.length}</span></span>
          </MobileLink>

          <button
            type="button"
            onClick={() => { closeMenu(); openSavedTrips(); }}
            className="rounded-xl px-3 py-3 text-left text-base font-semibold text-ink transition hover:bg-brand-navy-tint hover:text-brand-navy"
          >
            <span className="flex items-center justify-between"><span>{savedTripsLabel}</span><span className="rounded-full bg-brand-orange-soft px-2 py-0.5 text-sm font-bold text-brand-orange-cta">{savedCount}</span></span>
          </button>

          <MobileLink
            href={localePath(language, "/about")}
            close={closeMenu}
          >
            {t("about")}
          </MobileLink>

          <MobileLink href={localePath(language, "/blog")} close={closeMenu}>
            {language === "ru" ? "Блог" : language === "ar" ? "المدونة" : language === "pl" ? "Poradnik" : language === "zh" ? "旅游指南" : "Blog"}
          </MobileLink>

          <MobileLink href={partnerPath(language)} close={closeMenu}>
            {partnerLabel[language]}
          </MobileLink>



          <a
            href={whatsappUrl()}
            onClick={() => trackEvent("whatsapp_click", { placement: "mobile_navigation" })}
            target="_blank"
            rel="noopener noreferrer"
            className="
            mt-3
            rounded-xl
            bg-green-600
            px-5
            py-4
            text-center
            font-semibold
            text-white
            "
          >
            {t("whatsappBooking")}
          </a>

        </div>

      )}


    </nav>

  );

}

function SettingsSelectors({
  currency,
  language,
  pathname,
  setCurrency,
  onLanguageSelect,
  mobile = false,
}: {
  currency: (typeof currencies)[number];
  language: (typeof languages)[number]["code"];
  pathname: string;
  setCurrency: (currency: (typeof currencies)[number]) => void;
  onLanguageSelect?: () => void;
  mobile?: boolean;
}) {
  const selectClass = mobile
    ? "h-8 w-full appearance-none bg-transparent py-1 pl-1.5 pr-4 text-[10px] font-bold text-ink outline-none focus-visible:ring-2 focus-visible:ring-ocean min-[360px]:pr-5 min-[360px]:text-xs"
    : "rounded-xl border-0 bg-transparent px-1.5 py-1.5 text-xs font-medium text-ink outline-none focus:ring-2 focus:ring-ocean";

  if (mobile) {
    return (
      <div className="grid w-[clamp(116px,36vw,152px)] flex-none grid-cols-[47%_53%] divide-x divide-line rounded-full border border-line bg-white p-0.5 shadow-sm xl:hidden">
        <div className="relative min-w-0" dir="ltr">
          <label className="sr-only" htmlFor="mobile-currency">{publicInterfaceCopy[language].currency}</label>
          <select id="mobile-currency" value={currency} onChange={(event) => setCurrency(event.target.value as typeof currency)} className={selectClass}>
            {currencies.map((item) => <option key={item} value={item}>{currencySymbol(item)} {item}</option>)}
          </select>
          <ChevronDown aria-hidden="true" size={11} className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-muted" />
        </div>
        <div className="min-w-0">
          <LanguageDropdown language={language} pathname={pathname} mobile />
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1 rounded-2xl border border-line bg-white p-0.5 shadow-sm">
      <LanguageDropdown
        language={language}
        pathname={pathname}
        mobile={mobile}
        onLanguageSelect={onLanguageSelect}
      />
      <div className="flex items-center border-l border-line pl-1">
        <label className="sr-only" htmlFor="currency">{publicInterfaceCopy[language].currency}</label>
        <select id="currency" value={currency} onChange={(event) => setCurrency(event.target.value as typeof currency)} className={selectClass}>{currencies.map((item) => <option key={item} value={item}>{item}</option>)}</select>
        <a href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer" title={publicInterfaceCopy[language].ratesBy} className="rounded-lg px-1 py-1.5 text-[8px] font-bold uppercase tracking-wide text-muted hover:bg-surface-muted hover:text-ink">{publicInterfaceCopy[language].rates}</a>
      </div>
    </div>
  );
}

function currencySymbol(currency: (typeof currencies)[number]) {
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
    maximumFractionDigits: 0,
  }).formatToParts(0).find((part) => part.type === "currency")?.value ?? currency;
}

function LanguageDropdown({
  language,
  pathname,
  mobile,
  onLanguageSelect,
}: {
  language: (typeof languages)[number]["code"];
  pathname: string;
  mobile: boolean;
  onLanguageSelect?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const firstLinkRef = useRef<HTMLAnchorElement>(null);
  const menuId = mobile ? "mobile-language-menu" : "desktop-language-menu";
  const currentLanguage = languages.find((item) => item.code === language) ?? languages[0];

  useEffect(() => {
    if (!open) return;

    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };

    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  function openAndFocusFirstLanguage() {
    setOpen(true);
    window.requestAnimationFrame(() => firstLinkRef.current?.focus());
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-label={`Choose language. Current language: ${currentLanguage.label}`}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            openAndFocusFirstLanguage();
          }
        }}
        className={mobile
          ? "flex h-8 w-full items-center justify-between gap-1 rounded-full bg-surface-muted px-1.5 text-[10px] font-bold text-ocean-dark outline-none transition hover:bg-ocean-tint focus-visible:ring-2 focus-visible:ring-ocean min-[360px]:gap-1.5 min-[360px]:px-2 min-[360px]:text-xs"
          : "flex items-center gap-1 rounded-xl px-1.5 py-1.5 text-xs font-medium text-ink outline-none transition hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ocean"}
      >
        <span lang={currentLanguage.code}>{currentLanguage.label}</span>
        <ChevronDown aria-hidden="true" size={mobile ? 11 : 13} className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      <nav
        id={menuId}
        aria-label="Choose site language"
        hidden={!open}
        className={mobile
          ? "absolute end-0 top-full z-20 mt-2 grid min-w-40 gap-1 rounded-2xl border border-line bg-white p-2 shadow-xl"
          : "absolute right-0 top-full z-20 mt-2 grid min-w-40 gap-1 rounded-xl border border-line bg-white p-2 shadow-xl"}
      >
        {languages.map((item, index) => {
          const active = item.code === language;
          return (
            <Link
              key={item.code}
              ref={index === 0 ? firstLinkRef : undefined}
              href={localeSwitchPath(pathname, item.code)}
              hrefLang={item.code}
              lang={item.code}
              aria-current={active ? "page" : undefined}
              onClick={() => {
                setOpen(false);
                onLanguageSelect?.();
              }}
              className={`rounded-xl px-4 py-3 text-sm outline-none transition hover:bg-ocean-tint focus-visible:ring-2 focus-visible:ring-ocean ${active ? "bg-ocean-tint font-bold text-ocean-dark" : "font-semibold text-ink"}`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}




function DestinationsMenu({ language, label, pathname }: { language: Locale; label: string; pathname: string }) {
  // Remember which page the menu was opened on, so any route change closes it without an effect.
  const [openPath, setOpenPath] = useState<string | null>(null);
  const open = openPath === pathname;
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const linkRefs = useRef<(HTMLAnchorElement | null)[]>([]);
  const liveDestinations = destinations.filter((destination) => destination.status === "live");

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpenPath(null);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpenPath(null);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  function focusLink(index: number) {
    const count = liveDestinations.length;
    linkRefs.current[(index + count) % count]?.focus();
  }

  function openAndFocus(index: number) {
    setOpenPath(pathname);
    window.requestAnimationFrame(() => focusLink(index));
  }

  return (
    <div
      ref={containerRef}
      className="relative"
      onBlur={(event) => {
        if (open && !containerRef.current?.contains(event.relatedTarget as Node | null)) setOpenPath(null);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls="desktop-destinations-menu"
        onClick={() => setOpenPath(open ? null : pathname)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") { event.preventDefault(); openAndFocus(0); }
          if (event.key === "ArrowUp") { event.preventDefault(); openAndFocus(liveDestinations.length - 1); }
        }}
        className="flex items-center gap-1 rounded-xl px-4 py-2.5 font-semibold text-ink outline-none hover:bg-brand-navy-tint hover:text-brand-navy focus-visible:ring-2 focus-visible:ring-ocean"
      >
        {label} <ChevronDown aria-hidden="true" size={16} className={`transition ${open ? "rotate-180" : ""}`} />
      </button>
      <nav id="desktop-destinations-menu" aria-label={label} hidden={!open} className="absolute left-0 top-full mt-2 w-56 rounded-2xl border border-line bg-white p-2 shadow-xl">
        {liveDestinations.map((destination, index) => {
          const href = localePath(language, `/destinations/${destination.slug}`);
          return (
            <Link
              key={destination.slug}
              ref={(element) => { linkRefs.current[index] = element; }}
              href={href}
              aria-current={pathname === href ? "page" : undefined}
              onClick={() => setOpenPath(null)}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") { event.preventDefault(); focusLink(index + 1); }
                if (event.key === "ArrowUp") { event.preventDefault(); focusLink(index - 1); }
              }}
              className="block rounded-xl px-4 py-3 font-semibold text-ink outline-none hover:bg-brand-navy-tint hover:text-brand-navy focus-visible:ring-2 focus-visible:ring-ocean"
            >
              {destination.name}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

function NavLink({
  href,
  children,
  active = false,
  className = "",
}:{
  href:string;
  children:React.ReactNode;
  active?: boolean;
  className?: string;
}) {

  return (

    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`whitespace-nowrap rounded-xl px-2.5 py-2 text-sm font-semibold transition 2xl:px-3 ${className} ${active ? "bg-white text-brand-navy shadow-sm" : "text-ink hover:bg-brand-navy-tint hover:text-brand-navy"}`}
    >

      {children}

    </Link>

  );

}




function MobileLink({
  href,
  children,
  close,
  linkRef,
}:{
  href:string;
  children:React.ReactNode;
  close:()=>void;
  linkRef?: React.Ref<HTMLAnchorElement>;
}) {


  return (

    <Link
      href={href}
      ref={linkRef}
      onClick={close}
      className="rounded-xl px-3 py-3 text-base font-semibold text-ink transition hover:bg-brand-navy-tint hover:text-brand-navy"
    >

      {children}

    </Link>

  );

}
