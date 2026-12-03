import { Navbar } from "@/components/navbar";
import { MyProfile } from "@/components/blackjack/my-profile";

export default function ProfilePage() {
  return (
    <>
      <Navbar />
      <main className="mx-auto max-w-5xl space-y-6 px-6 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">My Profile</h1>
        <MyProfile />
      </main>
    </>
  );
}
