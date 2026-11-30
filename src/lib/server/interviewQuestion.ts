import { buildQuestionPrompt, getFallbackQuestion, type InterviewPromptInput } from "@/lib/interviewPrompts";

/** Only theme context is sent; recordings, photos and personal notes stay out. */
export async function prepareInterviewQuestion(input: InterviewPromptInput, aiEnabled: boolean, request: typeof fetch = fetch) {
  const fallback={question:getFallbackQuestion(input),source:"fallback" as const};
  const key=process.env.OPENROUTER_API_KEY,model=process.env.OPENROUTER_INTERVIEW_MODEL;
  if(!aiEnabled||!key||!model)return fallback;
  try {
    const response=await request("https://openrouter.ai/api/v1/chat/completions",{
      method:"POST",headers:{Authorization:`Bearer ${key}`,"Content-Type":"application/json"},
      body:JSON.stringify({model,messages:[{role:"system",content:buildQuestionPrompt(input)}],max_tokens:160}),
      signal:AbortSignal.timeout(10000),
    });
    if(!response.ok)return fallback;
    const data=await response.json(),question=data?.choices?.[0]?.message?.content?.trim();
    if(typeof question!=="string"||question.length<8||question.length>500||!/[?？]$/.test(question))return fallback;
    return {question,source:"ai" as const};
  } catch {return fallback;}
}
