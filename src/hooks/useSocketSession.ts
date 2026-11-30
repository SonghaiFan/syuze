"use client";

import { useActiveProjectSession } from "@/components/ProjectGate";

// The authenticated project is the room identity on both devices. Legacy URL
// session IDs no longer grant access or move a device to a different project.
export function useSocketSession(_role: "desktop" | "mobile") {
  return useActiveProjectSession().projectId;
}
