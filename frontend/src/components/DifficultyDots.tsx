/** 5-dot difficulty scale from the design handoff (screen 09): filled dots =
 *  level. One neutral ramp from the design tokens (g600 on g300), the same
 *  in every surface that shows a level: no green / amber / red, so a hard
 *  question never reads as a bad one and dark mode keeps medium and hard
 *  apart. The level itself is screen-reader text, not a visible "d3". */

export function DifficultyDots({ level }: { level: number }) {
  return (
    <span
      role="img"
      aria-label={`Difficulty ${level} of 5`}
      title={`Difficulty ${level}/5`}
      className="inline-flex items-center gap-0.5"
    >
      {[1, 2, 3, 4, 5].map((dot) => (
        <span
          key={dot}
          className={`h-1.5 w-1.5 rounded-full ${dot <= level ? "bg-g600" : "bg-g300"}`}
        />
      ))}
    </span>
  );
}
