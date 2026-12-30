import { GoogleGenAI } from '@google/genai';
import type { AppEnv } from './env';
import { ServiceUnavailableError, UpstreamApiError } from './errors';

export interface ConciergeAiAdapter {
  generateResponse(input: {
    prompt: string;
    systemInstruction: string;
    thinkingLevel?: 'minimal' | 'low' | 'medium';
  }): Promise<{ text: string; model: string }>;
}

export function createGeminiConciergeAdapter(env: AppEnv): ConciergeAiAdapter {
  const client = env.GEMINI_API_KEY
    ? new GoogleGenAI({
        apiKey: env.GEMINI_API_KEY,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      })
    : null;

  return {
    async generateResponse({ prompt, systemInstruction, thinkingLevel = 'low' }) {
      if (!client) {
        throw new ServiceUnavailableError(
          'AI concierge is not configured yet. Please check server secret configuration.'
        );
      }

      try {
        const interaction = await client.interactions.create({
          model: env.GEMINI_MODEL_CHAT,
          input: prompt,
          system_instruction: systemInstruction,
          generation_config: {
            thinking_level: thinkingLevel,
          },
          store: false,
        });

        return {
          text: interaction.output_text?.trim() ?? '',
          model: env.GEMINI_MODEL_CHAT,
        };
      } catch (err) {
        const status = (err as { status?: number })?.status;
        if (status === 429) {
          throw new UpstreamApiError('AI concierge quota is temporarily exhausted.');
        }
        throw new UpstreamApiError('Unable to reach AI concierge service right now.');
      }
    },
  };
}
