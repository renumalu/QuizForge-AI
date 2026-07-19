import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { generateText, Output, NoObjectGeneratedError } from "ai";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const PlanSchema = z.object({
  title: z.string(),
  phases: z.array(z.object({ name: z.string(), summary: z.string() })),
  days: z.array(
    z.object({
      day: z.number().int(),
      focus: z.string(),
      tasks: z.array(z.string()),
    }),
  ),
});

export const generatePlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    title: string;
    exam_date?: string | null;
    hours_per_day: number;
    subjects: string[];
    weak_topics: string[];
    days: number;
  }) =>
    z.object({
      title: z.string().min(1).max(120),
      exam_date: z.string().nullable().optional(),
      hours_per_day: z.number().int().min(1).max(16),
      subjects: z.array(z.string().min(1).max(60)).min(1).max(20),
      weak_topics: z.array(z.string().min(1).max(80)).max(40).default([]),
      days: z.number().int().min(3).max(120),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { createLovableAiGateway } = await import("./ai-gateway.server");
    const gateway = createLovableAiGateway();
    const model = gateway("openai/gpt-5.5");

    let parsed: z.infer<typeof PlanSchema>;
    try {
      const result = await generateText({
        model,
        output: Output.object({ schema: PlanSchema }),
        system:
          "You are a study coach for college students. Design realistic, phased revision plans. Be concrete about topics per day.",
        prompt: `Create a ${data.days}-day study plan for a student.
Subjects: ${data.subjects.join(", ")}
Weak topics: ${data.weak_topics.length ? data.weak_topics.join(", ") : "(none listed)"}
Study time available: ${data.hours_per_day} hours per day
Exam date: ${data.exam_date ?? "unspecified"}

Rules:
- Break the plan into 3-4 phases (Foundation, Practice, Mock, Revision).
- For each day give a focus area and 3-5 concrete tasks (mini-topics, practice sets, mock timing).
- Emphasize weak topics early.
- Include revision days spaced through the plan.`,
      });
      parsed = result.output;
    } catch (e) {
      if (NoObjectGeneratedError.isInstance(e)) throw new Error("Couldn't build a plan — try adjusting inputs.");
      throw e;
    }

    const { data: plan, error } = await context.supabase
      .from("study_plans")
      .insert({
        user_id: context.userId,
        title: data.title,
        exam_date: data.exam_date ?? null,
        hours_per_day: data.hours_per_day,
        subjects: data.subjects,
        weak_topics: data.weak_topics,
        plan_json: parsed,
      })
      .select("id")
      .single();
    if (error || !plan) throw new Error(error?.message ?? "Failed to save plan");

    const tasks = parsed.days.flatMap((d) =>
      d.tasks.map((t) => ({
        plan_id: plan.id,
        day_index: d.day,
        title: t,
        description: d.focus,
      })),
    );
    if (tasks.length) await context.supabase.from("plan_tasks").insert(tasks);

    return { planId: plan.id };
  });

export const listMyPlans = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("study_plans")
      .select("id, title, exam_date, hours_per_day, created_at")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const getPlan = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { planId: string }) => z.object({ planId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: plan, error } = await context.supabase
      .from("study_plans")
      .select("*")
      .eq("id", data.planId)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!plan) throw new Error("Plan not found");
    const { data: tasks } = await context.supabase
      .from("plan_tasks")
      .select("id, day_index, title, description, completed")
      .eq("plan_id", data.planId)
      .order("day_index");
    return { plan, tasks: tasks ?? [] };
  });

export const toggleTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { taskId: string; completed: boolean }) =>
    z.object({ taskId: z.string().uuid(), completed: z.boolean() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("plan_tasks")
      .update({ completed: data.completed })
      .eq("id", data.taskId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
