"use client";

import { useEffect, useState, type ReactNode } from "react";
import { notFound } from "next/navigation";
import { isSocialGraphOn } from "@/lib/socialGraph/config";

export default function SocialGraphLayout({ children }: { children: ReactNode }) {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => setOn(isSocialGraphOn()), []);
  if (on === false) notFound();
  if (!on) return null;
  return <div className="relative min-h-full w-full bg-transparent [contain:inline-size]">{children}</div>;
}
