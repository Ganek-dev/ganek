"use client";

/** Dark mode without app CSS: the inline colors are the light defaults and
 * this media query overrides them (`!important` beats the inline styles).
 * On a touch screen the button grows to 44px (DESIGN.md candidate target). */
const DARK_CSS = `@media (prefers-color-scheme: dark) {
  body[data-global-error] { background: #09090b !important; color: #fafafa !important; }
  body[data-global-error] [data-muted] { color: #a1a1aa !important; }
  body[data-global-error] button { border-color: #3f3f46 !important; color: #fafafa !important; }
}
@media (pointer: coarse) {
  body[data-global-error] button { height: 44px !important; }
}`;

/** Last-resort boundary: catches errors thrown by the root layout itself,
 * so it must render its own <html>/<body> and use no app CSS (globals.css
 * may not have loaded). Deliberately minimal and dependency-free. It can
 * sit under any page, a candidate's included, so it shows no platform
 * logo and says nothing about logs. */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <head>
        <meta name="color-scheme" content="light dark" />
        <style>{DARK_CSS}</style>
      </head>
      <body
        data-global-error=""
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: "system-ui, sans-serif",
          background: "#fafafa",
          color: "#18181b",
        }}
      >
        <div style={{ maxWidth: 380, textAlign: "center", padding: 24 }}>
          <h1 style={{ fontSize: 24, margin: "0 0 8px" }}>Something went wrong</h1>
          <p data-muted="" style={{ fontSize: 14.5, lineHeight: "22px", color: "#52525b" }}>
            Something went wrong on our side. It wasn&apos;t anything you did. Try again in a
            moment.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: 20,
              height: 40,
              padding: "0 18px",
              borderRadius: 6,
              border: "1.5px solid #d4d4d8",
              background: "transparent",
              color: "#18181b",
              fontSize: 13.5,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
