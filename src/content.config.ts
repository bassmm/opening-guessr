import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const changelogs = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/changelogs" }),
  schema: z.object({
    title: z.string(),
    summary: z.string(),
    date: z.coerce.date(),
    tag: z.enum(["New", "Update", "Fix"]).default("Update"),
    pr: z.number().int().positive().optional(),
  }),
});

export const collections = { changelogs };
