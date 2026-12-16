import { Gabarito } from "next/font/google";
import type { ReactNode } from "react";

import "./landing.css";

const gabarito = Gabarito({
  variable: "--font-gabarito",
  subsets: ["latin"],
});

// ponytail: the marketing page carries no app CSS and no Clerk runtime, so it stays a static prerender
export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div className={gabarito.variable} style={{ display: "contents" }}>
      {children}
    </div>
  );
}
