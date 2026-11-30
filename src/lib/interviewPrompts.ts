import {themeByKey} from "@/domain/capture/themes";
export interface InterviewPromptInput {
  cardName?: string;
  themeKey?: string;
  description?: string;
  phase?: string;
  phaseLabel?: string;
  stepInfo?: string;
}

const CARD_DEFAULT_QUESTIONS: Record<string, string> = {
  Hero: "Let's start with you. What should people know first about who you are?",
  Allies: "Who has stood by your side through important moments in life?",
  Enemies: "What challenge or person tested you the most?",
  "Magic Object": "Is there an object that carries a special memory for you?",
  Space: "Which place feels most important in your life story?",
  Moodboard: "What colors, sounds, or feelings define this memory?",
  Narrator: "If this chapter had a tone, would it feel calm, dramatic, or hopeful?",
  "Concept Theme": "What life lesson do you want this story to pass on?",
  Form: "How do you want this memory to be told: letter, diary, or short scene?",
  Subplot: "What side story helps people understand this moment better?",
  "Subplot 2": "Is there another thread that runs in parallel to this story?",
  "Ordinary World": "What was everyday life like before everything changed?",
  "Call to Action": "What event pushed you to make a big decision?",
  "Anxiety of the Call": "What made you hesitate at first?",
  "Mentor's Aid": "Who guided you when you were uncertain?",
  "Through the Threshold": "When did you realize there was no turning back?",
  "New World": "What felt most different in this new chapter?",
  Trials: "What early difficulties taught you important skills?",
  Fulfillment: "Tell me about a first meaningful success in this journey.",
  Nightfall: "When did you sense a major challenge was approaching?",
  "Central Trial": "What was the hardest test you had to face?",
  Outcome: "What did you gain after that struggle?",
  Relapse: "Did one last obstacle appear before things settled?",
  Resurrection: "How did that final test change you?",
  Conclusion: "Looking back now, how has this chapter resolved?",
  Prologue: "If this story had an opening scene, what would it show?",
  "Set Up": "What context should a reader know before the key conflict begins?",
  Catalyst: "What incident triggered the events that followed?",
  "Rising Action": "Which events increased tension step by step?",
  "Mid Point": "What turning point changed the direction of the story?",
  Crisis: "What moment felt like everything might fall apart?",
  Climax: "What was the peak confrontation?",
  Solution: "How was the main conflict resolved?",
  Epilogue: "What happened after the main story ended?",
};

export function getFallbackQuestion(input: InterviewPromptInput): string {
  if (input.cardName && CARD_DEFAULT_QUESTIONS[input.cardName]) {
    return CARD_DEFAULT_QUESTIONS[input.cardName];
  }

  if (input.stepInfo) {
    return `Tell me about ${input.stepInfo}. What happened, and why does it matter to you?`;
  }

  if (input.phase === "development") {
    return "What happened in this step of your journey, and how did it affect you?";
  }

  if (input.phase === "editing") {
    return "How would you describe this part of the narrative in your own words?";
  }

  return "Tell me the memory that feels most important right now.";
}

export function buildQuestionPrompt(input: InterviewPromptInput): string {
  const context = [
    (input.description || (input.themeKey && themeByKey(input.themeKey)?.description)) ? `Interview topic: ${input.description || themeByKey(input.themeKey!)?.description}` : "",
    input.phaseLabel ? `Phase: ${input.phaseLabel}` : "",
    input.cardName ? `Card: ${input.cardName}` : "",
    input.stepInfo ? `Step: ${input.stepInfo}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return [
    "You are a gentle memoir interviewer guiding reflective storytelling.",
    "Write exactly one warm, clear, open-ended question.",
    "Return a complete sentence, not a phrase.",
    "End with a question mark.",
    "Keep it under 24 words.",
    "Avoid numbering, bullet points, and quotations.",
    "Use plain spoken English suitable for mobile prompts.",
    "",
    context || "Context: General memoir interview",
  ].join("\n");
}
