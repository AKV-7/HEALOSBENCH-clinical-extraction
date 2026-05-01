export async function extractTranscript(
  transcript: string,
  strategy: Strategy,
  model = 'claude-haiku-4-5-20251001'
): Promise<ExtractionResult> {