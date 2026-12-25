"use server";

// What the owner and leads do on the Find leads page (see src/lib/finder.js).
import { revalidatePath } from "next/cache";
import { requireManager } from "@/lib/auth";
import { addPlace, finderReady, isPlaceId, searchPlaces, searchesLeft, skipPlace } from "@/lib/finder";

const words = (v, max) => String(typeof v === "string" ? v : "").replace(/\s+/g, " ").trim().slice(0, max);
const readSearch = (s) => ({ what: words(s?.what, 80), where: words(s?.where, 80) });

export async function findPlaces(search) {
  await requireManager();
  const { what, where } = readSearch(search);
  if (!finderReady()) return { error: "The lead finder is not switched on yet." };
  if (what.length < 2 || where.length < 2) return { error: "Write what kind of business and which city." };
  const r = await searchPlaces({ what, where, pageToken: words(search?.pageToken, 4000) });
  return { ...r, left: await searchesLeft() };
}

export async function addFound(placeId, search, website) {
  const user = await requireManager();
  const { what, where } = readSearch(search);
  if (!isPlaceId(placeId) || !what || !where) return { error: "Something is missing. Search again." };
  try {
    const r = await addPlace({ placeId, what, where, website: words(website, 2000), user });
    revalidatePath("/leads");
    return r;
  } catch (e) {
    console.error("Lead not added:", e.message);
    return { error: "This one could not be added. Try again." };
  }
}

export async function skipFound(placeId, skip, search) {
  const user = await requireManager();
  const { what, where } = readSearch(search);
  if (!isPlaceId(placeId)) return { error: "Something is missing. Search again." };
  await skipPlace(placeId, Boolean(skip), `${what} in ${where}`, user.id);
  return { ok: true };
}
