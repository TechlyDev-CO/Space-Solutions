declare const process: { env: Record<string, string | undefined> };

export function buildCsp(backendUrl: string): string {
  let origin = "";
  try {
    origin = new URL(backendUrl).origin;
  } catch {
    /* unparsable — no backend origin */
  }

  const connectSrc = ["'self'"];
  if (origin) connectSrc.push(origin);
  connectSrc.push(
    "https://api.anthropic.com",
    "https://api.openai.com",
    "https://generativelanguage.googleapis.com",
    "https://openrouter.ai",
    "http://localhost:11434",
    "http://127.0.0.1:11434",
  );

  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src " + connectSrc.join(" "),
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; ");
}

export function cspPlugin() {
  return {
    name: "cabinet-csp",
    apply: "build" as const,
    transformIndexHtml(html: string) {
      const csp = buildCsp(process.env.AMPLIFY_BACKEND_URL ?? "");
      const meta = `<meta http-equiv="Content-Security-Policy" content="${csp.replace(/"/g, "&quot;")}">`;
      return html.replace("<head>", "<head>" + meta);
    },
  };
}
