import { create } from "zustand";
import type { SpatialItem } from "@/domain/board/persistence";
import type { Phase } from "@/domain/board/types";
export const useWhiteboardStore = create<{
  items: SpatialItem[];
  activePhase: Phase;
  isConnected: boolean;
  setConnected: (connected: boolean) => void;
}>(set => ({items: [],activePhase: "assets",isConnected:false,setConnected:isConnected=>set({isConnected})}));
