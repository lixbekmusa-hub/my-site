import { NETGUARD_CORE_FILES, type ProjectFile } from './netguardProjectCore';
import { NETGUARD_EXTRA_FILES, README_EN, README_RU } from './netguardProjectExtras';

export type { ProjectFile };
export { README_EN, README_RU };

export const NETGUARD_ALL_FILES: ProjectFile[] = [
  ...NETGUARD_CORE_FILES,
  ...NETGUARD_EXTRA_FILES,
];
