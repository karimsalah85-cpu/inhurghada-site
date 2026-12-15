import { absoluteUrl, defaultSocialImage, siteName } from "@/lib/seo";
import { whatsappNumber } from "@/lib/contact";

export default function OrganizationSchema() {
  const organizationId = `${absoluteUrl()}#organization`;
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": ["TravelAgency", "Organization"],
        "@id": organizationId,
        name: siteName,
        url: absoluteUrl(),
        logo: absoluteUrl("/images/logo.png"),
        image: absoluteUrl(defaultSocialImage),
        email: "info@dailyredsea.com",
        telephone: `+${whatsappNumber}`,
        sameAs: [
          "https://www.facebook.com/profile.php?id=61592247695069",
          "https://www.instagram.com/dailyredsea/",
          "https://maps.app.goo.gl/n2DrWyR8eAAvP6d17",
        ],
        address: {
          "@type": "PostalAddress",
          addressLocality: "Hurghada",
          addressCountry: "EG",
        },
        areaServed: [
          { "@type": "City", name: "Hurghada", containedInPlace: { "@type": "Country", name: "Egypt" } },
          { "@type": "City", name: "Marsa Alam", containedInPlace: { "@type": "Country", name: "Egypt" } },
          { "@type": "City", name: "El Gouna", containedInPlace: { "@type": "Country", name: "Egypt" } },
          { "@type": "City", name: "Jeddah", containedInPlace: { "@type": "Country", name: "Saudi Arabia" } },
        ],
        contactPoint: {
          "@type": "ContactPoint",
          telephone: `+${whatsappNumber}`,
          contactType: "customer service",
          availableLanguage: ["English", "Arabic", "German", "Russian", "Polish", "Chinese", "Italian"],
        },
      },
      {
        "@type": "WebSite",
        "@id": `${absoluteUrl()}#website`,
        url: absoluteUrl(),
        name: siteName,
        description: "Red Sea tours and local experiences in Hurghada, Marsa Alam, El Gouna and Jeddah, including diving, boat trips, horse riding, desert adventures and private transfers.",
        inLanguage: ["en", "ar", "de", "ru", "pl", "zh", "it"],
        publisher: { "@id": organizationId },
      },
    ],
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }}
    />
  );
}
