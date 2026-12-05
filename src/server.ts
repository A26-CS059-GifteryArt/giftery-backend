import { createApp } from "./app.js";
import { loadEnv } from "./config/env.js";

const env = loadEnv();
const server = createApp(env).listen(env.PORT, () => {
  console.info(`Giftery API mendengarkan di port ${env.PORT}.`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => server.close());
}
