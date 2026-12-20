import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

const isPrivate = createRouteMatcher(["/dashboard(.*)", "/qa(.*)"]);

export default clerkMiddleware(async (auth, request) => {
  if (isPrivate(request)) await auth.protect();
  if (request.nextUrl.pathname === "/" && (await auth()).userId) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }
});

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
