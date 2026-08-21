// eslint-disable-next-line @typescript-eslint/no-require-imports
const { getDefaultConfig } = require('expo/metro-config');

/**
 * expo-sqlite 의 웹 지원은 WASM 으로 동작한다. 기본 설정에서는 .wasm 을 자산으로 인식하지 않고,
 * SharedArrayBuffer 를 쓰기 위한 COOP/COEP 헤더도 없어서 웹에서 DB 열기가 실패한다.
 * (네이티브(iOS/Android)에서는 이 설정이 필요 없다.)
 */
const config = getDefaultConfig(__dirname);

config.resolver.assetExts.push('wasm');

config.server.enhanceMiddleware = (middleware) => (req, res, next) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
  return middleware(req, res, next);
};

module.exports = config;
