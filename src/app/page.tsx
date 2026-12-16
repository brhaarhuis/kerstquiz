"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Brand, FairyLights, Snow } from "@/components/Decorations";

export default function JoinPage() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);

  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-6 py-16">
      <Snow />
      <FairyLights />
      <div className="relative z-10 w-full max-w-sm text-center animate-rise">
        <Brand size="lg" />
        <p className="mt-3 text-cream/70">Doe mee met de quiz op het grote scherm.</p>
        <form
          className="glass mt-10 space-y-4 rounded-3xl p-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (clean.length === 6) router.push(`/p/${clean}`);
          }}
        >
          <label htmlFor="code" className="label text-left">
            Deelnamecode
          </label>
          <input
            id="code"
            className="input text-center font-display text-4xl tracking-[0.35em] uppercase"
            inputMode="text"
            autoComplete="off"
            autoCapitalize="characters"
            placeholder="ABC123"
            value={clean}
            onChange={(e) => setCode(e.target.value)}
          />
          <button type="submit" className="btn btn-gold w-full py-4 text-lg" disabled={clean.length !== 6}>
            Meedoen
          </button>
        </form>
        <p className="mt-6 text-sm text-cream/50">Of scan de QR-code op het grote scherm.</p>
      </div>
      <Link href="/host" className="absolute bottom-5 z-10 text-sm text-cream/40 hover:text-cream/80">
        Quizmaster
      </Link>
    </main>
  );
}
