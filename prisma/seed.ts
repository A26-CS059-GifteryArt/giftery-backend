import { hash } from "bcryptjs";
import { loadEnv } from "../src/config/env.js";
import { createPrisma } from "../src/config/prisma.js";
import { AdminRole, ProductCategory } from "../src/generated/prisma/enums.js";

const filamentColors = [
  { code: "PUTIH", name: "Putih", hex: "#FFFFFF" },
  { code: "HITAM", name: "Hitam", hex: "#000000" },
  { code: "PINK_PASTEL", name: "Pink Pastel", hex: "#FCC7D5" },
  { code: "PINK_FANTA", name: "Pink Fanta", hex: "#F5547C" },
  { code: "BIRU", name: "Biru Royal", hex: "#2458E9" },
  { code: "MERAH", name: "Merah", hex: "#C52C18" },
  { code: "KUNING", name: "Kuning", hex: "#F6DA5A" },
  { code: "HIJAU", name: "Hijau", hex: "#34A853" },
  { code: "UNGU", name: "Ungu", hex: "#8B5CF6" },
  { code: "ABU_ABU", name: "Abu-abu", hex: "#A6A9AA" },
].map((color, index) => ({ ...color, sortOrder: index + 1 }));

const shopeeMappings = [
  ...Array.from({ length: 8 }, (_, index) => {
    const count = index + 1;
    return {
      category: ProductCategory.PUZZLE_KEYCAP,
      variantKey: `KEYCAP_${count}`,
      variantLabel: `Puzzle Keycap Custom - ${count} Huruf`,
      priceIdr: count * 12_000,
    };
  }),
  {
    category: ProductCategory.CLICKER_3D,
    variantKey: "CLICKER_3D_1SLOT",
    variantLabel: "Fidget Clicker 3D Custom - 1 Slot",
    priceIdr: 35_000,
  },
  {
    category: ProductCategory.CLICKER_2D_UV,
    variantKey: "CLICKER_2D_UV_STD",
    variantLabel: "Fidget Clicker 2D UV Custom",
    priceIdr: 38_000,
  },
  {
    category: ProductCategory.KEYCHAIN_UV,
    variantKey: "KEYCHAIN_UV_STD",
    variantLabel: "Keychain UV Custom",
    priceIdr: 24_000,
  },
].map((mapping) => ({
  ...mapping,
  shopeeUrl: "https://shopee.co.id/gifteryart",
  isSimulated: true,
}));

function seedPassword(key: "SEED_ADMIN_PASSWORD" | "SEED_OPERATOR_PASSWORD") {
  const password = process.env[key];
  if (!password || password.length < 12 || Buffer.byteLength(password) > 72) {
    throw new Error(`${key} harus berisi minimal 12 karakter dan maksimal 72 byte.`);
  }
  return password;
}

async function seed() {
  const env = loadEnv();
  if (env.NODE_ENV === "production") {
    throw new Error("Seed akun demo hanya tersedia untuk development dan test.");
  }

  const adminPassword = seedPassword("SEED_ADMIN_PASSWORD");
  const operatorPassword = seedPassword("SEED_OPERATOR_PASSWORD");
  const [adminHash, operatorHash] = await Promise.all([hash(adminPassword, 12), hash(operatorPassword, 12)]);
  const prisma = createPrisma(env.DATABASE_URL);

  try {
    const [accounts, colors, mappings] = await prisma.$transaction([
      prisma.adminUser.createMany({
        data: [
          { email: "admin@gifteryart.id", name: "Admin Giftery Art", role: AdminRole.ADMIN, passwordHash: adminHash },
          { email: "operator@gifteryart.id", name: "Operator Produksi", role: AdminRole.OPERATOR, passwordHash: operatorHash },
        ],
        skipDuplicates: true,
      }),
      prisma.filamentColor.createMany({ data: filamentColors, skipDuplicates: true }),
      prisma.shopeeMapping.createMany({ data: shopeeMappings, skipDuplicates: true }),
    ]);

    console.info(`Baris baru: ${accounts.count} akun, ${colors.count} warna filamen, ${mappings.count} pemetaan Shopee.`);
  } finally {
    await prisma.$disconnect();
  }
}

try {
  await seed();
} catch (error) {
  console.error("Seed development gagal.", error instanceof Error ? error.name : "UnknownError");
  if (error instanceof Error && /^(Konfigurasi environment|SEED_|Seed akun demo)/.test(error.message)) {
    console.error(error.message);
  }
  process.exitCode = 1;
}
