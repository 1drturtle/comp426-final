"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import type { inferRouterOutputs } from "@trpc/server";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth/provider";
import { AVATAR_BUCKET, avatarPath } from "@/lib/blackjack/constants";
import { createClient } from "@/lib/supabase/client";
import { trpc } from "@/lib/trpc/client";
import type { AppRouter } from "@/server/api/root";

type Profile = inferRouterOutputs<AppRouter>["blackjack"]["profile"];
type FormFeedback = { error: string } | { success: string };

const avatarTypes = ["image/png", "image/jpeg", "image/webp"];
const avatarSizeLimit = 2 * 1024 * 1024;

export function MyProfile() {
  const { user, isLoading, isConfigured } = useAuth();
  const profile = trpc.blackjack.profile.useQuery(undefined, { enabled: Boolean(user) });

  if (isLoading) return <p role="status">Loading your profile…</p>;
  if (!isConfigured) return <p role="alert">Account access is unavailable.</p>;
  if (!user || profile.error?.data?.code === "UNAUTHORIZED") {
    return (
      <Card>
        <p>
          <Link href="/login" className="font-semibold text-primary underline underline-offset-4">Log in</Link>
          {" to view your profile."}
        </p>
      </Card>
    );
  }
  if (profile.isError && profile.data?.id !== user.id) {
    return (
      <Card className="space-y-3">
        <p role="alert">Could not load your profile.</p>
        <Button onClick={() => void profile.refetch()}>Try again</Button>
      </Card>
    );
  }
  if (profile.data?.id !== user.id) return <p role="status">Loading your profile…</p>;

  return <ProfileDetails key={user.id} profile={profile.data} />;
}

function ProfileDetails({ profile }: { profile: Profile }) {
  const stats = [
    ["Chip balance", profile.chipBalance],
    ["Hands played", profile.gamesPlayed],
    ["Wins", profile.wins],
    ["Losses", profile.losses],
    ["Pushes", profile.pushes],
  ] as const;

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card className="space-y-4 md:col-span-2">
        <h2 className="text-xl font-semibold">Blackjack stats</h2>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {stats.map(([label, count]) => (
            <div key={label} className="space-y-1 rounded-md bg-muted p-3">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="text-xl font-semibold tabular-nums">{count.toLocaleString()}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <UsernameForm playerId={profile.id} username={profile.username ?? ""} />
      <AvatarForm profile={profile} />
    </div>
  );
}

function UsernameForm({ playerId, username }: { playerId: string; username: string }) {
  const utils = trpc.useUtils();
  const [draft, setDraft] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<FormFeedback | null>(null);
  const value = draft ?? username;
  const trimmed = value.trim();

  async function saveUsername(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !trimmed || trimmed === username || trimmed.length > 50) return;

    setPending(true);
    setFeedback(null);
    try {
      const { error } = await createClient().auth.updateUser({ data: { username: trimmed } });
      if (error) throw error;
      utils.blackjack.profile.setData(undefined, (profile) =>
        profile?.id === playerId ? { ...profile, username: trimmed } : profile);
      setDraft(null);
      void utils.blackjack.profile.invalidate();
      setFeedback({ success: "Username updated." });
    } catch (error) {
      setFeedback({ error: error instanceof Error ? error.message : "Could not update your username." });
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="space-y-4">
      <h2 className="text-xl font-semibold">Display name</h2>
      <form className="space-y-3" onSubmit={saveUsername}>
        <label htmlFor="profile-username" className="block text-sm font-medium">Username</label>
        <Input
          id="profile-username"
          autoComplete="username"
          required
          maxLength={50}
          disabled={pending}
          value={value}
          onChange={(event) => {
            setDraft(event.target.value);
            setFeedback(null);
          }}
        />
        <Button type="submit" disabled={pending || !trimmed || trimmed === username}>
          {pending ? "Saving…" : "Save username"}
        </Button>
        <Feedback feedback={feedback} />
      </form>
    </Card>
  );
}

function AvatarForm({ profile }: { profile: Profile }) {
  const utils = trpc.useUtils();
  const saveAvatar = trpc.blackjack.saveAvatar.useMutation();
  const [pending, setPending] = useState(false);
  const [revision, setRevision] = useState(0);
  const [feedback, setFeedback] = useState<FormFeedback | null>(null);

  async function uploadAvatar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const form = event.currentTarget;
    const file = new FormData(form).get("avatar");
    if (!(file instanceof File) || !avatarTypes.includes(file.type) || file.size === 0 || file.size > avatarSizeLimit) {
      setFeedback({ error: "Choose a PNG, JPEG, or WebP image up to 2 MiB." });
      return;
    }

    setPending(true);
    setFeedback(null);
    try {
      const { error } = await createClient().storage.from(AVATAR_BUCKET)
        .upload(avatarPath(profile.id), file, { upsert: true, contentType: file.type });
      if (error) throw error;
      const saved = await saveAvatar.mutateAsync();
      utils.blackjack.profile.setData(undefined, (current) =>
        current?.id === profile.id ? { ...current, avatarPath: saved.avatarPath } : current);
      setRevision((previous) => previous + 1);
      form.reset();
      setFeedback({ success: "Avatar updated." });
      void utils.blackjack.profile.invalidate();
    } catch (error) {
      setFeedback({ error: error instanceof Error ? error.message : "Could not update your avatar." });
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="space-y-4">
      <h2 className="text-xl font-semibold">Avatar</h2>
      <AvatarPreview
        key={`${profile.avatarPath}:${revision}`}
        path={profile.avatarPath}
        username={profile.username}
      />
      <form className="space-y-3" onSubmit={uploadAvatar}>
        <label htmlFor="profile-avatar" className="block text-sm font-medium">Choose an image</label>
        <Input
          id="profile-avatar"
          name="avatar"
          type="file"
          accept={avatarTypes.join(",")}
          aria-describedby="avatar-formats"
          required
          disabled={pending}
          onChange={() => setFeedback(null)}
        />
        <p id="avatar-formats" className="text-sm text-muted-foreground">PNG, JPEG, or WebP, up to 2 MiB.</p>
        <Button type="submit" disabled={pending}>{pending ? "Uploading…" : "Upload avatar"}</Button>
        <Feedback feedback={feedback} />
      </form>
    </Card>
  );
}

function AvatarPreview({ path, username }: { path: string | null; username: string | null }) {
  const [preview, setPreview] = useState<string>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!path) return;

    const controller = new AbortController();
    let objectUrl: string | undefined;
    async function loadAvatar(avatar: string) {
      try {
        const { data, error } = await createClient().storage.from(AVATAR_BUCKET)
          .download(avatar, {}, { cache: "no-store", signal: controller.signal });
        if (controller.signal.aborted) return;
        if (error) throw error;
        objectUrl = URL.createObjectURL(data);
        setPreview(objectUrl);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void loadAvatar(path);
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path]);

  const initials = Array.from(username?.trim() || "?").slice(0, 2).join("").toUpperCase();
  return (
    <>
      <div className="grid size-20 place-items-center overflow-hidden rounded-full bg-muted text-xl font-semibold">
        {preview && !failed ? (
          <Image
            src={preview}
            alt="Your avatar"
            width={80}
            height={80}
            unoptimized
            className="size-full object-cover"
            onError={() => setFailed(true)}
          />
        ) : <span aria-hidden="true">{initials}</span>}
      </div>
      {failed && <p role="status" className="text-sm text-muted-foreground">Could not load your avatar.</p>}
    </>
  );
}

function Feedback({ feedback }: { feedback: FormFeedback | null }) {
  if (!feedback) return null;
  if ("error" in feedback) return <p role="alert" className="text-sm text-destructive">{feedback.error}</p>;
  return <p role="status" className="text-sm text-muted-foreground">{feedback.success}</p>;
}
