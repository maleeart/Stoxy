import { useQuery } from "@tanstack/react-query";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import {
  FM_WORK_TYPE_OPTIONS,
  normalizeToFMWorkType,
  teamToWorkType,
} from "@/types";

export const WORK_TYPES_QUERY_KEY = ["settings", "work_types"] as const;
const WORK_TYPES_REF = doc(db, "settings", "work_types");

export async function getConfiguredFMWorkTypes(): Promise<string[]> {
  try {
    const snap = await getDoc(WORK_TYPES_REF);
    if (snap.exists()) {
      const raw = snap.data()?.items;
      if (Array.isArray(raw) && raw.length > 0) {
        const normalized = raw
          .map((x) => normalizeToFMWorkType(String(x || "")))
          .filter(Boolean);
        if (normalized.length > 0) {
          return Array.from(new Set(normalized));
        }
      }
    }
  } catch {
    // Fallback to built-in defaults if Firestore read fails
  }
  return [...FM_WORK_TYPE_OPTIONS];
}

export async function saveConfiguredFMWorkTypes(items: string[]): Promise<void> {
  const cleaned = Array.from(
    new Set(
      items
        .map((x) => normalizeToFMWorkType(String(x || "")))
        .filter(Boolean)
    )
  );
  await setDoc(WORK_TYPES_REF, { items: cleaned });
}

export function useWorkTypes() {
  const { data: fmWorkTypes = [...FM_WORK_TYPE_OPTIONS], isLoading } = useQuery({
    queryKey: WORK_TYPES_QUERY_KEY,
    queryFn: getConfiguredFMWorkTypes,
    staleTime: 1000 * 60 * 5,
    placeholderData: [...FM_WORK_TYPE_OPTIONS],
  });

  const inventoryWorkTypes = Array.from(
    new Set(fmWorkTypes.map((wt) => teamToWorkType(wt)))
  );

  return { fmWorkTypes, inventoryWorkTypes, isLoading };
}
