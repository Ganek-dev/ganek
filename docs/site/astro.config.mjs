import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";

// ganek.dev: static, self-contained. No analytics, no third-party requests -
// the same rule as the landing and the product. The Ganek fonts (Geist,
// Space Grotesk, JetBrains Mono) come from npm packages and are bundled.
export default defineConfig({
  site: "https://ganek.dev",
  integrations: [
    starlight({
      title: "Ganek docs",
      // The product's "Ganek." wordmark (frontend/src/components/Wordmark.tsx),
      // outlined from Space Grotesk 600 so it needs no font of its own.
      logo: {
        light: "./src/assets/wordmark-light.svg",
        dark: "./src/assets/wordmark-dark.svg",
        alt: "Ganek",
        replacesTitle: true,
      },
      description:
        "Self-host Ganek: careers page, skill screening quizzes and an ATS-lite, GDPR-ready.",
      social: [
        { icon: "github", label: "GitHub", href: "https://github.com/Ganek-dev/ganek" },
      ],
      editLink: { baseUrl: "https://github.com/Ganek-dev/ganek/edit/main/docs/site/" },
      sidebar: [
        {
          label: "Run it",
          items: [{ slug: "quickstart" }, { slug: "configuration" }, { slug: "self-hosting" }],
        },
        {
          label: "Work with it",
          items: [{ slug: "dashboard" }, { slug: "jobs-and-applicants" }, { slug: "scorecards" }, { slug: "roles" }],
        },
        {
          label: "Extend it",
          items: [{ slug: "question-packs" }, { slug: "api-embed" }, { slug: "ats-handoff" }],
        },
        {
          label: "Compliance pack",
          items: [{ autogenerate: { directory: "compliance" } }],
        },
      ],
      customCss: [
        "@fontsource-variable/geist",
        "@fontsource-variable/space-grotesk",
        "@fontsource-variable/jetbrains-mono",
        "./src/styles/custom.css",
      ],
      components: {
        Head: "./src/components/Head.astro",
        SocialIcons: "./src/components/SocialIcons.astro",
        EditLink: "./src/components/EditLink.astro",
      },
      // Git dates. The docs image is built from docs/ without git history,
      // where Starlight leaves the date out instead of guessing.
      lastUpdated: true,
      credits: false,
    }),
  ],
});
