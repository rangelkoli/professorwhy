import LessonMarkdown from "@/components/lesson-markdown";
import type { TeachBackIdea, TeachBackResult } from "@/lib/lessons";

const TEACHBACK_STATUS: Record<TeachBackIdea["status"], string> = {
  present: "Present",
  missing: "Missing",
  contradicted: "Contradicted",
};

export function TeachBackFeedback({ result }: { result: TeachBackResult }) {
  return (
    <div role="status" aria-live="polite" className="mt-3">
      <p className="board-note">
        <strong className={result.score === 100 ? "marker-green" : "marker-red"}>
          Score: {result.score}%
        </strong>
      </p>
      <ul className="mt-1 space-y-1 text-sm">
        {result.ideas.map((item, index) => (
          <li key={index} className="flex gap-2">
            <span
              className={`shrink-0 font-medium ${
                item.status === "present" ? "marker-green" : "marker-red"
              }`}
            >
              {TEACHBACK_STATUS[item.status]}
            </span>
            <span className="text-pretty">
              <LessonMarkdown inline>{item.idea}</LessonMarkdown>
            </span>
          </li>
        ))}
      </ul>
      {result.followUp && (
        <p className="board-note mt-2">
          <strong className="marker-blue">One thing to think about:</strong>{" "}
          <LessonMarkdown inline>{result.followUp}</LessonMarkdown>
        </p>
      )}
    </div>
  );
}
