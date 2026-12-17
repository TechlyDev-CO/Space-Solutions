/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly AMPLIFY_BACKEND_URL?: string;
  readonly AMPLIFY_BACKEND_PUBLISHABLE_KEY?: string;
  readonly CABINET_SAMPLE_SEED?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
