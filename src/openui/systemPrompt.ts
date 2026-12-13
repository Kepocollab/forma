import { generateSystemPrompt, type LibrarySpec } from "@openuidev/lang-core";
import { formaLibrary } from "./library";
import { formaPromptOptions } from "./promptConfig";

/**
 * Prompt handed to the OpenUI Gateway: Cloud's managed `]]>openui:config`
 * block followed by Forma's own library contract.
 */
export function buildCloudSystemPrompt(): string {
  return generateSystemPrompt({
    cloud: true,
    library: formaLibrary.toSpec() as LibrarySpec,
    promptOptions: formaPromptOptions,
  });
}

/**
 * Prompt handed to any OpenAI-compatible model via the server proxy
 * (when not using OpenUI Gateway Cloud): the full OpenUI Lang system prompt.
 */
export function buildDirectSystemPrompt(): string {
  return generateSystemPrompt({
    library: formaLibrary.toSpec() as LibrarySpec,
    promptOptions: formaPromptOptions,
  });
}
