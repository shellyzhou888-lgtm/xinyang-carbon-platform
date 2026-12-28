import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, readSession } from "./auth";
export async function identity(parkOnly = false) {
  const session = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!session) redirect("/login");
  if (parkOnly && session.org) redirect("/portal");
  return session;
}
