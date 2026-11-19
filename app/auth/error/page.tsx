import Link from "next/link";

export default function ConfirmationErrorPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 px-6">
      <h1 className="text-2xl font-semibold">Could not confirm your email</h1>
      <p className="text-muted-foreground">The link may have expired or was opened in a different browser. Please try signing up again or log in if your email is already confirmed.</p>
      <Link href="/login" className="font-semibold text-primary underline underline-offset-4">Go to log in</Link>
    </main>
  );
}
