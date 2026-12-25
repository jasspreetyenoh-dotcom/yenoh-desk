// Inter is bundled with the app (not fetched from Google Fonts while building), so a failed
// font download can no longer break a deployment.
import "@fontsource-variable/inter/wght.css";
import { Suspense } from "react";
import IntroSplash from "@/components/IntroSplash";
import NavProgress from "@/components/NavProgress";
import ClickSpark from "@/components/ClickSpark";
import "./globals.css";

export const metadata = {
  title: "Yenoh Desk",
  description: "Yenoh's internal desk for tasks, team and attendance.",
  robots: { index: false, follow: false },
};

// Runs before the page paints: show the intro on the first open in this tab, skip it afterwards.
// Clients who open a private link (/p/...) never see it.
const INTRO_CHECK = `try{document.documentElement.dataset.intro=sessionStorage.getItem('yd-intro')||location.pathname.startsWith('/p/')?'done':'show'}catch(e){document.documentElement.dataset.intro='show'}`;

// Satoshi headings font, same as yenoh.in. It is added by script so it never holds up the page:
// a plain <link rel="stylesheet"> to another site blocks everything from showing until that site
// answers, which on a slow connection left Desk blank. Until it arrives, headings use Inter.
const SATOSHI = "https://api.fontshare.com/v2/css?f[]=satoshi@900,700,500,400&display=swap";
const FONT_LOAD = `(function(){var l=document.createElement('link');l.rel='stylesheet';l.href='${SATOSHI}';document.head.appendChild(l)})()`;

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: INTRO_CHECK }} />
        <link rel="preconnect" href="https://api.fontshare.com" />
        <link rel="preconnect" href="https://cdn.fontshare.com" crossOrigin="" />
        <script dangerouslySetInnerHTML={{ __html: FONT_LOAD }} />
        <noscript>
          <style>{".splash{display:none!important}"}</style>
          <link rel="stylesheet" href={SATOSHI} />
        </noscript>
      </head>
      <body>
        <IntroSplash />
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        <ClickSpark />
        {children}
      </body>
    </html>
  );
}
