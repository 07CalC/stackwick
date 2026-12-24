export interface RecordPage {
  page: number;
  perPage: number;
  offset: number;
}

import type { InputIssue, InputResult } from "../validation";

function positiveInteger(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

export function parseRecordPage(
  page?: string,
  perPage?: string,
): InputResult<RecordPage> {
  const number = positiveInteger(page ?? "1");
  const size = positiveInteger(perPage ?? "25");
  const issues: InputIssue[] = [];
  if (number === null)
    issues.push({
      field: "page",
      code: "invalid_page",
      message: "Page must be a positive safe integer.",
    });
  if (size === null || size > 100)
    issues.push({
      field: "perPage",
      code: "invalid_page_size",
      message: "Per page must be an integer from 1 to 100.",
    });
  if (number === null || size === null || size > 100) return { issues };
  const offset = (number - 1) * size;
  if (!Number.isSafeInteger(offset))
    return {
      issues: [
        {
          field: "page",
          code: "page_out_of_range",
          message: "Use a smaller page number.",
        },
      ],
    };
  return { value: { page: number, perPage: size, offset } };
}
