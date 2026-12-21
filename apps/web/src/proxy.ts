import { auth } from "@block-editor/auth";
import { NextResponse } from "next/server";

export default auth((req) => {
  // The dev editor harness (/dev/*) needs no sign-in; it 404s outside development.
  const devHarness = process.env.NODE_ENV === "development" && req.nextUrl.pathname.startsWith("/dev/");
  if (!req.auth && !devHarness && !req.nextUrl.pathname.startsWith("/api/")) {
    const signInUrl = new URL("/api/auth/signin", req.url);
    signInUrl.searchParams.set("callbackUrl", req.url);
    return NextResponse.redirect(signInUrl);
  }
});

export const config = {
  // /vendor serves public assets (the Paged.js polyfill, bundled fonts).
  matcher: ["/((?!api/auth|_next/static|_next/image|favicon.ico|vendor/).*)"],
};
