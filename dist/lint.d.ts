export type Severity = "error" | "warning" | "info";
export interface Rule {
    id: string;
    severity: Severity;
    pattern: RegExp;
    message: string;
    fix: string;
    files?: RegExp;
    unless?: RegExp;
}
export declare const RULES: Rule[];
export interface Finding {
    rule: string;
    severity: Severity;
    file: string;
    line: number;
    excerpt: string;
    message: string;
    fix: string;
}
export interface LintReport {
    root: string;
    filesScanned: number;
    findings: Finding[];
    counts: Record<Severity, number>;
    v2Detected: boolean;
}
export declare function lintText(text: string, file: string): Finding[];
export declare function lintPath(root: string): LintReport;
export declare function formatReport(r: LintReport): string;
