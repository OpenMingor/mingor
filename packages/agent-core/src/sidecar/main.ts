import { startAuthenticatedSidecar } from "./server.js";

/**
 * Sidecar bootstrap entry point.
 * Reads the 256-bit session token strictly once from stdin (never CLI args)
 * and prints the bound 127.0.0.1 port as a single JSON line to stdout.
 */
async function main(): Promise<void> {
  const token = await new Promise<string>((resolve, reject) => {
    let acc = "";
    process.stdin.setEncoding("utf-8");
    process.stdin.on("data", (chunk: string) => {
      acc += chunk;
      const nl = acc.indexOf("\n");
      if (nl !== -1) {
        process.stdin.pause();
        resolve(acc.slice(0, nl).trim());
      }
    });
    process.stdin.on("end", () => resolve(acc.trim()));
    process.stdin.on("error", reject);
  });

  if (token.length < 32) {
    process.stderr.write("Fatal: missing valid 256-bit session token on stdin\n");
    process.exit(1);
  }

  const running = await startAuthenticatedSidecar({ sessionToken: token });
  process.stdout.write(
    `${JSON.stringify({ status: "ready", host: running.host, port: running.port })}\n`,
  );

  const shutdown = async () => {
    await running.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  process.stderr.write(`Fatal sidecar error: ${String(err)}\n`);
  process.exit(1);
});
