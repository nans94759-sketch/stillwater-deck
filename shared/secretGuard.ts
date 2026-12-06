const SECRET_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'API Key (sk-...)', regex: /\bsk-[A-Za-z0-9_-]{16,}\b/ },
  { label: 'GitHub Token (ghp_/gho_/github_pat_)', regex: /\b(?:ghp|gho|ghu|ghs)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { label: 'AWS Access Key', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: 'JWT Token', regex: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
  { label: 'Private Key Block', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { label: '明文密码赋值', regex: /(?:password|passwd|pwd|secret|密码)\s*[:：=]\s*\S{6,}/i },
];

export function detectSuspectedSecret(fields: Array<string | undefined>): string | null {
  for (const value of fields) {
    if (!value) continue;
    for (const rule of SECRET_PATTERNS) {
      if (rule.regex.test(value)) {
        return rule.label;
      }
    }
  }
  return null;
}
