export interface InputIssue {
  code: string;
  message: string;
  field?: string;
  offset?: number;
}

export type InputResult<T> =
  { value: T; issues?: never } | { issues: InputIssue[] };
