import { createApp } from "./app.js";
import { loadEnv } from "./config/env.js";
import { createPrisma } from "./config/prisma.js";
import { createStorage } from "./config/storage.js";

const env = loadEnv();
const prisma = createPrisma(env.DATABASE_URL);
const storage = createStorage(env);
const server = createApp(env, prisma, storage).listen(env.PORT, () => {
  console.info(`Giftery API mendengarkan di port ${env.PORT}.`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    server.close(() => {
      prisma.$disconnect().catch(() => {
        console.error("Gagal menutup koneksi database.");
        process.exitCode = 1;
      });
    });
  });
}
