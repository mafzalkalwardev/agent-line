import type { Metadata } from "next";
import type { ReactNode } from "react";
import { IBM_Plex_Sans } from "next/font/google";
import { Providers } from "@/components/providers";
import "./tokens.css";
import "./globals.css";

const body = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-body" });

const description =
  "Agent Line is a local calling desk for a Pakistani ecommerce brand. Seven to ten agents share one queue and answer from the browser. Voice uses a 10-SIM GSM gateway on the office LAN, and every call shows the real SIM that carried it.";
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://127.0.0.1:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "Agent Line",
  description,
  alternates: { canonical: "/" },
  openGraph: {
    title: "Agent Line",
    description,
    url: "/",
    type: "website",
    images: [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: "Agent Line order desk" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Agent Line",
    description,
    images: ["/twitter-image.png"],
  },
};

const themeBootstrap = `(function(){try{var k="agent-line-theme",t=localStorage.getItem(k);document.documentElement.dataset.theme=t==="light"?"light":"dark";}catch(e){document.documentElement.dataset.theme="dark";}})();`;

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Agent Line",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Windows, macOS, Linux",
  description,
  url: "https://github.com/mafzalkalwardev/agent-line",
  author: {
    "@type": "Person",
    name: "Muhammad Afzal Kalwar",
    url: "https://github.com/mafzalkalwardev",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
      </head>
      <body className={`${body.className} ${body.variable}`}>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
