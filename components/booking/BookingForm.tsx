"use client";

import { startTimeChoices } from "@/lib/tour-times";
import { useTourPricing } from "@/components/tours/TourPricingContext";
import { optionalExtraPrice } from "@/lib/tour-extras";
import PromoCodeField, { usePromoCode } from "@/components/booking/PromoCodeField";
import { groupRate, groupTierRanges, type GroupPriceTier } from "@/lib/group-pricing";
import { datePriceRates, pickDatePrice, supportsDatePrice } from "@/lib/date-pricing";
import ReferralRewardsField, { useReferralRewards } from "@/components/booking/ReferralRewardsField";
import ReferralCodeField, { useReferralCode } from "@/components/booking/ReferralCodeField";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  Check,
  ChevronDown,
  CircleMinus,
  CirclePlus,
  Clock3,
  Hotel,
  MessageCircle,
  ShoppingCart,
  RotateCcw,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useSiteSettings } from "@/components/settings/SiteSettingsContext";
import type { Language } from "@/components/settings/SiteSettingsContext";
import { trackEvent } from "@/lib/analytics";
import { bookingSalesCopy } from "@/lib/booking-sales-copy";
import { localePath } from "@/lib/i18n";
import { confirmationStorageKey } from "@/lib/booking-confirmation";
import { useCart } from "@/components/cart/CartProvider";
import type { BoatOption, BookingExtra } from "@/data/speedboat-booking";
import { excursionTransferAreas, excursionTransferQuote, marinaTransferAreas, offersExcursionTransfer, transferCopy, type ExcursionTransferTrip } from "@/lib/tour-transfer";
import type { DestinationSlug } from "@/lib/destinations";
import { freeCancellationHours, isOperatingDate, isQuadTour, nextDepartures, nextOperatingDate, tourMinimumAge, type FulfillmentType } from "@/lib/tour-booking";
import BookableDatePicker from "@/components/booking/BookableDatePicker";
import NextDateCards from "@/components/booking/NextDateCards";
import GiftRequestForm from "@/components/booking/GiftRequestForm";
import { giftText } from "@/lib/gift-i18n";
import PhoneNumberInput from "@/components/booking/PhoneNumberInput";
import { validatePhoneNumber } from "@/lib/phone";

const STEP_LABELS: Record<Language, [string, string, string]> = {
  en: ["Trip", "Your details", "Confirm"],
  ar: ["الرحلة", "بياناتك", "التأكيد"],
  de: ["Ausflug", "Deine Angaben", "Bestätigen"],
  ru: ["Поездка", "Ваши данные", "Подтверждение"],
  pl: ["Wycieczka", "Twoje dane", "Potwierdzenie"],
  zh: ["行程", "您的信息", "确认"],
  it: ["Escursione", "I tuoi dati", "Conferma"],
};

function BookingSteps({ current, language, onStepSelect }: { current: 1 | 2 | 3; language: Language; onStepSelect?: (step: 1 | 2) => void }) {
  const labels = STEP_LABELS[language] ?? STEP_LABELS.en;
  return (
    <ol className="mb-6 flex items-center gap-2 text-xs font-semibold" aria-label={`Step ${current} of 3`}>
      {labels.map((label, index) => {
        const step = index + 1;
        const state = step < current ? "done" : step === current ? "current" : "upcoming";
        return (
          <li key={label} className="flex flex-1 items-center gap-2 last:flex-none">
            {(() => {
              const content = <>
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] tabular-nums ${state === "current" ? "bg-ocean-dark text-white" : state === "done" ? "bg-emerald-500 text-white" : "bg-surface-muted text-muted"}`}>
                  {state === "done" ? <Check size={13} aria-hidden="true" /> : step}
                </span>
                <span className={state === "upcoming" ? "truncate text-muted" : "truncate text-ink"}>{label}</span>
              </>;
              return state === "done" && onStepSelect && step < 3
                ? <button type="button" onClick={() => onStepSelect(step as 1 | 2)} className="flex min-w-0 items-center gap-2 rounded-full hover:underline focus:outline-none focus:ring-4 focus:ring-ocean-tint">{content}</button>
                : <span className="flex min-w-0 items-center gap-2" aria-current={state === "current" ? "step" : undefined}>{content}</span>;
            })()}
            {step < 3 ? <span className="hidden h-px flex-1 bg-line sm:block" aria-hidden="true" /> : null}
          </li>
        );
      })}
    </ol>
  );
}

function freeCancellationText(language: Language, hours: number) {
  // Russian and Polish use the "few" form for 2–4 (except 12–14): 24 часа / 48 часов.
  const few = hours % 10 >= 2 && hours % 10 <= 4 && (hours % 100 < 12 || hours % 100 > 14);
  const text: Record<Language, string> = {
    en: `Free cancellation up to ${hours} hours before`,
    ar: `إلغاء مجاني حتى ${hours} ساعة قبل الموعد`,
    de: `Kostenlose Stornierung bis ${hours} Stunden vorher`,
    ru: `Бесплатная отмена за ${hours} ${few ? "часа" : "часов"} до начала`,
    pl: `Bezpłatne anulowanie do ${hours} ${few ? "godziny" : "godzin"} przed`,
    zh: `出发前 ${hours} 小时可免费取消`,
    it: `Cancellazione gratuita fino a ${hours} ore prima`,
  };
  return text[language] ?? text.en;
}

type ParticipantPricing = { adults: number; youth?: number; infants?: number };
type PackageOption = { id: string; label: string; price: number; youthPrice?: number };

type BookingFormProps = {
  tourName: string;
  tourSlug: string;
  destinationSlug?: DestinationSlug;
  pickupZones?: string[];
  price?: string;
  originalPrice?: string;
  priceUnit?: string;
  pricingMode?: "per-person" | "per-booking";
  duration?: string;
  location?: string;
  participantPricing?: ParticipantPricing;
  groupPricing?: GroupPriceTier[];
  groupSize?: { min: number; max: number };
  availableTimes?: string[];
  ageBands?: { adults: string; children: string; infants: string };
  boatOptions?: BoatOption[];
  packageOptions?: PackageOption[];
  entrancePricing?: { adults: number; youth: number };
  bookingExtras?: BookingExtra[];
  requiresMarinaTransferChoice?: boolean;
  bookingLeadTime?: "next-day-before-15";
  currency?: "USD" | "EUR" | "SAR";
  /** Set when the trip can be bought as a gift: the per-adult gift price. */
  giftAdultPrice?: number;
  operatingWeekdays?: number[];
  fulfillmentType?: FulfillmentType;
  meetingPoint?: string;
};

const tomorrow = () => {
  const value = new Date();
  value.setDate(value.getDate() + 1);
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

function minimumBookingDate(leadTime?: "next-day-before-15") {
  if (leadTime !== "next-day-before-15") return tomorrow();
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value || "";
  const cairoDate = new Date(`${part("year")}-${part("month")}-${part("day")}T12:00:00Z`);
  cairoDate.setUTCDate(cairoDate.getUTCDate() + (Number(part("hour")) >= 15 ? 2 : 1));
  return cairoDate.toISOString().slice(0, 10);
}

function Counter({ label, description, value, onChange }: { label: string; description: string; value: number; onChange: (value: number) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <div>
        <p className="font-semibold text-ink">{label}</p>
        <p className="text-xs text-muted">{description}</p>
      </div>
      <div className="flex items-center overflow-hidden rounded-xl border border-line bg-white shadow-sm">
        <button type="button" aria-label={`Remove ${label}`} onClick={() => onChange(Math.max(0, value - 1))} className="p-2.5 text-ink hover:bg-surface-muted"><CircleMinus size={18} /></button>
        <span className="w-9 text-center font-bold text-ink">{value}</span>
        <button type="button" aria-label={`Add ${label}`} disabled={value >= 30} onClick={() => onChange(Math.min(30, value + 1))} className="p-2.5 text-ocean-dark hover:bg-ocean-tint disabled:opacity-40"><CirclePlus size={18} /></button>
      </div>
    </div>
  );
}

const upsells: Record<string, { id: string; price: number; charge?: "adult"; en: string; de: string; ru: string; zh: string }[]> = {
  "full-day-diving": [{ id: "diving-equipment", price: 30, en: "Complete diving equipment rental", de: "Komplette Tauchausrüstung mieten", ru: "Аренда полного комплекта снаряжения для дайвинга", zh: "全套潜水装备租赁" }],
  "luxor-private-day-trip": [{ id: "tutankhamun-ticket", price: 30, en: "Entry to Tutankhamun's tomb", de: "Eintritt zum Grab Tutanchamuns", ru: "Входной билет в гробницу Тутанхамона", zh: "图坦卡蒙陵墓门票" }],
};

const arabicBookingCopy: Record<string, string> = {
  "From": "ابتداءً من", "person": "للشخص", "Clear local price · pickup confirmed after booking": "سعر واضح · يتم تأكيد الاستلام بعد الحجز",
  "Date": "التاريخ", "Time": "الوقت", "Start time": "وقت البدء", "Select your package": "اختر الباقة", "Adults": "البالغون", "each": "لكل شخص",
  "Youth (9–10)": "الأطفال (9–10)", "Youth (4–10)": "الأطفال (4–10)", "Infants": "الرضع", "Free of charge": "مجاناً",
  "Book now": "احجز الآن", "Tell us about yourself": "بياناتك", "Required field": "حقل مطلوب", "Full name": "الاسم الكامل",
  "Enter your full name": "أدخل الاسم الكامل", "Email address": "البريد الإلكتروني", "WhatsApp number": "رقم واتساب",
  "Pickup location": "مكان الاستلام", "Hotel name or full pickup address": "اسم الفندق أو عنوان الاستلام الكامل",
  "Required so we can confirm your pickup on WhatsApp.": "مطلوب لتأكيد الاستلام عبر واتساب.", "Special requests": "طلبات خاصة",
  "optional": "اختياري", "Anything we should know?": "هل توجد معلومات مهمة؟", "Before booking, please review our": "قبل الحجز، راجع",
  "cancellation policy": "سياسة الإلغاء", "By submitting, you agree to our terms and conditions.": "بإرسال الطلب، توافق على الشروط والأحكام.",
  "Sending booking…": "جارٍ إرسال الحجز…", "Confirm booking": "تأكيد الحجز", "Change date or travelers": "تغيير التاريخ أو المسافرين",
  "Please select at least one adult.": "اختر شخصاً بالغاً واحداً على الأقل.",
  "Every diver must hold a valid diving license for this booking.": "يجب أن يحمل كل غواص رخصة غوص سارية المفعول لهذا الحجز.", "Every quad-tour participant must be at least 9 years old.": "يجب ألا يقل عمر كل مشارك في رحلة الكواد عن 9 سنوات.",
  "Sold out or not enough places for this group.": "نفدت الأماكن أو لا توجد أماكن كافية لهذه المجموعة.", "Available": "متاح", "places remaining": "أماكن متبقية", "Time confirmed by WhatsApp": "يتم تأكيد الوقت عبر واتساب", "Select your private boat": "اختر القارب الخاص", "Extra hour": "ساعة إضافية", "Travelers and island entrance": "المسافرون ورسوم دخول الجزيرة", "entrance each": "رسوم دخول لكل شخص", "Optional add-ons": "إضافات اختيارية", "per person": "للشخص", "Total": "الإجمالي", "Cash on arrival · no online payment": "الدفع نقداً عند الوصول · لا يوجد دفع إلكتروني", "Cash on arrival": "الدفع نقداً عند الوصول", "at": "الساعة", "Sold out": "نفدت الأماكن", "Included pickup zones": "مناطق الاستلام المشمولة", "ID or passport required before the trip": "يلزم إبراز بطاقة الهوية أو جواز السفر قبل الرحلة", "A valid ID or passport is mandatory for trip permit reasons. Please make sure you have it available before your experience.": "يلزم وجود بطاقة هوية أو جواز سفر ساري لإصدار تصريح الرحلة. يرجى تجهيزه قبل التجربة.", "Preferred guide language": "لغة المرشد المفضلة", "This excursion does not operate on the selected weekday. Choose another date.": "هذه الرحلة لا تعمل في اليوم المحدد. اختر تاريخاً آخر.", "Choose your transfer pickup area.": "اختر منطقة الاستلام للنقل.",
  "Do you require transfer to Hurghada marina?": "هل تحتاج إلى نقل إلى مارينا الغردقة؟", "No": "لا", "Yes": "نعم", "Select pickup area": "اختر منطقة الاستلام", "Transfer price is confirmed by WhatsApp for the selected area.": "يتم تأكيد سعر النقل للمنطقة المختارة عبر واتساب.", "Booking submission failed.": "تعذّر إرسال الحجز.", "Valid diving license required": "يلزم رخصة غوص سارية", "Every diver must hold a valid scuba diving license and bring proof on the trip.": "يجب أن يحمل كل غواص رخصة غوص سارية المفعول ويُحضر إثباتها في الرحلة.", "Minimum age: 9 years": "الحد الأدنى للسن: 9 سنوات", "Every participant must be at least 9 years old on the day of the tour.": "يجب أن يكون عمر كل مشارك 9 سنوات على الأقل في يوم الرحلة.", "I confirm that every diver holds a valid scuba diving license and will bring proof on the trip.": "أؤكد أن كل غواص يحمل رخصة غوص سارية المفعول وسيُحضر إثباتها خلال الرحلة.", "I confirm that every participant is at least 9 years old.": "أؤكد أن عمر كل مشارك 9 سنوات على الأقل.", "Optional extras": "إضافات اختيارية", "total per booking": "لكل الحجز",
  "We'll use this number for booking confirmation and pickup details.": "سنستخدم هذا الرقم لتأكيد الحجز وتفاصيل الاستلام.", "Please enter a valid WhatsApp phone number including the country code.": "يرجى إدخال رقم واتساب صحيح مع رمز الدولة.",
};
const chineseBookingCopy: Record<string, string> = {
  "From": "起价", "person": "每人", "Clear local price · pickup confirmed after booking": "透明本地价格 · 预订后确认接送", "Date": "日期", "Time": "时间", "Start time": "出发时间", "Select your package": "选择套餐", "Adults": "成人", "each": "每人", "Youth (9–10)": "儿童（9–10 岁）", "Youth (4–10)": "儿童（4–10 岁）", "Infants": "婴儿", "Free of charge": "免费", "Book now": "立即预订", "Added to your trip cart.": "已添加到行程购物车。", "Add to trip cart": "添加到行程购物车", "View cart": "查看购物车", "Tell us about yourself": "填写您的信息", "Required field": "必填项", "Full name": "姓名", "Enter your full name": "请输入姓名", "Email address": "电子邮箱", "WhatsApp number": "WhatsApp 号码", "Pickup location": "接送地点", "Hotel name or full pickup address": "酒店名称或完整接送地址", "Required so we can confirm your pickup on WhatsApp.": "用于通过 WhatsApp 确认接送。", "Special requests": "特别要求", "optional": "选填", "Anything we should know?": "还有什么需要我们了解？", "Before booking, please review our": "预订前请查看我们的", "cancellation policy": "取消政策", "By submitting, you agree to our terms and conditions.": "提交即表示您同意我们的条款与条件。", "Sending booking…": "正在提交预订…", "Confirm booking": "确认预订", "Change date or travelers": "更改日期或人数", "Please select at least one adult.": "请至少选择一位成人。", "Every diver must hold a valid diving license for this booking.": "本次预订中的每位潜水员都必须持有有效潜水证。", "Every quad-tour participant must be at least 9 years old.": "每位四轮摩托参与者必须年满 9 岁。", "Your booking is reserved now. You pay cash when you arrive; we confirm pickup via WhatsApp.": "您的预订已保留。抵达时以现金付款；我们会通过 WhatsApp 确认接送。",
};
Object.assign(chineseBookingCopy, { "Sold out or not enough places for this group.": "已售罄或剩余名额不足。", "Available": "可预订", "places remaining": "个名额剩余", "Time confirmed by WhatsApp": "时间通过 WhatsApp 确认", "Select your private boat": "选择私人快艇", "Extra hour": "额外一小时", "Travelers and island entrance": "游客与岛屿门票", "entrance each": "每人门票", "Optional add-ons": "可选附加项目", "per person": "每人", "Total": "总计", "Cash on arrival · no online payment": "抵达时现金付款 · 无需在线支付", "Cash on arrival": "抵达时现金付款", "at": "时间", "Sold out": "已售罄", "Included pickup zones": "包含接送区域", "ID or passport required before the trip": "行程前须出示身份证或护照", "A valid ID or passport is mandatory for trip permit reasons. Please make sure you have it available before your experience.": "办理行程许可需要有效身份证或护照，请在出发前准备好。", "Preferred guide language": "首选导游语言", "This excursion does not operate on the selected weekday. Choose another date.": "该行程在所选星期几不运营，请选择其他日期。", "Choose your transfer pickup area.": "请选择接送区域。", "Do you require transfer to Hurghada marina?": "您是否需要前往赫尔格达码头的接送服务？", "No": "否", "Yes": "是", "Select pickup area": "选择接送区域", "Transfer price is confirmed by WhatsApp for the selected area.": "所选区域的接送价格将通过 WhatsApp 确认。", "Booking submission failed.": "预订提交失败。", "Valid diving license required": "需要有效潜水证", "Every diver must hold a valid scuba diving license and bring proof on the trip.": "每位潜水员必须持有有效的深潜证，并在行程中携带证明。", "Minimum age: 9 years": "最低年龄：9 岁", "Every participant must be at least 9 years old on the day of the tour.": "每位参与者在行程当天必须年满 9 岁。", "I confirm that every diver holds a valid scuba diving license and will bring proof on the trip.": "我确认每位潜水员均持有有效的潜水证，并将在行程中携带证明。", "I confirm that every participant is at least 9 years old.": "我确认所有参与者均已年满 9 岁。", "Optional extras": "可选附加项目", "total per booking": "每次预订总计", "We'll use this number for booking confirmation and pickup details.": "我们将使用此号码发送预订确认和接送详情。", "Please enter a valid WhatsApp phone number including the country code.": "请输入包含国家代码的有效 WhatsApp 号码。" });
const polishBookingCopy: Record<string, string> = {
  "From": "Od", "person": "osobę", "Clear local price · pickup confirmed after booking": "Jasna cena lokalna · odbiór potwierdzamy po rezerwacji", "Date": "Data", "Time": "Godzina", "Start time": "Godzina startu", "Select your package": "Wybierz pakiet", "Adults": "Dorośli", "each": "za osobę", "Youth (4–10)": "Dzieci (4–10 lat)", "Infants": "Niemowlęta", "Free of charge": "Bezpłatnie", "Book now": "Zarezerwuj", "Added to your trip cart.": "Dodano do koszyka wycieczek.", "Add to trip cart": "Dodaj do koszyka", "View cart": "Zobacz koszyk", "Tell us about yourself": "Podaj swoje dane", "Required field": "Pole wymagane", "Full name": "Imię i nazwisko", "Enter your full name": "Wpisz imię i nazwisko", "Email address": "Adres e-mail", "WhatsApp number": "Numer WhatsApp", "Pickup location": "Miejsce odbioru", "Hotel name or full pickup address": "Nazwa hotelu lub pełny adres odbioru", "Required so we can confirm your pickup on WhatsApp.": "Potrzebne do potwierdzenia odbioru przez WhatsApp.", "Special requests": "Specjalne życzenia", "optional": "opcjonalnie", "Anything we should know?": "Czy powinniśmy o czymś wiedzieć?", "Before booking, please review our": "Przed rezerwacją przeczytaj", "cancellation policy": "zasady anulowania", "By submitting, you agree to our terms and conditions.": "Wysyłając formularz, akceptujesz regulamin.", "Sending booking…": "Wysyłanie rezerwacji…", "Confirm booking": "Potwierdź rezerwację", "Change date or travelers": "Zmień datę lub uczestników", "Please select at least one adult.": "Wybierz co najmniej jedną osobę dorosłą.", "Every diver must hold a valid diving license for this booking.": "Każdy nurek musi posiadać ważne uprawnienia nurkowe na tę rezerwację.", "Every quad-tour participant must be at least 9 years old.": "Każdy uczestnik wycieczki quadami musi mieć ukończone 9 lat.", "Your booking is reserved now. You pay cash when you arrive; we confirm pickup via WhatsApp.": "Rezerwacja została przyjęta. Płatność gotówką na miejscu; odbiór potwierdzimy przez WhatsApp."
};
Object.assign(polishBookingCopy, { "Sold out or not enough places for this group.": "Brak miejsc lub niewystarczająca liczba miejsc dla tej grupy.", "Available": "Dostępne", "places remaining": "wolnych miejsc", "Time confirmed by WhatsApp": "Godzinę potwierdzimy przez WhatsApp", "Select your private boat": "Wybierz prywatną łódź", "Extra hour": "Dodatkowa godzina", "Travelers and island entrance": "Uczestnicy i wstęp na wyspę", "entrance each": "wstęp za osobę", "Optional add-ons": "Opcjonalne dodatki", "per person": "za osobę", "Total": "Razem", "Cash on arrival · no online payment": "Płatność gotówką na miejscu · bez płatności online", "Cash on arrival": "Płatność gotówką na miejscu", "at": "o", "Sold out": "Brak miejsc", "Included pickup zones": "Strefy odbioru w cenie", "ID or passport required before the trip": "Przed wycieczką wymagany jest dowód lub paszport", "A valid ID or passport is mandatory for trip permit reasons. Please make sure you have it available before your experience.": "Do uzyskania zezwolenia wymagany jest ważny dowód lub paszport. Przygotuj go przed wycieczką.", "Preferred guide language": "Preferowany język przewodnika", "This excursion does not operate on the selected weekday. Choose another date.": "Ta wycieczka nie odbywa się w wybranym dniu tygodnia. Wybierz inną datę.", "Choose your transfer pickup area.": "Wybierz strefę odbioru.", "Do you require transfer to Hurghada marina?": "Czy potrzebujesz transferu do mariny w Hurghadzie?", "No": "Nie", "Yes": "Tak", "Select pickup area": "Wybierz strefę odbioru", "Transfer price is confirmed by WhatsApp for the selected area.": "Cena transferu dla wybranej strefy zostanie potwierdzona przez WhatsApp.", "Booking submission failed.": "Nie udało się wysłać rezerwacji.", "Valid diving license required": "Wymagane ważne uprawnienia nurkowe", "Every diver must hold a valid scuba diving license and bring proof on the trip.": "Każdy nurek musi posiadać ważne uprawnienia nurkowe i zabrać ze sobą dowód na wycieczkę.", "Minimum age: 9 years": "Minimalny wiek: 9 lat", "Every participant must be at least 9 years old on the day of the tour.": "Każdy uczestnik musi mieć ukończone 9 lat w dniu wycieczki.", "I confirm that every diver holds a valid scuba diving license and will bring proof on the trip.": "Potwierdzam, że każdy nurek posiada ważne uprawnienia nurkowe i zabierze ze sobą dowód na wycieczkę.", "I confirm that every participant is at least 9 years old.": "Potwierdzam, że wszyscy uczestnicy mają ukończone 9 lat.", "Optional extras": "Opcjonalne dodatki", "total per booking": "łącznie za rezerwację", "We'll use this number for booking confirmation and pickup details.": "Użyjemy tego numeru do potwierdzenia rezerwacji i szczegółów odbioru.", "Please enter a valid WhatsApp phone number including the country code.": "Podaj prawidłowy numer WhatsApp wraz z numerem kierunkowym kraju." });

Object.assign(arabicBookingCopy, { "Group price per person": "سعر المجموعة للشخص", "travelers": "مسافرين" });
Object.assign(chineseBookingCopy, { "Group price per person": "团体每人价格", "travelers": "位游客" });
Object.assign(polishBookingCopy, { "Group price per person": "Cena grupowa za osobę", "travelers": "os." });
const italianBookingCopy: Record<string, string> = {"Booking submission failed.": "Invio della prenotazione non riuscito.", "travelers": "viaggiatori", "Please select at least one adult.": "Seleziona almeno un adulto.", "This excursion does not operate on the selected weekday. Choose another date.": "Questa escursione non si svolge nel giorno della settimana selezionato. Scegli un'altra data.", "Choose your transfer pickup area.": "Scegli la zona di prelievo per il transfer.", "Every diver must hold a valid diving license for this booking.": "Per questa prenotazione ogni subacqueo deve possedere un brevetto valido.", "Every quad-tour participant must be at least 9 years old.": "Ogni partecipante al giro in quad deve avere almeno 9 anni.", "Please enter a valid WhatsApp phone number including the country code.": "Inserisci un numero WhatsApp valido, completo di prefisso internazionale.", "From": "Da", "person": "persona", "Clear local price · pickup confirmed after booking": "Prezzo locale chiaro · prelievo confermato dopo la prenotazione", "Date": "Data", "Sold out or not enough places for this group.": "Esaurito o posti insufficienti per questo gruppo.", "Available": "Disponibile", "places remaining": "posti rimasti", "Start time": "Orario di partenza", "Time": "Orario", "Valid diving license required": "Brevetto subacqueo valido obbligatorio", "Every diver must hold a valid scuba diving license and bring proof on the trip.": "Ogni subacqueo deve possedere un brevetto valido e portarlo con sé il giorno dell'uscita.", "Minimum age: 9 years": "Età minima: 9 anni", "Every participant must be at least 9 years old on the day of the tour.": "Ogni partecipante deve avere almeno 9 anni il giorno dell'escursione.", "Select your private boat": "Scegli la tua barca privata", "Extra hour": "Ora extra", "Select your package": "Scegli il tuo pacchetto", "Travelers and island entrance": "Viaggiatori e ingresso all'isola", "Adults": "Adulti", "entrance each": "ingresso ciascuno", "total per booking": "totale per prenotazione", "each": "ciascuno", "Group price per person": "Prezzo di gruppo a persona", "Youth (4–10)": "Ragazzi (4–10)", "Infants": "Neonati", "Free of charge": "Gratis", "Optional add-ons": "Extra facoltativi", "per person": "a persona", "Do you require transfer to Hurghada marina?": "Ti serve il transfer alla marina di Hurghada?", "No": "No", "Yes": "Sì", "Select pickup area": "Seleziona la zona di prelievo", "Optional extras": "Extra facoltativi", "Total": "Totale", "Cash on arrival · no online payment": "Contanti all'arrivo · nessun pagamento online", "Sold out": "Esaurito", "Book now": "Prenota ora", "Added to your trip cart.": "Aggiunta al carrello escursioni.", "Add to trip cart": "Aggiungi al carrello", "View cart": "Vedi il carrello", "at": "alle", "Cash on arrival": "Contanti all'arrivo", "Tell us about yourself": "Parlaci di te", "Required field": "Campo obbligatorio", "Full name": "Nome e cognome", "Enter your full name": "Inserisci nome e cognome", "Email address": "Indirizzo e-mail", "WhatsApp number": "Numero WhatsApp", "We'll use this number for booking confirmation and pickup details.": "Useremo questo numero per la conferma della prenotazione e i dettagli del prelievo.", "Pickup location": "Luogo di prelievo", "optional": "facoltativo", "Hotel name or full pickup address": "Nome dell'hotel o indirizzo completo di prelievo", "Required so we can confirm your pickup on WhatsApp.": "Necessario per confermare il prelievo su WhatsApp.", "ID or passport required before the trip": "Documento d'identità o passaporto richiesto prima dell'escursione", "A valid ID or passport is mandatory for trip permit reasons. Please make sure you have it available before your experience.": "Un documento d'identità o passaporto valido è obbligatorio per i permessi dell'escursione. Assicurati di averlo a disposizione prima dell'esperienza.", "I confirm that every diver holds a valid scuba diving license and will bring proof on the trip.": "Confermo che ogni subacqueo possiede un brevetto valido e lo porterà con sé.", "I confirm that every participant is at least 9 years old.": "Confermo che ogni partecipante ha almeno 9 anni.", "Preferred guide language": "Lingua preferita per la guida", "Special requests": "Richieste particolari", "Anything we should know?": "C'è qualcosa che dovremmo sapere?", "Before booking, please review our": "Prima di prenotare, consulta le nostre", "cancellation policy": "condizioni di cancellazione", "By submitting, you agree to our terms and conditions.": "Inviando la richiesta accetti i nostri termini e condizioni.", "Sending booking…": "Invio della prenotazione…", "Change date or travelers": "Modifica data o viaggiatori"};

export default function BookingForm({ tourName, tourSlug, destinationSlug = "hurghada", pickupZones = [], price, originalPrice, priceUnit, pricingMode = "per-person", duration, location, participantPricing, groupPricing, groupSize, availableTimes, ageBands, boatOptions, packageOptions, entrancePricing, bookingExtras = [], requiresMarinaTransferChoice = false, bookingLeadTime, currency = "USD", giftAdultPrice, operatingWeekdays, fulfillmentType = "hotel_pickup", meetingPoint }: BookingFormProps) {
  const idempotencyKey = useRef<string | null>(null);
  const router = useRouter();
  const searchParams = useSearchParams();
  const { formatPrice, language } = useSiteSettings();
  const { addItem } = useCart();
  const de = language === "de";
  const ru = language === "ru";
  const ar = language === "ar";
  const pl = language === "pl";
  const zh = language === "zh";
  const it = language === "it";
  const tr = (en: string, deText: string, ruText: string, arText = arabicBookingCopy[en] || en) => {
    if (en === "Travelers and island entrance" && !entrancePricing) return ar ? "المسافرون" : de ? "Reisende" : ru ? "Путешественники" : pl ? "Uczestnicy" : zh ? "出行人数" : it ? "Viaggiatori" : "Travelers";
    return de ? deText : ru ? ruText : ar ? arText : pl ? polishBookingCopy[en] || en : zh ? chineseBookingCopy[en] || en : it ? italianBookingCopy[en] || en : en;
  };
  const boatCapacityError = (capacity?: number) => de
    ? `Das gewählte Boot ist für höchstens ${capacity} Personen geeignet.`
    : ru
    ? `Выбранная лодка рассчитана максимум на ${capacity} пассажиров.`
    : ar
    ? `القارب المختار يتسع حتى ${capacity} ركاب.`
    : pl
    ? `Wybrana łódź mieści maksymalnie ${capacity} osób.`
    : zh
    ? `所选快艇最多可容纳 ${capacity} 位乘客。`
    : `The selected boat accepts up to ${capacity} passengers.`;
  const boatCapacityNotice = (capacity?: number) => de
    ? `Dieses Boot ist für höchstens ${capacity} Personen geeignet. Wähle ein größeres Boot oder verringere die Gruppengröße.`
    : ru
    ? `Эта лодка рассчитана максимум на ${capacity} пассажиров. Выберите лодку побольше или уменьшите группу.`
    : ar
    ? `يتسع هذا القارب حتى ${capacity} ركاب. اختر قارباً أكبر أو قلل عدد أفراد المجموعة.`
    : pl
    ? `Ta łódź mieści maksymalnie ${capacity} osób. Wybierz większą łódź lub zmniejsz liczbę uczestników.`
    : zh
    ? `此快艇最多可容纳 ${capacity} 位乘客。请选择更大的快艇或减少人数。`
    : `This boat accepts up to ${capacity} passengers. Choose a larger boat or reduce the group.`;
  const bookingSubmissionFailedText = tr("Booking submission failed.", "Buchung konnte nicht gesendet werden.", "Не удалось отправить бронирование.");
  const baseAdultPrice = participantPricing?.adults ?? Number(price || 0);
  const infantPrice = participantPricing?.infants;
  const times = availableTimes?.length ? availableTimes : ["Time confirmed by WhatsApp"];
  const [step, setStep] = useState<"select" | "checkout">("select");
  const [adults, setAdults] = useState(Math.min(30, Math.max(groupSize?.min ?? 1, Number(searchParams.get("guests")) || groupSize?.min || 1)));
  const [youth, setYouth] = useState(0);
  const [infants, setInfants] = useState(0);
  const minimumDate = minimumBookingDate(bookingLeadTime);
  const sharedDate = searchParams.get("date") || "";
  const initialDate = sharedDate >= minimumDate && isOperatingDate(sharedDate, operatingWeekdays) ? sharedDate : nextOperatingDate(minimumDate, operatingWeekdays);
  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState(times[0]);
  const timeChoices = startTimeChoices(availableTimes);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [hotel, setHotel] = useState("");
  const [guideLanguage, setGuideLanguage] = useState("English");
  const [message, setMessage] = useState("");
  const [selectedExtras, setSelectedExtras] = useState<string[]>([]);
  const [selectedBoatOption, setSelectedBoatOption] = useState(boatOptions?.[0]?.id || "");
  const [selectedPackageOption, setSelectedPackageOption] = useState(packageOptions?.[0]?.id || "");
  const [extraQuantities, setExtraQuantities] = useState<Record<string, number>>({});
  const [transferRequired, setTransferRequired] = useState(false);
  const [transferArea, setTransferArea] = useState("");
  const [transferTrip, setTransferTrip] = useState<ExcursionTransferTrip>("round_trip");
  const [divingLicenseConfirmed, setDivingLicenseConfirmed] = useState(false);
  const [quadMinimumAgeConfirmed, setQuadMinimumAgeConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [website, setWebsite] = useState("");
  const [cartMessage, setCartMessage] = useState("");
  const [availability, setAvailability] = useState<{ managed: boolean; soldOut?: boolean; forDate?: string; slots?: Array<{ remaining: number | null; start_time?: string | null; price_override?: number | string | null }> } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/availability?tour=${encodeURIComponent(tourSlug)}&date=${encodeURIComponent(date)}`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null).then((result) => setAvailability(result ? { ...result, forDate: date } : null)).catch(() => undefined);
    return () => controller.abort();
  }, [date, tourSlug]);

  const extraOptions = (upsells[tourSlug] || []).map(option => ({ ...option, price: optionalExtraPrice(option.price, currency) }));
  const selectedBoat = boatOptions?.find((option) => option.id === selectedBoatOption) ?? boatOptions?.[0];
  const selectedPackage = packageOptions?.find((option) => option.id === selectedPackageOption) ?? packageOptions?.[0];
  // A price set for this date in the admin replaces the normal rate; checkout applies the same rule.
  const datePrice = supportsDatePrice({ boatOptions, additionalPackages: packageOptions, groupPricing }) && availability?.forDate === date ? pickDatePrice(availability.slots, time) : undefined;
  const dateRates = datePriceRates(baseAdultPrice, participantPricing?.youth, datePrice);
  const youthPrice = selectedPackage?.youthPrice ?? dateRates.youth;
  const adultPrice = selectedPackage ? selectedPackage.price : groupRate(groupPricing, adults + youth) ?? dateRates.adult;
  const setDisplayedPrice = useTourPricing()?.setPrice;
  const displayedPrice = selectedBoat?.price ?? adultPrice;
  useEffect(() => { setDisplayedPrice?.(displayedPrice); }, [setDisplayedPrice, displayedPrice]);
  const requiresDivingLicense = tourSlug === "full-day-diving";
  const minimumAge = tourMinimumAge(tourSlug);
  const requiresQuadMinimumAge = minimumAge !== undefined;
  const quadTour = isQuadTour(tourSlug);
  const riderAge = {
    title: de ? `Mindestalter: ${minimumAge} Jahre` : ru ? `Минимальный возраст: ${minimumAge} лет` : ar ? `الحد الأدنى للعمر: ${minimumAge} سنوات` : pl ? `Minimalny wiek: ${minimumAge} lat` : zh ? `最低年龄：${minimumAge}岁` : it ? `Età minima: ${minimumAge} anni` : `Minimum age: ${minimumAge} years`,
    detail: de ? `Alle Reiter müssen am Tag des Ausritts mindestens ${minimumAge} Jahre alt sein. Kinder unter ${minimumAge} Jahren können nicht teilnehmen.` : ru ? `Всем всадникам в день прогулки должно быть не менее ${minimumAge} лет. Дети младше ${minimumAge} лет не допускаются.` : ar ? `يجب ألا يقل عمر كل راكب عن ${minimumAge} سنوات يوم الركوب. لا يمكن للأطفال دون ${minimumAge} سنوات المشاركة.` : pl ? `Każdy jeździec musi mieć w dniu jazdy co najmniej ${minimumAge} lat. Dzieci poniżej ${minimumAge} lat nie mogą uczestniczyć.` : zh ? `骑行当天每位骑手必须年满${minimumAge}岁。${minimumAge}岁以下儿童不能参加。` : it ? `Ogni cavaliere deve avere almeno ${minimumAge} anni il giorno della passeggiata. I bambini sotto i ${minimumAge} anni non possono partecipare.` : `Every rider must be at least ${minimumAge} years old on the day of the ride. Children under ${minimumAge} cannot join.`,
    confirm: de ? `Ich bestätige, dass alle Reiter mindestens ${minimumAge} Jahre alt sind.` : ru ? `Я подтверждаю, что всем всадникам не менее ${minimumAge} лет.` : ar ? `أؤكد أن عمر كل راكب لا يقل عن ${minimumAge} سنوات.` : pl ? `Potwierdzam, że każdy jeździec ma co najmniej ${minimumAge} lat.` : zh ? `我确认每位骑手均已年满${minimumAge}岁。` : it ? `Confermo che ogni cavaliere ha almeno ${minimumAge} anni.` : `I confirm that every rider is at least ${minimumAge} years old.`,
    error: de ? `Alle Reiter müssen mindestens ${minimumAge} Jahre alt sein.` : ru ? `Всем всадникам должно быть не менее ${minimumAge} лет.` : ar ? `يجب ألا يقل عمر كل راكب عن ${minimumAge} سنوات.` : pl ? `Każdy jeździec musi mieć co najmniej ${minimumAge} lat.` : zh ? `每位骑手必须年满${minimumAge}岁。` : it ? `Ogni cavaliere deve avere almeno ${minimumAge} anni.` : `Every rider must be at least ${minimumAge} years old.`,
  };
  const extrasTotal = extraOptions.filter((option) => selectedExtras.includes(option.id)).reduce((sum, option) => sum + option.price * (option.charge === "adult" ? adults : 1), 0);
  const configuredExtrasTotal = bookingExtras.reduce((sum, option) => sum + option.price * (extraQuantities[option.id] || 0), 0);
  const entranceTotal = entrancePricing ? adults * entrancePricing.adults + youth * entrancePricing.youth : 0;
  const participantTotal = selectedBoat
    ? selectedBoat.price + entranceTotal
    : pricingMode === "per-booking"
    ? adultPrice
    : adults * adultPrice + youth * (youthPrice ?? adultPrice) + infants * (infantPrice ?? 0);
  const transferQuote = transferRequired ? excursionTransferQuote(transferArea, adults + youth + infants, currency, transferTrip) : null;
  const total = participantTotal + extrasTotal + configuredExtrasTotal + (transferQuote?.amount || 0);
  const requestedPlaces = adults + youth + infants;
  const remainingPlaces = availability?.managed ? Math.max(...(availability.slots || []).map((slot) => slot.remaining ?? 9999), 0) : null;
  const unavailable = Boolean(availability?.soldOut || (remainingPlaces !== null && remainingPlaces < requestedPlaces));
  const invalidGroupSize = Boolean(groupSize && (adults + youth < groupSize.min || adults + youth > groupSize.max));
  const groupSizeNotice = groupSize ? `${groupSize.min}–${groupSize.max} ${tr("travelers", "Reisende", "чел.")}` : "";
  const boatOverCapacity = Boolean(selectedBoat && requestedPlaces > selectedBoat.capacity);
  const selectedWeekday = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T12:00:00Z`).getUTCDay() : -1;
  const unavailableWeekday = Boolean(operatingWeekdays?.length && !operatingWeekdays.includes(selectedWeekday));
  const upcomingDepartures = nextDepartures(minimumDate, operatingWeekdays);
  const meetingPointProduct = fulfillmentType === "meeting_point";
  const pickupOptional = destinationSlug === "jeddah";
  const showTransferChoice = offersExcursionTransfer({ destinationSlug, fulfillmentType, requiresMarinaTransferChoice });
  const transferText = transferCopy(language);
  const transferNotice = transferQuote ? (transferTrip === "one_way" ? transferText.pricedOneWay : transferText.priced) : transferText.notice;
  const transferTripText = transferTrip === "one_way" ? transferText.oneWay : transferText.roundTrip;
  const transferSummary = transferQuote ? `${transferQuote.cars} × ${formatPrice(String(transferQuote.unitPrice), currency)} = ${formatPrice(String(transferQuote.amount), currency)}` : "";
  const transferOptions = requiresMarinaTransferChoice ? marinaTransferAreas : excursionTransferAreas;
  const travelerText = de
    ? `${adults} Erwachsene${youthPrice !== undefined ? ` · ${youth} Kinder` : ""}${infantPrice !== undefined ? ` · ${infants} Kleinkinder` : ""}`
    : ru
      ? `${adults} взр.${youthPrice !== undefined ? ` · ${youth} дет.` : ""}${infantPrice !== undefined ? ` · ${infants} младен.` : ""}`
    : ar ? `${adults} بالغ${youthPrice !== undefined ? ` · ${youth} طفل` : ""}${infantPrice !== undefined ? ` · ${infants} رضيع` : ""}` : pl ? `${adults} dorosłych${youthPrice !== undefined ? ` · ${youth} dzieci` : ""}${infantPrice !== undefined ? ` · ${infants} niemowląt` : ""}` : zh ? `${adults} 位成人${youthPrice !== undefined ? ` · ${youth} 位儿童` : ""}${infantPrice !== undefined ? ` · ${infants} 位婴儿` : ""}` : it ? `${adults} ${adults === 1 ? "adulto" : "adulti"}${youthPrice !== undefined ? ` · ${youth} ragazzi` : ""}${infantPrice !== undefined ? ` · ${infants} neonati` : ""}` : `${adults} adult${adults === 1 ? "" : "s"}${youthPrice !== undefined ? ` · ${youth} youth` : ""}${infantPrice !== undefined ? ` · ${infants} infant${infants === 1 ? "" : "s"}` : ""}`;

  const bookingInput = {
          type: "tour", locale: language, customerName: name.trim(), phone, customerEmail: email.trim(),
          tourName, tourSlug, extras: selectedExtras, selectedBoatOption, selectedPackageOption, extraQuantities, transferRequired, transferArea, transferTrip, location: location || "Hurghada", duration: duration || "Please confirm",
          price: `${formatPrice(String(total), currency)} total`, date, guests: travelerText, hotel,
          message: `Time: ${time}\nGuide language: ${guideLanguage}${selectedBoat ? `\nBoat: ${selectedBoat.label}` : ""}${selectedPackage ? `\nPackage: ${selectedPackage.label}` : ""}${bookingExtras.some((option) => extraQuantities[option.id]) ? `\nQuantity extras: ${bookingExtras.filter((option) => extraQuantities[option.id]).map((option) => `${option.label} x${extraQuantities[option.id]}`).join(", ")}` : ""}${showTransferChoice ? `\nTrip transfer: ${transferRequired ? `Yes - ${transferArea} (${transferTrip === "one_way" ? "one way" : "round trip"})` : "No"}` : ""}${requiresDivingLicense ? "\nValid diving license: confirmed for every diver" : ""}${requiresQuadMinimumAge ? "\nQuad minimum age 9: confirmed for every participant" : ""}${selectedExtras.length ? `\nOptional extras: ${extraOptions.filter((option) => selectedExtras.includes(option.id)).map((option) => de ? option.de : ru ? option.ru : option.en).join(", ")}` : ""}${message ? `\nCustomer note: ${message}` : ""}`,
          adults, youth, infants,
          divingLicenseConfirmed,
          quadMinimumAgeConfirmed,
          website,
        };
  const salesCopy = bookingSalesCopy[language];
  const promo = usePromoCode(bookingInput, total, language, () => (idempotencyKey.current ||= crypto.randomUUID()));
  const referral = useReferralCode();
  const rewards = useReferralRewards(email, language);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (promo.busy || promo.needsApply) { setError(promo.message); return; }
    if (!adults) { setError(tr("Please select at least one adult.", "Bitte wähle mindestens einen Erwachsenen.", "Выберите хотя бы одного взрослого.")); return; }
    if (invalidGroupSize) return setError(groupSizeNotice);
    if (boatOverCapacity) { setError(boatCapacityError(selectedBoat?.capacity)); return; }
    if (unavailableWeekday) { setError(tr("This excursion does not operate on the selected weekday. Choose another date.", "Dieser Ausflug findet am gewählten Wochentag nicht statt. Wähle ein anderes Datum.", "Экскурсия не проводится в выбранный день недели. Выберите другую дату.")); return; }
    if (showTransferChoice && transferRequired && !transferArea) { setError(tr("Choose your transfer pickup area.", "Wähle den Abholbereich für den Transfer.", "Выберите зону трансфера.")); return; }
    if (requiresDivingLicense && !divingLicenseConfirmed) {
      setError(tr("Every diver must hold a valid diving license for this booking.", "Für diesen Tauchausflug muss jeder Taucher einen gültigen Tauchschein besitzen.", "Для этого погружения у каждого дайвера должен быть действующий сертификат."));
      return;
    }
    if (requiresQuadMinimumAge && !quadMinimumAgeConfirmed) {
      setError((quadTour ? tr("Every quad-tour participant must be at least 9 years old.", "Alle Teilnehmer der Quad-Tour müssen mindestens 9 Jahre alt sein.", "Каждому участнику тура на квадроциклах должно быть не менее 9 лет.") : riderAge.error));
      return;
    }
    const phoneCheck = validatePhoneNumber(phone, destinationSlug === "jeddah" ? "SA" : "EG");
    if (!phoneCheck.valid) {
      setError(tr("Please enter a valid WhatsApp phone number including the country code.", "Bitte gib eine gültige WhatsApp-Telefonnummer inklusive Landesvorwahl ein.", "Пожалуйста, введите действительный номер WhatsApp с кодом страны."));
      return;
    }
    setSubmitting(true); setError("");
    try {
      idempotencyKey.current ||= crypto.randomUUID();
      const response = await fetch("/api/bookings", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...bookingInput, idempotencyKey: idempotencyKey.current, phone: phoneCheck.e164, promoCode: promo.quote?.code,
          referralCode: referral.code || undefined,
          redeemReferralUnits: rewards.redemption?.units || undefined,
          referralVerificationToken: rewards.redemption?.token || undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || bookingSubmissionFailedText);
      trackEvent("booking_complete", { transaction_id: data.reference, value: Number(data.booking.amount), currency, item_name: tourName, booking_type: "tour" });
      if (data.referralDiscountPercent > 0) trackEvent("referral_discount_applied", { value: Number(data.referralDiscountAmount || 0), currency, percent: data.referralDiscountPercent });
      if (data.referralRewardUnitsRedeemed > 0) trackEvent("referral_reward_redeemed", { transaction_id: data.reference, percent: data.referralRewardUnitsRedeemed * 5 });
      if (data.referralCode) trackEvent("referred_booking_created", { transaction_id: data.reference });
      rewards.reset();
      try { window.sessionStorage.removeItem("drs_referral_redemption"); } catch { /* best-effort cleanup */ }
      if (!data.whatsappSent && data.whatsappUrl) window.open(data.whatsappUrl, "_blank", "noopener,noreferrer");
      window.sessionStorage.setItem(confirmationStorageKey(data.reference), JSON.stringify({
        reference: data.reference,
        tourSlug,
        customerName: name.trim(),
        serviceName: tourName,
        date,
        time,
        travelers: travelerText,
        total: Number(data.giftPaid) > 0
          ? `${formatPrice(String(data.amountDueOnArrival), currency)} · ${giftText(language).voucher} −${formatPrice(String(data.giftPaid), currency)}`
          : formatPrice(String(data.booking.amount), currency),
        customerEmailSent: Boolean(data.customerEmailSent),
        whatsappSent: Boolean(data.whatsappSent),
        bookingConfirmationPdf: String(data.bookingConfirmationPdf || ""),
      }));
      router.push(`${localePath(language, "/booking/confirmation")}?reference=${encodeURIComponent(data.reference)}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : bookingSubmissionFailedText);
    } finally { setSubmitting(false); }
  }

  function beginCheckout() {
    if (!adults) return setError(tr("Please select at least one adult.", "Bitte wähle mindestens einen Erwachsenen.", "Выберите хотя бы одного взрослого."));
    if (invalidGroupSize) return setError(groupSizeNotice);
    if (boatOverCapacity) return setError(boatCapacityError(selectedBoat?.capacity));
    if (unavailable || unavailableWeekday) return;
    if (showTransferChoice && transferRequired && !transferArea) return setError(tr("Choose your transfer pickup area.", "Wähle den Abholbereich für den Transfer.", "Выберите зону трансфера."));
    trackEvent("checkout_started", { value: total, currency, item_name: tourName, destination: destinationSlug });
    trackEvent("booking_start", { value: total, currency, item_name: tourName, booking_type: "tour" });
    setStep("checkout");
  }

  return (
    <div className="rounded-3xl border border-line bg-white p-5 shadow-xl sm:p-7">
      <BookingSteps current={step === "select" ? 1 : 2} language={language} onStepSelect={() => setStep("select")} />
      <div className="flex items-start justify-between gap-3"><div><p className="text-sm font-semibold text-muted">{tr("From", "Ab", "От")} {originalPrice && Number(originalPrice) > adultPrice ? <span className="mr-2 text-sm text-muted line-through">{formatPrice(originalPrice, currency)}</span> : null}<span className="text-2xl font-black text-ink">{formatPrice(String(adultPrice), currency)}</span> / {priceUnit || tr("person", "Person", "человека")}</p><p className="mt-1 text-sm font-medium text-emerald-700">{meetingPointProduct ? (ar ? "سعر واضح · نقطة التجمع موضحة قبل الحجز" : "Clear local price · meeting point shown before booking") : tr("Clear local price · pickup confirmed after booking", "Klarer lokaler Preis · Abholung nach Buchung bestätigt", "Понятная местная цена · трансфер подтверждается после бронирования")}</p><Link href={`${localePath(language, "/terms-conditions")}#cancellations`} className="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-ink underline-offset-4 hover:underline"><RotateCcw size={14} className="text-emerald-600" aria-hidden="true" />{freeCancellationText(language, freeCancellationHours(tourSlug))}</Link></div><ShieldCheck className="text-emerald-600" /></div>
      {step === "select" ? <>
        <div className="mt-6 space-y-4">
          <NextDateCards dates={upcomingDepartures} value={date} tourSlug={tourSlug} language={language} onSelect={(selectedDate) => { setDate(selectedDate); trackEvent("date_selected", { item_id: tourSlug, date: selectedDate, source: "next_available" }); }}/>
          <div className="block text-sm font-bold text-ink">{tr("Date", "Datum", "Дата")} <RequiredMark/><BookableDatePicker value={date} minimumDate={minimumDate} operatingWeekdays={operatingWeekdays} locale={language} onChange={(selectedDate) => { setDate(selectedDate); trackEvent("date_selected", { item_id: tourSlug, date: selectedDate }); }}/></div>
          {availability?.managed ? <p className={`rounded-xl p-3 text-sm font-bold ${unavailable ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800"}`}>{unavailable ? tr("Sold out or not enough places for this group.", "Ausverkauft oder nicht genügend Plätze für diese Gruppe.", "Нет мест или недостаточно мест для этой группы.") : remainingPlaces === 9999 ? tr("Available", "Verfügbar", "Доступно") : `${remainingPlaces} ${tr("places remaining", "Plätze verfügbar", "мест осталось")}`}</p> : null}
          {timeChoices.length ? <fieldset className="block"><legend className="text-sm font-bold text-ink">{tr("Start time", "Startzeit", "Время начала")} <RequiredMark/></legend><div role="radiogroup" aria-label={tr("Start time", "Startzeit", "Время начала")} className="mt-2 grid grid-cols-3 gap-2">{timeChoices.map((option) => <button key={option} type="button" role="radio" aria-checked={time === option} onClick={() => { setTime(option); trackEvent("time_selected", { item_id: tourSlug, time: option }); }} className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-3 text-sm font-bold transition focus:outline-none focus:ring-4 focus:ring-ocean-tint ${time === option ? "border-ocean-dark bg-ocean-dark text-white" : "border-line bg-white text-ink hover:border-ocean"}`}><Clock3 size={16} aria-hidden="true"/>{option}</button>)}</div></fieldset> : <label className="block text-sm font-bold text-ink">{tr("Time", "Uhrzeit", "Время")} <RequiredMark/><div className="relative mt-1"><Clock3 className="absolute left-3 top-3 text-muted" size={18}/><select required value={time} onChange={(event) => setTime(event.target.value)} className="w-full appearance-none rounded-xl border border-line bg-white px-10 py-3 font-medium text-ink outline-none transition focus:border-ocean focus:ring-4 focus:ring-ocean-tint">{times.map((option) => <option key={option}>{option === "Time confirmed by WhatsApp" ? tr(option, "Uhrzeit wird per WhatsApp bestätigt", "Время подтверждается в WhatsApp") : option}</option>)}</select><ChevronDown className="absolute right-3 top-3 text-muted" size={18}/></div></label>}
        </div>
        {requiresDivingLicense ? <div className="mt-5 rounded-2xl border border-ocean-soft bg-ocean-tint p-4 text-sm leading-6 text-ocean-dark"><p className="font-black">{tr("Valid diving license required", "Gültiger Tauchschein erforderlich", "Требуется действующий сертификат дайвера")}</p><p className="mt-1">{tr("Every diver must hold a valid scuba diving license and bring proof on the trip.", "Jeder Taucher muss einen gültigen Tauchschein besitzen und den Nachweis mitbringen.", "У каждого дайвера должен быть действующий сертификат для подводного плавания; документ нужно взять с собой в поездку.")}</p></div> : null}
        {requiresQuadMinimumAge ? <div className="mt-5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm leading-6 text-amber-950"><p className="font-black">{(quadTour ? tr("Minimum age: 9 years", "Mindestalter: 9 Jahre", "Минимальный возраст: 9 лет") : riderAge.title)}</p><p className="mt-1">{(quadTour ? tr("Every participant must be at least 9 years old on the day of the tour.", "Alle Teilnehmer müssen am Tag der Tour mindestens 9 Jahre alt sein.", "Каждому участнику должно быть не менее 9 лет в день тура.") : riderAge.detail)}</p></div> : null}
        {boatOptions?.length ? <fieldset className="mt-6 rounded-2xl border border-ocean-soft bg-ocean-tint/60 p-4"><legend className="px-1 text-sm font-black text-ink">{tr("Select your private boat", "Wähle dein privates Boot", "Выберите частную лодку")}</legend><div className="space-y-2">{boatOptions.map((option) => <label key={option.id} className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-white p-3 text-sm"><span className="flex items-center gap-3"><input type="radio" name="boat-option" checked={selectedBoatOption === option.id} onChange={() => setSelectedBoatOption(option.id)} className="accent-ocean-dark"/><span>{option.label}{option.extraHourPrice ? <small className="mt-1 block text-xs text-muted">{tr("Extra hour", "Zusätzliche Stunde", "Дополнительный час")}: {formatPrice(option.extraHourPrice)}</small> : null}</span></span><strong>{formatPrice(option.price)}</strong></label>)}</div></fieldset> : null}
        {packageOptions && packageOptions.length > 1 ? <fieldset className="mt-6 rounded-2xl border border-ocean-soft bg-ocean-tint/60 p-4"><legend className="px-1 text-sm font-black text-ink">{tr("Select your package", "Paket auswählen", "Выберите пакет")}</legend><div className="space-y-2">{packageOptions.map((option) => <label key={option.id} className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-white p-3 text-sm"><span className="flex items-center gap-3"><input type="radio" name="package-option" checked={selectedPackageOption === option.id} onChange={() => setSelectedPackageOption(option.id)} className="accent-ocean-dark"/><span>{option.label}</span></span><strong>{formatPrice(String(option.price), currency)}</strong></label>)}</div></fieldset> : null}
        <div className="mt-6 rounded-2xl border border-line bg-surface-muted/60 px-4"><p className="pt-4 text-sm font-bold text-ink">{tr("Travelers and island entrance", "Reisende und Insel-Eintritt", "Путешественники и вход на остров")}</p><Counter label={ageBands?.adults || tr("Adults", "Erwachsene", "Взрослые")} description={entrancePricing ? `${formatPrice(entrancePricing.adults)} ${tr("entrance each", "Eintritt pro Person", "билет за каждого")}` : pricingMode === "per-booking" ? `${formatPrice(String(adultPrice), currency)} ${tr("total per booking", "gesamt pro Buchung", "за всё бронирование")}` : `${formatPrice(String(adultPrice), currency)} ${tr("each", "pro Person", "за человека")}`} value={adults} onChange={setAdults}/>{groupPricing?.length ? <div className="pb-3 text-xs text-muted"><p className="font-bold text-ink">{tr("Group price per person", "Gruppenpreis pro Person", "Групповая цена за человека")}</p><ul className="mt-1 space-y-0.5">{groupTierRanges(groupPricing, groupSize).map((tier) => { const current = adults + youth >= tier.from && (tier.to === undefined || adults + youth <= tier.to); return <li key={tier.minTravelers} className={`flex justify-between ${current ? "font-bold text-ocean-dark" : ""}`}><span>{tier.label} {tr("travelers", "Reisende", "чел.")}</span><span>{formatPrice(String(tier.pricePerPerson), currency)}</span></li>; })}</ul></div> : null}{(entrancePricing || youthPrice !== undefined) && <Counter label={ageBands?.children || tr("Youth (4–10)", "Kinder (4–10)", "Дети (4–10)")} description={`${entrancePricing ? formatPrice(entrancePricing.youth) : formatPrice(String(youthPrice ?? 0), currency)} ${tr("each", "pro Kind", "за ребёнка")}`} value={youth} onChange={setYouth}/>} {infantPrice !== undefined && <Counter label={ageBands?.infants || tr("Infants", "Kleinkinder", "Младенцы")} description={tr("Free of charge", "Kostenlos", "Бесплатно")} value={infants} onChange={setInfants}/>} {invalidGroupSize ? <p className="pb-4 text-sm font-bold text-rose-700">{groupSizeNotice}</p> : null}{boatOverCapacity ? <p className="pb-4 text-sm font-bold text-rose-700">{boatCapacityNotice(selectedBoat?.capacity)}</p> : null}</div>
        {bookingExtras.length ? <fieldset className="mt-5 rounded-2xl border border-amber-200 bg-amber-50/60 p-4"><legend className="px-1 text-sm font-black text-ink">{tr("Optional add-ons", "Optionale Zusatzleistungen", "Дополнительные опции")}</legend>{bookingExtras.map((option) => <div key={option.id} className={`mt-2 rounded-xl bg-white px-3 transition ${(extraQuantities[option.id] || 0) > 0 ? "ring-2 ring-ocean-dark" : ""}`}><Counter label={option.label} description={`${formatPrice(option.price)} ${tr("per person", "pro Person", "за человека")}`} value={extraQuantities[option.id] || 0} onChange={(quantity) => setExtraQuantities((current) => ({ ...current, [option.id]: quantity }))}/></div>)}</fieldset> : null}
        {showTransferChoice ? (
          <fieldset className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
            <legend className="px-1 text-sm font-black text-ink">
              {requiresMarinaTransferChoice ? tr("Do you require transfer to Hurghada marina?", "Benötigst du einen Transfer zum Jachthafen Hurghada?", "Нужен ли вам трансфер до марины Хургады?") : transferText.title}
            </legend>
            <div className="mt-2 flex gap-5 text-sm">
              <label><input type="radio" name="trip-transfer" checked={!transferRequired} onChange={() => { setTransferRequired(false); setTransferArea(""); }} className="mr-2 accent-emerald-700"/>{tr("No", "Nein", "Нет")}</label>
              <label><input type="radio" name="trip-transfer" checked={transferRequired} onChange={() => setTransferRequired(true)} className="mr-2 accent-emerald-700"/>{tr("Yes", "Ja", "Да")}</label>
            </div>
            {transferRequired ? (
              <>
                <div role="radiogroup" aria-label={transferText.tripLegend} className="mt-3 grid grid-cols-2 gap-2 text-sm">
                  {(["round_trip", "one_way"] as const).map((trip) => (
                    <label key={trip} className={`flex cursor-pointer items-center justify-center gap-2 rounded-xl border bg-white p-2.5 font-bold ${transferTrip === trip ? "border-emerald-700 text-emerald-900 ring-2 ring-emerald-100" : "border-emerald-200 text-ink"}`}>
                      <input type="radio" name="trip-transfer-type" checked={transferTrip === trip} onChange={() => setTransferTrip(trip)} className="accent-emerald-700"/>
                      {trip === "one_way" ? transferText.oneWay : transferText.roundTrip}
                    </label>
                  ))}
                </div>
                <select aria-label={tr("Select pickup area", "Abholbereich auswählen", "Выберите зону трансфера")} required value={transferArea} onChange={(event) => setTransferArea(event.target.value)} className="mt-3 w-full rounded-xl border border-emerald-200 bg-white p-3 text-sm">
                  <option value="">{tr("Select pickup area", "Abholbereich auswählen", "Выберите зону трансфера")}</option>
                  {transferOptions.map((area) => {
                    const quote = excursionTransferQuote(area, 1, currency, transferTrip);
                    return <option key={area} value={area}>{area}{quote ? ` · ${formatPrice(String(quote.unitPrice), currency)} / ${transferTrip === "one_way" ? transferText.perCarOneWay : transferText.perCarRoundTrip}` : ""}</option>;
                  })}
                </select>
                <p className="mt-2 text-xs text-emerald-900">{transferNotice}</p>
              </>
            ) : null}
          </fieldset>
        ) : null}
        {extraOptions.length ? <fieldset className="mt-5 rounded-2xl border border-amber-200 bg-amber-50/60 p-4"><legend className="px-1 text-sm font-black text-ink">{tr("Optional extras", "Optionale Extras", "Дополнительные опции")}</legend>{extraOptions.map((option) => { const selected = selectedExtras.includes(option.id); return <label key={option.id} className={`mt-2 flex cursor-pointer items-center justify-between gap-3 rounded-xl border-2 bg-white p-3.5 text-sm transition ${selected ? "border-ocean-dark ring-2 ring-ocean-tint" : "border-transparent"}`}><span className="flex items-center gap-3"><input type="checkbox" checked={selected} onChange={(event) => setSelectedExtras((items) => event.target.checked ? [...items, option.id] : items.filter((item) => item !== option.id))} className="h-5 w-5 shrink-0 accent-ocean-dark" />{de ? option.de : ru ? option.ru : zh ? option.zh : option.en}</span><strong className="shrink-0 text-ocean-dark">+{formatPrice(String(option.price * (option.charge === "adult" ? adults : 1)), currency)}</strong></label>; })}</fieldset> : null}
        {transferRequired ? <p className="mt-3 text-sm text-emerald-900">{transferText.selected}: {transferArea || "—"} · {transferTripText}.{transferSummary ? ` ${transferSummary}.` : ""} {transferNotice}</p> : null}
        <div className="mt-5 flex items-end justify-between gap-3 border-t pt-5"><div className="min-w-0"><p className="font-bold text-ink">{tr("Total", "Gesamtpreis", "Итого")}</p><p className="text-xs text-muted">{tr("Cash on arrival · no online payment", "Barzahlung bei Ankunft · keine Online-Zahlung", "Оплата наличными по прибытии · без онлайн-оплаты")}</p></div><p className="shrink-0 whitespace-nowrap text-2xl font-black text-ink sm:text-3xl">{formatPrice(String(promo.total), currency)}</p></div>
        {unavailableWeekday ? <p role="alert" className="mt-3 rounded-xl bg-amber-50 p-3 text-sm font-bold text-amber-900">{tr("This excursion does not operate on the selected weekday. Choose another date.", "Dieser Ausflug findet am gewählten Wochentag nicht statt. Wähle ein anderes Datum.", "Экскурсия не проводится в выбранный день недели. Выберите другую дату.")}</p> : null}
        {tourSlug === "orange-bay" ? <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">{salesCopy.parkFee}</p> : null}
        <button disabled={unavailable || boatOverCapacity || unavailableWeekday || invalidGroupSize} type="button" onClick={beginCheckout} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-brand-orange-cta py-4 font-bold text-white hover:brightness-90 disabled:cursor-not-allowed disabled:bg-muted">{unavailable ? tr("Sold out", "Ausverkauft", "Мест нет") : tr("Book now", "Jetzt buchen", "Забронировать")} <Users size={18}/></button>
        <button type="button" onClick={() => {
          if (!adults) return setError(tr("Please select at least one adult.", "Bitte wähle mindestens einen Erwachsenen.", "Выберите хотя бы одного взрослого."));
          if (invalidGroupSize) return setError(groupSizeNotice);
          if (boatOverCapacity) return setError(boatCapacityError(selectedBoat?.capacity));
          if (showTransferChoice && transferRequired && !transferArea) return setError(tr("Choose your transfer pickup area.", "Wähle den Abholbereich für den Transfer.", "Выберите зону трансфера."));
          addItem({ tourSlug, tourName, destinationSlug, currency, date, time, adults, youth, infants, extras: selectedExtras, selectedBoatOption, selectedPackageOption, extraQuantities, transferRequired, transferArea, transferTrip, subtotal: total, requiresDivingLicense, requiresQuadMinimumAge });
          setCartMessage(tr("Added to your trip cart.", "Zum Reisewarenkorb hinzugefügt.", "Добавлено в корзину поездок.", "تمت الإضافة إلى سلة الرحلات."));
        }} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-ocean-soft bg-ocean-tint py-4 font-bold text-ocean-dark hover:bg-ocean-soft">{tr("Add to trip cart", "Zum Reisewarenkorb", "Добавить в корзину", "أضف إلى سلة الرحلات")} <ShoppingCart size={18}/></button>
        {cartMessage ? <p className="mt-3 text-center text-sm font-semibold text-emerald-700">{cartMessage} <Link href={localePath(language, "/cart")} className="underline">{tr("View cart", "Warenkorb ansehen", "Открыть корзину", "عرض السلة")}</Link></p> : null}
        {error && <p role="alert" className="mt-3 text-center text-sm text-rose-600">{error}</p>}
        {giftAdultPrice ? <GiftRequestForm tourSlug={tourSlug} tourName={tourName} adultPrice={giftAdultPrice} currency={currency} defaultCountry={destinationSlug === "jeddah" ? "SA" : "EG"} /> : null}
      </> : <form onSubmit={submit} aria-busy={submitting} className="mt-6 space-y-4">
        <input name="website" value={website} onChange={(event) => setWebsite(event.target.value)} tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
        {transferRequired ? <p className="text-sm text-emerald-900">{transferText.selected}: {transferArea} · {transferTripText}.{transferSummary ? ` ${transferSummary}.` : ""} {transferNotice}</p> : null}
        <div className="rounded-2xl border border-surface-muted bg-surface-muted p-4"><p className="font-bold text-ink">{tourName}</p><p className="mt-1 text-sm text-muted">{date} {tr("at", "um", "в")} {time} · {travelerText}</p><p className="mt-2 font-black text-ink">{formatPrice(String(promo.total), currency)} · {tr("Cash on arrival", "Barzahlung bei Ankunft", "оплата наличными по прибытии")}</p></div>
        {tourSlug === "orange-bay" ? <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">{salesCopy.parkFee}</p> : null}
        <p className="border-b pb-2 text-lg font-black text-ink">{tr("Tell us about yourself", "Deine Angaben", "Ваши данные")}</p>
        <p className="text-xs text-muted"><RequiredMark/> {tr("Required field", "Pflichtfeld", "Обязательное поле")}</p>
        <label className="block text-sm font-bold text-ink">{tr("Full name", "Vollständiger Name", "Полное имя")} <RequiredMark/><input required value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" className="mt-1 w-full rounded-xl border border-line bg-white p-3 font-normal text-ink outline-none placeholder:text-muted focus:border-ocean focus:ring-4 focus:ring-ocean-tint" placeholder={tr("Enter your full name", "Vollständigen Namen eingeben", "Введите имя и фамилию")} /></label>
        <label className="block text-sm font-bold text-ink">{tr("Email address", "E-Mail-Adresse", "Электронная почта")} <RequiredMark/><input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" className="mt-1 w-full rounded-xl border border-line bg-white p-3 font-normal text-ink outline-none placeholder:text-muted focus:border-ocean focus:ring-4 focus:ring-ocean-tint" placeholder="you@example.com" /></label>
        <label className="block text-sm font-bold text-ink">{tr("WhatsApp number", "WhatsApp-Nummer", "Номер WhatsApp")} <RequiredMark/><PhoneNumberInput
          defaultCountry={destinationSlug === "jeddah" ? "SA" : "EG"}
          value={phone}
          onChange={(next) => setPhone(next)}
          language={language}
          hasError={Boolean(error)}
          required
          ariaLabel={tr("WhatsApp number", "WhatsApp-Nummer", "Номер WhatsApp")}
          placeholder={destinationSlug === "jeddah" ? "5X XXX XXXX" : "10 1234 5678"}
        /><span className="mt-1 block text-xs font-normal text-muted">{tr("We'll use this number for booking confirmation and pickup details.", "Wir verwenden diese Nummer für die Buchungsbestätigung und Abholdetails.", "Мы используем этот номер для подтверждения бронирования и деталей трансфера.")}</span></label>
        {meetingPointProduct ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950"><p className="font-black">{ar ? "نقطة التجمع" : "Meeting point"}</p><p className="mt-1">{meetingPoint || (ar ? "سيتم تأكيد نقطة التجمع قبل الرحلة." : "The meeting point will be confirmed before the trip.")}</p><p className="mt-2 text-xs">{ar ? "لا يلزم إدخال عنوان فندق لهذه الرحلة." : "No hotel or pickup address is required for this trip."}</p></div> : <label className="block text-sm font-bold text-ink">{tr("Pickup location", "Abholort", "Место трансфера")} {pickupOptional ? <span className="font-normal text-muted">({tr("optional", "optional", "необязательно")})</span> : <RequiredMark/>}<div className="relative mt-1"><Hotel className="absolute left-3 top-3 text-muted" size={18}/><input required={!pickupOptional} value={hotel} onChange={(event) => setHotel(event.target.value)} className="w-full rounded-xl border border-line bg-white py-3 pl-10 pr-3 font-normal text-ink outline-none placeholder:text-muted focus:border-ocean focus:ring-4 focus:ring-ocean-tint" placeholder={tr("Hotel name or full pickup address", "Hotelname oder vollständige Abholadresse", "Название отеля или полный адрес")} /></div>{pickupOptional ? <span className="mt-1 block text-xs font-normal text-muted">{ar ? "اختياري للرحلات في السعودية؛ سنؤكد تفاصيل نقطة التجمع عبر واتساب." : "Optional for Saudi trips; meeting details are confirmed by WhatsApp."}</span> : pickupZones.length ? <span className="mt-1 block text-xs font-normal text-emerald-700">Included pickup zones: {pickupZones.join(", ")}.</span> : <span className="mt-1 block text-xs font-normal text-muted">{tr("Required so we can confirm your pickup on WhatsApp.", "Erforderlich, damit wir deine Abholung per WhatsApp bestätigen können.", "Нужно для подтверждения трансфера в WhatsApp.")}</span>}</label>}
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950"><p className="font-bold">{tr("ID or passport required before the trip", "Ausweis oder Reisepass vor dem Ausflug erforderlich", "Необходим документ, удостоверяющий личность, или паспорт")}</p><p className="mt-1">{tr("A valid ID or passport is mandatory for trip permit reasons. Please make sure you have it available before your experience.", "Für die Reisegenehmigung ist ein gültiger Ausweis oder Reisepass erforderlich. Bitte halte ihn vor dem Ausflug bereit.", "Для оформления разрешения на поездку необходим действующий документ, удостоверяющий личность, или паспорт. Пожалуйста, подготовьте его заранее.")}</p></div>
        {requiresDivingLicense ? <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-ocean-soft bg-ocean-tint p-4 text-sm leading-6 text-ocean-dark"><input type="checkbox" required checked={divingLicenseConfirmed} onChange={(event) => setDivingLicenseConfirmed(event.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-ocean-dark" /><span><strong>{tr("Valid diving license required", "Gültiger Tauchschein erforderlich", "Требуется действующий сертификат дайвера")} <RequiredMark/></strong><span className="mt-1 block">{tr("I confirm that every diver holds a valid scuba diving license and will bring proof on the trip.", "Ich bestätige, dass jeder Taucher einen gültigen Tauchschein besitzt und den Nachweis zum Ausflug mitbringt.", "Я подтверждаю, что у каждого дайвера есть действующий сертификат для подводного плавания, который он возьмёт с собой в поездку.")}</span></span></label> : null}
        {requiresQuadMinimumAge ? <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm leading-6 text-amber-950"><input type="checkbox" required checked={quadMinimumAgeConfirmed} onChange={(event) => setQuadMinimumAgeConfirmed(event.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-amber-700" /><span><strong>{(quadTour ? tr("Minimum age: 9 years", "Mindestalter: 9 Jahre", "Минимальный возраст: 9 лет") : riderAge.title)} <RequiredMark/></strong><span className="mt-1 block">{(quadTour ? tr("I confirm that every participant is at least 9 years old.", "Ich bestätige, dass alle Teilnehmer mindestens 9 Jahre alt sind.", "Я подтверждаю, что всем участникам не менее 9 лет.") : riderAge.confirm)}</span></span></label> : null}
        <label className="block text-sm font-bold text-ink">{tr("Preferred guide language", "Bevorzugte Sprache des Reiseführers", "Предпочитаемый язык гида")}<select value={guideLanguage} onChange={(event) => setGuideLanguage(event.target.value)} className="mt-1 w-full rounded-xl border border-line bg-white p-3 font-normal text-ink outline-none focus:border-ocean focus:ring-4 focus:ring-ocean-tint"><option>English</option><option>Arabic</option><option>German</option><option>Russian</option><option>Polish</option><option>Chinese</option></select></label>
        <label className="block text-sm font-bold text-ink">{tr("Special requests", "Besondere Wünsche", "Особые пожелания")} <span className="font-normal text-muted">({tr("optional", "optional", "необязательно")})</span><textarea value={message} onChange={(event) => setMessage(event.target.value)} className="mt-1 h-20 w-full rounded-xl border border-line bg-white p-3 font-normal text-ink outline-none placeholder:text-muted focus:border-ocean focus:ring-4 focus:ring-ocean-tint" placeholder={tr("Anything we should know?", "Gibt es etwas, das wir wissen sollten?", "Что нам нужно знать?")} /></label>
        <p className="rounded-xl border border-line bg-surface-muted p-3 text-xs leading-5 text-muted">{tr("Before booking, please review our", "Bitte lies vor der Buchung unsere", "Перед бронированием ознакомьтесь с")} <Link href={localePath(language, "/terms-conditions#cancellations")} target="_blank" className="font-bold text-ocean-dark underline">{tr("cancellation policy", "Stornierungsbedingungen", "правилами отмены")}</Link>. {tr("By submitting, you agree to our terms and conditions.", "Mit dem Absenden stimmst du unseren Allgemeinen Geschäftsbedingungen zu.", "Отправляя заявку, вы соглашаетесь с нашими условиями.")}</p>
        {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
        <details className="rounded-xl border border-line p-3" open={Boolean(promo.needsApply || promo.busy || promo.quote || referral.code || rewards.redemption)}>
          <summary className="cursor-pointer text-sm font-semibold text-ocean-dark">{salesCopy.discounts}</summary>
          <div className="mt-4 space-y-4">
            <ReferralRewardsField rewards={rewards} locale={language} disabled={submitting}/>
            <PromoCodeField promo={promo} locale={language} disabled={submitting}/>
            <ReferralCodeField referral={referral} locale={language} disabled={submitting}/>
          </div>
        </details>
        <button disabled={submitting} className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-orange-cta py-4 font-bold text-white hover:brightness-90 disabled:opacity-60">{submitting ? tr("Sending booking…", "Buchung wird gesendet…", "Отправка бронирования…") : `${salesCopy.submit} · ${formatPrice(String(promo.total), currency)}`} <MessageCircle size={18}/></button>
        <button type="button" onClick={() => setStep("select")} className="w-full text-sm font-semibold text-muted hover:text-ocean-dark">← {tr("Change date or travelers", "Datum oder Reisende ändern", "Изменить дату или гостей")}</button>
        <p className="text-center text-xs leading-5 text-muted">{salesCopy.afterSubmit}</p>
      </form>}
    </div>
  );
}

function RequiredMark() {
  return <span aria-hidden="true" className="text-rose-600">*</span>;
}
