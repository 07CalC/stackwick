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
): RecordPage | null {
  const number = positiveInteger(page ?? "1");
  const size = positiveInteger(perPage ?? "25");
  if (number === null || size === null || size > 100) return null;
  const offset = (number - 1) * size;
  if (!Number.isSafeInteger(offset)) return null;
  return { page: number, perPage: size, offset };
}
