/**
 * Client-side PHI heuristic checker.
 * This is a GUARDRAIL only — Claude API de-identification is the authoritative layer.
 * Warns the user before submission if the text appears to contain PHI.
 */

export interface PhiWarning {
  type: string;
  description: string;
  pattern: RegExp;
}

const PHI_PATTERNS: PhiWarning[] = [
  {
    type: 'MRN',
    description: 'Medical Record Number',
    pattern: /\bMRN[:\s#]*\d{4,10}\b/i,
  },
  {
    type: 'SSN',
    description: 'Social Security Number',
    pattern: /\b\d{3}[-\s]?\d{2}[-\s]?\d{4}\b/,
  },
  {
    type: 'Phone',
    description: 'Phone number',
    pattern: /\b(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/,
  },
  {
    type: 'Email',
    description: 'Email address',
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/,
  },
  {
    type: 'Date',
    description: 'Specific date (potential DOB or admission date)',
    pattern: /\b(0?[1-9]|1[0-2])[\/\-](0?[1-9]|[12]\d|3[01])[\/\-](19|20)\d{2}\b/,
  },
  {
    type: 'Name',
    description: 'Possible patient name (Mr/Mrs/Dr prefix)',
    pattern: /\b(Mr\.?|Mrs\.?|Ms\.?|Dr\.?|patient:?)\s+[A-Z][a-z]{2,}\s+[A-Z][a-z]{2,}/,
  },
  {
    type: 'DOB',
    description: 'Date of birth',
    pattern: /\b(DOB|D\.O\.B|date of birth)[:\s]+/i,
  },
  {
    type: 'Address',
    description: 'Street address',
    pattern: /\b\d+\s+[A-Z][a-z]+\s+(Street|St|Avenue|Ave|Boulevard|Blvd|Road|Rd|Drive|Dr|Lane|Ln|Way|Court|Ct)\b/i,
  },
];

export interface PhiCheckResult {
  hasPhi: boolean;
  warnings: Array<{ type: string; description: string }>;
}

export function checkForPhi(text: string): PhiCheckResult {
  const warnings: Array<{ type: string; description: string }> = [];

  for (const pattern of PHI_PATTERNS) {
    if (pattern.pattern.test(text)) {
      warnings.push({ type: pattern.type, description: pattern.description });
    }
  }

  return {
    hasPhi: warnings.length > 0,
    warnings,
  };
}
