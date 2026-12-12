import { Prisma, type PrismaClient } from "../generated/prisma/client.js";
import { ApiError } from "../utils/api-error.js";
import type { AdminMappingCreate, AdminMappingUpdate } from "../validators/admin.validator.js";

const mappingSelect = {
  id: true, category: true, variantKey: true, variantLabel: true, priceIdr: true, shopeeUrl: true, isSimulated: true,
} satisfies Prisma.ShopeeMappingSelect;

export function listAdminShopeeMappings(prisma: PrismaClient) {
  return prisma.shopeeMapping.findMany({
    select: mappingSelect,
    orderBy: [{ category: "asc" }, { priceIdr: "asc" }, { variantKey: "asc" }],
  });
}

export async function createAdminShopeeMapping(prisma: PrismaClient, input: AdminMappingCreate) {
  try {
    return await prisma.shopeeMapping.create({
      data: { ...input, confirmedAt: input.isSimulated ? null : new Date() },
      select: mappingSelect,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const message = "Kode varian Shopee sudah digunakan.";
      throw new ApiError(409, "MAPPING_ALREADY_EXISTS", message, [{ field: "variantKey", message }]);
    }
    throw error;
  }
}

export async function updateAdminShopeeMapping(prisma: PrismaClient, id: string, input: AdminMappingUpdate) {
  try {
    return await prisma.$transaction(async (tx) => {
      const mapping = await tx.shopeeMapping.update({
        where: { id },
        data: { ...input, confirmedAt: input.isSimulated === true ? null : undefined },
        select: mappingSelect,
      });
      if (input.isSimulated === false) {
        await tx.shopeeMapping.updateMany({
          where: { id, confirmedAt: null },
          data: { confirmedAt: new Date() },
        });
      }
      return mapping;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      throw new ApiError(404, "MAPPING_NOT_FOUND", "Pemetaan Shopee tidak ditemukan.");
    }
    throw error;
  }
}
