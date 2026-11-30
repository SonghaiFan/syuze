"use client";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { ProjectGate } from "./ProjectGate";
import WhiteboardWrapper from "./WhiteboardWrapper";
// The canvas editor reads browser globals at module initialization.
const GuestDemo = dynamic(() => import("./GuestDemo"), { ssr: false });
// The router owns the query: reading location.search during render is one navigation behind on a
// client-side link, which opened the signed-in board instead of the demo until a hard refresh.
function Entry() {
  const mode = useSearchParams().get("demo");
  return mode === "start" || mode === "example" ? (
    <GuestDemo mode={mode} />
  ) : (
    <ProjectGate>
      <WhiteboardWrapper />
    </ProjectGate>
  );
}
export default dynamic(() => Promise.resolve(Entry), { ssr: false });
