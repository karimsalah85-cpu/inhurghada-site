// The proxy answers unknown URLs before React runs, so this page is plain HTML with
// inline styles. The locale comes from a fixed list; the requested path is never echoed.
type Copy = { title: string; text: string; tours: string; transfers: string; home: string };

const copy: Record<string, Copy> = {
  en: { title: "Page not found", text: "The requested Daily Red Sea page does not exist or has moved. Explore our trips instead.", tours: "Explore tours", transfers: "Book a transfer", home: "Return to the homepage" },
  ar: { title: "الصفحة غير موجودة", text: "هذه الصفحة غير موجودة أو تم نقلها. استكشف رحلاتنا بدلاً من ذلك.", tours: "استكشف الرحلات", transfers: "احجز تنقلاً", home: "العودة إلى الصفحة الرئيسية" },
  de: { title: "Seite nicht gefunden", text: "Diese Seite existiert nicht oder wurde verschoben. Entdecke stattdessen unsere Ausflüge.", tours: "Ausflüge entdecken", transfers: "Transfer buchen", home: "Zur Startseite" },
  ru: { title: "Страница не найдена", text: "Эта страница не существует или была перемещена. Посмотрите наши экскурсии.", tours: "Смотреть экскурсии", transfers: "Заказать трансфер", home: "На главную" },
  pl: { title: "Nie znaleziono strony", text: "Ta strona nie istnieje lub została przeniesiona. Zobacz nasze wycieczki.", tours: "Zobacz wycieczki", transfers: "Zarezerwuj transfer", home: "Strona główna" },
  zh: { title: "页面未找到", text: "您访问的页面不存在或已移动。欢迎浏览我们的旅游项目。", tours: "浏览旅游项目", transfers: "预订接送", home: "返回首页" },
  it: { title: "Pagina non trovata", text: "Questa pagina non esiste o è stata spostata. Scopri le nostre escursioni.", tours: "Scopri le escursioni", transfers: "Prenota un transfer", home: "Torna alla home" },
};

export function notFoundHtml(pathname: string) {
  const segment = pathname.split("/")[1] ?? "";
  const locale = Object.hasOwn(copy, segment) ? segment : "en";
  const text = copy[locale];
  const prefix = locale === "en" ? "" : `/${locale}`;
  return `<!doctype html><html lang="${locale}" dir="${locale === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${text.title} | Daily Red Sea</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#f1f4f4;color:#17252b;font-family:"Segoe UI",system-ui,-apple-system,Tahoma,Arial,sans-serif}
main{width:100%;max-width:560px;padding:48px 28px;text-align:center;background:#fff;border:1px solid #e2e8e8;border-radius:28px}
img{width:210px;height:auto}.code{margin:32px 0 0;font-weight:700;color:#076c78}h1{margin:8px 0 0;font-size:clamp(28px,6vw,38px);line-height:1.15}p{line-height:1.7;color:#5a6a71}
nav{display:flex;flex-wrap:wrap;gap:12px;justify-content:center;margin:28px 0 20px}a{color:#076c78;font-weight:700}nav a{padding:14px 22px;border-radius:999px;border:1px solid #076c78;text-decoration:none}nav a:first-child{background:#cb4133;border-color:#cb4133;color:#fff}a:focus-visible{outline:3px solid #087e8b;outline-offset:3px}
</style></head><body><main><img src="/brand/dailyredsea-wordmark.svg" width="633" height="98" alt="dailyredsea.com"><p class="code">404</p><h1>${text.title}</h1><p>${text.text}</p><nav><a href="${prefix}/tours">${text.tours}</a><a href="${prefix}/transfers">${text.transfers}</a></nav><a href="${prefix || "/"}">${text.home}</a></main></body></html>`;
}
