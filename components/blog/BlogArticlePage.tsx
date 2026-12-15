import type { Metadata } from "next";
import Image from "@/components/media/WatermarkedImage";
import Link from "next/link";
import { notFound } from "next/navigation";
import { blogPosts } from "@/data/blog-posts";
import { getLiveBlogPosts, getLiveTours } from "@/lib/live-content";
import { blogLanguageAlternates, localizeBlogPost } from "@/lib/blog-localization";
import { blogPath } from "@/lib/blog-languages";
import BlogInlineText from "@/components/blog/BlogInlineText";
import BlogBody from "@/components/blog/BlogBody";
import { relatedBlogPosts } from "@/lib/related-blog-posts";
import { absoluteUrl, blogMetaTitle, pageMetadata, siteName } from "@/lib/seo";
import { localePath } from "@/lib/i18n";
import { localizeTour } from "@/lib/tour-localization";
import TrackedExternalLink from "@/components/analytics/TrackedExternalLink";
import { whatsappUrl } from "@/lib/contact";

type BlogLocale = "en" | "de" | "ru" | "ar" | "pl" | "zh" | "it";

type PageProps = { params: Promise<{ slug: string }> };

const blogArticleCopy: Record<BlogLocale, {
  home: string; blog: string; bookExperience: string; viewDetails: string; from: string; perPerson: string;
  faqHeading: string; whatsapp: string; moreGuides: string; dateLocale: string;
}> = {
  en: {
    home: "Home", blog: "Blog", bookExperience: "Book the experience", viewDetails: "View details →",
    from: "From", perPerson: "per person", faqHeading: "Frequently asked questions", whatsapp: "Ask us on WhatsApp", moreGuides: "More guides", dateLocale: "en-US",
  },
  ar: {
    home: "الرئيسية", blog: "المدونة", bookExperience: "احجز التجربة", viewDetails: "عرض التفاصيل ←",
    from: "ابتداءً من", perPerson: "للشخص", faqHeading: "الأسئلة الشائعة", whatsapp: "تواصل معنا عبر واتساب", moreGuides: "المزيد من الأدلة", dateLocale: "ar-EG",
  },
  de: {
    home: "Startseite", blog: "Blog", bookExperience: "Erlebnis buchen", viewDetails: "Details ansehen →",
    from: "Ab", perPerson: "pro Person", faqHeading: "Häufig gestellte Fragen", whatsapp: "Frag uns auf WhatsApp", moreGuides: "Weitere Reiseführer", dateLocale: "de-DE",
  },
  ru: {
    home: "Главная", blog: "Блог", bookExperience: "Забронировать", viewDetails: "Подробнее →",
    from: "От", perPerson: "за человека", faqHeading: "Часто задаваемые вопросы", whatsapp: "Написать нам в WhatsApp", moreGuides: "Больше гидов", dateLocale: "ru-RU",
  },
  pl: {
    home: "Strona główna", blog: "Blog", bookExperience: "Zarezerwuj atrakcję", viewDetails: "Zobacz szczegóły →",
    from: "Od", perPerson: "za osobę", faqHeading: "Najczęściej zadawane pytania", whatsapp: "Napisz do nas na WhatsApp", moreGuides: "Więcej poradników", dateLocale: "pl-PL",
  },
  zh: {
    home: "首页", blog: "博客", bookExperience: "预订体验", viewDetails: "查看详情 →",
    from: "起价", perPerson: "每人", faqHeading: "常见问题", whatsapp: "通过 WhatsApp 联系我们", moreGuides: "更多指南", dateLocale: "zh-CN",
  },
  it: {
    home: "Home", blog: "Blog", bookExperience: "Prenota l'esperienza", viewDetails: "Vedi i dettagli →",
    from: "Da", perPerson: "a persona", faqHeading: "Domande frequenti", whatsapp: "Scrivici su WhatsApp", moreGuides: "Altre guide", dateLocale: "it-IT",
  },
};

export async function generateStaticParams() {
  return blogPosts.map((post) => ({ slug: post.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const post = (await getLiveBlogPosts()).find((item) => item.slug === slug);
  if (!post) return {};
  return { ...pageMetadata({ title: blogMetaTitle(post.title), description: post.metaDescription, path: blogPath(post.slug), image: post.heroImage }), alternates: { canonical: blogPath(post.slug), languages: blogLanguageAlternates(post.slug) } };
}

export async function LocalizedBlogArticle({ params, locale = "en" }: PageProps & { locale?: BlogLocale }) {
  const { slug } = await params;
  const copy = blogArticleCopy[locale];
  const [posts, tours] = await Promise.all([getLiveBlogPosts(), getLiveTours(locale)]);
  const rawPost = posts.find((item) => item.slug === slug);
  if (!rawPost) notFound();
  const post = localizeBlogPost(rawPost, locale);
  const hasGuideLinks = [post.intro, ...post.sections.flatMap((section) => section.body)].some((text) => /\]\([^)]*\/blog\//.test(text));
  const guides = hasGuideLinks ? [] : relatedBlogPosts(rawPost, posts, locale).map((guide) => localizeBlogPost(guide, locale));

  const relatedTours = post.relatedTourSlugs.map((tourSlug) => tours.find((tour) => tour.slug === tourSlug)).filter((tour) => tour !== undefined).map((tour) => localizeTour(tour, locale));

  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: copy.home, item: absoluteUrl(localePath(locale)) },
          { "@type": "ListItem", position: 2, name: copy.blog, item: absoluteUrl(localePath(locale, "/blog")) },
          { "@type": "ListItem", position: 3, name: post.title, item: absoluteUrl(blogPath(post.slug, locale)) },
        ],
      },
      {
        "@type": "Article",
        headline: post.title,
        description: post.metaDescription,
        image: absoluteUrl(post.heroImage),
        datePublished: post.publishedAt,
        mainEntityOfPage: absoluteUrl(blogPath(post.slug, locale)),
        author: { "@type": "Organization", name: siteName },
        publisher: { "@type": "Organization", name: siteName },
      },
      {
        "@type": "FAQPage",
        mainEntity: post.faqs.map((faq) => ({
          "@type": "Question",
          name: faq.question,
          acceptedAnswer: { "@type": "Answer", text: faq.answer },
        })),
      },
    ],
  };

  return (
    <main className="bg-surface-muted pb-20">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }} />
      <article className="mx-auto max-w-3xl px-6 py-16">
        <nav aria-label="Breadcrumb" className="text-sm text-muted">
          <Link href={localePath(locale)}>{copy.home}</Link>
          <span className="px-2">/</span>
          <Link href={localePath(locale, "/blog")}>{copy.blog}</Link>
        </nav>
        <p className="mt-6 text-sm text-muted">
          {new Date(post.publishedAt).toLocaleDateString(copy.dateLocale, { year: "numeric", month: "long", day: "numeric" })}
        </p>
        <h1 className="mt-3 text-4xl font-black sm:text-5xl">{post.title}</h1>
        <div className="relative mt-8 h-72 overflow-hidden rounded-[2rem]">
          <Image src={post.heroImage} alt={post.title} fill sizes="(max-width: 1024px) 100vw, 800px" className="object-cover" priority />
        </div>
        <p className="mt-8 text-lg leading-8 text-ink"><BlogInlineText text={post.intro} /></p>
        {post.sections.map((section) => (
          <section key={section.heading} className="mt-10">
            <h2 className="text-2xl font-black">{section.heading}</h2>
            <BlogBody paragraphs={section.body} />
          </section>
        ))}

        {relatedTours.length > 0 && (
          <section className="mt-12 rounded-3xl border border-ocean-soft bg-ocean-tint p-6">
            <h2 className="text-xl font-black text-ocean-dark">{copy.bookExperience}</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {relatedTours.map((tour) => (
                <Link key={tour.slug} href={localePath(locale, `/tours/${tour.slug}`)} className="rounded-2xl bg-white p-4 shadow-sm">
                  <p className="font-bold">{tour.title}</p>
                  <p className="mt-1 text-sm text-muted">{copy.from} {tour.originalPrice && Number(tour.originalPrice) > Number(tour.price) ? <span className="mr-1 line-through text-muted">${tour.originalPrice}</span> : null}${tour.price} {copy.perPerson}</p>
                  <span className="mt-2 inline-block text-sm font-bold text-ocean-dark">{copy.viewDetails}</span>
                </Link>
              ))}
            </div>
          </section>
        )}

        <section className="mt-12">
          <h2 className="text-2xl font-black">{copy.faqHeading}</h2>
          <div className="mt-6 space-y-5">
            {post.faqs.map((faq) => (
              <div key={faq.question} className="rounded-2xl bg-white p-5 shadow-sm">
                <p className="font-bold">{faq.question}</p>
                <p className="mt-2 leading-7 text-muted">{faq.answer}</p>
              </div>
            ))}
          </div>
        </section>

        {guides.length > 0 && (
          <section className="mt-12" aria-labelledby="related-guides">
            <h2 id="related-guides" className="text-2xl font-black">{copy.moreGuides}</h2>
            <ul className="mt-5 space-y-3">
              {guides.map((guide) => (
                <li key={guide.slug}><Link href={blogPath(guide.slug, locale)} className="font-semibold text-ocean-dark underline underline-offset-4">{guide.title}</Link></li>
              ))}
            </ul>
          </section>
        )}

        <div className="mt-10 flex flex-wrap gap-4">
          <TrackedExternalLink href={whatsappUrl()} event="whatsapp_click" eventData={{ placement: "blog_article" }} target="_blank" rel="noopener noreferrer" className="rounded-full bg-green-600 px-7 py-4 font-bold text-white">{copy.whatsapp}</TrackedExternalLink>
          <Link href={localePath(locale, "/blog")} className="rounded-full border px-7 py-4 font-bold">{copy.moreGuides}</Link>
        </div>
      </article>
    </main>
  );
}

export default function BlogArticlePage(props: PageProps) {
  return <LocalizedBlogArticle {...props} />;
}
