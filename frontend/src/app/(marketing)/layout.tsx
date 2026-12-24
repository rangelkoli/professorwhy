import type { ReactNode } from "react";

import "./landing.css";

// ponytail: the marketing page carries no app CSS and no Clerk runtime, so it stays a static prerender
export default function MarketingLayout({ children }: { children: ReactNode }) {
  return children;
}
