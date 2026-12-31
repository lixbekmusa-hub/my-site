import { handleCloudTtsProbeRequest, type CloudTtsEnv } from '../tts.ts';

export async function onRequestPost(context: { env: CloudTtsEnv }): Promise<Response> {
  return handleCloudTtsProbeRequest(context.env);
}
