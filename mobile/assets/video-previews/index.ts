import type { ImageRequireSource } from 'react-native';

// YouTube IDs in the shared video library. Use the bundled covers before the CDN.
export const libraryVideoPreviews: ReadonlyMap<string, ImageRequireSource> = new Map([
  ['ry9SYnV3svc', require('./ry9SYnV3svc.jpg')],
  ['mngiqrT44Pk', require('./mngiqrT44Pk.jpg')],
  ['dvgZkm1xWPE', require('./dvgZkm1xWPE.jpg')],
  ['UtF6Jej8yb4', require('./UtF6Jej8yb4.jpg')],
  ['hT_nvWreIhg', require('./hT_nvWreIhg.jpg')],
]);
