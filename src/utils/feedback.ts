export const CONTACT_EMAIL = "info@sqlforfiles.app";

/** Build the feedback & feature request mailto link; optional diagnostics are appended on click. */
export function buildFeedbackMailto(diagnostics = ""): string {
  const body = `Hi,

I'd like to share feedback or a feature request for SQL for Files:

[Please describe your feedback, feature request, or issue here]

---
${diagnostics}`;

  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(
    "SQL for Files - Feedback & Feature Request"
  )}&body=${encodeURIComponent(body)}`;
}

/** Collect browser and page diagnostics at click time (never during prerendering). */
export function getClientDiagnostics(): string {
  return `Browser: ${navigator.userAgent}\nPage: ${window.location.href}\n`;
}
