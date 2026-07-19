import { createFileRoute, Link } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  BookOpen,
  Brain,
  CalendarCheck,
  FileDown,
  MessagesSquare,
  Sparkles,
  Timer,
  Youtube,
  Zap,
} from "lucide-react";

const SITE_URL = "https://quizforgeapp.lovable.app";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "QuizForge — AI Study Hub for College Students" },
      {
        name: "description",
        content:
          "Turn YouTube lectures into notes, flashcards & quizzes. Grounded AI Q&A, SM-2 spaced repetition, planner + Pomodoro — all in one workspace.",
      },
      { property: "og:title", content: "QuizForge — AI Study Hub for College Students" },
      {
        property: "og:description",
        content:
          "Turn YouTube lectures into notes, flashcards & quizzes. Grounded AI Q&A, SM-2 spaced repetition, planner + Pomodoro — all in one workspace.",
      },
      { property: "og:url", content: `${SITE_URL}/` },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "QuizForge" },
    ],
    links: [{ rel: "canonical", href: `${SITE_URL}/` }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "WebSite",
              name: "QuizForge",
              url: SITE_URL,
              description:
                "AI Study Hub for college students — YouTube-to-notes, flashcards, quizzes and spaced repetition.",
              potentialAction: {
                "@type": "SearchAction",
                target: `${SITE_URL}/quizzes?q={search_term_string}`,
                "query-input": "required name=search_term_string",
              },
            },
            {
              "@type": "Organization",
              name: "QuizForge",
              url: SITE_URL,
              founder: { "@type": "Person", name: "C R Renuka" },
            },
          ],
        }),
      },
    ],
  }),
  component: LandingPage,
});

const features = [
  { icon: Youtube, title: "YouTube → Study Kit", body: "Paste any lecture link. Get an AI summary, flashcards and an auto-graded quiz in seconds." },
  { icon: MessagesSquare, title: "Grounded AI Q&A", body: "Ask any doubt from the video — answers cite exact transcript timestamps you can jump to." },
  { icon: Brain, title: "SM-2 Spaced Repetition", body: "Flashcards resurface right before you'd forget them. Personalized per card, not per deck." },
  { icon: Zap, title: "Mixed-format quizzes", body: "MCQ, multi-select and numeric — graded server-side with per-question explanations." },
  { icon: CalendarCheck, title: "AI Study Planner", body: "Tell the coach your exam date and weak topics. Get a day-by-day checkable plan." },
  { icon: Timer, title: "Focus Pomodoro", body: "Custom focus/break intervals wired to your plan tasks. Sound + vibration alerts." },
  { icon: FileDown, title: "Offline exports", body: "Download notes & flashcards as PDF, CSV (Anki) or Markdown. Study without wifi." },
  { icon: BookOpen, title: "Streak & analytics", body: "Weekly progress, study streak and 'practice next' suggestions from your weakest subjects." },
];

const stats = [
  { k: "12+", v: "Flashcards / video" },
  { k: "8", v: "Auto quiz questions" },
  { k: "SM-2", v: "Spaced repetition" },
  { k: "0", v: "Critical vulns" },
];

const fadeUp = {
  hidden: { opacity: 0, y: 24 },
  show: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.06, duration: 0.5, ease: [0.22, 1, 0.36, 1] as const },
  }),
};

function LandingPage() {
  return (
    <>
      <Header />

      {/* HERO */}
      <section className="relative overflow-hidden">
        {/* animated gradient blobs */}
        <motion.div
          aria-hidden
          className="pointer-events-none absolute -top-32 -left-24 h-96 w-96 rounded-full bg-primary/25 blur-3xl"
          animate={{ x: [0, 40, 0], y: [0, 30, 0] }}
          transition={{ duration: 14, repeat: Infinity, ease: "easeInOut" }}
        />
        <motion.div
          aria-hidden
          className="pointer-events-none absolute -bottom-24 -right-24 h-96 w-96 rounded-full bg-chart-4/25 blur-3xl"
          animate={{ x: [0, -30, 0], y: [0, -20, 0] }}
          transition={{ duration: 16, repeat: Infinity, ease: "easeInOut" }}
        />
        <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_50%_at_50%_0%,hsl(var(--primary)/0.12),transparent)]" />

        <div className="mx-auto max-w-6xl px-4 py-20 text-center md:py-28">
          <motion.span
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-secondary/60 px-3 py-1 text-xs text-muted-foreground backdrop-blur"
          >
            <Sparkles className="h-3 w-3 text-primary" /> Built for college students
          </motion.span>

          <motion.h1
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.05 }}
            className="mt-5 text-balance text-4xl font-bold tracking-tight md:text-6xl"
          >
            Learn faster.{" "}
            <span className="bg-gradient-to-r from-primary via-chart-4 to-primary bg-clip-text text-transparent">
              Revise smarter.
            </span>
            <br className="hidden md:block" />
            All from one AI workspace.
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.15 }}
            className="mx-auto mt-5 max-w-2xl text-pretty text-base text-muted-foreground md:text-lg"
          >
            Turn any YouTube lecture into notes, flashcards and a practice quiz. Ask
            grounded questions with timestamped citations. Revise with SM-2 spaced
            repetition. Plan your week with an AI coach + Pomodoro.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.25 }}
            className="mt-8 flex flex-wrap items-center justify-center gap-3"
          >
            <Button size="lg" asChild className="group">
              <Link to="/study">
                <Youtube className="mr-2 h-4 w-4 transition-transform group-hover:scale-110" />
                Paste a YouTube link
              </Link>
            </Button>
            <Button size="lg" variant="outline" asChild>
              <Link to="/quizzes">Browse quizzes</Link>
            </Button>
          </motion.div>

          {/* stat strip */}
          <motion.div
            initial="hidden"
            whileInView="show"
            viewport={{ once: true }}
            className="mx-auto mt-14 grid max-w-3xl grid-cols-2 gap-3 md:grid-cols-4"
          >
            {stats.map((s, i) => (
              <motion.div
                key={s.v}
                custom={i}
                variants={fadeUp}
                className="rounded-xl border border-border/50 bg-card/60 px-4 py-3 backdrop-blur"
              >
                <div className="text-2xl font-bold tracking-tight text-primary">{s.k}</div>
                <div className="text-xs text-muted-foreground">{s.v}</div>
              </motion.div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* FEATURES */}
      <section className="mx-auto max-w-6xl px-4 pb-20">
        <motion.h2
          initial={{ opacity: 0, y: 12 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          className="mb-8 text-center text-2xl font-semibold tracking-tight md:text-3xl"
        >
          Everything a college student needs — in one tab
        </motion.h2>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {features.map((f, i) => (
            <motion.div
              key={f.title}
              custom={i}
              initial="hidden"
              whileInView="show"
              viewport={{ once: true, margin: "-40px" }}
              variants={fadeUp}
              whileHover={{ y: -4 }}
            >
              <Card className="h-full p-5 transition-shadow hover:shadow-lg">
                <div className="mb-3 grid h-10 w-10 place-items-center rounded-md bg-primary/10 text-primary">
                  <f.icon className="h-5 w-5" />
                </div>
                <h3 className="text-base font-semibold">{f.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{f.body}</p>
              </Card>
            </motion.div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="mx-auto max-w-6xl px-4 pb-24">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6 }}
          className="relative overflow-hidden rounded-2xl border border-border/60 bg-gradient-to-br from-primary/10 via-card to-chart-4/10 p-8 text-center md:p-12"
        >
          <h3 className="text-2xl font-bold tracking-tight md:text-3xl">
            Ready to ace your semester?
          </h3>
          <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
            Free to start. No card required. Sign in to save your streak, kits and plans across devices.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Button size="lg" asChild>
              <Link to="/auth">Get started free</Link>
            </Button>
            <Button size="lg" variant="outline" asChild>
              <Link to="/dashboard">See your dashboard</Link>
            </Button>
          </div>
        </motion.div>
      </section>

      <Footer />
    </>
  );
}
