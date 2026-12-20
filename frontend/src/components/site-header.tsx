"use client";

import { SignInButton, SignUpButton, UserButton, Show } from "@clerk/nextjs";
import { usePathname } from "next/navigation";
import Image from "next/image";

import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";

export function SiteHeader() {
  const pathname = usePathname();
  if (pathname.startsWith("/dashboard")) return null;

  return (
    <header className="flex items-center justify-between border-b border-border px-6 py-3">
      {/* A full load, so the landing page never inherits the app stylesheet from a soft navigation. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className="flex items-center gap-2">
        <Image src="/logo.svg" alt="" width={32} height={32} />
        <span className="text-sm font-medium">professorwhy</span>
      </a>
      <div className="flex items-center gap-3">
        <ThemeToggle />
        <Show when="signed-out">
          <SignInButton>
            <Button variant="ghost" size="sm">
              Sign in
            </Button>
          </SignInButton>
          <SignUpButton>
            <Button size="sm">Sign up</Button>
          </SignUpButton>
        </Show>
        <Show when="signed-in">
          <UserButton />
        </Show>
      </div>
    </header>
  );
}
