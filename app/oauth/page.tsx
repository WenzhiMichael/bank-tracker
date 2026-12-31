"use client";
import LinkBank from "@/components/link-bank";
export default function OAuthReturn() {
  return (
    <main className="oauth-page">
      <LinkBank resume onComplete={() => window.location.replace("/")} />
    </main>
  );
}
