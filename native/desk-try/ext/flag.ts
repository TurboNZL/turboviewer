// content.ts starts itself when loaded as the extension's own script; here only its recorder is wanted
(globalThis as unknown as { __TV_TEST__?: boolean }).__TV_TEST__ = true;
