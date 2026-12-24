export interface InputIssue {
  code: string;
  message: string;
  field?: string;
}

export type InputResult<T> = { value: T } | { issue: InputIssue };
