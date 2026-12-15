import { arenaPlates } from './study-document';

export function garaPlateStyles() {
  return Object.entries(arenaPlates).map(([file, uri]) => [
    `--gara-plate-${file.replace(/\.jpg$/, '')}`,
    `url("${uri}")`,
  ] as const);
}
