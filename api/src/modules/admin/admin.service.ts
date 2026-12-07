import { prisma } from "../../config/prisma";
import { accessState } from "../billing/access";

/** Todos los establecimientos con su dueño y el estado de su plan, los que vencen primero arriba. */
export async function listEstablishments(now = new Date()) {
  const list = await prisma.establishment.findMany({
    include: {
      users: { where: { role: "OWNER" }, select: { name: true, email: true }, take: 1 },
      subscriptions: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true } },
      subscriptionPayments: { orderBy: { paidAt: "desc" }, take: 1, select: { paidAt: true, amount: true, method: true } },
    },
  });
  return list
    .map((e) => {
      const access = accessState(e, now);
      return {
        id: e.id,
        name: e.name,
        slug: e.slug,
        createdAt: e.createdAt,
        owner: e.users[0] ?? null,
        trialEndsAt: e.trialEndsAt,
        paidUntil: e.paidUntil,
        state: access.state,
        activeUntil: access.activeUntil,
        subscriptionStatus: e.subscriptions[0]?.status ?? null,
        lastPayment: e.subscriptionPayments[0] ?? null,
      };
    })
    .sort((a, b) => a.activeUntil.getTime() - b.activeUntil.getTime());
}
