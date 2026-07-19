import { Heart, Mail } from "lucide-react";

export function Footer() {
  return (
    <footer className="mt-24 border-t border-border/40 bg-background/60 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-col-reverse items-center justify-between gap-3 px-4 py-6 text-sm text-muted-foreground md:flex-row">
        <p>© 2026 QuizForge. All rights reserved.</p>
        <p className="flex flex-wrap items-center justify-center gap-1.5 text-center">
          Made with <Heart className="h-3.5 w-3.5 fill-red-500 text-red-500" /> by
          <span className="font-medium text-foreground">C R Renuka</span>
          <span className="hidden sm:inline">·</span>
          <span>Final Year BE CSE</span>
          <span className="hidden sm:inline">·</span>
          <a
            href="mailto:crrenuka28@gmail.com"
            className="inline-flex items-center gap-1 hover:text-primary"
          >
            <Mail className="h-3.5 w-3.5" /> crrenuka28@gmail.com
          </a>
        </p>
      </div>
    </footer>
  );
}
