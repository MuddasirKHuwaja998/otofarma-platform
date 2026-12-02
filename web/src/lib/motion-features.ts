/**
 * Animation features, loaded after first paint. Components use the light `m` element
 * (imported as `motion`) and LazyMotion in main.tsx supplies these features when ready.
 * domMax includes shared-layout animations (layoutId), used by the tab and view indicators.
 */
import { domMax } from 'motion/react';

export default domMax;
