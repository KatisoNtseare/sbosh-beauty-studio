"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { FiEye, FiEyeOff, FiLoader } from "react-icons/fi";
import { businessProfile } from "@/lib/brand";

const input =
  "min-h-11 w-full rounded-xl border border-pale-blush bg-surface px-3 text-sm text-dark-text focus:border-brand-pink focus:outline-none focus:ring-2 focus:ring-brand-pink/15 disabled:opacity-50";
const primaryBtn =
  "min-h-11 rounded-xl bg-strong-pink px-5 text-sm font-semibold text-charcoal transition-colors hover:bg-deep-berry disabled:cursor-not-allowed disabled:opacity-50";

export default function AdminLoginForm() {
  const router = useRouter();
  const submitLock = useRef(false);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLock.current) return;

    const form = event.currentTarget;
    const formData = new FormData(form);
    const email = formData.get("email");
    const password = formData.get("password");
    if (typeof email !== "string" || typeof password !== "string") {
      setError("Enter your email and password.");
      return;
    }

    submitLock.current = true;
    setSubmitting(true);
    setError("");
    let signedIn = false;

    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          typeof body === "object" &&
          body !== null &&
          "error" in body &&
          typeof body.error === "string"
            ? body.error
            : "Sign-in failed. Please try again.";
        throw new Error(message);
      }

      form.reset();
      router.replace("/admin");
      router.refresh();
      signedIn = true;
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Sign-in failed. Please try again.",
      );
    } finally {
      if (!signedIn) {
        submitLock.current = false;
        setSubmitting(false);
      }
    }
  }

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto bg-charcoal lg:grid lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-deep-berry p-14 text-charcoal lg:flex lg:flex-col lg:justify-between">
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(70%_60%_at_20%_0%,rgb(227_181_160/0.22),transparent)]"
        />
        <div className="relative">
          <p className="font-display text-5xl font-semibold tracking-[0.14em]">
            {businessProfile.logo}
          </p>
          <p className="mt-2 text-[10px] font-medium tracking-[0.4em] text-rose-gold">
            BEAUTY STUDIO
          </p>
        </div>
        <div className="relative">
          <p className="eyebrow text-rose-gold">Studio admin</p>
          <h2 className="mt-5 max-w-md font-display text-6xl font-semibold leading-[0.95]">
            Welcome back.
          </h2>
          <p className="mt-5 max-w-sm leading-7 text-charcoal/80">
            Manage bookings, services and opening hours, all in one calm place.
          </p>
        </div>
        <p className="relative text-xs text-charcoal/70">
          {businessProfile.name} · Studio admin
        </p>
      </div>
      <div className="flex min-h-full items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-md">
          <p className="mb-8 font-display text-3xl font-semibold tracking-[0.14em] text-deep-berry lg:hidden">
            {businessProfile.logo}
          </p>
          <p className="eyebrow mb-4 text-brand-pink">Studio admin</p>
          <h1 className="mb-8 font-display text-5xl font-semibold text-deep-berry">
            Sign in
          </h1>
          <label className="mb-4 block text-sm font-medium">
            Email
            <input
              type="email"
              name="email"
              autoComplete="username"
              required
              maxLength={254}
              className={`${input} mt-2`}
              disabled={submitting}
            />
          </label>
          <label className="mb-6 block text-sm font-medium">
            Password
            <span className="relative mt-2 block">
              <input
                type={showPassword ? "text" : "password"}
                name="password"
                autoComplete="current-password"
                required
                maxLength={1024}
                className={`${input} pr-12`}
                disabled={submitting}
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((visible) => !visible)}
                className="absolute inset-y-0 right-1 grid w-10 place-items-center rounded-lg text-deep-berry/70 hover:bg-pale-blush focus-visible:outline-2 focus-visible:outline-brand-pink"
                disabled={submitting}
              >
                {showPassword ? (
                  <FiEyeOff aria-hidden="true" size={18} />
                ) : (
                  <FiEye aria-hidden="true" size={18} />
                )}
              </button>
            </span>
          </label>
          <button
            type="submit"
            className={`${primaryBtn} flex w-full items-center justify-center gap-2`}
            disabled={submitting}
          >
            {submitting && (
              <FiLoader aria-hidden="true" className="animate-spin" size={17} />
            )}
            {submitting ? "Signing in…" : "Sign in"}
          </button>
          {error && (
            <p role="alert" className="mt-4 text-sm text-error">
              {error}
            </p>
          )}
        </form>
      </div>
    </div>
  );
}
