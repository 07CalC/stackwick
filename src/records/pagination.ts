export interface RecordPage {
  page: number;
  perPage: number;
  offset: number;
}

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
  if (number === null)
    return {
      issue: {
        field: "page",
        code: "invalid_page",
        message: "Use a positive safe integer.",
      },
    };
  if (size === null || size > 100)
    return {
      issue: {
        field: "perPage",
        code: "invalid_page_size",
        message: "Use an integer from 1 to 100.",
      },
    };
  const offset = (number - 1) * size;
  if (!Number.isSafeInteger(offset))
    return {
      issue: {
        field: "page",
        code: "page_out_of_range",
        message: "Use a smaller page number.",
      },
    };
  return { value: { page: number, perPage: size, offset } };
}

import type { InputResult } from "../validation";
