import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { toast } from "sonner";

import { api } from "@/lib/api";

import { useCommunityDirectory } from "./community-directory";

export const CreateCommunityForm = ({ onClose }: { onClose: () => void }) => {
  const navigate = useNavigate();
  const { refresh } = useCommunityDirectory();
  const [eligible, setEligible] = useState<boolean | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState<"private" | "public">("public");
  const [access, setAccess] = useState<"free" | "paid">("free");
  const [priceCents, setPriceCents] = useState(1000);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const { entitlement } = await api.billing.getEntitlements();
        if (active) {
          setEligible(entitlement.plan === "creator");
        }
      } catch {
        if (active) {
          setFormError(
            "Could not check your membership. Close this form and try again."
          );
        }
      }
    };
    load();
    return () => {
      active = false;
    };
  }, []);
  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) {
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const response = await api.community.create({
        access,
        description: description.trim() || null,
        name: name.trim(),
        priceCents: access === "paid" ? priceCents : null,
        slug: slug.trim().toLowerCase(),
        visibility,
      });
      await refresh();
      toast.success("Community created");
      await navigate({
        params: { slug: response.community.slug },
        to: "/communities/$slug",
      });
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : "Community could not be created"
      );
    }
    setSaving(false);
  };
  if (formError && eligible === null) {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-rose-900/50 p-5 text-sm text-rose-300"
      >
        {formError}
        <button type="button" onClick={onClose} className="ml-4 underline">
          Close
        </button>
      </div>
    );
  }
  if (eligible === null) {
    return (
      <output className="block p-5 text-sm text-zinc-400">
        Checking your membership…
      </output>
    );
  }
  if (!eligible) {
    return (
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5">
        <h2 className="font-semibold text-white">
          Create a home for your community
        </h2>
        <p className="mt-2 text-sm text-zinc-400">
          An active Creator plan is required to create a community. You can
          discover and join communities on any plan.
        </p>
        <div className="mt-4 flex gap-4">
          <Link
            to="/dashboard/settings"
            className="text-sm font-semibold text-emerald-400"
          >
            Manage membership →
          </Link>
          <button
            type="button"
            onClick={onClose}
            className="text-sm text-zinc-400"
          >
            Back to communities
          </button>
        </div>
      </div>
    );
  }
  return (
    <form
      className="grid gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 sm:grid-cols-2"
      onSubmit={create}
    >
      <label className="space-y-1 text-sm text-zinc-400">
        Name
        <input
          className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-white"
          minLength={2}
          onChange={(event) => setName(event.target.value)}
          required
          value={name}
        />
      </label>
      <label className="space-y-1 text-sm text-zinc-400">
        URL slug
        <input
          className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-white"
          onChange={(event) =>
            setSlug(event.target.value.replaceAll(/[^a-z0-9-]/giu, "-"))
          }
          pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
          required
          value={slug}
        />
      </label>
      <label className="space-y-1 text-sm text-zinc-400 sm:col-span-2">
        Description
        <textarea
          className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-white"
          maxLength={2000}
          onChange={(event) => setDescription(event.target.value)}
          rows={3}
          value={description}
        />
      </label>
      <label className="space-y-1 text-sm text-zinc-400">
        Access
        <select
          className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-white"
          onChange={(event) =>
            setAccess(event.target.value === "paid" ? "paid" : "free")
          }
          value={access}
        >
          <option value="free">Free</option>
          <option value="paid">Paid</option>
        </select>
      </label>
      {access === "paid" ? (
        <label className="space-y-1 text-sm text-zinc-400">
          Price (USD cents)
          <input
            className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-white"
            min={100}
            max={100_000}
            onChange={(event) => setPriceCents(Number(event.target.value))}
            required
            type="number"
            value={priceCents}
          />
        </label>
      ) : null}
      <label className="space-y-1 text-sm text-zinc-400">
        Visibility
        <select
          className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-white"
          value={visibility}
          onChange={(event) =>
            setVisibility(
              event.target.value === "private" ? "private" : "public"
            )
          }
        >
          <option value="public">Public — visible in discovery</option>
          <option value="private">Private — invite only</option>
        </select>
      </label>
      {formError && (
        <p role="alert" className="text-sm text-rose-300 sm:col-span-2">
          {formError}
        </p>
      )}
      <div className="flex gap-4 sm:col-span-2">
        <button
          className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 disabled:opacity-50"
          disabled={saving}
          type="submit"
        >
          {saving ? "Creating…" : "Create community"}
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={onClose}
          className="text-sm text-zinc-400"
        >
          Cancel
        </button>
      </div>
    </form>
  );
};
