import { createNavigationContainerRef } from '@react-navigation/native';
import type { StackParams } from './types';

/** For what lies over the screens and is not one of them: the open card. */
export const screens = createNavigationContainerRef<StackParams>();
