import { notFound } from "next/navigation";

import { Classroom } from "@/components/classroom";

// A fixture copy of the classroom for screenshots and review, the same shape as the other /qa
// pages. It never ships: the production build answers 404 here.
export default function ClassroomQa() {
  if (process.env.NODE_ENV === "production") notFound();

  return (
    <main className="flex h-[calc(100dvh-57px)] min-h-0 flex-col overflow-hidden bg-[#fbf7ef]">
      <Classroom
        projectId="qa"
        projectTitle="Photosynthesis"
        topic={{
          id: "light-reactions",
          title: "Light reactions",
          body: "Chlorophyll splits water, releases oxygen, and charges ATP and NADPH.",
        }}
      />
    </main>
  );
}
