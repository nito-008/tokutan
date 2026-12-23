#!/usr/bin/env tsx

import { mkdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { toJsonSchema } from "@valibot/to-json-schema";
import { GraduationRequirementsSchema } from "../src/types/requirements/graduation";

/** @returns 公開用の卒業要件JSON Schema */
export function buildRequirementsJsonSchema() {
  const jsonSchema = toJsonSchema(GraduationRequirementsSchema);
  jsonSchema.description = "卒業要件の定義スキーマ（学年・学科・専攻ごとの単位要件）";

  return jsonSchema;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const schemaDir = join(process.cwd(), "schema");
  mkdirSync(schemaDir, { recursive: true });

  const filePath = join(schemaDir, "requirements.json");
  writeFileSync(filePath, JSON.stringify(buildRequirementsJsonSchema(), null, 2) + "\n", "utf-8");
  console.log(`Generated: ${filePath}`);
}
