import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans } from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";

const ibmPlexSans = IBM_Plex_Sans({
  variable: "--font-ibm-plex-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Hollow — Media Extractor & Converter",
  description:
    "Extract and convert YouTube, Instagram, and Pinterest videos, audio, and images.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0a0a0c",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${ibmPlexSans.variable} min-h-dvh antialiased`}
    >
      <body
        className={`${ibmPlexSans.className} min-h-dvh flex flex-col selection:bg-white/20 selection:text-white`}
      >
        {children}
        <Toaster
          theme="dark"
          richColors
          position="bottom-right"
          toastOptions={{
            className: ibmPlexSans.className,
            classNames: {
              toast: "!items-center",
              content: "!min-w-0 !flex-1 !overflow-hidden",
              title: "!truncate !whitespace-nowrap",
              description: "!truncate !whitespace-nowrap",
              actionButton: "!shrink-0",
            },
          }}
        />
      </body>
    </html>
  );
}
