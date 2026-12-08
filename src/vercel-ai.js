import { createGateway, generateText } from "ai";

export const VERCEL_AI_MODEL = "nvidia/nemotron-3.5-lightning-free";
export const VERCEL_AI_PROVIDER = "nvidia";
export const MAX_HOSTED_PROMPT_CHARS = 8_000;
export const MAX_HOSTED_OUTPUT_BYTES = 20_000;

export class HostedModelUnavailableError extends Error {
  constructor(message = "The configured free hosted model is unavailable.", cause) {
    super(message, cause ? { cause } : undefined);
    this.name = "HostedModelUnavailableError";
    this.code = "BUDDY_HOSTED_MODEL_UNAVAILABLE";
    const statusCode = Number(cause?.statusCode || cause?.status);
    if (Number.isInteger(statusCode)) this.statusCode = statusCode;
  }
}

export function createVercelAiBinding({ token, gatewayFactory = createGateway, generateTextImpl = generateText, fetchImpl = fetch } = {}) {
  if (typeof token !== "string" || !token.trim()) throw new Error("Vercel OIDC is not available.");
  // On Vercel, let the AI SDK resolve the request-scoped OIDC token itself.
  // Passing it as apiKey changes the Gateway auth method to "api-key".
  const gateway = gatewayFactory({ fetch: fetchImpl });

  return {
    async run(model, request) {
      if (model !== VERCEL_AI_MODEL) throw new HostedModelUnavailableError("This hosted runtime only permits its pinned free NVIDIA model.");
      const messages = request?.messages;
      if (!Array.isArray(messages) || messages.some((message) => typeof message?.content !== "string")) {
        throw new Error("Hosted planner messages are invalid.");
      }
      const systemMessages = messages.filter((message) => message.role === "system");
      const conversationMessages = messages.filter((message) => message.role !== "system");
      if (systemMessages.length !== 1 || conversationMessages.length === 0 || conversationMessages.some((message) => message.role !== "user")) {
        throw new Error("Hosted planner messages must contain one system instruction and user input only.");
      }
      const promptChars = messages.reduce((total, message) => total + message.content.length, 0);
      if (promptChars > MAX_HOSTED_PROMPT_CHARS) throw new Error("Hosted planner prompt is too large.");

      let result;
      try {
        result = await generateTextImpl({
          model: gateway(VERCEL_AI_MODEL),
          instructions: systemMessages[0].content,
          messages: conversationMessages,
          temperature: Math.min(0.25, Math.max(0, Number(request.temperature) || 0)),
          maxOutputTokens: Math.min(1_100, Math.max(1, Number(request.max_tokens) || 1_100)),
          maxRetries: 0,
          providerOptions: { gateway: { only: [VERCEL_AI_PROVIDER] } },
        });
      } catch (error) {
        throw new HostedModelUnavailableError(undefined, error);
      }

      if (typeof result?.text !== "string" || !result.text.trim()) throw new Error("Hosted planner returned an empty response.");
      if (new TextEncoder().encode(result.text).byteLength > MAX_HOSTED_OUTPUT_BYTES) throw new Error("Hosted planner response is too large.");
      return { response: result.text };
    },
  };
}
