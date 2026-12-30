import { Role } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";

// The account made at setup: the oldest admin, with a local password. Only it manages local passwords,
// so the People page never demotes or blocks it.
export const getSetupAdminId = async (): Promise<string | null> => {
  const oldest = await prisma.user.findFirst({
    where: { role: Role.ADMIN },
    orderBy: { createdAt: "asc" },
    select: { id: true, passwordHash: true }
  });
  return oldest?.passwordHash ? oldest.id : null;
};

export const isSetupAdmin = async (userId: string): Promise<boolean> => (await getSetupAdminId()) === userId;
