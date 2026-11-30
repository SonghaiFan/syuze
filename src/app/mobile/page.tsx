"use client";

import CaptureInterview from "@/components/CaptureInterview";
import { ProjectGate } from "@/components/ProjectGate";

export default function MobilePage() {
  return <ProjectGate withBoard={false}><CaptureInterview /></ProjectGate>;
}
