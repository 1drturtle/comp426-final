import { Navbar } from "@/components/navbar";

export default function Home() {
  return (
    <>
      <Navbar />
      <main className="mx-auto flex min-h-[70vh] max-w-3xl flex-col justify-center gap-4 px-6">
        <h1 className="text-4xl font-semibold tracking-tight">Blackjack with Friends</h1>
        <p className="text-muted-foreground">A place to play together.</p>
      </main>
    </>
  );
}
