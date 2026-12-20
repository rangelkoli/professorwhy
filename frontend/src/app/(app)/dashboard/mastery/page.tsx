import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Mastery" };

export default function MasteryPage() {
  redirect("/dashboard/knowledge");
}
