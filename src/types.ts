export type EnvValueType =
  | "string"
  | "number"
  | "integer"
  | "boolean"
  | "port"
  | "url"
  | "email"
  | "enum"
  | "json"
  | "duration";

export interface EnvVarSpec {
  readonly type: EnvValueType;
  readonly required?: boolean;
  readonly requiredIn?: readonly string[];
  readonly secret?: boolean;
  readonly default?: string | number | boolean;
  readonly example?: string;
  readonly description?: string;
  readonly values?: readonly string[];
  readonly pattern?: string;
  readonly min?: number;
  readonly max?: number;
  readonly group?: string;
  readonly deprecated?: string;
}

export interface EnvContract {
  readonly schemaVersion: 1;
  readonly project?: string;
  readonly variables: Record<string, EnvVarSpec>;
}

export interface ValidationIssue {
  readonly variable: string;
  readonly code: "MISSING" | "INVALID_TYPE" | "CONSTRAINT" | "DEPRECATED";
  readonly severity: "error" | "warning";
  readonly message: string;
}

export interface ValidationResult<T = Record<string, unknown>> {
  readonly valid: boolean;
  readonly values: T;
  readonly errors: ValidationIssue[];
  readonly warnings: ValidationIssue[];
}

export interface DriftIssue {
  readonly target: "code" | "env-example" | "docker-compose" | "github-actions" | "terraform";
  readonly kind: "undeclared" | "unused" | "missing-in-example" | "extra-in-example" | "secret-in-example";
  readonly variable: string;
  readonly file?: string;
  readonly message: string;
}

export interface DriftReport {
  readonly clean: boolean;
  readonly declaredCount: number;
  readonly codeReferences: Record<string, string[]>;
  readonly issues: DriftIssue[];
}
