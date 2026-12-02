"use client";

import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/lib/auth/provider";

export function Navbar() {
  const { user, isLoading, signOut } = useAuth();
  const [error, setError] = useState("");

  async function handleSignOut() {
    try {
      await signOut();
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not log out.");
    }
  }

  return (
    <header className="border-b bg-card">
      <nav
        aria-label="Main navigation"
        className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-6 py-4"
      >
        <Link href="/" className="font-semibold tracking-tight">
          Blackjack with Friends
        </Link>
        {isLoading ? null : user ? (
          <button
            onClick={handleSignOut}
            className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Log out
          </button>
        ) : (
          <Link
            href="/login"
            className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Log in
          </Link>
        )}
      </nav>
      {error && (
        <p
          role="alert"
          className="mx-auto max-w-5xl px-6 pb-3 text-sm text-destructive"
        >
          {error}
        </p>
      )}
    </header>
  );
}
