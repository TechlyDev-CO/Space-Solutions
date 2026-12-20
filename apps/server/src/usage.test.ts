import { describe, expect, it } from "vitest";
import { usageFromBody } from "./usage";

describe("usageFromBody", () => {
  describe("anthropic", () => {
    it("reads from JSON body", () => {
      const body = JSON.stringify({ usage: { input_tokens: 10, output_tokens: 20 } });
      expect(usageFromBody("anthropic", body)).toEqual({ input: 10, output: 20 });
    });

    it("includes cache tokens in input", () => {
      const body = JSON.stringify({ usage: { input_tokens: 5, cache_creation_input_tokens: 3, cache_read_input_tokens: 2, output_tokens: 15 } });
      expect(usageFromBody("anthropic", body)).toEqual({ input: 10, output: 15 });
    });

    it("reads from SSE body", () => {
      const body = [
        `data: {"type":"message_start","message":{"usage":{"input_tokens":10}}}`,
        `data: {"type":"content_block_start"}`,
        `data: {"type":"message_delta","delta":{"usage":{"output_tokens":25}}}`,
        `data: {"type":"message_delta","delta":{"usage":{"output_tokens":30}}}`,
        `data: [DONE]`,
      ].join("\n");
      expect(usageFromBody("anthropic", body)).toEqual({ input: 10, output: 30 });
    });

    it("includes cache tokens in SSE input", () => {
      const body = [
        `data: {"type":"message_start","message":{"usage":{"input_tokens":5,"cache_creation_input_tokens":4}}}`,
        `data: {"type":"message_delta","delta":{"usage":{"output_tokens":20}}}`,
      ].join("\n");
      expect(usageFromBody("anthropic", body)).toEqual({ input: 9, output: 20 });
    });
  });

  describe("openai", () => {
    it("reads chat completion usage", () => {
      const body = JSON.stringify({ usage: { prompt_tokens: 15, completion_tokens: 25 } });
      expect(usageFromBody("openai", body)).toEqual({ input: 15, output: 25 });
    });

    it("reads responses API usage", () => {
      const body = JSON.stringify({ usage: { input_tokens: 8, output_tokens: 12 } });
      expect(usageFromBody("openai", body)).toEqual({ input: 8, output: 12 });
    });

    it("reads from SSE", () => {
      const body = [
        `data: {"type":"chunk","usage":{"prompt_tokens":20}}`,
        `data: {"type":"chunk","usage":{"prompt_tokens":20,"completion_tokens":30}}`,
        `data: [DONE]`,
      ].join("\n");
      expect(usageFromBody("openai", body)).toEqual({ input: 20, output: 30 });
    });

    it("takes last SSE usage", () => {
      const body = [
        `data: {"usage":{"prompt_tokens":5,"completion_tokens":5}}`,
        `data: {"usage":{"prompt_tokens":10,"completion_tokens":35}}`,
      ].join("\n");
      expect(usageFromBody("openai", body)).toEqual({ input: 10, output: 35 });
    });
  });

  describe("openrouter", () => {
    it("reads chat completion usage", () => {
      const body = JSON.stringify({ usage: { prompt_tokens: 7, completion_tokens: 14 } });
      expect(usageFromBody("openrouter", body)).toEqual({ input: 7, output: 14 });
    });

    it("reads from SSE", () => {
      const body = [
        `data: {"usage":{"prompt_tokens":3,"completion_tokens":9}}`,
        `data: [DONE]`,
      ].join("\n");
      expect(usageFromBody("openrouter", body)).toEqual({ input: 3, output: 9 });
    });
  });

  describe("google", () => {
    it("reads from JSON body", () => {
      const body = JSON.stringify({ usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 22 } });
      expect(usageFromBody("google", body)).toEqual({ input: 11, output: 22 });
    });

    it("reads from a JSON array of chunks", () => {
      const body = JSON.stringify([
        { usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 5 } },
        { usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 15 } },
      ]);
      expect(usageFromBody("google", body)).toEqual({ input: 5, output: 15 });
    });

    it("reads from SSE", () => {
      const body = [
        `data: {"usageMetadata":{"promptTokenCount":4,"candidatesTokenCount":8}}`,
        `data: [DONE]`,
      ].join("\n");
      expect(usageFromBody("google", body)).toEqual({ input: 4, output: 8 });
    });

    it("takes last SSE usageMetadata", () => {
      const body = [
        `data: {"usageMetadata":{"promptTokenCount":1,"candidatesTokenCount":2}}`,
        `data: {"usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":20}}`,
      ].join("\n");
      expect(usageFromBody("google", body)).toEqual({ input: 10, output: 20 });
    });
  });

  describe("edge cases", () => {
    it("returns zeros for garbage input", () => {
      expect(usageFromBody("anthropic", "not json")).toEqual({ input: 0, output: 0 });
      expect(usageFromBody("openai", "")).toEqual({ input: 0, output: 0 });
      expect(usageFromBody("openrouter", "{}")).toEqual({ input: 0, output: 0 });
      expect(usageFromBody("google", "null")).toEqual({ input: 0, output: 0 });
    });

    it("returns zeros for SSE with no usage", () => {
      const body = [
        `data: {"type":"ping"}`,
        `data: {"type":"done"}`,
      ].join("\n");
      expect(usageFromBody("anthropic", body)).toEqual({ input: 0, output: 0 });
    });
  });
});
