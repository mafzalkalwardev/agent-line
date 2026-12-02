import { Suspense } from "react";
import { Desk } from "@/components/desk";

export default function HomePage() {
  return (
    <Suspense fallback={<main className="desk">Opening the desk…</main>}>
      <Desk />
    </Suspense>
  );
}
