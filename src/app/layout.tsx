import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { ThemeProvider } from "@/components/fewer";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

/** Canonical public host. One place: sitemap.ts and branding.ts default to
 *  the same string, and the metadata below (metadataBase, OG urls) resolves
 *  every relative asset through it. */
const SITE_URL =
  (process.env.NEXT_PUBLIC_HOME_URL ?? "https://fewer.directory").replace(/\/+$/, "") ||
  "https://fewer.directory";

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0b" },
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "fewer | Interactive Directory Graph Visualizer",
  description:
    "fewer turns any directory into an interactive graph you can explore, edit, organise and group, with 8 export formats, keyboard-first navigation, custom themes and real file system integration. Open source (AGPLv3), privacy-first.",
  keywords: [
    "fewer",
    "directory visualization",
    "file system graph",
    "React Flow",
    "Reingold-Tilford",
    "directory tree visualizer",
    "folder structure tool",
    "file explorer graph",
    "project structure viewer",
    "directory mapper",
    "interactive graph",
    "node-based UI",
    "TypeScript",
    "Next.js",
    "Tailwind CSS",
    "shadcn ui",
    "Zustand",
    "keyboard navigation",
    "file system access API",
    "SVG export",
    "PNG export",
    "codebase visualization",
    "directory analysis",
    "open source",
  ],
  authors: [{ name: "Yash Srivastava" }],
  icons: {
    icon: [
      { url: "/logo.svg", type: "image/svg+xml" },
      { url: "/logo-192.png", type: "image/png" },
    ],
    apple: [{ url: "/logo-192.png", type: "image/png" }],
  },
  manifest: "/manifest.json",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark tabular-nums" suppressHydrationWarning>
      <head>
        {/* Resource hints for third-party origins */}
        <link rel="preconnect" href="https://cdn.segment.com" />
        <link rel="preconnect" href="https://app.netlify.com" />
        <link rel="dns-prefetch" href="https://cdn.segment.com" />
        <link rel="dns-prefetch" href="https://app.netlify.com" />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased text-pretty bg-background text-foreground`}
      >
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[100] focus:px-4 focus:py-2 focus:bg-background focus:text-foreground focus:border focus:border-border focus:rounded-md focus:shadow-lg"
        >
          Skip to main content
        </a>
        <Script
          id="theme-init"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{
            __html: `(function(){var VARS={background:'--fewer-background',defaultText:'--fewer-text',subtleText:'--fewer-text-subtle',itemHover:'--fewer-item-hover',handle:'--fewer-handle',edge:'--fewer-edge',selectRing:'--fewer-select-ring',folderBg:'--fewer-folder-bg',folderBorder:'--fewer-folder-border',folderText:'--fewer-folder-text',folderIcon:'--fewer-folder-icon',fileBg:'--fewer-file-bg',fileText:'--fewer-file-text',fileSubtleText:'--fewer-file-subtle-text',fileBorder:'--fewer-file-border',fileIcon:'--fewer-file-icon'};var GRADS={background:'--fewer-background-gradient',folderBg:'--fewer-folder-bg-gradient',fileBg:'--fewer-file-bg-gradient'};function hexRgb(h){var m=/^#?([0-9a-fA-F]{6})$/.exec((h||'').trim());if(!m)return null;var n=parseInt(m[1],16);return{r:(n>>16)&255,g:(n>>8)&255,b:n&255}}function css(c,o){var rgb=hexRgb(c);if(!rgb)return c||'#000';var a=Math.min(1,Math.max(0,Math.round((Number(o)||1)*100)/100));if(a>=1){return '#'+rgb.r.toString(16).padStart(2,'0')+rgb.g.toString(16).padStart(2,'0')+rgb.b.toString(16).padStart(2,'0')}return 'rgba('+rgb.r+', '+rgb.g+', '+rgb.b+', '+a+')'}try{var S=!!window.__TAURI_INTERNALS__;var t=localStorage.getItem('fewer-theme')||(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.classList.toggle('dark',t==='dark');document.documentElement.style.colorScheme=t;document.documentElement.setAttribute('data-theme',t);if(t==='custom'){var raw=localStorage.getItem('fewer-custom-theme');if(raw){var th=JSON.parse(raw);var st=document.documentElement.style;for(var k in VARS){var c=th&&th[k];if(c&&c.color){var op=c.opacity;if(S&&(k==='folderBg'||k==='fileBg')){op=Math.max(op,0.92)}st.setProperty(VARS[k],css(c.color,op));var gv=GRADS[k];if(gv){if(c.gradientTo&&hexRgb(c.gradientTo)){var a=Math.min(360,Math.max(0,Math.round(Number(c.gradientAngle)||135)));st.setProperty(gv,'linear-gradient('+a+'deg,'+css(c.color,op)+','+css(c.gradientTo,op)+')')}else{st.removeProperty(gv)}}}}}}var LV=th&&th.cardBgByLevel;if(LV){var ls=st||document.documentElement.style;for(var lk=0;lk<2;lk++){var kn=lk?'file':'folder';var la=LV[kn]||[];for(var li=0;li<5;li++){var lv='--fewer-'+kn+'-bg-l'+li;var lgv=lv+'-gradient';var lc=la[li];if(lc&&lc.color){ls.setProperty(lv,css(lc.color,lc.opacity));if(lc.gradientTo&&hexRgb(lc.gradientTo)){var lga=Math.min(360,Math.max(0,Math.round(Number(lc.gradientAngle)||135)));ls.setProperty(lgv,'linear-gradient('+lga+'deg,'+css(lc.color,lc.opacity)+','+css(lc.gradientTo,lc.opacity)+')')}else{ls.removeProperty(lgv)}}else{ls.removeProperty(lv);ls.removeProperty(lgv)}}}}var us=JSON.parse(localStorage.getItem('fewer-user-settings')||'null');if(us&&typeof us==='object'&&'uiScale' in us){var sc=us.uiScale;var ust=document.documentElement.style;if(typeof sc==='number'&&isFinite(sc)){ust.setProperty('--ui-scale',String(sc))}else{ust.removeProperty('--ui-scale')}}var au=us&&us.a11y;if(au&&typeof au==='object'){var AM={highContrast:'a11y-contrast',solidSurfaces:'a11y-solid',reduceMotion:'a11y-reduce-motion',largeTargets:'a11y-targets',strongFocus:'a11y-focus'};var rt=document.documentElement;for(var ak in AM){rt.classList.toggle(AM[ak],au[ak]===true)}}}catch(e){}})();`,
          }}
        />
        <ThemeProvider>{children}<Toaster /></ThemeProvider>
      </body>
    </html>
  );
}
